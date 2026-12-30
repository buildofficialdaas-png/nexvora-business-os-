/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateStrategicInsights } from '../src/services/businessIntelligenceService';
import { runBusinessGrowthAdvisor } from '../src/services/businessGrowthAdvisor';
import { 
  enableInMemoryFirestoreTestStore, 
  getInMemoryFirestoreTestStore 
} from '../src/lib/firebase';
import type { 
  TenantSecurityContext, 
  WorkspaceRecord 
} from '../src/types/domain';
import { setProjectMemoryTestMode } from '../src/services/projectMemoryService';

describe('Business Growth Advisor & BI V2 Suite', () => {
  const wsId = 'ws_growth_test_01';
  const ownerId = 'usr_growth_owner';
  
  const ctx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId: ownerId,
    actorUid: ownerId,
    actorName: 'Test Owner',
    actorEmail: 'owner@test.com',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
    setProjectMemoryTestMode(true);
  });

  it('1. Generates deterministic insights for stalled cash flow (AR)', async () => {
    const records: WorkspaceRecord[] = [
      {
        recordId: 'inv_1',
        workspaceId: wsId,
        ownerId: ownerId,
        module: 'invoice',
        code: 'INV-101',
        title: 'Outstanding Client Bill',
        status: 'Overdue',
        amount: 50000,
        taxAmount: 0,
        balance: 50000,
        dateIso: '2023-01-01',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any
    ];

    const insights = generateStrategicInsights(records, wsId);
    const arInsight = insights.find(i => i.category === 'cashflow');
    
    assert.ok(arInsight, 'Should find a cashflow insight');
    assert.strictEqual(arInsight.severity, 'high');
    assert.ok(arInsight.summary.includes('₹50,000'), 'Summary should mention overdue amount');
  });

  it('2. Detects inventory depletion risks', async () => {
    const records: WorkspaceRecord[] = [
      {
        recordId: 'prod_1',
        workspaceId: wsId,
        ownerId: ownerId,
        module: 'product',
        code: 'SKU-001',
        title: 'Samosa Large',
        status: 'Out of Stock',
        quantity: 0,
        minThreshold: 10,
        amount: 20,
        taxAmount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
      { recordId: 'prod_2', workspaceId: wsId, ownerId, module: 'product', code: 'SKU-002', title: 'P1', quantity: 0, minThreshold: 5, status: 'Active', createdAt: new Date(), updatedAt: new Date() } as any,
      { recordId: 'prod_3', workspaceId: wsId, ownerId, module: 'product', code: 'SKU-003', title: 'P2', quantity: 0, minThreshold: 5, status: 'Active', createdAt: new Date(), updatedAt: new Date() } as any,
      { recordId: 'prod_4', workspaceId: wsId, ownerId, module: 'product', code: 'SKU-004', title: 'P3', quantity: 0, minThreshold: 5, status: 'Active', createdAt: new Date(), updatedAt: new Date() } as any,
    ];

    const insights = generateStrategicInsights(records, wsId);
    const invInsight = insights.find(i => i.category === 'inventory');
    
    assert.ok(invInsight, 'Should find an inventory insight');
    assert.strictEqual(invInsight.severity, 'high');
  });

  it('3. Identifies CRM lead conversion risks', async () => {
    const records: WorkspaceRecord[] = [
      {
        recordId: 'lead_1',
        workspaceId: wsId,
        ownerId: ownerId,
        module: 'lead',
        code: 'LEAD-77',
        title: 'Big Corporate Event',
        status: 'Qualified',
        amount: 0,
        taxAmount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
      {
        recordId: 'lead_2',
        workspaceId: wsId,
        ownerId: ownerId,
        module: 'lead',
        code: 'LEAD-88',
        title: 'Wedding Party',
        status: 'New Inquiry',
        amount: 0,
        taxAmount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
      {
        recordId: 'lead_3',
        workspaceId: wsId,
        ownerId: ownerId,
        module: 'lead',
        code: 'LEAD-99',
        title: 'Birthday',
        status: 'New Inquiry',
        amount: 0,
        taxAmount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any
    ];

    const insights = generateStrategicInsights(records, wsId);
    const crmInsight = insights.find(i => i.recommendedActionKey === 'schedule_followups');
    
    assert.ok(crmInsight, 'Should find a CRM conversion insight');
    assert.ok(crmInsight.summary.includes('3 active leads'), 'Summary should mention lead count');
  });
});
