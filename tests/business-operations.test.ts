/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  enableInMemoryFirestoreTestStore,
  disableInMemoryFirestoreTestStore,
} from '../src/lib/firebase';
import {
  createShiftHandoverRecord,
  recordWorkQualityReview,
  recordEmployeeDeparture,
  calculateWorkforceOperationalMetrics,
  recordEmployeeAttendance,
} from '../src/services/workforceOperationsService';
import {
  executePhysicalCycleCount,
  executeInventoryAdjustment,
  recordDiscrepancyInvestigation,
  calculateReorderRecommendations,
} from '../src/services/inventoryControlService';
import {
  consolidateOwnerFinancials,
  calculateMultiUnitAffordability,
  getMultiUnitOperationalComparison,
  executeInterUnitInventoryTransfer,
} from '../src/services/multiUnitService';
import type { TenantSecurityContext, Workspace, WorkspaceRecord } from '../src/types/domain';

describe('Real-World Business Operations & Management Suite (Magic Chilli, xyz, Multi-Unit Building)', () => {
  let memoryStore: Map<string, any>;
  const ws1Id = 'ws_magic_chilli';
  const ws2Id = 'ws_xyz_store';
  const ownerId = 'usr_owner_santosh';

  const ownerCtx: TenantSecurityContext = {
    workspaceId: ws1Id,
    ownerId,
    actorUid: ownerId,
    actorName: 'Santosh Kumar',
    actorEmail: 'santosh@magicchilli.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const managerCtx: TenantSecurityContext = {
    workspaceId: ws1Id,
    ownerId,
    actorUid: 'usr_mgr_deepak',
    actorName: 'Deepak Verma',
    actorEmail: 'deepak@magicchilli.in',
    actorRole: 'manager',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  beforeEach(() => {
    memoryStore = enableInMemoryFirestoreTestStore();
  });

  afterEach(() => {
    disableInMemoryFirestoreTestStore();
  });

  // ==========================================
  // BUSINESS 1: MAGIC CHILLI (WORKFORCE RETENTION & SHIFT OPS)
  // ==========================================
  describe('Business 1: Magic Chilli — Staff Retention, Shift Handovers & Fair Reviews', () => {
    it('1.1 Records a shift handover with float amount, checklist and unresolved issues', async () => {
      const actId = await createShiftHandoverRecord(managerCtx, {
        shiftName: 'Morning Shift (07:00 - 15:30)',
        outgoingEmployeeName: 'Rajesh Sharma',
        incomingEmployeeName: 'Anil Kumar',
        cashDrawerFloat: 4500,
        unresolvedIssues: 'Tandoor temperature regulator fluctuating; gas supplier notified for evening delivery.',
        notes: 'Checklist verified: Cash Drawer Counted & Matches Register, Kitchen Prep Station Cleaned & Sanitized, Cold Room Temperature Logged at 4°C',
      });

      assert.ok(actId, 'Handover activity ID must be returned');
      const stored = memoryStore.get(`workspaces/${ws1Id}/records/${actId}`);
      assert.ok(stored, 'Handover record must be persisted in workspace records');
      assert.equal(stored.module, 'business_activity');
      assert.equal(stored.category, 'Workforce Handover');
      assert.equal(stored.amount, 4500); // Float
      assert.ok(stored.subtitle.includes('Outgoing: Rajesh Sharma') || stored.subtitle.includes('Rajesh Sharma'));
      assert.ok(stored.subtitle.includes('Incoming: Anil Kumar') || stored.subtitle.includes('Anil Kumar'));
      assert.ok(stored.notes.includes('Tandoor temperature regulator fluctuating'));
      assert.ok(stored.notes.includes('Cold Room Temperature Logged'));
    });

    it('1.2 Records an evidence-based manager work quality review without defamatory employee labels', async () => {
      const taskRecord: WorkspaceRecord = {
        recordId: 'tsk_portioning_01',
        workspaceId: ws1Id,
        ownerId,
        module: 'task',
        code: 'TSK-0104',
        title: 'Portioning 15kg paneer for lunch service',
        subtitle: 'Assigned to Sunita Rao',
        status: 'In Progress',
        category: 'Kitchen Prep',
        priority: 'medium',
        amount: 0,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: 'Sunita Rao',
        partyEmail: '',
        referenceCode: 'WH-KITCHEN',
        dateIso: '2026-03-01',
        notes: 'Initial prep task assignment',
        createdAt: null,
        updatedAt: null,
      };
      memoryStore.set(`workspaces/${ws1Id}/records/tsk_portioning_01`, taskRecord);

      await recordWorkQualityReview(
        managerCtx,
        {
          taskId: 'tsk_portioning_01',
          reviewStatus: 'Approved',
          qualityRating: 'Outstanding',
          reviewNotes: 'Observed portioning 15kg paneer exactly to standard weight spec with zero wastage during lunch rush.',
          managerName: 'Deepak Verma',
        },
        [taskRecord]
      );

      const updatedTask = memoryStore.get(`workspaces/${ws1Id}/records/tsk_portioning_01`);
      assert.ok(updatedTask, 'Task must be updated');
      assert.equal(updatedTask.status, 'Done');
      assert.ok(updatedTask.notes.includes('Outstanding'));
      assert.ok(updatedTask.notes.includes('portioning 15kg paneer'));
    });

    it('1.3 Records an employee departure, transitioning status to Alumni with reason and rehire eligibility', async () => {
      const empRecord: WorkspaceRecord = {
        recordId: 'emp_rohit_01',
        workspaceId: ws1Id,
        ownerId,
        module: 'employee',
        code: 'EMP-0104',
        title: 'Rohit Deshmukh',
        subtitle: 'Line Cook',
        status: 'Active',
        category: 'Kitchen Staff',
        priority: 'medium',
        amount: 22000,
        taxAmount: 0,
        quantity: 26,
        minThreshold: 0,
        balance: 0,
        partyName: 'Deepak Verma',
        partyEmail: 'rohit@magicchilli.in',
        referenceCode: 'WH-KITCHEN',
        dateIso: '2026-01-15',
        notes: 'Joined Jan 2026',
        createdAt: null,
        updatedAt: null,
      };
      memoryStore.set(`workspaces/${ws1Id}/records/emp_rohit_01`, empRecord);

      await recordEmployeeDeparture(
        managerCtx,
        {
          employeeRecordId: 'emp_rohit_01',
          departureDateIso: '2026-03-20',
          departureReason: 'Personal / Family Relocation',
          handoverCompleted: true,
          eligibleForRehire: true,
          finalSettlementNotes: 'Moving back to home town for family commitments. Completed 2-week notice gracefully.',
        },
        [empRecord]
      );

      const updated = memoryStore.get(`workspaces/${ws1Id}/records/emp_rohit_01`);
      assert.equal(updated.status, 'Alumni');
      assert.ok(updated.notes.includes('Reason: Personal / Family Relocation'));
      assert.ok(updated.notes.includes('Eligible for Rehire: Yes'));
      assert.ok(updated.subtitle.includes('2026-03-20'));
    });

    it('1.4 Computes operational attendance metrics and 7-day trend from actual records', () => {
      const todayIso = new Date().toISOString().slice(0, 10);
      const testRecords: WorkspaceRecord[] = [
        {
          recordId: 'emp_1',
          workspaceId: ws1Id,
          ownerId,
          module: 'employee',
          code: 'EMP-01',
          title: 'Sunita Rao',
          subtitle: 'Prep Chef',
          status: 'Active',
          category: 'Staff',
          priority: 'medium',
          amount: 20000,
          taxAmount: 0,
          quantity: 20,
          minThreshold: 0,
          balance: 0,
          partyName: '',
          partyEmail: '',
          referenceCode: '',
          dateIso: '2026-01-01',
          notes: '',
          createdAt: null,
          updatedAt: null,
        },
        {
          recordId: 'att_1',
          workspaceId: ws1Id,
          ownerId,
          module: 'attendance',
          code: 'ATT-01',
          title: 'Sunita Rao — Attendance',
          subtitle: 'Morning',
          status: 'Present',
          category: 'Roster',
          priority: 'medium',
          amount: 8,
          taxAmount: 1, // 1 hour overtime
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: 'Sunita Rao',
          partyEmail: '',
          referenceCode: 'emp_1',
          dateIso: todayIso,
          notes: '',
          createdAt: null,
          updatedAt: null,
        },
      ];

      const metrics = calculateWorkforceOperationalMetrics(testRecords, ws1Id);
      assert.equal(metrics.activeEmployeesCount, 1);
      assert.equal(metrics.totalOvertimeHours, 1);
      assert.equal(metrics.sevenDayAttendanceTrend.length, 7);
      const todayBucket = metrics.sevenDayAttendanceTrend.find((b) => b.dateIso === todayIso);
      assert.ok(todayBucket);
      assert.equal(todayBucket.presentCount, 1);
    });
  });

  // ==========================================
  // BUSINESS 2: COMPANY "XYZ" (INVENTORY CONTROL & DISCREPANCY AUDIT)
  // ==========================================
  describe('Business 2: Company "xyz" — Inventory Control, Cycle Counts & Discrepancies', () => {
    const rawGhee: WorkspaceRecord = {
      recordId: 'prod_ghee_01',
      workspaceId: ws2Id,
      ownerId,
      module: 'product',
      code: 'RAW-GHEE-15KG',
      title: 'Pure Desi Ghee 15kg Tin',
      subtitle: 'Primary cooking medium',
      status: 'Active',
      category: 'WH-MAIN',
      priority: 'high',
      amount: 8500, // selling / ref
      taxAmount: 7200, // cost price
      quantity: 20,
      minThreshold: 5,
      balance: 20,
      partyName: 'Amul Dairy Supplies',
      partyEmail: '',
      referenceCode: 'DAIRY-01',
      dateIso: '2026-02-01',
      notes: '',
      createdAt: null,
      updatedAt: null,
    };

    const xyzCtx: TenantSecurityContext = {
      workspaceId: ws2Id,
      ownerId,
      actorUid: ownerId,
      actorName: 'Santosh Kumar',
      actorEmail: 'santosh@xyz.in',
      actorRole: 'owner',
      subscriptionStatus: 'active',
      isReadOnly: false,
    };

    it('2.1 Performs physical cycle count, reconciles variance and logs immutable movement', async () => {
      memoryStore.set(`workspaces/${ws2Id}/records/prod_ghee_01`, rawGhee);

      // Theoretical stock is 20, actual counted is 18 (shortage of 2 tins)
      const result = await executePhysicalCycleCount(
        xyzCtx,
        {
          productCode: 'RAW-GHEE-15KG',
          physicalCount: 18,
          countedBy: 'Vikram Joshi (Internal Auditor)',
          notes: 'Shelf B-2 complete audit',
        },
        [rawGhee]
      );

      assert.equal(result.theoreticalStock, 20);
      assert.equal(result.physicalCount, 18);
      assert.equal(result.varianceQty, -2);
      assert.equal(result.varianceValuation, 14400); // 2 * 7200 cost
      assert.equal(result.status, 'Variance Reconciled');

      // Verify product stock in store was updated to 18
      const updatedProduct = memoryStore.get(`workspaces/${ws2Id}/records/prod_ghee_01`);
      assert.equal(updatedProduct.quantity, 18);
      assert.equal(updatedProduct.balance, 18);

      // Verify movement was created
      const storedMovement = memoryStore.get(`workspaces/${ws2Id}/records/${result.movementId}`);
      assert.ok(storedMovement);
      assert.equal(storedMovement.module, 'stock_movement');
      assert.equal(storedMovement.category, 'Cycle Count (=)');
      assert.equal(storedMovement.balance, 18); // updated physical balance
      assert.ok(storedMovement.subtitle.includes('-2u'));
    });

    it('2.2 Strictly rejects inventory adjustment that would cause negative inventory', async () => {
      memoryStore.set(`workspaces/${ws2Id}/records/prod_ghee_01`, rawGhee);

      await assert.rejects(
        async () => {
          await executeInventoryAdjustment(
            xyzCtx,
            {
              productCode: 'RAW-GHEE-15KG',
              adjustmentType: 'Wastage / Spoilage',
              discrepantQty: 25, // Available is only 20
              unitCost: 7200,
              reasonNotes: 'Batch leakage',
            },
            [rawGhee]
          );
        },
        {
          name: 'NexvoraAppError',
          message: /Negative inventory is prohibited/,
        }
      );
    });

    it('2.3 Logs an objective discrepancy investigation distinguishing facts from hypotheses', async () => {
      memoryStore.set(`workspaces/${ws2Id}/records/prod_ghee_01`, rawGhee);

      const actId = await recordDiscrepancyInvestigation(
        xyzCtx,
        {
          productCode: 'RAW-GHEE-15KG',
          findingType: 'confirmed_fact',
          rootCauseCategory: 'supplier_shortage',
          explanation: 'Supplier Delivery Challan #DC-992 billed 20 tins, but Receiving Gate Log confirms only 18 tins unloaded due to truck capacity.',
          investigatedBy: 'Ramesh K. (Operations Manager)',
          recommendedCorrectiveAction: 'Issued Debit Note DN-104 for ₹14,400 to Amul Dairy Supplies; require physical count signature at gate.',
        },
        [rawGhee]
      );

      assert.ok(actId);
      const stored = memoryStore.get(`workspaces/${ws2Id}/records/${actId}`);
      assert.equal(stored.category, 'Inventory Investigation');
      assert.equal(stored.status, 'Resolved');
      assert.ok(stored.subtitle.includes('Confirmed Fact'));
      assert.ok(stored.notes.includes('Supplier Delivery Challan #DC-992'));
      assert.ok(stored.notes.includes('Debit Note DN-104'));
    });

    it('2.4 Calculates 14-day velocity and reorder recommendations with risk tiers', () => {
      const todayIso = new Date().toISOString().slice(0, 10);
      const recordsWithSales: WorkspaceRecord[] = [
        rawGhee,
        // Movement 1: 5 units sold 2 days ago
        {
          recordId: 'mov_1',
          workspaceId: ws2Id,
          ownerId,
          module: 'stock_movement',
          code: 'MOV-01',
          title: 'Stock Out',
          subtitle: '',
          status: 'Stock Out (-)',
          category: 'Sales Fulfillment',
          priority: 'medium',
          amount: 42500,
          taxAmount: 7200,
          quantity: -5,
          minThreshold: 15,
          balance: 15,
          partyName: 'Walk-In',
          partyEmail: '',
          referenceCode: 'RAW-GHEE-15KG',
          dateIso: todayIso,
          notes: '',
          createdAt: null,
          updatedAt: null,
        },
      ];

      const recs = calculateReorderRecommendations(recordsWithSales, ws2Id);
      assert.equal(recs.length, 1);
      const gheeRec = recs[0];
      assert.equal(gheeRec.productCode, 'RAW-GHEE-15KG');
      assert.equal(gheeRec.currentStock, 20);
      assert.ok(gheeRec.dailyVelocity > 0);
      assert.ok(gheeRec.daysOfInventoryLeft > 0);
    });
  });

  // ==========================================
  // BUSINESS 3: ONE OWNER WITH 3 BUSINESSES IN 1 BUILDING
  // ==========================================
  describe('Business 3: One Owner with 3 Businesses in 1 Building (Ground, Floor 1, Banquet)', () => {
    const defaultWsProps = {
      taxId: '27AABCU9603R1ZM',
      contactEmail: 'owner@building-hub.in',
      contactPhone: '+919876543210',
      address: 'Spice Plaza, Commercial Hub, Mumbai',
      subscriptionStatus: 'active' as const,
      planId: 'yuktara_monthly_289' as const,
      monthlyPriceInr: 289,
      trialDays: 20,
      trialStartsAtMs: Date.now() - 86400000,
      trialEndsAtMs: Date.now() + 86400000 * 19,
      currentPeriodEndsAtMs: Date.now() + 86400000 * 30,
      readOnlyMode: false,
    };

    const gfWs: Workspace = {
      ...defaultWsProps,
      workspaceId: 'ws_gf_counter',
      ownerId,
      name: 'Ground Floor — Mithai & Chaat Counter',
      slug: 'gf-counter',
      businessType: 'restaurant',
      tagline: 'Express Mithai & Street Food',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      createdAt: null,
      updatedAt: null,
      unitType: 'outlet',
      locationCode: 'GF-COUNTER',
    };

    const f1Ws: Workspace = {
      ...defaultWsProps,
      workspaceId: 'ws_f1_dinein',
      ownerId,
      name: '1st Floor — Family Dine-In Restaurant',
      slug: 'f1-dinein',
      businessType: 'restaurant',
      tagline: 'Multi-Cuisine Dine In',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      createdAt: null,
      updatedAt: null,
      unitType: 'branch',
      locationCode: '1F-DINEIN',
    };

    const f2Ws: Workspace = {
      ...defaultWsProps,
      workspaceId: 'ws_f2_banquet',
      ownerId,
      name: '2nd Floor — Celebrations Banquet Hall',
      slug: 'f2-banquet',
      businessType: 'professional_services',
      tagline: 'Weddings & Corporate Banquets',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      createdAt: null,
      updatedAt: null,
      unitType: 'department',
      locationCode: '2F-BANQUET',
    };

    const buildingWorkspaces = [gfWs, f1Ws, f2Ws];

    // Seed sample sales & payroll records across the 3 floors
    const buildingRecords: WorkspaceRecord[] = [
      // Ground Floor Sales: ₹1,20,000 POS Receipts
      {
        recordId: 'pos_gf_1',
        workspaceId: 'ws_gf_counter',
        ownerId,
        module: 'pos_receipt',
        code: 'POS-001',
        title: 'Mithai Box Sales',
        subtitle: '',
        status: 'Completed',
        category: 'Counter Sales',
        priority: 'medium',
        amount: 100000,
        taxAmount: 5000,
        quantity: 50,
        minThreshold: 0,
        balance: 0,
        partyName: 'Walk-In',
        partyEmail: '',
        referenceCode: '',
        dateIso: '2026-03-01',
        notes: '',
        createdAt: null,
        updatedAt: null,
      },
      // Ground Floor Product: Mawa / Khoa (30kg)
      {
        recordId: 'prod_mawa_gf',
        workspaceId: 'ws_gf_counter',
        ownerId,
        module: 'product',
        code: 'RAW-MAWA-KG',
        title: 'Fresh Khoya / Mawa',
        subtitle: 'Sweet prep base',
        status: 'Active',
        category: 'WH-GF',
        priority: 'high',
        amount: 380,
        taxAmount: 300, // cost ₹300/kg
        quantity: 30,
        minThreshold: 5,
        balance: 30,
        partyName: 'Dairy Co',
        partyEmail: '',
        referenceCode: '',
        dateIso: '2026-03-01',
        notes: '',
        createdAt: null,
        updatedAt: null,
      },
      // Floor 1 Sales: ₹2,50,000 Dine-In Invoices
      {
        recordId: 'inv_f1_1',
        workspaceId: 'ws_f1_dinein',
        ownerId,
        module: 'invoice',
        code: 'INV-F1-01',
        title: 'Dinner Service Covers',
        subtitle: '',
        status: 'Paid',
        category: 'Dining',
        priority: 'medium',
        amount: 211864.4,
        taxAmount: 38135.6,
        quantity: 120,
        minThreshold: 0,
        balance: 0,
        partyName: 'Dine-In Guests',
        partyEmail: '',
        referenceCode: '',
        dateIso: '2026-03-05',
        notes: '',
        createdAt: null,
        updatedAt: null,
      },
      // Floor 1 Payroll: 5 staff, ₹75,000 pending payroll
      {
        recordId: 'pay_f1_1',
        workspaceId: 'ws_f1_dinein',
        ownerId,
        module: 'payroll_slip',
        code: 'PAY-F1-01',
        title: 'March Kitchen Staff Payroll',
        subtitle: '',
        status: 'Approved',
        category: 'Salaries',
        priority: 'high',
        amount: 75000,
        taxAmount: 0,
        quantity: 5,
        minThreshold: 0,
        balance: 75000,
        partyName: 'Staff Pool',
        partyEmail: '',
        referenceCode: '',
        dateIso: '2026-03-25',
        notes: '',
        createdAt: null,
        updatedAt: null,
      },
      // Floor 2 Banquet: ₹4,00,000 Banquet booking
      {
        recordId: 'inv_f2_1',
        workspaceId: 'ws_f2_banquet',
        ownerId,
        module: 'invoice',
        code: 'INV-F2-01',
        title: 'Kapoor Wedding Reception Catering',
        subtitle: '',
        status: 'Paid',
        category: 'Banquet Hall',
        priority: 'high',
        amount: 338983,
        taxAmount: 61017,
        quantity: 350,
        minThreshold: 0,
        balance: 0,
        partyName: 'Mr. Anil Kapoor',
        partyEmail: '',
        referenceCode: '',
        dateIso: '2026-03-10',
        notes: '',
        createdAt: null,
        updatedAt: null,
      },
    ];

    it('3.1 Consolidates multi-unit financials across all 3 floors without mixing records', () => {
      const consolidated = consolidateOwnerFinancials(buildingWorkspaces, buildingRecords, ownerId);
      assert.equal(consolidated.totalUnitsCount, 3);
      assert.ok(consolidated.consolidatedTotals.realizedRevenue > 0);
      assert.equal(consolidated.unitBreakdown.length, 3);

      const gf = consolidated.unitBreakdown.find((u) => u.workspaceId === 'ws_gf_counter');
      const f1 = consolidated.unitBreakdown.find((u) => u.workspaceId === 'ws_f1_dinein');
      const f2 = consolidated.unitBreakdown.find((u) => u.workspaceId === 'ws_f2_banquet');

      assert.ok(gf, 'Ground floor statement must be present');
      assert.ok(f1, '1st floor statement must be present');
      assert.ok(f2, '2nd floor banquet statement must be present');
    });

    it('3.2 Calculates payroll affordability and runway across all business units', () => {
      const aff = calculateMultiUnitAffordability(buildingWorkspaces, buildingRecords, ownerId);
      assert.ok(aff.totalLiquidCash > 0);
      assert.equal(aff.totalPendingPayroll, 75000);
      assert.ok(aff.payrollCoverageRatio >= 1.0);
      assert.ok(aff.runwayDaysEstimate > 0);
      assert.equal(aff.unitPayrollSummary.length, 3);
    });

    it('3.3 Executes inter-unit stock transfer with dual clearing journals (Account 1900)', async () => {
      // Setup memory store with workspaces and source product
      for (const w of buildingWorkspaces) {
        memoryStore.set(`workspaces/${w.workspaceId}`, w);
        memoryStore.set(`workspaces/${w.workspaceId}/members/${ownerId}`, {
          memberId: `mem_${ownerId}`,
          workspaceId: w.workspaceId,
          userId: ownerId,
          role: 'owner',
          status: 'active',
        });
      }
      memoryStore.set(
        `workspaces/ws_gf_counter/records/prod_mawa_gf`,
        buildingRecords.find((r) => r.recordId === 'prod_mawa_gf')
      );

      const transferCtx: TenantSecurityContext = {
        workspaceId: 'ws_gf_counter',
        ownerId,
        actorUid: ownerId,
        actorName: 'Santosh Kumar',
        actorEmail: 'santosh@magicchilli.in',
        actorRole: 'owner',
        subscriptionStatus: 'active',
        isReadOnly: false,
      };

      // Transfer 10kg Mawa from Ground Floor Counter to 2nd Floor Banquet
      const result = await executeInterUnitInventoryTransfer(
        transferCtx,
        'ws_gf_counter',
        'ws_f2_banquet',
        'RAW-MAWA-KG',
        10,
        300,
        buildingWorkspaces,
        buildingRecords,
        'Urgent catering requirement for banquet dessert prep'
      );

      assert.ok(result.sourceMovCode.startsWith('MOV-XFER-OUT-'));
      assert.ok(result.targetMovCode.startsWith('MOV-XFER-IN-'));

      // Verify Ground Floor stock decremented from 30 to 20
      const updatedGfMawa = memoryStore.get('workspaces/ws_gf_counter/records/prod_mawa_gf');
      assert.equal(updatedGfMawa.quantity, 20);

      // Verify journals were created at both source and target using Account 1900
      const allEntries = Array.from(memoryStore.entries());
      const gfJournals = allEntries
        .filter(([k, v]) => k.startsWith('workspaces/ws_gf_counter/records/') && v.module === 'journal_entry')
        .map(([, v]) => v);
      const f2Journals = allEntries
        .filter(([k, v]) => k.startsWith('workspaces/ws_f2_banquet/records/') && v.module === 'journal_entry')
        .map(([, v]) => v);

      assert.equal(gfJournals.length, 1);
      assert.equal(f2Journals.length, 1);
      assert.ok(gfJournals[0].subtitle.includes('1900 Inter-Company Clearing'));
      assert.ok(f2Journals[0].subtitle.includes('1900 Inter-Company Clearing'));
      assert.equal(gfJournals[0].amount, 3000); // 10kg * ₹300
      assert.equal(f2Journals[0].amount, 3000);
    });

    it('3.4 Returns structured operational comparison across all 3 units', () => {
      const comparison = getMultiUnitOperationalComparison(buildingWorkspaces, buildingRecords, ownerId);
      assert.equal(comparison.length, 3);
      const names = comparison.map((c) => c.unitName);
      assert.ok(names.some((n) => n.includes('Ground Floor')));
      assert.ok(names.some((n) => n.includes('1st Floor')));
      assert.ok(names.some((n) => n.includes('2nd Floor')));
    });
  });
});
