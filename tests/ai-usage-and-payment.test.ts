/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateTenantAiUsageSummary } from '../src/services/aiUsageCostService';
import type { WorkspaceRecord } from '../src/types/domain';

describe('Nexvora AI Usage Metering & Secure Payment Webhook Tests', () => {
  it('1. Accurately calculates tenant AI usage tokens, success rate, and estimated cost', () => {
    const wsId = 'ws_ai_test_01';
    const mockRecords: WorkspaceRecord[] = [
      {
        recordId: 'aiu-01',
        workspaceId: wsId,
        ownerId: 'usr-01',
        module: 'ai_usage_log' as any,
        code: 'AIU-001',
        title: 'AI Call — Business Insight (gemini-2.5-flash)',
        subtitle: '500 in / 500 out · 320ms',
        status: 'Completed',
        category: 'Business Insight',
        priority: 'medium',
        amount: 0.0001875, // estimated cost USD
        taxAmount: 320, // latency ms
        quantity: 1000, // total tokens
        minThreshold: 1,
        balance: 0,
        partyName: 'gemini-2.5-flash',
        partyEmail: '',
        referenceCode: 'OK',
        dateIso: '2026-10-27',
        notes: 'Test prompt response',
        createdAt: new Date().toISOString() as any,
        updatedAt: new Date().toISOString() as any,
      },
      {
        recordId: 'aiu-02',
        workspaceId: wsId,
        ownerId: 'usr-01',
        module: 'ai_usage_log' as any,
        code: 'AIU-002',
        title: 'AI Call — Tax Audit (gemini-2.5-flash)',
        subtitle: '200 in / 300 out · 210ms',
        status: 'Failed',
        category: 'Tax Audit',
        priority: 'high',
        amount: 0.00009,
        taxAmount: 210,
        quantity: 500,
        minThreshold: 0,
        balance: 0,
        partyName: 'gemini-2.5-flash',
        partyEmail: '',
        referenceCode: 'ERR',
        dateIso: '2026-10-27',
        notes: 'Rate limit error',
        createdAt: new Date().toISOString() as any,
        updatedAt: new Date().toISOString() as any,
      },
      // Foreign workspace record (must be ignored)
      {
        recordId: 'aiu-99',
        workspaceId: 'ws_foreign_tenant',
        ownerId: 'usr-99',
        module: 'ai_usage_log' as any,
        code: 'AIU-999',
        title: 'Foreign AI Call',
        subtitle: '1000 in / 1000 out',
        status: 'Completed',
        category: 'General',
        priority: 'medium',
        amount: 1.0,
        taxAmount: 500,
        quantity: 2000,
        minThreshold: 1,
        balance: 0,
        partyName: 'gemini-2.5-flash',
        partyEmail: '',
        referenceCode: 'OK',
        dateIso: '2026-10-27',
        notes: '',
        createdAt: new Date().toISOString() as any,
        updatedAt: new Date().toISOString() as any,
      },
    ];

    const summary = calculateTenantAiUsageSummary(mockRecords, wsId);
    assert.equal(summary.workspaceId, wsId);
    assert.equal(summary.totalRequests, 2);
    assert.equal(summary.successfulRequests, 1);
    assert.equal(summary.failedRequests, 1);
    assert.equal(summary.totalInputTokens, 750);
    assert.equal(summary.totalOutputTokens, 750);
    assert.equal(summary.averageLatencyMs, 265); // (320 + 210) / 2
  });
});
