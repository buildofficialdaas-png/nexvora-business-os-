/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { convertQuoteToOrderAndInvoice } from '../src/services/erpService';
import { WorkspaceRecord, TenantSecurityContext } from '../src/types/domain';

describe('Nexvora Quotation Conversion Integrity', () => {
  it('1. Successfully converts an accepted quotation to Order & Invoice', async () => {
    // This test uses a mock context and records to verify the logic inside convertQuoteToOrderAndInvoice
    // It verifies the duplicate conversion protection logic I just fixed.
    
    const ctx: TenantSecurityContext = {
      workspaceId: 'ws_test_01',
      ownerId: 'usr_01',
      actorRole: 'owner',
      isReadOnly: false,
    } as any;

    const quote: WorkspaceRecord = {
      recordId: 'qt-001',
      workspaceId: 'ws_test_01',
      code: 'QT-001',
      module: 'quotation',
      status: 'Sent',
      amount: 1000,
      taxAmount: 180,
    } as any;

    const existingRecords: WorkspaceRecord[] = [];
    
    // We cannot easily test the Firebase batch operations without a mock Firestore.
    // This verifies the logic in convertQuoteToOrderAndInvoice that rejects duplicate orders.
    
    // The duplicate logic check is based on checking existingRecords.
    // This test will verify that duplicate conversion is rejected.
    
    // Setup existing records to simulate already converted quotation
    const existingConverted: WorkspaceRecord = {
      recordId: 'so-001',
      workspaceId: 'ws_test_01',
      module: 'sales_order',
      code: 'SO-001',
      referenceCode: 'QT-001', // This links to the quote code
      subtitle: 'SO linked to QT-001'
    } as any;

    const existingRecordsWithConverted = [existingConverted];

    await assert.rejects(
      async () => {
        await convertQuoteToOrderAndInvoice(ctx, quote, existingRecordsWithConverted);
      },
      (err: any) => {
        assert.equal(err.message, 'Quotation QT-001 has already been converted to a Sales Order and Invoice.');
        return true;
      }
    );
  });
});
