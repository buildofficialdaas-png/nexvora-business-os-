import React from 'react';
import { ArrowRight, CheckCircle2, Crown, Lock, Sparkles } from 'lucide-react';
import type { PlanTier } from '../../config/subscriptionPlans';

interface SubscriptionUpgradeGateProps {
  featureTitle: string;
  featureDescription: string;
  requiredTier: 'growth' | 'enterprise';
  currentTier: PlanTier;
  highlights?: string[];
  onUpgradeClick: () => void;
  compact?: boolean;
  className?: string;
}

const TIER_META: Record<'growth' | 'enterprise', { label: string; priceLabel: string; accent: string }> = {
  growth: {
    label: 'NEXVORA Growth',
    priceLabel: '₹899/mo',
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
  enterprise: {
    label: 'NEXVORA Enterprise',
    priceLabel: '₹1,999/mo',
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
};

export const SubscriptionUpgradeGate: React.FC<SubscriptionUpgradeGateProps> = ({
  featureTitle,
  featureDescription,
  requiredTier,
  currentTier,
  highlights = [],
  onUpgradeClick,
  compact = false,
  className = '',
}) => {
  const targetMeta = TIER_META[requiredTier];
  const currentPlanLabel =
    currentTier === 'starter'
      ? 'Starter (₹389/mo)'
      : currentTier === 'growth'
        ? 'Growth (₹899/mo)'
        : currentTier === 'enterprise'
          ? 'Enterprise'
          : '20-Day Enterprise Trial';

  if (compact) {
    return (
      <div
        className={`rounded-lg border border-amber-500/35 bg-amber-50/90 dark:bg-amber-950/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-md bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0 mt-0.5">
            <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {featureTitle}
              </span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-900/10 dark:bg-slate-900 text-slate-700 dark:text-amber-300 border border-amber-500/30">
                Requires {targetMeta.label} ({targetMeta.priceLabel})
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {featureDescription}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onUpgradeClick}
          className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
        >
          <Crown className="w-3.5 h-3.5" />
          <span>Upgrade Plan</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 sm:p-8 shadow-sm ${className}`}
    >
      <div className="max-w-2xl mx-auto text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
          {requiredTier === 'enterprise' ? (
            <Sparkles className="w-6 h-6 text-cyan-600 dark:text-cyan-400" />
          ) : (
            <Lock className="w-6 h-6 text-amber-600 dark:text-amber-400" />
          )}
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            <span>Current Plan: {currentPlanLabel}</span>
            <span>→</span>
            <span className={`font-semibold ${targetMeta.accent}`}>
              {targetMeta.label} ({targetMeta.priceLabel})
            </span>
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            {featureTitle}
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {featureDescription}
          </p>
        </div>

        {highlights.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left pt-2">
            {highlights.map((item) => (
              <div
                key={item}
                className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-700 dark:text-slate-200"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        )}

        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onUpgradeClick}
            className="px-5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
          >
            <Crown className="w-4 h-4" />
            <span>Upgrade to {targetMeta.label} ({targetMeta.priceLabel})</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
