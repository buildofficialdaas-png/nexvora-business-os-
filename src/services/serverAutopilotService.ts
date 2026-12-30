/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { Request } from 'express';
import {
  detectAutopilotOpportunities,
  generateAutopilotNotificationId,
  TenantIsolationViolation,
  type AutopilotFinding,
} from './autopilotCore.ts';
import { runAutopilotPhase2ReactWorkflow } from './autopilotPhase2Service.ts';
import type { WorkspaceRecord, WorkspaceRole, AutopilotAction } from '../types/domain';
import { 
  getServerFirestoreProvider, 
  type ServerFirestoreProvider, 
  type ServerNotificationWrite 
} from './serverFirestoreRegistry.ts';

export interface ScanLockEntry {
  lockId: string;
  workspaceId: string;
  acquiredAtMs: number;
  expiresAtMs: number;
}

export interface LastScanRecord {
  workspaceId: string;
  scanId: string;
  timestampIso: string;
  durationMs: number;
  scannedCount: number;
  hazardCount: number;
  recommendationCount: number;
  deterministicNotificationIds: string[];
  findingsSummary: Array<{
    code: string;
    kind: string;
    category: string;
    priority: string;
    title: string;
  }>;
}

function timingSafeSecretCompare(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const bufProvided = Buffer.from(provided);
  const bufExpected = Buffer.from(expected);
  if (bufProvided.length !== bufExpected.length) return false;
  return crypto.timingSafeEqual(bufProvided, bufExpected);
}

export function isValidWorkspaceIdentifier(id: string): boolean {
  return typeof id === 'string' && /^[a-zA-Z0-9_\-]{3,64}$/.test(id);
}

/**
 * In-Memory Process-Local Mutex Lock Store per workspace with 30s TTL.
 *
 * ARCHITECTURAL LIMITATION & CONCURRENCY BOUNDARY:
 * This lock uses an in-memory Map (workspaceScanLocks) and is strictly process-local.
 * It prevents overlapping concurrent scans within a SINGLE Node process / Cloud Run instance.
 * It is NOT a distributed cross-instance lock.
 * If multiple Cloud Run instances are scaled horizontally, cross-instance concurrency
 * protection relies on Firestore document-level idempotency and atomic operations rather
 * than this in-memory mutex.
 * For a multi-instance distributed lock, an external coordinator such as Cloud Memorystore (Redis),
 * Cloud SQL distributed advisory locks, or a dedicated Firestore lock document with transactions
 * would be required.
 */
const workspaceScanLocks = new Map<string, ScanLockEntry>();

// In-Memory recent scan execution registry (ephemeral cache of last execution per workspace)
const lastScanRegistry = new Map<string, LastScanRecord>();

export interface AuthorizationResult {
  authorized: boolean;
  statusCode: number;
  callerType?: 'scheduler' | 'tenant_operator';
  actorRole?: WorkspaceRole;
  actorUid?: string;
  targetWorkspaceId?: string;
  error?: {
    code: string;
    message: string;
  };
}

/**
 * Validates authentication and authorization for Autopilot scan triggers.
 *
 * Enforces two strictly separated authorization paths:
 * 1. External Scheduler (Google Cloud Scheduler / Cloud Tasks):
 *    - Authenticated via secret in header `X-Autopilot-Cron-Secret` or `Authorization: Bearer <secret>`.
 *    - Server environment variable AUTOPILOT_CRON_SECRET must be configured.
 *    - Validates target workspace ID format.
 *    - If AUTOPILOT_SCHEDULED_WORKSPACES is configured, restricts scans strictly to whitelisted workspaces.
 *
 * 2. Tenant Operator Path:
 *    - The Node server does NOT possess Firebase Admin SDK credentials or private keys to cryptographically
 *      verify Firebase Auth ID tokens or verify workspace membership.
 *    - Therefore, client-supplied headers (x-yuktara-actor-role, x-yuktara-workspace-id) MUST FAIL CLOSED
 *      with HTTP 403 (TENANT_OPERATOR_AUTH_UNVERIFIED).
 *    - Tenant operators must execute scans client-side via the authenticated Firestore Web SDK,
 *      where Firestore Security Rules enforce cryptographic verification and workspace membership.
 */
export function verifyAutopilotTriggerAuthorization(
  req: Request,
  targetWorkspaceId: string
): AuthorizationResult {
  // Validate workspace identifier format
  if (!targetWorkspaceId || !isValidWorkspaceIdentifier(targetWorkspaceId)) {
    return {
      authorized: false,
      statusCode: 400,
      error: {
        code: 'INVALID_WORKSPACE_ID',
        message:
          'Workspace ID must be an alphanumeric string between 3 and 64 characters (hyphens and underscores allowed).',
      },
    };
  }

  const cronSecretHeader =
    (req.headers['x-autopilot-cron-secret'] as string | undefined)?.trim() ||
    (req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : undefined);

  const configuredCronSecret = process.env.AUTOPILOT_CRON_SECRET?.trim();

  // Path 1: Scheduler secret check
  if (cronSecretHeader) {
    if (!configuredCronSecret) {
      return {
        authorized: false,
        statusCode: 503,
        error: {
          code: 'SCHEDULER_SECRET_NOT_CONFIGURED_ON_SERVER',
          message:
            'Autopilot background scheduler secret is not configured in the server environment (AUTOPILOT_CRON_SECRET). External scheduler invocations are safely disabled.',
        },
      };
    }

    if (!timingSafeSecretCompare(cronSecretHeader, configuredCronSecret)) {
      return {
        authorized: false,
        statusCode: 401,
        error: {
          code: 'INVALID_SCHEDULER_SECRET',
          message: 'The provided background scheduler secret is invalid or expired.',
        },
      };
    }

    // Boundary check: If AUTOPILOT_SCHEDULED_WORKSPACES is configured, restrict scans strictly to whitelisted tenants
    const scheduledWorkspacesRaw = process.env.AUTOPILOT_SCHEDULED_WORKSPACES?.trim();
    if (scheduledWorkspacesRaw) {
      const allowedWorkspaces = scheduledWorkspacesRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (allowedWorkspaces.length > 0 && !allowedWorkspaces.includes(targetWorkspaceId)) {
        return {
          authorized: false,
          statusCode: 403,
          error: {
            code: 'WORKSPACE_NOT_ELIGIBLE_FOR_BACKGROUND_SCAN',
            message: `Workspace "${targetWorkspaceId}" is not configured in AUTOPILOT_SCHEDULED_WORKSPACES. Background scheduled execution is restricted to explicitly configured workspaces.`,
          },
        };
      }
    }

    return {
      authorized: true,
      statusCode: 200,
      callerType: 'scheduler',
      actorRole: 'owner',
      targetWorkspaceId,
    };
  }

  // Path 2: Check for client-supplied tenant operator headers
  const tenantWorkspaceId = (req.headers['x-yuktara-workspace-id'] as string | undefined)?.trim();
  const actorRole = (req.headers['x-yuktara-actor-role'] as string | undefined)?.trim();

  if (tenantWorkspaceId || actorRole) {
    // SECURITY HARDENING: Client-supplied role headers cannot be cryptographically verified
    // by this Express server because Firebase Admin SDK credentials are not configured.
    // In accordance with fail-closed security policy, reject with HTTP 403.
    return {
      authorized: false,
      statusCode: 403,
      error: {
        code: 'TENANT_OPERATOR_AUTH_UNVERIFIED',
        message:
          'Direct server-side tenant scan execution is disabled: client-supplied role headers (x-yuktara-actor-role) cannot be cryptographically verified because server-side Firebase Admin credentials are not provisioned in this environment. Tenant operators must execute scans client-side via the authenticated Firestore SDK where Firestore Security Rules enforce cryptographic verification and workspace membership.',
      },
    };
  }

  // Path 3: Missing authentication credentials entirely
  return {
    authorized: false,
    statusCode: 401,
    error: {
      code: 'AUTHENTICATION_REQUIRED',
      message:
        'Autopilot scan requires a valid X-Autopilot-Cron-Secret header or verified server authentication credentials.',
    },
  };
}

/**
 * Acquires a non-blocking mutex lock for workspace scanning to prevent concurrent collisions.
 */
export function acquireWorkspaceScanLock(
  workspaceId: string,
  ttlMs = 30_000
): { acquired: boolean; lockId?: string; retryAfterSeconds?: number; reason?: string } {
  const now = Date.now();
  const existing = workspaceScanLocks.get(workspaceId);

  if (existing && now < existing.expiresAtMs) {
    const remainingMs = existing.expiresAtMs - now;
    return {
      acquired: false,
      retryAfterSeconds: Math.ceil(remainingMs / 1000),
      reason: 'SCAN_ALREADY_IN_PROGRESS',
    };
  }

  const lockId = `lock_${workspaceId}_${now}_${Math.random().toString(36).substring(2, 7)}`;
  const lockEntry: ScanLockEntry = {
    lockId,
    workspaceId,
    acquiredAtMs: now,
    expiresAtMs: now + ttlMs,
  };

  workspaceScanLocks.set(workspaceId, lockEntry);
  return { acquired: true, lockId };
}

/**
 * Releases the workspace scan lock atomically.
 */
export function releaseWorkspaceScanLock(workspaceId: string, lockId: string): boolean {
  const existing = workspaceScanLocks.get(workspaceId);
  if (existing && existing.lockId === lockId) {
    workspaceScanLocks.delete(workspaceId);
    return true;
  }
  return false;
}

/**
 * Retrieves the status of workspace scan lock.
 */
export function isWorkspaceScanLocked(workspaceId: string): boolean {
  const existing = workspaceScanLocks.get(workspaceId);
  if (!existing) return false;
  if (Date.now() >= existing.expiresAtMs) {
    workspaceScanLocks.delete(workspaceId);
    return false;
  }
  return true;
}

/**
 * Executes a deterministic server-side scan over the provided records.
 *
 * Guarantees:
 * - 100% deterministic (zero Gemini API calls).
 * - Zero modification of source records (invoices, inventory, etc.).
 * - Deterministic, idempotent notification IDs derived from finding type and record code.
 * - Strict tenant isolation.
 */
export function executeServerAutopilotScan(
  workspaceId: string,
  records: WorkspaceRecord[],
  referenceTimeMs: number = Date.now(),
  appliedParameters?: Record<string, any>
): {
  scanId: string;
  workspaceId: string;
  timestampIso: string;
  durationMs: number;
  scannedCount: number;
  hazardCount: number;
  recommendationCount: number;
  findings: AutopilotFinding[];
  deterministicNotificationIds: string[];
} {
  const start = performance.now();
  const timestampIso = new Date(referenceTimeMs).toISOString();
  const scanId = `scan_${workspaceId}_${referenceTimeMs}`;

  // Validate tenant boundary: throws TenantIsolationViolation if tainted
  const findings = detectAutopilotOpportunities(records, workspaceId, referenceTimeMs, appliedParameters);

  const hazardCount = findings.filter((f) => f.kind === 'hazard').length;
  const recommendationCount = findings.filter((f) => f.kind === 'recommendation').length;

  const deterministicNotificationIds = findings.map((f) => f.deterministicId);
  const durationMs = Math.round((performance.now() - start) * 100) / 100;

  const scanRecord: LastScanRecord = {
    workspaceId,
    scanId,
    timestampIso,
    durationMs,
    scannedCount: records.length,
    hazardCount,
    recommendationCount,
    deterministicNotificationIds,
    findingsSummary: findings.map((f) => ({
      code: f.sourceRecordCode,
      kind: f.kind,
      category: f.category,
      priority: f.priority,
      title: f.title,
    })),
  };

  lastScanRegistry.set(workspaceId, scanRecord);

  return {
    scanId,
    workspaceId,
    timestampIso,
    durationMs,
    scannedCount: records.length,
    hazardCount,
    recommendationCount,
    findings,
    deterministicNotificationIds,
  };
}

/**
 * Returns the latest recorded scan run for a workspace.
 */
export function getLastScanRecord(workspaceId: string): LastScanRecord | null {
  return lastScanRegistry.get(workspaceId) || null;
}

/**
 * Clears the scan lock and registry (used in tests).
 */
export function resetServerAutopilotState(): void {
  workspaceScanLocks.clear();
  lastScanRegistry.clear();
}

export {
  setServerFirestoreProvider,
  getServerFirestoreProvider,
  isServerFirestoreConfigured,
  type ServerFirestoreProvider,
  type ServerNotificationWrite,
  type ServerNotificationWriteResult,
} from './serverFirestoreRegistry.ts';

export function buildServerAutopilotNotificationPayload(
  finding: AutopilotFinding,
  targetWorkspaceId: string,
  nowMs: number = Date.now(),
  ownerId: string = 'system_autopilot'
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
    code: `AUTONOTIF-${finding.sourceRecordCode}`.slice(0, 80),
    title: finding.title.slice(0, 160),
    subtitle: (finding.subtitle || finding.proposedActionLabel || '').slice(0, 160),
    status: 'Unread',
    category: finding.category,
    priority: finding.priority,
    amount: exposure,
    taxAmount: 0,
    quantity: 1,
    minThreshold: 0,
    balance: exposure,
    partyName: (finding.partyName || '').slice(0, 120),
    partyEmail: '',
    referenceCode: finding.sourceRecordCode.slice(0, 80),
    dateIso: today,
    notes: `${finding.reason} | Target: ${finding.targetSection} | Kind: ${finding.kind}`.slice(0, 2000),
    createdAt: new Date(nowMs).toISOString(),
    updatedAt: new Date(nowMs).toISOString(),
  };
}

export interface AutonomousScanExecutionResult {
  success: boolean;
  statusCode: number;
  error?: {
    code: string;
    message: string;
  };
  data?: {
    scanId: string;
    workspaceId: string;
    timestampIso: string;
    durationMs: number;
    scannedCount: number;
    hazardCount: number;
    recommendationCount: number;
    upsertedCount: number;
    resolvedCount: number;
    skippedPreservedCount: number;
    growthInsights: number;
    growthTasksCreated: number;
    deterministicNotificationIds: string[];
    concurrencyModel: {
      lockScope: string;
      distributedLockActive: boolean;
    };
    durableTracking: {
      backendModel: string;
      productionCloudSchedulerReady: boolean;
      cloudSchedulerTargetUrl: string;
      whitelistConfigured: boolean;
    };
  };
}

/**
 * Executes an autonomous scheduled Autopilot scan reading directly from Firestore.
 *
 * Guarantees:
 * 1. Independent of client session: Reads records directly via ServerFirestoreProvider.
 * 2. Zero Gemini API calls (deterministic business logic).
 * 3. Never mutates domain business records (invoices, inventory, accounting).
 * 4. Preserves dismissed and archived notifications.
 * 5. Atomically releases process-local lock in finally block.
 * 6. Fails closed with 503 if trusted server provider is not configured.
 */
export async function executeAutonomousServerAutopilotScan(
  workspaceId: string,
  referenceTimeMs: number = Date.now()
): Promise<AutonomousScanExecutionResult> {
  const provider = getServerFirestoreProvider();
  if (!provider) {
    return {
      success: false,
      statusCode: 503,
      error: {
        code: 'TRUSTED_SERVER_FIRESTORE_UNCONFIGURED',
        message:
          'Autonomous server-side scan cannot execute: trusted server-side Firestore credentials (such as a Cloud Run Service Account with Datastore/Firestore permissions or Firebase Admin SDK) are not configured in this environment. The server strictly refuses to process untrusted caller-supplied records.',
      },
    };
  }

  // Concurrency Lock: Prevents simultaneous overlapping scans for the same tenant
  const lockResult = acquireWorkspaceScanLock(workspaceId, 30_000);
  if (!lockResult.acquired) {
    return {
      success: false,
      statusCode: 429,
      error: {
        code: 'SCAN_ALREADY_IN_PROGRESS',
        message: `An Autopilot scan is already in progress for workspace "${workspaceId}". Please wait ${lockResult.retryAfterSeconds}s before retrying.`,
      },
    };
  }

  const lockId = lockResult.lockId!;
  const start = performance.now();
  const timestampIso = new Date(referenceTimeMs).toISOString();
  const scanId = `scan_auto_${workspaceId}_${referenceTimeMs}`;

  try {
    // 1. Authoritative Server-Side Read from Firestore
    let records: WorkspaceRecord[];
    try {
      records = await provider.readWorkspaceRecords(workspaceId);
    } catch (readErr: unknown) {
      const msg = readErr instanceof Error ? readErr.message : 'Database read error';
      return {
        success: false,
        statusCode: 502,
        error: {
          code: 'SERVER_FIRESTORE_READ_FAILED',
          message: `Failed to read authoritative records from Firestore for workspace "${workspaceId}": ${msg}`,
        },
      };
    }

    // 2. Strict Tenant Boundary Isolation on Records
    for (const rec of records) {
      if (rec.workspaceId !== workspaceId) {
        return {
          success: false,
          statusCode: 400,
          error: {
            code: 'TENANT_ISOLATION_VIOLATION',
            message: `Record "${rec.code || rec.recordId}" belongs to workspace "${rec.workspaceId}", not active tenant "${workspaceId}". Cross-tenant leakage aborted.`,
          },
        };
      }
    }

    // 3. Deterministic Opportunity & Hazard Detection
    const { getApprovedParameters } = await import('./autopilotImprovementService.ts');
    const { runDailyGrowthScanner } = await import('./dailyGrowthScanner.ts');
    
    const systemCtx = {
      workspaceId,
      ownerId: 'system_autopilot',
      actorUid: 'system_autopilot',
      actorName: 'Autonomous Agent',
      actorEmail: 'autopilot@nexvora.local',
      actorRole: 'owner' as const,
      subscriptionStatus: 'active' as const,
      isReadOnly: false,
    };
    
    // Run Daily Growth Scanner for "24/7" business growth assistant
    let growthScanResult = { newInsightsCount: 0, tasksCreated: 0 };
    try {
      growthScanResult = await runDailyGrowthScanner(systemCtx, records);
    } catch (growthErr) {
      console.error('[Autopilot] Daily Growth Scanner failed:', growthErr);
    }

    const approvedParameters = await getApprovedParameters(systemCtx, workspaceId, provider);
    
    const findings = detectAutopilotOpportunities(records, workspaceId, referenceTimeMs, approvedParameters);
    const hazardCount = findings.filter((f) => f.kind === 'hazard').length;
    const recommendationCount = findings.filter((f) => f.kind === 'recommendation').length;
    const deterministicNotificationIds = findings.map((f) => f.deterministicId);

    // 4. Notification Reconciliation & Status Verification
    const existingNotifications = records.filter((r) => r.module === 'notification');
    const activeFindingDetIds = new Set(findings.map((f) => f.deterministicId));
    const writes: ServerNotificationWrite[] = [];
    let skippedPreservedCount = 0;
    let upsertedCount = 0;
    let resolvedCount = 0;

    // A. Process Detected Findings
    for (const finding of findings) {
      const existingInMemory = existingNotifications.find(
        (n) => n.recordId === finding.deterministicId
      );

      // Fast-path in-memory check
      if (existingInMemory) {
        const s = (existingInMemory.status || '').toLowerCase();
        if (s === 'dismissed' || s === 'archived') {
          skippedPreservedCount++;
          continue;
        }
        if (s === 'unread' || s === 'read') {
          continue; // Already active, do not duplicate
        }
      }

      // Live database verification: check status directly from Firestore
      let shouldSkip = false;
      try {
        const liveDoc = await provider.readNotification(workspaceId, finding.deterministicId);
        if (liveDoc) {
          const liveStatus = String(liveDoc.status || '').toLowerCase();
          if (liveStatus === 'dismissed' || liveStatus === 'archived') {
            skippedPreservedCount++;
            shouldSkip = true;
          } else if (liveStatus === 'unread' || liveStatus === 'read') {
            shouldSkip = true;
          }
        }
      } catch {
        // Fall back to in-memory decision on read error
      }

      if (shouldSkip) continue;

      const payload = buildServerAutopilotNotificationPayload(
        finding,
        workspaceId,
        referenceTimeMs
      );
      writes.push({
        type: 'set',
        notificationId: finding.deterministicId,
        payload,
      });
      upsertedCount++;
    }

    // B. Auto-Resolve Cleared Active Notifications
    const activeNotifications = existingNotifications.filter(
      (n) =>
        n.recordId.startsWith('ntf_auto_') &&
        ['unread', 'read'].includes((n.status || '').toLowerCase())
    );

    for (const ntf of activeNotifications) {
      if (!activeFindingDetIds.has(ntf.recordId)) {
        // Check live doc to make sure user didn't dismiss or archive it in the interim
        let canResolve = true;
        try {
          const liveDoc = await provider.readNotification(workspaceId, ntf.recordId);
          if (liveDoc) {
            const liveStatus = String(liveDoc.status || '').toLowerCase();
            if (liveStatus === 'dismissed' || liveStatus === 'archived') {
              canResolve = false;
            }
          }
        } catch {
          // Proceed
        }

        if (canResolve) {
          writes.push({
            type: 'update',
            notificationId: ntf.recordId,
            payload: {
              status: 'Resolved',
              notes: `${ntf.notes || ''} [Auto-resolved: condition cleared during scheduled server scan]`.slice(0, 2000),
              updatedAt: new Date(referenceTimeMs).toISOString(),
            },
          });
          resolvedCount++;
        }
      }
    }

    // 5. Batch Persist Notifications to Firestore
    if (writes.length > 0) {
      try {
        await provider.writeBatchNotifications(workspaceId, writes);
      } catch (writeErr: unknown) {
        const msg = writeErr instanceof Error ? writeErr.message : 'Database write error';
        return {
          success: false,
          statusCode: 500,
          error: {
            code: 'SERVER_FIRESTORE_WRITE_FAILED',
            message: `Failed to persist Autopilot notifications in Firestore: ${msg}`,
          },
        };
      }
    }

    const durationMs = Math.round((performance.now() - start) * 100) / 100;

    // Ephemeral in-memory last scan registry
    const scanRecord: LastScanRecord = {
      workspaceId,
      scanId,
      timestampIso,
      durationMs,
      scannedCount: records.length,
      hazardCount,
      recommendationCount,
      deterministicNotificationIds,
      findingsSummary: findings.map((f) => ({
        code: f.sourceRecordCode,
        kind: f.kind,
        category: f.category,
        priority: f.priority,
        title: f.title,
      })),
    };
    lastScanRegistry.set(workspaceId, scanRecord);

    return {
      success: true,
      statusCode: 200,
      data: {
        scanId,
        workspaceId,
        timestampIso,
        durationMs,
        scannedCount: records.length,
        hazardCount,
        recommendationCount,
        upsertedCount,
        resolvedCount,
        skippedPreservedCount,
        growthInsights: growthScanResult.newInsightsCount,
        growthTasksCreated: growthScanResult.tasksCreated,
        deterministicNotificationIds,
        concurrencyModel: {
          lockScope: 'process_local',
          distributedLockActive: false,
        },
        durableTracking: {
          backendModel: 'deterministic_event_scanned',
          productionCloudSchedulerReady: Boolean(process.env.AUTOPILOT_CRON_SECRET),
          cloudSchedulerTargetUrl: '/api/v1/autopilot/scan',
          whitelistConfigured: Boolean(process.env.AUTOPILOT_SCHEDULED_WORKSPACES),
        },
      },
    };
  } catch (unhandledErr: unknown) {
    const msg = unhandledErr instanceof Error ? unhandledErr.message : 'Unexpected scan error';
    return {
      success: false,
      statusCode: 500,
      error: {
        code: 'SERVER_AUTOPILOT_SCAN_FAILED',
        message: `Unexpected failure during server Autopilot scan: ${msg}`,
      },
    };
  } finally {
    // 6. Guaranteed Mutex Lock Release
    releaseWorkspaceScanLock(workspaceId, lockId);
  }
}

/**
 * Executes an autonomous Agentic Improvement Cycle (Phase 4).
 * Reads records, runs Phase 2 workflow, and performs Phase 4 improvement analysis.
 */
export async function executeAutonomousAgentCycle(
  workspaceId: string,
  referenceTimeMs: number = Date.now()
): Promise<any> {
  const provider = getServerFirestoreProvider();
  if (!provider) {
    throw new Error('TRUSTED_SERVER_FIRESTORE_UNCONFIGURED');
  }

  // 1. Authoritative Server-Side Read
  const records = await provider.readWorkspaceRecords(workspaceId);

  // 2. Prepare System Context
  const systemCtx = {
    workspaceId,
    ownerId: 'system_autopilot',
    actorUid: 'system_autopilot',
    actorName: 'Autonomous Agent',
    actorEmail: 'autopilot@nexvora.local',
    actorRole: 'owner' as const,
    subscriptionStatus: 'active' as const,
    isReadOnly: false,
  };

  // 3. Execute Phase 2 REaCT Workflow
  const result = await runAutopilotPhase2ReactWorkflow(systemCtx, records, workspaceId, {
    referenceTimeMs,
  });

  // 4. Phase 4: Autonomous Improvement Cycle
  try {
    const { generateAiReasoning } = await import('./autopilotAgentService.ts');
    const { proposeImprovement } = await import('./autopilotImprovementService.ts');
    const { AutopilotActionService } = await import('./autopilotActionService.ts');
    
    // Analyze performance and propose improvements
    const suggestions = await generateAiReasoning(workspaceId, [result]);
    for (const suggestion of suggestions) {
      await proposeImprovement(systemCtx, workspaceId, suggestion.proposal);
    }

    // Phase 5: Opportunity Execution
    // Convert approved proposals to actions
    await AutopilotActionService.processApprovedProposals(systemCtx, workspaceId);

    // Execute any pending actions that don't require manual approval
    // In a real scheduler, this might be a separate loop, but we'll run it here for completion
    const actions = await AutopilotActionService.getWorkspaceActions(systemCtx, workspaceId);
    for (const action of actions) {
      if (action.status === 'Pending' && action.type !== 'sensitive_external') {
        await AutopilotActionService.executeAction(systemCtx, action);
      }
    }
  } catch (e) {
    console.error('Phase 4/5 autonomous cycle steps failed:', e);
  }

  return {
    success: true,
    workflowResult: result,
  };
}

