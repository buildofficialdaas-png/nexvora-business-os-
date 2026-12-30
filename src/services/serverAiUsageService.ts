/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getFirestore } from 'firebase-admin/firestore';
import { getFirebaseAdminApp } from '../security/serverAuth.ts';
import firebaseConfig from '../../firebase-applet-config.json';
import { getServerFirestoreProvider } from './serverFirestoreRegistry.ts';
import { getInMemoryFirestoreTestStore } from '../lib/firebase.ts';
import type { WorkspaceRecord } from '../types/domain.ts';
import { NexvoraAppError } from '../lib/errors.ts';
import { getPlanEntitlements } from '../config/subscriptionPlans.ts';

export const DAILY_TOKEN_LIMIT = 50000;
export const COST_PER_1K_INPUT_USD = 0.000075;
export const COST_PER_1K_OUTPUT_USD = 0.000300;

export interface AiDailyUsageStatus {
  workspaceId: string;
  dateIso: string;
  dailyTokenLimit: number;
  totalTokensToday: number;
  tokensRemainingToday: number;
  quotaExceeded: boolean;
  totalRequestsToday: number;
  successfulRequestsToday: number;
  failedRequestsToday: number;
  estimatedCostUsdToday: number;
  resetAtIso: string;
}

export interface AiReservationResult {
  reservationId: string;
  allowed: boolean;
  tokensRemaining: number;
  dailyTokenLimit: number;
  reason?: string;
  resetAtIso: string;
}

interface ActiveReservation {
  reservationId: string;
  workspaceId: string;
  tokensReserved: number;
  dateIso: string;
  expiresAtMs: number;
}

// In-Memory Mutex & Reservation Registry to prevent race conditions during concurrent AI queries
const workspaceMutexes = new Map<string, Promise<unknown>>();
const activeReservations = new Map<string, ActiveReservation>();

// In-Memory cache for test environments or rapid reads (synchronized with Firestore)
const serverDailyUsageCache = new Map<string, {
  dateIso: string;
  totalTokens: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  estimatedCostUsd: number;
  lastUpdatedMs: number;
}>();

export function calculateCostUsd(inputTokens: number, outputTokens: number): number {
  const cost = (inputTokens / 1000) * COST_PER_1K_INPUT_USD + (outputTokens / 1000) * COST_PER_1K_OUTPUT_USD;
  return Math.round(cost * 100000) / 100000;
}

export function getNextMidnightUtcIso(referenceTimeMs?: number): string {
  const now = referenceTimeMs !== undefined ? new Date(referenceTimeMs) : new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}

export function getDateIso(referenceTimeMs?: number): string {
  const now = referenceTimeMs !== undefined ? new Date(referenceTimeMs) : new Date();
  return now.toISOString().slice(0, 10);
}

/**
 * Serializes operations per workspace to guarantee atomic usage checks and reservations.
 */
async function withWorkspaceLock<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
  const currentLock = workspaceMutexes.get(workspaceId) || Promise.resolve();
  let release: () => void = () => {};
  const nextLock = new Promise<void>((resolve) => {
    release = resolve;
  });

  workspaceMutexes.set(workspaceId, currentLock.then(() => nextLock));

  try {
    await currentLock;
    return await fn();
  } finally {
    release();
    if (workspaceMutexes.get(workspaceId) === nextLock) {
      workspaceMutexes.delete(workspaceId);
    }
  }
}

/**
 * Reads or restores authoritative daily AI token consumption from Firestore for the given date.
 */
export async function getAuthoritativeAiUsage(
  workspaceId: string,
  referenceTimeMs?: number
): Promise<AiDailyUsageStatus> {
  const dateIso = getDateIso(referenceTimeMs);
  const resetAtIso = getNextMidnightUtcIso(referenceTimeMs);
  const cacheKey = `${workspaceId}:${dateIso}`;

  // 1. Clean up expired reservations
  const nowMs = referenceTimeMs !== undefined ? referenceTimeMs : Date.now();
  for (const [resId, res] of activeReservations.entries()) {
    if (res.workspaceId === workspaceId && (nowMs > res.expiresAtMs || res.dateIso !== dateIso)) {
      activeReservations.delete(resId);
    }
  }

  // 2. Query Authoritative Storage
  let dailyRecord: WorkspaceRecord | null = null;
  const dailyDocId = `ai_daily_${dateIso}`;

  const serverProvider = getServerFirestoreProvider();
  if (serverProvider) {
    try {
      dailyRecord = await serverProvider.readNotification(workspaceId, dailyDocId);
    } catch {
      dailyRecord = null;
    }
  }

  // If serverProvider did not find it, check admin Firestore if available
  if (!dailyRecord) {
    try {
      const app = getFirebaseAdminApp();
      const firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
      const snap = await firestore
        .collection('workspaces')
        .doc(workspaceId)
        .collection('records')
        .doc(dailyDocId)
        .get();
      if (snap.exists) {
        dailyRecord = snap.data() as WorkspaceRecord;
      }
    } catch {
      // Non-fatal fallback
    }
  }

  // Check In-Memory Firestore Test Store (for Node tests)
  if (!dailyRecord) {
    const memStore = getInMemoryFirestoreTestStore();
    if (memStore) {
      const memDoc = memStore.get(`workspaces/${workspaceId}/records/${dailyDocId}`);
      if (memDoc) {
        dailyRecord = memDoc as WorkspaceRecord;
      }
    }
  }

  let totalTokens = 0;
  let totalRequests = 0;
  let successfulRequests = 0;
  let failedRequests = 0;
  let estimatedCostUsd = 0;

  if (dailyRecord) {
    totalTokens = Number(dailyRecord.quantity) || 0;
    estimatedCostUsd = Number(dailyRecord.amount) || 0;
    if (dailyRecord.notes) {
      try {
        const meta = JSON.parse(dailyRecord.notes);
        totalRequests = Number(meta.totalRequests) || 0;
        successfulRequests = Number(meta.successfulRequests) || 0;
        failedRequests = Number(meta.failedRequests) || 0;
      } catch {
        totalRequests = 1;
        successfulRequests = dailyRecord.status === 'Completed' ? 1 : 0;
      }
    }
  } else {
    // If daily aggregate does not exist, check if cache has it
    const cached = serverDailyUsageCache.get(cacheKey);
    if (cached) {
      totalTokens = cached.totalTokens;
      totalRequests = cached.totalRequests;
      successfulRequests = cached.successfulRequests;
      failedRequests = cached.failedRequests;
      estimatedCostUsd = cached.estimatedCostUsd;
    } else {
      let foundInCache = false;
      if (referenceTimeMs === undefined) {
        for (const [key, val] of serverDailyUsageCache.entries()) {
          if (key.startsWith(`${workspaceId}:`)) {
            totalTokens = val.totalTokens;
            totalRequests = val.totalRequests;
            successfulRequests = val.successfulRequests;
            failedRequests = val.failedRequests;
            estimatedCostUsd = val.estimatedCostUsd;
            foundInCache = true;
            break;
          }
        }
      }

      if (!foundInCache) {
        // Scan existing records subcollection for today to seed initial aggregate
      let recordsToScan: WorkspaceRecord[] = [];
      if (serverProvider) {
        try {
          recordsToScan = await serverProvider.readWorkspaceRecords(workspaceId);
        } catch {
          recordsToScan = [];
        }
      }
      if (recordsToScan.length === 0) {
        const memStore = getInMemoryFirestoreTestStore();
        if (memStore) {
          const prefix = `workspaces/${workspaceId}/records/`;
          for (const [k, v] of memStore.entries()) {
            if (k.startsWith(prefix) && v && (v as WorkspaceRecord).workspaceId === workspaceId) {
              recordsToScan.push(v as WorkspaceRecord);
            }
          }
        }
      }

      const todayLogs = recordsToScan.filter(
        (r) =>
          r.workspaceId === workspaceId &&
          r.module === ('ai_usage_log' as any) &&
          r.dateIso === dateIso &&
          !r.recordId.startsWith('ai_daily_')
      );

        for (const log of todayLogs) {
          totalRequests += 1;
          if (log.status === 'Completed') successfulRequests += 1;
          else failedRequests += 1;
          totalTokens += Number(log.quantity) || 0;
          estimatedCostUsd += Number(log.amount) || 0;
        }
      }
    }
  }

  // Update in-memory cache
  serverDailyUsageCache.set(cacheKey, {
    dateIso,
    totalTokens,
    totalRequests,
    successfulRequests,
    failedRequests,
    estimatedCostUsd,
    lastUpdatedMs: nowMs,
  });

  const tokensRemainingToday = Math.max(0, DAILY_TOKEN_LIMIT - totalTokens);
  const quotaExceeded = totalTokens >= DAILY_TOKEN_LIMIT;

  return {
    workspaceId,
    dateIso,
    dailyTokenLimit: DAILY_TOKEN_LIMIT,
    totalTokensToday: totalTokens,
    tokensRemainingToday,
    quotaExceeded,
    totalRequestsToday: totalRequests,
    successfulRequestsToday: successfulRequests,
    failedRequestsToday: failedRequests,
    estimatedCostUsdToday: Math.round(estimatedCostUsd * 100000) / 100000,
    resetAtIso,
  };
}

/**
 * Concurrency-Safe Token Reservation.
 * Atomically checks the daily usage and temporarily reserves tokens for an in-flight AI request.
 * Prevents race conditions when multiple requests hit near the quota limit simultaneously.
 */
export async function reserveAiTokens(
  workspaceId: string,
  estimatedTokens: number,
  referenceTimeMs?: number
): Promise<AiReservationResult> {
  return withWorkspaceLock(workspaceId, async () => {
    const usage = await getAuthoritativeAiUsage(workspaceId, referenceTimeMs);
    const dateIso = usage.dateIso;
    const nowMs = referenceTimeMs !== undefined ? referenceTimeMs : Date.now();

    // Sum currently active uncommitted reservations for this workspace today
    let reservedSum = 0;
    for (const [_, res] of activeReservations.entries()) {
      if (res.workspaceId === workspaceId && res.dateIso === dateIso && res.expiresAtMs > nowMs) {
        reservedSum += res.tokensReserved;
      }
    }

    const availableTokens = Math.max(0, DAILY_TOKEN_LIMIT - (usage.totalTokensToday + reservedSum));

    if (usage.quotaExceeded || availableTokens < estimatedTokens) {
      return {
        reservationId: '',
        allowed: false,
        tokensRemaining: availableTokens,
        dailyTokenLimit: DAILY_TOKEN_LIMIT,
        reason: `DAILY_QUOTA_EXCEEDED: Workspace "${workspaceId}" has reached the daily limit of ${DAILY_TOKEN_LIMIT.toLocaleString()} tokens. Usage resets at midnight UTC.`,
        resetAtIso: usage.resetAtIso,
      };
    }

    const reservationId = `res_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    activeReservations.set(reservationId, {
      reservationId,
      workspaceId,
      tokensReserved: estimatedTokens,
      dateIso,
      expiresAtMs: nowMs + 45000, // 45s safety timeout
    });

    return {
      reservationId,
      allowed: true,
      tokensRemaining: availableTokens - estimatedTokens,
      dailyTokenLimit: DAILY_TOKEN_LIMIT,
      resetAtIso: usage.resetAtIso,
    };
  });
}

/**
 * Releases an uncommitted reservation (e.g. if the request failed before dispatch).
 */
export function releaseAiReservation(workspaceId: string, reservationId: string): void {
  if (reservationId && activeReservations.has(reservationId)) {
    activeReservations.delete(reservationId);
  }
}

export interface CommitAiUsageParams {
  workspaceId: string;
  ownerId: string;
  actorUid: string;
  reservationId?: string;
  modelName: string;
  featureCategory: string;
  promptText: string;
  responseText: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  success: boolean;
  errorMessage?: string;
  referenceTimeMs?: number;
}

/**
 * Authoritatively settles AI token consumption and writes persistent Firestore records.
 * Atomic and concurrency-safe.
 */
export async function commitAiUsage(
  params: CommitAiUsageParams
): Promise<{ totalTokensToday: number; tokensRemainingToday: number; quotaExceeded: boolean }> {
  return withWorkspaceLock(params.workspaceId, async () => {
    // 1. Release active reservation
    if (params.reservationId) {
      activeReservations.delete(params.reservationId);
    }

    const dateIso = getDateIso(params.referenceTimeMs);
    const nowMs = params.referenceTimeMs !== undefined ? params.referenceTimeMs : Date.now();
    const cacheKey = `${params.workspaceId}:${dateIso}`;

    // Read current state
    const currentUsage = await getAuthoritativeAiUsage(params.workspaceId, params.referenceTimeMs);

    const actualTokensUsed = Math.max(0, params.inputTokens + params.outputTokens);
    const callCostUsd = calculateCostUsd(params.inputTokens, params.outputTokens);

    const newTotalTokens = currentUsage.totalTokensToday + actualTokensUsed;
    const newTotalRequests = currentUsage.totalRequestsToday + 1;
    const newSuccessful = currentUsage.successfulRequestsToday + (params.success ? 1 : 0);
    const newFailed = currentUsage.failedRequestsToday + (params.success ? 0 : 1);
    const newEstimatedCost = Math.round((currentUsage.estimatedCostUsdToday + callCostUsd) * 100000) / 100000;

    // Update Cache
    serverDailyUsageCache.set(cacheKey, {
      dateIso,
      totalTokens: newTotalTokens,
      totalRequests: newTotalRequests,
      successfulRequests: newSuccessful,
      failedRequests: newFailed,
      estimatedCostUsd: newEstimatedCost,
      lastUpdatedMs: nowMs,
    });

    // 2. Persist Authoritative Daily Document in Firestore
    const dailyDocId = `ai_daily_${dateIso}`;
    const dailyRecordPayload: WorkspaceRecord = {
      recordId: dailyDocId,
      workspaceId: params.workspaceId,
      ownerId: params.ownerId,
      module: 'ai_usage_log' as any,
      code: `DAILY-AI-${dateIso}`,
      title: `Daily AI Token Quota (${dateIso})`,
      subtitle: `${newTotalTokens.toLocaleString()} / ${DAILY_TOKEN_LIMIT.toLocaleString()} tokens consumed`,
      status: newTotalTokens >= DAILY_TOKEN_LIMIT ? 'Exceeded' : 'Active',
      category: 'ai_quota_metering',
      priority: newTotalTokens >= DAILY_TOKEN_LIMIT ? 'high' : 'medium',
      amount: newEstimatedCost,
      taxAmount: params.latencyMs,
      quantity: newTotalTokens,
      minThreshold: DAILY_TOKEN_LIMIT,
      balance: Math.max(0, DAILY_TOKEN_LIMIT - newTotalTokens),
      partyName: 'Nexvora AI Gateway',
      partyEmail: '',
      referenceCode: dateIso,
      dateIso,
      notes: JSON.stringify({
        totalRequests: newTotalRequests,
        successfulRequests: newSuccessful,
        failedRequests: newFailed,
        lastModel: params.modelName,
        lastFeature: params.featureCategory,
        lastUpdatedMs: nowMs,
      }),
      createdAt: new Date(nowMs).toISOString() as any,
      updatedAt: new Date(nowMs).toISOString() as any,
    };

    // 3. Write Itemized Event Record for Auditability
    const eventDocId = `aiu_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const eventRecordPayload: WorkspaceRecord = {
      recordId: eventDocId,
      workspaceId: params.workspaceId,
      ownerId: params.ownerId,
      module: 'ai_usage_log' as any,
      code: `AIU-${Date.now().toString().slice(-6)}`,
      title: `AI Call — ${params.featureCategory} (${params.modelName})`,
      subtitle: `${params.inputTokens} in / ${params.outputTokens} out · ${params.latencyMs}ms`,
      status: params.success ? 'Completed' : 'Failed',
      category: params.featureCategory,
      priority: params.success ? 'medium' : 'high',
      amount: callCostUsd,
      taxAmount: params.latencyMs,
      quantity: actualTokensUsed,
      minThreshold: params.success ? 1 : 0,
      balance: Math.max(0, DAILY_TOKEN_LIMIT - newTotalTokens),
      partyName: params.modelName,
      partyEmail: '',
      referenceCode: params.success ? 'OK' : 'ERR',
      dateIso,
      notes: `Prompt: "${params.promptText.slice(0, 300)}"\nError: ${params.errorMessage || 'None'}`,
      createdAt: new Date(nowMs).toISOString() as any,
      updatedAt: new Date(nowMs).toISOString() as any,
    };

    // Store in Server Provider or In-Memory Test Store
    const serverProvider = getServerFirestoreProvider();
    if (serverProvider) {
      try {
        await serverProvider.updateRecord(params.workspaceId, dailyDocId, dailyRecordPayload);
        await serverProvider.updateRecord(params.workspaceId, eventDocId, eventRecordPayload);
      } catch (err) {
        console.warn('[ServerAiUsage] Error persisting to server provider:', err);
      }
    }

    // Check In-Memory Firestore Test Store (for Node tests)
    const memStore = getInMemoryFirestoreTestStore();
    if (memStore) {
      memStore.set(`workspaces/${params.workspaceId}/records/${dailyDocId}`, { ...dailyRecordPayload });
      memStore.set(`workspaces/${params.workspaceId}/records/${eventDocId}`, { ...eventRecordPayload });
    }

    // Direct Firebase Admin SDK write if available
    try {
      const app = getFirebaseAdminApp();
      const firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
      const wsCol = firestore.collection('workspaces').doc(params.workspaceId).collection('records');
      await wsCol.doc(dailyDocId).set(dailyRecordPayload, { merge: true });
      await wsCol.doc(eventDocId).set(eventRecordPayload, { merge: true });
    } catch {
      // In offline / unit-test environments without GCP credentials, cache and memStore ensure persistence
    }

    const tokensRemainingToday = Math.max(0, DAILY_TOKEN_LIMIT - newTotalTokens);
    return {
      totalTokensToday: newTotalTokens,
      tokensRemainingToday,
      quotaExceeded: newTotalTokens >= DAILY_TOKEN_LIMIT,
    };
  });
}

/**
 * Resets memory state for testing purposes only. Does not alter production databases.
 */
export function resetDailyUsageStateForTesting(workspaceId?: string): void {
  if (workspaceId) {
    workspaceMutexes.delete(workspaceId);
    for (const [resId, res] of activeReservations.entries()) {
      if (res.workspaceId === workspaceId) activeReservations.delete(resId);
    }
    for (const key of serverDailyUsageCache.keys()) {
      if (key.startsWith(`${workspaceId}:`)) serverDailyUsageCache.delete(key);
    }
  } else {
    workspaceMutexes.clear();
    activeReservations.clear();
    serverDailyUsageCache.clear();
  }
}


// ============================================================================
// AUTHORITATIVE MONTHLY PLAN QUOTA + PER-USER DAILY CAP (server-side, Firestore-backed)
// Replaces the old browser-localStorage meter, which any user could reset.
// Counts ONLY real, successful-intent AI calls: a slot is reserved before the call and
// REFUNDED when the call fails or falls back to canned output.
// ============================================================================

export const USER_DAILY_REQUEST_CAP = Math.max(1, Number(process.env.AI_USER_DAILY_REQUEST_CAP) || 100);

export type MonthlyQuotaDenial = 'MONTHLY_QUOTA_EXCEEDED' | 'USER_DAILY_CAP_EXCEEDED' | 'QUOTA_UNAVAILABLE';

export interface MonthlyQuotaReservation {
  allowed: boolean;
  code?: MonthlyQuotaDenial;
  reason?: string;
  used: number;
  limit: number;
  monthKey: string;
}

function monthKeyFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

interface MonthlyMeta {
  userDaily: Record<string, number>;
  lastUpdatedMs: number;
}

function parseMonthlyMeta(notes: unknown): MonthlyMeta {
  try {
    const parsed = JSON.parse(String(notes || '{}'));
    return {
      userDaily: parsed && typeof parsed.userDaily === 'object' && parsed.userDaily ? parsed.userDaily : {},
      lastUpdatedMs: Number(parsed?.lastUpdatedMs) || 0,
    };
  } catch {
    return { userDaily: {}, lastUpdatedMs: 0 };
  }
}

function isHumanActor(actorUid: string): boolean {
  return Boolean(actorUid) && !actorUid.startsWith('sys_') && actorUid !== 'system_autopilot';
}

export async function reserveMonthlyAiQuery(
  workspaceId: string,
  actorUid: string
): Promise<MonthlyQuotaReservation> {
  const nowMs = Date.now(); // ALWAYS server time — never client supplied
  const monthKey = monthKeyFromMs(nowMs);
  const dateIso = getDateIso(nowMs);

  // Unit-test harness only (in-memory store active): no Firestore plan lookup available.
  if (getInMemoryFirestoreTestStore() !== null) {
    return { allowed: true, used: 0, limit: Infinity, monthKey };
  }

  try {
    const app = getFirebaseAdminApp();
    const firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    const wsRef = firestore.collection('workspaces').doc(workspaceId);
    const ref = wsRef.collection('records').doc(`ai_monthly_${monthKey}`);

    return await firestore.runTransaction(async (tx) => {
      const [wsSnap, snap] = await Promise.all([tx.get(wsRef), tx.get(ref)]);
      if (!wsSnap.exists) {
        return { allowed: false, code: 'QUOTA_UNAVAILABLE' as const, reason: 'Workspace not found.', used: 0, limit: 0, monthKey };
      }
      const ws = wsSnap.data() || {};
      const entitlements = getPlanEntitlements(String(ws.planId || 'trial_20'), String(ws.subscriptionStatus || 'trial'));
      const limit = entitlements.monthlyAiQueriesLimit;

      const data = snap.exists ? snap.data() || {} : {};
      const used = Number(data.quantity) || 0;
      const meta = parseMonthlyMeta(data.notes);
      const userKey = `${actorUid}:${dateIso}`;
      const userCount = Number(meta.userDaily[userKey]) || 0;

      if (Number.isFinite(limit) && used >= limit) {
        return {
          allowed: false,
          code: 'MONTHLY_QUOTA_EXCEEDED' as const,
          reason: `MONTHLY_QUOTA_EXCEEDED: Your ${entitlements.effectivePlan.name} plan allows ${limit} AI queries per month (${used}/${limit} used in ${monthKey}). Upgrade your plan for more.`,
          used,
          limit,
          monthKey,
        };
      }
      if (isHumanActor(actorUid) && userCount >= USER_DAILY_REQUEST_CAP) {
        return {
          allowed: false,
          code: 'USER_DAILY_CAP_EXCEEDED' as const,
          reason: `USER_DAILY_CAP_EXCEEDED: Daily AI request limit per user (${USER_DAILY_REQUEST_CAP}) reached. Try again tomorrow.`,
          used,
          limit,
          monthKey,
        };
      }

      // Keep only today's per-user counters (bounded document size).
      const nextUserDaily: Record<string, number> = {};
      for (const [k, v] of Object.entries(meta.userDaily)) {
        if (k.endsWith(`:${dateIso}`)) nextUserDaily[k] = Number(v) || 0;
      }
      if (isHumanActor(actorUid)) nextUserDaily[userKey] = userCount + 1;

      const nextUsed = used + 1;
      tx.set(
        ref,
        {
          recordId: `ai_monthly_${monthKey}`,
          workspaceId,
          ownerId: String(ws.ownerId || ''),
          module: 'ai_usage_log',
          code: `MONTHLY-AI-${monthKey}`,
          title: `Monthly AI Query Meter (${monthKey})`,
          subtitle: `${nextUsed} AI queries used this month`,
          status: Number.isFinite(limit) && nextUsed >= limit ? 'Exceeded' : 'Active',
          category: 'ai_monthly_metering',
          priority: 'medium',
          amount: 0,
          taxAmount: 0,
          quantity: nextUsed,
          minThreshold: Number.isFinite(limit) ? limit : 0,
          balance: Number.isFinite(limit) ? Math.max(0, limit - nextUsed) : 0,
          partyName: 'Nexvora AI Gateway',
          partyEmail: '',
          referenceCode: monthKey,
          dateIso: `${monthKey}-01`,
          notes: JSON.stringify({ userDaily: nextUserDaily, lastUpdatedMs: nowMs }),
          createdAt: data.createdAt || new Date(nowMs).toISOString(),
          updatedAt: new Date(nowMs).toISOString(),
        },
        { merge: true }
      );
      return { allowed: true, used: nextUsed, limit, monthKey };
    });
  } catch (err) {
    // FAIL CLOSED: if the authoritative meter cannot be read/written we do NOT allow uncounted AI spend.
    console.error('[ServerAiUsage] Monthly quota unavailable (failing closed):', err);
    return {
      allowed: false,
      code: 'QUOTA_UNAVAILABLE',
      reason: 'QUOTA_UNAVAILABLE: AI usage metering is temporarily unavailable. Please retry shortly.',
      used: 0,
      limit: 0,
      monthKey,
    };
  }
}

/** Refund a reserved monthly slot when the AI call failed or only produced fallback output. */
export async function refundMonthlyAiQuery(workspaceId: string, actorUid: string): Promise<void> {
  if (getInMemoryFirestoreTestStore() !== null) return;
  const nowMs = Date.now();
  const monthKey = monthKeyFromMs(nowMs);
  const dateIso = getDateIso(nowMs);
  try {
    const app = getFirebaseAdminApp();
    const firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    const ref = firestore.collection('workspaces').doc(workspaceId).collection('records').doc(`ai_monthly_${monthKey}`);
    await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const data = snap.data() || {};
      const meta = parseMonthlyMeta(data.notes);
      const userKey = `${actorUid}:${dateIso}`;
      if (meta.userDaily[userKey]) meta.userDaily[userKey] = Math.max(0, meta.userDaily[userKey] - 1);
      tx.set(
        ref,
        {
          quantity: Math.max(0, (Number(data.quantity) || 0) - 1),
          notes: JSON.stringify({ userDaily: meta.userDaily, lastUpdatedMs: nowMs }),
          updatedAt: new Date(nowMs).toISOString(),
        },
        { merge: true }
      );
    });
  } catch (err) {
    console.warn('[ServerAiUsage] Failed to refund monthly AI slot:', err);
  }
}

/** Read-only monthly usage for the UI meter. */
export async function getMonthlyAiUsage(workspaceId: string): Promise<{ monthKey: string; used: number; limit: number | null }> {
  const monthKey = monthKeyFromMs(Date.now());
  try {
    const app = getFirebaseAdminApp();
    const firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    const wsRef = firestore.collection('workspaces').doc(workspaceId);
    const [wsSnap, snap] = await Promise.all([wsRef.get(), wsRef.collection('records').doc(`ai_monthly_${monthKey}`).get()]);
    const ws = wsSnap.data() || {};
    const limit = getPlanEntitlements(String(ws.planId || 'trial_20'), String(ws.subscriptionStatus || 'trial')).monthlyAiQueriesLimit;
    return { monthKey, used: Number((snap.data() || {}).quantity) || 0, limit: Number.isFinite(limit) ? limit : null };
  } catch {
    return { monthKey, used: 0, limit: null };
  }
}
