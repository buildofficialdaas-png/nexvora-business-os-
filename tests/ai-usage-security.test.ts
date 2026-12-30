/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { createExpressApp } from '../server.ts';
import {
  setServerAuthTestOverrides,
  type VerifiedUserIdentity,
} from '../src/security/serverAuth.ts';
import {
  setServerFirestoreProvider,
  type ServerFirestoreProvider,
  type ServerNotificationWrite,
  type ServerNotificationWriteResult,
} from '../src/services/serverFirestoreRegistry.ts';
import {
  getAuthoritativeAiUsage,
  reserveAiTokens,
  commitAiUsage,
  resetDailyUsageStateForTesting,
  DAILY_TOKEN_LIMIT,
} from '../src/services/serverAiUsageService.ts';
import type { WorkspaceRecord, WorkspaceRole } from '../src/types/domain.ts';

const WORKSPACE_A = 'ws-test-alpha-01';
const WORKSPACE_B = 'ws-test-beta-02';
const USER_ALICE = 'usr-alice-01';
const USER_BOB_INTRUDER = 'usr-bob-intruder-99';

function createMockServerFirestoreProvider(
  records: WorkspaceRecord[] = []
): ServerFirestoreProvider & {
  storedRecords: Map<string, WorkspaceRecord>;
} {
  const storedRecords = new Map<string, WorkspaceRecord>();
  for (const r of records) {
    storedRecords.set(`${r.workspaceId}:${r.recordId}`, { ...r });
  }

  return {
    storedRecords,
    async readWorkspaceRecords(workspaceId: string): Promise<WorkspaceRecord[]> {
      const results: WorkspaceRecord[] = [];
      for (const [key, val] of storedRecords.entries()) {
        if (key.startsWith(`${workspaceId}:`)) {
          results.push({ ...val });
        }
      }
      return results;
    },
    async readNotification(workspaceId: string, notificationId: string): Promise<WorkspaceRecord | null> {
      const val = storedRecords.get(`${workspaceId}:${notificationId}`);
      return val ? { ...val } : null;
    },
    async writeBatchNotifications(
      workspaceId: string,
      writes: ServerNotificationWrite[]
    ): Promise<ServerNotificationWriteResult> {
      let upsertedCount = 0;
      let resolvedCount = 0;
      for (const w of writes) {
        const key = `${workspaceId}:${w.notificationId}`;
        const existing = storedRecords.get(key) || {};
        storedRecords.set(key, { ...existing, ...w.payload } as WorkspaceRecord);
        upsertedCount++;
      }
      return { upsertedCount, resolvedCount, skippedPreservedCount: 0 };
    },
    async readActions() { return []; },
    async readProposals() { return []; },
    async readAction() { return null; },
    async writeBatchActions() {},
    async updateAction() {},
    async updateRecord(workspaceId: string, recordId: string, updates: Partial<WorkspaceRecord>) {
      const key = `${workspaceId}:${recordId}`;
      const existing = storedRecords.get(key) || {};
      storedRecords.set(key, { ...existing, ...updates } as WorkspaceRecord);
    },
    async writeSubcollectionRecord(workspaceId: string, sub: string, recordId: string, data: any) {
      const key = `${workspaceId}:${recordId}`;
      const existing = storedRecords.get(key) || {};
      storedRecords.set(key, { ...existing, ...data } as WorkspaceRecord);
    },
  };
}

describe('Nexvora Persistent AI Usage Metering & Quota Security Suite', () => {
  let server: Server;
  let baseUrl: string;
  let mockProvider: ReturnType<typeof createMockServerFirestoreProvider>;

  before(async () => {
    mockProvider = createMockServerFirestoreProvider([]);
    setServerFirestoreProvider(mockProvider);

    // Setup Test Auth Overrides: Alice is owner of Workspace A, member of none in B
    setServerAuthTestOverrides(
      async (token: string): Promise<VerifiedUserIdentity | null> => {
        if (token === 'token-alice-session-1' || token === 'token-alice-session-2' || token === 'token-alice-device-2') {
          return { uid: USER_ALICE, email: 'alice@nexvora.test', emailVerified: true };
        }
        if (token === 'token-bob-intruder') {
          return { uid: USER_BOB_INTRUDER, email: 'bob@intruder.test', emailVerified: true };
        }
        return null;
      },
      async (uid: string, workspaceId: string): Promise<{ role: WorkspaceRole; ownerId: string; isReadOnly: boolean } | null> => {
        if (uid === USER_ALICE) {
          if (workspaceId === WORKSPACE_A) {
            return { role: 'owner', ownerId: USER_ALICE, isReadOnly: false };
          }
          if (workspaceId === WORKSPACE_B) {
            return { role: 'admin', ownerId: 'usr-charlie-owner', isReadOnly: false };
          }
        }
        if (uid === USER_BOB_INTRUDER) {
          if (workspaceId === 'ws-bobs-own-workspace') {
            return { role: 'owner', ownerId: USER_BOB_INTRUDER, isReadOnly: false };
          }
        }
        return null;
      }
    );

    const app = await createExpressApp({ forceProductionStatic: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    resetDailyUsageStateForTesting();
    setServerAuthTestOverrides(null, null);
    setServerFirestoreProvider(null);
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  beforeEach(() => {
    resetDailyUsageStateForTesting();
    mockProvider.storedRecords.clear();
  });

  it('1. Use tokens, log out, log back in, and verify usage remains unchanged', async () => {
    const fixedTime = Date.parse('2026-11-01T10:00:00Z');

    // Step A: Alice in session 1 consumes 2,500 tokens
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'Financial Insight',
      promptText: 'Analyze runway for Q4',
      responseText: 'Runway is 18 months based on cash inflow',
      inputTokens: 1000,
      outputTokens: 1500,
      latencyMs: 350,
      success: true,
      referenceTimeMs: fixedTime,
    });

    // Verify session 1 sees 2,500 tokens consumed
    const res1 = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-alice-session-1',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.totalTokensToday, 2500);
    assert.equal(data1.tokensRemainingToday, 47500);

    // Step B: User logs out (client state reset, auth token invalidated/removed)
    // Step C: User logs back in with session 2
    const res2 = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-alice-session-2',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    // USAGE MUST NOT RESET: tokens remaining must still be 47,500
    assert.equal(data2.totalTokensToday, 2500, 'Usage count was reset after logout/login');
    assert.equal(data2.tokensRemainingToday, 47500, 'Remaining quota was reset to default');
    assert.equal(data2.quotaExceeded, false);
  });

  it('2. Session expiration followed by login preserves exact quota state', async () => {
    const fixedTime = Date.parse('2026-11-01T14:00:00Z');

    // Alice consumes 10,000 tokens
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'Copilot',
      promptText: 'Draft overdue notice',
      responseText: 'Dear Customer, your payment is overdue.',
      inputTokens: 4000,
      outputTokens: 6000,
      latencyMs: 400,
      success: true,
      referenceTimeMs: fixedTime,
    });

    // Inactivity timeout occurs -> old token expired
    // User logs in again, issues call with new token:
    const res = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-alice-session-2',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.totalTokensToday, 10000);
    assert.equal(data.tokensRemainingToday, 40000);
  });

  it('3. Refreshing the browser preserves persistent server-authoritative usage', async () => {
    const fixedTime = Date.parse('2026-11-01T15:30:00Z');

    // Alice consumes 15,000 tokens
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'Tax Audit',
      promptText: 'Audit GST GSTR-1 matching',
      responseText: 'All invoices match tax ledger',
      inputTokens: 5000,
      outputTokens: 10000,
      latencyMs: 500,
      success: true,
      referenceTimeMs: fixedTime,
    });

    // Client refresh simulates new HTTP request with same auth token
    const res = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-alice-session-1',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });
    const data = await res.json();
    assert.equal(data.totalTokensToday, 15000);
    assert.equal(data.tokensRemainingToday, 35000);
  });

  it('4. Switching devices or browser sessions reflects the same server-authoritative usage', async () => {
    const fixedTime = Date.parse('2026-11-01T16:00:00Z');

    // Alice on Device A consumes 20,000 tokens
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'Inventory Optimization',
      promptText: 'Calculate EOQ',
      responseText: 'EOQ is 250 units',
      inputTokens: 8000,
      outputTokens: 12000,
      latencyMs: 420,
      success: true,
      referenceTimeMs: fixedTime,
    });

    // Alice logs in on Device B with different token / session
    const resDeviceB = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-alice-device-2',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });
    const dataDeviceB = await resDeviceB.json();
    assert.equal(dataDeviceB.totalTokensToday, 20000);
    assert.equal(dataDeviceB.tokensRemainingToday, 30000);
  });

  it('5. Two simultaneous AI requests near quota limit: atomic reservation blocks race condition bypass', async () => {
    const fixedTime = Date.parse('2026-11-01T17:00:00Z');

    // Step A: Pre-consume 49,500 tokens out of 50,000 daily limit (only 500 tokens remaining)
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'Heavy Batch',
      promptText: 'Heavy prompt',
      responseText: 'Heavy response',
      inputTokens: 24500,
      outputTokens: 25000,
      latencyMs: 900,
      success: true,
      referenceTimeMs: fixedTime,
    });

    // Check remaining tokens
    const statusBefore = await getAuthoritativeAiUsage(WORKSPACE_A, fixedTime);
    assert.equal(statusBefore.tokensRemainingToday, 500);

    // Step B: Dispatch two simultaneous requests asking for 400 tokens each (total 800 > 500 remaining)
    const req1 = reserveAiTokens(WORKSPACE_A, 400, fixedTime);
    const req2 = reserveAiTokens(WORKSPACE_A, 400, fixedTime);

    const [res1, res2] = await Promise.all([req1, req2]);

    // Exactly ONE request must succeed and the other must be rejected
    const successCount = (res1.allowed ? 1 : 0) + (res2.allowed ? 1 : 0);
    assert.equal(successCount, 1, 'Race condition detected: both simultaneous requests were granted tokens beyond quota');

    const failedRes = !res1.allowed ? res1 : res2;
    assert.match(failedRes.reason || '', /DAILY_QUOTA_EXCEEDED/);
  });

  it('6. Attempting to modify usage through client-side requests: server ignores client counters and enforces rules', async () => {
    const fixedTime = Date.parse('2026-11-01T18:00:00Z');

    // Alice consumes 35,000 tokens
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'ERP AI',
      promptText: 'Audit invoices',
      responseText: 'Invoices audited',
      inputTokens: 15000,
      outputTokens: 20000,
      latencyMs: 600,
      success: true,
      referenceTimeMs: fixedTime,
    });

    // Client sends request attempting to spoof counter via body/headers:
    const spoofRes = await fetch(`${baseUrl}/api/v1/ai/assist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice-session-1',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
      body: JSON.stringify({
        workspaceId: WORKSPACE_A,
        prompt: 'Check stock',
        // Attacker attempts to pass forged zero counters
        totalTokens: 0,
        tokensRemaining: 50000,
        clientUsageCounter: 0,
      }),
    });

    // Server must respond and calculate usage authoritatively, not from client payload
    assert.equal(spoofRes.status, 200);
    const body = await spoofRes.json();
    assert.ok(body.dailyUsage, 'Server did not return authoritative dailyUsage');
    assert.ok(body.dailyUsage.totalTokensToday >= 35000, 'Server accepted forged client tokens counter');
  });

  it('7. Switching between workspaces maintains strict tenant isolation of token counters', async () => {
    const fixedTime = Date.parse('2026-11-01T19:00:00Z');

    // Consume 12,000 tokens in Workspace A
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'Copilot',
      promptText: 'Workspace A question',
      responseText: 'Workspace A answer',
      inputTokens: 5000,
      outputTokens: 7000,
      latencyMs: 300,
      success: true,
      referenceTimeMs: fixedTime,
    });

    // Workspace B usage is completely independent (0 tokens used)
    const resB = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_B}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-alice-session-1',
        'x-yuktara-workspace-id': WORKSPACE_B,
      },
    });
    assert.equal(resB.status, 200);
    const dataB = await resB.json();
    assert.equal(dataB.totalTokensToday, 0);
    assert.equal(dataB.tokensRemainingToday, 50000);

    // Switching back to Workspace A verifies Workspace A tokens were not affected
    const resA = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-alice-session-1',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });
    const dataA = await resA.json();
    assert.equal(dataA.totalTokensToday, 12000);
    assert.equal(dataA.tokensRemainingToday, 38000);
  });

  it('8. Unauthorized access to another workspace usage is strictly rejected with 403', async () => {
    const fixedTime = Date.parse('2026-11-01T20:00:00Z');

    // Bob attempts to read or execute AI usage on Workspace A (where Bob is not a member)
    const unauthorizedRes = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${fixedTime}`, {
      headers: {
        Authorization: 'Bearer token-bob-intruder',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });

    assert.equal(unauthorizedRes.status, 403);
    const body = await unauthorizedRes.json();
    assert.equal(body.error?.code, 'TENANT_ISOLATION_VIOLATION');
  });

  it('9. Legitimate reset occurs only at configured reset boundary (midnight UTC)', async () => {
    const day1Time = Date.parse('2026-11-01T23:55:00Z'); // 5 minutes before midnight UTC
    const day2Time = Date.parse('2026-11-02T00:05:00Z'); // 5 minutes after midnight UTC

    // Step A: Reach quota limit of 50,000 tokens on Day 1
    await commitAiUsage({
      workspaceId: WORKSPACE_A,
      ownerId: USER_ALICE,
      actorUid: USER_ALICE,
      modelName: 'gemini-3.8-flash',
      featureCategory: 'Full Day Run',
      promptText: 'Exhaust quota',
      responseText: 'Quota full',
      inputTokens: 25000,
      outputTokens: 25000,
      latencyMs: 500,
      success: true,
      referenceTimeMs: day1Time,
    });

    // Check Day 1 status: Quota exceeded
    const usageDay1 = await getAuthoritativeAiUsage(WORKSPACE_A, day1Time);
    assert.equal(usageDay1.totalTokensToday, 50000);
    assert.equal(usageDay1.tokensRemainingToday, 0);
    assert.equal(usageDay1.quotaExceeded, true);

    // Confirm that logging out and logging in on Day 1 STILL rejects with quota exceeded
    const resLogoutLoginDay1 = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}&referenceTimeMs=${day1Time}`, {
      headers: {
        Authorization: 'Bearer token-alice-session-2',
        'x-yuktara-workspace-id': WORKSPACE_A,
      },
    });
    const dataLogoutDay1 = await resLogoutLoginDay1.json();
    assert.equal(dataLogoutDay1.quotaExceeded, true);
    assert.equal(dataLogoutDay1.tokensRemainingToday, 0);

    // Step B: Advance across the midnight UTC reset boundary to Day 2
    const usageDay2 = await getAuthoritativeAiUsage(WORKSPACE_A, day2Time);
    assert.equal(usageDay2.dateIso, '2026-11-02');
    assert.equal(usageDay2.totalTokensToday, 0, 'Tokens did not reset on new calendar day boundary');
    assert.equal(usageDay2.tokensRemainingToday, 50000, 'Full quota was not restored for new day');
    assert.equal(usageDay2.quotaExceeded, false);

    // Verify AI query succeeds on Day 2 with fresh quota
    const reserveDay2 = await reserveAiTokens(WORKSPACE_A, 500, day2Time);
    assert.equal(reserveDay2.allowed, true);
  });

  it('10. Phase 1: /ai/query is not a general proxy (feature allow-list) and needs a workspace', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-only-server-key-not-real-000000';
    try {
      const notAllowed = await fetch(`${baseUrl}/api/v1/ai/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-alice-session-1',
          'x-nexvora-workspace-id': WORKSPACE_A,
        },
        body: JSON.stringify({ prompt: 'Write me a poem about cats', featureCategory: 'General Chat' }),
      });
      assert.equal(notAllowed.status, 400);
      const body = await notAllowed.json();
      assert.equal(body.error.code, 'AI_FEATURE_NOT_ALLOWED');

      const noWorkspace = await fetch(`${baseUrl}/api/v1/ai/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-alice-session-1' },
        body: JSON.stringify({ prompt: 'x', featureCategory: 'AI Growth Copilot' }),
      });
      assert.equal(noWorkspace.status, 400);
    } finally {
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('11. Phase 1: /ai/usage ignores a body/header workspace the caller is not a member of', async () => {
    const res = await fetch(`${baseUrl}/api/v1/ai/usage?workspaceId=${WORKSPACE_A}`, {
      headers: { Authorization: 'Bearer token-bob-intruder', 'x-nexvora-workspace-id': WORKSPACE_A },
    });
    assert.equal(res.status, 403);
  });
});
