/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AutopilotFinding } from './autopilotCore.ts';
import type { WorkspaceRecord } from '../types/domain.ts';

export interface QuietHoursConfig {
  enabled: boolean;
  startHour: number; // 0-23 (e.g. 22 for 10 PM)
  endHour: number;   // 0-23 (e.g. 7 for 7 AM)
  bypassCriticalHazards: boolean; // Always true
}

export const DEFAULT_QUIET_HOURS_CONFIG: QuietHoursConfig = {
  enabled: true,
  startHour: 22, // 10 PM
  endHour: 7,    // 7 AM
  bypassCriticalHazards: true,
};

/**
 * Evaluates whether the current or specified time falls within Quiet Hours window.
 */
export function isQuietHoursActive(
  nowMs: number = Date.now(),
  config: QuietHoursConfig = DEFAULT_QUIET_HOURS_CONFIG
): boolean {
  if (!config.enabled) return false;

  const date = new Date(nowMs);
  const currentHour = date.getHours();

  // Case 1: Overnight quiet hours (e.g. 22 to 7)
  if (config.startHour > config.endHour) {
    return currentHour >= config.startHour || currentHour < config.endHour;
  }

  // Case 2: Same-day quiet hours (e.g. 1 to 5)
  return currentHour >= config.startHour && currentHour < config.endHour;
}

export interface GroupedNotificationPayload {
  groupKey: string;
  category: string;
  priority: 'critical' | 'high' | 'medium';
  title: string;
  summary: string;
  count: number;
  totalFinancialExposure: number;
  itemCodes: string[];
  findings: AutopilotFinding[];
  bufferedByQuietHours: boolean;
}

/**
 * Filter and group high-priority notifications by category and priority.
 * Prevents notification clutter and respects Quiet Hours.
 */
export function groupAndFilterAutopilotNotifications(
  findings: AutopilotFinding[],
  nowMs: number = Date.now(),
  quietHoursConfig: QuietHoursConfig = DEFAULT_QUIET_HOURS_CONFIG
): {
  activeGroupedNotifications: GroupedNotificationPayload[];
  bufferedCount: number;
  quietHoursActive: boolean;
} {
  const quietHours = isQuietHoursActive(nowMs, quietHoursConfig);
  let bufferedCount = 0;

  const eligibleFindings: AutopilotFinding[] = [];

  for (const f of findings) {
    const isCritical = f.priority === 'critical';
    if (quietHours && !isCritical && quietHoursConfig.bypassCriticalHazards) {
      bufferedCount++;
      continue; // Buffer non-critical findings during quiet hours
    }
    eligibleFindings.push(f);
  }

  // Group eligible findings by category
  const groupsMap = new Map<string, AutopilotFinding[]>();
  for (const f of eligibleFindings) {
    const key = `${f.category}_${f.priority}`;
    const list = groupsMap.get(key) || [];
    list.push(f);
    groupsMap.set(key, list);
  }

  const activeGroupedNotifications: GroupedNotificationPayload[] = [];

  for (const [groupKey, list] of groupsMap.entries()) {
    if (list.length === 0) continue;

    const sample = list[0];
    const count = list.length;
    const totalExposure = list.reduce(
      (sum, item) => sum + (item.financialExposure || item.amountOrBalance || 0),
      0
    );
    const itemCodes = list.map((item) => item.sourceRecordCode);

    let title = sample.title;
    let summary = sample.reason;

    if (count > 1) {
      if (sample.category === 'invoice') {
        title = `${count} Overdue Invoices Totaling ₹${totalExposure.toLocaleString()}`;
        summary = `Grouped Notice: ${count} invoices (${itemCodes.join(', ')}) are overdue in receivables ledger with total financial exposure of ₹${totalExposure.toLocaleString()}.`;
      } else if (sample.category === 'inventory') {
        title = `${count} Critical Inventory Alerts (${itemCodes.join(', ')})`;
        summary = `Grouped Notice: ${count} product SKU(s) require immediate replenishment to prevent unfulfilled sales orders.`;
      } else if (sample.category === 'quotation') {
        title = `${count} Stale Commercial Quotations Totaling ₹${totalExposure.toLocaleString()}`;
        summary = `Grouped Notice: ${count} commercial quotes (${itemCodes.join(', ')}) require sales follow-up to accelerate deal closure.`;
      } else {
        title = `${count} Priority ${sample.categoryLabel} Alerts`;
        summary = `Grouped Notice: ${count} operational item(s) require operator attention (${itemCodes.join(', ')}).`;
      }
    }

    activeGroupedNotifications.push({
      groupKey,
      category: sample.category,
      priority: sample.priority,
      title,
      summary,
      count,
      totalFinancialExposure: totalExposure,
      itemCodes,
      findings: list,
      bufferedByQuietHours: quietHours && sample.priority !== 'critical',
    });
  }

  // Sort grouped notifications: critical first
  const priorityWeight = { critical: 3, high: 2, medium: 1 };
  activeGroupedNotifications.sort((a, b) => priorityWeight[b.priority] - priorityWeight[a.priority]);

  return {
    activeGroupedNotifications,
    bufferedCount,
    quietHoursActive: quietHours,
  };
}
