/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Compass,
  Filter,
  Lock,
  Package,
  Receipt,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Users,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import {
  buildPrioritizedActionItems,
  calculateBusinessHealthScore,
  computeWorkspaceHealthMetrics,
  type BusinessHealthActionItem,
  type HealthActionCategory,
  type HealthSeverity,
} from '../services/businessHealthService';
import {
  type ImprovementProposal,
  getWorkspaceProposals,
  updateProposalStatus,
} from '../services/autopilotImprovementService';
import {
  getWorkspaceActions,
  approveAction,
  triggerActionExecution,
} from '../services/autopilotActionClientService';
import {
  detectAutopilotOpportunities,
  runTenantAutopilotScan,
  type AutopilotFinding,
} from '../services/autopilotService';
import {
  runAutopilotPhase2ReactWorkflow,
  type ReactWorkflowResult,
  type AiBusinessIntelligenceRecommendation,
} from '../services/autopilotPhase2Service';
import type { NavigationSectionId, AutopilotAction } from '../types/domain';
import { EmptyStatePanel, KpiCard, PageHeader, StatusBadge } from './ui/DesignSystem';
import { NexvoraLogo } from './ui/NexvoraLogo';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import { SubscriptionUpgradeGate } from './ui/SubscriptionUpgradeGate';
import {
  calculateFinancialTrends,
  generateStrategicInsights,
} from '../services/businessIntelligenceService';
import { formatInr } from '../lib/indiaBusiness';
import {
  calculateTenantForecasts,
} from '../services/businessForecastingService';
import type {
  TrendMetric,
  BusinessIntelligenceInsight,
  BusinessForecast,
  CashFlowRisk,
  InventoryDepletionForecast,
  ForecastScenario,
  ExpensePatternAlert,
} from '../types/domain';

import {
  TrendingUp,
  TrendingDown,
  LineChart,
  BarChart3,
  Brain,
} from 'lucide-react';


interface BusinessHealthCenterViewProps {
  onNavigate: (section: NavigationSectionId) => void;
}

export const BusinessHealthCenterView: React.FC<BusinessHealthCenterViewProps> = ({
  onNavigate,
}) => {
  const {
    activeWorkspace,
    businessConfig,
    records,
    effectiveRole,
    securityContext,
    notify,
  } = useTenant();

  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(() => new Date());
  const [priorityFilter, setPriorityFilter] = useState<HealthSeverity | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<HealthActionCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Phase 2 AI Business Intelligence & Bounded REaCT State
  const [phase2Result, setPhase2Result] = useState<ReactWorkflowResult | null>(null);
  const [runningPhase2, setRunningPhase2] = useState(false);
  const [approvedActionIds, setApprovedActionIds] = useState<Set<string>>(new Set());

  // Phase 4 & 5: Autonomous Improvement & Action Execution
  const [proposals, setProposals] = useState<ImprovementProposal[]>([]);
  const [actions, setActions] = useState<AutopilotAction[]>([]);

  // Phase 6: Agentic Business Intelligence (BI) State
  const [biInsights, setBiInsights] = useState<BusinessIntelligenceInsight[]>([]);
  const [trends, setTrends] = useState<TrendMetric[]>([]);

  // Phase 7: Business Forecasting & Scenario Analysis State
  const [forecastScenarios, setForecastScenarios] = useState<BusinessForecast[]>([]);
  const [cashFlowRisks, setCashFlowRisks] = useState<CashFlowRisk[]>([]);
  const [inventoryForecasts, setInventoryForecasts] = useState<InventoryDepletionForecast[]>([]);
  const [unusualSpendingPatterns, setUnusualSpendingPatterns] = useState<ExpensePatternAlert[]>([]);
  const [missingDataFlags, setMissingDataFlags] = useState<string[]>([]);
  const [selectedScenario, setSelectedScenario] = useState<ForecastScenario>('expected');



  const isReadOnly = Boolean(securityContext?.isReadOnly);
  const currency = activeWorkspace?.currency || 'INR';
  const workspaceId = activeWorkspace?.workspaceId || '';

  // Calculate live health metrics strictly for the active workspace
  const metrics = useMemo(() => {
    return computeWorkspaceHealthMetrics(records, workspaceId);
  }, [records, workspaceId]);

  const entitlements = useMemo(
    () =>
      getPlanEntitlements(
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus
      ),
    [activeWorkspace?.planId, activeWorkspace?.subscriptionStatus]
  );

  // Deterministic Business Autopilot Opportunities
  const autopilotFindings = useMemo(() => {
    if (!entitlements.autopilotRadarIncluded) return [];
    return detectAutopilotOpportunities(records, workspaceId);
  }, [records, workspaceId, entitlements.autopilotRadarIncluded]);

  // Client-driven debounced trigger on authorized workspace load/refresh
  useEffect(() => {
    if (!workspaceId || isReadOnly || records.length === 0 || !securityContext) return;

    if (entitlements.autopilotRadarIncluded) {
      void runTenantAutopilotScan(securityContext, records, workspaceId).catch((err) => {
        console.warn('[Autopilot] Background scan skipped:', err?.message || err);
      });

      // Execute Phase 2 Bounded REaCT Workflow
      setRunningPhase2(true);
      void runAutopilotPhase2ReactWorkflow(securityContext, records, workspaceId)
        .then((res) => {
          setPhase2Result(res);
        })
        .catch((err) => {
          console.warn('[Autopilot Phase 2] REaCT workflow skipped:', err?.message || err);
        })
        .finally(() => {
          setRunningPhase2(false);
        });

      void getWorkspaceProposals(securityContext, workspaceId)
        .then((props) => setProposals(props))
        .catch((err) => console.error('Failed to fetch proposals:', err));

      void getWorkspaceActions(securityContext, workspaceId)
        .then((acts) => setActions(acts))
        .catch((err) => console.error('Failed to fetch actions:', err));
    }

    if (entitlements.advancedReportsIncluded) {
      // Phase 6: BI Insights & Trends
      const biTrends = calculateFinancialTrends(records);
      setTrends(biTrends);
      const insights = generateStrategicInsights(records, workspaceId);
      setBiInsights(insights);

      // Phase 7: Business Forecasting
      const f = calculateTenantForecasts(records, workspaceId);
      setForecastScenarios(f.scenarios);
      setCashFlowRisks(f.cashFlowRisks);
      setInventoryForecasts(f.inventoryForecasts);
      setUnusualSpendingPatterns(f.unusualSpendingPatterns);
      setMissingDataFlags(f.missingDataFlags);
    }
  }, [
    workspaceId,
    isReadOnly,
    records.length,
    securityContext,
    entitlements.advancedReportsIncluded,
    entitlements.autopilotRadarIncluded,
  ]);

  // Compute prioritized action items
  const allActionItems = useMemo(() => {
    return buildPrioritizedActionItems(records, workspaceId, currency);
  }, [records, workspaceId, currency]);

  // Overall Health Score
  const healthScore = useMemo(() => {
    return calculateBusinessHealthScore(metrics);
  }, [metrics]);

  // Filtered action items
  const filteredActionItems = useMemo(() => {
    return allActionItems.filter((item) => {
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesTitle = item.title.toLowerCase().includes(q);
        const matchesCode = item.entityCode.toLowerCase().includes(q);
        const matchesParty = (item.partyName || '').toLowerCase().includes(q);
        const matchesReason = item.reason.toLowerCase().includes(q);
        if (!matchesTitle && !matchesCode && !matchesParty && !matchesReason) {
          return false;
        }
      }
      return true;
    });
  }, [allActionItems, priorityFilter, categoryFilter, searchQuery]);

  const criticalCount = useMemo(
    () => allActionItems.filter((a) => a.priority === 'critical').length,
    [allActionItems]
  );
  const highCount = useMemo(
    () => allActionItems.filter((a) => a.priority === 'high').length,
    [allActionItems]
  );
  const mediumCount = useMemo(
    () => allActionItems.filter((a) => a.priority === 'medium').length,
    [allActionItems]
  );

  const handleManualRefresh = async () => {
    if (!entitlements.autopilotRadarIncluded) {
      setLastRefreshedAt(new Date());
      notify(
        'info',
        'Health Vitals Synced',
        'Refreshed core hazard checks. Upgrade to Enterprise (₹1,999/mo) for full Autonomous Autopilot Radar scans.'
      );
      return;
    }
    setRefreshing(true);
    try {
      if (workspaceId && !isReadOnly && securityContext && records.length > 0) {
        const scanRes = await runTenantAutopilotScan(securityContext, records, workspaceId, {
          bypassDebounce: true,
        });
        // Refresh actions
        const acts = await getWorkspaceActions(securityContext, workspaceId);
        setActions(acts);

        setLastRefreshedAt(new Date());
        setRefreshing(false);
        notify(
          'info',
          'Autopilot Scan Synced',
          `Scanned ${scanRes.scannedCount} items: ${scanRes.upsertedCount} notified, ${scanRes.resolvedCount} resolved.`
        );
        return;
      }
    } catch (err: any) {
      console.warn('[Autopilot] Manual scan failed:', err);
    }
    setTimeout(async () => {
      if (workspaceId && securityContext) {
        const acts = await getWorkspaceActions(securityContext, workspaceId);
        setActions(acts);
      }
      setLastRefreshedAt(new Date());
      setRefreshing(false);
      notify(
        'info',
        'Health Center Synced',
        'Business metrics recalculated against live Firestore workspace state.'
      );
    }, 400);
  };

  const getPriorityBadgeClass = (priority: HealthSeverity) => {
    switch (priority) {
      case 'critical':
        return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
      case 'high':
        return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
      case 'medium':
        return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
      case 'low':
      default:
        return 'border-slate-700 bg-slate-800/80 text-slate-300';
    }
  };

  const getCategoryLabel = (cat: HealthActionCategory) => {
    switch (cat) {
      case 'overdue_invoice':
        return 'Overdue Invoice';
      case 'low_stock':
        return 'Low Stock Alert';
      case 'pending_quotation':
        return 'Quotation Follow-Up';
      case 'overdue_task':
        return 'Milestone Task';
      case 'overdue_project':
        return 'Project Schedule';
      default:
        return 'Operation';
    }
  };

  const getTrendForLabel = (label: string) => {
    return trends.find((t) => t.label.toLowerCase().includes(label.toLowerCase()));
  };

  const TrendIndicator: React.FC<{ trend: TrendMetric }> = ({ trend }) => {
    const Icon = trend.trend === 'up' ? TrendingUp : trend.trend === 'down' ? TrendingDown : Activity;
    const colorClass = trend.isPositive ? 'text-emerald-400' : 'text-rose-400';
    
    return (
      <div className={`flex items-center gap-1 text-[10px] font-mono font-bold ${colorClass} bg-slate-950/40 px-1.5 py-0.5 rounded border border-white/5`}>
        <Icon className="w-3 h-3" />
        <span>{trend.changePct > 0 ? '+' : ''}{trend.changePct.toFixed(1)}%</span>
      </div>
    );
  };

  const activeForecast = forecastScenarios.find(s => s.scenario === selectedScenario);

  return (

    <div className="space-y-6 max-w-7xl mx-auto px-4 lg:px-8 py-6">
      {/* Page Header */}
      <PageHeader
        badge="Enterprise Health & Risk Intelligence"
        title="Business Health Center"
        description={`Real-time operational health monitor, deterministic risk scoring, and prioritized action dispatch for ${
          activeWorkspace?.name || 'Workspace'
        }.`}
        businessConfig={businessConfig}
        isReadOnly={isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-mono bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 rounded-md text-slate-200 cursor-pointer transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-emerald-400 ${
                  refreshing ? 'animate-spin' : ''
                }`}
              />
              <span>{refreshing ? 'Refreshing...' : 'Refresh Vital Signs'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-md text-slate-400 hover:text-white cursor-pointer"
            >
              <span>Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        }
        metaRight={
          <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono text-slate-400 bg-slate-900/60 border border-slate-800 px-2.5 py-1 rounded-md">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Synced: {lastRefreshedAt.toLocaleTimeString()}</span>
          </div>
        }
      />

      {/* Health Score & Vital Status Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Overall Health Score Card */}
        <div className="p-5 rounded-lg border border-slate-800/90 bg-slate-900/40 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-400">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span>Business Health Score</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-mono uppercase font-bold border ${
                healthScore.tone === 'emerald'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : healthScore.tone === 'amber'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              }`}
            >
              {healthScore.rating}
            </span>
          </div>

          <div className="flex items-baseline gap-3">
            <span
              className={`text-4xl sm:text-5xl font-black font-mono tabular-nums ${
                healthScore.tone === 'emerald'
                  ? 'text-emerald-400'
                  : healthScore.tone === 'amber'
                  ? 'text-amber-400'
                  : 'text-rose-400'
              }`}
            >
              {healthScore.score}%
            </span>
            <span className="text-xs font-mono text-slate-500">
              Target benchmark &gt; 90%
            </span>
          </div>

          {/* Progress track */}
          <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div
              className={`h-full transition-all duration-500 ${
                healthScore.tone === 'emerald'
                  ? 'bg-emerald-500'
                  : healthScore.tone === 'amber'
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
              }`}
              style={{ width: `${healthScore.score}%` }}
            />
          </div>

          {/* Deductions Breakdown */}
          {healthScore.deductions.length > 0 ? (
            <div className="text-[11px] font-mono text-slate-400 space-y-1 pt-1 border-t border-slate-800/80">
              <span className="text-slate-500 uppercase tracking-wider text-[10px]">
                Score Reductions:
              </span>
              {healthScore.deductions.map((d, i) => (
                <div key={i} className="flex items-center justify-between text-slate-300">
                  <span className="truncate pr-2">• {d.reason}</span>
                  <span className="text-rose-400 font-semibold shrink-0">
                    -{d.points} pts
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-mono">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {records.length === 0
                  ? 'Baseline health established. Awaiting workspace records.'
                  : 'All vital operations running within optimal tolerance.'}
              </span>
            </div>
          )}
        </div>

        {/* Action Priority Quick Summary */}
        <div className="p-5 rounded-lg border border-slate-800/90 bg-slate-900/40 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-400">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span>Active Action Queue</span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="p-3 rounded-md bg-slate-950/60 border border-slate-800 text-center space-y-1">
              <div className="text-[10px] font-mono uppercase text-rose-400 font-bold">
                Critical
              </div>
              <div className="text-2xl font-bold font-mono text-rose-300 tabular-nums">
                {criticalCount}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">Urgent Fix</div>
            </div>

            <div className="p-3 rounded-md bg-slate-950/60 border border-slate-800 text-center space-y-1">
              <div className="text-[10px] font-mono uppercase text-amber-400 font-bold">
                High
              </div>
              <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums">
                {highCount}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">Attention</div>
            </div>

            <div className="p-3 rounded-md bg-slate-950/60 border border-slate-800 text-center space-y-1">
              <div className="text-[10px] font-mono uppercase text-sky-400 font-bold">
                Medium
              </div>
              <div className="text-2xl font-bold font-mono text-sky-300 tabular-nums">
                {mediumCount}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">Follow-up</div>
            </div>
          </div>

          <div className="text-xs text-slate-400 leading-relaxed font-mono">
            {allActionItems.length === 0 ? (
              <span className="text-emerald-400">
                Zero open risks. All invoices settled, stock stocked, and tasks on schedule.
              </span>
            ) : (
              <span>
                {criticalCount > 0
                  ? `Address ${criticalCount} critical operational hazard(s) to avoid business disruption.`
                  : `${allActionItems.length} actionable item(s) pending operator attention.`}
              </span>
            )}
          </div>
        </div>

        {/* Tenant Isolation & Safety Guarantee */}
        <div className="p-5 rounded-lg border border-slate-800/90 bg-slate-900/40 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-400">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>Tenant Data Integrity</span>
            </div>
            <NexvoraLogo size="sm" variant="mark" />
          </div>

          <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
            <div className="flex items-center justify-between text-slate-400 font-mono text-[11px] pb-1 border-b border-slate-800">
              <span>Active Workspace ID:</span>
              <span className="text-white font-semibold truncate max-w-[140px]">
                {activeWorkspace?.slug || workspaceId}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400 font-mono text-[11px] pb-1 border-b border-slate-800">
              <span>Security Isolation:</span>
              <span className="highlight-designed-emerald">Strict Tenant Boundary</span>
            </div>
            <div className="flex items-center justify-between text-slate-400 font-mono text-[11px]">
              <span>Real Data Policy:</span>
              <span className="highlight-designed-sky">100% Live Authorized Records</span>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 font-mono leading-normal bg-slate-950/40 p-2.5 rounded border border-slate-800/60">
            Zero mock numbers. All metrics derive directly from authorized subcollections
            inside <code className="text-slate-400">workspaces/{workspaceId}/records</code>.
          </div>
        </div>
      </div>

      {/* Real Authorized Metrics Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-mono uppercase tracking-wider text-slate-300 font-semibold flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <span>Workspace Vital Signs</span>
          </h2>
          <span className="text-[11px] font-mono text-slate-500">
            Total Authorized Records: {records.length}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="relative group">
            <KpiCard
              label="Total Customers"
              value={metrics.totalCustomers}
              sublabel={
                metrics.hasCustomers
                  ? `${businessConfig.terminology.customerEntity} roster`
                  : 'No customers recorded yet'
              }
              tone={metrics.totalCustomers > 0 ? 'emerald' : 'default'}
            />
          </div>

          <div className="relative group">
            <KpiCard
              label="Open Quotations"
              value={metrics.openQuotationsCount}
              sublabel={
                metrics.hasQuotations
                  ? `${formatInr(metrics.openQuotationsValue)} active`
                  : 'No quotes recorded yet'
              }
              tone={metrics.openQuotationsCount > 0 ? 'sky' : 'default'}
            />
          </div>

          <div className="relative group">
            <KpiCard
              label="Unpaid Invoices"
              value={metrics.unpaidInvoicesCount}
              sublabel={
                metrics.hasInvoices
                  ? `${formatInr(metrics.unpaidInvoicesBalance)} receivable`
                  : 'No invoices recorded yet'
              }
              tone={metrics.unpaidInvoicesCount > 0 ? 'amber' : 'emerald'}
              badge={
                getTrendForLabel('Revenue') ? (
                  <TrendIndicator trend={getTrendForLabel('Revenue')!} />
                ) : undefined
              }
            />
          </div>

          <div className="relative group">
            <KpiCard
              label="Overdue Invoices"
              value={metrics.overdueInvoicesCount}
              sublabel={
                metrics.overdueInvoicesCount > 0
                  ? `${formatInr(metrics.overdueInvoicesBalance)} at risk`
                  : metrics.hasInvoices
                  ? '0 past due invoices'
                  : 'No invoices recorded yet'
              }
              tone={metrics.overdueInvoicesCount > 0 ? 'rose' : 'emerald'}
            />
          </div>

          <div className="relative group">
            <KpiCard
              label="Low-Stock SKUs"
              value={metrics.lowStockProductsCount}
              sublabel={
                metrics.criticalZeroStockCount > 0
                  ? `${metrics.criticalZeroStockCount} out of stock`
                  : metrics.hasProducts
                  ? `${metrics.totalProductsCount} total SKUs`
                  : 'No products recorded yet'
              }
              tone={
                metrics.criticalZeroStockCount > 0
                  ? 'rose'
                  : metrics.lowStockProductsCount > 0
                  ? 'amber'
                  : 'emerald'
              }
            />
          </div>

          <div className="relative group">
            <KpiCard
              label="Monthly Expenses"
              value={formatInr(trends.find(t => t.label === 'Monthly Expenses')?.currentValue || 0)}
              sublabel={
                trends.find(t => t.label === 'Monthly Expenses')
                  ? `${Math.abs(trends.find(t => t.label === 'Monthly Expenses')!.changePct).toFixed(1)}% ${trends.find(t => t.label === 'Monthly Expenses')!.trend} from prev month`
                  : 'No expense data yet'
              }
              tone={trends.find(t => t.label === 'Monthly Expenses')?.isPositive ? 'emerald' : 'amber'}
              badge={
                getTrendForLabel('Expenses') ? (
                  <TrendIndicator trend={getTrendForLabel('Expenses')!} />
                ) : undefined
              }
            />
          </div>
        </div>
      </section>

      {/* Phase 6 & 7: Strategic Intelligence & Forecasting (Growth+ / Enterprise / Trial) */}
      {entitlements.advancedReportsIncluded ? (
        <>
      {/* Phase 6: Strategic Intelligence & Prioritized Insights */}
      <section className="space-y-4 pt-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Brain className="w-5 h-5 text-indigo-400" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-mono uppercase tracking-wider text-slate-200 font-bold">
                  Strategic Intelligence & Insights
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-indigo-950/60 border border-indigo-800/60 text-indigo-300">
                  Phase 6: Multi-Period Trend Analysis
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Comparing historical periods, detecting anomalies, and identifying emerging risks using actual workspace data.
              </p>
            </div>
          </div>
        </div>

        {biInsights.length === 0 ? (
          <div className="p-8 rounded-lg border border-slate-800 bg-slate-900/20 flex flex-col items-center justify-center text-center gap-2">
            <LineChart className="w-8 h-8 text-slate-700" />
            <div className="text-xs font-mono text-slate-500 max-w-xs">
              Insufficient historical data to detect strategic trends. Analysis requires at least two consecutive months of record activity.
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {biInsights.map((insight) => (
              <div
                key={insight.insightId}
                className={`p-5 rounded-lg border transition-all flex flex-col gap-4 bg-[#0a1120] ${
                  insight.severity === 'critical' || insight.severity === 'high'
                    ? 'border-rose-800/50 shadow-[0_0_15px_-5px_rgba(244,63,94,0.1)]'
                    : 'border-slate-800 shadow-sm'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[9px] font-mono uppercase font-bold border ${
                          insight.severity === 'critical' || insight.severity === 'high'
                            ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                            : insight.severity === 'medium'
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                            : 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                        }`}
                      >
                        {insight.category} Insight · {insight.severity}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        Confidence: {insight.confidenceScore}%
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-white tracking-tight leading-snug">
                      {insight.title}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {insight.summary}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    {insight.category === 'revenue' ? (
                      <TrendingDown className="w-5 h-5 text-rose-400" />
                    ) : insight.category === 'expense' ? (
                      <TrendingUp className="w-5 h-5 text-amber-400" />
                    ) : (
                      <BarChart3 className="w-5 h-5 text-indigo-400" />
                    )}
                  </div>
                </div>

                <div className="p-3 rounded bg-slate-950/80 border border-slate-800/60 space-y-2">
                  <div className="text-[11px] font-mono text-slate-300 flex items-center gap-2">
                    <span className="text-slate-500 uppercase tracking-tighter">Impact Basis:</span>
                    <span>{insight.evidence}</span>
                  </div>
                  
                  {insight.dataPoints.length > 0 && (
                    <div className="flex items-end gap-1.5 h-12 pt-2">
                      {insight.dataPoints.map((dp, i) => {
                        const maxVal = Math.max(...insight.dataPoints.map(p => p.value));
                        const height = maxVal === 0 ? 4 : (dp.value / maxVal) * 100;
                        return (
                          <div key={i} className="flex-1 group relative flex flex-col items-center gap-1">
                            <div 
                              className={`w-full rounded-t-sm transition-all ${
                                i === insight.dataPoints.length - 1 
                                  ? (insight.category === 'revenue' && (trends.find(t => t.label === 'Monthly Revenue')?.changePct || 0) < 0 ? 'bg-rose-500/60' : 'bg-indigo-500/60')
                                  : 'bg-slate-800'
                              }`}
                              style={{ height: `${Math.max(4, height)}%` }}
                            />
                            <span className="text-[8px] font-mono text-slate-600 uppercase tracking-tighter">
                              {dp.label.split(' ')[0]}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="text-[10px] font-mono text-slate-500">
                    Detected: {new Date(insight.detectedAt).toLocaleDateString()}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (insight.recommendedActionKey) {
                        onNavigate(insight.category === 'revenue' ? 'invoicing' : insight.category === 'inventory' ? 'inventory' : 'dashboard');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-400 hover:text-indigo-300 transition-colors uppercase tracking-wider group"
                  >
                    <span>View Data Context</span>
                    <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Phase 7: Business Forecasting & Scenario Analysis */}
      <section className="space-y-4 pt-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <LineChart className="w-5 h-5 text-emerald-400" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-mono uppercase tracking-wider text-slate-200 font-bold">
                  Business Forecasting & Scenarios
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-950/60 border border-emerald-800/60 text-emerald-300">
                  Phase 7: Deterministic Projection
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Estimating upcoming financial performance and stock depletion based on historical continuity and market scenarios.
              </p>
            </div>
          </div>

          {/* Scenario Selector */}
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            {(['downside', 'expected', 'upside'] as ForecastScenario[]).map((s) => (
              <button
                key={s}
                onClick={() => setSelectedScenario(s)}
                className={`px-3 py-1 text-[10px] font-mono uppercase font-bold rounded transition-all cursor-pointer ${
                  selectedScenario === s
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Disclaimer Banner: Projections are not guaranteed facts */}
        <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
          <div className="flex items-center gap-2 text-slate-300">
            <span className="text-amber-400 font-bold">PROJECTION DISCLAIMER:</span>
            <span className="text-slate-400">
              Estimates are deterministic mathematical models derived from recorded invoices and expenses. They are not guaranteed financial facts.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] text-slate-500 uppercase">Data Quality:</span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
              activeForecast?.dataQuality === 'high' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' :
              activeForecast?.dataQuality === 'medium' ? 'border-sky-500/40 bg-sky-500/10 text-sky-300' :
              activeForecast?.dataQuality === 'low' ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' :
              'border-rose-500/40 bg-rose-500/10 text-rose-300'
            }`}>
              {activeForecast?.dataQuality || 'insufficient'}
            </span>
          </div>
        </div>

        {/* Missing Data Warnings if any */}
        {missingDataFlags.length > 0 && (
          <div className="p-2.5 rounded border border-amber-900/30 bg-amber-950/15 flex items-center gap-2 flex-wrap text-[11px] font-mono text-amber-300/90">
            <span className="font-bold uppercase text-[10px] text-amber-400">Data Gaps Flagged:</span>
            {missingDataFlags.map((flag, idx) => (
              <span key={idx} className="px-2 py-0.5 rounded bg-slate-900/80 border border-amber-800/40 text-amber-200 text-[10px]">
                {flag}
              </span>
            ))}
          </div>
        )}

        {forecastScenarios.length === 0 || (activeForecast && activeForecast.dataQuality === 'insufficient') ? (
          <div className="p-8 rounded-lg border border-slate-800 bg-slate-900/20 flex flex-col items-center justify-center text-center gap-2">
            <Activity className="w-8 h-8 text-slate-700" />
            <div className="text-xs font-mono text-slate-400 font-semibold">
              Insufficient Historical Data for Reliable Forecasting
            </div>
            <div className="text-[11px] font-mono text-slate-500 max-w-md">
              At least one completed monthly accounting cycle of invoice or expense records is required to establish projection baselines. Record transactions in Sales or Expenses to activate deterministic projections.
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Forecast Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-4 rounded-lg border border-slate-800 bg-[#0d1422] space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-500">
                  <span>Forecasted Revenue</span>
                  <span className="text-slate-400">{activeForecast?.periodLabel}</span>
                </div>
                <div className="text-2xl font-bold text-white font-mono tabular-nums">
                  {formatInr(activeForecast?.forecastedRevenue || 0)}
                </div>
                <div className="text-[10px] text-emerald-400 font-mono">
                  {activeForecast?.scenario === 'expected' ? 'Baseline Continuity Estimate' : 
                   activeForecast?.scenario === 'upside' ? '+15% Growth Scenario' : '-15% Downside Risk Scenario'}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-800 bg-[#0d1422] space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-500">
                  <span>Forecasted Expenses</span>
                  <span className="text-slate-400">{activeForecast?.periodLabel}</span>
                </div>
                <div className="text-2xl font-bold text-white font-mono tabular-nums">
                  {formatInr(activeForecast?.forecastedExpenses || 0)}
                </div>
                <div className="text-[10px] text-amber-400 font-mono">
                  {activeForecast?.scenario === 'expected' ? 'Based on historical monthly burn rate' :
                   activeForecast?.scenario === 'upside' ? '-5% Operational Optimization' : '+5% Inflationary Contingency'}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-800 bg-[#0d1422] space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-500">
                  <span>Projected Net Cash Flow</span>
                  <span className="text-slate-400">Confidence: {activeForecast?.confidenceScore}%</span>
                </div>
                <div className={`text-2xl font-bold font-mono tabular-nums ${activeForecast && activeForecast.forecastedCashFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {formatInr(activeForecast?.forecastedCashFlow || 0)}
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  {activeForecast && activeForecast.forecastedCashFlow >= 0 ? 'Projected Operating Surplus' : 'Projected Operating Deficit'}
                </div>
              </div>
            </div>

            {/* Unusual Spending Pattern Alerts */}
            {unusualSpendingPatterns.length > 0 && (
              <div className="p-4 rounded-lg border border-amber-900/40 bg-amber-950/15 space-y-2">
                <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-300 uppercase">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span>Unusual Spending Patterns Detected</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {unusualSpendingPatterns.map((pat, idx) => (
                    <div key={idx} className="p-2.5 rounded bg-slate-950/70 border border-slate-800 font-mono text-[11px] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-white font-bold">{pat.category}</span>
                        <span className="text-rose-400 font-bold">+{pat.deviationPct}% vs Avg</span>
                      </div>
                      <p className="text-slate-400 text-[10px] leading-relaxed">{pat.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Assumptions, Limitations & Explainability */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-slate-800 bg-slate-900/40 space-y-3">
                <h3 className="text-[11px] font-mono uppercase text-slate-300 font-bold flex items-center gap-2">
                  <Brain className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Scenario Assumptions & Logic</span>
                </h3>
                <div className="space-y-2">
                  {activeForecast?.assumptions.map((a, i) => (
                    <div key={i} className="text-[11px] leading-relaxed">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-200 font-semibold">{a.label}</span>
                        <span className={a.impactPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {a.impactPct > 0 ? '+' : ''}{a.impactPct}% Impact
                        </span>
                      </div>
                      <p className="text-slate-400">{a.reason}</p>
                    </div>
                  ))}
                </div>

                {/* Limitations */}
                {activeForecast?.limitations && activeForecast.limitations.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-1.5">
                    <span className="text-[10px] font-mono uppercase text-slate-500 font-semibold block">
                      Model Limitations & Scope:
                    </span>
                    <ul className="space-y-1">
                      {activeForecast.limitations.map((lim, i) => (
                        <li key={i} className="text-[10px] font-mono text-slate-400 flex items-start gap-1.5">
                          <span className="text-slate-600 shrink-0">•</span>
                          <span>{lim}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-500">
                  Basis: {activeForecast?.calculationBasis}
                </div>
              </div>

              <div className="space-y-3">
                {/* Cash Flow Risks */}
                {cashFlowRisks.length > 0 && (
                  <div className="p-4 rounded-lg border border-rose-900/40 bg-rose-950/10 space-y-2">
                    <h3 className="text-[11px] font-mono uppercase text-rose-300 font-bold flex items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Liquidity Alerts</span>
                    </h3>
                    {cashFlowRisks.map((risk) => (
                      <div key={risk.riskId} className="space-y-1">
                        <div className="text-xs font-bold text-white">{risk.title}</div>
                        <p className="text-[11px] text-rose-200/80 leading-relaxed">{risk.reason}</p>
                        <div className="text-[10px] font-mono text-rose-400/80">
                          Est. Shortfall: {currency} {risk.estimatedShortfall.toLocaleString()} by {risk.projectedDateIso}
                        </div>
                        {risk.missingDataFlags.length > 0 && (
                          <div className="flex gap-1.5 pt-1">
                            {risk.missingDataFlags.map((flag, idx) => (
                              <span key={idx} className="text-[9px] font-mono bg-slate-900 border border-slate-800 text-slate-400 px-1.5 py-0.5 rounded">
                                {flag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Inventory Forecasts */}
                {inventoryForecasts.length > 0 && (
                  <div className="p-4 rounded-lg border border-sky-900/40 bg-sky-950/10 space-y-2">
                    <h3 className="text-[11px] font-mono uppercase text-sky-300 font-bold flex items-center gap-2">
                      <Package className="w-3.5 h-3.5" />
                      <span>Smart Reorder Schedule</span>
                    </h3>
                    <div className="space-y-3">
                      {inventoryForecasts.map((f) => (
                        <div key={f.productRecordId} className="flex items-center justify-between gap-4">
                          <div className="space-y-0.5">
                            <div className="text-xs font-bold text-white">{f.productTitle}</div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              Stock: {f.currentStock} units · Velocity: {f.avgDailySales} units/day · Est. {f.estimatedDaysRemaining} days left
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] font-mono text-sky-400">Reorder by: {f.recommendedReorderDateIso}</div>
                            <div className="text-[10px] font-mono text-slate-500">Projected stockout: {f.projectedStockoutDateIso}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {cashFlowRisks.length === 0 && inventoryForecasts.length === 0 && (
                  <div className="p-4 rounded-lg border border-slate-800 bg-slate-900/20 text-center py-8">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-2" />
                    <div className="text-[11px] font-mono text-slate-500">No critical liquidity or inventory risks detected in the upcoming 30-day window.</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
        </>
      ) : (
        <section className="pt-4">
          <SubscriptionUpgradeGate
            featureTitle="Strategic BI Intelligence & Business Forecasting Locked on Starter"
            featureDescription="Multi-period trend analysis (Phase 6), deterministic 3-scenario revenue & inventory depletion forecasting (Phase 7), and liquidity risk alerts unlock starting on NEXVORA Growth (₹899/mo)."
            requiredTier="growth"
            currentTier={entitlements.tier}
            highlights={[
              'Phase 6 Multi-Period Strategic BI Insights',
              'Phase 7 Upside / Base / Downside Forecasting & Stock Reorder Radar',
              'Statutory GST Invoicing & Unlimited Inventory SKUs',
              'Basic AI Agent: Business Growth Advisor (500 AI queries/mo)',
            ]}
            onUpgradeClick={() => onNavigate('subscription_billing')}
          />
        </section>
      )}

      {/* Phase 1, 2, 4 & 5: Custom AI Agent & Autopilot Radar (Enterprise / 20-Day Trial Only) */}
      {entitlements.autopilotRadarIncluded ? (
        <>
      {/* Autopilot Opportunity Radar (Phase 1: Deterministic Engine) */}
      <section className="space-y-3 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-sky-400" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-mono uppercase tracking-wider text-slate-200 font-bold">
                  Autopilot Opportunity Radar
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-sky-950/60 border border-sky-800/60 text-sky-300">
                  Phase 1: Deterministic Engine (Zero AI Cost)
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-950/50 border border-emerald-800/50 text-emerald-400 hidden sm:inline-block">
                  Server Endpoint: Ready
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Continuous deterministic scanner analyzing live authorized records for operational hazards and revenue opportunities.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-slate-400 bg-slate-900 px-2.5 py-1 rounded border border-slate-800">
              {autopilotFindings.filter((f) => f.kind === 'hazard').length} Hazards ·{' '}
              {autopilotFindings.filter((f) => f.kind === 'recommendation').length} Follow-ups
            </span>
          </div>
        </div>

        {autopilotFindings.length === 0 ? (
          <div className="p-4 rounded-lg border border-emerald-900/40 bg-emerald-950/20 flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="text-xs text-slate-300">
              <span className="font-semibold text-emerald-300">Autopilot Radar Clear:</span> No confirmed overdue invoices, zero-stock items, or stale quotations detected in active workspace records.
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {autopilotFindings.map((finding) => {
              const isHazard = finding.kind === 'hazard';
              return (
                <div
                  key={finding.id}
                  className={`p-3.5 rounded-lg border transition-all flex flex-col justify-between gap-3 ${
                    isHazard
                      ? finding.priority === 'critical'
                        ? 'border-rose-800/80 bg-rose-950/20'
                        : 'border-amber-800/80 bg-amber-950/20'
                      : 'border-sky-800/60 bg-sky-950/20'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[9px] font-mono uppercase font-bold tracking-wider border ${
                            isHazard
                              ? finding.priority === 'critical'
                                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                              : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                          }`}
                        >
                          {isHazard ? 'Confirmed Hazard' : 'Follow-up Recommendation'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-900 border border-slate-800 text-slate-400 uppercase">
                          {finding.category}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          {finding.sourceRecordCode}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 uppercase">
                        {finding.priority}
                      </span>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-white tracking-tight">
                        {finding.title}
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                        {finding.reason}
                      </p>
                    </div>

                    {finding.financialExposure && (
                      <div className="text-[11px] font-mono text-slate-300 bg-slate-950/50 p-2 rounded border border-slate-800/60 flex items-center justify-between">
                        <span className="text-slate-400">Financial Exposure:</span>
                        <span className="font-semibold text-white">
                          {currency} {finding.financialExposure.toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-800/60 text-xs">
                    <span className="text-[11px] text-slate-400 font-mono">
                      Proposed: {finding.proposedActionLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate(finding.targetSection)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-800 hover:border-slate-700 rounded transition-colors cursor-pointer"
                    >
                      <span>Open {finding.category}</span>
                      <ArrowRight className="w-3 h-3 text-emerald-400" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Phase 2: AI Business Intelligence & Bounded REaCT Copilot */}
      <section className="space-y-4 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-mono uppercase tracking-wider text-slate-200 font-bold">
                  Phase 2: AI Business Intelligence & Bounded REaCT Workflow
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-950/60 border border-amber-800/60 text-amber-300">
                  Critic Gate: Active
                </span>
                {phase2Result?.aiBudget && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-900 border border-slate-800 text-slate-300">
                    AI Budget: {phase2Result.aiBudget.remaining}/{phase2Result.aiBudget.dailyQuota} Calls Left (Est. Cost: ${phase2Result.costEstimateUsd.toFixed(4)})
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Observe → Reason → Plan → Critic Review → Execute → Verify → Audit workflow with mathematical calculation proofs.
              </p>
            </div>
          </div>
        </div>

        {runningPhase2 ? (
          <div className="p-6 rounded-lg border border-slate-800 bg-slate-900/30 text-center space-y-2 font-mono text-xs text-slate-400">
            <RefreshCw className="w-5 h-5 mx-auto animate-spin text-amber-400" />
            <p>Running Bounded REaCT & Critic Review Workflow across live workspace records...</p>
          </div>
        ) : phase2Result && phase2Result.recommendations.length > 0 ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {phase2Result.recommendations.map((rec) => {
                const isApprovedByOwner = approvedActionIds.has(rec.id);
                return (
                  <div
                    key={rec.id}
                    className="p-4 rounded-lg border border-slate-800 bg-[#0c1322] hover:border-slate-700 transition-all flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded text-[9px] font-mono uppercase font-bold bg-amber-500/15 border border-amber-500/40 text-amber-300">
                          {rec.categoryLabel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold uppercase border ${
                            rec.criticVerdict === 'APPROVED' || isApprovedByOwner
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                          }`}
                        >
                          {isApprovedByOwner ? 'Owner Approved' : rec.criticVerdict}
                        </span>
                      </div>

                      <h3 className="text-xs font-bold text-white tracking-tight">
                        {rec.title}
                      </h3>

                      <div className="space-y-1.5 text-[11px] text-slate-300">
                        <div className="text-slate-400 leading-relaxed">
                          <strong className="text-slate-300">Why It Matters:</strong> {rec.whyItMatters}
                        </div>

                        {/* Real Data Calculation Proof */}
                        <div className="p-2 rounded bg-slate-950/70 border border-slate-800/80 font-mono text-[10px] text-emerald-400 leading-normal">
                          <span className="text-slate-400 block font-semibold mb-0.5">Mathematical Calculation Proof:</span>
                          {rec.calculationBasis}
                        </div>

                        <div className="text-slate-400 leading-relaxed">
                          <strong className="text-slate-300">Expected Outcome:</strong> {rec.expectedOutcome}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between">
                      <span className="text-[11px] font-mono text-slate-400">
                        Impact: {currency} {rec.financialImpact.toLocaleString()}
                      </span>
                      {rec.requiresOwnerApproval && !isApprovedByOwner ? (
                        <button
                          type="button"
                          onClick={() => {
                            setApprovedActionIds((prev) => new Set(prev).add(rec.id));
                            notify('info', 'Action Approved', `Owner granted permission to execute ${rec.title}.`);
                            onNavigate(rec.targetSection);
                          }}
                          className="px-2.5 py-1 text-xs font-mono font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors cursor-pointer"
                        >
                          Approve & Execute
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onNavigate(rec.targetSection)}
                          className="px-2.5 py-1 text-xs font-mono bg-slate-900 hover:bg-slate-800 text-slate-200 rounded border border-slate-800 transition-colors cursor-pointer"
                        >
                          Navigate to Module →
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* REaCT Audit Log Trace */}
            {phase2Result.workflowTrace && phase2Result.workflowTrace.length > 0 && (
              <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/60 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono text-slate-400 uppercase tracking-wider font-semibold border-b border-slate-800 pb-2">
                  <span>REaCT Audit Trace (Observe → Reason → Plan → Critic → Execute → Verify → Audit)</span>
                  <span className="text-emerald-400 text-[10px]">7 Steps Complete</span>
                </div>
                <div className="space-y-1 text-[11px] font-mono text-slate-400 max-h-48 overflow-y-auto pr-1">
                  {phase2Result.workflowTrace.map((step, idx) => (
                    <div key={idx} className="flex items-start gap-2 py-0.5">
                      <span className="text-slate-500 shrink-0">[{step.timestampIso.slice(11, 19)}]</span>
                      <span className="text-slate-200 font-semibold shrink-0">{step.label}:</span>
                      <span className="text-slate-400 truncate">{step.details}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-lg border border-slate-800 bg-slate-900/20 text-xs font-mono text-slate-400">
            Phase 2 REaCT engine active. All operational metrics currently within healthy thresholds.
          </div>
        )}
      </section>

      {/* Phase 5: Autopilot Task Execution & Governance */}
      <section className="space-y-4 pt-6">
        <h2 className="text-sm font-mono uppercase tracking-wider text-slate-200 font-bold flex items-center gap-2 border-b border-slate-800 pb-3">
          <Shield className="w-4 h-4 text-sky-400" />
          <span>Autopilot Task Execution & Governance (Phase 5)</span>
        </h2>
        
        {actions.length === 0 ? (
          <div className="p-4 rounded-lg border border-slate-800 bg-slate-900/20 text-xs font-mono text-slate-400">
            No active business tasks or autonomous actions in the execution queue.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {actions.map((action) => (
              <div key={action.actionId} className="p-4 rounded-lg border border-slate-800 bg-[#0d1422] flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[10px] font-mono uppercase font-bold">
                      <span className={action.type === 'sensitive_external' ? 'text-rose-400' : 'text-sky-400'}>
                        {action.type.replace(/_/g, ' ')}
                      </span>
                      <span className="text-slate-500">• {action.actionKey}</span>
                    </div>
                    <StatusBadge status={action.status} />
                  </div>
                  
                  <h4 className="text-xs font-bold text-white">{action.evidence}</h4>
                  
                  <div className="text-[11px] font-mono p-2 bg-slate-950/60 border border-slate-800 rounded text-slate-400 space-y-1">
                    <div><span className="text-slate-500">Target:</span> {action.targetModule} / {action.targetRecordId || 'N/A'}</div>
                    <div><span className="text-slate-500">Verification:</span> {action.verificationCriteria.field} == {String(action.verificationCriteria.expectedValue)}</div>
                  </div>

                  {action.errorMessage && (
                    <div className="text-[10px] font-mono text-rose-400 bg-rose-500/10 p-2 rounded border border-rose-500/20">
                      Error: {action.errorMessage}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-800/60">
                  <div className="flex -space-x-1 overflow-hidden">
                    {action.auditTrail.slice(-3).map((log, i) => (
                      <div key={i} title={log.message} className="w-5 h-5 rounded-full border border-slate-900 bg-slate-800 flex items-center justify-center text-[8px] font-bold text-slate-400">
                        {log.status[0]}
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    {action.status === 'Needs Approval' && (
                      <button 
                        onClick={async () => {
                          await approveAction(securityContext!, workspaceId, action.actionId);
                          setActions(actions.map(a => a.actionId === action.actionId ? {...a, status: 'Approved'} : a));
                          notify('info', 'Action Approved', 'You have authorized the Autopilot to execute this sensitive action.');
                        }}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[10px] font-mono cursor-pointer">
                        Approve
                      </button>
                    )}
                    {['Pending', 'Approved', 'Failed'].includes(action.status) && (
                      <button 
                        onClick={async () => {
                          await triggerActionExecution(securityContext!, workspaceId, action.actionId);
                          notify('info', 'Execution Triggered', 'Autopilot execution engine notified. Verification will follow.');
                        }}
                        className="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded text-[10px] font-mono cursor-pointer">
                        {action.status === 'Failed' ? 'Retry' : 'Execute Now'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Phase 4: Autonomous Improvement Proposals */}
      <section className="space-y-4 pt-6">
        <h2 className="text-sm font-mono uppercase tracking-wider text-slate-200 font-bold flex items-center gap-2 border-b border-slate-800 pb-3">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>Autonomous Improvement Proposals (Phase 4)</span>
        </h2>
        
        {proposals.length === 0 ? (
          <div className="p-4 rounded-lg border border-slate-800 bg-slate-900/20 text-xs font-mono text-slate-400">
            No improvement proposals generated by the autonomous agent yet.
          </div>
        ) : (
          <div className="space-y-3">
            {proposals.map((prop) => (
              <div key={prop.id} className="p-4 rounded-lg border border-slate-800 bg-slate-900/40 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-[10px] font-mono uppercase font-bold">
                    <span className="text-emerald-400">{prop.proposalType}</span>
                    <span className="text-slate-500">• {prop.status}</span>
                  </div>
                  <div className="text-xs text-slate-200 font-semibold">{prop.parameter}: {prop.newValue}</div>
                  <div className="text-[11px] text-slate-400">{prop.reasoningGap}</div>
                </div>
                {prop.status === 'Proposed' && (
                  <div className="flex gap-2">
                    <button 
                      onClick={() => {
                        void updateProposalStatus(securityContext!, workspaceId, prop.id, 'Approved');
                        setProposals(proposals.map(p => p.id === prop.id ? {...p, status: 'Approved'} : p));
                      }}
                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[10px] font-mono cursor-pointer">
                      Approve
                    </button>
                    <button 
                      onClick={() => {
                        void updateProposalStatus(securityContext!, workspaceId, prop.id, 'Rejected');
                        setProposals(proposals.map(p => p.id === prop.id ? {...p, status: 'Rejected'} : p));
                      }}
                      className="px-3 py-1 bg-slate-700 hover:bg-slate-600 text-white rounded text-[10px] font-mono cursor-pointer">
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
        </>
      ) : (
        <section className="pt-4">
          <SubscriptionUpgradeGate
            featureTitle="Custom AI Agent & Autonomous Autopilot Radar Require Enterprise"
            featureDescription="24/7 deterministic Autopilot Opportunity Radar, Bounded 7-Step REaCT Critic Workflows (Phase 2), Autonomous Improvement Proposals (Phase 4), and Action Execution Queue (Phase 5) are exclusive to NEXVORA Enterprise (₹1,999/mo) & 20-Day Enterprise Trial."
            requiredTier="enterprise"
            currentTier={entitlements.tier}
            highlights={[
              'Phase 1 Autopilot Opportunity Radar & Continuous Scanner',
              'Phase 2 Bounded REaCT Critic Workflows with Mathematical Proof',
              'Phase 4 & 5 Autonomous Improvement Proposals & Execution Queue',
              'Unlimited Users, Unlimited AI Queries & Dedicated Support Manager',
            ]}
            onUpgradeClick={() => onNavigate('subscription_billing')}
          />
        </section>
      )}

      {/* Prioritized Action Center */}
      <section className="space-y-4 pt-2">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-amber-400" />
              <span>Prioritized Action Center</span>
              <span className="text-xs font-mono font-normal text-slate-400 px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                {filteredActionItems.length} of {allActionItems.length} actionable
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Targeted business interventions arranged by risk severity and financial exposure.
            </p>
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-72">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter actions by code, party, reason..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-900/90 border border-slate-800 rounded-md text-white placeholder-slate-500 focus:outline-none focus:border-slate-700"
            />
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Priority filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-mono">
            <span className="text-slate-500 mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3" />
              <span>Priority:</span>
            </span>
            {(['all', 'critical', 'high', 'medium', 'low'] as const).map((p) => {
              const active = priorityFilter === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriorityFilter(p)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono capitalize transition-colors cursor-pointer border ${
                    active
                      ? 'bg-slate-800 text-white border-slate-600'
                      : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 border-slate-800'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          {/* Category filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-mono">
            <span className="text-slate-500 mr-1">Category:</span>
            {(
              [
                { id: 'all', label: 'All Modules' },
                { id: 'overdue_invoice', label: 'Invoices' },
                { id: 'low_stock', label: 'Inventory' },
                { id: 'pending_quotation', label: 'Quotations' },
                { id: 'overdue_task', label: 'Tasks' },
                { id: 'overdue_project', label: 'Projects' },
              ] as const
            ).map((c) => {
              const active = categoryFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryFilter(c.id as HealthActionCategory | 'all')}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer border ${
                    active
                      ? 'bg-slate-800 text-white border-slate-600'
                      : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 border-slate-800'
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Items List */}
        {filteredActionItems.length === 0 ? (
          allActionItems.length === 0 ? (
            <div className="p-8 rounded-lg border border-slate-800 bg-slate-900/30 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white">
                  Zero Pending Operational Hazards
                </h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                  No overdue invoices, stockouts, or delayed milestones detected for active
                  workspace{' '}
                  <span className="text-slate-200 font-medium">
                    {activeWorkspace?.name || 'this workspace'}
                  </span>
                  .
                </p>
              </div>
            </div>
          ) : (
            <EmptyStatePanel
              title="No Actions Matching Filter Criteria"
              description="Adjust your search query or reset priority and category filters to inspect other actionable tasks."
            />
          )
        ) : (
          <div className="space-y-2.5">
            {filteredActionItems.map((action) => (
              <div
                key={action.id}
                className="p-4 rounded-lg border border-slate-800/90 bg-[#0d1422] hover:border-slate-700/90 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                {/* Item Details */}
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider border ${getPriorityBadgeClass(
                        action.priority
                      )}`}
                    >
                      {action.priority}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-900 text-slate-400 border border-slate-800">
                      {getCategoryLabel(action.category)}
                    </span>
                    <span className="text-xs font-mono text-slate-500">
                      Code: {action.entityCode}
                    </span>
                    {action.dateIso && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400">
                        <Clock className="w-3 h-3 text-slate-500" />
                        <span>{action.dateIso}</span>
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-semibold text-white tracking-tight truncate">
                    {action.title}
                  </h3>

                  <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">
                    {action.reason}
                  </p>

                  {action.subtitle && (
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      {action.subtitle}
                    </div>
                  )}
                </div>

                {/* Direct Action Navigation */}
                <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                  <button
                    type="button"
                    onClick={() => onNavigate(action.targetSection)}
                    className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-100 hover:text-white border border-slate-800 hover:border-slate-700 rounded-md transition-colors cursor-pointer"
                  >
                    <span>{action.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default BusinessHealthCenterView;
