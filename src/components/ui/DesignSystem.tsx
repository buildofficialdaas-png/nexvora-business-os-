import React, { useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Lock,
  Search,
  X,
  Loader2,
} from 'lucide-react';
import type { BusinessTypeConfig } from '../../config/businessTypes';

/**
 * Semantic status classification for consistent enterprise badges.
 */
export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function resolveStatusTone(status: string): StatusTone {
  const s = (status || '').toLowerCase();
  if (
    s.includes('paid') ||
    s.includes('active') ||
    s.includes('completed') ||
    s.includes('delivered') ||
    s.includes('converted') ||
    s.includes('approved') ||
    s.includes('matched') ||
    s.includes('posted') ||
    s.includes('resolved') ||
    s.includes('closed') ||
    s.includes('verified') ||
    s.includes('in stock') ||
    s.includes('available') ||
    s.includes('on_track')
  ) {
    return 'success';
  }
  if (
    s.includes('overdue') ||
    s.includes('cancel') ||
    s.includes('reject') ||
    s.includes('fail') ||
    s.includes('shortage') ||
    s.includes('critical') ||
    s.includes('breach') ||
    s.includes('disposed') ||
    s.includes('suspended') ||
    s.includes('out of stock') ||
    s.includes('refunded')
  ) {
    return 'danger';
  }
  if (
    s.includes('pending') ||
    s.includes('progress') ||
    s.includes('partial') ||
    s.includes('quality') ||
    s.includes('review') ||
    s.includes('low') ||
    s.includes('maintenance') ||
    s.includes('repair') ||
    s.includes('warning') ||
    s.includes('paused') ||
    s.includes('trial') ||
    s.includes('packed') ||
    s.includes('qualified') ||
    s.includes('proposal')
  ) {
    return 'warning';
  }
  if (
    s.includes('scheduled') ||
    s.includes('planned') ||
    s.includes('shipped') ||
    s.includes('sent') ||
    s.includes('open') ||
    s.includes('new') ||
    s.includes('confirmed')
  ) {
    return 'info';
  }
  return 'neutral';
}

export const StatusBadge: React.FC<{
  status: string;
  tone?: StatusTone;
  className?: string;
}> = ({ status, tone, className = '' }) => {
  const resolved = tone ?? resolveStatusTone(status);

  const toneStyles: Record<
    StatusTone,
    { wrapper: string; dot: string }
  > = {
    success: {
      wrapper:
        'border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-medium',
      dot: 'bg-emerald-500 dark:bg-emerald-400',
    },
    warning: {
      wrapper:
        'border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 font-medium',
      dot: 'bg-amber-500 dark:bg-amber-400',
    },
    danger: {
      wrapper:
        'border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300 font-medium',
      dot: 'bg-rose-500 dark:bg-rose-400',
    },
    info: {
      wrapper:
        'border-sky-200 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300 font-medium',
      dot: 'bg-sky-500 dark:bg-sky-400',
    },
    neutral: {
      wrapper:
        'border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-medium',
      dot: 'bg-slate-400',
    },
  };

  const style = toneStyles[resolved];

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs border whitespace-nowrap ${style.wrapper} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
      <span>{status}</span>
    </span>
  );
};

export interface PageHeaderProps {
  badge?: string;
  title: string;
  description: string;
  businessConfig?: BusinessTypeConfig;
  isReadOnly?: boolean;
  effectiveRole?: string;
  actions?: React.ReactNode;
  metaRight?: React.ReactNode;
  titleStyle?: React.CSSProperties;
  descriptionStyle?: React.CSSProperties;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  badge,
  title,
  description,
  isReadOnly,
  effectiveRole,
  actions,
  metaRight,
  titleStyle,
  descriptionStyle,
}) => {
  return (
    <header className="border-b border-slate-200 dark:border-slate-800/80 pb-5 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          {badge && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded text-xs font-medium bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80">
                {badge}
              </span>
              {isReadOnly && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs border border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 font-medium">
                  <Lock className="w-3 h-3" />
                  <span>Read-Only Mode ({effectiveRole || 'viewer'})</span>
                </span>
              )}
            </div>
          )}
          <h1
            className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white font-display"
            style={titleStyle}
          >
            {title}
          </h1>
          <p
            className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-3xl leading-relaxed"
            style={descriptionStyle}
          >
            {description}
          </p>
        </div>

        {(actions || metaRight) && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {metaRight}
            {actions}
          </div>
        )}
      </div>
    </header>
  );
};

export interface KpiCardItem {
  label: string;
  value: string | number;
  sublabel?: React.ReactNode;
  badge?: React.ReactNode;
  tone?: 'default' | 'emerald' | 'amber' | 'rose' | 'sky';
}

export const KpiCard: React.FC<KpiCardItem> = ({
  label,
  value,
  sublabel,
  badge,
  tone = 'default',
}) => {
  const valueToneClass =
    tone === 'emerald'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'amber'
      ? 'text-amber-700 dark:text-amber-400'
      : tone === 'rose'
      ? 'text-rose-700 dark:text-rose-400'
      : tone === 'sky'
      ? 'text-sky-700 dark:text-sky-400'
      : 'text-slate-900 dark:text-white';

  return (
    <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/50 shadow-xs flex flex-col justify-between gap-2 transition-shadow hover:shadow-sm">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate tracking-wide">
          {label}
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>
      <div
        title={String(value)}
        className={`font-bold font-display tabular-nums tracking-tight whitespace-nowrap overflow-hidden text-ellipsis ${
          String(value).length > 7 ? 'text-base sm:text-lg lg:text-xl' : 'text-2xl sm:text-3xl'
        } ${valueToneClass}`}
      >
        {value}
      </div>
      {sublabel && (
        <div className="text-xs text-slate-500 dark:text-slate-400 font-normal truncate">
          {sublabel}
        </div>
      )}
    </div>
  );
};

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  count?: number | string;
  icon?: React.ComponentType<{ className?: string }>;
}

export function SegmentedTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  activeTextClass = 'text-emerald-600 dark:text-emerald-400',
}: {
  tabs: SegmentedTabItem<T>[];
  activeTab: T;
  onChange: (id: T) => void;
  activeTextClass?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label="Module Views"
      className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800/90 pb-2.5"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              isActive
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700/90 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900/40 border border-transparent'
            }`}
          >
            {Icon && (
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? activeTextClass : 'text-slate-400 dark:text-slate-500'
                }`}
              />
            )}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`px-1.5 py-0.2 rounded text-[11px] font-mono tabular-nums ${
                  isActive
                    ? 'bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
                    : 'bg-slate-100 dark:bg-slate-900/70 text-slate-500'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface FilterToolbarProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  filters?: React.ReactNode;
  rightActions?: React.ReactNode;
  resultCount?: number;
  totalCount?: number;
}

export const FilterToolbar: React.FC<FilterToolbarProps> = ({
  searchQuery,
  onSearchChange,
  searchPlaceholder = 'Search by code, title, party, or status...',
  filters,
  rightActions,
  resultCount,
  totalCount,
}) => {
  return (
    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/35 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full pl-8 pr-8 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-slate-400 dark:focus:border-slate-600 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}
      </div>

      <div className="flex flex-wrap items-center justify-between md:justify-end gap-2.5">
        {resultCount !== undefined && (
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Showing <strong className="text-slate-900 dark:text-white font-semibold">{resultCount}</strong>
            {totalCount !== undefined && totalCount !== resultCount
              ? ` of ${totalCount}`
              : ''}{' '}
            records
          </span>
        )}
        {rightActions}
      </div>
    </div>
  );
};

export type EmptyStateVariant =
  | 'inventory'
  | 'customers'
  | 'invoices'
  | 'expenses'
  | 'default';

const EmptyIllustration: React.FC<{ variant: EmptyStateVariant }> = ({ variant }) => {
  switch (variant) {
    case 'inventory':
      return (
        <svg viewBox="0 0 120 96" className="w-24 h-20 mx-auto" fill="none" aria-hidden="true">
          <rect x="20" y="28" width="80" height="54" rx="8" className="fill-slate-100 dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="2" />
          <path d="M20 42H100" className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="2" />
          <path d="M46 28L52 16H68L74 28" className="fill-emerald-500/10 stroke-emerald-500" strokeWidth="2" strokeLinejoin="round" />
          <rect x="34" y="52" width="24" height="6" rx="3" className="fill-emerald-500/40" />
          <rect x="34" y="64" width="42" height="5" rx="2.5" className="fill-slate-300 dark:fill-slate-700" />
          <circle cx="88" cy="60" r="10" className="fill-emerald-500/15 stroke-emerald-500" strokeWidth="2" />
          <path d="M84 60L87 63L92 57" className="stroke-emerald-500" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'customers':
      return (
        <svg viewBox="0 0 120 96" className="w-24 h-20 mx-auto" fill="none" aria-hidden="true">
          <circle cx="48" cy="36" r="14" className="fill-sky-500/15 stroke-sky-500" strokeWidth="2" />
          <path d="M24 76C24 62.7452 34.7452 52 48 52C61.2548 52 72 62.7452 72 76" className="fill-slate-100 dark:fill-slate-900 stroke-sky-500" strokeWidth="2" strokeLinecap="round" />
          <circle cx="80" cy="40" r="10" className="fill-emerald-500/15 stroke-emerald-500" strokeWidth="2" />
          <path d="M68 74C70 64 76 58 84 58C92 58 98 64 98 74" className="stroke-emerald-500/70" strokeWidth="2" strokeLinecap="round" />
          <circle cx="94" cy="24" r="7" className="fill-emerald-500/20 stroke-emerald-500" strokeWidth="1.75" />
          <path d="M94 21V27M91 24H97" className="stroke-emerald-500" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      );
    case 'invoices':
      return (
        <svg viewBox="0 0 120 96" className="w-24 h-20 mx-auto" fill="none" aria-hidden="true">
          <rect x="30" y="14" width="60" height="68" rx="6" className="fill-slate-100 dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="2" />
          <rect x="42" y="26" width="24" height="6" rx="3" className="fill-emerald-500/50" />
          <rect x="42" y="40" width="36" height="4" rx="2" className="fill-slate-300 dark:fill-slate-700" />
          <rect x="42" y="50" width="28" height="4" rx="2" className="fill-slate-300 dark:fill-slate-700" />
          <rect x="42" y="64" width="36" height="6" rx="3" className="fill-sky-500/30" />
          <circle cx="88" cy="70" r="12" className="fill-emerald-500/20 stroke-emerald-500" strokeWidth="2" />
          <path d="M84 70H92M88 66V74" className="stroke-emerald-500" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'expenses':
      return (
        <svg viewBox="0 0 120 96" className="w-24 h-20 mx-auto" fill="none" aria-hidden="true">
          <rect x="24" y="24" width="72" height="48" rx="8" className="fill-slate-100 dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="2" />
          <path d="M36 56L50 42L62 50L82 32" className="stroke-amber-500" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="82" cy="32" r="4" className="fill-amber-500" />
          <rect x="36" y="62" width="48" height="3" rx="1.5" className="fill-slate-300 dark:fill-slate-700" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 120 96" className="w-24 h-20 mx-auto" fill="none" aria-hidden="true">
          <rect x="22" y="22" width="76" height="52" rx="8" className="fill-slate-100 dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700" strokeWidth="2" />
          <path d="M22 36H98" className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="2" />
          <circle cx="32" cy="29" r="2.5" className="fill-slate-400" />
          <circle cx="40" cy="29" r="2.5" className="fill-slate-400" />
          <rect x="34" y="46" width="52" height="5" rx="2.5" className="fill-emerald-500/35" />
          <rect x="34" y="58" width="34" height="5" rx="2.5" className="fill-slate-300 dark:fill-slate-700" />
        </svg>
      );
  }
};

export const EmptyStatePanel: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  disabled?: boolean;
  variant?: EmptyStateVariant;
}> = ({ title, description, actionLabel, onAction, disabled, variant = 'default' }) => {
  return (
    <div className="p-8 sm:p-10 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40 text-center max-w-xl mx-auto my-6 space-y-3.5">
      <EmptyIllustration variant={variant} />
      <div className="space-y-1.5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-md mx-auto">
          {description}
        </p>
      </div>
      {actionLabel && onAction && (
        <div className="pt-1">
          <button
            type="button"
            disabled={disabled}
            onClick={onAction}
            className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md cursor-pointer disabled:opacity-40 transition-colors shadow-xs"
          >
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
};

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`skeleton-shimmer rounded-md ${className}`}
  />
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div
    aria-label="Loading records"
    className="border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/40 rounded-lg overflow-hidden"
  >
    <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 grid grid-cols-6 gap-4">
      <SkeletonBlock className="h-3.5 w-20" />
      <SkeletonBlock className="h-3.5 w-32 col-span-2" />
      <SkeletonBlock className="h-3.5 w-24" />
      <SkeletonBlock className="h-3.5 w-16 ml-auto" />
      <SkeletonBlock className="h-3.5 w-20 ml-auto" />
    </div>
    <div className="divide-y divide-slate-200/70 dark:divide-slate-800/60">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="p-4 grid grid-cols-6 gap-4 items-center">
          <div className="space-y-1.5">
            <SkeletonBlock className="h-3.5 w-20" />
            <SkeletonBlock className="h-2.5 w-14" />
          </div>
          <div className="space-y-1.5 col-span-2">
            <SkeletonBlock className="h-3.5 w-44" />
            <SkeletonBlock className="h-2.5 w-28" />
          </div>
          <SkeletonBlock className="h-5 w-20 rounded-full" />
          <SkeletonBlock className="h-3.5 w-16 ml-auto" />
          <SkeletonBlock className="h-7 w-24 ml-auto" />
        </div>
      ))}
    </div>
  </div>
);

export const DashboardSkeleton: React.FC<{ fullScreen?: boolean }> = ({ fullScreen = false }) => (
  <div
    aria-label="Loading NEXVORA workspace"
    className={`${
      fullScreen ? 'min-h-screen bg-slate-50 dark:bg-[#090d16] p-6 sm:p-8' : 'w-full'
    } max-w-7xl mx-auto space-y-6`}
  >
    {/* Welcome Banner Skeleton */}
    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-2.5">
        <SkeletonBlock className="h-3 w-32" />
        <SkeletonBlock className="h-7 w-64" />
        <SkeletonBlock className="h-3.5 w-80 max-w-full" />
      </div>
      <div className="flex gap-2">
        <SkeletonBlock className="h-9 w-32" />
        <SkeletonBlock className="h-9 w-32" />
      </div>
    </div>

    {/* Quick Actions Row Skeleton */}
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 flex items-center gap-3"
        >
          <SkeletonBlock className="h-9 w-9 rounded-lg shrink-0" />
          <div className="space-y-1.5 flex-1">
            <SkeletonBlock className="h-3.5 w-24" />
            <SkeletonBlock className="h-2.5 w-16" />
          </div>
        </div>
      ))}
    </div>

    {/* 4 KPI Cards Skeleton */}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3"
        >
          <div className="flex justify-between">
            <SkeletonBlock className="h-3.5 w-24" />
            <SkeletonBlock className="h-4 w-4 rounded-full" />
          </div>
          <SkeletonBlock className="h-7 w-28" />
          <SkeletonBlock className="h-3 w-36" />
        </div>
      ))}
    </div>

    {/* Chart Panel Skeleton */}
    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <SkeletonBlock className="h-4 w-48" />
          <SkeletonBlock className="h-3 w-64" />
        </div>
        <SkeletonBlock className="h-8 w-32" />
      </div>
      <SkeletonBlock className="h-52 w-full rounded-lg" />
    </div>
  </div>
);

export const LoadingStatePanel: React.FC<{
  title?: string;
  subtitle?: string;
  showTableSkeleton?: boolean;
}> = ({
  title = 'Synchronizing Workspace Ledger...',
  subtitle = 'Loading real-time tenant records.',
  showTableSkeleton = true,
}) => {
  if (showTableSkeleton) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <Loader2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 animate-spin" />
          <span className="font-semibold text-slate-900 dark:text-white">{title}</span>
          <span className="hidden sm:inline font-mono text-[11px]">{subtitle}</span>
        </div>
        <TableSkeleton rows={5} />
      </div>
    );
  }

  return (
    <div className="p-8 rounded-lg border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/30 flex flex-col items-center justify-center text-center gap-2.5">
      <Loader2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 animate-spin" />
      <div className="text-xs font-semibold text-slate-900 dark:text-white">{title}</div>
      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">{subtitle}</div>
    </div>
  );
};

export interface ConfirmDestructiveModalProps {
  open: boolean;
  title: string;
  description: string;
  recordLabel?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDestructiveModal: React.FC<ConfirmDestructiveModalProps> = ({
  open,
  title,
  description,
  recordLabel,
  confirmLabel = 'Confirm Delete',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="destructive-modal-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4 shadow-xl">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-md bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h2
              id="destructive-modal-title"
              className="text-sm font-bold text-slate-900 dark:text-white"
            >
              {title}
            </h2>
            {recordLabel && (
              <div className="text-xs font-mono text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 px-2 py-1 rounded truncate">
                {recordLabel}
              </div>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-0.5">
              {description}
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer disabled:opacity-50 transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="px-4 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-md cursor-pointer disabled:opacity-50 transition-colors shadow-xs"
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
export interface ConfirmConsequentialModalProps {
  open: boolean;
  title: string;
  description: string;
  recordLabel?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  tone?: 'emerald' | 'sky' | 'amber';
}

export const ConfirmConsequentialModal: React.FC<ConfirmConsequentialModalProps> = ({
  open,
  title,
  description,
  recordLabel,
  confirmLabel = 'Confirm Action',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
  tone = 'emerald',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const toneClasses = {
    emerald: {
      iconBg: 'bg-emerald-50 dark:bg-emerald-500/10',
      iconBorder: 'border-emerald-200 dark:border-emerald-500/30',
      iconText: 'text-emerald-600 dark:text-emerald-400',
      buttonBg: 'bg-emerald-600 hover:bg-emerald-500',
    },
    sky: {
      iconBg: 'bg-sky-50 dark:bg-sky-500/10',
      iconBorder: 'border-sky-200 dark:border-sky-500/30',
      iconText: 'text-sky-600 dark:text-sky-400',
      buttonBg: 'bg-sky-600 hover:bg-sky-500',
    },
    amber: {
      iconBg: 'bg-amber-50 dark:bg-amber-500/10',
      iconBorder: 'border-amber-200 dark:border-amber-500/30',
      iconText: 'text-amber-600 dark:text-amber-400',
      buttonBg: 'bg-amber-600 hover:bg-amber-500',
    },
  };

  const style = toneClasses[tone];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="consequential-modal-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4 shadow-xl">
        <div className="flex items-start gap-3">
          <div className={`p-2.5 rounded-md border shrink-0 ${style.iconBg} ${style.iconBorder} ${style.iconText}`}>
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h2 id="consequential-modal-title" className="text-sm font-bold text-slate-900 dark:text-white">
              {title}
            </h2>
            {recordLabel && (
              <div className="text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 rounded truncate">
                {recordLabel}
              </div>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-0.5">
              {description}
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer disabled:opacity-50 transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`px-4 py-1.5 text-xs font-semibold text-white rounded-md cursor-pointer disabled:opacity-50 transition-colors shadow-sm ${style.buttonBg}`}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
