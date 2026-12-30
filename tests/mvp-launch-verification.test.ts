/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { enableInMemoryFirestoreTestStore, getInMemoryFirestoreTestStore } from '../src/lib/firebase';
import {
  calculateEmployeePayrollSlip,
  approvePayrollSlip,
  disbursePayrollPayment,
  reviewTaskExecution,
  parsePayrollSlipPayload,
} from '../src/services/payrollService';
import { calculateFinancialTruthStatement } from '../src/services/financialTruthService';
import {
  consolidateOwnerFinancials,
  executeInterUnitInventoryTransfer,
} from '../src/services/multiUnitService';
import {
  resolveEffectiveTaxRate,
  buildImmutableInvoiceTaxSnapshot,
} from '../src/services/configurableTaxService';
import type {
  TenantSecurityContext,
  Workspace,
  WorkspaceRecord,
} from '../src/types/domain';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runMvpLaunchVerificationSuite() {
  console.log('=== Starting Nexvora Nov 1 MVP Launch Verification Suite ===\n');

  const store = enableInMemoryFirestoreTestStore();
  store.clear();

  const ownerId = 'usr_launch_owner';
  const ws1 = 'ws_hq_main';
  const ws2 = 'ws_outlet_north';

  const ctxHq: TenantSecurityContext = {
    workspaceId: ws1,
    ownerId,
    actorUid: ownerId,
    actorName: 'Aarav Mehta (Founder)',
    actorEmail: 'aarav@enterprise.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const ctxOutlet: TenantSecurityContext = {
    ...ctxHq,
    workspaceId: ws2,
  };

  const hqWorkspace: Workspace = {
    workspaceId: ws1,
    ownerId,
    name: 'Metropolis HQ',
    slug: 'metropolis-hq',
    businessType: 'technology',
    tagline: 'Flagship Operations',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    taxId: '27AABCU9603R1ZM',
    contactEmail: 'aarav@enterprise.in',
    contactPhone: '+919876543210',
    address: 'Nariman Point, Mumbai',
    subscriptionStatus: 'active',
    planId: 'yuktara_annual_2889',
    monthlyPriceInr: 2889,
    trialDays: 20,
    trialStartsAtMs: Date.now() - 86400000,
    trialEndsAtMs: Date.now() + 86400000 * 300,
    currentPeriodEndsAtMs: Date.now() + 86400000 * 300,
    readOnlyMode: false,
    unitType: 'headquarters',
    locationCode: 'LOC-MUM-HQ',
  };

  const outletWorkspace: Workspace = {
    workspaceId: ws2,
    ownerId,
    name: 'North Hub Outlet',
    slug: 'north-hub-outlet',
    businessType: 'retail',
    tagline: 'Retail Spares & Distribution',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    taxId: '27AABCU9603R1ZM',
    contactEmail: 'north@enterprise.in',
    contactPhone: '+919876543211',
    address: 'Andheri East, Mumbai',
    subscriptionStatus: 'active',
    planId: 'yuktara_annual_2889',
    monthlyPriceInr: 2889,
    trialDays: 20,
    trialStartsAtMs: Date.now() - 86400000,
    trialEndsAtMs: Date.now() + 86400000 * 300,
    currentPeriodEndsAtMs: Date.now() + 86400000 * 300,
    readOnlyMode: false,
    parentWorkspaceId: ws1,
    unitType: 'outlet',
    locationCode: 'LOC-MUM-NORTH',
  };

  // Seed workspaces in store
  store.set(`workspaces/${ws1}`, hqWorkspace);
  store.set(`workspaces/${ws2}`, outletWorkspace);

  // =========================================================================
  // 1. P0 — Employee Work & Payroll Lifecycle
  // =========================================================================
  console.log('--- 1. P0: Employee Work & Payroll Lifecycle ---');

  const empRecord: WorkspaceRecord = {
    recordId: 'emp_lead_01',
    workspaceId: ws1,
    ownerId,
    module: 'employee',
    code: 'EMP-1001',
    title: 'Priya Sharma',
    subtitle: 'Senior Fullstack Engineer',
    status: 'Active',
    category: 'Engineering',
    priority: 'high',
    amount: 104000, // Monthly Base Pay (₹1,04,000 for 26 days = ₹4,000/day)
    taxAmount: 16000, // Monthly Allowances
    quantity: 20,
    minThreshold: 0,
    balance: 0,
    partyName: 'Priya Sharma',
    partyEmail: 'priya@enterprise.in',
    referenceCode: 'TECH-LEAD',
    dateIso: '2026-10-01',
    notes: 'Full-time core team',
  };
  store.set(`workspaces/${ws1}/records/${empRecord.recordId}`, empRecord);

  // Seed 20 days of Attendance records + 10 hours overtime for payPeriod 2026-10
  const attendanceRecords: WorkspaceRecord[] = [];
  for (let d = 1; d <= 20; d++) {
    const dayStr = String(d).padStart(2, '0');
    const att: WorkspaceRecord = {
      recordId: `att_emp_lead_01_202610${dayStr}`,
      workspaceId: ws1,
      ownerId,
      module: 'attendance',
      code: `ATT-1001-202610${dayStr}`,
      title: 'Attendance: Priya Sharma',
      subtitle: 'Present on 2026-10-' + dayStr,
      status: 'Present',
      category: 'Engineering',
      priority: 'low',
      amount: 8,
      taxAmount: d <= 5 ? 2 : 0, // 5 days with 2h OT = 10h total OT
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: 'Priya Sharma',
      partyEmail: 'priya@enterprise.in',
      referenceCode: empRecord.recordId,
      dateIso: `2026-10-${dayStr}`,
      notes: 'Logged attendance',
    };
    attendanceRecords.push(att);
    store.set(`workspaces/${ws1}/records/${att.recordId}`, att);
  }

  // 1a. Calculate Attendance-Linked Payroll Slip
  const allHqRecords = [empRecord, ...attendanceRecords];
  const slipId = await calculateEmployeePayrollSlip(
    ctxHq,
    empRecord,
    '2026-10',
    {
      workingDaysInPeriod: 26,
      statutoryDeductions: 5000, // Standard PF/PT deduction
    },
    allHqRecords
  );

  const generatedSlip = store.get(`workspaces/${ws1}/records/${slipId}`) as WorkspaceRecord;
  assert(Boolean(generatedSlip), 'Payroll slip generated in store');
  const parsedSlip = parsePayrollSlipPayload(generatedSlip)!;

  assert(parsedSlip.daysPresent === 20, 'Aggregated exactly 20 days present');
  assert(parsedSlip.overtimeHours === 10, 'Aggregated exactly 10 hours overtime');
  assert(parsedSlip.proratedBaseSalary === 80000, 'Prorated salary is ₹80,000 (20/26 of ₹1,04,000)');
  // Hourly rate = 104000 / (26*8) = 500. OT = 500 * 1.5 * 10 = 7,500
  assert(parsedSlip.overtimePay === 7500, 'Overtime pay calculated at statutory 1.5x rate (₹7,500)');
  assert(parsedSlip.grossEarnedSalary === 103500, 'Gross earned salary is ₹80,000 + ₹16,000 + ₹7,500 = ₹1,03,500');
  assert(parsedSlip.netPayableSalary === 98500, 'Net payable salary is Gross ₹1,03,500 - Deductions ₹5,000 = ₹98,500');
  assert(parsedSlip.status === 'Calculated', 'Initial payroll status is Calculated');
  assert(generatedSlip.balance === 0, 'Amount outstanding is 0 while in Calculated state');

  // 1b. Statutory Wage Protection: Verify salary cannot be reduced by profitability
  assert(
    Boolean(parsedSlip.salaryProtectedNotice?.includes('Statutory wage protection active')),
    'Wage protection active: earned salary cannot be reduced by AI or cash flow shortfall'
  );

  // 1c. Approve Payroll Slip
  await approvePayrollSlip(ctxHq, generatedSlip, 'Manager approved for monthly disbursement');
  const approvedSlip = store.get(`workspaces/${ws1}/records/${slipId}`) as WorkspaceRecord;
  const parsedApproved = parsePayrollSlipPayload(approvedSlip)!;
  assert(approvedSlip.status === 'Approved', 'Payroll transitioned to Approved');
  assert(approvedSlip.balance === 98500, 'Outstanding liability recorded as ₹98,500');
  assert(parsedApproved.approvedBy === ctxHq.actorName, 'Recorded approving manager identity');

  // 1d. Prevent Recalculating Approved Payroll
  let recalcCaught = false;
  try {
    await calculateEmployeePayrollSlip(ctxHq, empRecord, '2026-10', {}, [approvedSlip]);
  } catch (err: any) {
    recalcCaught = true;
    assert(err.code === 'VALIDATION_ERROR', 'Recalculation of approved payroll rejected');
  }
  assert(recalcCaught, 'Idempotency: Approved payroll slip cannot be silently overwritten');

  // 1e. Disburse Payroll Payment
  const jrnCode = await disbursePayrollPayment(ctxHq, approvedSlip, 'Corporate NEFT Treasury', [approvedSlip]);
  const paidSlip = store.get(`workspaces/${ws1}/records/${slipId}`) as WorkspaceRecord;
  const parsedPaid = parsePayrollSlipPayload(paidSlip)!;
  assert(paidSlip.status === 'Paid', 'Payroll slip marked Paid');
  assert(paidSlip.balance === 0, 'Outstanding liability cleared to 0 upon payment');
  assert(parsedPaid.amountPaid === 98500, 'Amount paid recorded as ₹98,500');

  // Verify posted journal entry
  let foundPayrollJournal = false;
  for (const [key, val] of store.entries()) {
    if (key.startsWith(`workspaces/${ws1}/records/`)) {
      const r = val as WorkspaceRecord;
      if (r.module === 'journal_entry' && r.code === jrnCode) {
        foundPayrollJournal = true;
        assert(r.amount === 98500, 'Payroll journal recorded for net ₹98,500');
        assert(r.title.includes('Payroll Settlement'), 'Journal title reflects payroll settlement');
      }
    }
  }
  assert(foundPayrollJournal, 'Double-entry payroll journal posted to 5100 Payroll / 1020 Operating Bank');

  // 1f. Task Review Workflow
  const taskRec: WorkspaceRecord = {
    recordId: 'tsk_infra_01',
    workspaceId: ws1,
    ownerId,
    module: 'task',
    code: 'TSK-9001',
    title: 'Migrate Redis Cache to Cluster',
    subtitle: 'Assigned to Priya Sharma',
    status: 'In Review / QA',
    category: 'Infrastructure',
    priority: 'high',
    amount: 16, // estimated
    taxAmount: 14, // actual logged
    quantity: 5,
    minThreshold: 0,
    balance: 0,
    partyName: 'Priya Sharma',
    partyEmail: 'priya@enterprise.in',
    referenceCode: 'PRJ-CLOUD',
    dateIso: '2026-10-28',
    notes: JSON.stringify({ completionEvidence: 'PR #142 merged, cluster green.' }),
  };
  store.set(`workspaces/${ws1}/records/${taskRec.recordId}`, taskRec);

  await reviewTaskExecution(ctxHq, taskRec, 'Approved', 'Verified cluster benchmark.');
  const reviewedTask = store.get(`workspaces/${ws1}/records/${taskRec.recordId}`) as WorkspaceRecord;
  assert(reviewedTask.status === 'Done', 'Task transitioned to Done upon manager approval');

  // =========================================================================
  // 2. P0 — Financial Truth & Integrity Separation
  // =========================================================================
  console.log('\n--- 2. P0: Financial Truth & Integrity Separation ---');

  // Seed sample financial records in HQ:
  // Paid Invoice: ₹1,18,000
  const invPaid: WorkspaceRecord = {
    recordId: 'inv_101',
    workspaceId: ws1,
    ownerId,
    module: 'invoice',
    code: 'INV-101',
    title: 'Software Consulting',
    subtitle: 'Paid client',
    status: 'Paid',
    category: 'GST Tax Invoice',
    priority: 'high',
    amount: 100000,
    taxAmount: 18000,
    quantity: 1,
    minThreshold: 0,
    balance: 0,
    partyName: 'Client Alpha',
    partyEmail: '',
    referenceCode: '',
    dateIso: '2026-10-15',
    notes: '',
  };

  // Unpaid Sent Invoice: ₹59,000 (Receivables)
  const invUnpaid: WorkspaceRecord = {
    recordId: 'inv_102',
    workspaceId: ws1,
    ownerId,
    module: 'invoice',
    code: 'INV-102',
    title: 'Q4 Support Retainer',
    subtitle: 'Sent client',
    status: 'Sent',
    category: 'GST Tax Invoice',
    priority: 'high',
    amount: 50000,
    taxAmount: 9000,
    quantity: 1,
    minThreshold: 0,
    balance: 59000,
    partyName: 'Client Beta',
    partyEmail: '',
    referenceCode: '',
    dateIso: '2026-10-20',
    notes: '',
  };

  // Paid Operating Expense: ₹12,000
  const expPaid: WorkspaceRecord = {
    recordId: 'exp_201',
    workspaceId: ws1,
    ownerId,
    module: 'expense',
    code: 'EXP-201',
    title: 'Cloud AWS Servers',
    subtitle: 'Settled bill',
    status: 'Paid & Settled',
    category: 'Hosting',
    priority: 'medium',
    amount: 10000,
    taxAmount: 2000,
    quantity: 1,
    minThreshold: 0,
    balance: 0,
    partyName: 'Amazon Web Services',
    partyEmail: '',
    referenceCode: '',
    dateIso: '2026-10-10',
    notes: '',
  };

  // Unpaid Vendor Bill: ₹25,000 (Accounts Payable liability)
  const vbUnpaid: WorkspaceRecord = {
    recordId: 'vb_301',
    workspaceId: ws1,
    ownerId,
    module: 'vendor_bill',
    code: 'VB-301',
    title: 'Security Audit Consultant',
    subtitle: 'Due net-30',
    status: 'Confirmed',
    category: 'Consulting',
    priority: 'high',
    amount: 25000,
    taxAmount: 0,
    quantity: 1,
    minThreshold: 0,
    balance: 25000,
    partyName: 'CyberGuard Inc',
    partyEmail: '',
    referenceCode: '',
    dateIso: '2026-10-18',
    notes: '',
  };

  // Seed another approved unpaid payroll slip for an intern: ₹20,000
  const approvedInternPayroll: WorkspaceRecord = {
    recordId: 'pay_intern_01_202610',
    workspaceId: ws1,
    ownerId,
    module: 'payroll_slip',
    code: 'PAY-INT-202610',
    title: 'Payroll: Intern Dev (2026-10)',
    subtitle: 'Due to worker',
    status: 'Approved',
    category: 'Engineering',
    priority: 'high',
    amount: 20000,
    taxAmount: 0,
    quantity: 26,
    minThreshold: 26,
    balance: 20000,
    partyName: 'Intern Dev',
    partyEmail: 'intern@enterprise.in',
    referenceCode: 'emp_intern_01',
    dateIso: '2026-10-27',
    notes: JSON.stringify({
      netPayableSalary: 20000,
      amountOutstanding: 20000,
      status: 'Approved',
    }),
  };

  const currentRecordsHq = [
    invPaid,
    invUnpaid,
    expPaid,
    vbUnpaid,
    paidSlip, // ₹98,500 paid payroll
    approvedInternPayroll, // ₹20,000 approved payroll due
  ];

  const stmt = calculateFinancialTruthStatement(currentRecordsHq, ws1, 'INR');

  // Realized Revenue vs Receivables
  assert(stmt.revenue.realizedRevenue === 118000, 'Realized revenue equals actual paid cash collected (₹1,18,000)');
  assert(stmt.revenue.accruedReceivables === 59000, 'Receivables equals outstanding unpaid invoices (₹59,000)');

  // Unpaid Vendor Bills must NOT be counted as cash outflows
  assert(stmt.operatingCosts.realizedDirectExpenses === 12000, 'Realized cash expenses only include paid vouchers (₹12,000)');
  assert(stmt.liabilities.accountsPayableBills === 25000, 'Unpaid vendor bill is an AP liability, not a cash outflow (₹25,000)');
  assert(stmt.liabilities.approvedPayrollDue === 20000, 'Approved unpaid payroll is recorded as liability (₹20,000)');
  assert(stmt.liabilities.totalCurrentLiabilities === 45000, 'Total liabilities = AP ₹25k + Payroll ₹20k = ₹45,000');

  // Treasury Cash Position: Real Inflows - Real Outflows
  // Inflows: 1,18,000. Outflows: 12,000 (Expense) + 98,500 (Paid Payroll) = 1,10,500
  assert(stmt.treasury.totalCashInflows === 118000, 'Total cash inflows = ₹1,18,000');
  assert(stmt.treasury.totalCashOutflows === 110500, 'Total cash outflows = ₹1,10,500');
  assert(stmt.treasury.netCashFlow === 7500, 'Net cash flow = ₹1,18,000 - ₹1,10,500 = +₹7,500');

  // Profit vs Cash Distinction
  assert(stmt.profitability.netRealizedOperatingProfit === 7500, 'Realized operating profit = +₹7,500');
  // Accrual profit: Net revenue (1,77,000) - (Expenses 12,000 + AP 25,000 + Total Payroll 1,18,500) = 1,77,000 - 1,55,500 = 21,500
  assert(stmt.profitability.accrualOperatingProfit === 21500, 'Accrual operating profit = +₹21,500');

  // =========================================================================
  // 3. P1 — Multi-Business / Multi-Location & Shared Inventory Transfers
  // =========================================================================
  console.log('\n--- 3. P1: Multi-Business / Multi-Location & Inter-Unit Transfers ---');

  // Seed product in HQ: 50 units @ ₹2,000
  const prodHq: WorkspaceRecord = {
    recordId: 'prod_gear_01',
    workspaceId: ws1,
    ownerId,
    module: 'product',
    code: 'SKU-GEAR-01',
    title: 'Industrial Bevel Gearbox',
    subtitle: 'WH-MAIN',
    status: 'Active',
    category: 'WH-MAIN',
    priority: 'high',
    amount: 3500,
    taxAmount: 2000, // Unit cost
    quantity: 50,
    minThreshold: 10,
    balance: 50,
    partyName: 'Supplier Tech',
    partyEmail: '',
    referenceCode: '',
    dateIso: '2026-10-01',
    notes: 'Primary gearbox stock',
  };
  store.set(`workspaces/${ws1}/records/${prodHq.recordId}`, prodHq);

  // Execute Inter-Unit Transfer: Transfer 15 units from HQ to North Hub Outlet
  const transferResult = await executeInterUnitInventoryTransfer(
    ctxHq,
    ws1,
    ws2,
    'SKU-GEAR-01',
    15,
    2000,
    [hqWorkspace, outletWorkspace],
    [...currentRecordsHq, prodHq],
    'Rebalancing stock for North Hub counter demand.'
  );

  const updatedSourceProd = store.get(`workspaces/${ws1}/records/${prodHq.recordId}`) as WorkspaceRecord;
  assert(updatedSourceProd.quantity === 35, 'Source HQ product stock reduced from 50 to 35 units');

  // Verify destination product in Outlet workspace
  let targetProductReceived = false;
  let targetProductStock = 0;
  for (const [key, val] of store.entries()) {
    if (key.startsWith(`workspaces/${ws2}/records/`)) {
      const r = val as WorkspaceRecord;
      if (r.module === 'product' && r.code === 'SKU-GEAR-01') {
        targetProductReceived = true;
        targetProductStock = r.quantity;
      }
    }
  }
  assert(targetProductReceived && targetProductStock === 15, 'Target outlet product received exactly 15 units');
  assert(transferResult.sourceMovCode.startsWith('MOV-XFER-OUT-'), 'Source transfer movement created with MOV-XFER-OUT');
  assert(transferResult.targetMovCode.startsWith('MOV-XFER-IN-'), 'Target receipt movement created with MOV-XFER-IN');

  // Multi-Unit Consolidated Financial Reporting
  const consolidated = consolidateOwnerFinancials(
    [hqWorkspace, outletWorkspace],
    [...currentRecordsHq, prodHq],
    ownerId
  );
  assert(consolidated.totalUnitsCount === 2, 'Consolidated report includes exactly 2 units owned by founder');
  assert(consolidated.unitBreakdown.length === 2, 'Unit breakdown provides separated reports for each unit');
  assert(consolidated.consolidatedTotals.realizedRevenue === 118000, 'Consolidated realized revenue aggregated accurately');

  // =========================================================================
  // 4. P1 — Configurable Effective-Dated Tax Engine
  // =========================================================================
  console.log('\n--- 4. P1: Configurable Effective-Dated Tax Engine ---');

  // 4a. Tech services SAC 9983 on 2026-10-27
  const taxTech = resolveEffectiveTaxRate('9983', 'Cloud Software', '2026-10-27', {
    taxableAmount: 100000,
    supplierStateCode: '27',
    customerStateCode: '27',
  });
  assert(taxTech.ratePct === 18, 'SAC 9983 resolved to 18% GST');
  assert(taxTech.appliedGstBreakdown.isInterState === false, 'Intra-state transaction detected (CGST 9% + SGST 9%)');
  assert(taxTech.appliedGstBreakdown.cgstAmount === 9000, 'CGST amount is ₹9,000');
  assert(taxTech.appliedGstBreakdown.sgstAmount === 9000, 'SGST amount is ₹9,000');
  assert(taxTech.isReviewRequired === false, 'Statutory standard classification verified without review flag');

  // 4b. Inter-State IGST check
  const taxInterState = resolveEffectiveTaxRate('8483', 'Gearboxes', '2026-10-27', {
    taxableAmount: 50000,
    supplierStateCode: '27', // Maharashtra
    customerStateCode: '29', // Karnataka
  });
  assert(taxInterState.appliedGstBreakdown.isInterState === true, 'Inter-state transaction detected');
  assert(taxInterState.appliedGstBreakdown.igstAmount === 9000, 'IGST amount is ₹9,000 (18% full rate)');
  assert(taxInterState.appliedGstBreakdown.cgstAmount === 0, 'No CGST on inter-state supply');

  // 4c. Unclassified item flagging
  const taxUnclassified = resolveEffectiveTaxRate('999999', 'Cryptic Exotic Hardware', '2026-10-27', {
    taxableAmount: 10000,
  });
  assert(taxUnclassified.isReviewRequired === true, 'Unclassified HSN/SAC marked with isReviewRequired = true');
  assert(Boolean(taxUnclassified.reviewReason), 'Explicit review reason provided for CA review');

  // 4d. Immutable Tax Snapshotting for Invoices
  const invoiceTaxSnapshot = buildImmutableInvoiceTaxSnapshot(100000, taxTech);
  assert(invoiceTaxSnapshot.appliedRuleId === 'gst_sac_9983_2017', 'Snapshot captures exact statutory rule ID');
  assert(invoiceTaxSnapshot.cgstAmount === 9000 && invoiceTaxSnapshot.sgstAmount === 9000, 'Snapshot captures exact statutory breakdown');

  console.log('\n[ALL PASS] Nexvora Nov 1 MVP Launch Verification Suite Passed Successfully.');
}

runMvpLaunchVerificationSuite()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] MVP Launch Verification Suite Failed:', err);
    process.exit(1);
  });
