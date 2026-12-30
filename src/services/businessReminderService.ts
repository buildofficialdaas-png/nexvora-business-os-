import { NexvoraAppError } from '../lib/errors';
import { createWorkspaceRecord } from './erpService';
import type {
  TenantSecurityContext,
  Workspace,
  WorkspaceRecord,
} from '../types/domain';

export type ReminderCategory =
  | 'overdue_invoice'
  | 'low_stock'
  | 'pending_approval'
  | 'trial_expiry';

export interface BusinessReminderItem {
  id: string;
  category: ReminderCategory;
  title: string;
  description: string;
  severity: 'info' | 'warning' | 'critical';
  entityCode: string;
  dueDateOrThreshold?: string;
  actionRoute?: string;
}

export interface NotificationPreferences {
  overdueInvoices: boolean;
  lowStockAlerts: boolean;
  pendingApprovals: boolean;
  trialExpiry: boolean;
  channel: 'in_app_only';
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  overdueInvoices: true,
  lowStockAlerts: true,
  pendingApprovals: true,
  trialExpiry: true,
  channel: 'in_app_only',
};

export function getNotificationPreferences(workspaceId: string): NotificationPreferences {
  if (typeof window === 'undefined' || !workspaceId) return DEFAULT_PREFERENCES;
  try {
    const raw = localStorage.getItem(`nexvora_notify_prefs_${workspaceId}`);
    if (raw) return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    // fallback
  }
  return DEFAULT_PREFERENCES;
}

export function saveNotificationPreferences(
  workspaceId: string,
  prefs: NotificationPreferences
): void {
  if (typeof window === 'undefined' || !workspaceId) return;
  try {
    localStorage.setItem(`nexvora_notify_prefs_${workspaceId}`, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

/**
 * Scans workspace records and evaluates business reminder conditions.
 * Enforces deduplication using entity-scoped reference codes.
 */
export function evaluateRemindersFromRecords(
  workspace: Workspace,
  records: WorkspaceRecord[],
  prefs: NotificationPreferences = DEFAULT_PREFERENCES,
  nowMs: number = Date.now()
): BusinessReminderItem[] {
  const items: BusinessReminderItem[] = [];

  // 1. Overdue Invoices
  if (prefs.overdueInvoices) {
    const invoices = records.filter(
      (r) =>
        r.module === 'invoice' &&
        r.status !== 'Paid' &&
        r.status !== 'Cancelled' &&
        r.status !== 'Void'
    );

    invoices.forEach((inv) => {
      const invDate = new Date(inv.dateIso).getTime();
      const isPastDue = nowMs - invDate > 15 * 86_400_000 || inv.status === 'Overdue';
      if (isPastDue) {
        items.push({
          id: `rem_inv_${inv.code}`,
          category: 'overdue_invoice',
          title: `Overdue Invoice ${inv.code}`,
          description: `Outstanding balance of ${workspace.currency} ${inv.balance.toLocaleString()} for ${inv.partyName}.`,
          severity: 'warning',
          entityCode: inv.code,
          dueDateOrThreshold: inv.dateIso,
          actionRoute: 'invoicing',
        });
      }
    });
  }

  // 2. Low Stock Alerts
  if (prefs.lowStockAlerts) {
    const products = records.filter((r) => r.module === 'product');
    products.forEach((p) => {
      const threshold = p.minThreshold > 0 ? p.minThreshold : 5;
      if (p.quantity <= threshold) {
        items.push({
          id: `rem_stock_${p.code}`,
          category: 'low_stock',
          title: `Low Stock: ${p.title} (${p.code})`,
          description: `Current quantity is ${p.quantity} units (minimum safety threshold: ${threshold}).`,
          severity: p.quantity === 0 ? 'critical' : 'warning',
          entityCode: p.code,
          dueDateOrThreshold: `${p.quantity}/${threshold} units`,
          actionRoute: 'inventory',
        });
      }
    });
  }

  // 3. Pending Approvals (Leaves, Purchase Orders, Quotations)
  if (prefs.pendingApprovals) {
    const pendingLeaves = records.filter(
      (r) => r.module === 'leave_request' && (r.status === 'Pending' || r.status === 'Submitted')
    );
    pendingLeaves.forEach((lv) => {
      items.push({
        id: `rem_leave_${lv.code}`,
        category: 'pending_approval',
        title: `Pending Leave Approval: ${lv.title}`,
        description: `Leave request for ${lv.partyName} requires supervisor review.`,
        severity: 'info',
        entityCode: lv.code,
        dueDateOrThreshold: lv.dateIso,
        actionRoute: 'hr_projects',
      });
    });

    const pendingOrders = records.filter(
      (r) => r.module === 'purchase_order' && (r.status === 'Draft' || r.status === 'Pending Approval')
    );
    pendingOrders.forEach((po) => {
      items.push({
        id: `rem_po_${po.code}`,
        category: 'pending_approval',
        title: `Purchase Order Awaiting Authorization: ${po.code}`,
        description: `Vendor order for ${po.partyName} (${workspace.currency} ${po.amount}) pending GRN authorization.`,
        severity: 'info',
        entityCode: po.code,
        dueDateOrThreshold: po.dateIso,
        actionRoute: 'purchasing',
      });
    });
  }

  // 4. Trial Expiry Reminder
  if (prefs.trialExpiry && workspace.subscriptionStatus === 'trial') {
    const daysRemaining = Math.ceil((workspace.trialEndsAtMs - nowMs) / 86_400_000);
    if (daysRemaining <= 5) {
      items.push({
        id: `rem_trial_${workspace.workspaceId}_${daysRemaining}`,
        category: 'trial_expiry',
        title:
          daysRemaining <= 0
            ? 'Free Evaluation Trial Has Expired'
            : `20-Day Free Trial Expires in ${daysRemaining} Day(s)`,
        description:
          daysRemaining <= 0
            ? 'Workspace mutations are locked in safe read-only mode. All existing records remain preserved.'
            : 'Your 20-day Enterprise Free Trial is ending soon. Review Starter (from ₹389), Growth (from ₹899), or Enterprise (from ₹1,999 — Best Value) before evaluation closes.',
        severity: daysRemaining <= 0 ? 'critical' : 'warning',
        entityCode: workspace.slug,
        dueDateOrThreshold: `${daysRemaining} days`,
        actionRoute: 'subscription_billing',
      });
    }
  }

  return items;
}

/**
 * Scans records and automatically provisions in-app notifications if not already existing.
 * Guarantees zero duplicate reminder emission.
 */
export async function syncBusinessRemindersToFeed(
  ctx: TenantSecurityContext,
  workspace: Workspace,
  records: WorkspaceRecord[]
): Promise<{ generated: number; skippedDuplicates: number }> {
  if (ctx.isReadOnly) {
    return { generated: 0, skippedDuplicates: 0 };
  }

  const prefs = getNotificationPreferences(workspace.workspaceId);
  const detected = evaluateRemindersFromRecords(workspace, records, prefs);

  const existingNotificationRefCodes = new Set(
    records
      .filter((r) => r.module === 'notification')
      .map((r) => r.referenceCode.trim())
  );

  let generated = 0;
  let skippedDuplicates = 0;

  for (const reminder of detected) {
    const refCode = `REM-${reminder.id}`;
    if (existingNotificationRefCodes.has(refCode)) {
      skippedDuplicates++;
      continue;
    }

    try {
      await createWorkspaceRecord(ctx, {
        module: 'notification',
        code: `NTF-${Date.now().toString(36).slice(-5).toUpperCase()}`,
        title: reminder.title,
        subtitle: reminder.description,
        status: 'Unread',
        category: reminder.category.toUpperCase(),
        priority: reminder.severity === 'critical' ? 'high' : reminder.severity === 'warning' ? 'medium' : 'low',
        amount: 0,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: reminder.entityCode,
        partyEmail: '',
        referenceCode: refCode,
        notes: 'Channel: In-App Notification Feed (SMS and Email gateways unconfigured in this environment).',
      });
      generated++;
    } catch {
      // ignore individual failure
    }
  }

  return { generated, skippedDuplicates };
}
