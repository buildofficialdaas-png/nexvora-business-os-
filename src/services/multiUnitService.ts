/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from '../lib/firebase.ts';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors.ts';
import { roundToTwoDecimals } from '../lib/indiaBusiness.ts';
import { generateSafeId, sanitizeString, withTenantWriteGuard } from '../security/primitives.ts';
import type {
  TenantSecurityContext,
  Workspace,
  WorkspaceRecord,
} from '../types/domain.ts';
import { calculateFinancialTruthStatement, type FinancialTruthStatement } from './financialTruthService.ts';
import { assertLiveActorMembership, writeAuditLog } from './workspaceService.ts';

export interface MultiUnitConsolidatedReport {
  asOfIso: string;
  ownerId: string;
  totalUnitsCount: number;
  consolidatedTotals: {
    realizedRevenue: number;
    accruedReceivables: number;
    netRevenue: number;
    totalCashOutflow: number;
    accountsPayableBills: number;
    approvedPayrollDue: number;
    totalCurrentLiabilities: number;
    paidPayrollDisbursed: number;
    netRealizedOperatingProfit: number;
    netCashFlow: number;
  };
  unitBreakdown: Array<{
    workspaceId: string;
    unitName: string;
    unitType: string;
    locationCode: string;
    parentWorkspaceId?: string;
    statement: FinancialTruthStatement;
  }>;
}

/**
 * Consolidates financial statements across all business units and outlets owned by the authenticated owner.
 * Strictly verifies owner authority over every unit and preserves unit-level isolation.
 */
export function consolidateOwnerFinancials(
  workspaces: Workspace[],
  allRecords: WorkspaceRecord[],
  ownerId: string
): MultiUnitConsolidatedReport {
  if (!ownerId) {
    throw new NexvoraAppError('AUTH_REQUIRED', 'Owner ID is required for consolidated financial reporting.');
  }

  // Filter workspaces strictly owned by this owner
  const ownedUnits = workspaces.filter((w) => w && w.ownerId === ownerId);

  const unitBreakdown: MultiUnitConsolidatedReport['unitBreakdown'] = [];

  let sumRealizedRevenue = 0;
  let sumAccruedReceivables = 0;
  let sumNetRevenue = 0;
  let sumCashOutflow = 0;
  let sumApBills = 0;
  let sumApprovedPayrollDue = 0;
  let sumTotalCurrentLiabilities = 0;
  let sumPaidPayroll = 0;
  let sumNetRealizedProfit = 0;
  let sumNetCashFlow = 0;

  for (const unit of ownedUnits) {
    const unitRecords = allRecords.filter((r) => r && r.workspaceId === unit.workspaceId);
    const stmt = calculateFinancialTruthStatement(unitRecords, unit.workspaceId, unit.currency || 'INR');

    sumRealizedRevenue += stmt.revenue.realizedRevenue;
    sumAccruedReceivables += stmt.revenue.accruedReceivables;
    sumNetRevenue += stmt.revenue.netRevenue;
    sumCashOutflow += stmt.operatingCosts.totalRealizedCashOutflow;
    sumApBills += stmt.liabilities.accountsPayableBills;
    sumApprovedPayrollDue += stmt.liabilities.approvedPayrollDue;
    sumTotalCurrentLiabilities += stmt.liabilities.totalCurrentLiabilities;
    sumPaidPayroll += stmt.payroll.paidPayrollDisbursed;
    sumNetRealizedProfit += stmt.profitability.netRealizedOperatingProfit;
    sumNetCashFlow += stmt.treasury.netCashFlow;

    unitBreakdown.push({
      workspaceId: unit.workspaceId,
      unitName: unit.name,
      unitType: unit.unitType || 'headquarters',
      locationCode: unit.locationCode || unit.slug,
      parentWorkspaceId: unit.parentWorkspaceId,
      statement: stmt,
    });
  }

  return {
    asOfIso: new Date().toISOString(),
    ownerId,
    totalUnitsCount: ownedUnits.length,
    consolidatedTotals: {
      realizedRevenue: roundToTwoDecimals(sumRealizedRevenue),
      accruedReceivables: roundToTwoDecimals(sumAccruedReceivables),
      netRevenue: roundToTwoDecimals(sumNetRevenue),
      totalCashOutflow: roundToTwoDecimals(sumCashOutflow),
      accountsPayableBills: roundToTwoDecimals(sumApBills),
      approvedPayrollDue: roundToTwoDecimals(sumApprovedPayrollDue),
      totalCurrentLiabilities: roundToTwoDecimals(sumTotalCurrentLiabilities),
      paidPayrollDisbursed: roundToTwoDecimals(sumPaidPayroll),
      netRealizedOperatingProfit: roundToTwoDecimals(sumNetRealizedProfit),
      netCashFlow: roundToTwoDecimals(sumNetCashFlow),
    },
    unitBreakdown,
  };
}

/**
 * Executes an auditable, explicit inter-unit inventory transfer between two authorized outlets/branches.
 * Atomically deducts stock from source, adds to destination, and posts dual inter-company clearing journals.
 * Never silently mixes stock balances.
 */
export async function executeInterUnitInventoryTransfer(
  ctx: TenantSecurityContext,
  sourceWorkspaceId: string,
  targetWorkspaceId: string,
  productCode: string,
  qty: number,
  unitCost: number,
  allWorkspaces: Workspace[],
  allRecords: WorkspaceRecord[],
  notes?: string
): Promise<{ sourceMovCode: string; targetMovCode: string }> {
  return withTenantWriteGuard(ctx, sourceWorkspaceId, 'module:write', async () => {
    await assertLiveActorMembership(ctx, sourceWorkspaceId);

    if (ctx.actorRole !== 'owner' && ctx.actorRole !== 'admin') {
      throw new NexvoraAppError('FOUNDER_AUTHORITY_REQUIRED', 'Only Business Owners or Admins can transfer inventory between business units.');
    }

    if (sourceWorkspaceId === targetWorkspaceId) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Source and target business units cannot be identical for inter-unit transfers.');
    }

    if (!Number.isFinite(qty) || qty <= 0) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Transfer quantity must be greater than zero.');
    }

    // Verify both workspaces belong to the same owner
    const srcWs = allWorkspaces.find((w) => w.workspaceId === sourceWorkspaceId);
    const tgtWs = allWorkspaces.find((w) => w.workspaceId === targetWorkspaceId);

    if (!srcWs || !tgtWs) {
      throw new NexvoraAppError('NOT_FOUND', 'Source or target business unit workspace not found.');
    }

    if (srcWs.ownerId !== ctx.ownerId || tgtWs.ownerId !== ctx.ownerId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cannot transfer inventory across workspaces with different owners.');
    }

    const cleanCode = sanitizeString(productCode, 50).trim().toLowerCase();

    // Find source product
    const sourceProduct = allRecords.find(
      (r) => r.workspaceId === sourceWorkspaceId && r.module === 'product' && r.code.trim().toLowerCase() === cleanCode
    );

    if (!sourceProduct) {
      throw new NexvoraAppError('NOT_FOUND', `Product SKU ${productCode} not found in source unit ${srcWs.name}.`);
    }

    if (sourceProduct.quantity < qty) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Insufficient stock in ${srcWs.name}: available ${sourceProduct.quantity}, requested ${qty}.`
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const cost = Math.max(0, unitCost || sourceProduct.taxAmount || 0);
    const transferValuation = roundToTwoDecimals(qty * cost);

    const batch = writeBatch(db);

    // 1. Deduct from Source Unit
    const nextSourceStock = roundToTwoDecimals(sourceProduct.quantity - qty);
    batch.update(doc(db, 'workspaces', sourceWorkspaceId, 'records', sourceProduct.recordId), {
      quantity: nextSourceStock,
      balance: nextSourceStock,
      status: nextSourceStock <= 0 ? 'Out of Stock' : nextSourceStock <= sourceProduct.minThreshold ? 'Low Stock' : 'Active',
      updatedAt: serverTimestamp(),
    });

    const srcMovId = generateSafeId('mov');
    const srcMovCode = `MOV-XFER-OUT-${Date.now().toString().slice(-5)}`;
    batch.set(
      doc(db, 'workspaces', sourceWorkspaceId, 'records', srcMovId),
      {
        recordId: srcMovId,
        workspaceId: sourceWorkspaceId,
        ownerId: ctx.ownerId,
        module: 'stock_movement',
        code: srcMovCode,
        title: `Inter-Unit Transfer Out — ${sourceProduct.title}`,
        subtitle: `Dispatched to ${tgtWs.name} (${tgtWs.locationCode || tgtWs.slug})`,
        status: 'Stock Out (-)',
        category: 'Inter-Unit Dispatch',
        priority: 'high',
        amount: transferValuation,
        taxAmount: cost,
        quantity: qty,
        minThreshold: nextSourceStock,
        balance: nextSourceStock,
        partyName: tgtWs.name,
        partyEmail: '',
        referenceCode: sourceProduct.code,
        dateIso: today,
        notes: `Explicit transfer of ${qty}u of SKU ${sourceProduct.code} to ${tgtWs.name}. ${notes || ''}`.trim(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WorkspaceRecord
    );

    // 2. Post Source Unit Inter-Company Journal (Dr 1900 Inter-Unit Clearing / Cr 1300 Inventory)
    const srcJrnId = generateSafeId('jrn');
    const srcJrnCode = `JRN-XFER-OUT-${Date.now().toString().slice(-5)}`;
    batch.set(
      doc(db, 'workspaces', sourceWorkspaceId, 'records', srcJrnId),
      {
        recordId: srcJrnId,
        workspaceId: sourceWorkspaceId,
        ownerId: ctx.ownerId,
        module: 'journal_entry',
        code: srcJrnCode,
        title: `Inter-Unit Transfer Clearing Out — ${sourceProduct.code}`,
        subtitle: `Dr 1900 Inter-Company Clearing / Cr 1300 Finished Inventory`,
        status: 'Posted',
        category: '1900 · 1300',
        priority: 'matched',
        amount: transferValuation,
        taxAmount: transferValuation,
        quantity: 2,
        minThreshold: 100,
        balance: 0,
        partyName: tgtWs.name,
        partyEmail: '',
        referenceCode: srcMovCode,
        dateIso: today,
        notes: `Transferred ${qty}u @ ₹${cost} to ${tgtWs.name}.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WorkspaceRecord
    );

    // 3. Receive at Target Unit
    const existingTargetProduct = allRecords.find(
      (r) => r.workspaceId === targetWorkspaceId && r.module === 'product' && r.code.trim().toLowerCase() === cleanCode
    );

    let targetProdId = existingTargetProduct?.recordId;
    let nextTargetStock = qty;

    if (existingTargetProduct) {
      nextTargetStock = roundToTwoDecimals(existingTargetProduct.quantity + qty);
      batch.update(doc(db, 'workspaces', targetWorkspaceId, 'records', existingTargetProduct.recordId), {
        quantity: nextTargetStock,
        balance: nextTargetStock,
        status: nextTargetStock <= existingTargetProduct.minThreshold ? 'Low Stock' : 'Active',
        updatedAt: serverTimestamp(),
      });
    } else {
      targetProdId = generateSafeId('prod');
      batch.set(
        doc(db, 'workspaces', targetWorkspaceId, 'records', targetProdId),
        {
          recordId: targetProdId,
          workspaceId: targetWorkspaceId,
          ownerId: ctx.ownerId,
          module: 'product',
          code: sourceProduct.code,
          title: sourceProduct.title,
          subtitle: `Received from ${srcWs.name}`,
          status: 'Active',
          category: sourceProduct.category || 'WH-MAIN',
          priority: sourceProduct.priority,
          amount: sourceProduct.amount,
          taxAmount: cost,
          quantity: qty,
          minThreshold: sourceProduct.minThreshold,
          balance: qty,
          partyName: srcWs.name,
          partyEmail: '',
          referenceCode: srcMovCode,
          dateIso: today,
          notes: `Transferred from ${srcWs.name} via ${srcMovCode}.`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        } as unknown as WorkspaceRecord
      );
    }

    const tgtMovId = generateSafeId('mov');
    const tgtMovCode = `MOV-XFER-IN-${Date.now().toString().slice(-5)}`;
    batch.set(
      doc(db, 'workspaces', targetWorkspaceId, 'records', tgtMovId),
      {
        recordId: tgtMovId,
        workspaceId: targetWorkspaceId,
        ownerId: ctx.ownerId,
        module: 'stock_movement',
        code: tgtMovCode,
        title: `Inter-Unit Transfer In — ${sourceProduct.title}`,
        subtitle: `Received from ${srcWs.name} (${srcWs.locationCode || srcWs.slug})`,
        status: 'Stock In (+)',
        category: 'Inter-Unit Receipt',
        priority: 'high',
        amount: transferValuation,
        taxAmount: cost,
        quantity: qty,
        minThreshold: nextTargetStock,
        balance: nextTargetStock,
        partyName: srcWs.name,
        partyEmail: '',
        referenceCode: sourceProduct.code,
        dateIso: today,
        notes: `Received ${qty}u of SKU ${sourceProduct.code} from ${srcWs.name} (${srcMovCode}).`.trim(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WorkspaceRecord
    );

    // 4. Post Target Unit Inter-Company Journal (Dr 1300 Inventory / Cr 1900 Inter-Unit Clearing)
    const tgtJrnId = generateSafeId('jrn');
    const tgtJrnCode = `JRN-XFER-IN-${Date.now().toString().slice(-5)}`;
    batch.set(
      doc(db, 'workspaces', targetWorkspaceId, 'records', tgtJrnId),
      {
        recordId: tgtJrnId,
        workspaceId: targetWorkspaceId,
        ownerId: ctx.ownerId,
        module: 'journal_entry',
        code: tgtJrnCode,
        title: `Inter-Unit Transfer Clearing In — ${sourceProduct.code}`,
        subtitle: `Dr 1300 Finished Inventory / Cr 1900 Inter-Company Clearing`,
        status: 'Posted',
        category: '1300 · 1900',
        priority: 'matched',
        amount: transferValuation,
        taxAmount: transferValuation,
        quantity: 2,
        minThreshold: 100,
        balance: 0,
        partyName: srcWs.name,
        partyEmail: '',
        referenceCode: tgtMovCode,
        dateIso: today,
        notes: `Received ${qty}u @ ₹${cost} from ${srcWs.name}.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WorkspaceRecord
    );

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/transfer`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'inventory.inter_unit_transferred',
      targetType: 'stock_movement',
      targetId: srcMovId,
      summary: `Transferred ${qty}u of ${sourceProduct.code} (₹${transferValuation.toFixed(2)}) from ${srcWs.name} to ${tgtWs.name}.`,
      severity: 'info',
    });

      return {
        sourceMovCode: srcMovCode,
        targetMovCode: tgtMovCode,
      };
    });
}

export interface MultiUnitAffordabilityReport {
  ownerId: string;
  asOfIso: string;
  totalLiquidCash: number;
  totalPendingPayroll: number;
  totalPaidPayroll: number;
  payrollCoverageRatio: number;
  affordabilityStatus: 'Healthy' | 'Moderate' | 'Cash Constrained';
  runwayDaysEstimate: number;
  unitPayrollSummary: Array<{
    workspaceId: string;
    unitName: string;
    unitType: string;
    paidPayroll: number;
    pendingPayroll: number;
    headcount: number;
    liquidCash: number;
  }>;
}

/**
 * Calculates payroll affordability across all owned business units.
 * Compares liquid cash reserves against pending approved salary commitments.
 */
export function calculateMultiUnitAffordability(
  workspaces: Workspace[],
  allRecords: WorkspaceRecord[],
  ownerId: string
): MultiUnitAffordabilityReport {
  const ownedUnits = workspaces.filter((w) => w && w.ownerId === ownerId);

  let totalLiquidCash = 0;
  let totalPendingPayroll = 0;
  let totalPaidPayroll = 0;

  const unitPayrollSummary: MultiUnitAffordabilityReport['unitPayrollSummary'] = [];

  for (const unit of ownedUnits) {
    const unitRecords = allRecords.filter((r) => r && r.workspaceId === unit.workspaceId);
    const stmt = calculateFinancialTruthStatement(unitRecords, unit.workspaceId, unit.currency || 'INR');

    const unitLiquidCash = stmt.treasury.netCashFlow;
    const unitPendingPayroll = stmt.liabilities.approvedPayrollDue;
    const unitPaidPayroll = stmt.payroll.paidPayrollDisbursed;
    const unitEmployees = unitRecords.filter((r) => r.module === 'employee' && r.status === 'Active');

    totalLiquidCash += unitLiquidCash;
    totalPendingPayroll += unitPendingPayroll;
    totalPaidPayroll += unitPaidPayroll;

    unitPayrollSummary.push({
      workspaceId: unit.workspaceId,
      unitName: unit.name,
      unitType: unit.unitType || 'outlet',
      paidPayroll: roundToTwoDecimals(unitPaidPayroll),
      pendingPayroll: roundToTwoDecimals(unitPendingPayroll),
      headcount: unitEmployees.length,
      liquidCash: roundToTwoDecimals(unitLiquidCash),
    });
  }

  const coverageRatio = totalPendingPayroll > 0
    ? roundToTwoDecimals(totalLiquidCash / totalPendingPayroll)
    : totalLiquidCash >= 0 ? 10 : 0;

  let affordabilityStatus: MultiUnitAffordabilityReport['affordabilityStatus'] = 'Healthy';
  if (coverageRatio < 1.0) {
    affordabilityStatus = 'Cash Constrained';
  } else if (coverageRatio < 2.0) {
    affordabilityStatus = 'Moderate';
  }

  // Estimate runway based on 30-day burn
  const monthlyPayrollCommitment = Math.max(1, totalPendingPayroll + totalPaidPayroll);
  const dailyBurn = monthlyPayrollCommitment / 30;
  const runwayDaysEstimate = Math.max(0, Math.round(totalLiquidCash / dailyBurn));

  return {
    ownerId,
    asOfIso: new Date().toISOString(),
    totalLiquidCash: roundToTwoDecimals(totalLiquidCash),
    totalPendingPayroll: roundToTwoDecimals(totalPendingPayroll),
    totalPaidPayroll: roundToTwoDecimals(totalPaidPayroll),
    payrollCoverageRatio: coverageRatio,
    affordabilityStatus,
    runwayDaysEstimate,
    unitPayrollSummary,
  };
}

export interface MultiUnitOperationalComparisonItem {
  workspaceId: string;
  unitName: string;
  unitType: string;
  locationCode: string;
  realizedRevenue: number;
  netRevenue: number;
  operatingExpenses: number;
  operatingMarginPct: number;
  netCashFlow: number;
  activeStaffCount: number;
  pendingPayrollDue: number;
  inventorySkuCount: number;
  inventoryValuation: number;
  openIssuesCount: number;
}

/**
 * Returns structured operational comparisons across all units for an owner.
 */
export function getMultiUnitOperationalComparison(
  workspaces: Workspace[],
  allRecords: WorkspaceRecord[],
  ownerId: string
): MultiUnitOperationalComparisonItem[] {
  const ownedUnits = workspaces.filter((w) => w && w.ownerId === ownerId);

  return ownedUnits.map((unit) => {
    const unitRecords = allRecords.filter((r) => r && r.workspaceId === unit.workspaceId);
    const stmt = calculateFinancialTruthStatement(unitRecords, unit.workspaceId, unit.currency || 'INR');

    const products = unitRecords.filter((r) => r.module === 'product');
    const inventoryValuation = products.reduce(
      (acc, p) => acc + (p.quantity || 0) * (p.taxAmount || p.amount || 0),
      0
    );
    const activeStaff = unitRecords.filter((r) => r.module === 'employee' && r.status === 'Active');
    const openTasks = unitRecords.filter(
      (r) => r.module === 'task' && r.status !== 'Done' && r.status !== 'Completed'
    );

    return {
      workspaceId: unit.workspaceId,
      unitName: unit.name,
      unitType: unit.unitType || 'outlet',
      locationCode: unit.locationCode || unit.slug,
      realizedRevenue: stmt.revenue.realizedRevenue,
      netRevenue: stmt.revenue.netRevenue,
      operatingExpenses: stmt.operatingCosts.totalRealizedCashOutflow,
      operatingMarginPct: stmt.profitability.realizedProfitMarginPct,
      netCashFlow: stmt.treasury.netCashFlow,
      activeStaffCount: activeStaff.length,
      pendingPayrollDue: stmt.liabilities.approvedPayrollDue,
      inventorySkuCount: products.length,
      inventoryValuation: roundToTwoDecimals(inventoryValuation),
      openIssuesCount: openTasks.length,
    };
  });
}

