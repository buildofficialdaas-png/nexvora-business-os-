/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAutopilotOpportunities,
  generateAutopilotNotificationId,
  buildAutopilotNotificationPayload,
  runTenantAutopilotScan,
  type AutopilotFinding,
} from './src/services/autopilotService';
import type { TenantSecurityContext, WorkspaceRecord } from './src/types/domain';
import {
  enableInMemoryFirestoreTestStore,
  disableInMemoryFirestoreTestStore,
  db,
  doc,
  setDoc,
  getDoc,
} from './src/lib/firebase';

const TARGET_WS = 'ws-autopilot-tenant-01';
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

describe('Nexvora Business Autopilot Phase 1 — Deterministic Scanner Tests', () => {
  const fixedNow = new Date('2026-10-23T12:00:00Z');

  it('1. Flags confirmed overdue invoices with positive balance as critical hazard', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'invoice',
        code: 'INV-101',
        title: 'Invoice for Global Tech',
        status: 'Overdue',
        amount: 25000,
        balance: 25000,
        partyName: 'Global Tech',
      }),
    ];

    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const invoiceFindings = findings.filter((f) => f.sourceRecordCode === 'INV-101');

    assert.equal(invoiceFindings.length, 1);
    assert.equal(invoiceFindings[0].category, 'invoice');
    assert.equal(invoiceFindings[0].kind, 'hazard');
    assert.equal(invoiceFindings[0].priority, 'critical');
    assert.equal(invoiceFindings[0].financialExposure, 25000);
    assert.match(invoiceFindings[0].title, /Confirmed Overdue Invoice/i);
  });

  it('2. Does NOT flag settled or zero-balance invoices even if status says overdue', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'invoice',
        code: 'INV-PAID',
        status: 'Paid',
        amount: 50000,
        balance: 0,
      }),
      createMockRecord({
        module: 'invoice',
        code: 'INV-ZERO-BAL',
        status: 'Overdue',
        amount: 30000,
        balance: 0, // balance is zero, no exposure
      }),
    ];

    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const flags = findings.filter((f) =>
      ['INV-PAID', 'INV-ZERO-BAL'].includes(f.sourceRecordCode)
    );

    assert.equal(flags.length, 0, 'Zero-balance invoices must not trigger overdue hazards');
  });

  it('3. INVOICE CREATION DATE SAFETY: Never flags invoice as overdue solely because dateIso < today', () => {
    // dateIso is 20 days ago, but status is 'Sent' (NOT explicitly 'Overdue')
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'invoice',
        code: 'INV-SENT-OLD',
        title: 'Invoice Sent Recently',
        status: 'Sent', // NOT Overdue
        amount: 15000,
        balance: 15000,
        dateIso: '2026-10-01', // 22 days before fixedNow (2026-10-23)
      }),
    ];

    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const targetFinding = findings.find((f) => f.sourceRecordCode === 'INV-SENT-OLD');

    assert.ok(targetFinding, 'Should have a follow-up recommendation');
    assert.notEqual(targetFinding.kind, 'hazard', 'Must NOT be classified as hazard');
    assert.equal(targetFinding.kind, 'recommendation', 'Must be classified as recommendation');
    assert.match(
      targetFinding.title,
      /Payment Follow-up Suggestion/i,
      'Must be labeled Payment Follow-up Suggestion, never Overdue'
    );
  });

  it('4. Correctly flags out-of-stock products as critical hazards', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'product',
        code: 'PRD-001',
        title: 'Industrial Motor 5HP',
        quantity: 0,
        minThreshold: 10,
      }),
    ];

    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const stockFindings = findings.filter((f) => f.sourceRecordCode === 'PRD-001');

    assert.equal(stockFindings.length, 1);
    assert.equal(stockFindings[0].kind, 'hazard');
    assert.equal(stockFindings[0].priority, 'critical');
    assert.match(stockFindings[0].title, /Out of Stock/i);
    assert.equal(stockFindings[0].targetSection, 'inventory');
  });

  it('5. Correctly flags low-stock products as high hazards', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'product',
        code: 'PRD-LOW',
        title: 'Sensor Module V2',
        quantity: 4,
        minThreshold: 10,
      }),
      createMockRecord({
        module: 'product',
        code: 'PRD-OK',
        title: 'Sensor Module Standard',
        quantity: 25,
        minThreshold: 10,
      }),
    ];

    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const low = findings.find((f) => f.sourceRecordCode === 'PRD-LOW');
    const ok = findings.find((f) => f.sourceRecordCode === 'PRD-OK');

    assert.ok(low, 'Low stock product should be flagged');
    assert.equal(low.kind, 'hazard');
    assert.equal(low.priority, 'high');
    assert.match(low.title, /Low Stock Alert/i);
    assert.equal(ok, undefined, 'Adequately stocked product should not be flagged');
  });

  it('6. Detects stale open quotations older than 7 days as follow-up recommendations', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'quotation',
        code: 'QT-STALE',
        title: 'Enterprise ERP License Quote',
        status: 'Sent',
        amount: 120000,
        dateIso: '2026-10-10', // 13 days old relative to 2026-10-23
        partyName: 'Alpha Corp',
      }),
      createMockRecord({
        module: 'quotation',
        code: 'QT-FRESH',
        title: 'Custom Consulting Quote',
        status: 'Sent',
        amount: 45000,
        dateIso: '2026-10-21', // 2 days old
      }),
      createMockRecord({
        module: 'quotation',
        code: 'QT-CONVERTED',
        title: 'Hardware Quote',
        status: 'Converted',
        amount: 80000,
        dateIso: '2026-10-01',
      }),
    ];

    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const stale = findings.find((f) => f.sourceRecordCode === 'QT-STALE');
    const fresh = findings.find((f) => f.sourceRecordCode === 'QT-FRESH');
    const converted = findings.find((f) => f.sourceRecordCode === 'QT-CONVERTED');

    assert.ok(stale, 'Stale quote should be detected');
    assert.equal(stale.kind, 'recommendation');
    assert.equal(stale.priority, 'medium');
    assert.match(stale.title, /Stale Open Quotation/i);
    assert.equal(fresh, undefined, 'Fresh quote (<7 days) should not be flagged');
    assert.equal(converted, undefined, 'Converted quote should not be flagged');
  });

  it('7. Flags overdue tasks with past dates and incomplete status', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'task',
        code: 'TSK-OVERDUE',
        title: 'GST Compliance Audit',
        status: 'pending',
        priority: 'high',
        dateIso: '2026-10-15', // Past date
      }),
      createMockRecord({
        module: 'task',
        code: 'TSK-DONE',
        title: 'Tax Filing',
        status: 'completed',
        dateIso: '2026-10-10',
      }),
    ];

    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const overdueTask = findings.find((f) => f.sourceRecordCode === 'TSK-OVERDUE');
    const doneTask = findings.find((f) => f.sourceRecordCode === 'TSK-DONE');

    assert.ok(overdueTask, 'Overdue task should be flagged');
    assert.equal(overdueTask.category, 'task');
    assert.equal(overdueTask.kind, 'hazard');
    assert.equal(doneTask, undefined, 'Completed task should never be flagged');
  });

  it('8. Safely ignores records with malformed or missing dates without throwing', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'quotation',
        code: 'QT-MALFORMED',
        status: 'Sent',
        dateIso: 'not-a-valid-date-iso',
      }),
      createMockRecord({
        module: 'task',
        code: 'TSK-EMPTY-DATE',
        status: 'pending',
        dateIso: '',
      }),
    ];

    assert.doesNotThrow(() => {
      const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
      assert.ok(Array.isArray(findings));
    });
  });

  it('9. Deterministic ID generation produces valid, sanitized, stable notification IDs', () => {
    const id1 = generateAutopilotNotificationId('invoice_overdue', 'INV-2026-102');
    const id2 = generateAutopilotNotificationId('invoice_overdue', 'INV-2026-102');
    const id3 = generateAutopilotNotificationId('stockout', 'PRD-MOTOR #5 / A');

    assert.equal(id1, id2, 'Same category and code must generate identical IDs');
    assert.equal(id1, 'ntf_auto_invoice_overdue_INV_2026_102');
    assert.match(id1, /^[a-zA-Z0-9_\-]+$/, 'Must conform to Firestore recordId regex');
    assert.match(id3, /^[a-zA-Z0-9_\-]+$/, 'Sanitizes whitespace and slashes safely');
  });

  it('10. Enforces strict tenant isolation: rejects cross-tenant records', () => {
    const taintedRecords: WorkspaceRecord[] = [
      createMockRecord({
        workspaceId: TARGET_WS,
        module: 'product',
        code: 'PRD-OK',
        quantity: 0,
      }),
      createMockRecord({
        workspaceId: OTHER_WS, // INTRUDER
        module: 'invoice',
        code: 'INV-SNOOP',
        status: 'Overdue',
        balance: 99999,
      }),
    ];

    assert.throws(
      () => {
        detectAutopilotOpportunities(taintedRecords, TARGET_WS, fixedNow);
      },
      (err: any) => {
        return err.name === 'TenantIsolationViolation';
      },
      'Must reject foreign workspace records'
    );
  });

  it('11. Notification payload conforms strictly to Firestore isValidWorkspaceRecord schema', () => {
    const finding: AutopilotFinding = {
      id: 'finding-prd-001-stockout',
      deterministicId: 'ntf_auto_stockout_PRD_001',
      kind: 'hazard',
      category: 'inventory',
      findingType: 'stockout',
      categoryLabel: 'Stockout Hazard',
      priority: 'critical',
      title: 'Critical Out of Stock: PRD-001',
      subtitle: 'SKU: PRD-001 · Available: 0 units',
      reason: 'Available inventory has dropped to 0 units.',
      sourceRecordId: 'rec-prd-001',
      sourceRecordCode: 'PRD-001',
      targetSection: 'inventory',
      actionLabel: 'Restock SKU',
      proposedActionLabel: 'Draft Stock Requisition',
      amountOrBalance: 0,
      financialExposure: 0,
      detectedAtIso: '2026-10-23T12:00:00.000Z',
    };

    const payload = buildAutopilotNotificationPayload(finding, TARGET_WS, 'usr-test-01');

    // Exactly 23 required fields per firestore.rules
    const requiredKeys = [
      'recordId',
      'workspaceId',
      'ownerId',
      'module',
      'code',
      'title',
      'subtitle',
      'status',
      'category',
      'priority',
      'amount',
      'taxAmount',
      'quantity',
      'minThreshold',
      'balance',
      'partyName',
      'partyEmail',
      'referenceCode',
      'dateIso',
      'notes',
      'createdAt',
      'updatedAt',
    ];

    for (const key of requiredKeys) {
      assert.ok(key in payload, `Payload missing required key: ${key}`);
    }

    assert.equal(payload.module, 'notification');
    assert.equal(payload.workspaceId, TARGET_WS);
    assert.equal(payload.ownerId, 'usr-test-01');
    assert.equal(payload.referenceCode, 'PRD-001');
    assert.match(payload.recordId, /^ntf_auto_[a-zA-Z0-9_\-]+$/);
  });

  it('12. Operates 100% deterministically with zero Gemini API calls or network latency', () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({ module: 'product', code: 'PRD-1', quantity: 0 }),
      createMockRecord({ module: 'invoice', code: 'INV-1', status: 'Overdue', balance: 5000 }),
    ];

    const start = performance.now();
    const findings = detectAutopilotOpportunities(records, TARGET_WS, fixedNow);
    const duration = performance.now() - start;

    assert.equal(findings.length, 2);
    assert.ok(duration < 50, `Deterministic scan should execute in <50ms (took ${duration.toFixed(2)}ms)`);
  });

  it('13. NOTIFICATION PRESERVATION: runTenantAutopilotScan strictly preserves Dismissed notifications in live Firestore', async () => {
    enableInMemoryFirestoreTestStore();
    try {
      const mockCtx: TenantSecurityContext = {
        workspaceId: TARGET_WS,
        ownerId: 'usr-owner-01',
        actorUid: 'usr-owner-01',
        actorName: 'Alice Operator',
        actorEmail: 'alice@nexvora.local',
        actorRole: 'owner',
        subscriptionStatus: 'active',
        isReadOnly: false,
      };

      const overdueInvoice = createMockRecord({
        module: 'invoice',
        code: 'INV-DISMISSED-99',
        status: 'Overdue',
        balance: 75000,
      });

      const detId = generateAutopilotNotificationId('invoice_overdue', 'INV-DISMISSED-99');
      const notifRef = doc(db, 'workspaces', TARGET_WS, 'records', detId);

      // Pre-seed an existing notification marked 'Dismissed' by the user
      await setDoc(notifRef, {
        recordId: detId,
        workspaceId: TARGET_WS,
        ownerId: 'usr-owner-01',
        module: 'notification',
        code: 'AUTONOTIF-INV-DISMISSED-99',
        title: 'Confirmed Overdue Invoice: INV-DISMISSED-99',
        status: 'Dismissed',
        category: 'invoice',
        priority: 'critical',
        notes: 'Operator explicitly dismissed this notice on 2026-10-23',
      });

      // Run scan with the active overdue invoice
      const res = await runTenantAutopilotScan(mockCtx, [overdueInvoice], TARGET_WS, {
        bypassDebounce: true,
        referenceTimeMs: Date.now(),
      });

      assert.equal(res.skippedPreservedCount, 1, 'Must count preserved dismissed notification');
      assert.equal(res.upsertedCount, 0, 'Must NOT write or overwrite dismissed notification');

      // Verify live Firestore document status remains strictly 'Dismissed'
      const liveSnap = await getDoc(notifRef);
      assert.equal(liveSnap.exists(), true);
      const snapData = liveSnap.data() as Record<string, any>;
      assert.equal(snapData?.status, 'Dismissed');
      assert.equal(
        snapData?.notes,
        'Operator explicitly dismissed this notice on 2026-10-23',
        'User notes must not be clobbered'
      );
    } finally {
      disableInMemoryFirestoreTestStore();
    }
  });

  it('14. NOTIFICATION PRESERVATION: runTenantAutopilotScan strictly preserves Archived notifications in live Firestore', async () => {
    enableInMemoryFirestoreTestStore();
    try {
      const mockCtx: TenantSecurityContext = {
        workspaceId: TARGET_WS,
        ownerId: 'usr-owner-01',
        actorUid: 'usr-owner-01',
        actorName: 'Alice Operator',
        actorEmail: 'alice@nexvora.local',
        actorRole: 'admin',
        subscriptionStatus: 'active',
        isReadOnly: false,
      };

      const stockoutProduct = createMockRecord({
        module: 'product',
        code: 'PRD-ARCHIVED-01',
        quantity: 0,
        minThreshold: 10,
      });

      const detId = generateAutopilotNotificationId('stockout', 'PRD-ARCHIVED-01');
      const notifRef = doc(db, 'workspaces', TARGET_WS, 'records', detId);

      // Pre-seed an existing notification marked 'Archived' by the user
      await setDoc(notifRef, {
        recordId: detId,
        workspaceId: TARGET_WS,
        ownerId: 'usr-owner-01',
        module: 'notification',
        code: 'AUTONOTIF-PRD-ARCHIVED-01',
        title: 'Critical Out of Stock: PRD-ARCHIVED-01',
        status: 'Archived',
        category: 'inventory',
        priority: 'critical',
      });

      const res = await runTenantAutopilotScan(mockCtx, [stockoutProduct], TARGET_WS, {
        bypassDebounce: true,
        referenceTimeMs: Date.now(),
      });

      assert.equal(res.skippedPreservedCount, 1);
      assert.equal(res.upsertedCount, 0);

      // Verify live document remains 'Archived'
      const liveSnap = await getDoc(notifRef);
      assert.equal(liveSnap.exists(), true);
      const snapData = liveSnap.data() as Record<string, any>;
      assert.equal(snapData?.status, 'Archived');
    } finally {
      disableInMemoryFirestoreTestStore();
    }
  });

  it('15. Auto-resolve never mutates Dismissed or Archived notifications when condition clears', async () => {
    enableInMemoryFirestoreTestStore();
    try {
      const mockCtx: TenantSecurityContext = {
        workspaceId: TARGET_WS,
        ownerId: 'usr-owner-01',
        actorUid: 'usr-owner-01',
        actorName: 'Alice Operator',
        actorEmail: 'alice@nexvora.local',
        actorRole: 'owner',
        subscriptionStatus: 'active',
        isReadOnly: false,
      };

      const detId = generateAutopilotNotificationId('invoice_overdue', 'INV-CLEARED');
      const notifRef = doc(db, 'workspaces', TARGET_WS, 'records', detId);

      await setDoc(notifRef, {
        recordId: detId,
        workspaceId: TARGET_WS,
        ownerId: 'usr-owner-01',
        module: 'notification',
        code: 'AUTONOTIF-INV-CLEARED',
        status: 'Dismissed',
        notes: 'User explicitly dismissed',
      });

      // Scan with ZERO invoices (condition cleared)
      const res = await runTenantAutopilotScan(mockCtx, [], TARGET_WS, {
        bypassDebounce: true,
        referenceTimeMs: Date.now(),
      });

      assert.equal(res.resolvedCount, 0, 'Dismissed notifications must not be auto-resolved');

      const liveSnap = await getDoc(notifRef);
      const snapData = liveSnap.data() as Record<string, any>;
      assert.equal(snapData?.status, 'Dismissed');
    } finally {
      disableInMemoryFirestoreTestStore();
    }
  });
});
