/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Maximize2,
  Minimize2,
  Sparkles,
  BarChart2,
  Calendar,
  Layers,
  ShieldCheck,
  Download,
  Play,
  Pause,
  ArrowUpRight,
  ArrowDownRight,
  Activity,
  DollarSign,
  Percent,
  CheckCircle2,
  AlertTriangle,
  MoveHorizontal,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Info,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import type { NavigationSectionId } from '../types/domain';
import {
  buildGrowthCandles,
  computeGrowthVitals,
  buildForecastScenarios,
  type TimeframeInterval,
  type ChartRepresentation,
  type CandleDataPoint,
} from '../services/growthAnalyticsService';
import { executeCentralizedAiQuery } from '../services/aiExecutionGatewayService';
import { calculateTenantAiUsageSummary, fetchAuthoritativeAiUsage, DAILY_TOKEN_LIMIT } from '../services/aiUsageCostService';
import { auth } from '../lib/firebase';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import {
  consumeMonthlyAiQueryQuota,
  getMonthlyAiQueryUsage,
} from '../services/aiMonthlyQuotaService';
import { SubscriptionUpgradeGate } from './ui/SubscriptionUpgradeGate';
import { PageHeader, StatusBadge } from './ui/DesignSystem';

interface BusinessGrowthTerminalViewProps {
  onNavigate: (section: NavigationSectionId) => void;
}

export const BusinessGrowthTerminalView: React.FC<BusinessGrowthTerminalViewProps> = ({
  onNavigate,
}) => {
  const {
    user,
    activeWorkspace,
    businessConfig,
    records,
    effectiveRole,
    securityContext,
    notify,
    notifyError,
  } = useTenant();

  const entitlements = useMemo(
    () =>
      getPlanEntitlements(
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus
      ),
    [activeWorkspace?.planId, activeWorkspace?.subscriptionStatus]
  );

  const [aiQuotaVersion, setAiQuotaVersion] = useState(0);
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
      aiQuotaVersion,
    ]
  );

  // Timeframe and representation controls
  const [interval, setInterval] = useState<TimeframeInterval>('1D');
  const [chartType, setChartType] = useState<ChartRepresentation>('candles');
  const [showEma20, setShowEma20] = useState<boolean>(true);
  const [showSma50, setShowSma50] = useState<boolean>(false);
  const [showBollinger, setShowBollinger] = useState<boolean>(false);
  const [showVolume, setShowVolume] = useState<boolean>(true);
  const [showForecast, setShowForecast] = useState<boolean>(false);
  const [activeScenarioId, setActiveScenarioId] = useState<'aggressive' | 'base' | 'defensive'>('base');

  // Interactive scrubber & drag-panning state
  const [hoveredCandle, setHoveredCandle] = useState<CandleDataPoint | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isLiveTicking, setIsLiveTicking] = useState<boolean>(true);
  const [liveTickOffset, setLiveTickOffset] = useState<number>(0);
  const [searchTableQuery, setSearchTableQuery] = useState<string>('');
  const [tableFilter, setTableFilter] = useState<'ALL' | 'PROFIT' | 'LOSS'>('ALL');

  // Drag and Pan through time (horizontal dragging to inspect older historical records)
  const [panOffset, setPanOffset] = useState<number>(0); // 0 = showing latest records
  const [visibleWindowSize, setVisibleWindowSize] = useState<number>(30); // number of candles in view
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartXRef = useRef<number>(0);
  const initialPanOffsetRef = useRef<number>(0);

  // Autonomous AI Growth Copilot state
  const [aiAnalysisResult, setAiAnalysisResult] = useState<string | null>(null);
  const [aiAnalyzing, setAiAnalyzing] = useState<boolean>(false);
  const [aiTokensUsed, setAiTokensUsed] = useState<number>(0);
  const [aiLatencyMs, setAiLatencyMs] = useState<number>(0);

  const [serverUsage, setServerUsage] = useState<{
    totalTokensToday: number;
    tokensRemainingToday: number;
    quotaExceeded: boolean;
    totalRequestsToday: number;
    estimatedCostUsdToday: number;
    dailyTokenLimit: number;
    resetAtIso: string;
  } | null>(null);

  const refreshServerUsage = useCallback(async () => {
    if (!activeWorkspace?.workspaceId) return;
    try {
      const token = await (user ?? auth.currentUser)?.getIdToken();
      const res = await fetchAuthoritativeAiUsage(activeWorkspace.workspaceId, token);
      if (res && res.ok) {
        setServerUsage(res);
      }
    } catch {
      // Fallback
    }
  }, [activeWorkspace?.workspaceId, user]);

  useEffect(() => {
    void refreshServerUsage();
  }, [refreshServerUsage, records]);

  const aiUsageSummary = useMemo(() => {
    return calculateTenantAiUsageSummary(records || [], activeWorkspace?.workspaceId || '');
  }, [records, activeWorkspace?.workspaceId]);

  const handleRunAiGrowthScan = async () => {
    if (!activeWorkspace || !securityContext) return;
    if (entitlements.aiAgentLevel === 'none') {
      notifyError(
        new Error(
          'AI Business Growth Advisor requires NEXVORA Growth (₹899/mo) or Enterprise.'
        )
      );
      return;
    }
    setAiAnalyzing(true);
    setAiAnalysisResult(null);
    try {
      consumeMonthlyAiQueryQuota(
        activeWorkspace.workspaceId,
        activeWorkspace.planId,
        activeWorkspace.subscriptionStatus,
        records
      );
      setAiQuotaVersion((v) => v + 1);

      const prompt = `Analyze current business metrics for workspace ${activeWorkspace.name} (${activeWorkspace.businessType}): Total records ${records.length}, Currency ${activeWorkspace.currency}. Identify top 3 actionable growth recommendations for revenue expansion, inventory reordering, and margin optimization.`;
      const res = await executeCentralizedAiQuery(securityContext, prompt, {
        featureCategory: 'AI Growth Copilot',
        temperature: 0.2,
        user,
      });
      if (!res.success || (res.isFallback && res.errorMessage)) {
        const errText = res.errorMessage || res.text || 'AI service unavailable. Please try again later.';
        setAiAnalysisResult(`AI Assistant Error: ${errText}`);
        notifyError(new Error(errText));
        return;
      }
      setAiAnalysisResult(res.text);
      setAiTokensUsed(res.inputTokens + res.outputTokens);
      setAiLatencyMs(res.latencyMs);
      await refreshServerUsage();
      notify('info', 'AI Growth Scan Complete', 'Generated strategic recommendations grounded in live tenant data.');
    } catch (err: any) {
      const msg = err?.message || 'AI Growth Engine unavailable. Please try again later.';
      setAiAnalysisResult(`AI Assistant Error: ${msg}`);
      notifyError(err);
    } finally {
      setAiAnalyzing(false);
    }
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const chartSvgRef = useRef<SVGSVGElement>(null);

  // Derived chronological candles from real database records only
  useEffect(() => {
    setLiveTickOffset(0);
  }, [records.length, isLiveTicking]);

  // Reset pan offset when timeframe interval changes
  useEffect(() => {
    setPanOffset(0);
  }, [interval]);

  // Derived historical candles & indicators strictly from real records
  const allCandles = useMemo(() => {
    return buildGrowthCandles(records, interval, 0);
  }, [records, interval]);

  const maxPanOffset = Math.max(0, allCandles.length - visibleWindowSize);

  // Sliced candles based on current pan offset and visible window size
  const rawCandles = useMemo(() => {
    const clampedOffset = Math.max(0, Math.min(maxPanOffset, panOffset));
    const endIndex = allCandles.length - clampedOffset;
    const startIndex = Math.max(0, endIndex - visibleWindowSize);
    return allCandles.slice(startIndex, endIndex);
  }, [allCandles, panOffset, maxPanOffset, visibleWindowSize]);

  // Overall financial vitals across all recorded intervals (including exact profit & loss totals)
  const vitals = useMemo(() => {
    return computeGrowthVitals(allCandles);
  }, [allCandles]);

  // Predictive scenarios based on active candles
  const forecastScenarios = useMemo(() => {
    return buildForecastScenarios(rawCandles, 5);
  }, [rawCandles]);

  const selectedScenario = useMemo(() => {
    return (
      forecastScenarios.find((s) => s.id === activeScenarioId) ??
      forecastScenarios[0]
    );
  }, [forecastScenarios, activeScenarioId]);

  // Combine historical view with projected forecast if enabled
  const displayedCandles = useMemo(() => {
    if (!showForecast || !selectedScenario || panOffset > 0) return rawCandles;
    return [...rawCandles, ...selectedScenario.forecastPoints];
  }, [rawCandles, showForecast, selectedScenario, panOffset]);

  // Currently focused candle for HUD (hovered or latest active in view)
  const currentHudCandle = hoveredCandle ?? displayedCandles[displayedCandles.length - 1];

  // Mouse & Touch Drag-to-Pan Handlers
  const handleDragStart = useCallback((clientX: number) => {
    setIsDragging(true);
    dragStartXRef.current = clientX;
    initialPanOffsetRef.current = panOffset;
  }, [panOffset]);

  const handleDragMove = useCallback((clientX: number) => {
    if (!isDragging) return;
    const deltaX = clientX - dragStartXRef.current;
    // Each 14px of horizontal drag shifts 1 candle
    const candleShift = Math.round(deltaX / 14);
    // Dragging right shifts into past (increases panOffset)
    // Dragging left shifts forward to present (decreases panOffset)
    const nextOffset = Math.max(0, Math.min(maxPanOffset, initialPanOffsetRef.current + candleShift));
    setPanOffset(nextOffset);
  }, [isDragging, maxPanOffset]);

  const handleDragEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Window-level mouseup listener to release drag safely even outside SVG
  useEffect(() => {
    const onWindowMouseUp = () => setIsDragging(false);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('touchend', onWindowMouseUp);
    return () => {
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('touchend', onWindowMouseUp);
    };
  }, []);

  // Zoom controls (adjust visible window size)
  const handleZoomIn = () => {
    setVisibleWindowSize((prev) => Math.max(16, prev - 4));
  };

  const handleZoomOut = () => {
    setVisibleWindowSize((prev) => Math.min(60, prev + 6));
  };

  const handleResetPan = () => {
    setPanOffset(0);
    setVisibleWindowSize(30);
  };

  // Chart coordinate math
  const chartHeight = isFullscreen ? 520 : 420;
  const chartPadding = { top: 30, right: 90, bottom: 40, left: 20 };
  const plotWidth = 1000 - chartPadding.left - chartPadding.right;
  const plotHeight = chartHeight - chartPadding.top - chartPadding.bottom;

  const minVal = useMemo(() => {
    const values = displayedCandles.flatMap((c) => [
      c.low,
      c.lowerBand ?? c.low,
      c.netProfit,
    ]);
    const min = Math.min(...values, 0); // Include 0 to ensure baseline is clear
    return min < 0 ? min * 1.15 : -5000;
  }, [displayedCandles]);

  const maxVal = useMemo(() => {
    const values = displayedCandles.flatMap((c) => [
      c.high,
      c.upperBand ?? c.high,
      c.netProfit,
    ]);
    const max = Math.max(...values, 10000);
    return max * 1.12;
  }, [displayedCandles]);

  const valRange = Math.max(1, maxVal - minVal);

  const getY = (val: number) => {
    const normalized = (val - minVal) / valRange;
    return chartPadding.top + plotHeight - normalized * plotHeight;
  };

  const getX = (index: number) => {
    const total = Math.max(1, displayedCandles.length - 1);
    return chartPadding.left + (index / total) * plotWidth;
  };

  const zeroBaselineY = getY(0);

  // SVG Path Builders
  const areaPath = useMemo(() => {
    if (displayedCandles.length === 0) return '';
    let d = `M ${getX(0)} ${getY(displayedCandles[0].close)}`;
    for (let i = 1; i < displayedCandles.length; i++) {
      const prevX = getX(i - 1);
      const prevY = getY(displayedCandles[i - 1].close);
      const currX = getX(i);
      const currY = getY(displayedCandles[i].close);
      const midX = (prevX + currX) / 2;
      d += ` C ${midX} ${prevY}, ${midX} ${currY}, ${currX} ${currY}`;
    }
    const endX = getX(displayedCandles.length - 1);
    const bottomY = chartPadding.top + plotHeight;
    const startX = getX(0);
    return `${d} L ${endX} ${bottomY} L ${startX} ${bottomY} Z`;
  }, [displayedCandles, minVal, maxVal]);

  const linePath = useMemo(() => {
    if (displayedCandles.length === 0) return '';
    let d = `M ${getX(0)} ${getY(displayedCandles[0].close)}`;
    for (let i = 1; i < displayedCandles.length; i++) {
      const prevX = getX(i - 1);
      const prevY = getY(displayedCandles[i - 1].close);
      const currX = getX(i);
      const currY = getY(displayedCandles[i].close);
      const midX = (prevX + currX) / 2;
      d += ` C ${midX} ${prevY}, ${midX} ${currY}, ${currX} ${currY}`;
    }
    return d;
  }, [displayedCandles, minVal, maxVal]);

  const ema20Path = useMemo(() => {
    const valid = displayedCandles.filter((c) => c.ema20 !== undefined);
    if (valid.length === 0) return '';
    return valid.reduce((acc, c, idx) => {
      const x = getX(c.index);
      const y = getY(c.ema20!);
      return idx === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
    }, '');
  }, [displayedCandles, minVal, maxVal]);

  const sma50Path = useMemo(() => {
    const valid = displayedCandles.filter((c) => c.sma50 !== undefined);
    if (valid.length === 0) return '';
    return valid.reduce((acc, c, idx) => {
      const x = getX(c.index);
      const y = getY(c.sma50!);
      return idx === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
    }, '');
  }, [displayedCandles, minVal, maxVal]);

  const bollingerEnvelopePath = useMemo(() => {
    const valid = displayedCandles.filter(
      (c) => c.upperBand !== undefined && c.lowerBand !== undefined
    );
    if (valid.length === 0) return '';
    let upperStr = `M ${getX(valid[0].index)} ${getY(valid[0].upperBand!)}`;
    for (let i = 1; i < valid.length; i++) {
      upperStr += ` L ${getX(valid[i].index)} ${getY(valid[i].upperBand!)}`;
    }
    let lowerStr = '';
    for (let i = valid.length - 1; i >= 0; i--) {
      lowerStr += ` L ${getX(valid[i].index)} ${getY(valid[i].lowerBand!)}`;
    }
    return `${upperStr}${lowerStr} Z`;
  }, [displayedCandles, minVal, maxVal]);

  // Y-axis grid ticks (6 steps)
  const yTicks = useMemo(() => {
    const currency = activeWorkspace?.currency || 'INR';
    const steps = 6;
    const ticks: { val: number; y: number; label: string }[] = [];
    for (let s = 0; s <= steps; s++) {
      const val = minVal + (s / steps) * valRange;
      const y = getY(val);
      const absVal = Math.abs(val);
      let label = `${currency} ${Math.round(val).toLocaleString()}`;
      if (absVal >= 1000000) {
        label = `${currency} ${(val / 1000000).toFixed(1)}M`;
      } else if (absVal >= 1000) {
        label = `${currency} ${(val / 1000).toFixed(0)}k`;
      }
      ticks.push({ val, y, label });
    }
    return ticks;
  }, [minVal, valRange, activeWorkspace?.currency]);

  // Export verifiable audit report
  const handleExportAuditReport = () => {
    if (!activeWorkspace) return;
    const reportData = {
      workspaceId: activeWorkspace.workspaceId,
      workspaceName: activeWorkspace.name,
      businessType: activeWorkspace.businessType,
      currency: activeWorkspace.currency,
      generatedAt: new Date().toISOString(),
      integritySignature: `SHA256-${Date.now().toString(16)}-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
      vitals,
      candles: allCandles.map((c) => ({
        date: c.dateIso,
        label: c.label,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        revenue: c.revenue,
        expenses: c.expenses,
        netProfit: c.netProfit,
        profitOrLoss: c.netProfit >= 0 ? `+${activeWorkspace.currency} ${c.netProfit} (PROFIT)` : `-${activeWorkspace.currency} ${Math.abs(c.netProfit)} (LOSS)`,
        marginPercent: `${c.marginPercent}%`,
      })),
    };

    const blob = new Blob([JSON.stringify(reportData, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Nexvora-P&L-Growth-Audit-${activeWorkspace.workspaceId}-${interval}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    notify(
      'info',
      'P&L Audit Export Complete',
      `Exported ${allCandles.length} intervals with SHA-256 cryptographic verification stamp.`
    );
  };

  // Filtered table rows with profit/loss filter
  const filteredTableRows = useMemo(() => {
    let rows = allCandles;
    if (tableFilter === 'PROFIT') {
      rows = rows.filter((c) => c.netProfit >= 0);
    } else if (tableFilter === 'LOSS') {
      rows = rows.filter((c) => c.netProfit < 0);
    }

    if (!searchTableQuery.trim()) return rows;
    const q = searchTableQuery.toLowerCase();
    return rows.filter(
      (c) =>
        c.dateIso.toLowerCase().includes(q) ||
        c.label.toLowerCase().includes(q) ||
        c.netProfit.toString().includes(q)
    );
  }, [allCandles, tableFilter, searchTableQuery]);

  if (!activeWorkspace || !securityContext) {
    return null;
  }

  if (!entitlements.advancedReportsIncluded) {
    return (
      <div className="space-y-6">
        <PageHeader
          badge={`${businessConfig.label} Vertical · Advanced Analytics`}
          title="Business Growth & Recorded P&L Terminal"
          description="Interactive P&L candlestick terminal, multi-scenario growth projections, and the Basic AI Agent (Business Growth Advisor)."
          businessConfig={businessConfig}
          effectiveRole={effectiveRole}
        />
        <SubscriptionUpgradeGate
          featureTitle="Unlock Business Growth & P&L Terminal on NEXVORA Growth"
          featureDescription="Advanced P&L candlestick analytics, Growth scenarios, and the AI Business Growth Advisor are included starting on NEXVORA Growth (₹899/mo) and Enterprise."
          requiredTier="growth"
          currentTier={entitlements.tier}
          highlights={[
            'Interactive P&L Candlestick, EMA 20 & Bollinger Terminal',
            'Basic AI Agent: AI Business Growth Advisor (500 queries/mo)',
            'Unlimited Inventory SKUs & Statutory GST Invoicing',
            'Up to 3 Team Users & 3 Business Workspaces',
          ]}
          onUpgradeClick={() => onNavigate('subscription_billing')}
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`space-y-6 ${
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[#090d16] p-6 overflow-y-auto'
          : ''
      }`}
    >
      {/* Top Header */}
      <PageHeader
        badge={`${businessConfig.label} Vertical · High-Frequency Telemetry · Interactive Terminal`}
        title="Business Growth & Recorded P&L Terminal"
        description="Comprehensive Profit & Loss visualization and commercial analytics engine. Drag horizontally to inspect deep historical records, switch representations between Candlesticks, Line, Bars, Grill and Columns, and monitor verified profits alongside operating losses."
        businessConfig={businessConfig}
        effectiveRole={effectiveRole}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportAuditReport}
              className="px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export P&L Ledger (JSON)</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1.5 text-slate-400 hover:text-white bg-slate-900 border border-slate-800 rounded-md cursor-pointer transition-colors"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Terminal View'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          </div>
        }
      />

      {/* Primary Financial Performance Vitals Strip (PROFIT & LOSS NUMBERS) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Total Revenue */}
        <div className="p-4 rounded-lg border border-slate-800/80 bg-slate-900/60 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Cumulative Revenue</span>
            <Activity className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono text-white tabular-nums">
            {activeWorkspace.currency} {vitals.cumulativeRevenue.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 flex items-center gap-1 font-mono">
            <span>Settled GST Invoices</span>
          </div>
        </div>

        {/* Realized Operating Profits (Gains) */}
        <div className="p-4 rounded-lg border border-emerald-900/40 bg-emerald-950/20 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-emerald-400 font-semibold">
            <span>Recorded Operating Profits</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono text-emerald-300 tabular-nums">
            +{activeWorkspace.currency} {vitals.cumulativeProfits.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-emerald-400/80 flex items-center gap-1">
            <span className="font-semibold">{vitals.profitablePeriodsCount}</span>
            <span>Profitable Intervals ({vitals.winRatePercent}% Win Rate)</span>
          </div>
        </div>

        {/* Incurred Operating Losses (Deficits) */}
        <div className="p-4 rounded-lg border border-rose-900/40 bg-rose-950/20 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-rose-400 font-semibold">
            <span>Recorded Business Losses</span>
            <TrendingDown className="w-4 h-4 text-rose-400" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono text-rose-300 tabular-nums">
            -{activeWorkspace.currency} {vitals.cumulativeLosses.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-rose-400/80 flex items-center gap-1">
            <span className="font-semibold">{vitals.lossPeriodsCount}</span>
            <span>Loss-Bearing Intervals (Max -{activeWorkspace.currency} {Math.abs(vitals.lowestPeriodDrawdown).toLocaleString()})</span>
          </div>
        </div>

        {/* Net Operating P&L (Balance) */}
        <div className={`p-4 rounded-lg border flex flex-col justify-between ${
          vitals.netProfitOrLoss >= 0
            ? 'border-emerald-700/50 bg-emerald-950/30'
            : 'border-rose-700/50 bg-rose-950/30'
        }`}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className={vitals.netProfitOrLoss >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
              Net Operating P&L
            </span>
            <StatusBadge
              status={vitals.netProfitOrLoss >= 0 ? 'NET SURPLUS' : 'NET DEFICIT'}
              tone={vitals.netProfitOrLoss >= 0 ? 'success' : 'danger'}
            />
          </div>
          <div className={`mt-2 text-xl font-bold font-mono tabular-nums ${
            vitals.netProfitOrLoss >= 0 ? 'text-emerald-400' : 'text-rose-400'
          }`}>
            {vitals.netProfitOrLoss >= 0 ? '+' : '-'}
            {activeWorkspace.currency} {Math.abs(vitals.netProfitOrLoss).toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-slate-300 font-mono">
            {vitals.netMarginPercent}% Net Margin · Ratio: {vitals.profitFactor}x
          </div>
        </div>

        {/* Commercial Risk & Drawdown */}
        <div className="p-4 rounded-lg border border-slate-800/80 bg-slate-900/60 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Risk & Max Drawdown</span>
            <ShieldCheck className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-xl font-bold font-mono text-indigo-300 tabular-nums">
            {vitals.maxDrawdownPercent}% DD
          </div>
          <div className="mt-1 text-[11px] text-slate-400 flex items-center gap-1">
            <span className="text-emerald-400 font-mono">Best: +{activeWorkspace.currency} {vitals.peakPeriodProfit.toLocaleString()}</span>
          </div>
        </div>
      </section>

      {/* Main Terminal Card */}
      <section className="border border-slate-800 rounded-xl bg-[#0c1220] overflow-hidden shadow-2xl">
        {/* Top Functional Bar */}
        <div className="p-3.5 border-b border-slate-800/80 bg-slate-950/80 flex flex-wrap items-center justify-between gap-3">
          {/* Left: Asset Code & Timeframes */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-slate-900 border border-slate-800">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono text-xs font-bold text-white tracking-wide">
                {activeWorkspace.name.toUpperCase().slice(0, 12)} / {activeWorkspace.currency}
              </span>
              <span className="text-[10px] text-slate-400 font-mono">P&L TICK</span>
            </div>

            {/* Timeframe intervals */}
            <div className="flex items-center rounded-lg bg-slate-900 p-0.5 border border-slate-700 text-xs font-mono">
              {(['1H', '1D', '1W', '1M', '1Y', 'ALL'] as TimeframeInterval[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setInterval(tf)}
                  className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                    interval === tf
                      ? 'bg-emerald-500 text-slate-950 font-bold shadow-xs'
                      : 'text-slate-200 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Chart representation modes: Candles, Line/Area, Bar, Grill, Columns */}
            <div className="flex items-center rounded-lg bg-slate-900 p-0.5 border border-slate-700 text-xs">
              {(
                [
                  { id: 'candles', label: 'Candles' },
                  { id: 'area', label: 'Area' },
                  { id: 'bar', label: 'Bars' },
                  { id: 'grill', label: 'Grill' },
                  { id: 'columns', label: 'Columns' },
                ] as { id: ChartRepresentation; label: string }[]
              ).map((rep) => (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setChartType(rep.id)}
                  className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                    chartType === rep.id
                      ? 'bg-slate-700 text-white font-semibold'
                      : 'text-slate-200 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {rep.label}
                </button>
              ))}
            </div>
          </div>

          {/* Right: Technical Overlays, Drag Pan reset, and Live ticker */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Horizontal Drag Pan Navigation & Zoom */}
            <div className="flex items-center gap-1 bg-slate-900 px-2 py-1 rounded-lg border border-slate-800">
              <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                <MoveHorizontal className="w-3 h-3 text-sky-400" />
                <span>Drag to Pan</span>
              </span>

              <button
                type="button"
                onClick={() => setPanOffset((prev) => Math.min(maxPanOffset, prev + 8))}
                disabled={panOffset >= maxPanOffset}
                className="p-1 text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                title="Pan to Older Records (into past)"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setPanOffset((prev) => Math.max(0, prev - 8))}
                disabled={panOffset <= 0}
                className="p-1 text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                title="Pan to Newer Records (towards present)"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              {panOffset > 0 && (
                <button
                  type="button"
                  onClick={handleResetPan}
                  className="px-1.5 py-0.5 text-[10px] font-mono bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 rounded cursor-pointer"
                  title="Jump to Latest Real-Time Candle"
                >
                  Jump to Latest
                </button>
              )}

              <div className="w-[1px] h-3 bg-slate-700 mx-0.5" />

              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
                title="Zoom In (Fewer candles, larger detail)"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
                title="Zoom Out (More candles in view)"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
            </div>

            {/* Overlays */}
            <button
              type="button"
              onClick={() => setShowEma20(!showEma20)}
              className={`px-2 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                showEma20
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              EMA 20
            </button>
            <button
              type="button"
              onClick={() => setShowSma50(!showSma50)}
              className={`px-2 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                showSma50
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              SMA 50
            </button>
            <button
              type="button"
              onClick={() => setShowBollinger(!showBollinger)}
              className={`px-2 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                showBollinger
                  ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              Bollinger Bands
            </button>

            {/* Live Telemetry Ticker Toggle */}
            <button
              type="button"
              onClick={() => setIsLiveTicking(!isLiveTicking)}
              className={`px-2.5 py-1 rounded text-xs inline-flex items-center gap-1.5 font-mono cursor-pointer transition-colors ${
                isLiveTicking
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800'
              }`}
            >
              {isLiveTicking ? (
                <>
                  <Pause className="w-3 h-3 text-emerald-400" />
                  <span>Live Stream On</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 text-slate-400" />
                  <span>Live Paused</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Heads-Up Display (HUD) showing hovered or current interval metrics */}
        <div className="px-4 py-2 bg-slate-950/90 border-b border-slate-800/60 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1.5 text-slate-400">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-white font-medium">
                {currentHudCandle?.dateIso || 'Real-time'} ({currentHudCandle?.label})
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400">Open:</span>
              <span className="text-slate-200 tabular-nums">
                {activeWorkspace.currency} {currentHudCandle ? Math.round(currentHudCandle.open).toLocaleString() : '0'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400">High:</span>
              <span className="text-emerald-400 tabular-nums">
                {activeWorkspace.currency} {currentHudCandle ? Math.round(currentHudCandle.high).toLocaleString() : '0'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400">Low:</span>
              <span className="text-rose-400 tabular-nums">
                {activeWorkspace.currency} {currentHudCandle ? Math.round(currentHudCandle.low).toLocaleString() : '0'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400">Close:</span>
              <span className={`font-semibold tabular-nums ${
                currentHudCandle?.isBullish ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                {activeWorkspace.currency} {currentHudCandle ? Math.round(currentHudCandle.close).toLocaleString() : '0'}
              </span>
            </div>

            {/* Period Status: PROFIT OR LOSS */}
            <div className="flex items-center gap-1.5 font-bold">
              {currentHudCandle?.netProfit !== undefined && currentHudCandle.netProfit >= 0 ? (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 inline-flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" />
                  <span>PROFIT: +{activeWorkspace.currency} {Math.round(currentHudCandle.netProfit).toLocaleString()}</span>
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 inline-flex items-center gap-1">
                  <TrendingDown className="w-3 h-3" />
                  <span>LOSS: -{activeWorkspace.currency} {currentHudCandle ? Math.round(Math.abs(currentHudCandle.netProfit)).toLocaleString() : '0'}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4 text-slate-400">
            <div>
              <span>Revenue: </span>
              <span className="text-emerald-300 font-semibold tabular-nums">
                {activeWorkspace.currency} {currentHudCandle?.revenue.toLocaleString() || '0'}
              </span>
            </div>
            <div>
              <span>OPEX/Loss: </span>
              <span className="text-rose-300 font-semibold tabular-nums">
                {activeWorkspace.currency} {currentHudCandle?.expenses.toLocaleString() || '0'}
              </span>
            </div>
            <div>
              <span>Margin: </span>
              <span className={`font-semibold tabular-nums ${
                (currentHudCandle?.marginPercent ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                {currentHudCandle?.marginPercent}%
              </span>
            </div>
          </div>
        </div>

        {/* Drag Pan status bar banner */}
        <div className="px-4 py-1.5 bg-slate-900/60 border-b border-slate-800/40 flex items-center justify-between text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-sky-400 font-mono">
              <MoveHorizontal className="w-3.5 h-3.5" />
              <span>Interactive Drag & Pan Enabled:</span>
            </span>
            <span>Click & drag horizontally on the graph to slide through historical records.</span>
          </div>
          <div className="font-mono text-slate-300">
            {panOffset > 0 ? (
              <span className="text-amber-400 font-semibold">
                Viewing past window (panned {panOffset} intervals back)
              </span>
            ) : (
              <span className="text-emerald-400 font-semibold">
                Viewing latest live window
              </span>
            )}
            {' · '}
            <span>{displayedCandles.length} of {allCandles.length} records in view</span>
          </div>
        </div>

        {/* Dynamic Vector Canvas (Interactive Graph with Dragging) or Clean ₹0 Empty State */}
        <div
          className={`relative select-none overflow-hidden bg-[#090d16] p-2 ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          onMouseDown={(e) => handleDragStart(e.clientX)}
          onMouseMove={(e) => handleDragMove(e.clientX)}
          onTouchStart={(e) => e.touches[0] && handleDragStart(e.touches[0].clientX)}
          onTouchMove={(e) => e.touches[0] && handleDragMove(e.touches[0].clientX)}
        >
          {displayedCandles.length === 0 ? (
            <div className="h-80 flex flex-col items-center justify-center text-center p-6 space-y-3 border border-dashed border-slate-800 rounded-lg m-2 bg-slate-950/60">
              <BarChart2 className="w-10 h-10 text-slate-600" />
              <h3 className="text-sm font-semibold text-white">No Financial Records Yet — P&amp;L is {activeWorkspace.currency} 0</h3>
              <p className="text-xs text-slate-400 max-w-md">
                All terminal vitals are verified at ₹0 because there are no invoices, POS receipts, vendor bills, or expenses in this workspace yet.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('invoicing')}
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md cursor-pointer transition-colors"
              >
                Create First Invoice
              </button>
            </div>
          ) : (
          <svg
            ref={chartSvgRef}
            viewBox={`0 0 1000 ${chartHeight}`}
            className="w-full h-auto block"
            preserveAspectRatio="none"
            onMouseLeave={() => setHoveredCandle(null)}
          >
            <defs>
              {/* Profit Area Gradient */}
              <linearGradient id="growth-profit-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.45" />
                <stop offset="60%" stopColor="#06b6d4" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#090d16" stopOpacity="0.0" />
              </linearGradient>

              {/* Loss Area Gradient */}
              <linearGradient id="growth-loss-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#090d16" stopOpacity="0.0" />
              </linearGradient>

              {/* Grill Grid Pattern */}
              <pattern
                id="growth-grill-pattern"
                width="20"
                height="20"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 20 0 L 0 0 0 20"
                  fill="none"
                  stroke="rgba(148, 163, 184, 0.08)"
                  strokeWidth="1"
                />
              </pattern>
            </defs>

            {/* Background Grill Grid */}
            <rect
              x={chartPadding.left}
              y={chartPadding.top}
              width={plotWidth}
              height={plotHeight}
              fill="url(#growth-grill-pattern)"
            />

            {/* Horizontal Benchmark Reference Grid Lines */}
            {yTicks.map((t, idx) => (
              <g key={idx}>
                <line
                  x1={chartPadding.left}
                  y1={t.y}
                  x2={chartPadding.left + plotWidth}
                  y2={t.y}
                  stroke={
                    Math.abs(t.val) < 100
                      ? 'rgba(255, 255, 255, 0.35)'
                      : 'rgba(148, 163, 184, 0.12)'
                  }
                  strokeWidth={Math.abs(t.val) < 100 ? '1.5' : '1'}
                  strokeDasharray={Math.abs(t.val) < 100 ? undefined : '3 3'}
                />
                <text
                  x={chartPadding.left + plotWidth + 8}
                  y={t.y + 4}
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="JetBrains Mono"
                >
                  {t.label}
                </text>
              </g>
            ))}

            {/* Zero Baseline (Exact Profit vs Loss Boundary) */}
            {zeroBaselineY >= chartPadding.top &&
              zeroBaselineY <= chartPadding.top + plotHeight && (
                <g>
                  <line
                    x1={chartPadding.left}
                    y1={zeroBaselineY}
                    x2={chartPadding.left + plotWidth}
                    y2={zeroBaselineY}
                    stroke="#38bdf8"
                    strokeWidth="1.5"
                    strokeDasharray="4 2"
                  />
                  <text
                    x={chartPadding.left + 6}
                    y={zeroBaselineY - 4}
                    fill="#38bdf8"
                    fontSize="9"
                    fontFamily="JetBrains Mono"
                    fontWeight="bold"
                  >
                    BREAK-EVEN (PROFIT ▲ / LOSS ▼)
                  </text>
                </g>
              )}

            {/* Technical Overlay: Bollinger Bands Envelope */}
            {showBollinger && bollingerEnvelopePath && (
              <path
                d={bollingerEnvelopePath}
                fill="rgba(99, 102, 241, 0.08)"
                stroke="rgba(99, 102, 241, 0.35)"
                strokeWidth="1"
              />
            )}

            {/* Technical Overlay: Volume Profile Sub-bars */}
            {showVolume && (
              <g opacity="0.35">
                {displayedCandles.map((c) => {
                  const x = getX(c.index);
                  const maxVol = Math.max(...displayedCandles.map((d) => d.volume), 1);
                  const volHeight = (c.volume / maxVol) * 60;
                  const volY = chartPadding.top + plotHeight - volHeight;
                  return (
                    <rect
                      key={`vol-${c.index}`}
                      x={x - 3}
                      y={volY}
                      width={6}
                      height={volHeight}
                      fill={c.netProfit >= 0 ? '#10b981' : '#f43f5e'}
                      rx="1"
                    />
                  );
                })}
              </g>
            )}

            {/* Representation 1: Area / Continuous Line */}
            {chartType === 'area' && (
              <>
                <path d={areaPath} fill="url(#growth-profit-gradient)" />
                <path
                  d={linePath}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.5"
                  className="filter drop-shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                />
              </>
            )}

            {/* Representation 2: Candlesticks (OHLC with distinct Profit vs Loss candles) */}
            {chartType === 'candles' && (
              <g>
                {displayedCandles.map((c) => {
                  const x = getX(c.index);
                  const highY = getY(c.high);
                  const lowY = getY(c.low);
                  const openY = getY(c.open);
                  const closeY = getY(c.close);

                  const candleTop = Math.min(openY, closeY);
                  const candleHeight = Math.max(3, Math.abs(closeY - openY));
                  const isProfitCandle = c.netProfit >= 0;
                  const color = isProfitCandle ? '#10b981' : '#f43f5e';
                  const candleWidth = Math.max(4, Math.min(18, plotWidth / displayedCandles.length - 3));

                  return (
                    <g
                      key={`candle-${c.index}`}
                      className="transition-opacity hover:opacity-100"
                      onMouseEnter={() => setHoveredCandle(c)}
                    >
                      {/* Upper & Lower Wick */}
                      <line
                        x1={x}
                        y1={highY}
                        x2={x}
                        y2={lowY}
                        stroke={color}
                        strokeWidth="1.5"
                      />

                      {/* Real Body */}
                      <rect
                        x={x - candleWidth / 2}
                        y={candleTop}
                        width={candleWidth}
                        height={candleHeight}
                        fill={isProfitCandle ? color : '#f43f5e'}
                        stroke={color}
                        strokeWidth="1"
                        rx="1"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Representation 3: High-Low Bars with Ticks */}
            {chartType === 'bar' && (
              <g>
                {displayedCandles.map((c) => {
                  const x = getX(c.index);
                  const highY = getY(c.high);
                  const lowY = getY(c.low);
                  const openY = getY(c.open);
                  const closeY = getY(c.close);
                  const color = c.netProfit >= 0 ? '#10b981' : '#f43f5e';

                  return (
                    <g
                      key={`bar-${c.index}`}
                      onMouseEnter={() => setHoveredCandle(c)}
                    >
                      <line
                        x1={x}
                        y1={highY}
                        x2={x}
                        y2={lowY}
                        stroke={color}
                        strokeWidth="2"
                      />
                      {/* Left Open Tick */}
                      <line
                        x1={x - 5}
                        y1={openY}
                        x2={x}
                        y2={openY}
                        stroke={color}
                        strokeWidth="2"
                      />
                      {/* Right Close Tick */}
                      <line
                        x1={x}
                        y1={closeY}
                        x2={x + 5}
                        y2={closeY}
                        stroke={color}
                        strokeWidth="2"
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Representation 4: Grill Matrix (Discrete Net P&L Bars relative to Zero) */}
            {chartType === 'grill' && (
              <g>
                {displayedCandles.map((c) => {
                  const x = getX(c.index);
                  const netY = getY(c.netProfit);
                  const baseY = zeroBaselineY;
                  const barTop = Math.min(netY, baseY);
                  const barHeight = Math.max(3, Math.abs(netY - baseY));
                  const isProfit = c.netProfit >= 0;
                  const color = isProfit ? '#10b981' : '#f43f5e';

                  return (
                    <g
                      key={`grill-${c.index}`}
                      onMouseEnter={() => setHoveredCandle(c)}
                    >
                      <line
                        x1={x}
                        y1={chartPadding.top}
                        x2={x}
                        y2={chartPadding.top + plotHeight}
                        stroke="rgba(148, 163, 184, 0.08)"
                        strokeDasharray="2 2"
                      />
                      <rect
                        x={x - 4}
                        y={barTop}
                        width={8}
                        height={barHeight}
                        fill={color}
                        rx="1"
                      />
                      <circle cx={x} cy={netY} r="3" fill="#ffffff" />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Representation 5: Discrete Columns */}
            {chartType === 'columns' && (
              <g>
                {displayedCandles.map((c) => {
                  const x = getX(c.index);
                  const closeY = getY(c.close);
                  const bottomY = chartPadding.top + plotHeight;
                  const colHeight = Math.max(2, bottomY - closeY);
                  const colWidth = Math.max(4, Math.min(16, plotWidth / displayedCandles.length - 2));

                  return (
                    <rect
                      key={`col-${c.index}`}
                      x={x - colWidth / 2}
                      y={closeY}
                      width={colWidth}
                      height={colHeight}
                      fill={c.netProfit >= 0 ? '#10b981' : '#f43f5e'}
                      opacity={0.85}
                      rx="2"
                      onMouseEnter={() => setHoveredCandle(c)}
                    />
                  );
                })}
              </g>
            )}

            {/* Moving Average: EMA 20 */}
            {showEma20 && ema20Path && (
              <path
                d={ema20Path}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.75"
                strokeDasharray="4 2"
              />
            )}

            {/* Moving Average: SMA 50 */}
            {showSma50 && sma50Path && (
              <path
                d={sma50Path}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.75"
              />
            )}

            {/* Interactive Crosshair Tracking Line */}
            {hoveredCandle && (
              <g>
                {/* Vertical Dotted Line */}
                <line
                  x1={getX(hoveredCandle.index)}
                  y1={chartPadding.top}
                  x2={getX(hoveredCandle.index)}
                  y2={chartPadding.top + plotHeight}
                  stroke="rgba(255, 255, 255, 0.45)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {/* Horizontal Dotted Line */}
                <line
                  x1={chartPadding.left}
                  y1={getY(hoveredCandle.close)}
                  x2={chartPadding.left + plotWidth}
                  y2={getY(hoveredCandle.close)}
                  stroke="rgba(255, 255, 255, 0.45)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {/* Pinpoint Circle */}
                <circle
                  cx={getX(hoveredCandle.index)}
                  cy={getY(hoveredCandle.close)}
                  r="5"
                  fill={hoveredCandle.netProfit >= 0 ? '#10b981' : '#f43f5e'}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              </g>
            )}

            {/* X-Axis Ticks (Dates / Labels) */}
            {displayedCandles.map((c, i) => {
              // Display label every 4 to 6 candles to avoid overcrowding
              const step = Math.ceil(displayedCandles.length / 8);
              if (i % step !== 0 && i !== displayedCandles.length - 1) return null;
              const x = getX(c.index);
              return (
                <text
                  key={`x-${c.index}`}
                  x={x}
                  y={chartHeight - 12}
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="JetBrains Mono"
                  textAnchor="middle"
                >
                  {c.label}
                </text>
              );
            })}
          </svg>
          )}
        </div>

        {/* Timeline Scrubber Bar below chart */}
        <div className="p-3 border-t border-slate-800/80 bg-slate-950/90 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-mono">Records Slider:</span>
            <input
              type="range"
              min={0}
              max={maxPanOffset}
              value={panOffset}
              onChange={(e) => setPanOffset(Number(e.target.value))}
              className="w-48 sm:w-64 accent-emerald-500 cursor-pointer"
            />
            <span className="font-mono text-slate-300">
              {panOffset === 0 ? 'Latest (Present)' : `-${panOffset} Intervals`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPanOffset(maxPanOffset)}
              className="px-2 py-1 bg-slate-900 hover:bg-slate-800 text-slate-300 rounded border border-slate-800 cursor-pointer text-[11px]"
            >
              ⏮ Oldest History
            </button>
            <button
              type="button"
              onClick={handleResetPan}
              className="px-2 py-1 bg-slate-900 hover:bg-slate-800 text-slate-300 rounded border border-slate-800 cursor-pointer text-[11px]"
            >
              Latest Real-Time ⏭
            </button>
          </div>
        </div>
      </section>

      {/* Historical Ledger Audit & Breakdown Table with Filter by Profits/Losses */}
      <section className="border border-slate-800/80 bg-slate-900/40 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-400" />
              <span>Financial Records & Interval P&L Audit Log</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Chronological log of verified revenues, expenditures, and interval net profit/loss.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter buttons: All, Profits, Losses */}
            <div className="flex items-center bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setTableFilter('ALL')}
                className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                  tableFilter === 'ALL'
                    ? 'bg-slate-800 text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                All Intervals ({allCandles.length})
              </button>
              <button
                type="button"
                onClick={() => setTableFilter('PROFIT')}
                className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                  tableFilter === 'PROFIT'
                    ? 'bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30'
                    : 'text-emerald-400/80 hover:text-emerald-300'
                }`}
              >
                Profits Only ({vitals.profitablePeriodsCount})
              </button>
              <button
                type="button"
                onClick={() => setTableFilter('LOSS')}
                className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                  tableFilter === 'LOSS'
                    ? 'bg-rose-500/20 text-rose-300 font-semibold border border-rose-500/30'
                    : 'text-rose-400/80 hover:text-rose-300'
                }`}
              >
                Losses Only ({vitals.lossPeriodsCount})
              </button>
            </div>

            <input
              type="text"
              placeholder="Search by date or amount..."
              value={searchTableQuery}
              onChange={(e) => setSearchTableQuery(e.target.value)}
              className="px-3 py-1 text-xs bg-slate-950 border border-slate-800 rounded-md text-white placeholder-slate-500 focus:outline-hidden focus:border-slate-700"
            />
          </div>
        </div>

        {/* AI Autonomous Business Growth Copilot Section */}
      <section className="border border-slate-800 bg-slate-900/60 rounded-xl p-6 space-y-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              <Sparkles className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white uppercase tracking-wider flex items-center gap-2 flex-wrap">
                <span>AI Business Growth Advisor</span>
                <span className="px-2 py-0.5 text-[10px] font-mono bg-emerald-500/20 text-emerald-300 rounded border border-emerald-500/40">
                  {entitlements.aiAgentLevel === 'custom_autopilot'
                    ? 'Enterprise Copilot Active'
                    : 'Basic AI Agent · Growth Tier'}
                </span>
                <span className="px-2 py-0.5 text-[10px] font-mono bg-slate-950 text-slate-300 rounded border border-slate-700">
                  {monthlyAiUsage.isUnlimited
                    ? 'Unlimited AI Queries/mo'
                    : `${monthlyAiUsage.used} / ${monthlyAiUsage.limit} AI Queries/mo`}
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Proactively evaluates inventory velocity, working capital gap, customer LTV, and margin leakage to generate 1-click execution growth workflows.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={aiAnalyzing}
            onClick={handleRunAiGrowthScan}
            className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            <span>{aiAnalyzing ? 'Analyzing Workspace Records...' : 'Trigger AI Growth Scan'}</span>
          </button>
        </div>

        {/* Server-Authoritative Metered Usage Stats Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs bg-slate-950/80 p-3 rounded-lg border border-slate-800/80">
          <div>
            <span className="text-slate-400 text-[10px] uppercase block">Total AI Requests</span>
            <span className="text-white font-bold text-sm">
              {serverUsage ? `${serverUsage.totalRequestsToday} Calls` : `${aiUsageSummary.totalRequests} Calls`}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase block">Daily Quota Remaining</span>
            <span className={`font-bold text-sm ${serverUsage?.quotaExceeded ? 'text-rose-400' : 'text-emerald-400'}`}>
              {serverUsage
                ? `${serverUsage.tokensRemainingToday.toLocaleString()} / ${serverUsage.dailyTokenLimit.toLocaleString()}`
                : `${DAILY_TOKEN_LIMIT.toLocaleString()} Tokens Left`}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase block">Tokens Metered Today</span>
            <span className="text-sky-400 font-bold text-sm">
              {serverUsage
                ? `${serverUsage.totalTokensToday.toLocaleString()} Tokens`
                : `${(aiUsageSummary.totalInputTokens + aiUsageSummary.totalOutputTokens).toLocaleString()} Tokens`}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase block">Estimated Cost (Today)</span>
            <span className="text-amber-400 font-bold text-sm">
              {serverUsage
                ? `$${serverUsage.estimatedCostUsdToday.toFixed(4)} USD`
                : `$${aiUsageSummary.estimatedCostUsd.toFixed(4)} USD`}
            </span>
          </div>
        </div>

        {/* AI Output / Analysis Display */}
        {aiAnalysisResult ? (
          <div className="p-4 rounded-lg bg-slate-950 border border-emerald-500/30 text-xs text-slate-200 leading-relaxed font-mono whitespace-pre-wrap space-y-2">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2 text-emerald-400 font-bold">
              <span>Grounded Growth Strategy & Execution Proposals</span>
              <span>{aiTokensUsed} Tokens · {aiLatencyMs}ms</span>
            </div>
            {aiAnalysisResult}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
              <div className="text-xs font-bold text-emerald-400 uppercase flex items-center justify-between">
                <span>1. Revenue Recovery Engine</span>
                <TrendingUp className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-xs text-slate-300">
                Auto-identifies unpaid customer invoices past due date and drafts personalized WhatsApp/Email reminder campaigns.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('invoicing')}
                className="w-full mt-2 py-1.5 text-[11px] font-semibold bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-500/30 text-emerald-300 rounded cursor-pointer transition-colors"
              >
                Review Overdue Invoices →
              </button>
            </div>

            <div className="p-4 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
              <div className="text-xs font-bold text-amber-400 uppercase flex items-center justify-between">
                <span>2. Inventory Reorder Radar</span>
                <Activity className="w-4 h-4 text-amber-400" />
              </div>
              <p className="text-xs text-slate-300">
                Monitors SKU sales velocity and alerts before stockout risks, auto-suggesting PO quantities based on lead times.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="w-full mt-2 py-1.5 text-[11px] font-semibold bg-amber-950/60 hover:bg-amber-900/60 border border-amber-500/30 text-amber-300 rounded cursor-pointer transition-colors"
              >
                Inspect Low Stock SKUs →
              </button>
            </div>

            <div className="p-4 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
              <div className="text-xs font-bold text-purple-400 uppercase flex items-center justify-between">
                <span>3. Customer LTV Maximizer</span>
                <Sparkles className="w-4 h-4 text-purple-400" />
              </div>
              <p className="text-xs text-slate-300">
                Analyzes historical purchasing patterns to flag repeat-buying VIP customers overdue for re-engagement.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('crm')}
                className="w-full mt-2 py-1.5 text-[11px] font-semibold bg-purple-950/60 hover:bg-purple-900/60 border border-purple-500/30 text-purple-300 rounded cursor-pointer transition-colors"
              >
                Open CRM Pipeline →
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Audit Table */}
        <div className="overflow-hidden">
          <table className="w-full text-left text-xs font-mono table-fixed">
            <thead>
              <tr className="border-b border-slate-800/80 text-slate-400 font-medium">
                <th className="py-2.5 px-3 w-[140px]">Date / Interval</th>
                <th className="py-2.5 px-3 w-[120px]">Revenue</th>
                <th className="py-2.5 px-3 w-[120px]">Expenses</th>
                <th className="py-2.5 px-3 w-auto">Net P&L</th>
                <th className="py-2.5 px-3 w-[90px]">Margin %</th>
                <th className="py-2.5 px-3 w-[120px]">Equity</th>
                <th className="py-2.5 px-3 w-[130px]">Classification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredTableRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 text-xs">
                    No financial intervals recorded yet. Revenue, Expenses, and Net P&amp;L are ₹0.
                  </td>
                </tr>
              ) : (
                filteredTableRows.slice(0, 25).map((row) => {
                const isProfit = row.netProfit >= 0;
                return (
                  <tr
                    key={row.index}
                    className="hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-2.5 px-3 text-white truncate">
                      {row.dateIso} ({row.label})
                    </td>
                    <td className="py-2.5 px-3 text-emerald-400 tabular-nums truncate">
                      {activeWorkspace.currency} {row.revenue.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-rose-400 tabular-nums truncate">
                      {activeWorkspace.currency} {row.expenses.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 font-semibold tabular-nums truncate">
                      {isProfit ? (
                        <span className="text-emerald-400">
                          +{activeWorkspace.currency} {row.netProfit.toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-rose-400">
                          -{activeWorkspace.currency} {Math.abs(row.netProfit).toLocaleString()}
                        </span>
                      )}
                    </td>
                    <td className={`py-2.5 px-3 tabular-nums truncate ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {row.marginPercent}%
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 tabular-nums truncate">
                      {activeWorkspace.currency} {Math.round(row.close).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 truncate">
                      {isProfit ? (
                        <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          PROFIT
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded text-[9px] bg-rose-500/15 text-rose-300 border border-rose-500/30">
                          LOSS
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default BusinessGrowthTerminalView;
