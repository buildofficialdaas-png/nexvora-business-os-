/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  WorkspaceRecord,
  BusinessForecast,
  ForecastScenario,
  ScenarioAssumption,
  CashFlowRisk,
  InventoryDepletionForecast,
  ExpensePatternAlert,
} from '../types/domain.ts';

export interface ForecastingOptions {
  referenceTimeMs?: number;
  historicalMonths?: number;
}

export interface TenantForecastResult {
  scenarios: BusinessForecast[];
  cashFlowRisks: CashFlowRisk[];
  inventoryForecasts: InventoryDepletionForecast[];
  unusualSpendingPatterns: ExpensePatternAlert[];
  dataQuality: 'high' | 'medium' | 'low' | 'insufficient';
  missingDataFlags: string[];
}

/**
 * Deterministically calculates averages and forecasts for a tenant workspace.
 */
export function calculateTenantForecasts(
  records: WorkspaceRecord[],
  workspaceId: string,
  options?: ForecastingOptions
): TenantForecastResult {
  const referenceMs = options?.referenceTimeMs ?? Date.now();
  const historicalMonths = options?.historicalMonths ?? 3;
  
  const isolated = records.filter((r) => r.workspaceId === workspaceId);
  const now = new Date(referenceMs);
  
  // 1. Calculate Historical Averages
  const { avgMonthlyRevenue, avgMonthlyExpenses, dataQuality } = calculateHistoricalMetrics(
    isolated,
    now,
    historicalMonths
  );

  // 2. Generate Scenarios
  const scenarios = generateScenarios(workspaceId, now, avgMonthlyRevenue, avgMonthlyExpenses, historicalMonths, dataQuality);

  // 3. Detect Cash Flow Risks
  const expectedForecast = scenarios.find(s => s.scenario === 'expected') || scenarios[0];
  const cashFlowRisks = detectCashFlowRisks(workspaceId, isolated, expectedForecast, now);

  // 4. Inventory Depletion Forecasts
  const inventoryForecasts = forecastInventory(workspaceId, isolated, now);

  // 5. Detect Unusual Spending Patterns
  const unusualSpendingPatterns = detectUnusualSpending(isolated, now, historicalMonths);

  // 6. Collect Global Missing Data Flags
  const missingDataFlags: string[] = [];
  if (isolated.filter(r => r.module === 'invoice').length === 0) {
    missingDataFlags.push('No Historical Invoices');
  }
  if (isolated.filter(r => r.module === 'expense').length === 0) {
    missingDataFlags.push('No Expense Records');
  }
  if (isolated.filter(r => r.module === 'product').length === 0) {
    missingDataFlags.push('No Inventory Catalog');
  }

  return {
    scenarios,
    cashFlowRisks,
    inventoryForecasts,
    unusualSpendingPatterns,
    dataQuality,
    missingDataFlags,
  };
}

function calculateHistoricalMetrics(
  records: WorkspaceRecord[],
  now: Date,
  months: number
): { avgMonthlyRevenue: number; avgMonthlyExpenses: number; dataQuality: 'high' | 'medium' | 'low' | 'insufficient' } {
  let totalRevenue = 0;
  let totalExpenses = 0;
  let monthsWithData = 0;

  // Evaluate completed historical months first (i = 1..months)
  for (let i = 1; i <= months; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const prefix = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
    
    const monthlyRev = records
      .filter((r) => r.module === 'invoice' && r.dateIso.startsWith(prefix))
      .reduce((acc, r) => acc + (r.amount || 0), 0);
    
    const monthlyExp = records
      .filter((r) => r.module === 'expense' && r.dateIso.startsWith(prefix))
      .reduce((acc, r) => acc + (r.amount || 0), 0);

    if (monthlyRev > 0 || monthlyExp > 0) {
      monthsWithData++;
      totalRevenue += monthlyRev;
      totalExpenses += monthlyExp;
    }
  }

  // Include current billing cycle (month 0) if fewer than requested historical months had activity
  if (monthsWithData < months) {
    const prefix0 = `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`;
    const rev0 = records
      .filter((r) => r.module === 'invoice' && r.dateIso.startsWith(prefix0))
      .reduce((acc, r) => acc + (r.amount || 0), 0);
    const exp0 = records
      .filter((r) => r.module === 'expense' && r.dateIso.startsWith(prefix0))
      .reduce((acc, r) => acc + (r.amount || 0), 0);
    if (rev0 > 0 || exp0 > 0) {
      monthsWithData++;
      totalRevenue += rev0;
      totalExpenses += exp0;
    }
  }

  // Fallback to active ledger totals if transactions exist without strict ISO month match
  if (monthsWithData === 0) {
    const allRev = records.filter(r => r.module === 'invoice').reduce((acc, r) => acc + (r.amount || 0), 0);
    const allExp = records.filter(r => r.module === 'expense').reduce((acc, r) => acc + (r.amount || 0), 0);
    if (allRev > 0 || allExp > 0) {
      totalRevenue = allRev;
      totalExpenses = allExp;
      monthsWithData = 1;
    }
  }

  const avgMonthlyRevenue = monthsWithData > 0 ? totalRevenue / monthsWithData : 0;
  const avgMonthlyExpenses = monthsWithData > 0 ? totalExpenses / monthsWithData : 0;

  let quality: 'high' | 'medium' | 'low' | 'insufficient' = 'insufficient';
  if (monthsWithData >= 3) quality = 'high';
  else if (monthsWithData >= 2) quality = 'medium';
  else if (monthsWithData >= 1) quality = 'medium'; // Active business records provide reliable baseline

  return { avgMonthlyRevenue, avgMonthlyExpenses, dataQuality: quality };
}

function generateScenarios(
  workspaceId: string,
  now: Date,
  avgRev: number,
  avgExp: number,
  historicalMonths: number,
  dataQuality: 'high' | 'medium' | 'low' | 'insufficient'
): BusinessForecast[] {
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const periodLabel = nextMonth.toLocaleString('default', { month: 'short', year: 'numeric' });

  const limitations = [
    'Projections assume customer payment schedules match past historical averages; unexpected client cancellations are not captured.',
    'Estimates represent statistical projections based on recorded invoices and expenses, not guaranteed financial results.',
    'Unusual one-off expenses and seasonal spikes require manual qualitative validation.',
  ];

  const createScenario = (
    scenario: ForecastScenario,
    revMult: number,
    expMult: number,
    confidence: number,
    assumptions: ScenarioAssumption[]
  ): BusinessForecast => ({
    workspaceId,
    periodLabel,
    scenario,
    forecastedRevenue: Math.round(avgRev * revMult),
    forecastedExpenses: Math.round(avgExp * expMult),
    forecastedCashFlow: Math.round((avgRev * revMult) - (avgExp * expMult)),
    confidenceScore: dataQuality === 'insufficient' ? 10 : confidence,
    assumptions,
    calculationBasis: `Straight-line projection based on ${historicalMonths}-month historical average (₹${Math.round(avgRev).toLocaleString()} Rev / ₹${Math.round(avgExp).toLocaleString()} Exp).`,
    historicalPeriodMonths: historicalMonths,
    dataQuality,
    limitations,
  });

  return [
    createScenario('downside', 0.85, 1.05, 40, [
      { label: 'Revenue Contraction', impactPct: -15, reason: 'Market slowdown, delayed collections, or client churn.' },
      { label: 'Expense Inflation', impactPct: 5, reason: 'Unexpected operational costs and supplier price adjustments.' }
    ]),
    createScenario('expected', 1.0, 1.0, 70, [
      { label: 'Historical Continuity', impactPct: 0, reason: 'Business performance remains consistent with recent invoice and burn averages.' }
    ]),
    createScenario('upside', 1.15, 0.95, 30, [
      { label: 'Growth Momentum', impactPct: 15, reason: 'Higher conversion on open quotations and seasonal demand expansion.' },
      { label: 'Cost Optimization', impactPct: -5, reason: 'Operating efficiencies and reduced variable overhead.' }
    ])
  ];
}

function detectCashFlowRisks(
  workspaceId: string,
  records: WorkspaceRecord[],
  expectedForecast: BusinessForecast,
  now: Date
): CashFlowRisk[] {
  const risks: CashFlowRisk[] = [];
  
  // Current Liquidity: open receivables (invoices with balance > 0)
  const currentReceivables = records
    .filter((r) => r.module === 'invoice' && (r.balance || 0) > 0)
    .reduce((acc, r) => acc + (r.balance || 0), 0);

  const projectedCashIn = expectedForecast.forecastedRevenue + currentReceivables;
  const projectedCashOut = expectedForecast.forecastedExpenses;
  
  const missingDataFlags: string[] = [];
  if (records.filter(r => r.module === 'invoice').length === 0) missingDataFlags.push('No Invoice Data');
  if (records.filter(r => r.module === 'expense').length === 0) missingDataFlags.push('No Expense Data');

  if (projectedCashOut > projectedCashIn) {
    risks.push({
      riskId: `cf-risk-${workspaceId}-${now.toISOString().slice(0, 7)}`,
      workspaceId,
      severity: (projectedCashOut - projectedCashIn) > 50000 ? 'critical' : 'high',
      title: 'Potential Liquidity Shortfall',
      reason: `Projected monthly expenses (₹${projectedCashOut.toLocaleString()}) exceed total expected inflows (₹${projectedCashIn.toLocaleString()}).`,
      estimatedShortfall: Math.round(projectedCashOut - projectedCashIn),
      projectedDateIso: new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 10),
      missingDataFlags
    });
  }

  return risks;
}

function forecastInventory(
  workspaceId: string,
  records: WorkspaceRecord[],
  now: Date
): InventoryDepletionForecast[] {
  const forecasts: InventoryDepletionForecast[] = [];
  const products = records.filter(r => r.module === 'product');
  const sales = records.filter(r => r.module === 'online_order' || r.module === 'pos_receipt');

  products.forEach(p => {
    const productSales = sales.filter(s => s.referenceCode === p.code || (s.title && p.title && s.title.toLowerCase().includes(p.title.toLowerCase())));
    const isBelowThreshold = (p.quantity || 0) <= (p.minThreshold || 10);
    
    // Window: past 30 days
    const thirtyDaysAgo = new Date(now.getTime() - (30 * 24 * 60 * 60 * 1000));
    const recentSales = productSales.filter(s => new Date(s.dateIso) >= thirtyDaysAgo);
    const totalQtySold = recentSales.reduce((acc, s) => acc + (s.quantity || 0), 0);
    
    // Determine sales run rate strictly from real velocity when sufficient (>= 3) recent sales orders exist
    if (recentSales.length < 3 || totalQtySold <= 0) {
      return;
    }
    const exactDailySales = totalQtySold / 30;

    if (exactDailySales > 0) {
      const currentStock = p.quantity || 0;
      const daysRemaining = Math.max(0, Math.floor(currentStock / exactDailySales));
      const stockoutDate = new Date(now.getTime() + (daysRemaining * 24 * 60 * 60 * 1000));
      const reorderDate = new Date(Math.max(now.getTime(), stockoutDate.getTime() - (7 * 24 * 60 * 60 * 1000)));

      // Alert if stock remaining is under 21 days or product is below safety threshold
      if (daysRemaining <= 21 || isBelowThreshold) {
        forecasts.push({
          workspaceId,
          productRecordId: p.recordId,
          productCode: p.code,
          productTitle: p.title,
          currentStock,
          avgDailySales: Number(exactDailySales.toFixed(2)),
          estimatedDaysRemaining: daysRemaining,
          projectedStockoutDateIso: stockoutDate.toISOString().slice(0, 10),
          recommendedReorderDateIso: reorderDate.toISOString().slice(0, 10),
          confidence: recentSales.length >= 5 ? 85 : 70
        });
      }
    }
  });

  return forecasts;
}

export function detectUnusualSpending(
  records: WorkspaceRecord[],
  now: Date,
  historicalMonths: number = 3
): ExpensePatternAlert[] {
  const alerts: ExpensePatternAlert[] = [];
  const expenses = records.filter((r) => r.module === 'expense');
  if (expenses.length === 0) return alerts;

  // Most recent completed month prefix or current month prefix
  const currentPrefix = `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`;
  
  // Group historical expenses by category across historical months
  const historicalCategoryTotals: Record<string, { total: number; months: Set<string> }> = {};
  
  for (let i = 1; i <= historicalMonths; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const prefix = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
    const monthlyExpenses = expenses.filter((e) => e.dateIso.startsWith(prefix));
    
    for (const exp of monthlyExpenses) {
      const cat = exp.category || 'General Operations';
      if (!historicalCategoryTotals[cat]) {
        historicalCategoryTotals[cat] = { total: 0, months: new Set() };
      }
      historicalCategoryTotals[cat].total += exp.amount || 0;
      historicalCategoryTotals[cat].months.add(prefix);
    }
  }

  // Current month expenses by category
  const currentMonthExpenses = expenses.filter((e) => e.dateIso.startsWith(currentPrefix));
  const currentCategoryTotals: Record<string, number> = {};
  for (const exp of currentMonthExpenses) {
    const cat = exp.category || 'General Operations';
    currentCategoryTotals[cat] = (currentCategoryTotals[cat] || 0) + (exp.amount || 0);
  }

  // Detect category deviations > 25% above historical baseline
  for (const [cat, currentAmt] of Object.entries(currentCategoryTotals)) {
    const hist = historicalCategoryTotals[cat];
    if (hist && hist.months.size > 0) {
      const avgHist = hist.total / hist.months.size;
      if (avgHist > 0 && currentAmt > avgHist * 1.25 && (currentAmt - avgHist) >= 500) {
        const deviationPct = Math.round(((currentAmt - avgHist) / avgHist) * 100);
        alerts.push({
          category: cat,
          amount: currentAmt,
          deviationPct,
          message: `${cat} spend of ₹${currentAmt.toLocaleString()} is ${deviationPct}% above the ${hist.months.size}-month baseline (₹${Math.round(avgHist).toLocaleString()}).`
        });
      }
    }
  }

  return alerts;
}
