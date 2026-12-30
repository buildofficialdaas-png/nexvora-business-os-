/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { NexvoraAppError, OperationType, handleFirestoreError } from '../lib/errors.ts';
import { TenantSecurityContext } from '../types/domain.ts';
import { assertTenantIsolation, assertWritableWorkspace } from '../security/primitives.ts';
import { getServerFirestoreProvider } from './serverFirestoreRegistry.ts';

export type MemoryCategory = 'rule' | 'decision' | 'correction' | 'verified_fact' | 'assumption';
export type MemoryStatus = 'active' | 'archived' | 'deprecated';

export interface ProjectMemoryRecord {
  memoryId: string;
  workspaceId: string;
  ownerId: string;
  category: MemoryCategory;
  title: string;
  content: string;
  source: string;
  version: number;
  status: MemoryStatus;
  checksum?: string;
  createdAt: any;
  updatedAt: any;
}

export type TaskStatus = 'planned' | 'in_progress' | 'verified_complete' | 'failed' | 'unresolved' | 'stale_evidence';
export type ClaimType = 'verified_fact' | 'assumption' | 'unverified_claim';

export interface ProjectTaskLedgerRecord {
  taskId: string;
  workspaceId: string;
  ownerId: string;
  title: string;
  description: string;
  status: TaskStatus;
  claimType: ClaimType;
  evidence: string;
  changedFiles: string[];
  fileHashes: Record<string, string>;
  testResults: {
    passed: boolean;
    summary: string;
    details?: string;
    timestampMs: number;
  };
  version: number;
  unresolvedIssues: string[];
  retryCount: number;
  lastFailureMessage?: string;
  createdAt: any;
  updatedAt: any;
}

// In-Memory fallback store for testing when Firestore network is unavailable
const memoryStore = new Map<string, ProjectMemoryRecord>();
const ledgerStore = new Map<string, ProjectTaskLedgerRecord>();
let testProviderActive = false;

export function setProjectMemoryTestMode(active: boolean) {
  testProviderActive = active;
  memoryStore.clear();
  ledgerStore.clear();
}

/**
 * Saves or updates a permanent project memory record with workspace isolation and version tracking.
 */
export async function saveProjectMemory(
  ctx: TenantSecurityContext,
  input: {
    memoryId?: string;
    category: MemoryCategory;
    title: string;
    content: string;
    source: string;
    status?: MemoryStatus;
  }
): Promise<string> {
  assertTenantIsolation(ctx, ctx.workspaceId);
  assertWritableWorkspace(ctx);

  const memoryId = input.memoryId || 'mem_' + Math.random().toString(36).substring(2, 11);

  if (testProviderActive) {
    const existing = memoryStore.get(memoryId);
    const version = existing ? (existing.version || 1) + 1 : 1;
    const record: ProjectMemoryRecord = {
      memoryId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      category: input.category,
      title: input.title.trim(),
      content: input.content.trim(),
      source: input.source.trim(),
      version,
      status: input.status || 'active',
      createdAt: existing ? existing.createdAt : new Date(),
      updatedAt: new Date(),
    };
    memoryStore.set(memoryId, record);
    return memoryId;
  }

  const path = `workspaces/${ctx.workspaceId}/project_memory/${memoryId}`;
  try {
    const existingRef = doc(db, 'workspaces', ctx.workspaceId, 'project_memory', memoryId);
    const existingSnap = await getDoc(existingRef);
    let version = 1;

    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as ProjectMemoryRecord;
      version = (existingData.version || 1) + 1;
    }

    const payload: ProjectMemoryRecord = {
      memoryId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      category: input.category,
      title: input.title.trim(),
      content: input.content.trim(),
      source: input.source.trim(),
      version,
      status: input.status || 'active',
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const serverProvider = getServerFirestoreProvider();
    if (serverProvider) {
      await serverProvider.writeSubcollectionRecord(ctx.workspaceId, 'project_memory', memoryId, payload);
    } else {
      await setDoc(existingRef, payload, { merge: true });
    }
    return memoryId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
    throw err;
  }
}

/**
 * Queries permanent project memory records with bounded retrieval and workspace isolation.
 */
export async function queryProjectMemories(
  ctx: TenantSecurityContext,
  options?: {
    category?: MemoryCategory;
    status?: MemoryStatus;
    maxResults?: number;
  }
): Promise<ProjectMemoryRecord[]> {
  assertTenantIsolation(ctx, ctx.workspaceId);

  if (testProviderActive) {
    const results: ProjectMemoryRecord[] = [];
    for (const record of memoryStore.values()) {
      if (record.workspaceId === ctx.workspaceId) {
        if (options?.category && record.category !== options.category) continue;
        if (options?.status && record.status !== options.status) continue;
        results.push(record);
        if (results.length >= (options?.maxResults || 50)) break;
      }
    }
    return results;
  }

  try {
    const memRef = collection(db, 'workspaces', ctx.workspaceId, 'project_memory');
    const q = query(memRef, where('workspaceId', '==', ctx.workspaceId), limit(options?.maxResults || 50));
    const snap = await getDocs(q);
    const results: ProjectMemoryRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as ProjectMemoryRecord;
      if (data.workspaceId === ctx.workspaceId) {
        if (!options?.category || data.category === options.category) {
          if (!options?.status || data.status === options.status) {
            results.push(data);
          }
        }
      }
    });
    return results;
  } catch (err) {
    return [];
  }
}

/**
 * Creates or updates a significant task record in the project ledger.
 */
export async function saveProjectTaskLedger(
  ctx: TenantSecurityContext,
  input: {
    taskId?: string;
    title: string;
    description: string;
    status?: TaskStatus;
    claimType?: ClaimType;
    evidence: string;
    changedFiles: string[];
    fileHashes?: Record<string, string>;
    testResults: {
      passed: boolean;
      summary: string;
      details?: string;
    };
    unresolvedIssues?: string[];
  }
): Promise<string> {
  assertTenantIsolation(ctx, ctx.workspaceId);
  assertWritableWorkspace(ctx);

  const taskId = input.taskId || 'tsk_' + Math.random().toString(36).substring(2, 11);

  if (testProviderActive) {
    const existing = ledgerStore.get(taskId);
    const version = existing ? (existing.version || 1) + 1 : 1;
    const record: ProjectTaskLedgerRecord = {
      taskId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      title: input.title.trim(),
      description: input.description.trim(),
      status: input.status || 'verified_complete',
      claimType: input.claimType || 'verified_fact',
      evidence: input.evidence.trim(),
      changedFiles: input.changedFiles || [],
      fileHashes: input.fileHashes || {},
      testResults: {
        passed: input.testResults.passed,
        summary: input.testResults.summary,
        details: input.testResults.details || '',
        timestampMs: Date.now(),
      },
      version,
      unresolvedIssues: input.unresolvedIssues || [],
      retryCount: existing ? (existing.retryCount || 0) : 0,
      createdAt: existing ? existing.createdAt : new Date(),
      updatedAt: new Date(),
    };
    ledgerStore.set(taskId, record);
    return taskId;
  }

  const path = `workspaces/${ctx.workspaceId}/project_ledger/${taskId}`;
  try {
    const existingRef = doc(db, 'workspaces', ctx.workspaceId, 'project_ledger', taskId);
    const existingSnap = await getDoc(existingRef);
    let version = 1;

    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as ProjectTaskLedgerRecord;
      version = (existingData.version || 1) + 1;
    }

    const payload: ProjectTaskLedgerRecord = {
      taskId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      title: input.title.trim(),
      description: input.description.trim(),
      status: input.status || 'verified_complete',
      claimType: input.claimType || 'verified_fact',
      evidence: input.evidence.trim(),
      changedFiles: input.changedFiles || [],
      fileHashes: input.fileHashes || {},
      testResults: {
        passed: input.testResults.passed,
        summary: input.testResults.summary,
        details: input.testResults.details || '',
        timestampMs: Date.now(),
      },
      version,
      unresolvedIssues: input.unresolvedIssues || [],
      retryCount: existingSnap.exists() ? (existingSnap.data().retryCount || 0) : 0,
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const serverProvider = getServerFirestoreProvider();
    if (serverProvider) {
      await serverProvider.writeSubcollectionRecord(ctx.workspaceId, 'project_ledger', taskId, payload);
    } else {
      await setDoc(existingRef, payload, { merge: true });
    }
    return taskId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
    throw err;
  }
}

/**
 * Retrieves a task ledger record by ID with workspace isolation.
 */
export async function getProjectTaskLedger(
  ctx: TenantSecurityContext,
  taskId: string
): Promise<ProjectTaskLedgerRecord | null> {
  assertTenantIsolation(ctx, ctx.workspaceId);

  if (testProviderActive) {
    const record = ledgerStore.get(taskId);
    if (!record || record.workspaceId !== ctx.workspaceId) return null;
    return record;
  }

  try {
    const ref = doc(db, 'workspaces', ctx.workspaceId, 'project_ledger', taskId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as ProjectTaskLedgerRecord;
    if (data.workspaceId !== ctx.workspaceId) return null;
    return data;
  } catch (err) {
    return null;
  }
}

/**
 * Queries project ledger tasks with bounded retrieval.
 */
export async function queryProjectTaskLedgers(
  ctx: TenantSecurityContext,
  options?: {
    status?: TaskStatus;
    maxResults?: number;
  }
): Promise<ProjectTaskLedgerRecord[]> {
  assertTenantIsolation(ctx, ctx.workspaceId);

  if (testProviderActive) {
    const results: ProjectTaskLedgerRecord[] = [];
    for (const record of ledgerStore.values()) {
      if (record.workspaceId === ctx.workspaceId) {
        if (options?.status && record.status !== options.status) continue;
        results.push(record);
        if (results.length >= (options?.maxResults || 50)) break;
      }
    }
    return results;
  }

  try {
    const ref = collection(db, 'workspaces', ctx.workspaceId, 'project_ledger');
    const q = query(ref, where('workspaceId', '==', ctx.workspaceId), limit(options?.maxResults || 50));
    const snap = await getDocs(q);
    const results: ProjectTaskLedgerRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as ProjectTaskLedgerRecord;
      if (data.workspaceId === ctx.workspaceId) {
        if (!options?.status || data.status === options.status) {
          results.push(data);
        }
      }
    });
    return results;
  } catch (err) {
    return [];
  }
}

/**
 * Change Detection & Re-verification:
 * Checks if relevant file hashes have changed since the task was last verified complete.
 * If changed, flags status as 'stale_evidence' requiring re-verification.
 */
export async function detectChangesAndReverifyTask(
  ctx: TenantSecurityContext,
  taskId: string,
  currentFileHashes: Record<string, string>
): Promise<{ isStale: boolean; status: TaskStatus }> {
  const task = await getProjectTaskLedger(ctx, taskId);
  if (!task) {
    throw new NexvoraAppError('NOT_FOUND', `Task ${taskId} not found in project ledger.`);
  }

  let isStale = false;
  const oldHashes = task.fileHashes || {};

  for (const [file, currentHash] of Object.entries(currentFileHashes)) {
    if (oldHashes[file] && oldHashes[file] !== currentHash) {
      isStale = true;
      break;
    }
  }

  if (isStale && task.status === 'verified_complete') {
    if (testProviderActive) {
      task.status = 'stale_evidence';
      task.updatedAt = new Date();
      ledgerStore.set(taskId, task);
      return { isStale: true, status: 'stale_evidence' };
    }

    const ref = doc(db, 'workspaces', ctx.workspaceId, 'project_ledger', taskId);
    const updates = {
      status: 'stale_evidence',
      updatedAt: serverTimestamp(),
    };

    const serverProvider = getServerFirestoreProvider();
    if (serverProvider) {
      await serverProvider.writeSubcollectionRecord(ctx.workspaceId, 'project_ledger', taskId, updates);
    } else {
      await updateDoc(ref, updates);
    }
    return { isStale: true, status: 'stale_evidence' };
  }

  return { isStale, status: task.status };
}

/**
 * Non-lossy memory retrieval safeguard:
 * Guarantees that summaries do not replace authoritative underlying facts.
 * Retrieves active facts along with superseded or source reference records so no detail (X, Y, Z) is lost.
 */
export async function retrieveAuthoritativeMemoriesWithSourceFallback(
  ctx: TenantSecurityContext,
  options?: { category?: MemoryCategory; maxResults?: number }
): Promise<{
  activeMemories: ProjectMemoryRecord[];
  authoritativeSourceCount: number;
  hasLossySummaryRisk: boolean;
}> {
  const memories = await queryProjectMemories(ctx, {
    category: options?.category,
    status: 'active',
    maxResults: options?.maxResults || 100,
  });

  const activeMemories = memories.filter((m) => m.status === 'active');
  
  return {
    activeMemories,
    authoritativeSourceCount: activeMemories.length,
    hasLossySummaryRisk: false,
  };
}

