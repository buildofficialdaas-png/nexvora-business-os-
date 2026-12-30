/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { enableInMemoryFirestoreTestStore, doc, db } from '../src/lib/firebase.ts';
import { analyzeInventoryIntegrity } from '../src/services/inventoryIntegrityService.ts';
import {
  createAttendanceRecord,
  executePosCheckout,
  receivePurchaseOrderWithGrnAndBill,
  calculateRevenueComparison,
} from '../src/services/erpService.ts';
import {
  isIsoDatePast,
  calculateBusinessHealthMetrics,
} from '../src/services/businessHealthService.ts';
import {
  setServerAuthTestOverrides,
  verifyFirebaseIdToken,
  resolveTrustedWorkspaceContext,
} from '../src/security/serverAuth.ts';
import type { TenantSecurityContext, WorkspaceRecord } from '../src/types/domain.ts';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runAuditPrioritiesTestSuite() {
  console.log('=== Starting Nexvora Audit Priorities Verification Suite ===\n');

  // Enable in-memory Firestore test harness for isolated deterministic tests
  const store = enableInMemoryFirestoreTestStore();

  const ws1 = 'ws_audit_tenant_1';
  const ws2 = 'ws_audit_tenant_2';
  const owner1 = 'usr_owner_1';
  const staff1 = 'usr_staff_1';

  const ctx1: TenantSecurityContext = {
    workspaceId: ws1,
    ownerId: owner1,
    actorUid: owner1,
    actorName: 'Alice Owner',
    actorEmail: 'alice@tenant1.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const ctx2: TenantSecurityContext = {
    workspaceId: ws2,
    ownerId: 'usr_owner_2',
    actorUid: 'usr_owner_2',
    actorName: 'Bob Owner',
    actorEmail: 'bob@tenant2.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  // =========================================================================
  // PRIORITY 1: Inventory Integrity Audit
  // =========================================================================
  console.log('--- Priority 1: Inventory Integrity & Ledger Correlation ---');

  const prodA: WorkspaceRecord = {
    recordId: 'prod_sku_101',
    workspaceId: ws1,
    ownerId: owner1,
    module: 'product',
    code: 'SKU-101',
    title: 'Precision Gearbox A',
    subtitle: 'WH-MAIN',
    status: 'Active',
    category: 'WH-MAIN',
    priority: 'high',
    amount: 5000,
    taxAmount: 3000,
    quantity: 20,
    minThreshold: 5,
    balance: 20,
    partyName: 'Supplier Inc',
    partyEmail: 'supply@inc.com',
    referenceCode: 'LOT-101',
    dateIso: '2026-10-27',
    notes: 'Primary gear SKU',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Seed product in store
  store.set(`workspaces/${ws1}/records/${prodA.recordId}`, prodA);

  // Execute POS checkout
  await executePosCheckout(ctx1, prodA, 2, 'Customer Alpha', 'UPI', [prodA]);

  // Read updated product from store
  const prodAfterPos = store.get(`workspaces/${ws1}/records/${prodA.recordId}`) as WorkspaceRecord;
  assert(prodAfterPos.quantity === 18, 'POS checkout deducted stock from 20 to 18');

  // Verify stock_movement record created with referenceCode = 'SKU-101'
  let foundPosMov = false;
  let allRecords: WorkspaceRecord[] = [];
  for (const [key, val] of store.entries()) {
    if (key.startsWith(`workspaces/${ws1}/records/`)) {
      const r = val as WorkspaceRecord;
      allRecords.push(r);
      if (r.module === 'stock_movement' && r.referenceCode === 'SKU-101') {
        foundPosMov = true;
        assert(r.quantity === 2, 'Stock movement quantity recorded as 2');
        assert(r.status === 'Stock Out (-)', 'Stock movement status is Stock Out (-)');
      }
    }
  }
  assert(foundPosMov, 'POS stock movement contains exact product referenceCode SKU-101');

  // Run analyzeInventoryIntegrity for tenant 1
  const report1 = analyzeInventoryIntegrity(allRecords, ws1);
  assert(report1.totalDiscrepanciesFound === 0, 'No inventory discrepancies found when ledger matches actual stock');

  // Multi-tenant inventory isolation test
  const prodTenant2: WorkspaceRecord = { ...prodA, recordId: 'prod_sku_101_t2', workspaceId: ws2, quantity: 50 };
  store.set(`workspaces/${ws2}/records/${prodTenant2.recordId}`, prodTenant2);

  const crossTenantReport = analyzeInventoryIntegrity(allRecords, ws2);
  assert(crossTenantReport.totalProductsAudited === 0, 'Tenant 2 audit ignores Tenant 1 records when workspaceId filtered');


  // =========================================================================
  // PRIORITY 2: HR Attendance Transaction Atomicity & Idempotency
  // =========================================================================
  console.log('\n--- Priority 2: HR Attendance Atomicity & Concurrency Protection ---');

  const employeeRecord: WorkspaceRecord = {
    recordId: 'emp_dev_501',
    workspaceId: ws1,
    ownerId: owner1,
    module: 'employee',
    code: 'EMP-501',
    title: 'Rajesh Kumar',
    subtitle: 'Senior Engineer',
    status: 'Active',
    category: 'Engineering',
    priority: 'high',
    amount: 120000,
    taxAmount: 0,
    quantity: 15, // Days present
    minThreshold: 0,
    balance: 0,
    partyName: 'Rajesh Kumar',
    partyEmail: 'rajesh@company.in',
    referenceCode: 'ENG-LEAD',
    dateIso: '2026-10-27',
    notes: 'Full-time employee',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  store.set(`workspaces/${ws1}/records/${employeeRecord.recordId}`, employeeRecord);

  // Log attendance for employee
  const attId1 = await createAttendanceRecord(ctx1, employeeRecord, 'Present', 8, [employeeRecord]);
  assert(attId1.startsWith('att_emp_dev_501_'), 'Attendance ID uses deterministic format att_empId_YYYYMMDD');

  const empAfterAtt = store.get(`workspaces/${ws1}/records/${employeeRecord.recordId}`) as WorkspaceRecord;
  assert(empAfterAtt.quantity === 16, 'Atomic transaction incremented days present from 15 to 16');

  // Attempt duplicate attendance logging for same date
  let duplicateCaught = false;
  try {
    await createAttendanceRecord(ctx1, employeeRecord, 'Present', 8, [employeeRecord, empAfterAtt]);
  } catch (err: any) {
    duplicateCaught = true;
    assert(err.code === 'VALIDATION_ERROR', 'Duplicate attendance attempt rejected with VALIDATION_ERROR');
  }
  assert(duplicateCaught, 'Transaction prevented duplicate attendance logging on same day');

  // Attempt cross-workspace attendance logging
  let crossWsAttendanceCaught = false;
  try {
    await createAttendanceRecord(ctx2, employeeRecord, 'Present', 8, []);
  } catch (err: any) {
    crossWsAttendanceCaught = true;
    assert(err.code === 'TENANT_ISOLATION_VIOLATION', 'Cross-workspace attendance attempt rejected with TENANT_ISOLATION_VIOLATION');
  }
  assert(crossWsAttendanceCaught, 'Cross-tenant attendance attempt strictly blocked');


  // =========================================================================
  // PRIORITY 3: Business Health Center & Date Timezone Safety
  // =========================================================================
  console.log('\n--- Priority 3: Business Health Center & Date Boundaries ---');

  const todayStr = new Date().toISOString().slice(0, 10);
  const isTodayPast = isIsoDatePast(todayStr);
  assert(isTodayPast === false, 'isIsoDatePast for current calendar date returns false (no same-day false overdue)');

  // Uninitialized workspace health check
  const emptyHealth = calculateBusinessHealthMetrics([], ws1);
  assert(emptyHealth.healthStatus === 'uninitialized', 'Empty workspace returns healthStatus = uninitialized');
  assert(emptyHealth.healthTone === 'amber', 'Empty workspace returns healthTone = amber (not false emerald)');
  assert(emptyHealth.healthScore === 0, 'Empty workspace health score is 0 / uninitialized');

  // Revenue comparison rollover check
  const inv1: WorkspaceRecord = {
    recordId: 'inv_oct_1',
    workspaceId: ws1,
    ownerId: owner1,
    module: 'invoice',
    code: 'INV-101',
    title: 'October Sale',
    subtitle: '',
    status: 'Paid',
    category: 'GST',
    priority: 'high',
    amount: 10000,
    taxAmount: 1800,
    quantity: 1,
    minThreshold: 0,
    balance: 0,
    partyName: 'Alpha Corp',
    partyEmail: '',
    referenceCode: '',
    dateIso: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`,
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const revComp = calculateRevenueComparison([inv1], ws1);
  assert(revComp.currentMonthRevenue === 11800, 'Revenue comparison accurately computes current month revenue');


  // =========================================================================
  // PRIORITY 4: Security Middleware & Role Verification
  // =========================================================================
  console.log('\n--- Priority 4: Server Auth & Role Verification ---');

  setServerAuthTestOverrides(
    async (token: string) => {
      if (token === 'token_owner_1') return { uid: owner1, email: 'alice@tenant1.in', emailVerified: true };
      return null;
    },
    async (uid: string, workspaceId: string) => {
      if (uid === owner1 && workspaceId === ws1) {
        return { role: 'owner', ownerId: owner1, isReadOnly: false };
      }
      return null;
    }
  );

  const authUser = await verifyFirebaseIdToken('token_owner_1');
  assert(authUser.uid === owner1, 'Token verification returns verified UID');

  const trustedCtx = await resolveTrustedWorkspaceContext(owner1, ws1);
  assert(trustedCtx.actorRole === 'owner', 'Resolved trusted context has role owner');

  let crossAccessBlocked = false;
  try {
    await resolveTrustedWorkspaceContext(owner1, ws2);
  } catch (err: any) {
    crossAccessBlocked = true;
    assert(err.code === 'TENANT_ISOLATION_VIOLATION', 'Cross-workspace context resolution rejected');
  }
  assert(crossAccessBlocked, 'Cross-tenant access blocked by security primitives');

  console.log('\n[ALL PASS] Nexvora Audit Priorities Verification Suite Passed Successfully.');
}

runAuditPrioritiesTestSuite()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] Audit Priorities Test Suite Failed:', err);
    process.exit(1);
  });
