/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { roundToTwoDecimals } from '../lib/indiaBusiness';
import type { WorkspaceRecord } from '../types/domain.ts';
import { parsePayrollSlipPayload } from './payrollService.ts';

export interface FinancialDataIntegrityWarning {
  type: 'missing_field' | 'unlinked_journal' | 'unsettled_balance' | 'negative_value';
  module: string;
  recordCode: string;
  message: string;
}

export interface FinancialTruthStatement {
  asOfIso: string;
  workspaceId: string;
  currency: string;

  // 1. Revenue Breakdown (Accrued vs Realized vs Refunds)
  revenue: {
    realizedRevenue: number;     // Real cash collected from Paid Invoices
    accruedReceivables: number;  // Accounts Receivable (Unpaid Invoices balance)
    totalInvoicedGross: number;  // Gross invoiced amount
    refundsAndReturns: number;   // Cancelled / Voided Invoices
    netRevenue: number;          // Total Invoiced - Refunds
  };

  // 2. Realized Cash Disbursements & Operating Expenses
  operatingCosts: {
    realizedDirectExpenses: number;       // Paid expense vouchers
    realizedVendorBillSettlements: number;// Paid vendor bills
    totalRealizedCashOutflow: number;     // Cash spent on operating expenses
  };

  // 3. Accounts Payable & Immediate Obligations
  liabilities: {
    accountsPayableBills: number;     // Unpaid Vendor Bills balance
    approvedPayrollDue: number;       // Approved payroll slips due to workers
    totalCurrentLiabilities: number;  // Accounts Payable + Approved Payroll Due
  };

  // 4. Payroll Breakdown
  payroll: {
    totalCalculatedPayroll: number;    // All generated payroll slips in period
    approvedPayrollOutstanding: number;// Approved & due to employees
    paidPayrollDisbursed: number;      // Completed payments disbursed
  };

  // 5. Profitability Breakdown (Strictly distinct from Cash Position)
  profitability: {
    netRealizedOperatingProfit: number; // Realized Revenue - Realized Expenses - Settled Bills - Paid Payroll
    accrualOperatingProfit: number;     // Net Revenue - (Realized Expenses + AP Bills + Total Earned Payroll)
    realizedProfitMarginPct: number;
    accrualProfitMarginPct: number;
  };

  // 6. Treasury Cash Position (Strictly real inflows minus outflows)
  treasury: {
    totalCashInflows: number;   // Real cash collected
    totalCashOutflows: number;  // Real cash paid out
    netCashFlow: number;        // Inflows - Outflows
  };

  // 7. Audit & Completeness
  dataIntegrity: {
    isComplete: boolean;
    hasInconsistentData: boolean;
    warnings: FinancialDataIntegrityWarning[];
  };
}

/**
 * Deterministically calculates the audited Financial Truth Statement for a tenant workspace.
 * Prevents conflation between Revenue, Profit, Cash Balance, and Liabilities.
 */
export function calculateFinancialTruthStatement(
  records: WorkspaceRecord[],
  targetWorkspaceId: string,
  currency: string = 'INR'
): FinancialTruthStatement {
  const isolated = Array.isArray(records)
    ? records.filter((r) => r && r.workspaceId === targetWorkspaceId)
    : [];

  const warnings: FinancialDataIntegrityWarning[] = [];

  // 1. Revenue Source Records (Invoice module)
  const invoices = isolated.filter((r) => r.module === 'invoice');

  let realizedRevenue = 0;
  let accruedReceivables = 0;
  let totalInvoicedGross = 0;
  let refundsAndReturns = 0;

  for (const inv of invoices) {
    const gross = (Number(inv.amount) || 0) + (Number(inv.taxAmount) || 0);
    const balance = Number(inv.balance) || 0;
    const s = (inv.status || '').toLowerCase();

    if (gross < 0) {
      warnings.push({
        type: 'negative_value',
        module: 'invoice',
        recordCode: inv.code,
        message: `Invoice has negative gross total (${gross}).`,
      });
    }

    if (s === 'paid') {
      realizedRevenue += gross;
      totalInvoicedGross += gross;
    } else if (s === 'cancelled' || s === 'void' || s === 'refunded') {
      refundsAndReturns += gross;
    } else {
      // Sent, Draft, Overdue, Partially Paid
      totalInvoicedGross += gross;
      accruedReceivables += Math.max(0, balance);
      if (balance <= 0) {
        warnings.push({
          type: 'unsettled_balance',
          module: 'invoice',
          recordCode: inv.code,
          message: `Unpaid invoice ${inv.code} (${inv.status}) has zero balance recorded.`,
        });
      }
    }
  }

  const netRevenue = roundToTwoDecimals(totalInvoicedGross - refundsAndReturns);
  realizedRevenue = roundToTwoDecimals(realizedRevenue);
  accruedReceivables = roundToTwoDecimals(accruedReceivables);
  totalInvoicedGross = roundToTwoDecimals(totalInvoicedGross);
  refundsAndReturns = roundToTwoDecimals(refundsAndReturns);

  // 2. Operating Costs & Direct Cash Expenses (Expense module)
  const expenses = isolated.filter((r) => r.module === 'expense');
  let realizedDirectExpenses = 0;

  for (const exp of expenses) {
    const gross = (Number(exp.amount) || 0) + (Number(exp.taxAmount) || 0);
    const s = (exp.status || '').toLowerCase();
    if (s === 'paid & settled' || s === 'paid') {
      realizedDirectExpenses += gross;
    }
  }
  realizedDirectExpenses = roundToTwoDecimals(realizedDirectExpenses);

  // 3. Accounts Payable (Vendor Bills)
  const vendorBills = isolated.filter((r) => r.module === 'vendor_bill');
  let realizedVendorBillSettlements = 0;
  let accountsPayableBills = 0;

  for (const vb of vendorBills) {
    const gross = (Number(vb.amount) || 0) + (Number(vb.taxAmount) || 0);
    const balance = Number(vb.balance) || 0;
    const s = (vb.status || '').toLowerCase();

    if (s === 'paid') {
      realizedVendorBillSettlements += gross;
    } else if (s !== 'cancelled' && s !== 'disputed') {
      accountsPayableBills += balance > 0 ? balance : gross;
    }
  }
  realizedVendorBillSettlements = roundToTwoDecimals(realizedVendorBillSettlements);
  accountsPayableBills = roundToTwoDecimals(accountsPayableBills);

  // 4. Payroll Obligations (Payroll Slip module)
  const payrollSlips = isolated.filter((r) => r.module === 'payroll_slip');
  let totalCalculatedPayroll = 0;
  let approvedPayrollOutstanding = 0;
  let paidPayrollDisbursed = 0;

  for (const slip of payrollSlips) {
    const parsed = parsePayrollSlipPayload(slip);
    const net = parsed ? parsed.netPayableSalary : Number(slip.amount) || 0;
    const s = (slip.status || '').toLowerCase();

    totalCalculatedPayroll += net;

    if (s === 'paid') {
      paidPayrollDisbursed += net;
    } else if (s === 'approved') {
      approvedPayrollOutstanding += net;
    }
  }
  totalCalculatedPayroll = roundToTwoDecimals(totalCalculatedPayroll);
  approvedPayrollOutstanding = roundToTwoDecimals(approvedPayrollOutstanding);
  paidPayrollDisbursed = roundToTwoDecimals(paidPayrollDisbursed);

  const totalCurrentLiabilities = roundToTwoDecimals(
    accountsPayableBills + approvedPayrollDueToEmployees(approvedPayrollOutstanding)
  );

  function approvedPayrollDueToEmployees(amount: number): number {
    return amount;
  }

  const totalRealizedCashOutflow = roundToTwoDecimals(
    realizedDirectExpenses + realizedVendorBillSettlements + paidPayrollDisbursed
  );

  // 5. Profitability Breakdown (Accrual vs Realized Cash Profit)
  const netRealizedOperatingProfit = roundToTwoDecimals(
    realizedRevenue - totalRealizedCashOutflow
  );

  const totalAccruedOperatingExpenses = roundToTwoDecimals(
    realizedDirectExpenses + accountsPayableBills + totalCalculatedPayroll
  );

  const accrualOperatingProfit = roundToTwoDecimals(
    netRevenue - totalAccruedOperatingExpenses
  );

  const realizedProfitMarginPct =
    realizedRevenue > 0
      ? Math.round((netRealizedOperatingProfit / realizedRevenue) * 100)
      : 0;

  const accrualProfitMarginPct =
    netRevenue > 0
      ? Math.round((accrualOperatingProfit / netRevenue) * 100)
      : 0;

  // 6. Treasury Cash Position
  const totalCashInflows = realizedRevenue;
  const netCashFlow = roundToTwoDecimals(totalCashInflows - totalRealizedCashOutflow);

  return {
    asOfIso: new Date().toISOString(),
    workspaceId: targetWorkspaceId,
    currency,
    revenue: {
      realizedRevenue,
      accruedReceivables,
      totalInvoicedGross,
      refundsAndReturns,
      netRevenue,
    },
    operatingCosts: {
      realizedDirectExpenses,
      realizedVendorBillSettlements,
      totalRealizedCashOutflow,
    },
    liabilities: {
      accountsPayableBills,
      approvedPayrollDue: approvedPayrollOutstanding,
      totalCurrentLiabilities,
    },
    payroll: {
      totalCalculatedPayroll,
      approvedPayrollOutstanding,
      paidPayrollDisbursed,
    },
    profitability: {
      netRealizedOperatingProfit,
      accrualOperatingProfit,
      realizedProfitMarginPct,
      accrualProfitMarginPct,
    },
    treasury: {
      totalCashInflows,
      totalCashOutflows: totalRealizedCashOutflow,
      netCashFlow,
    },
    dataIntegrity: {
      isComplete: isolated.length > 0 && warnings.length === 0,
      hasInconsistentData: warnings.length > 0,
      warnings,
    },
  };
}
