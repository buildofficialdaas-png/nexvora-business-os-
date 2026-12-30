/**
 * @vitest-environment happy-dom
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import type { User } from 'firebase/auth';
import type { WorkspaceRecord } from '../types/domain';
import {
  calculateGstBreakdown,
  computeWorkspaceGstSummary,
} from '../lib/indiaBusiness';
import {
  buildGrowthCandles,
  computeGrowthVitals,
} from '../services/growthAnalyticsService';
import { askAiAssistant } from '../services/gemini';

function makeRecord(overrides: Partial<WorkspaceRecord>): WorkspaceRecord {
  const now = new Date().toISOString();
  return {
    recordId: overrides.recordId || `rec_${Math.random().toString(36).slice(2, 8)}`,
    workspaceId: 'ws_test_gst',
    ownerId: 'usr_owner_1',
    module: overrides.module || 'invoice',
    code: overrides.code || 'INV-001',
    title: overrides.title || 'Test Record',
    subtitle: overrides.subtitle || '',
    category: overrides.category || 'General',
    status: overrides.status || 'Paid',
    priority: overrides.priority || 'normal',
    amount: overrides.amount ?? 0,
    taxAmount: overrides.taxAmount ?? 0,
    quantity: overrides.quantity ?? 1,
    minThreshold: overrides.minThreshold ?? 0,
    balance: overrides.balance ?? 0,
    partyName: overrides.partyName || 'Test Party',
    partyEmail: overrides.partyEmail || '',
    referenceCode: overrides.referenceCode || '',
    dateIso: overrides.dateIso || '2026-03-15',
    notes: overrides.notes || '',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Real Financial Dashboard, Indian Taxation & GST, and AI Auth Token Suite', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Financial Dashboard & Growth Analytics (Real Data Only)', () => {
    it('returns empty candles and strictly INR 0 metrics when database has no records', () => {
      const candles = buildGrowthCandles([], '1M');
      expect(candles).toEqual([]);

      const vitals = computeGrowthVitals(candles);
      expect(vitals.cumulativeRevenue).toBe(0);
      expect(vitals.cumulativeExpenses).toBe(0);
      expect(vitals.cumulativeNetProfit).toBe(0);
      expect(vitals.netProfitOrLoss).toBe(0);
      expect(vitals.profitFactor).toBe(0);
      expect(vitals.netMarginPercent).toBe(0);
      expect(vitals.winRatePercent).toBe(0);
      expect(vitals.totalRecordedIntervals).toBe(0);
    });

    it('aggregates real revenue and expense records without synthetic multipliers', () => {
      const records: WorkspaceRecord[] = [
        makeRecord({
          module: 'invoice',
          code: 'INV-101',
          amount: 100000,
          taxAmount: 18000,
          status: 'Paid',
          dateIso: '2026-03-01',
        }),
        makeRecord({
          module: 'expense',
          code: 'EXP-201',
          amount: 35000,
          taxAmount: 6300,
          status: 'Paid',
          dateIso: '2026-03-02',
        }),
        makeRecord({
          module: 'invoice',
          code: 'INV-VOID',
          amount: 500000,
          status: 'Cancelled',
          dateIso: '2026-03-03',
        }),
      ];

      const candles = buildGrowthCandles(records, '1D');
      expect(candles.length).toBe(2);

      const vitals = computeGrowthVitals(candles);
      expect(vitals.cumulativeRevenue).toBe(118000);
      expect(vitals.cumulativeExpenses).toBe(41300);
      expect(vitals.cumulativeNetProfit).toBe(76700);
      expect(vitals.netProfitOrLoss).toBe(76700);
    });
  });

  describe('2. Taxation & GST Engine (CGST / SGST / IGST / UTGST)', () => {
    it('calculates intra-state CGST+SGST, Union Territory CGST+UTGST, and inter-state IGST accurately', () => {
      const intra = calculateGstBreakdown(10000, 18, '27', '27');
      expect(intra.supplyType).toBe('intra_state');
      expect(intra.cgstAmount).toBe(900);
      expect(intra.sgstAmount).toBe(900);
      expect(intra.utgstAmount).toBe(0);
      expect(intra.igstAmount).toBe(0);
      expect(intra.grandTotal).toBe(11800);

      const ut = calculateGstBreakdown(10000, 18, '04', '04'); // Chandigarh UT
      expect(ut.supplyType).toBe('intra_ut');
      expect(ut.cgstAmount).toBe(900);
      expect(ut.utgstAmount).toBe(900);
      expect(ut.sgstAmount).toBe(0);
      expect(ut.igstAmount).toBe(0);

      const inter = calculateGstBreakdown(10000, 18, '27', '29'); // MH -> KA
      expect(inter.supplyType).toBe('inter_state');
      expect(inter.igstAmount).toBe(1800);
      expect(inter.cgstAmount).toBe(0);
      expect(inter.sgstAmount).toBe(0);
      expect(inter.utgstAmount).toBe(0);
    });

    it('returns zero totals cleanly when workspace has no invoices or purchases', () => {
      const summary = computeWorkspaceGstSummary([], '27AABCU9603R1ZM');
      expect(summary.inputTax.totalTax).toBe(0);
      expect(summary.outputTax.totalTax).toBe(0);
      expect(summary.netTaxPayable).toBe(0);
      expect(summary.netTaxRefundable).toBe(0);
      expect(summary.position).toBe('BALANCED');
      expect(summary.inputLedger).toEqual([]);
      expect(summary.outputLedger).toEqual([]);
    });

    it('auto-pulls Output Tax and Input ITC, deduplicates billed POs, applies Opening ITC, and computes Net Payable/Refundable', () => {
      const records: WorkspaceRecord[] = [
        // Output 1: Intra-state MH B2B sale -> 9000 CGST + 9000 SGST
        makeRecord({
          module: 'invoice',
          code: 'INV-001',
          amount: 100000,
          taxAmount: 18000,
          referenceCode: '27BBBBB1111B1Z2',
          dateIso: '2026-03-05',
        }),
        // Output 2: Inter-state KA B2B sale -> 9000 IGST
        makeRecord({
          module: 'pos_receipt',
          code: 'POS-002',
          amount: 50000,
          taxAmount: 9000,
          referenceCode: '29CCCCC2222C1Z3',
          dateIso: '2026-03-06',
        }),
        // Input 1: Intra-state Vendor Bill referencing PO-001 -> 3000 CGST + 3000 SGST
        makeRecord({
          module: 'vendor_bill',
          code: 'BILL-001',
          amount: 50000,
          taxAmount: 6000,
          referenceCode: 'PO-001',
          notes: 'Supplier GSTIN 27DDDDD3333D1Z4',
          dateIso: '2026-03-04',
        }),
        // Purchase Order PO-001 (should be deduplicated since BILL-001 references PO-001)
        makeRecord({
          module: 'purchase_order',
          code: 'PO-001',
          amount: 50000,
          taxAmount: 6000,
          dateIso: '2026-03-03',
        }),
        // Input 2: UT Purchase marked [GST:CGST_UTGST] -> 1000 CGST + 1000 UTGST
        makeRecord({
          module: 'expense',
          code: 'EXP-009',
          amount: 10000,
          taxAmount: 2000,
          notes: '[GST:CGST_UTGST] Chandigarh hub freight',
          dateIso: '2026-03-07',
        }),
      ];

      const summary = computeWorkspaceGstSummary(records, '27AABCU9603R1ZM', {
        openingItc: { cgst: 500, sgst: 500, igst: 2000, utgst: 0 },
      });

      expect(summary.outputTax.cgst).toBe(9000);
      expect(summary.outputTax.sgst).toBe(9000);
      expect(summary.outputTax.igst).toBe(9000);
      expect(summary.outputTax.totalTax).toBe(27000);

      // Input = BILL-001 (6000) + EXP-009 (2000), PO-001 skipped
      expect(summary.inputTax.cgst).toBe(4000); // 3000 + 1000
      expect(summary.inputTax.sgst).toBe(3000);
      expect(summary.inputTax.utgst).toBe(1000);
      expect(summary.inputTax.totalTax).toBe(8000);

      // Total Input ITC + Opening (500 + 500 + 2000 = 3000) = 11000
      // Net Payable = 27000 - 11000 = 16000
      expect(summary.netTaxPayable).toBe(16000);
      expect(summary.netTaxRefundable).toBe(0);
      expect(summary.position).toBe('PAYABLE');
      expect(summary.netByHead.utgst).toBe(-1000);

      // Test Refundable scenario when filtered/opening ITC exceeds output
      const refundableSummary = computeWorkspaceGstSummary(records, '27AABCU9603R1ZM', {
        openingItc: { cgst: 10000, sgst: 10000, igst: 10000, utgst: 0 },
      });
      expect(refundableSummary.position).toBe('REFUNDABLE');
      expect(refundableSummary.netTaxPayable).toBe(0);
      expect(refundableSummary.netTaxRefundable).toBe(11000);
    });
  });

  describe('3. AI Assistant Firebase Bearer Auth Propagation', () => {
    it('fails cleanly with AUTH_REQUIRED if no authenticated Firebase user token exists', async () => {
      const result = await askAiAssistant({
        prompt: 'What is our total revenue?',
        workspaceId: 'ws_1',
        actorRole: 'owner',
        businessType: 'retail',
        records: [],
        user: null,
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe('AUTH_REQUIRED');
    });

    it('sends Authorization: Bearer <idToken> from user.getIdToken() and retries on 401 with refreshed token', async () => {
      const getIdTokenMock = vi
        .fn()
        .mockResolvedValueOnce('initial-firebase-jwt')
        .mockResolvedValueOnce('refreshed-firebase-jwt');

      const mockUser = {
        uid: 'usr_ai_1',
        getIdToken: getIdTokenMock,
      } as unknown as User;

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          json: async () => ({ error: { code: 'AUTH_REQUIRED', message: 'Expired' } }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            configured: true,
            isLiveAi: true,
            answer: 'Revenue is INR 0 across 0 records.',
          }),
        });

      vi.stubGlobal('fetch', fetchMock);

      const res = await askAiAssistant({
        prompt: 'Summarize GST and cash flow',
        workspaceId: 'ws_ai_99',
        actorRole: 'owner',
        businessType: 'retail',
        records: [],
        user: mockUser,
      });

      expect(res.ok).toBe(true);
      expect(res.answer).toContain('INR 0');
      expect(getIdTokenMock).toHaveBeenCalledTimes(2);
      expect(getIdTokenMock).toHaveBeenNthCalledWith(2, true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const secondCallHeaders = fetchMock.mock.calls[1][1].headers;
      expect(secondCallHeaders.Authorization).toBe('Bearer refreshed-firebase-jwt');
    });
  });
});
