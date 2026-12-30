/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGstBreakdown,
  formatInr,
  formatIndianDate,
  generateWhatsAppPaymentReminder,
  validateGstin,
  validateIndianInvoiceNumber,
} from '../src/lib/indiaBusiness';

describe('Nexvora Indian Statutory Business Compliance Tests', () => {
  it('1. Validates 15-character statutory GSTIN syntax and extracts PAN & State Code', () => {
    // Valid Maharashtra GSTIN (27)
    const validGstin = '27AABCU9603R1ZM';
    const res = validateGstin(validGstin);
    assert.equal(res.isValid, true);
    assert.equal(res.stateCode, '27');
    assert.equal(res.stateName, 'Maharashtra');
    assert.equal(res.pan, 'AABCU9603R');

    // Invalid length GSTIN
    const invalidShort = '27AABCU9603R';
    assert.equal(validateGstin(invalidShort).isValid, false);
  });

  it('2. Correctly splits intra-state (CGST+SGST) vs inter-state (IGST) tax amounts', () => {
    // Intra-state (Maharashtra 27 to Maharashtra 27 @ 18% on ₹1,00,000)
    const intra = calculateGstBreakdown(100000, 18, '27', '27');
    assert.equal(intra.isInterState, false);
    assert.equal(intra.cgstRate, 9);
    assert.equal(intra.cgstAmount, 9000);
    assert.equal(intra.sgstRate, 9);
    assert.equal(intra.sgstAmount, 9000);
    assert.equal(intra.igstAmount, 0);
    assert.equal(intra.grandTotal, 118000);

    // Inter-state (Maharashtra 27 to Delhi 07 @ 18% on ₹1,00,000)
    const inter = calculateGstBreakdown(100000, 18, '27', '07');
    assert.equal(inter.isInterState, true);
    assert.equal(inter.igstRate, 18);
    assert.equal(inter.igstAmount, 18000);
    assert.equal(inter.cgstAmount, 0);
    assert.equal(inter.sgstAmount, 0);
    assert.equal(inter.grandTotal, 118000);
  });

  it('3. Formats currency according to standard Indian Rupee notation (Lakhs & Crores)', () => {
    assert.equal(formatInr(100000, { showPaise: false }), '₹1,00,000');
    assert.equal(formatInr(10000000, { showPaise: false }), '₹1,00,00,000');
  });

  it('4. Enforces CGST Rule 46 invoice number length and format constraints', () => {
    assert.equal(validateIndianInvoiceNumber('INV-2026-001').isValid, true);
    assert.equal(validateIndianInvoiceNumber('INV/2026/001').isValid, true);
    // Over 16 characters
    assert.equal(validateIndianInvoiceNumber('INV-2026-LONG-000192').isValid, false);
  });

  it('5. Generates valid WhatsApp 1-Click collection reminder links for overdue GST invoices', () => {
    const reminder = generateWhatsAppPaymentReminder({
      customerName: 'Acme Traders',
      customerPhone: '9876543210',
      invoiceCode: 'INV-2026-042',
      amountDue: 35400,
      dueDateIso: '2026-10-15',
      businessName: 'Gupta Sweets & Retail',
      upiId: 'gupta@upi',
    });

    assert.ok(reminder.whatsappUrl.includes('919876543210'));
    assert.ok(reminder.text.includes('INV-2026-042'));
    assert.ok(reminder.text.includes('₹35,400.00'));
    assert.ok(reminder.text.includes('gupta@upi'));
  });
});
