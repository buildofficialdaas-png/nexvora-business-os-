/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrioritizedActionItems,
  calculateBusinessHealthScore,
  computeWorkspaceHealthMetrics,
  isIsoDatePast,
} from './src/services/businessHealthService';
import type { WorkspaceRecord } from './src/types/domain';

const TARGET_WS = 'ws-health-tenant-01';
const OTHER_WS = 'ws-intruder-tenant-99';

function createMockRecord(overrides: Partial<WorkspaceRecord>): WorkspaceRecord {
  return {
    recordId: 'rec-' + Math.random().toString(36).substring(2, 9),
    workspaceId: TARGET_WS,
    ownerId: 'usr-owner-01',
    module: 'customer',
    code: 'REC-001',
    title: 'Sample Record',
    subtitle: '',
    status: 'active',
    category: 'General',
    priority: 'medium',
    amount: 0,
    taxAmount: 0,
    quantity: 0,
    minThreshold: 0,
    balance: 0,
    partyName: 'Sample Party',
    partyEmail: 'party@example.com',
    referenceCode: '',
    dateIso: '2026-10-14',
    notes: '',
    ...overrides,
  };
}

describe('Nexvora Business Health Center — Service & Domain Tests', () => {
  it('1. Computes live workspace health metrics accurately from authorized data', () => {
    const fixedNowMs = new Date('2026-10-14T12:00:00Z').getTime();

    const sampleRecords: WorkspaceRecord[] = [
      // 2 customers
      createMockRecord({ module: 'customer', title: 'Acme Corp' }),
      createMockRecord({ module: 'customer', title: 'Beta LLC' }),

      // 2 quotations: 1 open, 1 converted (should be excluded from open quotes)
      createMockRecord({ module: 'quotation', code: 'QT-001', status: 'Sent', amount: 50000 }),
      createMockRecord({ module: 'quotation', code: 'QT-002', status: 'Converted', amount: 80000 }),

      // 3 invoices: 1 paid, 1 unpaid current, 1 overdue
      createMockRecord({ module: 'invoice', code: 'INV-PAID', status: 'Paid', amount: 30000, balance: 0 }),
      createMockRecord({
        module: 'invoice',
        code: 'INV-CURR',
        status: 'Sent',
        amount: 20000,
        balance: 20000,
        dateIso: '2026-10-20', // Future due date
      }),
      createMockRecord({
        module: 'invoice',
        code: 'INV-DUE',
        status: 'Unpaid',
        amount: 45000,
        balance: 45000,
        dateIso: '2026-10-01', // Past due
      }),

      // 3 products: 1 healthy stock, 1 low stock, 1 zero stock
      createMockRecord({ module: 'product', code: 'PRD-OK', quantity: 50, minThreshold: 10 }),
      createMockRecord({ module: 'product', code: 'PRD-LOW', quantity: 4, minThreshold: 10 }),
      createMockRecord({ module: 'product', code: 'PRD-ZERO', quantity: 0, minThreshold: 5 }),

      // 2 tasks: 1 completed, 1 pending urgent overdue
      createMockRecord({ module: 'task', code: 'TSK-DONE', status: 'Completed', dateIso: '2026-10-05' }),
      createMockRecord({
        module: 'task',
        code: 'TSK-URGENT',
        status: 'In Progress',
        priority: 'urgent',
        dateIso: '2026-10-08', // Overdue
      }),

      // 1 overdue project
      createMockRecord({
        module: 'project',
        code: 'PRJ-DELAY',
        status: 'In Progress',
        dateIso: '2026-10-10', // Overdue
      }),
    ];

    const metrics = computeWorkspaceHealthMetrics(sampleRecords, TARGET_WS, fixedNowMs);

    assert.equal(metrics.totalCustomers, 2);
    assert.equal(metrics.hasCustomers, true);

    assert.equal(metrics.openQuotationsCount, 1);
    assert.equal(metrics.openQuotationsValue, 50000);

    assert.equal(metrics.unpaidInvoicesCount, 2);
    assert.equal(metrics.unpaidInvoicesBalance, 65000); // 20k + 45k
    assert.equal(metrics.overdueInvoicesCount, 1);
    assert.equal(metrics.overdueInvoicesBalance, 45000);

    assert.equal(metrics.totalProductsCount, 3);
    assert.equal(metrics.lowStockProductsCount, 2); // PRD-LOW and PRD-ZERO
    assert.equal(metrics.criticalZeroStockCount, 1); // PRD-ZERO

    assert.equal(metrics.pendingTasksCount, 1);
    assert.equal(metrics.urgentTasksCount, 1);
    assert.equal(metrics.overdueTasksCount, 1);

    assert.equal(metrics.activeProjectsCount, 1);
    assert.equal(metrics.overdueProjectsCount, 1);
  });

  it('2. Enforces strict tenant isolation: foreign records are never counted', () => {
    const fixedNowMs = new Date('2026-10-14T12:00:00Z').getTime();

    const mixedRecords: WorkspaceRecord[] = [
      // Target tenant records
      createMockRecord({ workspaceId: TARGET_WS, module: 'customer', title: 'Target Customer' }),
      createMockRecord({
        workspaceId: TARGET_WS,
        module: 'invoice',
        code: 'INV-TGT',
        status: 'Overdue',
        balance: 10000,
        dateIso: '2026-10-01',
      }),

      // Foreign tenant records (must NOT be counted)
      createMockRecord({
        workspaceId: OTHER_WS,
        module: 'customer',
        title: 'Foreign Customer',
      }),
      createMockRecord({
        workspaceId: OTHER_WS,
        module: 'invoice',
        code: 'INV-FOREIGN',
        status: 'Overdue',
        balance: 999999,
        dateIso: '2026-10-01',
      }),
      createMockRecord({
        workspaceId: OTHER_WS,
        module: 'product',
        code: 'PRD-FOREIGN-ZERO',
        quantity: 0,
        minThreshold: 10,
      }),
    ];

    const metrics = computeWorkspaceHealthMetrics(mixedRecords, TARGET_WS, fixedNowMs);
    assert.equal(metrics.totalCustomers, 1);
    assert.equal(metrics.overdueInvoicesCount, 1);
    assert.equal(metrics.overdueInvoicesBalance, 10000);
    assert.equal(metrics.criticalZeroStockCount, 0);

    const actions = buildPrioritizedActionItems(mixedRecords, TARGET_WS, 'INR', fixedNowMs);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].entityCode, 'INV-TGT');
    assert.equal(actions.some((a) => a.entityCode === 'INV-FOREIGN'), false);
    assert.equal(actions.some((a) => a.entityCode === 'PRD-FOREIGN-ZERO'), false);
  });

  it('3. Safely handles empty workspaces without crashes or division-by-zero', () => {
    const emptyRecords: WorkspaceRecord[] = [];

    const metrics = computeWorkspaceHealthMetrics(emptyRecords, TARGET_WS);
    assert.equal(metrics.totalCustomers, 0);
    assert.equal(metrics.hasCustomers, false);
    assert.equal(metrics.openQuotationsCount, 0);
    assert.equal(metrics.hasQuotations, false);
    assert.equal(metrics.unpaidInvoicesCount, 0);
    assert.equal(metrics.overdueInvoicesCount, 0);
    assert.equal(metrics.lowStockProductsCount, 0);
    assert.equal(metrics.criticalZeroStockCount, 0);
    assert.equal(metrics.pendingTasksCount, 0);
    assert.equal(metrics.overdueProjectsCount, 0);

    const actions = buildPrioritizedActionItems(emptyRecords, TARGET_WS);
    assert.deepEqual(actions, []);

    const score = calculateBusinessHealthScore(metrics);
    assert.equal(score.score, 100);
    assert.equal(score.rating, 'Optimal');
    assert.equal(score.tone, 'emerald');
    assert.equal(score.deductions.length, 0);
  });

  it('4. Prioritizes action items deterministically (Critical before High before Medium)', () => {
    const fixedNowMs = new Date('2026-10-14T12:00:00Z').getTime();

    const records: WorkspaceRecord[] = [
      // Medium: Open quotation
      createMockRecord({
        module: 'quotation',
        code: 'QT-PENDING',
        status: 'Sent',
        amount: 15000,
        dateIso: '2026-10-25',
      }),

      // Critical: Zero stock product
      createMockRecord({
        module: 'product',
        code: 'PRD-OUT-OF-STOCK',
        title: 'Core Hardware Item',
        quantity: 0,
        minThreshold: 5,
      }),

      // High: Low stock (below threshold but > 0)
      createMockRecord({
        module: 'product',
        code: 'PRD-LOW-STOCK',
        title: 'Secondary Supply',
        quantity: 2,
        minThreshold: 10,
      }),

      // Critical: High-balance overdue invoice (> ₹50,000)
      createMockRecord({
        module: 'invoice',
        code: 'INV-CRIT-DUE',
        status: 'Overdue',
        balance: 75000,
        dateIso: '2026-09-30',
      }),

      // High: Overdue task
      createMockRecord({
        module: 'task',
        code: 'TSK-DELAY',
        title: 'Deliver Phase 1',
        status: 'In Progress',
        priority: 'normal',
        dateIso: '2026-10-01',
      }),
    ];

    const actions = buildPrioritizedActionItems(records, TARGET_WS, 'INR', fixedNowMs);

    assert.ok(actions.length >= 5);

    // Verify ordering
    const firstTwo = actions.slice(0, 2);
    assert.ok(
      firstTwo.every((a) => a.priority === 'critical'),
      'First items must be critical'
    );

    const highItems = actions.filter((a) => a.priority === 'high');
    assert.ok(highItems.length >= 2, 'Should include high items');

    const mediumItems = actions.filter((a) => a.priority === 'medium');
    assert.ok(mediumItems.length >= 1, 'Should include medium items');

    // Confirm index order: critical before high, high before medium
    const firstCritIndex = actions.findIndex((a) => a.priority === 'critical');
    const firstHighIndex = actions.findIndex((a) => a.priority === 'high');
    const firstMedIndex = actions.findIndex((a) => a.priority === 'medium');

    assert.ok(firstCritIndex < firstHighIndex);
    assert.ok(firstHighIndex < firstMedIndex);
  });

  it('5. Computes health score index, applies deductions, and assigns correct ratings', () => {
    // Clean metrics -> 100%
    const perfectMetrics = computeWorkspaceHealthMetrics([], TARGET_WS);
    const perfectScore = calculateBusinessHealthScore(perfectMetrics);
    assert.equal(perfectScore.score, 100);
    assert.equal(perfectScore.rating, 'Optimal');

    // Impaired metrics: 1 overdue invoice (-15), 1 low stock product (-5)
    const impairedMetrics = {
      ...perfectMetrics,
      overdueInvoicesCount: 1,
      lowStockProductsCount: 1,
    };

    const impairedScore = calculateBusinessHealthScore(impairedMetrics);
    // 100 - 15 - 5 = 80
    assert.equal(impairedScore.score, 80);
    assert.equal(impairedScore.rating, 'Good');
    assert.equal(impairedScore.tone, 'emerald');
    assert.equal(impairedScore.deductions.length, 2);

    // Severe impairment: 2 overdue invoices (-30 cap), 2 zero stock (-20 cap), 3 overdue tasks (-15 cap), 1 overdue project (-10)
    const severeMetrics = {
      ...perfectMetrics,
      overdueInvoicesCount: 2,
      criticalZeroStockCount: 2,
      overdueTasksCount: 3,
      overdueProjectsCount: 1,
    };
    const severeScore = calculateBusinessHealthScore(severeMetrics);
    // 100 - 30 - 20 - 15 - 10 = 25
    assert.equal(severeScore.score, 25);
    assert.equal(severeScore.rating, 'At Risk');
    assert.equal(severeScore.tone, 'rose');
  });

  it('6. Evaluates ISO date past correctly against reference timestamps', () => {
    const refMs = new Date('2026-10-14T00:00:00Z').getTime();

    assert.equal(isIsoDatePast('2026-10-13', refMs), true);
    assert.equal(isIsoDatePast('2026-10-14', refMs), false);
    assert.equal(isIsoDatePast('2026-10-15', refMs), false);
    assert.equal(isIsoDatePast('', refMs), false);
  });
});
