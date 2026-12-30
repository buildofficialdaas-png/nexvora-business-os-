/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  WorkspaceRecord,
  TrendMetric,
  BusinessIntelligenceInsight,
  InsightCategory,
  InsightSeverity,
} from '../types/domain.ts';

export interface BIServiceOptions {
  referenceTimeMs?: number;
}

/**
 * Aggregates financial data by month for trend analysis.
 */
export function aggregateMonthlyData(
  records: WorkspaceRecord[],
  module: 'invoice' | 'expense',
  months: number = 6,
  referenceTimeMs: number = Date.now()
): { label: string; value: number; dateIso: string }[] {
  const now = new Date(referenceTimeMs);
  const results: { label: string; value: number; dateIso: string }[] = [];

  for (let i = 0; i < months; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const year = d.getFullYear();
    const month = d.getMonth() + 1; // 1-indexed
    const label = d.toLocaleString('default', { month: 'short', year: '2-digit' });
    const dateIsoPrefix = `${year}-${month.toString().padStart(2, '0')}`;

    const total = records
      .filter((r) => r.module === module && r.dateIso.startsWith(dateIsoPrefix))
      .reduce((acc, r) => acc + (r.amount || 0), 0);

    results.push({ label, value: total, dateIso: `${dateIsoPrefix}-01` });
  }

  return results.reverse();
}

/**
 * Calculates trend metrics comparing current month to previous month.
 */
export function calculateFinancialTrends(
  records: WorkspaceRecord[],
  referenceTimeMs: number = Date.now()
): TrendMetric[] {
  const now = new Date(referenceTimeMs);
  const currentMonthPrefix = `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`;
  
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthPrefix = `${prevMonth.getFullYear()}-${(prevMonth.getMonth() + 1).toString().padStart(2, '0')}`;

  const currentRevenue = records
    .filter((r) => r.module === 'invoice' && r.dateIso.startsWith(currentMonthPrefix))
    .reduce((acc, r) => acc + (r.amount || 0), 0);

  const prevRevenue = records
    .filter((r) => r.module === 'invoice' && r.dateIso.startsWith(prevMonthPrefix))
    .reduce((acc, r) => acc + (r.amount || 0), 0);

  const currentExpenses = records
    .filter((r) => r.module === 'expense' && r.dateIso.startsWith(currentMonthPrefix))
    .reduce((acc, r) => acc + (r.amount || 0), 0);

  const prevExpenses = records
    .filter((r) => r.module === 'expense' && r.dateIso.startsWith(prevMonthPrefix))
    .reduce((acc, r) => acc + (r.amount || 0), 0);

  const calcChange = (curr: number, prev: number) => {
    if (prev === 0) return curr > 0 ? 100 : 0;
    return ((curr - prev) / prev) * 100;
  };

  const revenueChange = calcChange(currentRevenue, prevRevenue);
  const expenseChange = calcChange(currentExpenses, prevExpenses);

  return [
    {
      label: 'Monthly Revenue',
      currentValue: currentRevenue,
      previousValue: prevRevenue,
      changePct: revenueChange,
      trend: revenueChange > 0 ? 'up' : revenueChange < 0 ? 'down' : 'neutral',
      isPositive: revenueChange >= 0,
      unit: '₹',
    },
    {
      label: 'Monthly Expenses',
      currentValue: currentExpenses,
      previousValue: prevExpenses,
      changePct: expenseChange,
      trend: expenseChange > 0 ? 'up' : expenseChange < 0 ? 'down' : 'neutral',
      isPositive: expenseChange <= 0, // Lower expenses are positive
      unit: '₹',
    },
  ];
}

/**
 * Generates prioritized insights based on workspace data and trends.
 */
export function generateStrategicInsights(
  records: WorkspaceRecord[],
  workspaceId: string,
  options?: BIServiceOptions
): BusinessIntelligenceInsight[] {
  const referenceMs = options?.referenceTimeMs ?? Date.now();
  const isolated = records.filter((r) => r.workspaceId === workspaceId);
  const trends = calculateFinancialTrends(isolated, referenceMs);
  const insights: BusinessIntelligenceInsight[] = [];

  // 1. Revenue Drop Insight
  const revTrend = trends.find((t) => t.label === 'Monthly Revenue');
  if (revTrend && revTrend.changePct < -15 && revTrend.previousValue > 0) {
    insights.push({
      insightId: `insight-rev-drop-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 7)}`,
      workspaceId,
      category: 'revenue',
      severity: 'high',
      title: 'Significant Revenue Contraction',
      summary: `Monthly revenue dropped by ${Math.abs(revTrend.changePct).toFixed(1)}% compared to last month.`,
      evidence: `Current: ₹${revTrend.currentValue.toLocaleString()} vs Previous: ₹${revTrend.previousValue.toLocaleString()}.`,
      impactScore: 85,
      confidenceScore: 95,
      dataPoints: aggregateMonthlyData(isolated, 'invoice', 4, referenceMs),
      detectedAt: new Date(referenceMs).toISOString(),
    });
  }

  // 2. Expense Spike Insight
  const expTrend = trends.find((t) => t.label === 'Monthly Expenses');
  if (expTrend && expTrend.changePct > 20 && expTrend.previousValue > 0) {
    insights.push({
      insightId: `insight-exp-spike-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 7)}`,
      workspaceId,
      category: 'expense',
      severity: 'medium',
      title: 'Unusual Expense Spike',
      summary: `Operating expenses increased by ${expTrend.changePct.toFixed(1)}% this month.`,
      evidence: `Current: ₹${expTrend.currentValue.toLocaleString()} vs Previous: ₹${expTrend.previousValue.toLocaleString()}.`,
      impactScore: 65,
      confidenceScore: 90,
      dataPoints: aggregateMonthlyData(isolated, 'expense', 4, referenceMs),
      detectedAt: new Date(referenceMs).toISOString(),
    });
  }

  // 3. Inventory Safety Threshold Depletion Insight
  const lowStockProducts = isolated.filter(
    (r) => r.module === 'product' && ((r.quantity || 0) <= (r.minThreshold || 10) || (r.quantity || 0) <= 8)
  );
  if (lowStockProducts.length > 0) {
    const zeroStock = lowStockProducts.filter((p) => (p.quantity || 0) <= 0);
    insights.push({
      insightId: `insight-inv-risk-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 10)}`,
      workspaceId,
      category: 'inventory',
      severity: zeroStock.length > 0 ? 'high' : 'medium',
      title: 'Critical Inventory Safety Threshold Depletion',
      summary: `${lowStockProducts.length} key SKU(s) have dropped to or below minimum safety stock buffer, risking order fulfillment delays.`,
      evidence: lowStockProducts.slice(0, 3).map((p) => `${p.title} (${p.quantity || 0} left)`).join(', ') + (lowStockProducts.length > 3 ? '...' : ''),
      impactScore: 80,
      confidenceScore: 95,
      dataPoints: [],
      detectedAt: new Date(referenceMs).toISOString(),
      recommendedActionKey: 'restock_inventory',
    });
  }

  // 4. Efficiency Insight: High Volume of Overdue Tasks
  const overdueTasks = isolated.filter((r) => {
    if (r.module !== 'task') return false;
    const s = (r.status || '').toLowerCase();
    if (['completed', 'done', 'cancelled'].includes(s)) return false;
    return new Date(r.dateIso).getTime() < referenceMs;
  });

  if (overdueTasks.length > 3) {
    insights.push({
      insightId: `insight-eff-overdue-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 10)}`,
      workspaceId,
      category: 'efficiency',
      severity: 'medium',
      title: 'Operational Task Bottleneck',
      summary: `There are ${overdueTasks.length} pending tasks past their target dates, requiring resource allocation.`,
      evidence: `Highest volume in active cycle. Recommended to reassign or close completed deliverables.`,
      impactScore: 55,
      confidenceScore: 85,
      dataPoints: [],
      detectedAt: new Date(referenceMs).toISOString(),
    });
  }

  // 5. Cashflow Insight: Outstanding Receivables & Invoices
  const unpaidInvoices = isolated.filter((r) => {
    if (r.module !== 'invoice') return false;
    const st = (r.status || '').toLowerCase();
    const bal = r.balance ?? r.amount ?? 0;
    return (st === 'overdue' || st === 'unpaid' || st === 'pending' || bal > 0);
  });
  const totalReceivables = unpaidInvoices.reduce((acc, inv) => acc + (inv.balance ?? inv.amount ?? 0), 0);
  if (totalReceivables > 0) {
    insights.push({
      insightId: `insight-cash-ar-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 10)}`,
      workspaceId,
      category: 'cashflow',
      severity: totalReceivables >= 30000 ? 'high' : 'medium',
      title: 'Stalled Cash Flow (Pending Receivables)',
      summary: `You have ₹${totalReceivables.toLocaleString()} in pending client receivables requiring clearance follow-up.`,
      evidence: `${unpaidInvoices.length} billing invoice(s) active on ledger.`,
      impactScore: 78,
      confidenceScore: 95,
      dataPoints: aggregateMonthlyData(isolated, 'invoice', 4, referenceMs),
      detectedAt: new Date(referenceMs).toISOString(),
      recommendedActionKey: 'collect_receivables',
    });
  }

  // 6. Revenue Opportunity: Open Quotations Pipeline
  const openQuotes = isolated.filter(
    (r) => r.module === 'quotation' && !['accepted', 'declined', 'expired', 'converted'].includes((r.status || '').toLowerCase())
  );
  const totalQuotesValue = openQuotes.reduce((acc, q) => acc + (q.amount || 0), 0);
  if (openQuotes.length > 0) {
    insights.push({
      insightId: `insight-quotes-pipe-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 10)}`,
      workspaceId,
      category: 'revenue',
      severity: 'medium',
      title: 'Active Sales Quotation Pipeline',
      summary: `₹${totalQuotesValue.toLocaleString()} in active quotations ready for customer confirmation and invoice conversion.`,
      evidence: openQuotes.slice(0, 2).map((q) => `${q.title || q.code} (₹${(q.amount || 0).toLocaleString()})`).join(', '),
      impactScore: 74,
      confidenceScore: 90,
      dataPoints: [],
      detectedAt: new Date(referenceMs).toISOString(),
      recommendedActionKey: 'convert_quotes',
    });
  }

  // 7. Operating Margin & Run-Rate Insight
  const allInvoices = isolated.filter((r) => r.module === 'invoice');
  const allExpenses = isolated.filter((r) => r.module === 'expense');
  const totalRev = allInvoices.reduce((acc, r) => acc + (r.amount || 0), 0);
  const totalExp = allExpenses.reduce((acc, r) => acc + (r.amount || 0), 0);
  if (allInvoices.length >= 2 || (totalRev > 0 && totalExp > 0)) {
    const netOperating = totalRev - totalExp;
    insights.push({
      insightId: `insight-ops-margin-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 7)}`,
      workspaceId,
      category: netOperating >= 0 ? 'efficiency' : 'expense',
      severity: netOperating >= 0 ? 'medium' : 'high',
      title: netOperating >= 0 ? 'Positive Operating Surplus Run-Rate' : 'Operating Deficit Warning',
      summary: netOperating >= 0
        ? `Operating surplus of ₹${netOperating.toLocaleString()} maintained (₹${totalRev.toLocaleString()} invoiced vs ₹${totalExp.toLocaleString()} expenses).`
        : `Operating expenses exceed recorded revenues by ₹${Math.abs(netOperating).toLocaleString()}.`,
      evidence: `Derived from ${allInvoices.length} invoice record(s) and ${allExpenses.length} expense voucher(s).`,
      impactScore: 70,
      confidenceScore: 92,
      dataPoints: aggregateMonthlyData(isolated, 'expense', 4, referenceMs),
      detectedAt: new Date(referenceMs).toISOString(),
    });
  }

  // 6. CRM Insight: Leads without Follow-Ups
  const activeLeads = isolated.filter((r) => r.module === 'lead' && !['Won', 'Lost', 'Cancelled'].includes(r.status));
  const leadsMissingFollowUp = activeLeads.filter((lead) => {
    const hasFollowUp = isolated.some((r) => r.module === 'task' && r.referenceCode === lead.code);
    return !hasFollowUp;
  });

  if (leadsMissingFollowUp.length > 2) {
    insights.push({
      insightId: `insight-crm-abandoned-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 10)}`,
      workspaceId,
      category: 'efficiency',
      severity: 'medium',
      title: 'Lead Conversion Risk',
      summary: `${leadsMissingFollowUp.length} active leads have no scheduled follow-ups.`,
      evidence: `Leads: ${leadsMissingFollowUp.slice(0, 3).map((l) => l.code).join(', ')}`,
      impactScore: 60,
      confidenceScore: 90,
      dataPoints: [],
      detectedAt: new Date(referenceMs).toISOString(),
      recommendedActionKey: 'schedule_followups',
    });
  }

  // 7. Workforce Insight: Missed Handovers
  const recentHandovers = isolated.filter(
    (r) => r.module === 'business_activity' && r.category === 'Workforce Handover'
  );
  // (Simplified check: if no handovers in last 3 days for a restaurant)
  const last3DaysMs = 3 * 24 * 60 * 60 * 1000;
  const hasRecentHandover = recentHandovers.some(
    (h) => new Date(h.dateIso).getTime() > referenceMs - last3DaysMs
  );

  const isRestaurant = isolated.some((r) => r.module === 'product' && r.category === 'Food'); // Proxy check

  if (isRestaurant && !hasRecentHandover) {
    insights.push({
      insightId: `insight-ops-handover-${workspaceId}-${new Date(referenceMs).toISOString().slice(0, 10)}`,
      workspaceId,
      category: 'risk',
      severity: 'medium',
      title: 'Operational Continuity Risk',
      summary: 'No shift handovers recorded in the last 72 hours.',
      evidence: 'Missing critical workforce synchronization logs.',
      impactScore: 55,
      confidenceScore: 80,
      dataPoints: [],
      detectedAt: new Date(referenceMs).toISOString(),
      recommendedActionKey: 'review_handovers',
    });
  }

  // Sort by impact score descending
  return insights.sort((a, b) => b.impactScore - a.impactScore);
}

