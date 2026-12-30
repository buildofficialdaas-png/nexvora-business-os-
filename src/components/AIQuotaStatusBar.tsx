/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Sparkles, AlertTriangle, ShieldCheck, Zap } from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import { getMonthlyAiQueryUsage } from '../services/aiMonthlyQuotaService';
import { auth } from '../lib/firebase';

export const AIQuotaStatusBar: React.FC = () => {
  const { activeWorkspace, records, notify } = useTenant();
  const [tokenUsage, setTokenUsage] = useState<{ used: number; limit: number; remaining: number }>({
    used: 0,
    limit: 50000,
    remaining: 50000,
  });
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const notifiedCriticalRef = useRef<string | null>(null);

  const entitlements = useMemo(
    () =>
      getPlanEntitlements(
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus
      ),
    [activeWorkspace?.planId, activeWorkspace?.subscriptionStatus]
  );

  const monthlyAiUsage = useMemo(
    () =>
      getMonthlyAiQueryUsage(
        activeWorkspace?.workspaceId || '',
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus,
        records || []
      ),
    [
      activeWorkspace?.workspaceId,
      activeWorkspace?.planId,
      activeWorkspace?.subscriptionStatus,
      records,
    ]
  );

  useEffect(() => {
    if (!activeWorkspace?.workspaceId) return;

    const fetchUsage = async () => {
      try {
        if (!auth.currentUser) return;
        const token = await auth.currentUser.getIdToken();
        setLoading(true);
        const startTime = performance.now();
        const res = await fetch(`/api/v1/ai/usage?workspaceId=${encodeURIComponent(activeWorkspace.workspaceId)}`, {
          headers: {
            'Authorization': `Bearer ${token}`,
            'x-nexvora-workspace-id': activeWorkspace.workspaceId,
          },
        });
        const latency = Math.round(performance.now() - startTime);
        setLastLatencyMs(latency);

        if (res.ok) {
          const data = await res.json().catch(() => null);
          const usedValue = typeof data?.totalTokensToday === 'number' ? data.totalTokensToday : data?.used;
          const limitValue = data?.dailyTokenLimit || data?.limit || 50000;
          if (data?.ok && typeof usedValue === 'number') {
            const limit = limitValue;
            const used = usedValue;
            const remaining = Math.max(0, limit - used);
            setTokenUsage({ used, limit, remaining });

            const percentage = Math.min(100, Math.round((used / limit) * 100));
            const notificationKey = `${activeWorkspace.workspaceId}_${Math.floor(used / 5000)}`;

            if (percentage >= 90 && notifiedCriticalRef.current !== notificationKey) {
              notifiedCriticalRef.current = notificationKey;
              notify(
                'warning',
                'AI Quota Nearing Limit',
                `Daily Gemini AI token usage has reached ${percentage}% (${used.toLocaleString()} / ${limit.toLocaleString()} tokens). Operations may fall back to deterministic mode soon.`
              );
            }
          }
        }
      } catch {
        // Keep current quota readout without faking numbers
      } finally {
        setLoading(false);
      }
    };

    void fetchUsage();
    const interval = setInterval(() => void fetchUsage(), 30000);
    return () => clearInterval(interval);
  }, [activeWorkspace?.workspaceId, notify]);

  const percentage = monthlyAiUsage.isUnlimited
    ? Math.min(100, Math.round((tokenUsage.used / tokenUsage.limit) * 100))
    : monthlyAiUsage.percentUsed;
  const isNearingLimit = percentage >= 75;
  const isCritical = percentage >= 90 || monthlyAiUsage.isExceeded;
  const tierBadgeText = entitlements.isTrialActive
    ? 'Enterprise Trial'
    : entitlements.effectivePlan.name.replace('NEXVORA ', '');

  return (
    <div className="mx-3 my-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 backdrop-blur-sm text-xs space-y-2 shadow-2xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Gemini AI Quota</span>
        </div>
        <div className="flex items-center space-x-1 font-mono text-[10px] text-slate-500 dark:text-slate-400" title="API round-trip latency">
          <Zap className="w-3 h-3 text-amber-500 dark:text-amber-400" />
          <span>{lastLatencyMs !== null ? `${lastLatencyMs}ms` : '—'}</span>
        </div>
      </div>

      <div className="w-full bg-slate-200 dark:bg-slate-800/80 rounded-full h-1.5 overflow-hidden">
        <div
          className={`h-full transition-all duration-500 rounded-full ${
            isCritical
              ? 'bg-rose-500'
              : isNearingLimit
              ? 'bg-amber-400'
              : 'bg-emerald-500'
          }`}
          style={{ width: `${Math.max(4, percentage)}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[10px] text-slate-600 dark:text-slate-400">
        <span>
          {monthlyAiUsage.isUnlimited
            ? `${monthlyAiUsage.used} queries/mo (∞)`
            : `${monthlyAiUsage.used} / ${monthlyAiUsage.limit} queries/mo`}
        </span>
        {isCritical ? (
          <span className="flex items-center text-rose-600 dark:text-rose-400 space-x-1">
            <AlertTriangle className="w-3 h-3" />
            <span>Near Limit</span>
          </span>
        ) : (
          <span className="flex items-center text-emerald-600 dark:text-emerald-400 space-x-1">
            <ShieldCheck className="w-3 h-3" />
            <span>{tierBadgeText}</span>
          </span>
        )}
      </div>
    </div>
  );
};
