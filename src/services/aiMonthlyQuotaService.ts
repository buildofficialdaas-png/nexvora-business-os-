import { getPlanEntitlements } from '../config/subscriptionPlans';
import { NexvoraAppError } from '../lib/errors';
import type { WorkspaceRecord } from '../types/domain';

const AI_QUOTA_STORAGE_PREFIX = 'nexvora_ai_monthly_queries_v1';

export function getCurrentMonthKey(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function getStorageKey(workspaceId: string, monthKey: string): string {
  return `${AI_QUOTA_STORAGE_PREFIX}:${workspaceId}:${monthKey}`;
}

function readPersistedMonthlyCount(workspaceId: string, monthKey: string): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem(getStorageKey(workspaceId, monthKey));
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function writePersistedMonthlyCount(workspaceId: string, monthKey: string, count: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getStorageKey(workspaceId, monthKey), String(Math.max(0, Math.floor(count))));
  } catch {
    // Ignore storage quota exceptions cleanly
  }
}

/**
 * Computes current month's AI query consumption for a workspace using persisted
 * local counters and any workspace `ai_usage_log` audit entries in the active month.
 */
export function getMonthlyAiQueryUsage(
  workspaceId: string,
  planId: string,
  subscriptionStatus?: string,
  records: WorkspaceRecord[] = [],
  now: Date = new Date()
): {
  monthKey: string;
  used: number;
  limit: number;
  remaining: number;
  isUnlimited: boolean;
  isExceeded: boolean;
  percentUsed: number;
  planTier: string;
} {
  const entitlements = getPlanEntitlements(planId, subscriptionStatus);
  const monthKey = getCurrentMonthKey(now);

  const persistedCount = readPersistedMonthlyCount(workspaceId, monthKey);
  const logCount = records.filter(
    (r) =>
      (r.module as string) === 'ai_usage_log' &&
      (r.dateIso || '').startsWith(monthKey)
  ).length;

  const used = Math.max(persistedCount, logCount);
  const limit = entitlements.monthlyAiQueriesLimit;
  const isUnlimited = !Number.isFinite(limit);
  const remaining = isUnlimited ? Infinity : Math.max(0, limit - used);
  const isExceeded = !isUnlimited && used >= limit;
  const percentUsed = isUnlimited
    ? 0
    : limit > 0
      ? Math.min(100, Math.round((used / limit) * 100))
      : 100;

  return {
    monthKey,
    used,
    limit,
    remaining,
    isUnlimited,
    isExceeded,
    percentUsed,
    planTier: entitlements.effectivePlan.name,
  };
}

/**
 * Checks whether the active subscription allows another AI query this billing month
 * and increments the monthly workspace usage meter when permitted.
 */
export function consumeMonthlyAiQueryQuota(
  workspaceId: string,
  planId: string,
  subscriptionStatus?: string,
  records: WorkspaceRecord[] = [],
  now: Date = new Date()
): {
  used: number;
  limit: number;
  remaining: number;
  isUnlimited: boolean;
} {
  const snapshot = getMonthlyAiQueryUsage(
    workspaceId,
    planId,
    subscriptionStatus,
    records,
    now
  );

  if (snapshot.isExceeded) {
    throw new NexvoraAppError(
      'SUBSCRIPTION_AI_QUOTA_EXCEEDED',
      `Your ${snapshot.planTier} monthly AI query quota (${snapshot.used}/${snapshot.limit} queries in ${snapshot.monthKey}) has been reached. Upgrade your subscription to unlock higher or unlimited AI queries.`,
      {
        used: snapshot.used,
        limit: snapshot.limit,
        monthKey: snapshot.monthKey,
      }
    );
  }

  const nextUsed = snapshot.used + 1;
  writePersistedMonthlyCount(workspaceId, snapshot.monthKey, nextUsed);

  return {
    used: nextUsed,
    limit: snapshot.limit,
    remaining: snapshot.isUnlimited ? Infinity : Math.max(0, snapshot.limit - nextUsed),
    isUnlimited: snapshot.isUnlimited,
  };
}

export function resetMonthlyAiQueryUsageForTests(
  workspaceId: string,
  now: Date = new Date()
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getStorageKey(workspaceId, getCurrentMonthKey(now)));
  } catch {
    // Ignore
  }
}
