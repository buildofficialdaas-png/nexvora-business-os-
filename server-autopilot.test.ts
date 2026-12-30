/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { createExpressApp } from './server.ts';
import {
  acquireWorkspaceScanLock,
  releaseWorkspaceScanLock,
  isWorkspaceScanLocked,
  executeServerAutopilotScan,
  resetServerAutopilotState,
} from './src/services/serverAutopilotService.ts';
import {
  setServerFirestoreProvider,
  type ServerFirestoreProvider,
  type ServerNotificationWrite,
  type ServerNotificationWriteResult,
} from './src/services/serverFirestoreRegistry.ts';
import type { WorkspaceRecord } from './src/types/domain.ts';

const TARGET_WS = 'ws-server-tenant-01';
const FOREIGN_WS = 'ws-intruder-tenant-99';

function createMockRecord(overrides: Partial<WorkspaceRecord>): WorkspaceRecord {
  return {
    recordId: 'rec-' + Math.random().toString(36).substring(2, 9),
    workspaceId: TARGET_WS,
    ownerId: 'usr-owner-01',
    module: 'invoice',
    code: 'INV-101',
    title: 'Server Test Invoice',
    subtitle: '',
    status: 'Overdue',
    category: 'invoice',
    priority: 'critical',
    amount: 50000,
    taxAmount: 9000,
    quantity: 1,
    minThreshold: 0,
    balance: 50000,
    partyName: 'Reliance Retail',
    partyEmail: 'billing@reliance.com',
    referenceCode: '',
    dateIso: '2026-10-10',
    notes: '',
    ...overrides,
  };
}

function createInMemoryServerFirestoreProvider(
  records: WorkspaceRecord[] = [],
  options?: {
    failRead?: boolean;
    failWrite?: boolean;
  }
): ServerFirestoreProvider & {
  storedRecords: Map<string, WorkspaceRecord>;
  writesLog: ServerNotificationWrite[];
} {
  const storedRecords = new Map<string, WorkspaceRecord>();
  for (const r of records) {
    storedRecords.set(r.recordId, { ...r });
  }
  const writesLog: ServerNotificationWrite[] = [];

  return {
    storedRecords,
    writesLog,
    async readWorkspaceRecords(workspaceId: string): Promise<WorkspaceRecord[]> {
      if (options?.failRead) {
        throw new Error('Simulated Firestore read failure');
      }
      return Array.from(storedRecords.values()).filter((r) => r.workspaceId === workspaceId);
    },
    async readNotification(workspaceId: string, notificationId: string): Promise<WorkspaceRecord | null> {
      const rec = storedRecords.get(notificationId);
      if (rec && rec.workspaceId === workspaceId && rec.module === 'notification') {
        return { ...rec };
      }
      return null;
    },
    async writeBatchNotifications(
      workspaceId: string,
      writes: ServerNotificationWrite[]
    ): Promise<ServerNotificationWriteResult> {
      if (options?.failWrite) {
        throw new Error('Simulated Firestore write failure');
      }
      let upsertedCount = 0;
      let resolvedCount = 0;
      let skippedPreservedCount = 0;

      for (const w of writes) {
        writesLog.push(w);
        const existing = storedRecords.get(w.notificationId);
        if (existing) {
          const s = String(existing.status || '').toLowerCase();
          if (s === 'dismissed' || s === 'archived') {
            skippedPreservedCount++;
            continue;
          }
        }
        if (w.type === 'set') {
          storedRecords.set(w.notificationId, { ...(w.payload as WorkspaceRecord) });
          upsertedCount++;
        } else if (w.type === 'update') {
          if (existing) {
            storedRecords.set(w.notificationId, { ...existing, ...w.payload });
            resolvedCount++;
          }
        }
      }

      return { upsertedCount, resolvedCount, skippedPreservedCount };
    },
    async readActions() {
      return [];
    },
    async readProposals() {
      return [];
    },
    async readAction(wid: string, aid: string) {
      return (storedRecords.get(aid) as any) || null;
    },
    async writeBatchActions(wid: string, actions: any[]) {
      for (const a of actions) {
        storedRecords.set(a.actionId, a);
      }
    },
    async updateAction(wid: string, aid: string, updates: any) {
      const existing = storedRecords.get(aid);
      if (existing) {
        storedRecords.set(aid, { ...existing, ...updates });
      }
    },
    async updateRecord(wid: string, rid: string, updates: any) {
      const existing = storedRecords.get(rid) || {};
      storedRecords.set(rid, { ...existing, ...updates });
    },
    async writeSubcollectionRecord(wid: string, sub: string, rid: string, data: any) {
      const existing = storedRecords.get(rid) || {};
      storedRecords.set(rid, { ...existing, ...data });
    },
  };
}

describe('Nexvora Server-Side Background Autopilot & Scheduler Tests', () => {
  let server: Server;
  let baseUrl: string;
  const originalCronSecret = process.env.AUTOPILOT_CRON_SECRET;
  const originalScheduledWs = process.env.AUTOPILOT_SCHEDULED_WORKSPACES;

  before(async () => {
    const app = await createExpressApp({ forceProductionStatic: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address && typeof address === 'object') {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    process.env.AUTOPILOT_CRON_SECRET = originalCronSecret;
    process.env.AUTOPILOT_SCHEDULED_WORKSPACES = originalScheduledWs;
    setServerFirestoreProvider(null);
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  beforeEach(() => {
    resetServerAutopilotState();
    setServerFirestoreProvider(null);
    delete process.env.AUTOPILOT_CRON_SECRET;
    delete process.env.AUTOPILOT_SCHEDULED_WORKSPACES;
  });

  it('1. Rejects unauthenticated scan requests with HTTP 401 AUTHENTICATION_REQUIRED', async () => {
    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error?.code, 'AUTH_REQUIRED');
  });

  it('2. Rejects external scheduler trigger when AUTOPILOT_CRON_SECRET is unconfigured on server with HTTP 503', async () => {
    delete process.env.AUTOPILOT_CRON_SECRET;

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'some-random-unmatched-secret',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error?.code, 'SCHEDULER_SECRET_NOT_CONFIGURED_ON_SERVER');
  });

  it('3. Rejects invalid scheduler secret with HTTP 401 INVALID_SCHEDULER_SECRET', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'valid-production-secret-token-12345';

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'wrong-attacker-secret',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error?.code, 'INVALID_SCHEDULER_SECRET');
  });

  it('4. Rejects untrusted client- or scheduler-supplied records in request body with HTTP 400 UNTRUSTED_RECORDS_REJECTED', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({
        workspaceId: TARGET_WS,
        records: [createMockRecord({ code: 'INV-INJECTED' })],
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error?.code, 'UNTRUSTED_RECORDS_REJECTED');
  });

  it('5. Fails closed with HTTP 503 TRUSTED_SERVER_FIRESTORE_UNCONFIGURED when server Firestore credentials/provider are unconfigured', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';
    setServerFirestoreProvider(null);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error?.code, 'TRUSTED_SERVER_FIRESTORE_UNCONFIGURED');
  });

  it('6. Authorizes scheduled scan and reads records authoritatively when ServerFirestoreProvider is configured', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    const authoritativeRecords = [
      createMockRecord({ code: 'INV-SCHEDULED', status: 'Overdue', balance: 40000 }),
    ];
    const provider = createInMemoryServerFirestoreProvider(authoritativeRecords);
    setServerFirestoreProvider(provider);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.callerType, 'scheduler');
    assert.equal(body.hazardCount, 1);
    assert.equal(body.upsertedCount, 1);
    assert.ok(body.deterministicNotificationIds.length > 0);

    // Verify provider received the persisted notification with complete schema
    assert.equal(provider.writesLog.length, 1);
    const write = provider.writesLog[0];
    assert.equal(write.type, 'set');
    assert.equal((write.payload as WorkspaceRecord).module, 'notification');
    assert.equal((write.payload as WorkspaceRecord).workspaceId, TARGET_WS);
  });

  it('7. Rejects scheduler scan with malformed or invalid workspace ID with HTTP 400 INVALID_WORKSPACE_ID', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    for (const badWs of ['../etc/passwd', 'ab', 'ws*invalid!', ' ']) {
      const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
        },
        body: JSON.stringify({ workspaceId: badWs }),
      });

      assert.equal(res.status, 400, `Workspace ID "${badWs}" must be rejected with 400`);
      const body = await res.json();
      assert.equal(body.error?.code, 'INVALID_WORKSPACE_ID');
    }
  });

  it('8. Restricts scheduled scan to AUTOPILOT_SCHEDULED_WORKSPACES whitelist when configured', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';
    process.env.AUTOPILOT_SCHEDULED_WORKSPACES = `${TARGET_WS},ws-other-eligible`;

    const provider = createInMemoryServerFirestoreProvider([]);
    setServerFirestoreProvider(provider);

    // A. Unwhitelisted workspace is rejected with 403 WORKSPACE_NOT_ELIGIBLE_FOR_BACKGROUND_SCAN
    const rejectedRes = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: 'ws-unauthorized-random' }),
    });

    assert.equal(rejectedRes.status, 403);
    const rejectedBody = await rejectedRes.json();
    assert.equal(rejectedBody.error?.code, 'WORKSPACE_NOT_ELIGIBLE_FOR_BACKGROUND_SCAN');

    // B. Whitelisted workspace succeeds with 200 OK
    const allowedRes = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(allowedRes.status, 200);
    delete process.env.AUTOPILOT_SCHEDULED_WORKSPACES;
  });

  it('9. FAILS CLOSED on client-supplied role headers (forged owner/admin/manager/staff/viewer) with HTTP 403', async () => {
    const forgedRoles = ['owner', 'admin', 'manager', 'staff', 'viewer'];

    for (const role of forgedRoles) {
      const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-yuktara-workspace-id': TARGET_WS,
          'x-yuktara-actor-role': role,
          'x-yuktara-actor-uid': 'attacker-uid-007',
        },
        body: JSON.stringify({ workspaceId: TARGET_WS }),
      });

      assert.equal(
        res.status,
        403,
        `Client role header "${role}" must fail closed with 403 on server`
      );
      const body = await res.json();
      assert.equal(body.error?.code, 'TENANT_OPERATOR_AUTH_UNVERIFIED');
    }
  });

  it('10. Enforces strict record isolation: rejects cross-tenant records from provider with HTTP 400 TENANT_ISOLATION_VIOLATION', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    // Provider authoritatively contains records for TARGET_WS and a corrupted record for FOREIGN_WS
    const taintedRecords = [
      createMockRecord({ workspaceId: TARGET_WS, code: 'INV-VALID', status: 'Overdue', balance: 10000 }),
      createMockRecord({ workspaceId: FOREIGN_WS, code: 'INV-INTRUDER', status: 'Overdue', balance: 99999 }),
    ];
    // In-memory provider configured to return both when TARGET_WS is read
    const provider: ServerFirestoreProvider = {
      async readWorkspaceRecords() {
        return taintedRecords;
      },
      async readNotification() {
        return null;
      },
      async writeBatchNotifications() {
        return { upsertedCount: 0, resolvedCount: 0, skippedPreservedCount: 0 };
      },
      async readActions() { return []; },
      async readProposals() { return []; },
      async readAction() { return null; },
      async writeBatchActions() {},
      async updateAction() {},
      async updateRecord() {},
      async writeSubcollectionRecord() {},
    };
    setServerFirestoreProvider(provider);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error?.code, 'TENANT_ISOLATION_VIOLATION');
  });

  it('11. Status Preservation: Dismissed and Archived notifications in Firestore are NEVER overwritten or resurrected', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    const overdueInvoice = createMockRecord({
      code: 'INV-DISMISSED-TEST',
      status: 'Overdue',
      balance: 30000,
    });
    // Deterministic ID for overdue invoice finding
    const detNotificationId = 'ntf_auto_invoice_overdue_INV_DISMISSED_TEST';

    // Pre-seed Firestore with Dismissed notification
    const dismissedNotification: WorkspaceRecord = {
      ...createMockRecord({
        recordId: detNotificationId,
        module: 'notification',
        code: `AUTONOTIF-INV-DISMISSED-TEST`,
        title: 'Overdue Invoice',
        status: 'Dismissed', // USER EXPLICITLY DISMISSED THIS
        category: 'invoice',
        amount: 30000,
        balance: 30000,
      }),
    };

    const provider = createInMemoryServerFirestoreProvider([overdueInvoice, dismissedNotification]);
    setServerFirestoreProvider(provider);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.hazardCount, 1);
    assert.equal(body.upsertedCount, 0); // Must NOT upsert
    assert.equal(body.skippedPreservedCount, 1); // Must be skipped and preserved

    // Confirm stored notification remained Dismissed and was not modified
    const stored = provider.storedRecords.get(detNotificationId);
    assert.equal(stored?.status, 'Dismissed');
  });

  it('12. Auto-Resolves cleared active findings without mutating dismissed or archived ones', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    // Active unread notification for an invoice that is now Paid (no longer overdue)
    const paidInvoice = createMockRecord({
      code: 'INV-CLEARED',
      status: 'Paid',
      balance: 0,
    });
    const oldNotificationId = 'ntf_auto_invoice_overdue_INV_CLEARED';
    const activeNotification: WorkspaceRecord = {
      ...createMockRecord({
        recordId: oldNotificationId,
        module: 'notification',
        code: 'AUTONOTIF-INV-CLEARED',
        status: 'Unread',
        category: 'invoice',
      }),
    };

    const provider = createInMemoryServerFirestoreProvider([paidInvoice, activeNotification]);
    setServerFirestoreProvider(provider);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.hazardCount, 0);
    assert.equal(body.resolvedCount, 1);

    // Confirm stored notification transitioned to Resolved
    const stored = provider.storedRecords.get(oldNotificationId);
    assert.equal(stored?.status, 'Resolved');
    assert.match(stored?.notes || '', /Auto-resolved/i);
  });

  it('13. Failure handling: Firestore read failure returns HTTP 502 and releases lock', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    const provider = createInMemoryServerFirestoreProvider([], { failRead: true });
    setServerFirestoreProvider(provider);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.error?.code, 'SERVER_FIRESTORE_READ_FAILED');

    // Confirm lock was released in finally block
    assert.equal(isWorkspaceScanLocked(TARGET_WS), false);
  });

  it('14. Failure handling: Firestore write failure returns HTTP 500 and releases lock', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    const overdueInvoice = createMockRecord({ code: 'INV-WRITE-FAIL', status: 'Overdue', balance: 15000 });
    const provider = createInMemoryServerFirestoreProvider([overdueInvoice], { failWrite: true });
    setServerFirestoreProvider(provider);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error?.code, 'SERVER_FIRESTORE_WRITE_FAILED');

    // Confirm lock was released in finally block
    assert.equal(isWorkspaceScanLocked(TARGET_WS), false);
  });

  it('15. Concurrency control: blocks overlapping simultaneous scans with HTTP 429 SCAN_ALREADY_IN_PROGRESS', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';
    const provider = createInMemoryServerFirestoreProvider([]);
    setServerFirestoreProvider(provider);

    // Manually acquire lock to simulate an active long-running scan in progress
    const lock = acquireWorkspaceScanLock(TARGET_WS, 20_000);
    assert.equal(lock.acquired, true);

    const res = await fetch(`${baseUrl}/api/v1/autopilot/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
      body: JSON.stringify({ workspaceId: TARGET_WS }),
    });

    assert.equal(res.status, 429);
    const body = await res.json();
    assert.equal(body.error?.code, 'SCAN_ALREADY_IN_PROGRESS');
    assert.ok(body.error?.message.includes('already in progress'));

    // Release lock
    releaseWorkspaceScanLock(TARGET_WS, lock.lockId!);
    assert.equal(isWorkspaceScanLocked(TARGET_WS), false);
  });

  it('16. Idempotency guarantee: repeated scans on identical records return identical deterministic IDs', async () => {
    const records = [
      createMockRecord({ code: 'INV-REPEAT-1', status: 'Overdue', balance: 25000 }),
      createMockRecord({ module: 'product', code: 'SKU-ZERO', quantity: 0, minThreshold: 5 }),
    ];

    const scan1 = executeServerAutopilotScan(TARGET_WS, records, 1700000000000);
    const scan2 = executeServerAutopilotScan(TARGET_WS, records, 1700000060000);

    assert.deepEqual(
      scan1.deterministicNotificationIds,
      scan2.deterministicNotificationIds,
      'Notification document IDs must be 100% stable across repeated scans'
    );
    assert.equal(scan1.deterministicNotificationIds.length, 2);
    assert.equal(scan1.deterministicNotificationIds[0], 'ntf_auto_invoice_overdue_INV_REPEAT_1');
    assert.equal(scan1.deterministicNotificationIds[1], 'ntf_auto_stockout_SKU_ZERO');
  });

  it('17. Non-destructive guarantee: business records are never mutated by Autopilot execution', () => {
    const originalRecord = createMockRecord({
      code: 'INV-MUTATION-CHECK',
      status: 'Overdue',
      balance: 10000,
      quantity: 5,
    });
    const cloned = JSON.parse(JSON.stringify(originalRecord));

    executeServerAutopilotScan(TARGET_WS, [originalRecord]);

    assert.deepEqual(
      originalRecord,
      cloned,
      'Source business records must not be changed in any way by Autopilot scanner'
    );
  });

  it('18. /api/v1/autopilot/status security: rejects unauthenticated or forged role requests, accepts scheduler secret', async () => {
    process.env.AUTOPILOT_CRON_SECRET = 'secret-cloud-scheduler-98765';

    // A. Unauthenticated request rejected with 401
    const unauthRes = await fetch(`${baseUrl}/api/v1/autopilot/status?workspaceId=${TARGET_WS}`);
    assert.equal(unauthRes.status, 401);

    // B. Client-supplied role header rejected with 403 TENANT_OPERATOR_AUTH_UNVERIFIED
    const forgedRes = await fetch(`${baseUrl}/api/v1/autopilot/status?workspaceId=${TARGET_WS}`, {
      headers: {
        'x-yuktara-workspace-id': TARGET_WS,
        'x-yuktara-actor-role': 'owner',
      },
    });
    assert.equal(forgedRes.status, 403);
    const forgedBody = await forgedRes.json();
    assert.equal(forgedBody.error?.code, 'TENANT_OPERATOR_AUTH_UNVERIFIED');

    // C. Valid scheduler secret accepted with 200 OK
    const validRes = await fetch(`${baseUrl}/api/v1/autopilot/status?workspaceId=${TARGET_WS}`, {
      headers: {
        'X-Autopilot-Cron-Secret': 'secret-cloud-scheduler-98765',
      },
    });

    assert.equal(validRes.status, 200);
    const body = await validRes.json();
    assert.equal(body.ok, true);
    assert.equal(body.workspaceId, TARGET_WS);
    assert.equal(body.scheduler?.configured, true);
    assert.equal(body.concurrency?.lockScope, 'process_local');
    assert.equal(body.concurrency?.distributedLockActive, false);
    assert.match(body.concurrency?.limitationNotice, /Process-local in-memory mutex active/i);
    assert.equal(body.serverFirestore?.configured, false);
    assert.equal(body.serverFirestore?.status, 'AWAITING_SERVER_FIRESTORE_CREDENTIALS');
  });
});
