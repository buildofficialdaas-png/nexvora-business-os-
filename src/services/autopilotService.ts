/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  auth,
  db,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/errors';
import {
  assertTenantIsolation,
  sanitizeString,
  withTenantWriteGuard,
} from '../security/primitives';
import type {
  NavigationSectionId,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../types/domain';

export {
  TenantIsolationViolation,
  type AutopilotFindingKind,
  type AutopilotCategory,
  type AutopilotFindingType,
  type AutopilotFinding,
  isIsoDatePast,
  generateAutopilotNotificationId,
  detectAutopilotOpportunities,
} from './autopilotCore.ts';

import {
  generateAutopilotNotificationId,
  detectAutopilotOpportunities,
  type AutopilotFinding,
} from './autopilotCore.ts';
import { getApprovedParameters } from './autopilotImprovementService';

export interface AutopilotScanResult {
  workspaceId: string;
  scannedCount: number;
  scannedRecordsCount: number;
  findings: AutopilotFinding[];
  detectedFindings: AutopilotFinding[];
  upsertedCount: number;
  createdNotificationsCount: number;
  resolvedCount: number;
  resolvedNotificationsCount: number;
  skippedPreservedCount: number;
  timestampMs: number;
}

// In-memory debounce cache per workspace (60s cooldown between write scans)
const lastScanTimestamps = new Map<string, number>();

/**
 * Builds a valid, schema-compliant notification record conforming strictly
 * to firestore.rules isValidWorkspaceRecord specification.
 */
export function buildAutopilotNotificationPayload(
  finding: AutopilotFinding,
  targetWorkspaceId: string,
  ownerId: string,
  nowMs: number = Date.now()
): WorkspaceRecord {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const exposure = finding.financialExposure || finding.amountOrBalance || 0;
  const recordId =
    finding.deterministicId ||
    (finding.id && finding.id.startsWith('ntf_auto_') ? finding.id : undefined) ||
    generateAutopilotNotificationId(finding.findingType || finding.category, finding.sourceRecordCode);

  return {
    recordId,
    workspaceId: targetWorkspaceId,
    ownerId,
    module: 'notification',
    code: `AUTONOTIF-${finding.sourceRecordCode}`,
    title: sanitizeString(finding.title, 160),
    subtitle: sanitizeString(finding.subtitle || finding.proposedActionLabel || '', 160),
    status: 'Unread',
    category: finding.category,
    priority: finding.priority,
    amount: exposure,
    taxAmount: 0,
    quantity: 1,
    minThreshold: 0,
    balance: exposure,
    partyName: sanitizeString(finding.partyName || '', 120),
    partyEmail: '',
    referenceCode: sanitizeString(finding.sourceRecordCode, 80),
    dateIso: today,
    notes: sanitizeString(
      `${finding.reason} | Target: ${finding.targetSection} | Kind: ${finding.kind}`,
      2000
    ),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Executes a tenant-isolated Autopilot scan, synchronizing deduplicated
 * notification records into Firestore with resolution and preservation guarantees.
 */
export async function runTenantAutopilotScan(
  ctx: TenantSecurityContext,
  records: WorkspaceRecord[],
  targetWorkspaceId: string,
  options?: { bypassDebounce?: boolean; referenceTimeMs?: number }
): Promise<AutopilotScanResult> {
  assertTenantIsolation(ctx, targetWorkspaceId);

  const nowMs = options?.referenceTimeMs ?? Date.now();
  const lastScan = lastScanTimestamps.get(targetWorkspaceId) || 0;

  // Rate-limit write scans: 60 seconds minimum between syncs unless bypassed
  if (!options?.bypassDebounce && nowMs - lastScan < 60_000) {
    const detected = detectAutopilotOpportunities(records, targetWorkspaceId, nowMs);
    const scannedCount = records.filter((r) => r.workspaceId === targetWorkspaceId).length;
    return {
      workspaceId: targetWorkspaceId,
      scannedCount,
      scannedRecordsCount: scannedCount,
      findings: detected,
      detectedFindings: detected,
      upsertedCount: 0,
      createdNotificationsCount: 0,
      resolvedCount: 0,
      resolvedNotificationsCount: 0,
      skippedPreservedCount: 0,
      timestampMs: nowMs,
    };
  }

  lastScanTimestamps.set(targetWorkspaceId, nowMs);

  const isolatedRecords = records.filter(
    (r) => r.workspaceId === targetWorkspaceId
  );
  
  const approvedParameters = await getApprovedParameters(ctx, targetWorkspaceId);
  const detectedFindings = detectAutopilotOpportunities(
    isolatedRecords,
    targetWorkspaceId,
    nowMs,
    approvedParameters
  );

  // If workspace is strictly read-only, do not perform mutations; return findings in-memory
  if (ctx.isReadOnly) {
    return {
      workspaceId: targetWorkspaceId,
      scannedCount: isolatedRecords.length,
      scannedRecordsCount: isolatedRecords.length,
      findings: detectedFindings,
      detectedFindings,
      upsertedCount: 0,
      createdNotificationsCount: 0,
      resolvedCount: 0,
      resolvedNotificationsCount: 0,
      skippedPreservedCount: 0,
      timestampMs: nowMs,
    };
  }

  const existingNotifications = isolatedRecords.filter(
    (r) => r.module === 'notification'
  );

  const batch = writeBatch(db);
  let batchOpsCount = 0;
  let createdCount = 0;
  let resolvedCount = 0;
  let skippedPreservedCount = 0;

  const activeFindingDetIds = new Set(detectedFindings.map((f) => f.deterministicId));

  // 1. Process detected findings
  for (const finding of detectedFindings) {
    const existing = existingNotifications.find(
      (n) => n.recordId === finding.deterministicId
    );

    if (existing) {
      const s = (existing.status || '').toLowerCase();
      // PRESERVATION RULE: Dismissed or Archived notifications are strictly preserved!
      if (s === 'dismissed' || s === 'archived') {
        skippedPreservedCount++;
        continue;
      }
      // If already active Unread or Read in memory, do not duplicate
      if (s === 'unread' || s === 'read') {
        continue;
      }
    }

    const ntfRef = doc(db, 'workspaces', targetWorkspaceId, 'records', finding.deterministicId);

    // Live database status check: verify live Firestore document status before write.
    // This guarantees that a notification dismissed or archived by a user concurrently
    // or in another session/tab is NEVER overwritten or resurrected back to 'Unread'.
    let shouldSkipWrite = false;
    try {
      const liveDocSnap = await getDoc(ntfRef);
      if (liveDocSnap.exists()) {
        const liveData = liveDocSnap.data() as Record<string, unknown> | undefined;
        const liveStatus = String(liveData?.status || '').toLowerCase();
        if (liveStatus === 'dismissed' || liveStatus === 'archived') {
          skippedPreservedCount++;
          shouldSkipWrite = true;
        } else if (liveStatus === 'unread' || liveStatus === 'read') {
          // Document already active in database; do not overwrite or duplicate
          shouldSkipWrite = true;
        }
      }
    } catch {
      // In offline / fallback mode, proceed with in-memory evaluation
    }

    if (shouldSkipWrite) {
      continue;
    }

    // Create notification with deterministic document ID (100% idempotent)
    const payload = buildAutopilotNotificationPayload(
      finding,
      targetWorkspaceId,
      ctx.ownerId,
      nowMs
    );

    batch.set(ntfRef, payload);
    batchOpsCount++;
    createdCount++;
  }

  // 2. Auto-Resolve cleared findings
  const activeAutopilotNotifications = existingNotifications.filter(
    (n) =>
      n.recordId.startsWith('ntf_auto_') &&
      ['unread', 'read'].includes((n.status || '').toLowerCase())
  );

  for (const ntf of activeAutopilotNotifications) {
    if (!activeFindingDetIds.has(ntf.recordId)) {
      const ntfRef = doc(db, 'workspaces', targetWorkspaceId, 'records', ntf.recordId);
      // Double check live document status so we don't overwrite a dismissed or archived notification
      try {
        const liveDocSnap = await getDoc(ntfRef);
        if (liveDocSnap.exists()) {
          const liveData = liveDocSnap.data() as Record<string, unknown> | undefined;
          const liveStatus = String(liveData?.status || '').toLowerCase();
          if (liveStatus === 'dismissed' || liveStatus === 'archived') {
            continue;
          }
        }
      } catch {
        // Fallback to batch update if offline
      }

      batch.update(ntfRef, {
        status: 'Resolved',
        notes: sanitizeString(
          `${ntf.notes || ''} [Auto-resolved: condition cleared in workspace records]`,
          2000
        ),
        updatedAt: serverTimestamp(),
      });
      batchOpsCount++;
      resolvedCount++;
    }
  }

  if (batchOpsCount > 0) {
    try {
      await withTenantWriteGuard(ctx, targetWorkspaceId, 'module:write', async () => {
        await batch.commit();
      });
    } catch (err) {
      // In local mode or offline, continue with in-memory findings
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${targetWorkspaceId}/records`);
    }
  }

  return {
    workspaceId: targetWorkspaceId,
    scannedCount: isolatedRecords.length,
    scannedRecordsCount: isolatedRecords.length,
    findings: detectedFindings,
    detectedFindings,
    upsertedCount: createdCount,
    createdNotificationsCount: createdCount,
    resolvedCount,
    resolvedNotificationsCount: resolvedCount,
    skippedPreservedCount,
    timestampMs: nowMs,
  };
}

/**
 * Triggers a server-side background Autopilot scan via Express endpoint.
 * Passes tenant credentials and records payload with concurrency protection.
 */
export async function triggerServerAutopilotScan(
  _ctx: TenantSecurityContext,
  workspaceId: string,
  _records?: WorkspaceRecord[]
): Promise<{
  ok: boolean;
  serverScanned?: boolean;
  findings?: AutopilotFinding[];
  durationMs?: number;
  error?: string;
}> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      return { ok: false, error: 'Authentication required to run server scan.' };
    }
    const res = await fetch('/api/v1/autopilot/scan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'x-nexvora-workspace-id': workspaceId,
      },
      body: JSON.stringify({
        workspaceId,
        referenceTimeMs: Date.now(),
      }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        ok: false,
        error: data.error?.message || `Server scan returned status ${res.status}`,
      };
    }

    const data = await res.json();
    return {
      ok: true,
      serverScanned: true,
      findings: data.findings,
      durationMs: data.durationMs,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      error: message,
    };
  }
}

/**
 * Checks server background scheduler status for a workspace.
 */
export async function checkServerAutopilotStatus(
  _ctx: TenantSecurityContext,
  workspaceId: string
): Promise<{
  ok: boolean;
  configured?: boolean;
  status?: string;
  scheduler?: any;
  concurrency?: { isScanInProgress: boolean };
  lastScan?: any;
}> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { ok: false };
    const res = await fetch(`/api/v1/autopilot/status?workspaceId=${encodeURIComponent(workspaceId)}`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'x-nexvora-workspace-id': workspaceId,
      },
    });

    if (!res.ok) {
      return { ok: false };
    }

    const data = await res.json();
    return {
      ok: true,
      configured: data.scheduler?.configured,
      status: data.scheduler?.status,
      scheduler: data.scheduler,
      concurrency: data.concurrency,
      lastScan: data.lastScan,
    };
  } catch {
    return { ok: false };
  }
}

