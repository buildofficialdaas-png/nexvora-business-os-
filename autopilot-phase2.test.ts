/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  runAutopilotPhase2ReactWorkflow,
  evaluateCriticRules,
  getWorkspaceAiBudget,
  incrementWorkspaceAiBudget,
} from './src/services/autopilotPhase2Service';
import {
  isQuietHoursActive,
  groupAndFilterAutopilotNotifications,
} from './src/services/autopilotNotificationService';
import {
  createSecureWorkspaceDocument,
  readSecureWorkspaceDocument,
} from './src/services/secureDocumentService';
import type { TenantSecurityContext, WorkspaceRecord } from './src/types/domain';
import {
  enableInMemoryFirestoreTestStore,
  getInMemoryFirestoreTestStore,
} from './src/lib/firebase';

const TARGET_WS = 'ws-phase2-tenant-01';
const OTHER_WS = 'ws-intruder-tenant-99';

const testContext: TenantSecurityContext = {
  workspaceId: TARGET_WS,
  ownerId: 'usr-owner-01',
  actorUid: 'usr-owner-01',
  actorName: 'Operator Alice',
  actorEmail: 'alice@nexvora.local',
  actorRole: 'owner',
  subscriptionStatus: 'active',
  isReadOnly: false,
};

function createMockRecord(overrides: Partial<WorkspaceRecord>): WorkspaceRecord {
  return {
    recordId: 'rec-' + Math.random().toString(36).substring(2, 9),
    workspaceId: TARGET_WS,
    ownerId: 'usr-owner-01',
    module: 'invoice',
    code: 'INV-101',
    title: 'Sample Record',
    subtitle: '',
    status: 'Overdue',
    category: 'invoice',
    priority: 'critical',
    amount: 50000,
    taxAmount: 9000,
    quantity: 1,
    minThreshold: 0,
    balance: 50000,
    partyName: 'Global Corp',
    partyEmail: 'billing@globalcorp.local',
    referenceCode: '',
    dateIso: '2026-10-01',
    notes: '',
    ...overrides,
  };
}

describe('Nexvora Business Autopilot Phase 2 — AI Business Intelligence, Bounded REaCT & Security', () => {
  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
    const store = getInMemoryFirestoreTestStore();
    if (store) {
      store.clear();
    }
  });

  it('1. AI Business Intelligence: Formulates recommendations with real data calculation proofs', async () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'invoice',
        code: 'INV-OVERDUE-01',
        title: 'Tax Invoice Global Corp',
        status: 'Overdue',
        amount: 80000,
        balance: 80000,
        partyName: 'Global Corp',
      }),
      createMockRecord({
        module: 'product',
        code: 'SKU-ZERO-01',
        title: 'Industrial Motor 5HP',
        quantity: 0,
        minThreshold: 10,
      }),
    ];

    const result = await runAutopilotPhase2ReactWorkflow(testContext, records, TARGET_WS);

    assert.equal(result.workspaceId, TARGET_WS);
    assert.ok(result.recommendations.length >= 2);

    const payRec = result.recommendations.find((r) => r.category === 'payment_recovery');
    assert.ok(payRec, 'Should generate payment recovery recommendation');
    assert.match(payRec.calculationBasis, /Real Data Calculation:/i);
    assert.match(payRec.calculationBasis, /80,000/);
    assert.equal(payRec.financialImpact, 80000);

    const invRec = result.recommendations.find((r) => r.category === 'inventory_management');
    assert.ok(invRec, 'Should generate inventory management recommendation');
    assert.match(invRec.calculationBasis, /SKU-ZERO-01/);
  });

  it('2. Bounded REaCT Workflow: Outputs complete 7-step audit trace (Observe → Reason → Plan → Critic → Execute → Verify → Audit)', async () => {
    const records: WorkspaceRecord[] = [
      createMockRecord({
        module: 'quotation',
        code: 'QT-STALE-01',
        title: 'Consulting Quote',
        status: 'Sent',
        amount: 150000,
        balance: 150000,
        dateIso: '2026-10-01', // >7 days stale
        partyName: 'Apex Industries',
      }),
    ];

    const result = await runAutopilotPhase2ReactWorkflow(testContext, records, TARGET_WS);

    assert.equal(result.workflowTrace.length, 7);
    const stepNames = result.workflowTrace.map((t) => t.step);
    assert.deepEqual(stepNames, [
      'observe',
      'reason',
      'plan',
      'critic_review',
      'execute',
      'verify',
      'audit',
    ]);
  });

  it('3. Critic Review Gate: Rejects duplicate, cross-tenant, and unsafe negative-amount proposals', () => {
    const existingRecords: WorkspaceRecord[] = [
      createMockRecord({
        module: 'notification',
        code: 'AUTONOTIF-INV-101',
        referenceCode: 'INV-101',
        status: 'Unread',
      }),
    ];

    // A. Duplicate rejection
    const dupResult = evaluateCriticRules(
      {
        code: 'INV-101',
        partyName: 'Global Corp',
        amount: 50000,
        targetWorkspaceId: TARGET_WS,
        sourceWorkspaceId: TARGET_WS,
        category: 'payment_recovery',
      },
      existingRecords
    );
    assert.equal(dupResult.verdict, 'REJECTED');
    assert.match(dupResult.reason, /Deduplication Guard/i);

    // B. Cross-tenant rejection
    const crossTenantResult = evaluateCriticRules(
      {
        code: 'INV-202',
        partyName: 'Global Corp',
        amount: 50000,
        targetWorkspaceId: TARGET_WS,
        sourceWorkspaceId: OTHER_WS, // INTRUDER
        category: 'payment_recovery',
      },
      existingRecords
    );
    assert.equal(crossTenantResult.verdict, 'REJECTED');
    assert.match(crossTenantResult.reason, /Tenant Isolation Guard/i);

    // C. Negative amount rejection
    const negResult = evaluateCriticRules(
      {
        code: 'INV-303',
        partyName: 'Global Corp',
        amount: -500,
        targetWorkspaceId: TARGET_WS,
        sourceWorkspaceId: TARGET_WS,
        category: 'payment_recovery',
      },
      existingRecords
    );
    assert.equal(negResult.verdict, 'REJECTED');
    assert.match(negResult.reason, /Safety Guard/i);

    // D. Data mutating action requires owner approval
    const ownerApprovalResult = evaluateCriticRules(
      {
        code: 'INV-404',
        partyName: 'Global Corp',
        amount: 25000,
        targetWorkspaceId: TARGET_WS,
        sourceWorkspaceId: TARGET_WS,
        category: 'payment_recovery',
        isDataMutatingOrCustomerFacing: true,
      },
      []
    );
    assert.equal(ownerApprovalResult.verdict, 'REQUIRES_OWNER_APPROVAL');
  });

  it('4. Per-Account AI Budget: Limits daily reasoning calls and falls back cleanly when quota is exhausted', async () => {
    const testWs = 'ws-budget-test';
    const nowMs = Date.now();

    const initialBudget = getWorkspaceAiBudget(testWs, nowMs);
    assert.equal(initialBudget.remaining, 50);

    // Increment 50 times to exhaust quota
    for (let i = 0; i < 50; i++) {
      incrementWorkspaceAiBudget(testWs, nowMs);
    }

    const exhaustedBudget = getWorkspaceAiBudget(testWs, nowMs);
    assert.equal(exhaustedBudget.remaining, 0);
    assert.equal(exhaustedBudget.fallbackActive, true);

    // Execute workflow under exhausted budget: must run 100% cleanly in fallback mode
    const records: WorkspaceRecord[] = [
      createMockRecord({
        workspaceId: testWs,
        module: 'invoice',
        code: 'INV-BUDGET-01',
        status: 'Overdue',
        amount: 30000,
        balance: 30000,
      }),
    ];

    const ctx = { ...testContext, workspaceId: testWs };
    const result = await runAutopilotPhase2ReactWorkflow(ctx, records, testWs);

    assert.equal(result.aiBudget.fallbackActive, true);
    assert.ok(result.recommendations.length >= 1);
    assert.equal(result.workflowTrace.length, 7);
  });

  it('5. Quiet Hours & Grouped High-Priority Notifications: Buffers non-critical alerts during quiet hours while bypassing for critical hazards', () => {
    // 23:00 (11 PM) = Quiet Hours active
    const quietNightMs = new Date('2026-10-24T23:00:00Z').getTime();
    const isQuiet = isQuietHoursActive(quietNightMs);
    assert.equal(isQuiet, true);

    const findings = [
      {
        id: 'f1',
        deterministicId: 'ntf_f1',
        kind: 'hazard' as const,
        category: 'invoice' as const,
        findingType: 'invoice_overdue' as const,
        categoryLabel: 'Confirmed Overdue Invoice',
        priority: 'critical' as const, // CRITICAL HAZARD -> Bypasses Quiet Hours
        title: 'Overdue Invoice INV-101',
        subtitle: 'Bal ₹50000',
        reason: 'Past due balance',
        sourceRecordId: 'rec-1',
        sourceRecordCode: 'INV-101',
        targetSection: 'invoicing' as const,
        actionLabel: 'Settle',
        proposedActionLabel: 'Remind',
        amountOrBalance: 50000,
        financialExposure: 50000,
        detectedAtIso: new Date().toISOString(),
      },
      {
        id: 'f2',
        deterministicId: 'ntf_f2',
        kind: 'recommendation' as const,
        category: 'quotation' as const,
        findingType: 'stale_quotation' as const,
        categoryLabel: 'Stale Quote',
        priority: 'medium' as const, // MEDIUM RECOMMENDATION -> Buffered during Quiet Hours
        title: 'Stale Quote QT-202',
        subtitle: 'Value ₹25000',
        reason: 'Stale for 10 days',
        sourceRecordId: 'rec-2',
        sourceRecordCode: 'QT-202',
        targetSection: 'sales_pos' as const,
        actionLabel: 'Follow Up',
        proposedActionLabel: 'Check-in',
        amountOrBalance: 25000,
        financialExposure: 25000,
        detectedAtIso: new Date().toISOString(),
      },
    ];

    const groupResult = groupAndFilterAutopilotNotifications(findings, quietNightMs);

    assert.equal(groupResult.quietHoursActive, true);
    assert.equal(groupResult.bufferedCount, 1, 'Medium recommendation must be buffered during quiet hours');
    assert.equal(groupResult.activeGroupedNotifications.length, 1, 'Critical hazard must bypass quiet hours');
    assert.equal(groupResult.activeGroupedNotifications[0].category, 'invoice');
  });

  it('6. Grouped Notifications: Combines multiple findings of same category into single summary notification', () => {
    const dayMs = new Date('2026-10-24T12:00:00Z').getTime(); // Daytime (not quiet hours)

    const multipleInvoices = [
      {
        id: 'f1',
        deterministicId: 'ntf_inv_1',
        kind: 'hazard' as const,
        category: 'invoice' as const,
        findingType: 'invoice_overdue' as const,
        categoryLabel: 'Overdue Invoice',
        priority: 'critical' as const,
        title: 'Overdue Invoice INV-101',
        subtitle: '',
        reason: 'Overdue',
        sourceRecordId: 'r1',
        sourceRecordCode: 'INV-101',
        targetSection: 'invoicing' as const,
        actionLabel: 'Settle',
        proposedActionLabel: 'Settle',
        amountOrBalance: 40000,
        financialExposure: 40000,
        detectedAtIso: new Date().toISOString(),
      },
      {
        id: 'f2',
        deterministicId: 'ntf_inv_2',
        kind: 'hazard' as const,
        category: 'invoice' as const,
        findingType: 'invoice_overdue' as const,
        categoryLabel: 'Overdue Invoice',
        priority: 'critical' as const,
        title: 'Overdue Invoice INV-102',
        subtitle: '',
        reason: 'Overdue',
        sourceRecordId: 'r2',
        sourceRecordCode: 'INV-102',
        targetSection: 'invoicing' as const,
        actionLabel: 'Settle',
        proposedActionLabel: 'Settle',
        amountOrBalance: 60000,
        financialExposure: 60000,
        detectedAtIso: new Date().toISOString(),
      },
    ];

    const groupResult = groupAndFilterAutopilotNotifications(multipleInvoices, dayMs);

    assert.equal(groupResult.activeGroupedNotifications.length, 1, 'Should group 2 invoices into 1 notification');
    const group = groupResult.activeGroupedNotifications[0];
    assert.equal(group.count, 2);
    assert.equal(group.totalFinancialExposure, 100000);
    assert.match(group.title, /2 Overdue Invoices Totaling/);
  });

  it('7. Secure Business Material Storage: Enforces workspace boundary isolation and strictly rejects cross-tenant access', async () => {
    // A. Create document in Workspace A
    const createdDoc = await createSecureWorkspaceDocument(testContext, TARGET_WS, {
      title: 'Q3 Financial Audit Report',
      category: 'Financial Statement',
      mimeType: 'application/pdf',
      fileSizeBytes: 1048576,
      downloadUrlOrData: 'https://storage.nexvora.local/workspaces/ws-phase2-tenant-01/audit_q3.pdf',
      notes: 'Encrypted Q3 financial audit report.',
    });

    assert.ok(createdDoc.documentId);
    assert.equal(createdDoc.workspaceId, TARGET_WS);

    // B. Read document from authorized workspace A
    const readDoc = await readSecureWorkspaceDocument(testContext, TARGET_WS, createdDoc.documentId);
    assert.equal(readDoc.title, 'Q3 Financial Audit Report');
    assert.equal(readDoc.workspaceId, TARGET_WS);

    // C. Cross-Tenant Read Attempt MUST be rejected with TenantIsolationViolation
    const intruderCtx: TenantSecurityContext = {
      ...testContext,
      workspaceId: OTHER_WS, // INTRUDER
      actorUid: 'usr-intruder-99',
    };

    await assert.rejects(
      async () => {
        await readSecureWorkspaceDocument(intruderCtx, TARGET_WS, createdDoc.documentId);
      },
      (err: any) => {
        assert.ok(
          err.code === 'TENANT_ISOLATION_VIOLATION' ||
            err.name === 'TenantIsolationViolation' ||
            err.name === 'UnauthorizedDocumentAccessError'
        );
        return true;
      },
      'Cross-tenant document read must be rejected'
    );
  });
});
