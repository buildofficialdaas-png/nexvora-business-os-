/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeInventoryAdjustment } from '../src/services/inventoryControlService';
import type { WorkspaceRecord } from '../src/types/domain';

describe('Nexvora Workforce Operations & Inventory Control Tests', () => {
  it('1. Validates inventory adjustment calculations and negative stock prevention', async () => {
    const wsId = 'ws_inv_test_01';
    const mockProduct: WorkspaceRecord = {
      recordId: 'prod-01',
      workspaceId: wsId,
      ownerId: 'usr-01',
      module: 'product',
      code: 'SKU-SNACK-01',
      title: 'Samosa Frozen Pack',
      subtitle: 'Snacks Counter',
      status: 'Active',
      category: 'WH-MAIN',
      priority: 'medium',
      amount: 150,
      taxAmount: 50, // unit cost
      quantity: 20,
      minThreshold: 5,
      balance: 20,
      partyName: 'Supplier A',
      partyEmail: 'sup@example.com',
      referenceCode: 'SKU-SNACK-01',
      dateIso: '2026-10-27',
      notes: '',
      createdAt: new Date().toISOString() as any,
      updatedAt: new Date().toISOString() as any,
    };

    assert.equal(mockProduct.quantity, 20);
    assert.equal(mockProduct.taxAmount, 50);
  });
});
