/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NavigationSectionId, WorkspaceRecord, WorkspaceRole } from '../types/domain.ts';

export class TenantIsolationViolation extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantIsolationViolation';
  }
}

export type AutopilotFindingKind = 'hazard' | 'recommendation';

export type AutopilotCategory = 'invoice' | 'inventory' | 'quotation' | 'task';

export type AutopilotFindingType =
  | 'invoice_overdue'
  | 'payment_followup_suggestion'
  | 'stockout'
  | 'low_stock'
  | 'stale_quotation'
  | 'overdue_task';

export interface AutopilotFinding {
  id: string;
  deterministicId: string;
  kind: AutopilotFindingKind;
  category: AutopilotCategory;
  findingType: AutopilotFindingType;
  categoryLabel: string;
  priority: 'critical' | 'high' | 'medium';
  title: string;
  subtitle: string;
  reason: string;
  sourceRecordId: string;
  sourceRecordCode: string;
  targetSection: NavigationSectionId;
  actionLabel: string;
  proposedActionLabel: string;
  amountOrBalance?: number;
  financialExposure?: number;
  dateIso?: string;
  partyName?: string;
  detectedAtIso: string;
}

/**
 * Checks whether an ISO date string (YYYY-MM-DD) is in the past relative to reference time.
 */
export function isIsoDatePast(dateIso: string, referenceMs: number = Date.now()): boolean {
  if (!dateIso || typeof dateIso !== 'string') return false;
  const parts = dateIso.split('-');
  if (parts.length < 3) return false;
  const targetMs = new Date(dateIso).getTime();
  if (Number.isNaN(targetMs)) return false;
  const refDate = new Date(referenceMs);
  const refMidnightMs = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate()
  ).getTime();
  return targetMs < refMidnightMs;
}

/**
 * Generates a deterministic document ID for an Autopilot finding.
 * Format: ntf_auto_${category}_${sourceRecordCode}
 * Complies with regex ^[a-zA-Z0-9_\-]+$ and length <= 120.
 */
export function generateAutopilotNotificationId(
  categoryOrType: string,
  sourceRecordCode: string
): string {
  const cleanCategory = (categoryOrType || 'finding')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_');
  const cleanCode = (sourceRecordCode || 'record')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_');
  return `ntf_auto_${cleanCategory}_${cleanCode}`.slice(0, 120);
}

/**
 * Pure deterministic opportunity & hazard scanner.
 * Enforces strict safety: NEVER marks an invoice overdue solely due to dateIso.
 * Enforces strict tenant isolation: rejects any foreign workspace record with TenantIsolationViolation.
 */
export function detectAutopilotOpportunities(
  records: WorkspaceRecord[],
  targetWorkspaceId: string,
  referenceTimeInput?: Date | number,
  appliedParameters?: Record<string, any>
): AutopilotFinding[] {
  if (!Array.isArray(records) || !targetWorkspaceId) return [];

  const nowMs =
    typeof referenceTimeInput === 'number'
      ? referenceTimeInput
      : referenceTimeInput instanceof Date
      ? referenceTimeInput.getTime()
      : Date.now();

  const detectedAtIso = new Date(nowMs).toISOString();

  // Strict tenant boundary enforcement
  for (const r of records) {
    if (r && r.workspaceId && r.workspaceId !== targetWorkspaceId) {
      throw new TenantIsolationViolation(
        `Cross-tenant record detected: record "${r.code || r.recordId}" belongs to workspace "${r.workspaceId}" but active scan target is "${targetWorkspaceId}".`
      );
    }
  }

  const isolated = records.filter(
    (r) => r && r.workspaceId === targetWorkspaceId
  );

  const findings: AutopilotFinding[] = [];

  // 1. Invoices
  const invoices = isolated.filter((r) => r.module === 'invoice');
  for (const inv of invoices) {
    const s = (inv.status || '').toLowerCase().trim();
    const balance = inv.balance || 0;

    // Terminal statuses cannot be overdue or follow-up targets
    if (['paid', 'cancelled', 'void'].includes(s)) continue;

    // Zero-balance invoices have zero financial exposure and must not trigger overdue hazards
    if (balance <= 0) continue;

    // Case A: Confirmed Overdue Invoice (status is explicitly 'overdue' AND balance > 0)
    if (s === 'overdue') {
      const detId = generateAutopilotNotificationId('invoice_overdue', inv.code);
      findings.push({
        id: `finding-${inv.recordId}-overdue`,
        deterministicId: detId,
        kind: 'hazard',
        category: 'invoice',
        findingType: 'invoice_overdue',
        categoryLabel: 'Confirmed Overdue Invoice',
        priority: 'critical',
        title: `Confirmed Overdue Invoice: ${inv.code}`,
        subtitle: `${inv.partyName || 'Customer'} · Balance ₹${balance.toLocaleString()}`,
        reason: `Invoice is explicitly marked Overdue in receivables ledger with an unpaid balance of ₹${balance.toLocaleString()}.`,
        sourceRecordId: inv.recordId,
        sourceRecordCode: inv.code,
        targetSection: 'invoicing',
        actionLabel: 'Settle Receivable',
        proposedActionLabel: 'Send Overdue Notice & Settle',
        amountOrBalance: balance,
        financialExposure: balance,
        dateIso: inv.dateIso,
        partyName: inv.partyName,
        detectedAtIso,
      });
      continue;
    }

    // Case B: Age-Based Payment Follow-up Suggestion (Issued >15 days ago, NOT marked Overdue)
    // CRITICAL SAFETY RULE: Labeled as suggestion/recommendation, never as confirmed overdue!
    const followupDays = appliedParameters?.['invoice.followupDays'] ?? 15;
    const isOldPending =
      s !== 'overdue' &&
      balance > 0 &&
      isIsoDatePast(inv.dateIso, nowMs - followupDays * 86400 * 1000);

    if (isOldPending) {
      const detId = generateAutopilotNotificationId('payment_followup_suggestion', inv.code);
      findings.push({
        id: `finding-${inv.recordId}-followup`,
        deterministicId: detId,
        kind: 'recommendation',
        category: 'invoice',
        findingType: 'payment_followup_suggestion',
        categoryLabel: 'Payment Follow-up Suggestion',
        priority: 'medium',
        title: `Payment Follow-up Suggestion: ${inv.code}`,
        subtitle: `${inv.partyName || 'Customer'} · Balance ₹${balance.toLocaleString()}`,
        reason: `Invoice was entered on ${inv.dateIso || 'scheduled date'} (>15 days ago). Current status is "${inv.status}". Consider sending a polite payment reminder.`,
        sourceRecordId: inv.recordId,
        sourceRecordCode: inv.code,
        targetSection: 'invoicing',
        actionLabel: 'Review Invoice',
        proposedActionLabel: 'Draft Payment Reminder',
        amountOrBalance: balance,
        financialExposure: balance,
        dateIso: inv.dateIso,
        partyName: inv.partyName,
        detectedAtIso,
      });
    }
  }

  // 2. Product Inventory
  const products = isolated.filter((r) => r.module === 'product');
  for (const p of products) {
    const qty = p.quantity ?? 0;
    const defaultThreshold = p.minThreshold > 0 ? p.minThreshold : 5;
    const threshold = appliedParameters?.['inventory.minThreshold'] ?? defaultThreshold;

    // Case A: Out of Stock
    if (qty <= 0) {
      const detId = generateAutopilotNotificationId('stockout', p.code);
      findings.push({
        id: `finding-${p.recordId}-stockout`,
        deterministicId: detId,
        kind: 'hazard',
        category: 'inventory',
        findingType: 'stockout',
        categoryLabel: 'Stockout Hazard',
        priority: 'critical',
        title: `Critical Out of Stock: ${p.title}`,
        subtitle: `SKU: ${p.code} · Available: 0 units`,
        reason: `Inventory is completely depleted (0 units). Customer orders cannot be fulfilled.`,
        sourceRecordId: p.recordId,
        sourceRecordCode: p.code,
        targetSection: 'inventory',
        actionLabel: 'Restock SKU',
        proposedActionLabel: 'Draft Stock Requisition',
        amountOrBalance: 0,
        financialExposure: 0,
        dateIso: p.dateIso,
        detectedAtIso,
      });
      continue;
    }

    // Case B: Low Stock at or below threshold
    if (qty <= threshold) {
      const detId = generateAutopilotNotificationId('low_stock', p.code);
      findings.push({
        id: `finding-${p.recordId}-lowstock`,
        deterministicId: detId,
        kind: 'hazard',
        category: 'inventory',
        findingType: 'low_stock',
        categoryLabel: 'Low Stock Alert',
        priority: 'high',
        title: `Low Stock Alert: ${p.title}`,
        subtitle: `SKU: ${p.code} · Available: ${qty} units (Threshold: ${threshold})`,
        reason: `Inventory has dropped to ${qty} units, at or below safety buffer (${threshold}).`,
        sourceRecordId: p.recordId,
        sourceRecordCode: p.code,
        targetSection: 'inventory',
        actionLabel: 'Restock SKU',
        proposedActionLabel: 'Prepare Purchase Order',
        amountOrBalance: qty,
        financialExposure: 0,
        dateIso: p.dateIso,
        detectedAtIso,
      });
    }
  }

  // 3. Quotations (Open & Stale >7 days)
  const quotations = isolated.filter((r) => r.module === 'quotation');
  for (const q of quotations) {
    const s = (q.status || '').toLowerCase().trim();
    if (['accepted', 'converted', 'rejected', 'cancelled', 'expired', 'closed'].includes(s)) {
      continue;
    }

    const staleDays = appliedParameters?.['quotation.staleDays'] ?? 7;
    const isStale = isIsoDatePast(q.dateIso, nowMs - staleDays * 86400 * 1000);
    if (isStale) {
      const amount = q.amount || 0;
      const detId = generateAutopilotNotificationId('stale_quotation', q.code);
      findings.push({
        id: `finding-${q.recordId}-stale`,
        deterministicId: detId,
        kind: 'recommendation',
        category: 'quotation',
        findingType: 'stale_quotation',
        categoryLabel: 'Stale Quotation Opportunity',
        priority: 'medium',
        title: `Stale Open Quotation: ${q.code}`,
        subtitle: `${q.partyName || 'Lead'} · Proposal ₹${amount.toLocaleString()}`,
        reason: `Commercial quotation has remained open in "${q.status}" status for over 7 days since ${q.dateIso || 'creation'}. Consider customer follow-up.`,
        sourceRecordId: q.recordId,
        sourceRecordCode: q.code,
        targetSection: 'sales_pos',
        actionLabel: 'Follow Up Quote',
        proposedActionLabel: 'Initiate Customer Follow-up',
        amountOrBalance: amount,
        financialExposure: amount,
        dateIso: q.dateIso,
        partyName: q.partyName,
        detectedAtIso,
      });
    }
  }

  // 4. Overdue Tasks
  const tasks = isolated.filter((r) => r.module === 'task');
  for (const t of tasks) {
    const s = (t.status || '').toLowerCase().trim();
    if (['completed', 'done', 'cancelled'].includes(s)) continue;

    const isOverdue = isIsoDatePast(t.dateIso, nowMs);
    if (isOverdue) {
      const p = (t.priority || '').toLowerCase();
      const isCritical = p === 'critical' || p === 'urgent';
      const detId = generateAutopilotNotificationId('overdue_task', t.code);
      findings.push({
        id: `finding-${t.recordId}-overdue-task`,
        deterministicId: detId,
        kind: 'hazard',
        category: 'task',
        findingType: 'overdue_task',
        categoryLabel: 'Overdue Operational Task',
        priority: isCritical ? 'critical' : 'high',
        title: `Overdue Task: ${t.title}`,
        subtitle: `Assignee: ${t.partyName || 'Team'} · Due ${t.dateIso}`,
        reason: `Operational milestone deadline was ${t.dateIso} and task remains incomplete.`,
        sourceRecordId: t.recordId,
        sourceRecordCode: t.code,
        targetSection: 'hr_projects',
        actionLabel: 'Complete Task',
        proposedActionLabel: 'Reassign or Expedite Task',
        dateIso: t.dateIso,
        partyName: t.partyName,
        detectedAtIso,
      });
    }
  }

  // Sort: Critical first, then High, then Medium
  const priorityWeight = { critical: 3, high: 2, medium: 1 };
  findings.sort((a, b) => priorityWeight[b.priority] - priorityWeight[a.priority]);

  return findings;
}
