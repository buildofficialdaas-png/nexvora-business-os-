/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NavigationSectionId, WorkspaceRecord } from '../types/domain.ts';

export type HealthSeverity = 'critical' | 'high' | 'medium' | 'low';

export type HealthActionType =
  | 'overdue_invoice'
  | 'low_stock'
  | 'open_quotation'
  | 'overdue_task'
  | 'overdue_project';

export interface ScoreDeduction {
  reason: string;
  points: number;
}

export interface BusinessHealthMetrics {
  // Customers
  totalCustomers: number;
  activeCustomers: number;
  hasCustomerData: boolean;

  // Quotations
  totalQuotationsCount: number;
  openQuotationsCount: number;
  openQuotationsValue: number;
  hasQuotationData: boolean;

  // Invoices
  totalInvoicesCount: number;
  unpaidInvoicesCount: number;
  unpaidInvoicesBalance: number;
  overdueInvoicesCount: number;
  overdueInvoicesBalance: number;
  hasInvoiceData: boolean;

  // Products
  totalProductsCount: number;
  outOfStockProductsCount: number;
  lowStockProductsCount: number;
  hasProductData: boolean;

  // Tasks
  totalTasksCount: number;
  pendingTasksCount: number;
  overdueTasksCount: number;
  hasTaskData: boolean;

  // Projects
  totalProjectsCount: number;
  activeProjectsCount: number;
  overdueProjectsCount: number;
  hasProjectData: boolean;

  // Health Score & Status
  healthScore: number;
  healthStatus: 'optimal' | 'good' | 'attention_needed' | 'critical' | 'uninitialized';
  healthStatusLabel: 'Optimal' | 'Good' | 'Attention Needed' | 'Critical Risk' | 'Awaiting Workspace Data';
  healthTone: 'emerald' | 'amber' | 'rose';
  scoreDeductions: ScoreDeduction[];
  isBaselinePending: boolean;
}

export interface PrioritizedActionItem {
  id: string;
  type: HealthActionType;
  priority: HealthSeverity;
  severityWeight: number; // 0 - 100 for ranking
  code: string;
  title: string;
  subtitle: string;
  reason: string;
  targetSection: NavigationSectionId;
  actionLabel: string;
  dateIso?: string;
  amountOrBalance?: number;
  partyName?: string;
}

export interface HealthCalculationOptions {
  referenceTimeMs?: number;
}

/**
 * Checks whether an ISO date string (YYYY-MM-DD) is in the past relative to reference time.
 * Compares calendar year/month/day directly to avoid UTC vs local midnight offsets.
 */
export function isIsoDatePast(dateIso: string, referenceMs: number = Date.now()): boolean {
  if (!dateIso || typeof dateIso !== 'string') return false;
  const match = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return false;

  const targetYear = parseInt(match[1], 10);
  const targetMonth = parseInt(match[2], 10);
  const targetDay = parseInt(match[3], 10);

  const refDate = new Date(referenceMs);
  const refYear = refDate.getFullYear();
  const refMonth = refDate.getMonth() + 1;
  const refDay = refDate.getDate();

  if (targetYear < refYear) return true;
  if (targetYear > refYear) return false;
  if (targetMonth < refMonth) return true;
  if (targetMonth > refMonth) return false;
  return targetDay < refDay;
}

/**
 * Filters records strictly by tenant workspaceId, guaranteeing zero cross-tenant contamination.
 */
export function filterRecordsByWorkspace(
  records: WorkspaceRecord[],
  targetWorkspaceId: string
): WorkspaceRecord[] {
  if (!Array.isArray(records) || !targetWorkspaceId) return [];
  return records.filter((r) => r && r.workspaceId === targetWorkspaceId);
}

/**
 * Deterministically calculates business health metrics, vitals score, and deductions for an authorized tenant.
 */
export function calculateBusinessHealthMetrics(
  records: WorkspaceRecord[],
  targetWorkspaceId: string,
  options?: HealthCalculationOptions
): BusinessHealthMetrics {
  const isolated = filterRecordsByWorkspace(records, targetWorkspaceId);
  const nowMs = options?.referenceTimeMs ?? Date.now();

  const customers = isolated.filter((r) => r.module === 'customer');
  const quotations = isolated.filter((r) => r.module === 'quotation');
  const invoices = isolated.filter((r) => r.module === 'invoice');
  const products = isolated.filter((r) => r.module === 'product');
  const tasks = isolated.filter((r) => r.module === 'task');
  const projects = isolated.filter((r) => r.module === 'project');

  // Customer analysis
  const activeCustomers = customers.filter(
    (c) => (c.status || '').toLowerCase() !== 'archived' && (c.status || '').toLowerCase() !== 'inactive'
  ).length;

  // Quotation analysis (open quotes = Sent, Draft, Pending, Proposal, Open)
  const openQuotes = quotations.filter((q) => {
    const s = (q.status || '').toLowerCase();
    return !['accepted', 'converted', 'rejected', 'cancelled', 'expired', 'closed'].includes(s);
  });
  const openQuotationsValue = openQuotes.reduce((acc, q) => acc + (q.amount || 0), 0);

  // Invoice analysis
  const unpaidInvoices = invoices.filter((inv) => {
    const s = (inv.status || '').toLowerCase();
    return !['paid', 'cancelled', 'void'].includes(s) && (inv.balance || 0) > 0;
  });
  const unpaidBalance = unpaidInvoices.reduce((acc, inv) => acc + (inv.balance || 0), 0);

  const overdueInvoices = unpaidInvoices.filter((inv) => {
    const s = (inv.status || '').toLowerCase();
    return s === 'overdue' || isIsoDatePast(inv.dateIso, nowMs);
  });
  const overdueBalance = overdueInvoices.reduce((acc, inv) => acc + (inv.balance || 0), 0);

  // Product inventory analysis
  const outOfStockProducts = products.filter((p) => (p.quantity || 0) <= 0);
  const lowStockProducts = products.filter((p) => {
    const threshold = p.minThreshold > 0 ? p.minThreshold : 5;
    return (p.quantity || 0) <= threshold;
  });

  // Task analysis
  const pendingTasks = tasks.filter((t) => {
    const s = (t.status || '').toLowerCase();
    return !['completed', 'done', 'cancelled'].includes(s);
  });
  const overdueTasks = pendingTasks.filter((t) => isIsoDatePast(t.dateIso, nowMs));

  // Project analysis
  const activeProjects = projects.filter((pj) => {
    const s = (pj.status || '').toLowerCase();
    return !['completed', 'done', 'cancelled'].includes(s);
  });
  const overdueProjects = activeProjects.filter((pj) => isIsoDatePast(pj.dateIso, nowMs));

  const isBaselinePending = isolated.length === 0;

  // Compute Score & Deductions
  let healthScore = 100;
  const scoreDeductions: ScoreDeduction[] = [];

  if (isBaselinePending) {
    return {
      totalCustomers: 0,
      activeCustomers: 0,
      hasCustomerData: false,
      totalQuotationsCount: 0,
      openQuotationsCount: 0,
      openQuotationsValue: 0,
      hasQuotationData: false,
      totalInvoicesCount: 0,
      unpaidInvoicesCount: 0,
      unpaidInvoicesBalance: 0,
      overdueInvoicesCount: 0,
      overdueInvoicesBalance: 0,
      hasInvoiceData: false,
      totalProductsCount: 0,
      outOfStockProductsCount: 0,
      lowStockProductsCount: 0,
      hasProductData: false,
      totalTasksCount: 0,
      pendingTasksCount: 0,
      overdueTasksCount: 0,
      hasTaskData: false,
      totalProjectsCount: 0,
      activeProjectsCount: 0,
      overdueProjectsCount: 0,
      hasProjectData: false,
      healthScore: 0,
      healthStatus: 'uninitialized',
      healthStatusLabel: 'Awaiting Workspace Data',
      healthTone: 'amber',
      scoreDeductions: [],
      isBaselinePending: true,
    };
  }

  // 1. Overdue invoices: -15 pts per invoice (capped at -30)
  if (overdueInvoices.length > 0) {
    const pts = Math.min(30, overdueInvoices.length * 15);
    healthScore -= pts;
    scoreDeductions.push({
      reason: `${overdueInvoices.length} Overdue Invoice(s)`,
      points: pts,
    });
  }

  // 2. Out of stock products: -10 pts per SKU (capped at -20)
  if (outOfStockProducts.length > 0) {
    const pts = Math.min(20, outOfStockProducts.length * 10);
    healthScore -= pts;
    scoreDeductions.push({
      reason: `${outOfStockProducts.length} Out-of-Stock SKU(s)`,
      points: pts,
    });
  }

  // 3. Low stock products (above zero but <= threshold): -5 pts per SKU (capped at -15)
  const nonZeroLowStock = lowStockProducts.filter((p) => (p.quantity || 0) > 0);
  if (nonZeroLowStock.length > 0) {
    const pts = Math.min(15, nonZeroLowStock.length * 5);
    healthScore -= pts;
    scoreDeductions.push({
      reason: `${nonZeroLowStock.length} Low-Stock SKU(s)`,
      points: pts,
    });
  }

  // 4. Overdue tasks: -5 pts per task (capped at -15)
  if (overdueTasks.length > 0) {
    const pts = Math.min(15, overdueTasks.length * 5);
    healthScore -= pts;
    scoreDeductions.push({
      reason: `${overdueTasks.length} Overdue Operational Task(s)`,
      points: pts,
    });
  }

  // 5. Overdue projects: -10 pts per project (capped at -20)
  if (overdueProjects.length > 0) {
    const pts = Math.min(20, overdueProjects.length * 10);
    healthScore -= pts;
    scoreDeductions.push({
      reason: `${overdueProjects.length} Delayed Project(s)`,
      points: pts,
    });
  }

  healthScore = Math.max(0, Math.min(100, healthScore));

  let healthStatus: BusinessHealthMetrics['healthStatus'] = 'optimal';
  let healthStatusLabel: BusinessHealthMetrics['healthStatusLabel'] = 'Optimal';
  let healthTone: BusinessHealthMetrics['healthTone'] = 'emerald';

  if (healthScore >= 90) {
    healthStatus = 'optimal';
    healthStatusLabel = 'Optimal';
    healthTone = 'emerald';
  } else if (healthScore >= 75) {
    healthStatus = 'good';
    healthStatusLabel = 'Good';
    healthTone = 'emerald';
  } else if (healthScore >= 50) {
    healthStatus = 'attention_needed';
    healthStatusLabel = 'Attention Needed';
    healthTone = 'amber';
  } else {
    healthStatus = 'critical';
    healthStatusLabel = 'Critical Risk';
    healthTone = 'rose';
  }

  return {
    totalCustomers: customers.length,
    activeCustomers,
    hasCustomerData: customers.length > 0,
    totalQuotationsCount: quotations.length,
    openQuotationsCount: openQuotes.length,
    openQuotationsValue,
    hasQuotationData: quotations.length > 0,
    totalInvoicesCount: invoices.length,
    unpaidInvoicesCount: unpaidInvoices.length,
    unpaidInvoicesBalance: unpaidBalance,
    overdueInvoicesCount: overdueInvoices.length,
    overdueInvoicesBalance: overdueBalance,
    hasInvoiceData: invoices.length > 0,
    totalProductsCount: products.length,
    outOfStockProductsCount: outOfStockProducts.length,
    lowStockProductsCount: lowStockProducts.length,
    hasProductData: products.length > 0,
    totalTasksCount: tasks.length,
    pendingTasksCount: pendingTasks.length,
    overdueTasksCount: overdueTasks.length,
    hasTaskData: tasks.length > 0,
    totalProjectsCount: projects.length,
    activeProjectsCount: activeProjects.length,
    overdueProjectsCount: overdueProjects.length,
    hasProjectData: projects.length > 0,
    healthScore,
    healthStatus,
    healthStatusLabel,
    healthTone,
    scoreDeductions,
    isBaselinePending: false,
  };
}

/**
 * Builds prioritized actionable items across operations for an authorized tenant workspace.
 */
export function generatePrioritizedActionItems(
  records: WorkspaceRecord[],
  targetWorkspaceId: string,
  options?: HealthCalculationOptions
): PrioritizedActionItem[] {
  const isolated = filterRecordsByWorkspace(records, targetWorkspaceId);
  const nowMs = options?.referenceTimeMs ?? Date.now();
  const actions: PrioritizedActionItem[] = [];

  // 1. Overdue Invoices
  const invoices = isolated.filter((r) => r.module === 'invoice');
  invoices.forEach((inv) => {
    const s = (inv.status || '').toLowerCase();
    if (['paid', 'cancelled', 'void'].includes(s)) return;
    const balance = inv.balance || 0;
    if (balance <= 0) return;

    const isOverdue = s === 'overdue' || isIsoDatePast(inv.dateIso, nowMs);
    if (isOverdue) {
      const isCritical = balance >= 30000 || s === 'overdue';
      actions.push({
        id: `action-inv-${inv.recordId}`,
        type: 'overdue_invoice',
        priority: isCritical ? 'critical' : 'high',
        severityWeight: isCritical ? 98 : 88,
        code: inv.code,
        title: `Overdue Invoice: ${inv.code}`,
        subtitle: `${inv.partyName || 'Customer'} · Balance ₹${balance.toLocaleString()}`,
        reason: `Payment is overdue since ${inv.dateIso || 'scheduled date'}. Outstanding receivable ₹${balance.toLocaleString()}.`,
        targetSection: 'invoicing',
        actionLabel: 'Settle Invoice',
        dateIso: inv.dateIso,
        amountOrBalance: balance,
        partyName: inv.partyName,
      });
    }
  });

  // 2. Inventory / Low Stock
  const products = isolated.filter((r) => r.module === 'product');
  products.forEach((p) => {
    const qty = p.quantity || 0;
    const threshold = p.minThreshold > 0 ? p.minThreshold : 5;
    if (qty <= threshold) {
      const isZero = qty <= 0;
      actions.push({
        id: `action-prod-${p.recordId}`,
        type: 'low_stock',
        priority: isZero ? 'critical' : 'high',
        severityWeight: isZero ? 96 : 85,
        code: p.code,
        title: isZero ? `Stockout Hazard: ${p.title}` : `Low Stock Warning: ${p.title}`,
        subtitle: `Available: ${qty} units · Min Threshold: ${threshold} units`,
        reason: isZero
          ? 'Stock is completely depleted (0 units). Customer orders cannot be fulfilled.'
          : `Inventory has dropped to ${qty} units, below safety threshold (${threshold}).`,
        targetSection: 'inventory',
        actionLabel: 'Restock Inventory',
        dateIso: p.dateIso,
        amountOrBalance: qty,
      });
    }
  });

  // 3. Open Quotations
  const quotations = isolated.filter((r) => r.module === 'quotation');
  quotations.forEach((q) => {
    const s = (q.status || '').toLowerCase();
    if (['accepted', 'converted', 'rejected', 'cancelled', 'expired', 'closed'].includes(s)) return;
    const amount = q.amount || 0;
    actions.push({
      id: `action-quote-${q.recordId}`,
      type: 'open_quotation',
      priority: 'medium',
      severityWeight: 65,
      code: q.code,
      title: `Open Quotation: ${q.code}`,
      subtitle: `${q.partyName || 'Lead'} · Proposal ₹${amount.toLocaleString()}`,
      reason: `Commercial proposal for ₹${amount.toLocaleString()} is awaiting client decision.`,
      targetSection: 'sales_pos',
      actionLabel: 'Convert Quotation',
      dateIso: q.dateIso,
      amountOrBalance: amount,
      partyName: q.partyName,
    });
  });

  // 4. Overdue Tasks
  const tasks = isolated.filter((r) => r.module === 'task');
  tasks.forEach((t) => {
    const s = (t.status || '').toLowerCase();
    if (['completed', 'done', 'cancelled'].includes(s)) return;
    const isOverdue = isIsoDatePast(t.dateIso, nowMs);
    const p = (t.priority || '').toLowerCase();
    const isExplicitCritical = p === 'critical' || p === 'urgent';

    if (isOverdue || isExplicitCritical) {
      const isCrit = isExplicitCritical || isOverdue;
      actions.push({
        id: `action-task-${t.recordId}`,
        type: 'overdue_task',
        priority: isExplicitCritical ? 'critical' : isOverdue ? 'high' : 'medium',
        severityWeight: isExplicitCritical ? 95 : isOverdue ? 82 : 60,
        code: t.code,
        title: `${isOverdue ? 'Overdue Task' : 'High Priority Task'}: ${t.title}`,
        subtitle: `Assignee: ${t.partyName || 'Team'} · Due ${t.dateIso || 'Unscheduled'}`,
        reason: isOverdue
          ? `Milestone deadline was ${t.dateIso}. Operational task is past due.`
          : `Task is tagged as ${t.priority} priority.`,
        targetSection: 'hr_projects',
        actionLabel: 'Complete Task',
        dateIso: t.dateIso,
        partyName: t.partyName,
      });
    }
  });

  // 5. Overdue Projects
  const projects = isolated.filter((r) => r.module === 'project');
  projects.forEach((pj) => {
    const s = (pj.status || '').toLowerCase();
    if (['completed', 'done', 'cancelled'].includes(s)) return;
    const isOverdue = isIsoDatePast(pj.dateIso, nowMs);
    if (isOverdue) {
      actions.push({
        id: `action-proj-${pj.recordId}`,
        type: 'overdue_project',
        priority: 'high',
        severityWeight: 84,
        code: pj.code,
        title: `Delayed Project: ${pj.title}`,
        subtitle: `Project ${pj.code} · Target ${pj.dateIso}`,
        reason: `Target completion date (${pj.dateIso}) passed while status remains ${pj.status}.`,
        targetSection: 'hr_projects',
        actionLabel: 'Review Project',
        dateIso: pj.dateIso,
        partyName: pj.partyName,
      });
    }
  });

  // Deterministic sorting: severityWeight descending, then code
  actions.sort((a, b) => {
    if (b.severityWeight !== a.severityWeight) {
      return b.severityWeight - a.severityWeight;
    }
    return (a.code || '').localeCompare(b.code || '');
  });

  return actions;
}

// ==========================================
// Component Compatibility Adapter Functions
// ==========================================

export type HealthActionCategory =
  | 'overdue_invoice'
  | 'low_stock'
  | 'pending_quotation'
  | 'overdue_task'
  | 'overdue_project';

export interface BusinessHealthActionItem {
  id: string;
  recordId?: string;
  category: HealthActionCategory;
  priority: HealthSeverity;
  numericPriority: number;
  title: string;
  subtitle: string;
  entityCode: string;
  partyName?: string;
  amountOrBalance?: number;
  dateIso?: string;
  targetSection: NavigationSectionId;
  actionLabel: string;
  reason: string;
}

export function computeWorkspaceHealthMetrics(
  records: WorkspaceRecord[],
  targetWorkspaceId: string,
  nowMs: number = Date.now()
) {
  const m = calculateBusinessHealthMetrics(records, targetWorkspaceId, { referenceTimeMs: nowMs });
  return {
    totalCustomers: m.totalCustomers,
    openQuotationsCount: m.openQuotationsCount,
    openQuotationsValue: m.openQuotationsValue,
    unpaidInvoicesCount: m.unpaidInvoicesCount,
    unpaidInvoicesBalance: m.unpaidInvoicesBalance,
    overdueInvoicesCount: m.overdueInvoicesCount,
    overdueInvoicesBalance: m.overdueInvoicesBalance,
    lowStockProductsCount: m.lowStockProductsCount,
    criticalZeroStockCount: m.outOfStockProductsCount,
    totalProductsCount: m.totalProductsCount,
    pendingTasksCount: m.pendingTasksCount,
    urgentTasksCount: m.pendingTasksCount,
    overdueTasksCount: m.overdueTasksCount,
    totalProjectsCount: m.totalProjectsCount,
    overdueProjectsCount: m.overdueProjectsCount,
    activeProjectsCount: m.activeProjectsCount,
    hasCustomers: m.hasCustomerData,
    hasQuotations: m.hasQuotationData,
    hasInvoices: m.hasInvoiceData,
    hasProducts: m.hasProductData,
    hasTasks: m.hasTaskData,
    hasProjects: m.hasProjectData,
  };
}

export function buildPrioritizedActionItems(
  records: WorkspaceRecord[],
  targetWorkspaceId: string,
  _currency: string = 'INR',
  nowMs: number = Date.now()
): BusinessHealthActionItem[] {
  const items = generatePrioritizedActionItems(records, targetWorkspaceId, { referenceTimeMs: nowMs });
  return items.map((item) => {
    let cat: HealthActionCategory = 'overdue_invoice';
    if (item.type === 'low_stock') cat = 'low_stock';
    else if (item.type === 'open_quotation') cat = 'pending_quotation';
    else if (item.type === 'overdue_task') cat = 'overdue_task';
    else if (item.type === 'overdue_project') cat = 'overdue_project';

    let numPriority = 3;
    if (item.priority === 'critical') numPriority = 1;
    else if (item.priority === 'high') numPriority = 2;
    else if (item.priority === 'medium') numPriority = 3;
    else if (item.priority === 'low') numPriority = 4;

    return {
      id: item.id,
      category: cat,
      priority: item.priority,
      numericPriority: numPriority,
      title: item.title,
      subtitle: item.subtitle,
      entityCode: item.code,
      partyName: item.partyName,
      amountOrBalance: item.amountOrBalance,
      dateIso: item.dateIso,
      targetSection: item.targetSection,
      actionLabel: item.actionLabel,
      reason: item.reason,
    };
  });
}

export function calculateBusinessHealthScore(
  metrics: ReturnType<typeof computeWorkspaceHealthMetrics>
) {
  // Re-run unified calculation
  const mockRecords: WorkspaceRecord[] = [];
  // If no records, metrics will reflect that
  let score = 100;
  const deductions: { reason: string; points: number }[] = [];

  if (metrics.overdueInvoicesCount > 0) {
    const pts = Math.min(30, metrics.overdueInvoicesCount * 15);
    score -= pts;
    deductions.push({ reason: `${metrics.overdueInvoicesCount} Overdue Invoices`, points: pts });
  }
  if (metrics.criticalZeroStockCount > 0) {
    const pts = Math.min(20, metrics.criticalZeroStockCount * 10);
    score -= pts;
    deductions.push({ reason: `${metrics.criticalZeroStockCount} Out-of-Stock SKUs`, points: pts });
  }
  const lowOnly = Math.max(0, metrics.lowStockProductsCount - metrics.criticalZeroStockCount);
  if (lowOnly > 0) {
    const pts = Math.min(15, lowOnly * 5);
    score -= pts;
    deductions.push({ reason: `${lowOnly} Low-Stock SKUs`, points: pts });
  }
  if (metrics.overdueTasksCount > 0) {
    const pts = Math.min(15, metrics.overdueTasksCount * 5);
    score -= pts;
    deductions.push({ reason: `${metrics.overdueTasksCount} Overdue Tasks`, points: pts });
  }
  if (metrics.overdueProjectsCount > 0) {
    const pts = Math.min(20, metrics.overdueProjectsCount * 10);
    score -= pts;
    deductions.push({ reason: `${metrics.overdueProjectsCount} Delayed Projects`, points: pts });
  }

  score = Math.max(0, Math.min(100, score));

  let rating: 'Optimal' | 'Good' | 'Needs Attention' | 'At Risk' = 'Optimal';
  let tone: 'emerald' | 'amber' | 'rose' = 'emerald';

  if (score >= 90) {
    rating = 'Optimal';
    tone = 'emerald';
  } else if (score >= 75) {
    rating = 'Good';
    tone = 'emerald';
  } else if (score >= 50) {
    rating = 'Needs Attention';
    tone = 'amber';
  } else {
    rating = 'At Risk';
    tone = 'rose';
  }

  return {
    score,
    rating,
    tone,
    deductions,
  };
}
