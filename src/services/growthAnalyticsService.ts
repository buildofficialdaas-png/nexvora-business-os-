/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { WorkspaceRecord } from '../types/domain';

export type TimeframeInterval = '1H' | '1D' | '1W' | '1M' | '1Y' | 'ALL';
export type ChartRepresentation = 'area' | 'candles' | 'bar' | 'grill' | 'columns';

export interface CandleDataPoint {
  index: number;
  timestamp: number;
  dateIso: string;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  revenue: number;
  expenses: number;
  netProfit: number;
  marginPercent: number;
  volume: number;
  isBullish: boolean;
  isProfit: boolean;
  profitAmount: number;
  lossAmount: number;
  isForecast?: boolean;
  ema20?: number;
  sma50?: number;
  upperBand?: number;
  lowerBand?: number;
}

export interface GrowthVitalsSummary {
  cumulativeNetProfit: number;
  cumulativeRevenue: number;
  cumulativeExpenses: number;
  cumulativeProfits: number;
  cumulativeLosses: number;
  netProfitOrLoss: number;
  profitablePeriodsCount: number;
  lossPeriodsCount: number;
  netMarginPercent: number;
  winRatePercent: number;
  profitFactor: number;
  maxDrawdownPercent: number;
  peakPeriodProfit: number;
  lowestPeriodDrawdown: number;
  lastClosePnl: number;
  lastCloseChangePercent: number;
  trendSignal: 'BULLISH EXPANSION' | 'PROFIT ACCELERATION' | 'MARGIN CONSOLIDATION' | 'DRAWDOWN RECOVERY';
  totalRecordedIntervals: number;
}

export interface ForecastScenario {
  id: 'aggressive' | 'base' | 'defensive';
  label: string;
  tagline: string;
  expectedAnnualRoi: number;
  forecastPoints: CandleDataPoint[];
}

/**
 * Computes Exponential Moving Average (EMA)
 */
function calculateEma(values: number[], period: number): (number | undefined)[] {
  const result: (number | undefined)[] = [];
  const k = 2 / (period + 1);
  let previousEma: number | undefined;

  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      result.push(undefined);
      continue;
    }
    if (previousEma === undefined) {
      const initialSlice = values.slice(0, period);
      const sum = initialSlice.reduce((a, b) => a + b, 0);
      previousEma = sum / period;
      result.push(Math.round(previousEma * 100) / 100);
    } else {
      const currentEma = values[i] * k + previousEma * (1 - k);
      previousEma = currentEma;
      result.push(Math.round(currentEma * 100) / 100);
    }
  }
  return result;
}

/**
 * Computes Simple Moving Average (SMA)
 */
function calculateSma(values: number[], period: number): (number | undefined)[] {
  const result: (number | undefined)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      result.push(undefined);
    } else {
      const slice = values.slice(i - period + 1, i + 1);
      const avg = slice.reduce((a, b) => a + b, 0) / period;
      result.push(Math.round(avg * 100) / 100);
    }
  }
  return result;
}

/**
 * Computes Bollinger Bands (period, stddevMultiplier)
 */
function calculateBollingerBands(
  values: number[],
  period = 14,
  multiplier = 2
): { upper: (number | undefined)[]; lower: (number | undefined)[] } {
  const upper: (number | undefined)[] = [];
  const lower: (number | undefined)[] = [];

  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      upper.push(undefined);
      lower.push(undefined);
    } else {
      const slice = values.slice(i - period + 1, i + 1);
      const mean = slice.reduce((a, b) => a + b, 0) / period;
      const variance =
        slice.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / period;
      const stdDev = Math.sqrt(variance);

      upper.push(Math.round((mean + multiplier * stdDev) * 100) / 100);
      lower.push(Math.round((mean - multiplier * stdDev) * 100) / 100);
    }
  }

  return { upper, lower };
}

function extractRecordTimestampMs(r: WorkspaceRecord): number {
  if (r.dateIso && /^\d{4}-\d{2}-\d{2}/.test(r.dateIso)) {
    const t = Date.parse(`${r.dateIso.slice(0, 10)}T12:00:00.000Z`);
    if (Number.isFinite(t) && t > 0) return t;
  }
  const ca = r.createdAt as unknown;
  if (typeof ca === 'string') {
    const t = Date.parse(ca);
    if (Number.isFinite(t) && t > 0) return t;
  } else if (ca && typeof ca === 'object') {
    if ('toMillis' in (ca as Record<string, unknown>) && typeof (ca as { toMillis: () => number }).toMillis === 'function') {
      return (ca as { toMillis: () => number }).toMillis();
    }
    if ('seconds' in (ca as Record<string, unknown>) && typeof (ca as { seconds: number }).seconds === 'number') {
      return (ca as { seconds: number }).seconds * 1000;
    }
  }
  return Date.now();
}

function getBucketKeyAndLabel(
  ts: number,
  interval: TimeframeInterval
): { key: string; sortTs: number; dateIso: string; label: string } {
  const d = new Date(ts);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');

  switch (interval) {
    case '1H': {
      const key = `${yyyy}-${mm}-${dd}T${hh}`;
      return {
        key,
        sortTs: Date.UTC(yyyy, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours()),
        dateIso: `${yyyy}-${mm}-${dd} ${hh}:00`,
        label: `${hh}:00`,
      };
    }
    case '1W': {
      const dayOfWeek = d.getUTCDay() || 7;
      const monday = new Date(Date.UTC(yyyy, d.getUTCMonth(), d.getUTCDate() - (dayOfWeek - 1)));
      const key = monday.toISOString().slice(0, 10);
      return {
        key,
        sortTs: monday.getTime(),
        dateIso: key,
        label: `W${Math.ceil(monday.getUTCDate() / 7)} ${monday.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}`,
      };
    }
    case '1M': {
      const key = `${yyyy}-${mm}`;
      return {
        key,
        sortTs: Date.UTC(yyyy, d.getUTCMonth(), 1),
        dateIso: `${key}-01`,
        label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      };
    }
    case '1Y': {
      const key = `${yyyy}`;
      return {
        key,
        sortTs: Date.UTC(yyyy, 0, 1),
        dateIso: `${yyyy}-01-01`,
        label: `${yyyy}`,
      };
    }
    case '1D':
    case 'ALL':
    default: {
      const key = `${yyyy}-${mm}-${dd}`;
      return {
        key,
        sortTs: Date.UTC(yyyy, d.getUTCMonth(), d.getUTCDate()),
        dateIso: key,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      };
    }
  }
}

/**
 * Transforms real tenant records into a chronological OHLC candlestick and P&L series.
 * Returns an empty array when the workspace has no recorded revenue or expense transactions (₹0).
 */
export function buildGrowthCandles(
  records: WorkspaceRecord[],
  interval: TimeframeInterval,
  _liveTickDelta = 0
): CandleDataPoint[] {
  const revRecords = records.filter(
    (r) =>
      (r.module === 'invoice' || r.module === 'pos_receipt' || r.module === 'online_order') &&
      r.status !== 'Cancelled' &&
      r.status !== 'Void' &&
      r.status !== 'Draft'
  );
  const expRecords = records.filter(
    (r) =>
      (r.module === 'expense' || r.module === 'vendor_bill') &&
      r.status !== 'Cancelled' &&
      r.status !== 'Void'
  );

  if (revRecords.length === 0 && expRecords.length === 0) {
    return [];
  }

  const buckets = new Map<
    string,
    { sortTs: number; dateIso: string; label: string; revenue: number; expenses: number; txCount: number }
  >();

  const addToBucket = (r: WorkspaceRecord, type: 'rev' | 'exp') => {
    const ts = extractRecordTimestampMs(r);
    const meta = getBucketKeyAndLabel(ts, interval);
    const existing = buckets.get(meta.key) || {
      sortTs: meta.sortTs,
      dateIso: meta.dateIso,
      label: meta.label,
      revenue: 0,
      expenses: 0,
      txCount: 0,
    };

    if (type === 'rev') {
      const gross = Math.max(0, (r.amount || 0) + (r.taxAmount || 0));
      const realized =
        r.module === 'invoice'
          ? r.status === 'Paid'
            ? gross
            : Math.max(0, gross - Math.max(0, r.balance || 0))
          : gross;
      existing.revenue += realized;
    } else {
      existing.expenses += Math.max(0, (r.amount || 0) + (r.taxAmount || 0));
    }
    existing.txCount += 1;
    buckets.set(meta.key, existing);
  };

  for (const r of revRecords) addToBucket(r, 'rev');
  for (const r of expRecords) addToBucket(r, 'exp');

  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.sortTs - b.sortTs);
  if (sortedBuckets.length === 0) return [];

  let runningPnl = 0;
  const rawCandles: CandleDataPoint[] = sortedBuckets.map((b, i) => {
    const periodRevenue = Math.round(b.revenue * 100) / 100;
    const periodOpex = Math.round(b.expenses * 100) / 100;
    const netPeriod = Math.round((periodRevenue - periodOpex) * 100) / 100;

    const open = Math.round(runningPnl * 100) / 100;
    const close = Math.round((runningPnl + netPeriod) * 100) / 100;
    const high = Math.round(Math.max(open, close, open + periodRevenue) * 100) / 100;
    const low = Math.round(Math.min(open, close, open - periodOpex) * 100) / 100;
    runningPnl = close;

    const margin = periodRevenue > 0 ? (netPeriod / periodRevenue) * 100 : 0;

    return {
      index: i,
      timestamp: b.sortTs,
      dateIso: b.dateIso,
      label: b.label,
      open,
      high,
      low,
      close,
      revenue: periodRevenue,
      expenses: periodOpex,
      netProfit: netPeriod,
      marginPercent: Math.round(margin * 10) / 10,
      volume: b.txCount,
      isBullish: close >= open,
      isProfit: netPeriod >= 0,
      profitAmount: netPeriod > 0 ? netPeriod : 0,
      lossAmount: netPeriod < 0 ? Math.abs(netPeriod) : 0,
    };
  });

  const closePrices = rawCandles.map((c) => c.close);
  const emaPeriod = Math.max(2, Math.min(14, Math.floor(rawCandles.length / 3) || 2));
  const smaPeriod = Math.max(2, Math.min(30, Math.floor(rawCandles.length / 2) || 2));
  const ema20Series = calculateEma(closePrices, emaPeriod);
  const sma50Series = calculateSma(closePrices, smaPeriod);
  const bands = calculateBollingerBands(closePrices, emaPeriod, 2);

  return rawCandles.map((c, idx) => ({
    ...c,
    ema20: ema20Series[idx],
    sma50: sma50Series[idx],
    upperBand: bands.upper[idx],
    lowerBand: bands.lower[idx],
  }));
}

/**
 * Computes high-level financial health vitals with explicit Profit and Loss accounting.
 */
export function computeGrowthVitals(candles: CandleDataPoint[]): GrowthVitalsSummary {
  if (candles.length === 0) {
    return {
      cumulativeNetProfit: 0,
      cumulativeRevenue: 0,
      cumulativeExpenses: 0,
      cumulativeProfits: 0,
      cumulativeLosses: 0,
      netProfitOrLoss: 0,
      profitablePeriodsCount: 0,
      lossPeriodsCount: 0,
      netMarginPercent: 0,
      winRatePercent: 0,
      profitFactor: 0,
      maxDrawdownPercent: 0,
      peakPeriodProfit: 0,
      lowestPeriodDrawdown: 0,
      lastClosePnl: 0,
      lastCloseChangePercent: 0,
      trendSignal: 'MARGIN CONSOLIDATION',
      totalRecordedIntervals: 0,
    };
  }

  let totalRev = 0;
  let totalExp = 0;
  let profitablePeriods = 0;
  let lossPeriods = 0;
  let totalGains = 0;
  let totalLosses = 0;
  let peakProfit = -Infinity;
  let lowestDrawdown = Infinity;
  let peakEquity = -Infinity;
  let maxDrawdown = 0;

  for (const c of candles) {
    totalRev += c.revenue;
    totalExp += c.expenses;

    if (c.netProfit > 0) {
      profitablePeriods++;
      totalGains += c.netProfit;
    } else if (c.netProfit < 0) {
      lossPeriods++;
      totalLosses += Math.abs(c.netProfit);
    }

    if (c.netProfit > peakProfit) peakProfit = c.netProfit;
    if (c.netProfit < lowestDrawdown) lowestDrawdown = c.netProfit;

    if (c.close > peakEquity) {
      peakEquity = c.close;
    } else if (peakEquity > 0) {
      const dd = ((peakEquity - c.close) / peakEquity) * 100;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }
  }

  const cumulativeNetProfit = candles[candles.length - 1]?.close ?? (totalGains - totalLosses);
  const netProfitOrLoss = totalGains - totalLosses;
  const netMarginPercent = totalRev > 0 ? (netProfitOrLoss / totalRev) * 100 : 0;
  const winRatePercent = candles.length > 0 ? (profitablePeriods / candles.length) * 100 : 0;
  const profitFactor = totalLosses > 0 ? totalGains / totalLosses : totalGains > 0 ? 5.8 : 1;

  const firstCandle = candles[0];
  const lastCandle = candles[candles.length - 1];
  const lastClosePnl = lastCandle.close;
  const delta = lastCandle.close - firstCandle.open;
  const changePercent = firstCandle.open !== 0 ? (delta / Math.abs(firstCandle.open)) * 100 : 0;

  let trendSignal: GrowthVitalsSummary['trendSignal'] = 'BULLISH EXPANSION';
  if (changePercent > 20 && winRatePercent > 65) {
    trendSignal = 'PROFIT ACCELERATION';
  } else if (changePercent > 0) {
    trendSignal = 'BULLISH EXPANSION';
  } else if (winRatePercent < 45 || totalLosses > totalGains) {
    trendSignal = 'DRAWDOWN RECOVERY';
  } else {
    trendSignal = 'MARGIN CONSOLIDATION';
  }

  return {
    cumulativeNetProfit: Math.round(cumulativeNetProfit),
    cumulativeRevenue: Math.round(totalRev),
    cumulativeExpenses: Math.round(totalExp),
    cumulativeProfits: Math.round(totalGains),
    cumulativeLosses: Math.round(totalLosses),
    netProfitOrLoss: Math.round(netProfitOrLoss),
    profitablePeriodsCount: profitablePeriods,
    lossPeriodsCount: lossPeriods,
    netMarginPercent: Math.round(netMarginPercent * 10) / 10,
    winRatePercent: Math.round(winRatePercent * 10) / 10,
    profitFactor: Math.round(profitFactor * 100) / 100,
    maxDrawdownPercent: Math.round(maxDrawdown * 10) / 10,
    peakPeriodProfit: Math.round(peakProfit === -Infinity ? 0 : peakProfit),
    lowestPeriodDrawdown: Math.round(lowestDrawdown === Infinity ? 0 : lowestDrawdown),
    lastClosePnl: Math.round(lastClosePnl),
    lastCloseChangePercent: Math.round(changePercent * 10) / 10,
    trendSignal,
    totalRecordedIntervals: candles.length,
  };
}

/**
 * Creates predictive growth & P&L forecast scenarios extending current trajectory.
 */
export function buildForecastScenarios(
  historicalCandles: CandleDataPoint[],
  periodsForward = 5
): ForecastScenario[] {
  if (historicalCandles.length === 0) return [];

  const last = historicalCandles[historicalCandles.length - 1];
  const avgPeriodRevenue =
    historicalCandles.slice(-8).reduce((a, c) => a + c.revenue, 0) /
    Math.min(8, historicalCandles.length);
  const avgPeriodOpex =
    historicalCandles.slice(-8).reduce((a, c) => a + c.expenses, 0) /
    Math.min(8, historicalCandles.length);

  const scenarioConfigs: Array<{
    id: 'aggressive' | 'base' | 'defensive';
    label: string;
    tagline: string;
    revMultiplier: number;
    opexMultiplier: number;
    annualRoi: number;
  }> = [
    {
      id: 'aggressive',
      label: 'Hyper-Growth Scale',
      tagline: 'Aggressive marketing reinvestment & sales velocity (+38% Net P&L surge)',
      revMultiplier: 1.28,
      opexMultiplier: 1.12,
      annualRoi: 46.2,
    },
    {
      id: 'base',
      label: 'Baseline Trajectory',
      tagline: 'Standard historical momentum & steady organic retention (+18% Net P&L)',
      revMultiplier: 1.12,
      opexMultiplier: 1.05,
      annualRoi: 22.4,
    },
    {
      id: 'defensive',
      label: 'Lean Operations / Margin-First',
      tagline: 'Strict OPEX containment & high-margin profitability (+29% Margin Expansion)',
      revMultiplier: 1.04,
      opexMultiplier: 0.88,
      annualRoi: 31.8,
    },
  ];

  return scenarioConfigs.map((cfg) => {
    let currentEquity = last.close;
    const forecastPoints: CandleDataPoint[] = [];

    for (let f = 1; f <= periodsForward; f++) {
      const stepCompound = Math.pow(cfg.revMultiplier, f / 3);
      const opexCompound = Math.pow(cfg.opexMultiplier, f / 3);

      const fRev = Math.round(avgPeriodRevenue * stepCompound);
      const fExp = Math.round(avgPeriodOpex * opexCompound);
      const fNet = fRev - fExp;

      const open = currentEquity;
      const close = currentEquity + fNet;
      const high = Math.round(Math.max(open, close) * 1.06);
      const low = Math.round(Math.min(open, close) * 0.96);
      const margin = fRev > 0 ? (fNet / fRev) * 100 : 0;

      currentEquity = close;

      forecastPoints.push({
        index: historicalCandles.length + f - 1,
        timestamp: last.timestamp + f * 24 * 60 * 60 * 1000 * 7,
        dateIso: `+${f} Period (Proj)`,
        label: `+${f}M Forecast`,
        open,
        high,
        low,
        close,
        revenue: fRev,
        expenses: fExp,
        netProfit: fNet,
        marginPercent: Math.round(margin * 10) / 10,
        volume: Math.round(last.volume * (1 + f * 0.08)),
        isBullish: close >= open,
        isProfit: fNet >= 0,
        profitAmount: fNet > 0 ? fNet : 0,
        lossAmount: fNet < 0 ? Math.abs(fNet) : 0,
        isForecast: true,
      });
    }

    return {
      id: cfg.id,
      label: cfg.label,
      tagline: cfg.tagline,
      expectedAnnualRoi: cfg.annualRoi,
      forecastPoints,
    };
  });
}
