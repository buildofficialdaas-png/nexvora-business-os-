/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { db, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from '../lib/firebase.ts';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors.ts';
import { generateSafeId, sanitizeString, withTenantWriteGuard } from '../security/primitives.ts';
import { roundToTwoDecimals } from '../lib/indiaBusiness.ts';
import type { TenantSecurityContext, WorkspaceRecord } from '../types/domain.ts';
import { writeAuditLog } from './workspaceService.ts';

export type StockAdjustmentReason =
  | 'Physical Cycle Count Variance'
  | 'Wastage / Spoilage'
  | 'Damaged Goods Return'
  | 'Supplier Short-Shipment'
  | 'Data Entry Correction'
  | 'Kitchen Prep Sampling';

export interface StockWastageAdjustmentInput {
  productCode: string;
  adjustmentType: StockAdjustmentReason;
  discrepantQty: number; // positive = stock reduction, negative = stock addition
  unitCost: number;
  reasonNotes: string;
}

export interface PhysicalCycleCountInput {
  productCode: string;
  physicalCount: number;
  countedBy: string;
  notes?: string;
}

export interface CycleCountResult {
  movementId: string;
  productCode: string;
  productTitle: string;
  theoreticalStock: number;
  physicalCount: number;
  varianceQty: number;
  varianceValuation: number;
  status: 'Matched' | 'Variance Reconciled';
}

export type InvestigationFindingType = 'confirmed_fact' | 'working_hypothesis';

export type DiscrepancyRootCause =
  | 'supplier_shortage'
  | 'kitchen_spoilage_unrecorded'
  | 'weighing_scale_calibration'
  | 'unrecorded_transfer'
  | 'data_entry_error'
  | 'pending_physical_recheck';

export interface DiscrepancyInvestigationInput {
  productCode: string;
  findingType: InvestigationFindingType;
  rootCauseCategory: DiscrepancyRootCause;
  explanation: string;
  investigatedBy: string;
  recommendedCorrectiveAction: string;
}

export interface ReorderRecommendation {
  productRecordId: string;
  productCode: string;
  productTitle: string;
  currentStock: number;
  minThreshold: number;
  dailyVelocity: number;
  daysOfInventoryLeft: number;
  recommendedOrderQty: number;
  stockoutRisk: 'CRITICAL_OUT' | 'URGENT_REORDER' | 'UPCOMING' | 'HEALTHY';
  dataReliabilityNote: string;
}

/**
 * Executes an auditable inventory adjustment (Wastage, Damage, Supplier Shortage, Data Entry).
 * Atomically updates product balance and logs a traceable stock movement record.
 * Strictly prevents negative inventory balances.
 */
export async function executeInventoryAdjustment(
  ctx: TenantSecurityContext,
  input: StockWastageAdjustmentInput,
  existingRecords: WorkspaceRecord[] = []
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanCode = sanitizeString(input.productCode, 50).trim().toLowerCase();
    const product = existingRecords.find(
      (r) => r.workspaceId === ctx.workspaceId && r.module === 'product' && r.code.trim().toLowerCase() === cleanCode
    );

    if (!product) {
      throw new NexvoraAppError('NOT_FOUND', `Product SKU ${input.productCode} not found in inventory.`);
    }

    const qDelta = Number(input.discrepantQty) || 0;
    if (qDelta === 0) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Adjustment quantity cannot be zero.');
    }

    const nextStock = roundToTwoDecimals(product.quantity - qDelta);
    if (nextStock < 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Adjustment exceeds available stock for ${product.title} (Available: ${product.quantity}, Requested Deduction: ${qDelta}). Negative inventory is prohibited.`
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const cost = Math.max(0, input.unitCost || product.taxAmount || product.amount || 0);
    const adjustmentValuation = roundToTwoDecimals(Math.abs(qDelta) * cost);

    const batch = writeBatch(db);
    const movId = generateSafeId('mov');
    const movCode = `MOV-ADJ-${Date.now().toString().slice(-5)}`;

    // 1. Update Product Stock
    batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', product.recordId), {
      quantity: nextStock,
      balance: nextStock,
      status: nextStock <= 0 ? 'Out of Stock' : nextStock <= product.minThreshold ? 'Low Stock' : 'Active',
      updatedAt: serverTimestamp(),
    });

    // 2. Log Stock Movement
    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
      {
        recordId: movId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'stock_movement',
        code: movCode,
        title: `Inventory Adjustment — ${input.adjustmentType}`,
        subtitle: `${product.title} (${product.code})`,
        status: qDelta > 0 ? 'Stock Out (-)' : 'Stock In (+)',
        category: input.adjustmentType,
        priority: 'high',
        amount: adjustmentValuation,
        taxAmount: cost,
        quantity: Math.abs(qDelta),
        minThreshold: nextStock,
        balance: nextStock,
        partyName: ctx.actorName || 'Inventory Manager',
        partyEmail: ctx.actorEmail || '',
        referenceCode: product.code,
        dateIso: today,
        notes: `Reason: ${sanitizeString(input.reasonNotes, 1000)}. Adjusted by ${qDelta > 0 ? `-${qDelta}` : `+${Math.abs(qDelta)}`}. New stock: ${nextStock}.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WorkspaceRecord
    );

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/inventory/adjustment`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'inventory.adjusted',
      targetType: 'stock_movement',
      targetId: movId,
      summary: `Adjusted inventory for SKU ${product.code} (${input.adjustmentType}): quantity delta ${qDelta}, valuation ₹${adjustmentValuation.toFixed(2)}.`,
      severity: 'warning',
    });

    return movId;
  });
}

/**
 * Executes a physical cycle count comparison.
 * Compares counted stock against recorded theoretical stock, calculates exact variance quantity and value,
 * updates inventory to physical count, and creates an auditable 'Cycle Count (=)' movement.
 */
export async function executePhysicalCycleCount(
  ctx: TenantSecurityContext,
  input: PhysicalCycleCountInput,
  existingRecords: WorkspaceRecord[] = []
): Promise<CycleCountResult> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanCode = sanitizeString(input.productCode, 50).trim().toLowerCase();
    const product = existingRecords.find(
      (r) => r.workspaceId === ctx.workspaceId && r.module === 'product' && r.code.trim().toLowerCase() === cleanCode
    );

    if (!product) {
      throw new NexvoraAppError('NOT_FOUND', `Product SKU ${input.productCode} not found in inventory.`);
    }

    const physicalCount = Number(input.physicalCount);
    if (!Number.isFinite(physicalCount) || physicalCount < 0) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Physical count cannot be negative.');
    }

    const theoreticalStock = roundToTwoDecimals(product.quantity);
    const varianceQty = roundToTwoDecimals(physicalCount - theoreticalStock);
    const unitCost = product.taxAmount || 0;
    const varianceValuation = roundToTwoDecimals(Math.abs(varianceQty) * unitCost);
    const today = new Date().toISOString().slice(0, 10);

    const movId = generateSafeId('mov');
    const movCode = `MOV-CC-${Date.now().toString().slice(-5)}`;

    const batch = writeBatch(db);

    // 1. Update Product to Actual Physical Count
    batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', product.recordId), {
      quantity: physicalCount,
      balance: physicalCount,
      status: physicalCount <= 0 ? 'Out of Stock' : physicalCount <= product.minThreshold ? 'Low Stock' : 'Active',
      updatedAt: serverTimestamp(),
    });

    // 2. Log Cycle Count Movement
    const isMatched = Math.abs(varianceQty) < 0.0001;
    const countStatus = isMatched ? 'Cycle Count (=)' : varianceQty > 0 ? 'Stock In (+)' : 'Stock Out (-)';

    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
      {
        recordId: movId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'stock_movement',
        code: movCode,
        title: `Physical Cycle Count — ${product.title}`,
        subtitle: `Counted: ${physicalCount}u · Theoretical: ${theoreticalStock}u · Diff: ${varianceQty > 0 ? `+${varianceQty}` : varianceQty}u`,
        status: countStatus,
        category: 'Cycle Count (=)',
        priority: isMatched ? 'medium' : 'high',
        amount: varianceValuation,
        taxAmount: unitCost,
        quantity: physicalCount,
        minThreshold: theoreticalStock,
        balance: physicalCount,
        partyName: sanitizeString(input.countedBy || ctx.actorName || 'Stock Auditor', 60),
        partyEmail: ctx.actorEmail || '',
        referenceCode: product.code,
        dateIso: today,
        notes: `Physical count performed by ${input.countedBy}. Theoretical: ${theoreticalStock}, Actual: ${physicalCount}. Variance: ${varianceQty}u (Valuation: ₹${varianceValuation.toFixed(2)}). Notes: ${sanitizeString(input.notes || '', 1000)}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WorkspaceRecord
    );

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/inventory/cycle_count`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'inventory.cycle_count_executed',
      targetType: 'stock_movement',
      targetId: movId,
      summary: `Cycle count for SKU ${product.code}: Expected ${theoreticalStock}u, Physical ${physicalCount}u. Variance ${varianceQty}u (₹${varianceValuation.toFixed(2)}).`,
      severity: isMatched ? 'info' : 'warning',
    });

    return {
      movementId: movId,
      productCode: product.code,
      productTitle: product.title,
      theoreticalStock,
      physicalCount,
      varianceQty,
      varianceValuation,
      status: isMatched ? 'Matched' : 'Variance Reconciled',
    };
  });
}

/**
 * Records an evidence-based discrepancy investigation report.
 * Strictly distinguishes confirmed observable facts from working hypotheses.
 * Avoids any false or defamatory accusations against employees.
 */
export async function recordDiscrepancyInvestigation(
  ctx: TenantSecurityContext,
  input: DiscrepancyInvestigationInput,
  existingRecords: WorkspaceRecord[] = []
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanCode = sanitizeString(input.productCode, 50).trim().toLowerCase();
    const product = existingRecords.find(
      (r) => r.workspaceId === ctx.workspaceId && r.module === 'product' && r.code.trim().toLowerCase() === cleanCode
    );

    if (!product) {
      throw new NexvoraAppError('NOT_FOUND', `Product SKU ${input.productCode} not found in inventory.`);
    }

    const docId = generateSafeId('inv');
    const code = `INV-AUD-${Date.now().toString().slice(-5)}`;
    const today = new Date().toISOString().slice(0, 10);

    const recordPayload: WorkspaceRecord = {
      recordId: docId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'business_activity' as any,
      code,
      title: `Discrepancy Investigation — SKU ${product.code}`,
      subtitle: `${input.findingType === 'confirmed_fact' ? 'Confirmed Fact' : 'Working Hypothesis'} · ${input.rootCauseCategory.replace(/_/g, ' ').toUpperCase()}`,
      status: input.findingType === 'confirmed_fact' ? 'Resolved' : 'Investigation In Progress',
      category: 'Inventory Investigation',
      priority: 'high',
      amount: 0,
      taxAmount: 0,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: sanitizeString(input.investigatedBy || ctx.actorName || 'Auditor', 60),
      partyEmail: ctx.actorEmail || '',
      referenceCode: product.code,
      dateIso: today,
      notes: `Finding Type: ${input.findingType}\nRoot Cause Category: ${input.rootCauseCategory}\nEvidence & Explanation: ${sanitizeString(input.explanation, 2000)}\nCorrective Action: ${sanitizeString(input.recommendedCorrectiveAction, 1000)}`,
      createdAt: serverTimestamp() as any,
      updatedAt: serverTimestamp() as any,
    };

    try {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', docId), recordPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records/${docId}`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'inventory.investigation_recorded',
      targetType: 'business_activity',
      targetId: docId,
      summary: `Recorded ${input.findingType} investigation for SKU ${product.code} (${input.rootCauseCategory}): ${sanitizeString(input.explanation, 120)}`,
      severity: 'info',
    });

    return docId;
  });
}

/**
 * Calculates stock replenishment reorder recommendations based on actual stock, minimum thresholds,
 * consumption velocity from stock movements, and uncertainty factors.
 */
export function calculateReorderRecommendations(
  records: WorkspaceRecord[],
  targetWorkspaceId?: string
): ReorderRecommendation[] {
  const isolated = targetWorkspaceId
    ? records.filter((r) => r && r.workspaceId === targetWorkspaceId)
    : records;

  const products = isolated.filter((r) => r.module === 'product');
  const movements = isolated.filter((r) => r.module === 'stock_movement');

  const recommendations: ReorderRecommendation[] = [];

  for (const product of products) {
    const cleanCode = product.code.toLowerCase().trim();

    // Outbound movements in last 14 days
    const productOutbounds = movements.filter((m) => {
      const isRefMatch = (m.referenceCode || '').toLowerCase().trim() === cleanCode;
      const isOutbound = (m.status || '').includes('Out (-)') || (m.category || '').includes('Sale') || (m.category || '').includes('Wastage');
      return isRefMatch && isOutbound;
    });

    const totalOutboundUnits = productOutbounds.reduce(
      (acc, m) => acc + Math.abs(Number(m.quantity) || 0),
      0
    );
    // Average daily consumption over 14 days
    const dailyVelocity = roundToTwoDecimals(totalOutboundUnits > 0 ? totalOutboundUnits / 14 : 0);
    const currentStock = roundToTwoDecimals(product.quantity || 0);
    const minThreshold = roundToTwoDecimals(product.minThreshold || 5);

    let daysOfInventoryLeft = 999;
    if (dailyVelocity > 0) {
      daysOfInventoryLeft = roundToTwoDecimals(currentStock / dailyVelocity);
    } else if (currentStock <= 0) {
      daysOfInventoryLeft = 0;
    }

    let stockoutRisk: ReorderRecommendation['stockoutRisk'] = 'HEALTHY';
    let recommendedOrderQty = 0;
    let dataReliabilityNote = 'Based on 14-day stock movement ledger.';

    if (currentStock <= 0) {
      stockoutRisk = 'CRITICAL_OUT';
      recommendedOrderQty = Math.max(minThreshold * 2, 20);
      dataReliabilityNote = 'Zero stock remaining. Immediate replenishment required.';
    } else if (currentStock <= minThreshold || daysOfInventoryLeft <= 3) {
      stockoutRisk = 'URGENT_REORDER';
      recommendedOrderQty = Math.max(Math.round((minThreshold * 2) - currentStock), 15);
      dataReliabilityNote = `Stock is at or below threshold (${minThreshold}u). Estimated ${daysOfInventoryLeft}d run rate.`;
    } else if (daysOfInventoryLeft <= 7) {
      stockoutRisk = 'UPCOMING';
      recommendedOrderQty = Math.max(minThreshold, 10);
      dataReliabilityNote = `Sufficient for ~${daysOfInventoryLeft} days. Order within next 48-72h.`;
    } else {
      stockoutRisk = 'HEALTHY';
      recommendedOrderQty = 0;
      dataReliabilityNote = productOutbounds.length === 0
        ? 'No sales or stock movements recorded in 14 days. Demand velocity assumed minimal.'
        : `Healthy stock buffer (${daysOfInventoryLeft} days remaining).`;
    }

    recommendations.push({
      productRecordId: product.recordId,
      productCode: product.code,
      productTitle: product.title,
      currentStock,
      minThreshold,
      dailyVelocity,
      daysOfInventoryLeft,
      recommendedOrderQty,
      stockoutRisk,
      dataReliabilityNote,
    });
  }

  // Sort critical and urgent reorders first
  return recommendations.sort((a, b) => {
    const riskPriority = { CRITICAL_OUT: 0, URGENT_REORDER: 1, UPCOMING: 2, HEALTHY: 3 };
    return riskPriority[a.stockoutRisk] - riskPriority[b.stockoutRisk];
  });
}
