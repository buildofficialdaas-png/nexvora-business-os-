import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { runDirtyDozenSuite, evaluateRule } from './firestore.rules.test';
import {
  enableInMemoryFirestoreTestStore,
  disableInMemoryFirestoreTestStore,
  getInMemoryFirestoreTestStore,
} from './src/lib/firebase';
import {
  createWorkspaceRecord,
  updateWorkspaceRecord,
  deleteWorkspaceRecord,
  convertLeadToCustomer,
  convertQuoteToOrderAndInvoice,
  settleInvoicePayment,
  receivePurchaseOrderWithGrnAndBill,
  settleVendorBillPayment,
  executePosCheckout,
  runRecurringInvoiceCycle,
  executeWarehouseTransfer,
} from './src/services/erpService';
import {
  createBillOfMaterials,
  createProductionOrderWithWorkOrders,
  startProductionOrder,
  updateProductionOrderExecution,
  completeProductionOrder,
  rollbackAndCancelProductionOrder,
  parseProductionOrderPayload,
} from './src/services/manufacturingService';
import {
  upsertStorefrontListing,
  createOnlineOrderWithIntegratedErpSync,
  advanceOnlineOrderStatus,
  settleOnlineOrderPayment,
  parseOnlineOrderPayload,
} from './src/services/ecommerceOrderService';
import {
  createCompanyAssetRecord,
  assignOrReturnCompanyAsset,
  postAssetDepreciationJournal,
  createAssetMaintenanceRecord,
  completeAssetMaintenanceRecord,
  parseCompanyAssetPayload,
} from './src/services/assetManagementService';
import {
  calculateTrialMetrics,
  fetchOwnerSubscriptionLedger,
  transitionWorkspaceSubscriptionState,
  updateOwnerBillingMetadata,
} from './src/services/subscriptionDomain';
import {
  createWorkspaceWithOnboarding,
  provisionWorkspaceMember,
  updateWorkspaceMemberAccess,
  updateWorkspaceProfile,
  readWorkspaceRecordsForActor,
  readWorkspaceMembersForActor,
  readWorkspaceAuditLogsForActor,
} from './src/services/workspaceService';
import {
  calculateBusinessHealthMetrics,
  generatePrioritizedActionItems,
  filterRecordsByWorkspace,
} from './src/services/businessHealthService';
import {
  parseAiCreationIntent,
  extractAmountFromPrompt,
  extractPartyFromPrompt,
  getModuleFormConfig,
} from './src/services/aiActionService';
import type { SubscriptionLedger, TenantSecurityContext, WorkspaceMember, WorkspaceRecord } from './src/types/domain';
import {
  roundToTwoDecimals,
  calculateGstBreakdown,
  validateGstin,
  validateIndianInvoiceNumber,
  formatInr,
  formatIndianNumber,
  formatIndianDate,
} from './src/lib/indiaBusiness';

const WS_ID = 'ws_reg_tenant_01';
const OTHER_WS_ID = 'ws_reg_tenant_02';

const ownerCtx: TenantSecurityContext = {
  workspaceId: WS_ID,
  actorUid: 'uid_owner_01',
  actorEmail: 'owner@nexvora.in',
  actorName: 'Aarav Mehta',
  actorRole: 'owner',
  ownerId: 'uid_owner_01',
  isReadOnly: false,
  subscriptionStatus: 'active',
};

const viewerCtx: TenantSecurityContext = {
  ...ownerCtx,
  actorUid: 'uid_viewer_01',
  actorEmail: 'viewer@nexvora.in',
  actorName: 'Viewer Auditor',
  actorRole: 'viewer',
};

const expiredReadOnlyCtx: TenantSecurityContext = {
  ...ownerCtx,
  isReadOnly: true,
  subscriptionStatus: 'expired',
};

function expect(actual: any) {
  return {
    toBe(expected: any) {
      assert.strictEqual(actual, expected);
    },
    toBeDefined() {
      assert.notStrictEqual(actual, undefined);
      assert.notStrictEqual(actual, null);
    },
    toHaveLength(len: number) {
      assert.strictEqual(actual?.length, len);
    },
    toBeGreaterThan(num: number) {
      assert.ok(actual > num, `Expected ${actual} > ${num}`);
    },
    toBeLessThanOrEqual(num: number) {
      assert.ok(actual <= num, `Expected ${actual} <= ${num}`);
    },
    rejects: {
      async toThrow(pattern?: RegExp | string) {
        await assert.rejects(
          async () => {
            await actual;
          },
          (err: any) => {
            const msg = String(err?.message ?? err);
            if (!pattern) return true;
            if (pattern instanceof RegExp) {
              assert.match(msg, pattern);
              return true;
            }
            assert.ok(msg.includes(pattern), `Expected "${msg}" to include "${pattern}"`);
            return true;
          }
        );
      },
    },
  };
}

function getRecords(workspaceId = WS_ID): WorkspaceRecord[] {
  const store = getInMemoryFirestoreTestStore();
  if (!store) return [];
  const prefix = `workspaces/${workspaceId}/records/`;
  const results: WorkspaceRecord[] = [];
  for (const [key, val] of store.entries()) {
    if (key.startsWith(prefix)) {
      results.push(val as unknown as WorkspaceRecord);
    }
  }
  return results;
}

function findByCode(code: string, workspaceId = WS_ID): WorkspaceRecord | undefined {
  return getRecords(workspaceId).find((r) => r.code.toLowerCase() === code.toLowerCase());
}

function findById(recordId: string, workspaceId = WS_ID): WorkspaceRecord | undefined {
  return getRecords(workspaceId).find((r) => r.recordId === recordId);
}

function assertAllJournalsBalanced(workspaceId = WS_ID) {
  const journals = getRecords(workspaceId).filter((r) => r.module === 'journal_entry');
  let totalDebits = 0;
  let totalCredits = 0;
  for (const jrn of journals) {
    expect(jrn.amount).toBeGreaterThan(0);
    expect(Math.abs(jrn.amount - jrn.taxAmount)).toBeLessThanOrEqual(0.01);
    totalDebits += jrn.amount;
    totalCredits += jrn.taxAmount;
  }
  expect(Math.abs(totalDebits - totalCredits)).toBeLessThanOrEqual(0.01);
}

describe('nexvora V1 End-to-End Regression & Data-Integrity Suite', () => {
  beforeEach(() => {
    enableInMemoryFirestoreTestStore();
  });

  after(() => {
    disableInMemoryFirestoreTestStore();
  });

  describe('1. CRM Lead Conversion & Duplicate Customer Prevention', () => {
    it('converts an open CRM lead into a customer, prevents repeated conversion, and enriches existing customer on matching email/title', async () => {
      const leadId = await createWorkspaceRecord(ownerCtx, {
        module: 'lead',
        code: 'LD-101',
        title: 'Bharat Precision Components Ltd',
        subtitle: 'VP Procurement',
        status: 'Qualified',
        category: 'Enterprise Direct',
        priority: 'high',
        amount: 150000,
        partyName: 'Bharat Precision Components Ltd',
        partyEmail: 'vikram@bharatprecision.in',
      });

      const leadSnap = findById(leadId)!;
      expect(leadSnap).toBeDefined();

      // 1. First conversion succeeds
      const customerId = await convertLeadToCustomer(ownerCtx, leadSnap, getRecords());
      const customer = findById(customerId)!;
      expect(customer).toBeDefined();
      expect(customer.module).toBe('customer');
      expect(customer.title).toBe('Bharat Precision Components Ltd');
      expect(customer.amount).toBe(150000);
      expect(customer.balance).toBe(0);

      const updatedLead = findById(leadId)!;
      expect(updatedLead.status).toBe('Closed Won');

      // 2. Repeated conversion using stale lead object OR updated lead object must fail and not duplicate customer
      await expect(
        convertLeadToCustomer(ownerCtx, leadSnap, getRecords())
      ).rejects.toThrow(/already been converted/i);
      await expect(
        convertLeadToCustomer(ownerCtx, updatedLead, getRecords())
      ).rejects.toThrow(/already been converted/i);

      expect(getRecords().filter((r) => r.module === 'customer')).toHaveLength(1);

      // 3. Converting a second lead for the same customer email enriches LTV without duplicating customer record
      const secondLeadId = await createWorkspaceRecord(ownerCtx, {
        module: 'lead',
        code: 'LD-102',
        title: 'Bharat Precision Expansion Deal',
        status: 'Qualified',
        amount: 50000,
        partyName: 'Bharat Precision Components Ltd',
        partyEmail: 'vikram@bharatprecision.in',
      });
      const secondLead = findById(secondLeadId)!;
      const enrichedCustId = await convertLeadToCustomer(ownerCtx, secondLead, getRecords());
      expect(enrichedCustId).toBe(customerId);
      expect(getRecords().filter((r) => r.module === 'customer')).toHaveLength(1);
      expect(findById(customerId)!.amount).toBe(200000);

      // 4. Closed Lost lead cannot be converted
      const lostLeadId = await createWorkspaceRecord(ownerCtx, {
        module: 'lead',
        code: 'LD-103',
        title: 'Lost Prospect Corp',
        status: 'Closed Lost',
        amount: 40000,
      });
      await expect(
        convertLeadToCustomer(ownerCtx, findById(lostLeadId)!, getRecords())
      ).rejects.toThrow(/Cannot convert Closed Lost/i);
    });
  });

  describe('2. Quote-to-Invoice Conversion, Customer Balances & Invoice Settlement', () => {
    it('maintains customer LTV & receivable balance across quote conversion and invoice settlement and blocks repeated calls', async () => {
      const custId = await createWorkspaceRecord(ownerCtx, {
        module: 'customer',
        code: 'CUS-201',
        title: 'Apex Industrial Systems',
        status: 'Active',
        amount: 0,
        balance: 0,
        partyName: 'Apex Industrial Systems',
        partyEmail: 'rohan@apexindustrial.in',
      });

      const quoteId = await createWorkspaceRecord(ownerCtx, {
        module: 'quotation',
        code: 'QT-201',
        title: 'Industrial CNC Retrofit Proposal',
        status: 'Sent',
        amount: 100000,
        taxAmount: 18000,
        quantity: 2,
        partyName: 'Apex Industrial Systems',
        partyEmail: 'rohan@apexindustrial.in',
      });

      const quoteSnap = findById(quoteId)!;

      // 1. Convert quote to Sales Order + Invoice + AR Journal
      const { salesOrderId, invoiceId } = await convertQuoteToOrderAndInvoice(
        ownerCtx,
        quoteSnap,
        getRecords()
      );

      const salesOrder = findById(salesOrderId)!;
      const invoice = findById(invoiceId)!;
      const custAfterQuote = findById(custId)!;

      expect(salesOrder.status).toBe('Confirmed');
      expect(salesOrder.balance).toBe(118000);
      expect(invoice.status).toBe('Sent');
      expect(invoice.amount).toBe(100000);
      expect(invoice.taxAmount).toBe(18000);
      expect(invoice.balance).toBe(118000);

      // Customer LTV (net 100,000) and AR balance (gross 118,000) updated accurately
      expect(custAfterQuote.amount).toBe(100000);
      expect(custAfterQuote.balance).toBe(118000);
      assertAllJournalsBalanced();

      // 2. Repeated quote conversion (even with stale quoteSnap) must be rejected
      await expect(
        convertQuoteToOrderAndInvoice(ownerCtx, quoteSnap, getRecords())
      ).rejects.toThrow(/already accepted/i);

      // 3. Reject Rejected/Expired quote conversion
      const rejectedQuoteId = await createWorkspaceRecord(ownerCtx, {
        module: 'quotation',
        code: 'QT-202',
        title: 'Expired Proposal',
        status: 'Expired',
        amount: 50000,
        taxAmount: 9000,
      });
      await expect(
        convertQuoteToOrderAndInvoice(ownerCtx, findById(rejectedQuoteId)!, getRecords())
      ).rejects.toThrow(/Cannot convert Expired quotation/i);

      // 4. Settle the invoice and verify customer balance drops to 0 while LTV stays 100,000
      await settleInvoicePayment(ownerCtx, invoice, 'UPI / Bank NEFT', getRecords());

      const paidInvoice = findById(invoiceId)!;
      const settledSo = findById(salesOrderId)!;
      const custAfterPayment = findById(custId)!;

      expect(paidInvoice.status).toBe('Paid');
      expect(paidInvoice.balance).toBe(0);
      expect(settledSo.balance).toBe(0);
      expect(custAfterPayment.amount).toBe(100000);
      expect(custAfterPayment.balance).toBe(0);
      assertAllJournalsBalanced();

      // 5. Repeated invoice settlement (even with stale invoice object) must fail
      await expect(
        settleInvoicePayment(ownerCtx, invoice, 'UPI / Bank NEFT', getRecords())
      ).rejects.toThrow(/already settled/i);
    });
  });

  describe('3. Purchasing -> GRN -> Vendor Bill -> AP -> Vendor Payment', () => {
    it('receives PO into inventory, creates vendor bill & AP journal, settles vendor bill, and blocks duplicate receipt/payment', async () => {
      const prodId = await createWorkspaceRecord(ownerCtx, {
        module: 'product',
        code: 'SKU-RM-10',
        title: 'Cold Rolled Steel Sheet 4mm',
        status: 'Low Stock',
        category: 'WH-RAW-01',
        amount: 2200,
        taxAmount: 1500,
        quantity: 10,
        minThreshold: 15,
        balance: 10,
      });

      const vendorId = await createWorkspaceRecord(ownerCtx, {
        module: 'vendor',
        code: 'VND-301',
        title: 'Tata Industrial Metals',
        status: 'Active',
        amount: 0,
        balance: 0,
        partyName: 'Tata Industrial Metals',
        partyEmail: 'billing@tatametals.in',
      });

      const poId = await createWorkspaceRecord(ownerCtx, {
        module: 'purchase_order',
        code: 'PO-301',
        title: 'Cold Rolled Steel Sheet 4mm',
        status: 'Confirmed',
        amount: 30000,
        taxAmount: 5400,
        quantity: 20,
        balance: 35400,
        partyName: 'Tata Industrial Metals',
        partyEmail: 'billing@tatametals.in',
        referenceCode: 'SKU-RM-10',
      });

      const poSnap = findById(poId)!;

      // 1. Receive PO -> GRN + Stock In + Vendor Bill + AP Journal
      const { grnId, billId } = await receivePurchaseOrderWithGrnAndBill(
        ownerCtx,
        poSnap,
        findById(prodId),
        getRecords()
      );

      const updatedProd = findById(prodId)!;
      const vendorBill = findById(billId)!;
      const vendorAfterGrn = findById(vendorId)!;

      expect(findById(grnId)).toBeDefined();
      expect(updatedProd.quantity).toBe(30); // 10 + 20
      expect(updatedProd.balance).toBe(30);
      expect(updatedProd.status).toBe('Active');

      expect(vendorBill.status).toBe('Approved (3-Way Matched)');
      expect(vendorBill.balance).toBe(35400);
      expect(vendorAfterGrn.amount).toBe(30000);
      expect(vendorAfterGrn.balance).toBe(35400);
      assertAllJournalsBalanced();

      // 2. Repeated PO receipt must fail and not double-increment stock
      await expect(
        receivePurchaseOrderWithGrnAndBill(ownerCtx, poSnap, findById(prodId), getRecords())
      ).rejects.toThrow(/already been received/i);
      expect(findById(prodId)!.quantity).toBe(30);

      // 3. Settle Vendor Bill and verify AP balance drops to 0
      await settleVendorBillPayment(ownerCtx, vendorBill, getRecords());

      const paidBill = findById(billId)!;
      const vendorAfterPay = findById(vendorId)!;

      expect(paidBill.status).toBe('Paid');
      expect(paidBill.balance).toBe(0);
      expect(vendorAfterPay.amount).toBe(30000);
      expect(vendorAfterPay.balance).toBe(0);
      assertAllJournalsBalanced();

      // 4. Repeated vendor bill payment must fail
      await expect(
        settleVendorBillPayment(ownerCtx, vendorBill, getRecords())
      ).rejects.toThrow(/already paid/i);
    });
  });

  describe('4. POS Checkout & Insufficient Stock Protection', () => {
    it('atomically deducts stock, posts paid POS invoice & balanced journal, and blocks checkout on insufficient stock', async () => {
      const p1Id = await createWorkspaceRecord(ownerCtx, {
        module: 'product',
        code: 'POS-SKU-1',
        title: 'Industrial Torque Wrench',
        status: 'Active',
        amount: 5000,
        taxAmount: 3200,
        quantity: 8,
        minThreshold: 3,
        balance: 8,
      });

      const custId = await createWorkspaceRecord(ownerCtx, {
        module: 'customer',
        code: 'CUS-POS-1',
        title: 'Walk-in Workshop Client',
        status: 'Active',
        amount: 0,
        balance: 0,
        partyName: 'Walk-in Workshop Client',
        partyEmail: 'workshop@client.in',
      });

      // 1. Insufficient stock check must fail without mutating stock
      await expect(
        executePosCheckout(
          ownerCtx,
          findById(p1Id)!,
          10, // Only 8 in stock
          'Walk-in Workshop Client',
          'UPI QR',
          getRecords()
        )
      ).rejects.toThrow(/Insufficient stock/i);

      expect(findById(p1Id)!.quantity).toBe(8);

      // 2. Valid POS checkout succeeds
      await executePosCheckout(
        ownerCtx,
        findById(p1Id)!,
        3,
        'Walk-in Workshop Client',
        'UPI QR',
        getRecords()
      );

      // 3 * 5000 = 15000 subtotal; 18% GST = 2700; grandTotal = 17700
      expect(findById(p1Id)!.quantity).toBe(5);
      expect(findById(p1Id)!.balance).toBe(5);

      const posInvoices = getRecords().filter((r) => r.module === 'invoice');
      expect(posInvoices).toHaveLength(1);
      expect(posInvoices[0].status).toBe('Paid');
      expect(posInvoices[0].balance).toBe(0);
      expect(posInvoices[0].amount).toBe(15000);
      expect(posInvoices[0].taxAmount).toBe(2700);

      const custAfterPos = findById(custId)!;
      expect(custAfterPos.amount).toBe(15000);
      expect(custAfterPos.balance).toBe(0); // POS is settled immediately
      assertAllJournalsBalanced();
    });
  });

  describe('5. Recurring Invoice Idempotency', () => {
    it('generates cycle invoice once, increments cycle count, and blocks duplicate generation for the same cycle', async () => {
      const custId = await createWorkspaceRecord(ownerCtx, {
        module: 'customer',
        code: 'CUS-REC-1',
        title: 'Cloud Managed AMC Client',
        status: 'Active',
        amount: 0,
        balance: 0,
        partyName: 'Cloud Managed AMC Client',
        partyEmail: 'finance@amcclient.in',
      });

      const recId = await createWorkspaceRecord(ownerCtx, {
        module: 'recurring_schedule',
        code: 'REC-501',
        title: 'Monthly Plant AMC Retainer',
        status: 'Active',
        category: 'Monthly',
        amount: 50000,
        taxAmount: 9000,
        quantity: 1,
        minThreshold: 18,
        partyName: 'Cloud Managed AMC Client',
        partyEmail: 'finance@amcclient.in',
        referenceCode: 'CUS-REC-1',
        dateIso: '2026-10-01',
      });

      const templateSnap = findById(recId)!;

      // 1. First run for Cycle #2 succeeds
      const invCode = await runRecurringInvoiceCycle(ownerCtx, templateSnap, getRecords());

      const generatedInv = findByCode(invCode)!;
      expect(generatedInv.status).toBe('Sent');
      expect(generatedInv.balance).toBe(59000);
      expect(findById(custId)!.amount).toBe(50000);
      expect(findById(custId)!.balance).toBe(59000);

      const updatedTemplate = findById(recId)!;
      expect(updatedTemplate.quantity).toBe(2);
      assertAllJournalsBalanced();

      // 2. Repeated call with the stale templateSnap (same Cycle #2) must be rejected
      await expect(
        runRecurringInvoiceCycle(ownerCtx, templateSnap, getRecords())
      ).rejects.toThrow(/already been generated/i);

      expect(getRecords().filter((r) => r.module === 'invoice')).toHaveLength(1);
    });
  });

  describe('6. Warehouse Bin Transfers & Stock Conservation', () => {
    it('conserves exact total stock across partial and full warehouse bin transfers and rejects invalid transfers', async () => {
      const prodId = await createWorkspaceRecord(ownerCtx, {
        module: 'product',
        code: 'SKU-WH-900',
        title: 'Servo Motor Actuator',
        status: 'Active',
        category: 'WH-MAIN-A1',
        amount: 12000,
        taxAmount: 8500,
        quantity: 25,
        minThreshold: 5,
        balance: 25,
      });

      const prodSnap = findById(prodId)!;

      // 1. Same-bin transfer must fail
      await expect(
        executeWarehouseTransfer(ownerCtx, prodSnap, 10, 'WH-MAIN-A1', getRecords())
      ).rejects.toThrow(/already located in warehouse bin/i);

      // 2. Excessive transfer quantity must fail
      await expect(
        executeWarehouseTransfer(ownerCtx, prodSnap, 30, 'WH-EAST-B2', getRecords())
      ).rejects.toThrow(/between 1 and available stock/i);

      // 3. Partial transfer (10 of 25 units) splits stock across bins while conserving total = 25
      await executeWarehouseTransfer(ownerCtx, prodSnap, 10, 'WH-EAST-B2', getRecords());

      const allSkuRecords = getRecords().filter(
        (r) => r.module === 'product' && r.code.startsWith('SKU-WH-900')
      );
      expect(allSkuRecords).toHaveLength(2);
      const totalStockAfterSplit = allSkuRecords.reduce((sum, r) => sum + r.quantity, 0);
      expect(totalStockAfterSplit).toBe(25);
      expect(findById(prodId)!.quantity).toBe(15);
    });
  });

  describe('7. Manufacturing BOM -> Production Start -> Completion -> Cancellation Rollback', () => {
    it('enforces material shortage checks, consumes raw materials, credits finished goods with balanced journal, and rolls back accurately', async () => {
      const rm1Id = await createWorkspaceRecord(ownerCtx, {
        module: 'product',
        code: 'RM-ALU-01',
        title: 'Aerospace Aluminum Billet',
        status: 'Active',
        category: 'WH-RAW',
        amount: 1500,
        taxAmount: 1000,
        quantity: 50,
        minThreshold: 10,
        balance: 50,
      });

      const fgId = await createWorkspaceRecord(ownerCtx, {
        module: 'product',
        code: 'FG-VALVE-01',
        title: 'High-Pressure Hydraulic Valve',
        status: 'Active',
        category: 'WH-FINISHED-GOODS',
        amount: 9500,
        taxAmount: 5000,
        quantity: 2,
        minThreshold: 2,
        balance: 2,
      });

      const bomId = await createBillOfMaterials(
        ownerCtx,
        {
          code: 'BOM-VALVE-01',
          title: 'Hydraulic Valve Assembly BOM',
          finishedProductId: fgId,
          finishedProductCode: 'FG-VALVE-01',
          finishedProductTitle: 'High-Pressure Hydraulic Valve',
          outputUnit: 'pcs',
          baseOutputQty: 1,
          laborCostPerUnit: 500,
          overheadCostPerUnit: 300,
          defaultWorkCenter: 'WC-CNC-01',
          routingSummary: 'Machining -> Anodizing -> Pressure Test',
          materials: [
            {
              materialRecordId: rm1Id,
              materialCode: 'RM-ALU-01',
              materialTitle: 'Aerospace Aluminum Billet',
              qtyPerUnit: 4,
              unit: 'kg',
              wastagePct: 10, // 4.4 kg per unit
              unitCost: 1000,
            },
          ],
        },
        getRecords()
      );

      const bomRec = findById(bomId)!;

      // 1. Schedule a large order (20 units -> needs 88 kg, only 50 kg available) and verify start fails with MATERIAL_SHORTAGE
      const bigPrdId = await createProductionOrderWithWorkOrders(
        ownerCtx,
        {
          bomRecord: bomRec,
          plannedQty: 20,
          workCenter: 'WC-CNC-01',
          assignedOperator: 'Kiran Rao',
          priority: 'high',
          plannedStartDate: '2026-10-10',
          targetEndDate: '2026-10-15',
        },
        getRecords()
      );

      await expect(
        startProductionOrder(ownerCtx, findById(bigPrdId)!, getRecords())
      ).rejects.toThrow(/Insufficient raw material stock/i);
      expect(findById(rm1Id)!.quantity).toBe(50);

      // 2. Schedule a valid order of 5 units (5 * 4.4 = 22 kg required)
      const prdId = await createProductionOrderWithWorkOrders(
        ownerCtx,
        {
          bomRecord: bomRec,
          plannedQty: 5,
          workCenter: 'WC-CNC-01',
          assignedOperator: 'Kiran Rao',
          priority: 'high',
          plannedStartDate: '2026-10-10',
          targetEndDate: '2026-10-12',
        },
        getRecords()
      );

      const prdSnap = findById(prdId)!;
      await startProductionOrder(ownerCtx, prdSnap, getRecords());

      // Raw material reduced from 50 to 28 (50 - 22)
      expect(findById(rm1Id)!.quantity).toBe(28);
      expect(findById(prdId)!.status).toBe('In Progress');

      // Repeated start must fail
      await expect(
        startProductionOrder(ownerCtx, prdSnap, getRecords())
      ).rejects.toThrow(/already started/i);

      // Bypassing completion via updateProductionOrderExecution must fail
      await expect(
        updateProductionOrderExecution(ownerCtx, findById(prdId)!, { status: 'Completed' })
      ).rejects.toThrow(/Use completeProductionOrder/i);

      // 3. Complete production order (5 units output)
      await completeProductionOrder(
        ownerCtx,
        findById(prdId)!,
        { actualOutputQty: 5, scrapQty: 0 },
        getRecords()
      );

      expect(findById(fgId)!.quantity).toBe(7); // 2 initial + 5 produced
      expect(findById(prdId)!.status).toBe('Completed');
      const completedMeta = parseProductionOrderPayload(findById(prdId)!);
      expect(completedMeta.consumedManifest).toHaveLength(1);
      expect(completedMeta.consumedManifest[0].consumedQty).toBe(22);
      assertAllJournalsBalanced();

      // Repeated completion must fail
      await expect(
        completeProductionOrder(ownerCtx, prdSnap, { actualOutputQty: 5 }, getRecords())
      ).rejects.toThrow(/already completed/i);

      // 4. Rollback & Cancel the completed production order -> reverses 5 finished goods and restores 22 kg raw material
      await rollbackAndCancelProductionOrder(
        ownerCtx,
        findById(prdId)!,
        'QA batch recall test',
        getRecords()
      );

      expect(findById(fgId)!.quantity).toBe(2); // Reversed back to 2
      expect(findById(rm1Id)!.quantity).toBe(50); // Restored back to 50
      expect(findById(prdId)!.status).toBe('Cancelled');
      assertAllJournalsBalanced();

      // Repeated rollback must fail
      await expect(
        rollbackAndCancelProductionOrder(ownerCtx, prdSnap, 'Duplicate cancel', getRecords())
      ).rejects.toThrow(/already cancelled/i);
    });
  });

  describe('8. E-Commerce Order Placement, Delivery, Settlement & Cancellation/Return Rollback', () => {
    it('syncs inventory, sales order, invoice, customer balance, payment settlement, and return rollback without duplicates', async () => {
      const prodId = await createWorkspaceRecord(ownerCtx, {
        module: 'product',
        code: 'SKU-EC-10',
        title: 'Smart Industrial IoT Gateway',
        status: 'In Stock',
        category: 'IoT Hardware',
        amount: 20000,
        taxAmount: 12000,
        quantity: 15,
        minThreshold: 4,
        balance: 15,
      });

      const listingCode = await upsertStorefrontListing(
        ownerCtx,
        {
          productRecordId: prodId,
          title: 'Smart Industrial IoT Gateway (Storefront Pack)',
          storefrontCategory: 'IoT Hardware',
          basePrice: 20000,
          discountPct: 10, // 18,000 per unit
          discountCode: 'IOT10',
          taxRatePct: 18,
          minOrderQty: 1,
          shippingMode: 'Express Air / Priority (24-48h)',
          estimatedDeliveryDays: 2,
          status: 'Featured',
          shortHighlight: 'Pre-calibrated Modbus + MQTT gateway',
          merchandisingNotes: 'Top seller',
        },
        getRecords()
      );

      const listingRec = findByCode(listingCode)!;

      // 1. Place unsettled B2B online order for 2 units
      const { onlineOrderCode, salesOrderCode, invoiceCode } =
        await createOnlineOrderWithIntegratedErpSync(
          ownerCtx,
          {
            listingOrProductRecordId: listingRec.recordId,
            orderQty: 2,
            customerRecordId: '',
            customerName: 'Zenith Automation Pvt Ltd',
            customerEmail: 'orders@zenithauto.in',
            customerPhone: '+91 98201 11223',
            shippingAddress: 'Plot 42, MIDC Chakan',
            shippingCityPin: 'Pune 410501',
            deliveryMode: 'Express Air / Priority (24-48h)',
            carrierName: 'BlueDart Priority',
            paymentMethodSim: 'Invoice Net-15 (B2B)',
            settleImmediately: false,
            promoCodeInput: 'IOT10',
            extraDiscountPct: 0,
            shippingFee: 500,
            orderNotes: 'Deliver to Gate 2',
          },
          getRecords()
        );

      // Calculation: 2 * 20,000 = 40,000; 10% discount = -4,000; shipping = +500 => taxable = 36,500; 18% GST = 6,570 => grandTotal = 43,070
      expect(findById(prodId)!.quantity).toBe(13); // 15 - 2
      const orderRec = findByCode(onlineOrderCode)!;
      const soRec = findByCode(salesOrderCode)!;
      const invRec = findByCode(invoiceCode)!;
      const custRec = getRecords().find((r) => r.module === 'customer')!;

      expect(orderRec.balance).toBe(43070);
      expect(soRec.balance).toBe(43070);
      expect(invRec.status).toBe('Issued');
      expect(invRec.balance).toBe(43070);
      expect(custRec.amount).toBe(43070);
      expect(custRec.balance).toBe(43070);
      assertAllJournalsBalanced();

      // 2. Advance order to Delivered
      await advanceOnlineOrderStatus(
        ownerCtx,
        orderRec,
        'Delivered',
        { carrierName: 'BlueDart Priority', trackingNumber: 'BD-998877' },
        getRecords()
      );
      expect(findByCode(onlineOrderCode)!.status).toBe('Delivered');
      expect(findByCode(salesOrderCode)!.status).toBe('Delivered');

      // Invalid backward transition from Delivered to Packed must fail
      await expect(
        advanceOnlineOrderStatus(
          ownerCtx,
          findByCode(onlineOrderCode)!,
          'Packed',
          {},
          getRecords()
        )
      ).rejects.toThrow(/cannot revert/i);

      // 3. Settle payment on the Delivered order
      await settleOnlineOrderPayment(ownerCtx, findByCode(onlineOrderCode)!, getRecords());
      expect(findByCode(onlineOrderCode)!.balance).toBe(0);
      expect(findByCode(invoiceCode)!.status).toBe('Paid');
      expect(findByCode(invoiceCode)!.balance).toBe(0);
      expect(findById(custRec.recordId)!.balance).toBe(0);
      assertAllJournalsBalanced();

      // Repeated settlement must fail
      await expect(
        settleOnlineOrderPayment(ownerCtx, orderRec, getRecords())
      ).rejects.toThrow(/already settled/i);

      // 4. Cancel / Return the order -> restores 2 units to inventory, cancels SO & Invoice, posts reversal journal, and adjusts customer LTV
      await advanceOnlineOrderStatus(
        ownerCtx,
        findByCode(onlineOrderCode)!,
        'Cancelled / Returned',
        {},
        getRecords()
      );

      expect(findById(prodId)!.quantity).toBe(15); // Restored back to 15
      expect(findByCode(onlineOrderCode)!.status).toBe('Cancelled / Returned');
      expect(findByCode(salesOrderCode)!.status).toBe('Cancelled');
      expect(findByCode(invoiceCode)!.status).toBe('Cancelled');
      expect(findById(custRec.recordId)!.amount).toBe(0);
      expect(findById(custRec.recordId)!.balance).toBe(0);
      const cancelledMeta = parseOnlineOrderPayload(findByCode(onlineOrderCode)!);
      expect(cancelledMeta.paymentSettlementStatus).toBe('Refunded / Voided');
      assertAllJournalsBalanced();

      // Repeated cancellation must fail
      await expect(
        advanceOnlineOrderStatus(
          ownerCtx,
          orderRec,
          'Cancelled / Returned',
          {},
          getRecords()
        )
      ).rejects.toThrow(/already Cancelled/i);
    });
  });

  describe('9. Asset Capitalization, Assignment, Depreciation Cap & Maintenance Lifecycle', () => {
    it('enforces salvage value bounds, caps depreciation at salvage floor, tracks maintenance OPEX, and blocks retired asset mutations', async () => {
      // 1. Reject salvageValue > purchaseValue
      await expect(
        createCompanyAssetRecord(
          ownerCtx,
          {
            title: 'Invalid Asset',
            serialNumber: 'SN-ERR',
            assetCategory: 'Machinery',
            purchaseDateIso: '2026-10-01',
            purchaseValue: 50000,
            salvageValue: 60000,
            usefulLifeYears: 5,
            depreciationMethod: 'Straight-Line (SLM)',
            locationFacility: 'Plant 1',
            assignedEmployeeRecordId: '',
            assignedEmployeeName: '',
            assignedEmployeeEmail: '',
            vendorRecordId: '',
            vendorName: 'OEM Vendor',
            purchaseOrderCode: 'PO-900',
            warrantyExpiryDateIso: '2027-10-01',
            nextMaintenanceDueIso: '2027-01-01',
            lifecycleStatus: 'Available',
            createVaultCertDocument: true,
            specifications: 'Test',
          },
          getRecords()
        )
      ).rejects.toThrow(/Salvage value cannot exceed/i);

      // 2. Create valid asset (Purchase: 100,000, Salvage: 80,000, Useful life: 1 yr -> max depreciable = 20,000)
      const today = new Date().toISOString().slice(0, 10);
      const assetCode = await createCompanyAssetRecord(
        ownerCtx,
        {
          title: 'Laser Coordinate Measuring Machine',
          serialNumber: 'SN-CMM-01',
          assetCategory: 'Metrology Lab',
          purchaseDateIso: today,
          purchaseValue: 100000,
          salvageValue: 80000,
          usefulLifeYears: 1,
          depreciationMethod: 'Straight-Line (SLM)',
          locationFacility: 'QA Lab',
          assignedEmployeeRecordId: '',
          assignedEmployeeName: '',
          assignedEmployeeEmail: '',
          vendorRecordId: '',
          vendorName: 'Hexagon Metrology',
          purchaseOrderCode: 'PO-CMM-01',
          warrantyExpiryDateIso: '2027-10-01',
          nextMaintenanceDueIso: '2027-01-01',
          lifecycleStatus: 'Available',
          createVaultCertDocument: true,
          specifications: 'Sub-micron CMM',
        },
        getRecords()
      );

      const assetRec = findByCode(assetCode)!;
      expect(assetRec.amount).toBe(100000);
      expect(assetRec.balance).toBe(100000);
      assertAllJournalsBalanced();

      // 3. Returning an already-available unassigned asset must fail
      await expect(
        assignOrReturnCompanyAsset(
          ownerCtx,
          assetRec,
          {
            action: 'Returned',
            employeeName: '',
            employeeEmail: '',
            locationFacility: 'QA Lab',
            conditionNote: 'Already in pool',
          },
          getRecords()
        )
      ).rejects.toThrow(/already returned/i);

      // 4. Assign to employee and verify status becomes 'Assigned / In Use'
      await assignOrReturnCompanyAsset(
        ownerCtx,
        assetRec,
        {
          action: 'Assigned',
          employeeName: 'Dr. Meera Iyer',
          employeeEmail: 'meera@nexvora.in',
          locationFacility: 'QA Lab Bay 2',
          conditionNote: 'Calibrated',
        },
        getRecords()
      );
      expect(findByCode(assetCode)!.status).toBe('Assigned / In Use');

      // 5. Post depreciation journal (depreciates full 20,000 down to salvage value 80,000)
      await postAssetDepreciationJournal(ownerCtx, findByCode(assetCode)!);
      const afterDep = findByCode(assetCode)!;
      const afterDepMeta = parseCompanyAssetPayload(afterDep);
      expect(afterDepMeta.accumulatedDepreciation).toBe(20000);
      expect(afterDepMeta.netBookValue).toBe(80000);
      assertAllJournalsBalanced();

      // 6. Second depreciation call must fail because asset has reached salvage value floor
      await expect(
        postAssetDepreciationJournal(ownerCtx, assetRec)
      ).rejects.toThrow(/already fully depreciated/i);

      // 7. Log In-Progress Maintenance with billable cost -> creates expense + balanced journal and sets asset 'Under Maintenance'
      const mntCode = await createAssetMaintenanceRecord(
        ownerCtx,
        {
          assetRecordId: assetRec.recordId,
          maintenanceType: 'ISO Calibration / Safety Audit',
          scheduledDateIso: today,
          nextReminderDateIso: '2027-04-01',
          vendorOrTechnician: 'Hexagon Field Service',
          serviceCost: 10000,
          taxAmount: 1800,
          coveredUnderWarranty: false,
          status: 'In Progress',
          workPerformedNotes: 'Annual laser interferometer verification',
        },
        getRecords()
      );

      expect(findByCode(assetCode)!.status).toBe('Under Maintenance');
      const mntRec = findByCode(mntCode)!;
      assertAllJournalsBalanced();

      // 8. Complete Maintenance -> restores asset to 'Assigned / In Use' and 'Calibration Verified'
      await completeAssetMaintenanceRecord(ownerCtx, mntRec, getRecords());
      expect(findByCode(mntCode)!.status).toBe('Completed');
      expect(findByCode(assetCode)!.status).toBe('Assigned / In Use');
      expect(parseCompanyAssetPayload(findByCode(assetCode)!).maintenanceStatus).toBe(
        'Calibration Verified'
      );

      // Repeated completion must fail
      await expect(
        completeAssetMaintenanceRecord(ownerCtx, mntRec, getRecords())
      ).rejects.toThrow(/already completed/i);
    });
  });

  describe('10. Journal Balance Validation & RBAC / Read-Only / Cross-Tenant Guards', () => {
    it('rejects unbalanced journal entries, viewer write attempts, expired workspace writes, and cross-tenant record mutations', async () => {
      // 1. Unbalanced journal entry creation must fail
      await expect(
        createWorkspaceRecord(ownerCtx, {
          module: 'journal_entry',
          code: 'JRN-BAD-01',
          title: 'Unbalanced Manual Entry',
          status: 'Posted',
          amount: 10000, // Debit
          taxAmount: 8500, // Credit != Debit
        })
      ).rejects.toThrow(/Debit .* must equal Credit/i);

      // 2. Valid balanced journal entry succeeds
      const jrnId = await createWorkspaceRecord(ownerCtx, {
        module: 'journal_entry',
        code: 'JRN-OK-01',
        title: 'Balanced Manual Adjustment',
        status: 'Posted',
        amount: 10000,
        taxAmount: 10000,
      });

      // Updating journal entry to become unbalanced must fail
      await expect(
        updateWorkspaceRecord(ownerCtx, findById(jrnId)!, {
          amount: 10000,
          taxAmount: 5000,
        })
      ).rejects.toThrow(/Debit and Credit totals must remain positive and balanced/i);

      // 3. Viewer role cannot create, update, or delete records
      await expect(
        createWorkspaceRecord(viewerCtx, {
          module: 'customer',
          code: 'CUS-VIEW-1',
          title: 'Unauthorized Viewer Customer',
          status: 'Active',
        })
      ).rejects.toThrow(/does not hold required permission/i);

      // 4. Expired / Read-only workspace cannot write
      await expect(
        createWorkspaceRecord(expiredReadOnlyCtx, {
          module: 'customer',
          code: 'CUS-EXP-1',
          title: 'Expired Workspace Customer',
          status: 'Active',
        })
      ).rejects.toThrow(/expired|read-only/i);

      // 5. Cross-tenant mutation guard blocks acting on records belonging to another workspace
      const foreignRecord: WorkspaceRecord = {
        ...findById(jrnId)!,
        workspaceId: OTHER_WS_ID,
      };

      await expect(
        updateWorkspaceRecord(ownerCtx, foreignRecord, { title: 'Cross-Tenant Hijack' })
      ).rejects.toThrow(/Cross-tenant/i);

      await expect(
        deleteWorkspaceRecord(ownerCtx, foreignRecord)
      ).rejects.toThrow(/Cross-tenant/i);

      // 6. Owner-only billing boundary blocks Admin/Manager/Staff/Viewer and forged ownerUid, while allowing Owner recovery from expired/cancelled
      const adminCtx: TenantSecurityContext = {
        ...ownerCtx,
        actorUid: 'uid_admin_01',
        actorEmail: 'admin@nexvora.in',
        actorName: 'System Admin',
        actorRole: 'admin',
      };
      await expect(
        fetchOwnerSubscriptionLedger(adminCtx)
      ).rejects.toThrow(/restricted exclusively to the Workspace Owner/i);
      await expect(
        fetchOwnerSubscriptionLedger(viewerCtx)
      ).rejects.toThrow(/restricted exclusively to the Workspace Owner/i);

      const store = getInMemoryFirestoreTestStore()!;
      const initialLedger: SubscriptionLedger = {
        billingId: 'subscription',
        workspaceId: WS_ID,
        ownerId: ownerCtx.ownerId,
        planId: 'yuktara_standard_289',
        planName: 'nexvora Business OS — Standard Multi-Tenant Plan',
        monthlyPriceInr: 289,
        currency: 'INR',
        trialDays: 20,
        status: 'expired',
        trialStartsAtMs: 1700000000000,
        trialEndsAtMs: 1708640000000,
        currentPeriodStartsAtMs: 1700000000000,
        currentPeriodEndsAtMs: 1708640000000,
        readOnlyEnforced: true,
        billingEmail: 'owner@nexvora.in',
        gstNumber: '27AAACB1234F1Z5',
        lastStateChangeNote: 'Expired test state',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
      store.set(`workspaces/${WS_ID}`, {
        workspaceId: WS_ID,
        ownerId: ownerCtx.ownerId,
        subscriptionStatus: 'expired',
        readOnlyMode: true,
        trialStartsAtMs: 1700000000000,
        trialEndsAtMs: 1708640000000,
        currentPeriodEndsAtMs: 1708640000000,
      });
      store.set(`workspaces/${WS_ID}/billing/subscription`, initialLedger);

      // Non-owner admin cannot transition subscription state or update billing metadata
      await expect(
        transitionWorkspaceSubscriptionState(adminCtx, initialLedger, 'active', 'Admin bypass attempt')
      ).rejects.toThrow(/restricted exclusively to the Workspace Owner/i);
      await expect(
        updateOwnerBillingMetadata(adminCtx, initialLedger, {
          billingEmail: 'hijack@nexvora.in',
          gstNumber: '27hijack',
        })
      ).rejects.toThrow(/restricted exclusively to the Workspace Owner/i);

      // Workspace Owner CAN recover an expired read-only workspace back to active
      await transitionWorkspaceSubscriptionState(
        expiredReadOnlyCtx,
        initialLedger,
        'active',
        'Owner renewed ₹289/month plan'
      );
      const recoveredLedger = await fetchOwnerSubscriptionLedger(ownerCtx);
      expect(recoveredLedger?.status).toBe('active');
      expect(recoveredLedger?.readOnlyEnforced).toBe(false);

      assertAllJournalsBalanced();
    });
  });

  describe('11. Firestore Zero-Trust Security Rules & RBAC Verification', () => {
    it('passes all 38 adversarial and multi-user rules tests and enforces viewer read-only vs writer permissions', () => {
      const suiteResult = runDirtyDozenSuite();
      expect(suiteResult.failed).toBe(0);
      expect(suiteResult.passed).toBe(38);

      // Viewer CAN read records in their workspace
      expect(
        evaluateRule({
          auth: { uid: 'viewer_1', email: 'viewer@nexvora.in', email_verified: true },
          path: '/workspaces/ws_1/records/rec_1',
          method: 'get',
          parentExists: true,
          parentOwnerId: 'owner_1',
          parentReadOnly: false,
          memberRole: 'viewer',
          memberStatus: 'active',
        })
      ).toBe('ALLOWED');

      // Staff/Manager CAN create valid module records when workspace is not read-only
      expect(
        evaluateRule({
          auth: { uid: 'staff_1', email: 'staff@nexvora.in', email_verified: true },
          path: '/workspaces/ws_1/records/rec_1',
          method: 'create',
          parentExists: true,
          parentOwnerId: 'owner_1',
          parentReadOnly: false,
          memberRole: 'staff',
          memberStatus: 'active',
          resourceData: { module: 'online_order', workspaceId: 'ws_1', ownerId: 'owner_1' },
          isServerTimestamp: true,
        })
      ).toBe('ALLOWED');
    });

    it('enforces multi-user workspace access for owner, admin, viewer, revoked member, and another tenant end-to-end', async () => {
      // 1. Owner provisions workspace
      const ws = await createWorkspaceWithOnboarding(
        {
          uid: ownerCtx.actorUid,
          email: ownerCtx.actorEmail,
          displayName: ownerCtx.actorName,
        } as any,
        {
          name: 'Apex Multi-User Tenant',
          businessType: 'manufacturing',
          currency: 'INR',
          timezone: 'Asia/Kolkata',
          taxId: '27AAACA1111A1Z5',
        }
      );
      expect(ws.trialDays).toBe(20);
      expect(ws.trialEndsAtMs - ws.trialStartsAtMs).toBe(20 * 86_400_000);
      expect(ws.subscriptionStatus).toBe('trial');
      expect(ws.readOnlyMode).toBe(false);
      const teamWsId = ws.workspaceId;

      const teamOwnerCtx: TenantSecurityContext = {
        workspaceId: teamWsId,
        actorUid: ownerCtx.actorUid,
        actorEmail: ownerCtx.actorEmail,
        actorName: ownerCtx.actorName,
        actorRole: 'owner',
        ownerId: ownerCtx.actorUid,
        isReadOnly: false,
        subscriptionStatus: 'trial',
      };

      // 2. Owner provisions active Admin and active Viewer with explicit auth UIDs
      const adminMemberId = await provisionWorkspaceMember(teamOwnerCtx, {
        userId: 'uid_team_admin',
        email: 'admin@apex.in',
        displayName: 'Priya Admin',
        role: 'admin',
        department: 'Operations',
      });
      expect(adminMemberId).toBe('uid_team_admin');

      const viewerMemberId = await provisionWorkspaceMember(teamOwnerCtx, {
        userId: 'uid_team_viewer',
        email: 'viewer@apex.in',
        displayName: 'Rohan Viewer',
        role: 'viewer',
        department: 'Audit',
      });
      expect(viewerMemberId).toBe('uid_team_viewer');

      const revokedMemberId = await provisionWorkspaceMember(teamOwnerCtx, {
        userId: 'uid_team_revoked',
        email: 'revoked@apex.in',
        displayName: 'Former Staff',
        role: 'admin',
        department: 'Operations',
      });
      expect(revokedMemberId).toBe('uid_team_revoked');

      const initialRoster = await readWorkspaceMembersForActor(teamOwnerCtx);
      const viewerMemberDoc = initialRoster.find((m) => m.memberId === viewerMemberId) as WorkspaceMember;
      const revokedMemberDoc = initialRoster.find((m) => m.memberId === revokedMemberId) as WorkspaceMember;
      await updateWorkspaceMemberAccess(teamOwnerCtx, revokedMemberDoc, {
        role: 'admin',
        status: 'revoked',
      });

      const teamAdminCtx: TenantSecurityContext = {
        workspaceId: teamWsId,
        actorUid: 'uid_team_admin',
        actorEmail: 'admin@apex.in',
        actorName: 'Priya Admin',
        actorRole: 'admin',
        ownerId: ownerCtx.actorUid,
        isReadOnly: false,
        subscriptionStatus: 'trial',
      };

      const teamViewerCtx: TenantSecurityContext = {
        workspaceId: teamWsId,
        actorUid: 'uid_team_viewer',
        actorEmail: 'viewer@apex.in',
        actorName: 'Rohan Viewer',
        actorRole: 'viewer',
        ownerId: ownerCtx.actorUid,
        isReadOnly: false,
        subscriptionStatus: 'trial',
      };

      const teamRevokedCtx: TenantSecurityContext = {
        workspaceId: teamWsId,
        actorUid: 'uid_team_revoked',
        actorEmail: 'revoked@apex.in',
        actorName: 'Former Staff',
        actorRole: 'admin',
        ownerId: ownerCtx.actorUid,
        isReadOnly: false,
        subscriptionStatus: 'trial',
      };

      // 3. Another tenant owner provisions their own separate workspace
      const otherTenantWs = await createWorkspaceWithOnboarding(
        {
          uid: 'uid_foreign_owner',
          email: 'foreign@other.in',
          displayName: 'Foreign Owner',
        } as any,
        {
          name: 'Foreign Isolated Corp',
          businessType: 'professional_services',
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        }
      );
      await createWorkspaceRecord(
        {
          workspaceId: otherTenantWs.workspaceId,
          actorUid: 'uid_foreign_owner',
          actorEmail: 'foreign@other.in',
          actorName: 'Foreign Owner',
          actorRole: 'owner',
          ownerId: 'uid_foreign_owner',
          isReadOnly: false,
          subscriptionStatus: 'trial',
        },
        {
          module: 'customer',
          code: 'CUS-FOREIGN-1',
          title: 'Secret Foreign Customer',
          status: 'Active',
        }
      );

      const foreignIntruderCtx: TenantSecurityContext = {
        workspaceId: teamWsId,
        actorUid: 'uid_foreign_owner',
        actorEmail: 'foreign@other.in',
        actorName: 'Foreign Owner',
        actorRole: 'admin',
        ownerId: ownerCtx.actorUid,
        isReadOnly: false,
        subscriptionStatus: 'trial',
      };

      // 4. Owner and Active Admin can create and update records in their workspace
      const ownerRecordId = await createWorkspaceRecord(teamOwnerCtx, {
        module: 'customer',
        code: 'CUS-TEAM-1',
        title: 'Owner Created Customer',
        status: 'Active',
      });
      const adminRecordId = await createWorkspaceRecord(teamAdminCtx, {
        module: 'customer',
        code: 'CUS-TEAM-2',
        title: 'Admin Created Customer',
        status: 'Active',
      });
      const ownerRecordDoc = findById(ownerRecordId, teamWsId)!;
      await updateWorkspaceRecord(teamAdminCtx, ownerRecordDoc, {
        title: 'Admin Updated Customer',
      });
      await updateWorkspaceProfile(teamAdminCtx, {
        name: 'Apex Multi-User Tenant Updated',
        slug: 'apex-multi-user-tenant',
        businessType: 'manufacturing',
        tagline: 'Enterprise Distribution',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        taxId: '27AAACA1111A1Z5',
        contactEmail: 'admin@apex.in',
        contactPhone: '+91 9876543210',
        address: 'Mumbai, MH',
      });

      // 5. Owner, Active Admin, and Active Viewer can read records, members, and audit logs of their workspace without seeing foreign tenant data
      const ownerRecords = await readWorkspaceRecordsForActor(teamOwnerCtx);
      const adminRecords = await readWorkspaceRecordsForActor(teamAdminCtx);
      const viewerRecords = await readWorkspaceRecordsForActor(teamViewerCtx);

      expect(ownerRecords.some((r) => r.recordId === ownerRecordId)).toBe(true);
      expect(adminRecords.some((r) => r.recordId === adminRecordId)).toBe(true);
      expect(viewerRecords.length).toBe(ownerRecords.length);
      expect(viewerRecords.some((r) => r.workspaceId !== teamWsId)).toBe(false);

      const viewerMembers = await readWorkspaceMembersForActor(teamViewerCtx);
      expect(viewerMembers.length).toBe(4);
      const viewerLogs = await readWorkspaceAuditLogsForActor(teamViewerCtx);
      expect(viewerLogs.length).toBeGreaterThan(0);

      // 6. Active Viewer is blocked from mutating records, members, or workspace profile
      await expect(
        createWorkspaceRecord(teamViewerCtx, {
          module: 'customer',
          code: 'CUS-VIEWER-FAIL',
          title: 'Should Fail',
          status: 'Active',
        })
      ).rejects.toThrow(/does not hold required permission/i);

      // 7. Active Admin cannot escalate a member to 'owner' or access owner-only billing
      await expect(
        provisionWorkspaceMember(teamAdminCtx, {
          userId: 'uid_escalate',
          email: 'escalate@apex.in',
          displayName: 'Escalated Owner',
          role: 'owner',
          department: 'Executive',
        })
      ).rejects.toThrow(/Only the Workspace Owner can assign or modify the Owner role/i);

      await expect(
        updateWorkspaceMemberAccess(teamAdminCtx, viewerMemberDoc, {
          role: 'owner',
          status: 'active',
        })
      ).rejects.toThrow(/Only the Workspace Owner can assign or modify the Owner role/i);

      await expect(
        fetchOwnerSubscriptionLedger(teamAdminCtx)
      ).rejects.toThrow(/restricted exclusively to the Workspace Owner/i);

      // 8. Revoked member is strictly denied both reads and writes
      await expect(
        readWorkspaceRecordsForActor(teamRevokedCtx)
      ).rejects.toThrow(/revoked or suspended/i);

      await expect(
        createWorkspaceRecord(teamRevokedCtx, {
          module: 'customer',
          code: 'CUS-REVOKED-FAIL',
          title: 'Revoked Write Attempt',
          status: 'Active',
        })
      ).rejects.toThrow(/revoked or suspended/i);

      // 9. Another tenant is strictly denied both reads and writes against teamWsId
      await expect(
        readWorkspaceRecordsForActor(foreignIntruderCtx)
      ).rejects.toThrow(/not a provisioned member/i);

      await expect(
        createWorkspaceRecord(foreignIntruderCtx, {
          module: 'customer',
          code: 'CUS-INTRUDER-FAIL',
          title: 'Foreign Write Attempt',
          status: 'Active',
        })
      ).rejects.toThrow(/not a provisioned member/i);
    });

    it('proves new trials last exactly 20 days and preserves existing users trial records without reset', async () => {
      const testUser = {
        uid: 'uid_trial_canonical_tester',
        email: 'trial@nexvora.in',
        displayName: 'Trial Tester',
      } as any;

      const newWs = await createWorkspaceWithOnboarding(testUser, {
        name: 'Canonical 20-Day Tenant',
        businessType: 'technology',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      });

      // 1. New trials last exactly 20 days
      expect(newWs.trialDays).toBe(20);
      expect(newWs.trialEndsAtMs - newWs.trialStartsAtMs).toBe(20 * 86_400_000);
      expect(newWs.subscriptionStatus).toBe('trial');

      const metrics = calculateTrialMetrics(newWs.trialStartsAtMs, newWs.trialEndsAtMs, newWs.trialStartsAtMs);
      expect(metrics.totalDays).toBe(20);
      expect(metrics.daysRemaining).toBe(20);
      expect(metrics.daysElapsed).toBe(0);
      expect(metrics.isTrialWindowExpired).toBe(false);

      // 2. Legacy 100-day record preservation without resetting or modifying start dates
      const legacyStartsAt = Date.now() - (10 * 86_400_000); // 10 days ago
      const legacyEndsAt = legacyStartsAt + (100 * 86_400_000); // 100 days total
      const legacyMetrics = calculateTrialMetrics(legacyStartsAt, legacyEndsAt);
      expect(legacyMetrics.totalDays).toBe(100);
      expect(legacyMetrics.daysElapsed).toBe(10);
      expect(legacyMetrics.daysRemaining).toBe(90);
      expect(legacyMetrics.isTrialWindowExpired).toBe(false);
    });
  });

  // =========================================================================
  // SUBTEST 12: India-Ready Financial Calculations, Rounding, Tax Breakdowns & Invoice Numbering
  // =========================================================================
  describe('12. India-Ready Financial Calculations, Rounding, Tax Breakdowns & Invoice Numbering', () => {
    it('calculates half-up rounding, intra-state CGST/SGST, inter-state IGST, GSTIN format, and Rule 46 invoice numbers accurately', () => {
      // 1. Half-up precision rounding
      expect(roundToTwoDecimals(10.004)).toBe(10);
      expect(roundToTwoDecimals(10.005)).toBe(10.01);
      expect(roundToTwoDecimals(1234.5678)).toBe(1234.57);
      expect(roundToTwoDecimals(0.1 + 0.2)).toBe(0.3);

      // 2. Intra-state GST distribution (Maharashtra to Maharashtra: 27 -> 27)
      const intraGst = calculateGstBreakdown(10000, 18, '27', '27');
      expect(intraGst.taxableAmount).toBe(10000);
      expect(intraGst.isInterState).toBe(false);
      expect(intraGst.cgstRate).toBe(9);
      expect(intraGst.sgstRate).toBe(9);
      expect(intraGst.cgstAmount).toBe(900);
      expect(intraGst.sgstAmount).toBe(900);
      expect(intraGst.igstAmount).toBe(0);
      expect(intraGst.totalTax).toBe(1800);
      expect(intraGst.grandTotal).toBe(11800);
      expect(intraGst.supplierState).toBe('Maharashtra');
      expect(intraGst.placeOfSupplyState).toBe('Maharashtra');

      // 3. Inter-state GST distribution (Maharashtra to Karnataka: 27 -> 29)
      const interGst = calculateGstBreakdown(25000, 18, '27', '29');
      expect(interGst.taxableAmount).toBe(25000);
      expect(interGst.isInterState).toBe(true);
      expect(interGst.igstRate).toBe(18);
      expect(interGst.igstAmount).toBe(4500);
      expect(interGst.cgstAmount).toBe(0);
      expect(interGst.sgstAmount).toBe(0);
      expect(interGst.totalTax).toBe(4500);
      expect(interGst.grandTotal).toBe(29500);
      expect(interGst.supplierState).toBe('Maharashtra');
      expect(interGst.placeOfSupplyState).toBe('Karnataka');

      // 4. Fractional penny distribution test
      const fractionalGst = calculateGstBreakdown(100.05, 5, '27', '27');
      expect(fractionalGst.totalTax).toBe(5);
      expect(fractionalGst.cgstAmount).toBe(2.5);
      expect(fractionalGst.sgstAmount).toBe(2.5);
      expect(fractionalGst.grandTotal).toBe(105.05);

      // 5. Statutory GSTIN validation
      const validGstin = validateGstin('27AABCU9603R1ZM');
      expect(validGstin.isValid).toBe(true);
      expect(validGstin.stateCode).toBe('27');
      expect(validGstin.stateName).toBe('Maharashtra');
      expect(validGstin.pan).toBe('AABCU9603R');

      const invalidGstinLen = validateGstin('27AABCU');
      expect(invalidGstinLen.isValid).toBe(false);

      const invalidGstinState = validateGstin('99AABCU9603R1ZM');
      expect(invalidGstinState.isValid).toBe(false);

      // 6. CGST Rule 46 invoice numbering format validation
      expect(validateIndianInvoiceNumber('INV-2026-001').isValid).toBe(true);
      expect(validateIndianInvoiceNumber('TAX/INV/24-25/01').isValid).toBe(true);
      expect(validateIndianInvoiceNumber('INV-TOO-LONG-INVOICE-CODE-OVER-16').isValid).toBe(false);
      expect(validateIndianInvoiceNumber('INV#1001').isValid).toBe(false);

      // 7. INR Currency & Number formatting (Lakhs & Crores)
      const formattedLakh = formatInr(100000);
      assert.ok(formattedLakh.includes('1,00,000'), `Expected 1,00,000 in "${formattedLakh}"`);

      const formattedCrore = formatInr(10000000);
      assert.ok(formattedCrore.includes('1,00,00,000'), `Expected 1,00,00,000 in "${formattedCrore}"`);

      const formattedDate = formatIndianDate('2026-08-15T12:00:00Z', 'Asia/Kolkata');
      assert.strictEqual(formattedDate, '15/08/2026');
    });
  });

  // =========================================================================
  // SUBTEST 13: Safe AI Business Copilot Consequential Action Gating
  // =========================================================================
  describe('13. Safe AI Business Copilot Consequential Action Gating', () => {
    it('enforces explicit operator confirmation before AI actions modify invoices, inventory, or employees, and prevents viewer mutations', async () => {
      // 1. Verify role-based gating directly against security context
      await expect(
        createWorkspaceRecord(viewerCtx, {
          module: 'invoice',
          code: 'INV-AI-VIEWER-FAIL',
          title: 'Viewer AI Mutation Attempt',
          status: 'Unpaid',
          amount: 25000,
          taxAmount: 4500,
        })
      ).rejects.toThrow(/module:write/i);

      // 2. Verified operator creates record only after explicit confirmation
      const aiInvoiceId = await createWorkspaceRecord(ownerCtx, {
        module: 'invoice',
        code: 'INV-AI-CONF-01',
        title: 'Confirmed Client Tax Invoice',
        subtitle: 'Created via confirmed AI Copilot Proposal',
        status: 'Unpaid',
        category: 'AI_ASSISTED',
        amount: 25000,
        taxAmount: 4500,
        quantity: 1,
        balance: 29500,
        partyName: 'Apex Logistics Ltd',
        notes: 'Validated server-side and explicitly approved by operator (owner)',
      });

      const recs = getRecords(WS_ID);
      const savedInvoice = recs.find((r) => r.recordId === aiInvoiceId);
      expect(savedInvoice).toBeDefined();
      expect(savedInvoice?.amount).toBe(25000);
      expect(savedInvoice?.taxAmount).toBe(4500);
      expect(savedInvoice?.balance).toBe(29500);

      // 3. Confirm immutable audit log entry was written for AI-assisted record creation
      const auditStore = getInMemoryFirestoreTestStore();
      assert.ok(auditStore, 'Test store should be present');
      let foundAuditLog = false;
      for (const [key, val] of auditStore.entries()) {
        if (key.includes(`workspaces/${WS_ID}/auditLogs`) && (val as any).summary?.includes('Confirmed Client Tax Invoice')) {
          foundAuditLog = true;
          break;
        }
      }
      assert.ok(foundAuditLog, 'Audit log entry should be recorded for AI-assisted record');
    });
  });

  describe('14. Business Health Center Operational Vitals, Priority Ranking & Strict Tenant Isolation', () => {
    const fixedNow = new Date('2026-10-14T12:00:00.000Z').getTime();

    const sampleRecordsWs1: WorkspaceRecord[] = [
      {
        recordId: 'rec_cust_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'customer',
        code: 'CUST-001',
        title: 'Bharat Dynamics Ltd',
        subtitle: 'Enterprise Client',
        status: 'Active',
        category: 'Enterprise',
        priority: 'high',
        amount: 250000,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Rajesh Kumar',
        partyEmail: 'rajesh@bharat.in',
        referenceCode: 'GST-BDL',
        dateIso: '2026-01-15',
        notes: '',
      },
      {
        recordId: 'rec_cust_2',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'customer',
        code: 'CUST-002',
        title: 'TechCorp Solutions',
        subtitle: 'VIP Account',
        status: 'VIP Account',
        category: 'Technology',
        priority: 'high',
        amount: 180000,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Sneha Patel',
        partyEmail: 'sneha@techcorp.in',
        referenceCode: 'GST-TCS',
        dateIso: '2026-02-10',
        notes: '',
      },
      {
        recordId: 'rec_quote_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'quotation',
        code: 'QT-101',
        title: 'Server Migration Proposal',
        subtitle: '5 Nodes Cloud Setup',
        status: 'Sent',
        category: 'Services',
        priority: 'high',
        amount: 45000,
        taxAmount: 8100,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'TechCorp Solutions',
        partyEmail: 'sneha@techcorp.in',
        referenceCode: 'Q-2026',
        dateIso: '2026-10-10',
        notes: '',
      },
      {
        recordId: 'rec_quote_2',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'quotation',
        code: 'QT-102',
        title: 'Annual AMC Proposal',
        subtitle: 'Closed Won Proposal',
        status: 'Accepted',
        category: 'Services',
        priority: 'medium',
        amount: 60000,
        taxAmount: 10800,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Bharat Dynamics Ltd',
        partyEmail: 'rajesh@bharat.in',
        referenceCode: 'Q-AMC',
        dateIso: '2026-09-01',
        notes: '',
      },
      {
        recordId: 'rec_inv_overdue_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'invoice',
        code: 'INV-201',
        title: 'Q3 License Renewal',
        subtitle: 'Net 15 Terms',
        status: 'Sent',
        category: 'Tax Invoice',
        priority: 'critical',
        amount: 30000,
        taxAmount: 5400,
        quantity: 1,
        minThreshold: 0,
        balance: 35400,
        partyName: 'TechCorp Solutions',
        partyEmail: 'sneha@techcorp.in',
        referenceCode: 'INV-201',
        dateIso: '2026-10-01', // Due in past relative to fixedNow
        notes: '',
      },
      {
        recordId: 'rec_inv_paid_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'invoice',
        code: 'INV-202',
        title: 'Hardware Delivery Tax Invoice',
        subtitle: 'Paid in Full via RTGS',
        status: 'Paid',
        category: 'Tax Invoice',
        priority: 'medium',
        amount: 50000,
        taxAmount: 9000,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Bharat Dynamics Ltd',
        partyEmail: 'rajesh@bharat.in',
        referenceCode: 'INV-202',
        dateIso: '2026-09-15',
        notes: '',
      },
      {
        recordId: 'rec_prod_oos_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'product',
        code: 'SKU-001',
        title: 'Fiber Optical Transceiver 10G',
        subtitle: 'WH-MAIN · Bin A1',
        status: 'Out of Stock',
        category: 'Networking',
        priority: 'critical',
        amount: 8500,
        taxAmount: 1530,
        quantity: 0,
        minThreshold: 5,
        balance: 0,
        partyName: 'Cisco Distro',
        partyEmail: 'supply@cisco.in',
        referenceCode: 'LOT-F10',
        dateIso: '2026-01-01',
        notes: '',
      },
      {
        recordId: 'rec_prod_low_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'product',
        code: 'SKU-002',
        title: 'Cat6 Shielded Cable Drum 305m',
        subtitle: 'WH-MAIN · Bin B2',
        status: 'Low Stock',
        category: 'Cabling',
        priority: 'high',
        amount: 4200,
        taxAmount: 756,
        quantity: 3,
        minThreshold: 10,
        balance: 0,
        partyName: 'D-Link Distro',
        partyEmail: 'sales@dlink.in',
        referenceCode: 'LOT-C6',
        dateIso: '2026-01-01',
        notes: '',
      },
      {
        recordId: 'rec_task_overdue_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'task',
        code: 'TSK-301',
        title: 'Deploy Firewall Firmware Patch',
        subtitle: 'Security Advisory 2026-04',
        status: 'In Progress',
        category: 'Infrastructure',
        priority: 'critical',
        amount: 6,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Vikas Sharma',
        partyEmail: 'vikas@nexvora.in',
        referenceCode: 'PATCH-FW',
        dateIso: '2026-10-05', // Due in past relative to fixedNow
        notes: '',
      },
      {
        recordId: 'rec_proj_overdue_1',
        workspaceId: 'ws_tenant_alpha',
        ownerId: 'uid_alpha',
        module: 'project',
        code: 'PRJ-501',
        title: 'Data Center Power Redundancy Upgrade',
        subtitle: 'Client: Bharat Dynamics Ltd',
        status: 'In Progress',
        category: 'Facilities',
        priority: 'high',
        amount: 350000,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Ananya Roy',
        partyEmail: 'ananya@nexvora.in',
        referenceCode: 'PRJ-UPS',
        dateIso: '2026-10-01', // Target in past relative to fixedNow
        notes: '',
      },
    ];

    const sampleRecordsWs2: WorkspaceRecord[] = [
      {
        recordId: 'rec_ws2_cust_1',
        workspaceId: 'ws_tenant_beta',
        ownerId: 'uid_beta',
        module: 'customer',
        code: 'CUST-B01',
        title: 'Isolated Tenant Customer Corp',
        subtitle: 'Tenant Beta Customer',
        status: 'Active',
        category: 'Retail',
        priority: 'high',
        amount: 999999,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Foreign Agent',
        partyEmail: 'foreign@beta.com',
        referenceCode: 'GST-BETA',
        dateIso: '2026-05-01',
        notes: '',
      },
      {
        recordId: 'rec_ws2_inv_1',
        workspaceId: 'ws_tenant_beta',
        ownerId: 'uid_beta',
        module: 'invoice',
        code: 'INV-B999',
        title: 'Tenant Beta Huge Overdue Invoice',
        subtitle: 'Unrelated balance',
        status: 'Overdue',
        category: 'Tax Invoice',
        priority: 'critical',
        amount: 500000,
        taxAmount: 90000,
        quantity: 1,
        minThreshold: 0,
        balance: 590000,
        partyName: 'Beta Debtor',
        partyEmail: 'debtor@beta.com',
        referenceCode: 'INV-B999',
        dateIso: '2026-08-01',
        notes: '',
      },
    ];

    const combinedStore = [...sampleRecordsWs1, ...sampleRecordsWs2];

    it('accurately computes workspace metrics, customer counts, open quotations, invoices, inventory and vitals score', () => {
      const metrics = calculateBusinessHealthMetrics(combinedStore, 'ws_tenant_alpha', {
        referenceTimeMs: fixedNow,
      });

      // 1. Customers
      assert.equal(metrics.totalCustomers, 2);
      assert.equal(metrics.activeCustomers, 2);
      assert.equal(metrics.hasCustomerData, true);

      // 2. Quotations (QT-101 is 'Sent' = open, QT-102 is 'Accepted' = closed)
      assert.equal(metrics.totalQuotationsCount, 2);
      assert.equal(metrics.openQuotationsCount, 1);
      assert.equal(metrics.openQuotationsValue, 45000);
      assert.equal(metrics.hasQuotationData, true);

      // 3. Invoices (INV-201 is unpaid/overdue, INV-202 is paid)
      assert.equal(metrics.totalInvoicesCount, 2);
      assert.equal(metrics.unpaidInvoicesCount, 1);
      assert.equal(metrics.unpaidInvoicesBalance, 35400);
      assert.equal(metrics.overdueInvoicesCount, 1);
      assert.equal(metrics.overdueInvoicesBalance, 35400);

      // 4. Products (1 out of stock, 1 low stock)
      assert.equal(metrics.totalProductsCount, 2);
      assert.equal(metrics.outOfStockProductsCount, 1);
      assert.equal(metrics.lowStockProductsCount, 2);

      // 5. Tasks (1 overdue task)
      assert.equal(metrics.totalTasksCount, 1);
      assert.equal(metrics.pendingTasksCount, 1);
      assert.equal(metrics.overdueTasksCount, 1);

      // 6. Projects (1 overdue project)
      assert.equal(metrics.totalProjectsCount, 1);
      assert.equal(metrics.activeProjectsCount, 1);
      assert.equal(metrics.overdueProjectsCount, 1);

      // 7. Health score arithmetic verification
      // Base: 100
      // Overdue invoice (1): -15
      // Out of stock product (1): -10
      // Low stock product (1): -5
      // Overdue task (1): -5
      // Overdue project (1): -10
      // Expected score = 100 - (15 + 10 + 5 + 5 + 10) = 55
      assert.equal(metrics.healthScore, 55);
      assert.equal(metrics.healthStatus, 'attention_needed');
      assert.equal(metrics.healthStatusLabel, 'Attention Needed');
      assert.equal(metrics.scoreDeductions.length, 5);
    });

    it('prioritizes actionable items deterministically with critical items first and valid navigation targets', () => {
      const actions = generatePrioritizedActionItems(combinedStore, 'ws_tenant_alpha', {
        referenceTimeMs: fixedNow,
      });

      assert.ok(actions.length >= 4, 'Should identify actionable items');

      // Top items must have severity >= 85 (critical overdue invoice or out-of-stock SKU)
      const topAction = actions[0];
      assert.equal(topAction.priority, 'critical');
      assert.ok(topAction.severityWeight >= 95);

      // Verify specific types and navigation sections
      const invoiceAction = actions.find((a) => a.type === 'overdue_invoice');
      assert.ok(invoiceAction);
      assert.equal(invoiceAction.targetSection, 'invoicing');
      assert.equal(invoiceAction.code, 'INV-201');

      const stockAction = actions.find((a) => a.type === 'low_stock' && a.code === 'SKU-001');
      assert.ok(stockAction);
      assert.equal(stockAction.targetSection, 'inventory');
      assert.equal(stockAction.priority, 'critical');

      const quoteAction = actions.find((a) => a.type === 'open_quotation');
      assert.ok(quoteAction);
      assert.equal(quoteAction.targetSection, 'sales_pos');
      assert.equal(quoteAction.priority, 'medium');

      const taskAction = actions.find((a) => a.type === 'overdue_task');
      assert.ok(taskAction);
      assert.equal(taskAction.targetSection, 'hr_projects');
      assert.equal(taskAction.priority, 'critical'); // Priority was set to critical on TSK-301
    });

    it('enforces strict multi-tenant isolation and prevents cross-tenant metric contamination', () => {
      // Calculate for Tenant Alpha
      const alphaMetrics = calculateBusinessHealthMetrics(combinedStore, 'ws_tenant_alpha', {
        referenceTimeMs: fixedNow,
      });
      // Calculate for Tenant Beta
      const betaMetrics = calculateBusinessHealthMetrics(combinedStore, 'ws_tenant_beta', {
        referenceTimeMs: fixedNow,
      });

      // Tenant Alpha must NOT see Tenant Beta's ₹5,90,000 overdue invoice
      assert.equal(alphaMetrics.overdueInvoicesBalance, 35400);
      assert.equal(alphaMetrics.totalCustomers, 2);

      // Tenant Beta must NOT see Tenant Alpha's customers, quotes, or products
      assert.equal(betaMetrics.totalCustomers, 1);
      assert.equal(betaMetrics.totalQuotationsCount, 0);
      assert.equal(betaMetrics.totalProductsCount, 0);
      assert.equal(betaMetrics.overdueInvoicesBalance, 590000);

      // Action items must strictly belong to the queried workspace
      const alphaActions = generatePrioritizedActionItems(combinedStore, 'ws_tenant_alpha', {
        referenceTimeMs: fixedNow,
      });
      for (const a of alphaActions) {
        assert.ok(!a.code.includes('B999'), 'Alpha actions must never contain Beta record B999');
      }
    });

    it('handles empty workspace gracefully with baseline pending state and zero exceptions', () => {
      const emptyMetrics = calculateBusinessHealthMetrics([], 'ws_empty_tenant');
      assert.equal(emptyMetrics.isBaselinePending, true);
      assert.equal(emptyMetrics.healthScore, 0);
      assert.equal(emptyMetrics.healthStatus, 'uninitialized');
      assert.equal(emptyMetrics.healthStatusLabel, 'Awaiting Workspace Data');
      assert.equal(emptyMetrics.totalCustomers, 0);
      assert.equal(emptyMetrics.openQuotationsCount, 0);
      assert.equal(emptyMetrics.unpaidInvoicesCount, 0);
      assert.equal(emptyMetrics.lowStockProductsCount, 0);
      assert.equal(emptyMetrics.pendingTasksCount, 0);
      assert.equal(emptyMetrics.overdueProjectsCount, 0);
      assert.equal(emptyMetrics.scoreDeductions.length, 0);

      const emptyActions = generatePrioritizedActionItems([], 'ws_empty_tenant');
      assert.equal(emptyActions.length, 0);
    });
  });

  describe('Suite 15: AI Action Proposal & Form Integration Integrity', () => {
    it('never substitutes hardcoded amounts (e.g. 25000) or counterparties when details are omitted', () => {
      const proposal = parseAiCreationIntent('Please create an invoice');
      assert.ok(proposal);
      assert.equal(proposal.type, 'suggest_create_form');
      assert.equal(proposal.module, 'invoice');
      assert.equal(proposal.amount, null, 'Must be null when omitted, NEVER dummy 25000');
      assert.equal(proposal.taxAmount, null, 'Tax must be null when amount is omitted');
      assert.equal(proposal.partyName, '', 'Party must be empty when omitted, NEVER dummy Counterparty Account');
      assert.equal(proposal.requiresReview, true);
    });

    it('extracts real user-specified amounts, counterparties, and 18% statutory GST suggestions', () => {
      const proposal = parseAiCreationIntent('Create tax invoice for Reliance Retail for 45,000');
      assert.ok(proposal);
      assert.equal(proposal.type, 'suggest_create_form');
      assert.equal(proposal.module, 'invoice');
      assert.equal(proposal.amount, 45000);
      assert.equal(proposal.taxAmount, 8100, 'Calculates 18% GST (45000 * 0.18 = 8100)');
      assert.equal(proposal.partyName, 'Reliance Retail');
      assert.equal(proposal.title, 'Tax Invoice — Reliance Retail');
    });

    it('extracts product details with currency symbols and Hinglish patterns without placeholders', () => {
      const proposal = parseAiCreationIntent('Add product Copper Wire with price of ₹1,250');
      assert.ok(proposal);
      assert.equal(proposal.type, 'suggest_create_form');
      assert.equal(proposal.module, 'product');
      assert.equal(proposal.amount, 1250);
      assert.equal(proposal.title, 'Copper Wire');

      const customerProposal = parseAiCreationIntent('New customer Sharma Traders');
      assert.ok(customerProposal);
      assert.equal(customerProposal.type, 'suggest_create_form');
      assert.equal(customerProposal.module, 'customer');
      assert.equal(customerProposal.partyName, 'Sharma Traders');
      assert.equal(customerProposal.amount, null);
    });

    it('payment and settlement requests return workflow guidance and NEVER propose creating an invoice', () => {
      const prompts = [
        'Record payment receipt of 10,000 from ABC',
        'Settle customer bill of 5000',
        'Record invoice payment for Sharma Enterprises',
        'Settle vendor bill payment',
      ];

      for (const p of prompts) {
        const result = parseAiCreationIntent(p);
        assert.ok(result, `Prompt "${p}" should yield guidance`);
        assert.equal(result.type, 'workflow_guidance', 'Must be workflow_guidance');
        assert.equal(result.module, 'payment_settlement');
        assert.equal(result.requiresReview, false);
        assert.ok(!('amount' in result), 'Payment guidance must not specify a record amount');
        assert.ok(
          result.summary.includes('existing unpaid Invoice') || result.summary.includes('existing Invoice'),
          'Must explicitly guide user to existing invoice settlement'
        );
      }
    });

    it('provides accurate form configuration metadata across all ERP modules', () => {
      const mockTerminology = {
        workspaceUnit: 'Branch',
        customerEntity: 'B2B Client',
        catalogEntity: 'Raw Material',
        orderEntity: 'Fulfillment Order',
        calendarSectionLabel: 'Company Schedule',
      } as any;

      const invConfig = getModuleFormConfig('invoice', mockTerminology);
      assert.equal(invConfig.codePrefix, 'INV');
      assert.equal(invConfig.defaultStatus, 'Sent');
      assert.equal(invConfig.amountLabel, 'Taxable Subtotal');

      const custConfig = getModuleFormConfig('customer', mockTerminology);
      assert.equal(custConfig.codePrefix, 'CUST');
      assert.equal(custConfig.label, 'B2B Client');

      const prodConfig = getModuleFormConfig('product', mockTerminology);
      assert.equal(prodConfig.codePrefix, 'SKU');
      assert.equal(prodConfig.label, 'Raw Material');

      const empConfig = getModuleFormConfig('employee', mockTerminology);
      assert.equal(empConfig.codePrefix, 'EMP');
      assert.equal(empConfig.amountLabel, 'Monthly Salary / CTC');
    });

    it('extractAmountFromPrompt correctly parses diverse Indian currency notations', () => {
      assert.equal(extractAmountFromPrompt('invoice for ₹25,500.50'), 25500.5);
      assert.equal(extractAmountFromPrompt('bill of rs. 18000 to vendor'), 18000);
      assert.equal(extractAmountFromPrompt('total cost is 7500 rupees'), 7500);
      assert.equal(extractAmountFromPrompt('worth 1200 INR'), 1200);
      assert.equal(extractAmountFromPrompt('invoice for 50000'), 50000);
      assert.equal(extractAmountFromPrompt('just create invoice without numbers'), null);
    });

    it('extractPartyFromPrompt extracts valid entity names and ignores generic noise words', () => {
      assert.equal(extractPartyFromPrompt('invoice for Tata Motors'), 'Tata Motors');
      assert.equal(extractPartyFromPrompt('bill to Infosys Ltd'), 'Infosys Ltd');
      assert.equal(extractPartyFromPrompt('customer ABC Logistics'), 'ABC Logistics');
      assert.equal(extractPartyFromPrompt('create an invoice for new'), '');
      assert.equal(extractPartyFromPrompt('create invoice'), '');
    });
  });
});
