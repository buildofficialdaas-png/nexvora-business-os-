import { getBusinessTypeConfig } from '../config/businessTypes';
import { db, doc, getDoc, serverTimestamp, writeBatch } from '../lib/firebase';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors';
import {
  generateSafeId,
  sanitizeString,
  withTenantWriteGuard,
} from '../security/primitives';
import type {
  BomRawMaterialLine,
  BomStructuredPayload,
  BusinessType,
  ConsumedMaterialLedgerItem,
  ProductionOrderStatus,
  ProductionOrderStructuredPayload,
  TenantSecurityContext,
  WorkOrderStatus,
  WorkOrderStructuredPayload,
  WorkspaceRecord,
} from '../types/domain';
import { writeAuditLog } from './workspaceService';

export interface MaterialAvailabilityLine {
  materialRecordId: string;
  materialCode: string;
  materialTitle: string;
  unit: string;
  qtyPerUnit: number;
  wastagePct: number;
  netRequiredQty: number;
  wastageQty: number;
  grossRequiredQty: number;
  availableStock: number;
  shortageQty: number;
  remainingStockAfterRun: number;
  unitCost: number;
  estimatedLineCost: number;
  isAvailable: boolean;
}

export interface MaterialAvailabilityReport {
  isFullyAvailable: boolean;
  shortageCount: number;
  totalNetRequiredUnits: number;
  totalGrossRequiredUnits: number;
  standardMaterialCost: number;
  standardLaborOverheadCost: number;
  standardTotalCost: number;
  standardUnitCost: number;
  lines: MaterialAvailabilityLine[];
}

export function serializeBomPayload(payload: BomStructuredPayload): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseBomPayload(record: WorkspaceRecord): BomStructuredPayload {
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<BomStructuredPayload>;
      if (Array.isArray(parsed.materials)) {
        return {
          finishedProductId: parsed.finishedProductId || '',
          finishedProductCode: parsed.finishedProductCode || record.referenceCode || 'FG-1001',
          finishedProductTitle: parsed.finishedProductTitle || record.title,
          outputUnit: parsed.outputUnit || 'pcs',
          baseOutputQty: Number(parsed.baseOutputQty) > 0 ? Number(parsed.baseOutputQty) : Math.max(1, record.quantity || 1),
          laborCostPerUnit: Number(parsed.laborCostPerUnit) || 0,
          overheadCostPerUnit: Number(parsed.overheadCostPerUnit) || 0,
          defaultWorkCenter: parsed.defaultWorkCenter || record.category || 'WC-MAIN-01',
          routingSummary: parsed.routingSummary || record.subtitle || 'Standard Multi-Stage Assembly',
          materials: parsed.materials.map((m) => ({
            materialRecordId: m.materialRecordId || '',
            materialCode: m.materialCode || 'RM-01',
            materialTitle: m.materialTitle || 'Raw Material',
            qtyPerUnit: Number(m.qtyPerUnit) > 0 ? Number(m.qtyPerUnit) : 1,
            unit: m.unit || 'pcs',
            wastagePct: Number(m.wastagePct) >= 0 ? Number(m.wastagePct) : 0,
            unitCost: Number(m.unitCost) >= 0 ? Number(m.unitCost) : 0,
          })),
        };
      }
    }
  } catch {
    // Fallback below if notes is plain text
  }

  return {
    finishedProductId: '',
    finishedProductCode: record.referenceCode || 'FG-1001',
    finishedProductTitle: record.title,
    outputUnit: 'pcs',
    baseOutputQty: Math.max(1, record.quantity || 1),
    laborCostPerUnit: Math.round((record.taxAmount || 0) * 0.6),
    overheadCostPerUnit: Math.round((record.taxAmount || 0) * 0.4),
    defaultWorkCenter: record.category || 'WC-MAIN-01',
    routingSummary: record.subtitle || 'Standard Multi-Stage Routing',
    materials: [],
  };
}

export function calculateBomUnitCosts(bom: BomStructuredPayload): {
  rawMaterialCostPerBatch: number;
  effectiveUnitsCount: number;
  materialCostPerUnit: number;
  laborOverheadPerUnit: number;
  standardUnitCost: number;
} {
  const baseQty = Math.max(1, bom.baseOutputQty || 1);
  let rawMaterialCostPerBatch = 0;
  let effectiveUnitsCount = 0;

  for (const line of bom.materials) {
    const effectiveQty = line.qtyPerUnit * (1 + Math.max(0, line.wastagePct) / 100);
    effectiveUnitsCount += effectiveQty;
    rawMaterialCostPerBatch += effectiveQty * line.unitCost;
  }

  const materialCostPerUnit = Math.round((rawMaterialCostPerBatch / baseQty) * 100) / 100;
  const laborOverheadPerUnit =
    Math.round(((bom.laborCostPerUnit || 0) + (bom.overheadCostPerUnit || 0)) * 100) / 100;
  const standardUnitCost = Math.round((materialCostPerUnit + laborOverheadPerUnit) * 100) / 100;

  return {
    rawMaterialCostPerBatch: Math.round(rawMaterialCostPerBatch * 100) / 100,
    effectiveUnitsCount: Math.round(effectiveUnitsCount * 100) / 100,
    materialCostPerUnit,
    laborOverheadPerUnit,
    standardUnitCost,
  };
}

export function evaluateMaterialAvailability(
  bom: BomStructuredPayload,
  plannedOutputQty: number,
  allRecords: WorkspaceRecord[]
): MaterialAvailabilityReport {
  const productRecords = allRecords.filter((r) => r.module === 'product');
  const cleanPlannedQty = Math.max(1, Number(plannedOutputQty) || 1);
  const baseOutputQty = Math.max(1, bom.baseOutputQty || 1);
  const batchMultiplier = cleanPlannedQty / baseOutputQty;

  let shortageCount = 0;
  let totalNetRequiredUnits = 0;
  let totalGrossRequiredUnits = 0;
  let standardMaterialCost = 0;
  const runningAvailableByProductId = new Map<string, number>();

  const lines: MaterialAvailabilityLine[] = bom.materials.map((mat) => {
    const matchedProduct = productRecords.find(
      (p) =>
        (mat.materialRecordId && p.recordId === mat.materialRecordId) ||
        p.code.toLowerCase() === mat.materialCode.toLowerCase()
    );

    const netRequiredQty = Math.round(mat.qtyPerUnit * batchMultiplier * 100) / 100;
    const wastageQty = Math.round(netRequiredQty * (Math.max(0, mat.wastagePct) / 100) * 100) / 100;
    const grossRequiredQty = Math.round((netRequiredQty + wastageQty) * 100) / 100;

    const productKey = matchedProduct ? matchedProduct.recordId : mat.materialCode.toLowerCase();
    const initialStock = matchedProduct ? Number(matchedProduct.quantity || 0) : 0;
    const availableStock = runningAvailableByProductId.has(productKey)
      ? runningAvailableByProductId.get(productKey)!
      : initialStock;

    const shortageQty = Math.max(0, Math.round((grossRequiredQty - availableStock) * 100) / 100);
    const remainingStockAfterRun = Math.round((availableStock - grossRequiredQty) * 100) / 100;
    const isAvailable = availableStock >= grossRequiredQty;
    runningAvailableByProductId.set(productKey, Math.max(0, remainingStockAfterRun));

    const liveUnitCost =
      matchedProduct && matchedProduct.taxAmount > 0
        ? matchedProduct.taxAmount
        : mat.unitCost;
    const estimatedLineCost = Math.round(grossRequiredQty * liveUnitCost * 100) / 100;

    if (!isAvailable) {
      shortageCount += 1;
    }

    totalNetRequiredUnits += netRequiredQty;
    totalGrossRequiredUnits += grossRequiredQty;
    standardMaterialCost += estimatedLineCost;

    return {
      materialRecordId: matchedProduct?.recordId || mat.materialRecordId,
      materialCode: matchedProduct?.code || mat.materialCode,
      materialTitle: matchedProduct?.title || mat.materialTitle,
      unit: mat.unit || 'pcs',
      qtyPerUnit: mat.qtyPerUnit,
      wastagePct: mat.wastagePct,
      netRequiredQty,
      wastageQty,
      grossRequiredQty,
      availableStock,
      shortageQty,
      remainingStockAfterRun,
      unitCost: liveUnitCost,
      estimatedLineCost,
      isAvailable,
    };
  });

  const standardLaborOverheadCost =
    Math.round(
      cleanPlannedQty * ((bom.laborCostPerUnit || 0) + (bom.overheadCostPerUnit || 0)) * 100
    ) / 100;
  const roundedMaterialCost = Math.round(standardMaterialCost * 100) / 100;
  const standardTotalCost = Math.round((roundedMaterialCost + standardLaborOverheadCost) * 100) / 100;
  const standardUnitCost = Math.round((standardTotalCost / cleanPlannedQty) * 100) / 100;

  return {
    isFullyAvailable: shortageCount === 0,
    shortageCount,
    totalNetRequiredUnits: Math.round(totalNetRequiredUnits * 100) / 100,
    totalGrossRequiredUnits: Math.round(totalGrossRequiredUnits * 100) / 100,
    standardMaterialCost: roundedMaterialCost,
    standardLaborOverheadCost,
    standardTotalCost,
    standardUnitCost,
    lines,
  };
}

export function serializeProductionOrderPayload(payload: ProductionOrderStructuredPayload): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseProductionOrderPayload(
  record: WorkspaceRecord
): ProductionOrderStructuredPayload {
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<ProductionOrderStructuredPayload>;
      return {
        bomRecordId: parsed.bomRecordId || '',
        bomCode: parsed.bomCode || record.referenceCode || 'BOM-01',
        bomTitle: parsed.bomTitle || record.title,
        finishedProductId: parsed.finishedProductId || '',
        finishedProductCode: parsed.finishedProductCode || record.partyEmail || 'FG-1001',
        finishedProductTitle: parsed.finishedProductTitle || record.title,
        outputUnit: parsed.outputUnit || 'pcs',
        plannedQty: Number(parsed.plannedQty) || record.quantity || 1,
        consumedQty: Number(parsed.consumedQty) ?? record.minThreshold ?? 0,
        outputQty: Number(parsed.outputQty) ?? record.balance ?? 0,
        scrapQty: Number(parsed.scrapQty) || 0,
        workCenter: parsed.workCenter || record.category || 'WC-MAIN-01',
        assignedOperator: parsed.assignedOperator || record.partyName || 'Unassigned',
        assignedOperatorEmail: parsed.assignedOperatorEmail || '',
        plannedStartDate: parsed.plannedStartDate || record.dateIso || new Date().toISOString().slice(0, 10),
        targetEndDate: parsed.targetEndDate || record.dateIso || new Date().toISOString().slice(0, 10),
        completedDate: parsed.completedDate || '',
        standardMaterialCost: Number(parsed.standardMaterialCost) || record.amount || 0,
        standardLaborOverheadCost: Number(parsed.standardLaborOverheadCost) || 0,
        standardTotalCost: Number(parsed.standardTotalCost) || record.amount || 0,
        actualMaterialCost: Number(parsed.actualMaterialCost) || 0,
        actualLaborOverheadCost: Number(parsed.actualLaborOverheadCost) || 0,
        actualTotalCost: Number(parsed.actualTotalCost) || record.taxAmount || 0,
        costVariance:
          Number(parsed.costVariance) ??
          Math.round(((record.taxAmount || 0) - (record.amount || 0)) * 100) / 100,
        materialsReservedOrConsumed: Boolean(parsed.materialsReservedOrConsumed),
        finishedGoodsCredited: Boolean(parsed.finishedGoodsCredited),
        consumedManifest: Array.isArray(parsed.consumedManifest) ? parsed.consumedManifest : [],
        remarks: parsed.remarks || '',
      };
    }
  } catch {
    // Fallback below
  }

  return {
    bomRecordId: '',
    bomCode: record.referenceCode || 'BOM-01',
    bomTitle: record.title,
    finishedProductId: '',
    finishedProductCode: record.partyEmail || 'FG-1001',
    finishedProductTitle: record.title,
    outputUnit: 'pcs',
    plannedQty: record.quantity || 1,
    consumedQty: record.minThreshold || 0,
    outputQty: record.balance || 0,
    scrapQty: 0,
    workCenter: record.category || 'WC-MAIN-01',
    assignedOperator: record.partyName || 'Shop Floor Lead',
    assignedOperatorEmail: '',
    plannedStartDate: record.dateIso || new Date().toISOString().slice(0, 10),
    targetEndDate: record.dateIso || new Date().toISOString().slice(0, 10),
    completedDate: record.status === 'Completed' ? record.dateIso : '',
    standardMaterialCost: record.amount || 0,
    standardLaborOverheadCost: 0,
    standardTotalCost: record.amount || 0,
    actualMaterialCost: record.taxAmount || 0,
    actualLaborOverheadCost: 0,
    actualTotalCost: record.taxAmount || 0,
    costVariance: Math.round(((record.taxAmount || 0) - (record.amount || 0)) * 100) / 100,
    materialsReservedOrConsumed:
      record.status === 'In Progress' ||
      record.status === 'Quality Check' ||
      record.status === 'Completed',
    finishedGoodsCredited: record.status === 'Completed',
    consumedManifest: [],
    remarks: record.notes || '',
  };
}

export function serializeWorkOrderPayload(payload: WorkOrderStructuredPayload): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseWorkOrderPayload(record: WorkspaceRecord): WorkOrderStructuredPayload {
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<WorkOrderStructuredPayload>;
      return {
        productionOrderId: parsed.productionOrderId || '',
        productionOrderCode: parsed.productionOrderCode || record.referenceCode || 'PRD-01',
        bomCode: parsed.bomCode || '',
        finishedProductCode: parsed.finishedProductCode || record.partyEmail || '',
        operationStep: parsed.operationStep || record.title,
        sequenceNumber: Number(parsed.sequenceNumber) || 10,
        workCenter: parsed.workCenter || record.category || 'WC-MAIN-01',
        assignedOperator: parsed.assignedOperator || record.partyName || 'Shop Floor Operator',
        plannedQty: Number(parsed.plannedQty) || record.quantity || 1,
        consumedQty: Number(parsed.consumedQty) ?? record.minThreshold ?? 0,
        outputQty: Number(parsed.outputQty) ?? record.balance ?? 0,
        plannedHours: Number(parsed.plannedHours) || record.amount || 2,
        actualHours: Number(parsed.actualHours) || record.taxAmount || 0,
        scheduledDate: parsed.scheduledDate || record.dateIso || new Date().toISOString().slice(0, 10),
        completedDate: parsed.completedDate || '',
        instructions: parsed.instructions || record.subtitle || '',
      };
    }
  } catch {
    // Fallback below
  }

  return {
    productionOrderId: '',
    productionOrderCode: record.referenceCode || 'PRD-01',
    bomCode: '',
    finishedProductCode: record.partyEmail || '',
    operationStep: record.title,
    sequenceNumber: 10,
    workCenter: record.category || 'WC-MAIN-01',
    assignedOperator: record.partyName || 'Shop Floor Operator',
    plannedQty: record.quantity || 1,
    consumedQty: record.minThreshold || 0,
    outputQty: record.balance || 0,
    plannedHours: record.amount || 2,
    actualHours: record.taxAmount || 0,
    scheduledDate: record.dateIso || new Date().toISOString().slice(0, 10),
    completedDate: record.status === 'Completed' ? record.dateIso : '',
    instructions: record.subtitle || '',
  };
}

function buildRawRecordDoc(
  ctx: TenantSecurityContext,
  recordId: string,
  fields: {
    module: WorkspaceRecord['module'];
    code: string;
    title: string;
    subtitle: string;
    status: string;
    category: string;
    priority: string;
    amount: number;
    taxAmount: number;
    quantity: number;
    minThreshold: number;
    balance: number;
    partyName: string;
    partyEmail: string;
    referenceCode: string;
    dateIso: string;
    notes: string;
  }
) {
  return {
    recordId,
    workspaceId: ctx.workspaceId,
    ownerId: ctx.ownerId,
    module: fields.module,
    code: sanitizeString(fields.code || 'REC-001', 80),
    title: sanitizeString(fields.title || 'Untitled', 160),
    subtitle: sanitizeString(fields.subtitle || '', 160),
    status: sanitizeString(fields.status || 'Active', 40),
    category: sanitizeString(fields.category || 'General', 80),
    priority: sanitizeString(fields.priority || 'medium', 30),
    amount: Number.isFinite(fields.amount) ? Number(fields.amount) : 0,
    taxAmount: Number.isFinite(fields.taxAmount) ? Number(fields.taxAmount) : 0,
    quantity: Number.isFinite(fields.quantity) ? Number(fields.quantity) : 0,
    minThreshold: Number.isFinite(fields.minThreshold) ? Number(fields.minThreshold) : 0,
    balance: Number.isFinite(fields.balance) ? Number(fields.balance) : 0,
    partyName: sanitizeString(fields.partyName || '', 120),
    partyEmail: sanitizeString(fields.partyEmail || '', 254),
    referenceCode: sanitizeString(fields.referenceCode || '', 80),
    dateIso: sanitizeString(fields.dateIso || new Date().toISOString().slice(0, 10), 40),
    notes: sanitizeString(fields.notes || '', 2000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Creates a Bill of Materials (BOM) definition and optionally creates the Finished Product SKU in Inventory.
 */
export async function createBillOfMaterials(
  ctx: TenantSecurityContext,
  input: {
    code: string;
    title: string;
    finishedProductId?: string;
    finishedProductCode: string;
    finishedProductTitle: string;
    finishedProductSellingPrice?: number;
    createFinishedProductInInventoryIfMissing?: boolean;
    outputUnit: string;
    baseOutputQty: number;
    laborCostPerUnit: number;
    overheadCostPerUnit: number;
    defaultWorkCenter: string;
    routingSummary: string;
    materials: BomRawMaterialLine[];
  },
  existingProducts: WorkspaceRecord[]
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (!input.title.trim()) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'BOM title is required.');
    }
    if (!input.finishedProductCode.trim() || !input.finishedProductTitle.trim()) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Finished product SKU code and title are required for a BOM.'
      );
    }
    if (input.materials.length === 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'At least one raw material component line is required in a Bill of Materials.'
      );
    }

    const batch = writeBatch(db);
    const today = new Date().toISOString().slice(0, 10);

    // Check if finished product already exists in Inventory
    let matchedFinishedGood = existingProducts.find(
      (p) =>
        (input.finishedProductId && p.recordId === input.finishedProductId) ||
        p.code.toLowerCase() === input.finishedProductCode.trim().toLowerCase()
    );

    const bomPayloadPreview: BomStructuredPayload = {
      finishedProductId: matchedFinishedGood?.recordId || '',
      finishedProductCode: sanitizeString(input.finishedProductCode, 80),
      finishedProductTitle: sanitizeString(input.finishedProductTitle, 160),
      outputUnit: sanitizeString(input.outputUnit || 'pcs', 20),
      baseOutputQty: Math.max(1, Number(input.baseOutputQty) || 1),
      laborCostPerUnit: Math.max(0, Number(input.laborCostPerUnit) || 0),
      overheadCostPerUnit: Math.max(0, Number(input.overheadCostPerUnit) || 0),
      defaultWorkCenter: sanitizeString(input.defaultWorkCenter || 'WC-MAIN-01', 80),
      routingSummary: sanitizeString(
        input.routingSummary || 'Stage 1 Prep -> Stage 2 Assembly -> Stage 3 QA',
        160
      ),
      materials: input.materials.map((m) => ({
        materialRecordId: m.materialRecordId || '',
        materialCode: sanitizeString(m.materialCode, 60),
        materialTitle: sanitizeString(m.materialTitle, 120),
        qtyPerUnit: Math.max(0.01, Number(m.qtyPerUnit) || 1),
        unit: sanitizeString(m.unit || 'pcs', 20),
        wastagePct: Math.max(0, Math.min(100, Number(m.wastagePct) || 0)),
        unitCost: Math.max(0, Number(m.unitCost) || 0),
      })),
    };

    const costSummary = calculateBomUnitCosts(bomPayloadPreview);

    if (!matchedFinishedGood && input.createFinishedProductInInventoryIfMissing !== false) {
      const newFgId = generateSafeId('prod');
      bomPayloadPreview.finishedProductId = newFgId;
      const sellingPrice =
        input.finishedProductSellingPrice && input.finishedProductSellingPrice > 0
          ? input.finishedProductSellingPrice
          : Math.round(costSummary.standardUnitCost * 1.45);

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', newFgId),
        buildRawRecordDoc(ctx, newFgId, {
          module: 'product',
          code: bomPayloadPreview.finishedProductCode,
          title: bomPayloadPreview.finishedProductTitle,
          subtitle: `Finished Good (${bomPayloadPreview.outputUnit}) · BOM ${input.code}`,
          status: 'Active',
          category: 'WH-FINISHED-GOODS',
          priority: 'high',
          amount: sellingPrice,
          taxAmount: costSummary.standardUnitCost,
          quantity: 0,
          minThreshold: 5,
          balance: 0,
          partyName: 'In-House Manufacturing',
          partyEmail: '',
          referenceCode: input.code,
          dateIso: today,
          notes: `Finished Product linked to BOM ${input.code}. Standard Unit Cost: ${costSummary.standardUnitCost}.`,
        })
      );
    }

    const bomId = generateSafeId('bom');
    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', bomId),
      buildRawRecordDoc(ctx, bomId, {
        module: 'bom',
        code: input.code,
        title: input.title,
        subtitle: `Output: ${bomPayloadPreview.baseOutputQty} ${bomPayloadPreview.outputUnit} of ${bomPayloadPreview.finishedProductCode} (${bomPayloadPreview.materials.length} inputs)`,
        status: 'Active',
        category: bomPayloadPreview.defaultWorkCenter,
        priority: 'high',
        amount: costSummary.standardUnitCost,
        taxAmount: costSummary.laborOverheadPerUnit,
        quantity: bomPayloadPreview.baseOutputQty,
        minThreshold:
          bomPayloadPreview.materials.reduce((acc, m) => acc + m.wastagePct, 0) /
          Math.max(1, bomPayloadPreview.materials.length),
        balance: bomPayloadPreview.materials.length,
        partyName: bomPayloadPreview.finishedProductTitle,
        partyEmail: bomPayloadPreview.finishedProductCode,
        referenceCode: bomPayloadPreview.finishedProductCode,
        dateIso: today,
        notes: serializeBomPayload(bomPayloadPreview),
      })
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.bom_created',
      targetType: 'bom',
      targetId: bomId,
      summary: `Created BOM [${input.code}] for finished good ${bomPayloadPreview.finishedProductCode} with ${bomPayloadPreview.materials.length} raw materials (Std Cost: ${costSummary.standardUnitCost}).`,
      severity: 'info',
    });

    return bomId;
  });
}

/**
 * Creates a Production Order and generates linked Shop-Floor Work Orders.
 */
export async function createProductionOrderWithWorkOrders(
  ctx: TenantSecurityContext,
  input: {
    bomRecord: WorkspaceRecord;
    plannedQty: number;
    workCenter: string;
    assignedOperator: string;
    assignedOperatorEmail?: string;
    priority: string;
    plannedStartDate: string;
    targetEndDate: string;
    remarks?: string;
    autoStartNow?: boolean;
  },
  allRecords: WorkspaceRecord[]
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (input.bomRecord.workspaceId && input.bomRecord.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant BOM access denied.');
    }
    if (!Number.isFinite(input.plannedQty) || Number(input.plannedQty) <= 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Planned production quantity must be greater than zero.'
      );
    }
    const cleanPlannedQty = Math.max(1, Math.round(Number(input.plannedQty)));
    const bom = parseBomPayload(input.bomRecord);
    const availability = evaluateMaterialAvailability(bom, cleanPlannedQty, allRecords);

    if (input.autoStartNow && !availability.isFullyAvailable) {
      const missingSummary = availability.lines
        .filter((l) => !l.isAvailable)
        .map(
          (l) =>
            `${l.materialCode} (need ${l.grossRequiredQty} ${l.unit}, have ${l.availableStock} ${l.unit})`
        )
        .join(', ');
      throw new NexvoraAppError(
        'MATERIAL_SHORTAGE',
        `Cannot auto-start production due to raw material shortage: ${missingSummary}. Create in Planned status or restock raw materials first.`
      );
    }

    const prdId = generateSafeId('prd');
    const prdCode = `PRD-${Date.now().toString().slice(-5)}`;
    const today = new Date().toISOString().slice(0, 10);

    const prdPayload: ProductionOrderStructuredPayload = {
      bomRecordId: input.bomRecord.recordId,
      bomCode: input.bomRecord.code,
      bomTitle: input.bomRecord.title,
      finishedProductId: bom.finishedProductId,
      finishedProductCode: bom.finishedProductCode,
      finishedProductTitle: bom.finishedProductTitle,
      outputUnit: bom.outputUnit,
      plannedQty: cleanPlannedQty,
      consumedQty: 0,
      outputQty: 0,
      scrapQty: 0,
      workCenter: input.workCenter || bom.defaultWorkCenter || 'WC-MAIN-01',
      assignedOperator: input.assignedOperator || ctx.actorName || 'Shop Floor Lead',
      assignedOperatorEmail: input.assignedOperatorEmail || ctx.actorEmail || '',
      plannedStartDate: input.plannedStartDate || today,
      targetEndDate: input.targetEndDate || today,
      completedDate: '',
      standardMaterialCost: availability.standardMaterialCost,
      standardLaborOverheadCost: availability.standardLaborOverheadCost,
      standardTotalCost: availability.standardTotalCost,
      actualMaterialCost: 0,
      actualLaborOverheadCost: 0,
      actualTotalCost: 0,
      costVariance: 0,
      materialsReservedOrConsumed: false,
      finishedGoodsCredited: false,
      consumedManifest: [],
      remarks: input.remarks || `Scheduled from ${input.bomRecord.code}`,
    };

    const batch = writeBatch(db);

    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', prdId),
      buildRawRecordDoc(ctx, prdId, {
        module: 'production_order',
        code: prdCode,
        title: `${bom.finishedProductTitle} (${cleanPlannedQty} ${bom.outputUnit})`,
        subtitle: `BOM ${input.bomRecord.code} · ${prdPayload.workCenter}`,
        status: 'Planned',
        category: prdPayload.workCenter,
        priority: input.priority || 'high',
        amount: availability.standardTotalCost,
        taxAmount: 0,
        quantity: cleanPlannedQty,
        minThreshold: 0,
        balance: 0,
        partyName: prdPayload.assignedOperator,
        partyEmail: bom.finishedProductCode,
        referenceCode: input.bomRecord.code,
        dateIso: `${prdPayload.plannedStartDate} -> ${prdPayload.targetEndDate}`,
        notes: serializeProductionOrderPayload(prdPayload),
      })
    );

    // Create 2 Shop Floor Work Orders for routing stages
    const stages = [
      {
        seq: 10,
        step: `Stage 10: Material Kitting & Prep — ${bom.finishedProductTitle}`,
        hours: Math.max(1, Math.round(cleanPlannedQty * 0.25 * 10) / 10),
        instructions: `Verify and kit ${bom.materials.length} raw material inputs with wastage allowance.`,
      },
      {
        seq: 20,
        step: `Stage 20: Primary Production & QA — ${bom.finishedProductTitle}`,
        hours: Math.max(1.5, Math.round(cleanPlannedQty * 0.5 * 10) / 10),
        instructions: `${bom.routingSummary} -> Final inspection before finished goods stock-in.`,
      },
    ];

    for (const st of stages) {
      const woId = generateSafeId('wo');
      const woCode = `WO-${prdCode.replace('PRD-', '')}-${st.seq}`;
      const woPayload: WorkOrderStructuredPayload = {
        productionOrderId: prdId,
        productionOrderCode: prdCode,
        bomCode: input.bomRecord.code,
        finishedProductCode: bom.finishedProductCode,
        operationStep: st.step,
        sequenceNumber: st.seq,
        workCenter: prdPayload.workCenter,
        assignedOperator: prdPayload.assignedOperator,
        plannedQty: cleanPlannedQty,
        consumedQty: 0,
        outputQty: 0,
        plannedHours: st.hours,
        actualHours: 0,
        scheduledDate: prdPayload.plannedStartDate,
        completedDate: '',
        instructions: st.instructions,
      };

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', woId),
        buildRawRecordDoc(ctx, woId, {
          module: 'work_order',
          code: woCode,
          title: st.step,
          subtitle: `${prdCode} · ${prdPayload.workCenter}`,
          status: 'Queued',
          category: prdPayload.workCenter,
          priority: input.priority || 'high',
          amount: st.hours,
          taxAmount: 0,
          quantity: cleanPlannedQty,
          minThreshold: 0,
          balance: 0,
          partyName: prdPayload.assignedOperator,
          partyEmail: bom.finishedProductCode,
          referenceCode: prdCode,
          dateIso: prdPayload.plannedStartDate,
          notes: serializeWorkOrderPayload(woPayload),
        })
      );
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.production_order_created',
      targetType: 'production_order',
      targetId: prdId,
      summary: `Created Production Order ${prdCode} for ${cleanPlannedQty} ${bom.outputUnit} of ${bom.finishedProductCode} (Std Cost: ${availability.standardTotalCost.toFixed(2)}) with 2 shop-floor Work Orders.`,
      severity: 'info',
    });

    return prdId;
  });
}

/**
 * Starts a Production Order:
 * 1. Verifies material availability across all raw materials in Inventory.
 * 2. Atomically deducts/reserves raw material quantities (including wastage) from Inventory products.
 * 3. Logs immutable Stock Movement (`Stock Out (-)`) records for each raw material consumed.
 * 4. Updates the Production Order status to `In Progress` and activates linked Work Orders.
 */
export async function startProductionOrder(
  ctx: TenantSecurityContext,
  productionOrder: WorkspaceRecord,
  allRecords: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (productionOrder.workspaceId && productionOrder.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant production order access denied.');
    }

    const freshSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', productionOrder.recordId)
    );
    const effectiveOrder = freshSnap.exists()
      ? ({ ...(freshSnap.data() as WorkspaceRecord), recordId: productionOrder.recordId } as WorkspaceRecord)
      : productionOrder;

    const prdMeta = parseProductionOrderPayload(effectiveOrder);

    if (prdMeta.materialsReservedOrConsumed || effectiveOrder.status === 'In Progress') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Production Order ${effectiveOrder.code} has already started and consumed raw materials.`
      );
    }
    if (effectiveOrder.status === 'Completed' || effectiveOrder.status === 'Cancelled') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot start a ${effectiveOrder.status} Production Order.`
      );
    }

    const bomRecord = allRecords.find(
      (r) =>
        r.module === 'bom' &&
        ((prdMeta.bomRecordId && r.recordId === prdMeta.bomRecordId) ||
          r.code.toLowerCase() === prdMeta.bomCode.toLowerCase())
    );

    if (!bomRecord) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Linked BOM (${prdMeta.bomCode}) not found in workspace records.`
      );
    }

    const bom = parseBomPayload(bomRecord);
    const availability = evaluateMaterialAvailability(bom, prdMeta.plannedQty, allRecords);

    if (!availability.isFullyAvailable) {
      const shortageDetails = availability.lines
        .filter((l) => !l.isAvailable)
        .map(
          (l) =>
            `${l.materialCode} "${l.materialTitle}": required ${l.grossRequiredQty} ${l.unit} (incl. ${l.wastagePct}% wastage), available ${l.availableStock} ${l.unit} (shortage: ${l.shortageQty} ${l.unit})`
        )
        .join(' | ');

      throw new NexvoraAppError(
        'MATERIAL_SHORTAGE',
        `Material availability check failed for ${effectiveOrder.code}. Insufficient raw material stock: ${shortageDetails}`
      );
    }

    const batch = writeBatch(db);
    const today = new Date().toISOString().slice(0, 10);
    const productRecords = allRecords.filter((r) => r.module === 'product');
    const runningStockByProductId = new Map<string, number>();
    const consumedManifest: ConsumedMaterialLedgerItem[] = [];
    let totalConsumedUnits = 0;
    let actualMaterialCost = 0;

    for (const line of availability.lines) {
      const prodDoc = productRecords.find(
        (p) =>
          (line.materialRecordId && p.recordId === line.materialRecordId) ||
          p.code.toLowerCase() === line.materialCode.toLowerCase()
      );

      if (!prodDoc) {
        throw new NexvoraAppError(
          'MATERIAL_SHORTAGE',
          `Raw material SKU ${line.materialCode} does not exist in Inventory.`
        );
      }

      const freshProdSnap = await getDoc(
        doc(db, 'workspaces', ctx.workspaceId, 'records', prodDoc.recordId)
      );
      const baseStock = runningStockByProductId.has(prodDoc.recordId)
        ? runningStockByProductId.get(prodDoc.recordId)!
        : freshProdSnap.exists()
        ? Number((freshProdSnap.data() as WorkspaceRecord).quantity ?? prodDoc.quantity)
        : prodDoc.quantity;

      if (baseStock < line.grossRequiredQty) {
        throw new NexvoraAppError(
          'MATERIAL_SHORTAGE',
          `Material availability check failed for ${effectiveOrder.code}: ${prodDoc.code} has ${baseStock} available, requires ${line.grossRequiredQty}.`
        );
      }

      const nextStock = Math.round((baseStock - line.grossRequiredQty) * 100) / 100;
      runningStockByProductId.set(prodDoc.recordId, nextStock);

      const nextStatus =
        nextStock <= 0
          ? 'Out of Stock'
          : nextStock <= prodDoc.minThreshold
          ? 'Low Stock'
          : 'Active';

      // 1. Deduct Raw Material Stock in Inventory
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', prodDoc.recordId), {
        quantity: nextStock,
        balance: nextStock,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      // 2. Log Stock Movement (Stock Out for Manufacturing Consumption)
      const movId = generateSafeId('mov');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
        buildRawRecordDoc(ctx, movId, {
          module: 'stock_movement',
          code: `MOV-MFG-${Date.now().toString().slice(-4)}-${line.materialCode.slice(-3)}`,
          title: `Raw Material Issue — ${prodDoc.title}`,
          subtitle: `Consumed by ${productionOrder.code} at ${prdMeta.workCenter}`,
          status: 'Stock Out (-)',
          category: prdMeta.workCenter,
          priority: nextStock <= prodDoc.minThreshold ? 'high' : 'medium',
          amount: line.estimatedLineCost,
          taxAmount: line.unitCost,
          quantity: line.grossRequiredQty,
          minThreshold: nextStock,
          balance: nextStock,
          partyName: prdMeta.assignedOperator,
          partyEmail: prodDoc.code,
          referenceCode: productionOrder.code,
          dateIso: today,
          notes: `Issued ${line.grossRequiredQty} ${line.unit} (Net ${line.netRequiredQty} + ${line.wastagePct}% wastage) for Production Order ${productionOrder.code}. Remaining stock: ${nextStock}.`,
        })
      );

      consumedManifest.push({
        materialRecordId: prodDoc.recordId,
        materialCode: prodDoc.code,
        materialTitle: prodDoc.title,
        unit: line.unit,
        plannedQtyWithWastage: line.grossRequiredQty,
        consumedQty: line.grossRequiredQty,
        unitCost: line.unitCost,
        totalCost: line.estimatedLineCost,
      });

      totalConsumedUnits += line.grossRequiredQty;
      actualMaterialCost += line.estimatedLineCost;
    }

    const roundedConsumedUnits = Math.round(totalConsumedUnits * 100) / 100;
    const roundedActualMaterialCost = Math.round(actualMaterialCost * 100) / 100;
    const actualTotalCostSoFar =
      Math.round((roundedActualMaterialCost + prdMeta.standardLaborOverheadCost) * 100) / 100;
    const currentVariance =
      Math.round((actualTotalCostSoFar - prdMeta.standardTotalCost) * 100) / 100;

    const updatedPrdPayload: ProductionOrderStructuredPayload = {
      ...prdMeta,
      consumedQty: roundedConsumedUnits,
      actualMaterialCost: roundedActualMaterialCost,
      actualLaborOverheadCost: prdMeta.standardLaborOverheadCost,
      actualTotalCost: actualTotalCostSoFar,
      costVariance: currentVariance,
      materialsReservedOrConsumed: true,
      consumedManifest,
    };

    // 3. Update Production Order to In Progress
    batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', productionOrder.recordId), {
      status: 'In Progress',
      minThreshold: roundedConsumedUnits,
      taxAmount: actualTotalCostSoFar,
      notes: serializeProductionOrderPayload(updatedPrdPayload),
      updatedAt: serverTimestamp(),
    });

    // 4. Activate linked Work Orders
    const linkedWorkOrders = allRecords.filter(
      (r) =>
        r.module === 'work_order' &&
        r.referenceCode.toLowerCase() === productionOrder.code.toLowerCase() &&
        r.status === 'Queued'
    );

    for (const wo of linkedWorkOrders) {
      const woMeta = parseWorkOrderPayload(wo);
      const updatedWo: WorkOrderStructuredPayload = {
        ...woMeta,
        consumedQty: roundedConsumedUnits,
      };
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', wo.recordId), {
        status: 'In Progress',
        minThreshold: roundedConsumedUnits,
        notes: serializeWorkOrderPayload(updatedWo),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.production_started',
      targetType: 'production_order',
      targetId: productionOrder.recordId,
      summary: `Started Production Order ${productionOrder.code}: reserved & consumed ${consumedManifest.length} raw material lines (${roundedConsumedUnits} total units, cost ${roundedActualMaterialCost.toFixed(2)}) at ${prdMeta.workCenter}.`,
      severity: 'info',
    });
  });
}

/**
 * Updates Production Order status (e.g. to Quality Check), Work Center, Assigned Operator, or Actual Cost adjustments.
 */
export async function updateProductionOrderExecution(
  ctx: TenantSecurityContext,
  productionOrder: WorkspaceRecord,
  updates: {
    status?: ProductionOrderStatus;
    workCenter?: string;
    assignedOperator?: string;
    additionalMaterialOrScrapCost?: number;
    actualLaborOverheadCost?: number;
    remarks?: string;
  }
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (productionOrder.workspaceId && productionOrder.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant production order access denied.');
    }
    if (productionOrder.status === 'Completed' || productionOrder.status === 'Cancelled') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot modify execution parameters of a ${productionOrder.status} Production Order.`
      );
    }
    if (updates.status === 'Completed' || updates.status === 'Cancelled') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Use completeProductionOrder or rollbackAndCancelProductionOrder to transition to ${updates.status}.`
      );
    }
    const prdMeta = parseProductionOrderPayload(productionOrder);
    const nextWorkCenter = sanitizeString(updates.workCenter ?? prdMeta.workCenter, 80);
    const nextOperator = sanitizeString(updates.assignedOperator ?? prdMeta.assignedOperator, 120);
    const nextStatus = updates.status ?? (productionOrder.status as ProductionOrderStatus);

    const extraMatCost =
      updates.additionalMaterialOrScrapCost !== undefined
        ? Number(updates.additionalMaterialOrScrapCost)
        : 0;
    const nextActualMaterial = Math.max(0, Math.round((prdMeta.actualMaterialCost + extraMatCost) * 100) / 100);
    const nextActualLabor =
      updates.actualLaborOverheadCost !== undefined
        ? Math.max(0, Number(updates.actualLaborOverheadCost))
        : prdMeta.actualLaborOverheadCost;
    const nextActualTotal = Math.round((nextActualMaterial + nextActualLabor) * 100) / 100;
    const nextVariance = Math.round((nextActualTotal - prdMeta.standardTotalCost) * 100) / 100;

    const updatedPayload: ProductionOrderStructuredPayload = {
      ...prdMeta,
      workCenter: nextWorkCenter,
      assignedOperator: nextOperator,
      actualMaterialCost: nextActualMaterial,
      actualLaborOverheadCost: nextActualLabor,
      actualTotalCost: nextActualTotal,
      costVariance: nextVariance,
      remarks: updates.remarks !== undefined ? sanitizeString(updates.remarks, 300) : prdMeta.remarks,
    };

    try {
      await writeBatch(db)
        .update(doc(db, 'workspaces', ctx.workspaceId, 'records', productionOrder.recordId), {
          status: nextStatus,
          category: nextWorkCenter,
          partyName: nextOperator,
          subtitle: `BOM ${prdMeta.bomCode} · ${nextWorkCenter}`,
          taxAmount: nextActualTotal,
          notes: serializeProductionOrderPayload(updatedPayload),
          updatedAt: serverTimestamp(),
        })
        .commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `workspaces/${ctx.workspaceId}/records/${productionOrder.recordId}`
      );
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.production_updated',
      targetType: 'production_order',
      targetId: productionOrder.recordId,
      summary: `Updated ${productionOrder.code}: Status=${nextStatus}, WorkCenter=${nextWorkCenter}, Operator=${nextOperator}, ActualCost=${nextActualTotal.toFixed(2)} (Variance: ${nextVariance >= 0 ? '+' : ''}${nextVariance.toFixed(2)}).`,
      severity: 'info',
    });
  });
}

/**
 * Completes a Production Order:
 * 1. Ensures raw materials were already consumed (Wait-free: if not yet started, validates & consumes them atomically).
 * 2. Credits Finished Goods (`outputQty`) to Inventory and creates a `Stock In (+)` stock movement.
 * 3. Computes final Production Cost & Cost Variance and posts a balanced Double-Entry Accounting Journal.
 * 4. Marks linked Work Orders and the Production Order as `Completed`.
 */
export async function completeProductionOrder(
  ctx: TenantSecurityContext,
  productionOrder: WorkspaceRecord,
  options: {
    actualOutputQty?: number;
    scrapQty?: number;
    actualLaborOverheadCost?: number;
    extraMaterialVarianceCost?: number;
  },
  allRecords: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (productionOrder.workspaceId && productionOrder.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant production order access denied.');
    }

    const initialSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', productionOrder.recordId)
    );
    let currentOrder = initialSnap.exists()
      ? ({ ...(initialSnap.data() as WorkspaceRecord), recordId: productionOrder.recordId } as WorkspaceRecord)
      : productionOrder;

    const initialMeta = parseProductionOrderPayload(currentOrder);

    if (currentOrder.status === 'Completed' || initialMeta.finishedGoodsCredited) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Production Order ${currentOrder.code} is already completed.`
      );
    }
    if (currentOrder.status === 'Cancelled') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot complete a Cancelled Production Order (${currentOrder.code}).`
      );
    }
    if (options.actualOutputQty !== undefined && Number(options.actualOutputQty) <= 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Actual output quantity must be greater than zero.'
      );
    }

    // If the order hasn't started yet, start it first so raw materials are never skipped
    if (
      currentOrder.status === 'Draft' ||
      currentOrder.status === 'Planned' ||
      !initialMeta.materialsReservedOrConsumed
    ) {
      await startProductionOrder(ctx, currentOrder, allRecords);
      const afterStartSnap = await getDoc(
        doc(db, 'workspaces', ctx.workspaceId, 'records', currentOrder.recordId)
      );
      if (afterStartSnap.exists()) {
        currentOrder = {
          ...(afterStartSnap.data() as WorkspaceRecord),
          recordId: currentOrder.recordId,
        } as WorkspaceRecord;
      }
    }

    const prdMeta = parseProductionOrderPayload(currentOrder);
    const outputQty =
      options.actualOutputQty !== undefined && Number(options.actualOutputQty) > 0
        ? Number(options.actualOutputQty)
        : prdMeta.plannedQty;
    const scrapQty =
      options.scrapQty !== undefined
        ? Math.max(0, Number(options.scrapQty))
        : Math.max(0, prdMeta.plannedQty - outputQty);

    const baseMaterialCost =
      prdMeta.actualMaterialCost > 0 ? prdMeta.actualMaterialCost : prdMeta.standardMaterialCost;
    const extraMatCost = Number(options.extraMaterialVarianceCost) || 0;
    const finalMaterialCost = Math.max(0, Math.round((baseMaterialCost + extraMatCost) * 100) / 100);
    const finalLaborOverheadCost =
      options.actualLaborOverheadCost !== undefined
        ? Math.max(0, Number(options.actualLaborOverheadCost))
        : prdMeta.actualLaborOverheadCost > 0
        ? prdMeta.actualLaborOverheadCost
        : prdMeta.standardLaborOverheadCost;

    const finalActualTotalCost =
      Math.round((finalMaterialCost + finalLaborOverheadCost) * 100) / 100;
    const finalCostVariance =
      Math.round((finalActualTotalCost - prdMeta.standardTotalCost) * 100) / 100;
    const effectiveUnitCost =
      outputQty > 0 ? Math.round((finalActualTotalCost / outputQty) * 100) / 100 : 0;

    const batch = writeBatch(db);
    const today = new Date().toISOString().slice(0, 10);
    const productRecords = allRecords.filter((r) => r.module === 'product');

    // Find or create Finished Product in Inventory
    const finishedGood = productRecords.find(
      (p) =>
        (prdMeta.finishedProductId && p.recordId === prdMeta.finishedProductId) ||
        p.code.toLowerCase() === prdMeta.finishedProductCode.toLowerCase()
    );

    let finishedProductId = finishedGood?.recordId || prdMeta.finishedProductId;
    let nextFgStock = outputQty;

    if (finishedGood) {
      const freshFgSnap = await getDoc(
        doc(db, 'workspaces', ctx.workspaceId, 'records', finishedGood.recordId)
      );
      const currentFgQty = freshFgSnap.exists()
        ? Number((freshFgSnap.data() as WorkspaceRecord).quantity ?? finishedGood.quantity)
        : finishedGood.quantity;
      nextFgStock = Math.round((currentFgQty + outputQty) * 100) / 100;
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', finishedGood.recordId), {
        quantity: nextFgStock,
        balance: nextFgStock,
        taxAmount: effectiveUnitCost > 0 ? effectiveUnitCost : finishedGood.taxAmount,
        status: nextFgStock <= finishedGood.minThreshold ? 'Low Stock' : 'Active',
        updatedAt: serverTimestamp(),
      });
    } else {
      finishedProductId = generateSafeId('prod');
      const sellingPrice = Math.round(effectiveUnitCost * 1.45);
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', finishedProductId),
        buildRawRecordDoc(ctx, finishedProductId, {
          module: 'product',
          code: prdMeta.finishedProductCode,
          title: prdMeta.finishedProductTitle,
          subtitle: `Finished Good (${prdMeta.outputUnit}) · Produced via ${productionOrder.code}`,
          status: 'Active',
          category: 'WH-FINISHED-GOODS',
          priority: 'high',
          amount: sellingPrice,
          taxAmount: effectiveUnitCost,
          quantity: outputQty,
          minThreshold: 5,
          balance: outputQty,
          partyName: prdMeta.assignedOperator,
          partyEmail: '',
          referenceCode: productionOrder.code,
          dateIso: today,
          notes: `Manufactured finished good from BOM ${prdMeta.bomCode}. Unit Cost: ${effectiveUnitCost}.`,
        })
      );
    }

    // 2. Create Stock Movement (Stock In for Finished Goods Output)
    const movId = generateSafeId('mov');
    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
      buildRawRecordDoc(ctx, movId, {
        module: 'stock_movement',
        code: `MOV-FG-${Date.now().toString().slice(-5)}`,
        title: `Finished Goods Receipt — ${prdMeta.finishedProductTitle}`,
        subtitle: `Output from ${productionOrder.code} (${prdMeta.workCenter})`,
        status: 'Stock In (+)',
        category: 'WH-FINISHED-GOODS',
        priority: 'medium',
        amount: finalActualTotalCost,
        taxAmount: effectiveUnitCost,
        quantity: outputQty,
        minThreshold: nextFgStock,
        balance: nextFgStock,
        partyName: prdMeta.assignedOperator,
        partyEmail: prdMeta.finishedProductCode,
        referenceCode: productionOrder.code,
        dateIso: today,
        notes: `Completed ${productionOrder.code}: received ${outputQty} ${prdMeta.outputUnit} of ${prdMeta.finishedProductCode} into Inventory (Scrap: ${scrapQty}). New stock: ${nextFgStock}.`,
      })
    );

    // 3. Post Balanced Double-Entry Manufacturing Capitalization Journal
    if (finalActualTotalCost > 0) {
      const jrnId = generateSafeId('jrn');
      const jrnCode = `JRN-MFG-${Date.now().toString().slice(-5)}`;
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId),
        buildRawRecordDoc(ctx, jrnId, {
          module: 'journal_entry',
          code: jrnCode,
          title: `Finished Goods Capitalization — ${productionOrder.code}`,
          subtitle: 'Dr 1300 Finished Goods Inventory / Cr 5100 WIP & Production Absorption',
          status: 'Posted',
          category: '1300 · 5100',
          priority: 'matched',
          amount: finalActualTotalCost,
          taxAmount: finalActualTotalCost,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: prdMeta.assignedOperator,
          partyEmail: prdMeta.finishedProductCode,
          referenceCode: productionOrder.code,
          dateIso: today,
          notes: `Dr 1300 Finished Goods (${prdMeta.finishedProductCode} × ${outputQty}): ${finalActualTotalCost.toFixed(2)} | Cr 5100 WIP Absorption: ${finalActualTotalCost.toFixed(2)} | Cost Variance: ${finalCostVariance.toFixed(2)}`,
        })
      );
    }

    // 4. Complete Linked Work Orders
    const linkedWorkOrders = allRecords.filter(
      (r) =>
        r.module === 'work_order' &&
        r.referenceCode.toLowerCase() === productionOrder.code.toLowerCase() &&
        r.status !== 'Cancelled'
    );

    for (const wo of linkedWorkOrders) {
      const woMeta = parseWorkOrderPayload(wo);
      const updatedWo: WorkOrderStructuredPayload = {
        ...woMeta,
        outputQty,
        actualHours: woMeta.actualHours > 0 ? woMeta.actualHours : woMeta.plannedHours,
        completedDate: today,
      };
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', wo.recordId), {
        status: 'Completed',
        balance: outputQty,
        taxAmount: updatedWo.actualHours,
        notes: serializeWorkOrderPayload(updatedWo),
        updatedAt: serverTimestamp(),
      });
    }

    // 5. Update Production Order to Completed
    const completedPayload: ProductionOrderStructuredPayload = {
      ...prdMeta,
      finishedProductId,
      outputQty,
      scrapQty,
      completedDate: today,
      actualMaterialCost: finalMaterialCost,
      actualLaborOverheadCost: finalLaborOverheadCost,
      actualTotalCost: finalActualTotalCost,
      costVariance: finalCostVariance,
      materialsReservedOrConsumed: true,
      finishedGoodsCredited: true,
    };

    batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', productionOrder.recordId), {
      status: 'Completed',
      balance: outputQty,
      taxAmount: finalActualTotalCost,
      priority: finalCostVariance > 0 ? 'high' : 'matched',
      notes: serializeProductionOrderPayload(completedPayload),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.production_completed',
      targetType: 'production_order',
      targetId: productionOrder.recordId,
      summary: `Completed Production Order ${productionOrder.code}: added +${outputQty} ${prdMeta.outputUnit} of ${prdMeta.finishedProductCode} to Inventory. Actual Cost: ${finalActualTotalCost.toFixed(2)} (Variance: ${finalCostVariance >= 0 ? '+' : ''}${finalCostVariance.toFixed(2)}).`,
      severity: 'info',
    });
  });
}

/**
 * Safely rolls back and cancels a Production Order:
 * - If raw materials were reserved/consumed, restores exact quantities back to Inventory and logs compensating Stock Movements.
 * - If finished goods were already credited, verifies stock and reverses finished goods before restoring raw materials.
 * - Marks the Production Order and linked Work Orders as `Cancelled`.
 */
export async function rollbackAndCancelProductionOrder(
  ctx: TenantSecurityContext,
  productionOrder: WorkspaceRecord,
  reason: string,
  allRecords: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (productionOrder.workspaceId && productionOrder.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant production order access denied.');
    }

    const freshOrderSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', productionOrder.recordId)
    );
    const effectiveOrder = freshOrderSnap.exists()
      ? ({ ...(freshOrderSnap.data() as WorkspaceRecord), recordId: productionOrder.recordId } as WorkspaceRecord)
      : productionOrder;

    if (effectiveOrder.status === 'Cancelled') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Production Order ${effectiveOrder.code} is already cancelled.`
      );
    }

    const prdMeta = parseProductionOrderPayload(effectiveOrder);
    const productRecords = allRecords.filter((r) => r.module === 'product');
    const batch = writeBatch(db);
    const today = new Date().toISOString().slice(0, 10);

    // 1. If Finished Goods were already added to Inventory, safely reverse them first
    if (prdMeta.finishedGoodsCredited && prdMeta.outputQty > 0) {
      const fgDoc = productRecords.find(
        (p) =>
          (prdMeta.finishedProductId && p.recordId === prdMeta.finishedProductId) ||
          p.code.toLowerCase() === prdMeta.finishedProductCode.toLowerCase()
      );
      if (fgDoc) {
        const freshFgSnap = await getDoc(
          doc(db, 'workspaces', ctx.workspaceId, 'records', fgDoc.recordId)
        );
        const liveFgStock = freshFgSnap.exists()
          ? Number((freshFgSnap.data() as WorkspaceRecord).quantity ?? fgDoc.quantity)
          : fgDoc.quantity;

        if (liveFgStock < prdMeta.outputQty) {
          throw new NexvoraAppError(
            'VALIDATION_ERROR',
            `Cannot reverse completed Production Order ${effectiveOrder.code}: Finished Good ${fgDoc.code} only has ${liveFgStock} in stock, but ${prdMeta.outputQty} were produced (some units already sold/dispatched).`
          );
        }
        const revertedFgStock = Math.round((liveFgStock - prdMeta.outputQty) * 100) / 100;
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', fgDoc.recordId), {
          quantity: revertedFgStock,
          balance: revertedFgStock,
          status:
            revertedFgStock <= 0
              ? 'Out of Stock'
              : revertedFgStock <= fgDoc.minThreshold
              ? 'Low Stock'
              : 'Active',
          updatedAt: serverTimestamp(),
        });

        const fgMovId = generateSafeId('mov');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', fgMovId),
          buildRawRecordDoc(ctx, fgMovId, {
            module: 'stock_movement',
            code: `MOV-REV-FG-${Date.now().toString().slice(-4)}`,
            title: `Rollback Finished Goods — ${fgDoc.title}`,
            subtitle: `Reversal of ${effectiveOrder.code}`,
            status: 'Stock Out (-)',
            category: 'WH-FINISHED-GOODS',
            priority: 'high',
            amount: prdMeta.actualTotalCost,
            taxAmount: 0,
            quantity: prdMeta.outputQty,
            minThreshold: revertedFgStock,
            balance: revertedFgStock,
            partyName: ctx.actorName,
            partyEmail: fgDoc.code,
            referenceCode: effectiveOrder.code,
            dateIso: today,
            notes: `Reversed +${prdMeta.outputQty} ${prdMeta.outputUnit} finished output due to rollback of ${effectiveOrder.code}.`,
          })
        );

        // Post balanced Reversal Journal Entry if Finished Goods Capitalization had been posted
        if (prdMeta.actualTotalCost > 0) {
          const revJrnId = generateSafeId('jrn');
          const revJrnCode = `JRN-REV-MFG-${Date.now().toString().slice(-4)}`;
          batch.set(
            doc(db, 'workspaces', ctx.workspaceId, 'records', revJrnId),
            buildRawRecordDoc(ctx, revJrnId, {
              module: 'journal_entry',
              code: revJrnCode,
              title: `Production Rollback Reversal — ${effectiveOrder.code}`,
              subtitle: 'Dr 5100 WIP & Production Absorption / Cr 1300 Finished Goods Inventory',
              status: 'Posted',
              category: '5100 · 1300',
              priority: 'matched',
              amount: prdMeta.actualTotalCost,
              taxAmount: prdMeta.actualTotalCost,
              quantity: 2,
              minThreshold: 100,
              balance: 0,
              partyName: ctx.actorName,
              partyEmail: fgDoc.code,
              referenceCode: effectiveOrder.code,
              dateIso: today,
              notes: `Dr 5100 WIP Reversal: ${prdMeta.actualTotalCost.toFixed(2)} | Cr 1300 Finished Goods (${fgDoc.code}): ${prdMeta.actualTotalCost.toFixed(2)}`,
            })
          );
        }
      }
    }

    // 2. If Raw Materials were reserved/consumed, restore each line back to Inventory
    let restoredMaterialLines = 0;
    const runningRestoredStockByProductId = new Map<string, number>();
    if (prdMeta.materialsReservedOrConsumed && prdMeta.consumedManifest.length > 0) {
      for (const item of prdMeta.consumedManifest) {
        const rmDoc = productRecords.find(
          (p) =>
            (item.materialRecordId && p.recordId === item.materialRecordId) ||
            p.code.toLowerCase() === item.materialCode.toLowerCase()
        );
        if (rmDoc && item.consumedQty > 0) {
          const freshRmSnap = await getDoc(
            doc(db, 'workspaces', ctx.workspaceId, 'records', rmDoc.recordId)
          );
          const baseStock = runningRestoredStockByProductId.has(rmDoc.recordId)
            ? runningRestoredStockByProductId.get(rmDoc.recordId)!
            : freshRmSnap.exists()
            ? Number((freshRmSnap.data() as WorkspaceRecord).quantity ?? rmDoc.quantity)
            : rmDoc.quantity;

          const restoredStock = Math.round((baseStock + item.consumedQty) * 100) / 100;
          runningRestoredStockByProductId.set(rmDoc.recordId, restoredStock);

          batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', rmDoc.recordId), {
            quantity: restoredStock,
            balance: restoredStock,
            status: restoredStock <= rmDoc.minThreshold ? 'Low Stock' : 'Active',
            updatedAt: serverTimestamp(),
          });

          const rmMovId = generateSafeId('mov');
          batch.set(
            doc(db, 'workspaces', ctx.workspaceId, 'records', rmMovId),
            buildRawRecordDoc(ctx, rmMovId, {
              module: 'stock_movement',
              code: `MOV-RBK-${Date.now().toString().slice(-4)}-${item.materialCode.slice(-3)}`,
              title: `Material Rollback Return — ${rmDoc.title}`,
              subtitle: `Restored from cancelled ${productionOrder.code}`,
              status: 'Stock In (+)',
              category: prdMeta.workCenter,
              priority: 'medium',
              amount: item.totalCost,
              taxAmount: item.unitCost,
              quantity: item.consumedQty,
              minThreshold: restoredStock,
              balance: restoredStock,
              partyName: ctx.actorName,
              partyEmail: rmDoc.code,
              referenceCode: productionOrder.code,
              dateIso: today,
              notes: `Rolled back and restored +${item.consumedQty} ${item.unit} to Inventory from cancelled Production Order ${productionOrder.code}. Reason: ${reason || 'Operator rollback'}.`,
            })
          );
          restoredMaterialLines += 1;
        }
      }
    }

    // 3. Cancel Linked Work Orders
    const linkedWorkOrders = allRecords.filter(
      (r) =>
        r.module === 'work_order' &&
        r.referenceCode.toLowerCase() === productionOrder.code.toLowerCase() &&
        r.status !== 'Cancelled'
    );

    for (const wo of linkedWorkOrders) {
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', wo.recordId), {
        status: 'Cancelled',
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Mark Production Order Cancelled
    const cancelledPayload: ProductionOrderStructuredPayload = {
      ...prdMeta,
      consumedQty: 0,
      outputQty: 0,
      materialsReservedOrConsumed: false,
      finishedGoodsCredited: false,
      remarks: `Cancelled & Rolled Back (${today}): ${reason || 'Operator initiated rollback'}`,
    };

    batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', productionOrder.recordId), {
      status: 'Cancelled',
      minThreshold: 0,
      balance: 0,
      notes: serializeProductionOrderPayload(cancelledPayload),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.production_rolled_back',
      targetType: 'production_order',
      targetId: productionOrder.recordId,
      summary: `Rolled back and cancelled ${productionOrder.code}: restored ${restoredMaterialLines} raw material stock lines to Inventory. Reason: ${reason || 'Operator rollback'}.`,
      severity: 'warning',
    });
  });
}

/**
 * Updates a Shop-Floor Work Order status, operator, work center, or logged hours.
 */
export async function updateShopFloorWorkOrder(
  ctx: TenantSecurityContext,
  workOrder: WorkspaceRecord,
  updates: {
    status?: WorkOrderStatus;
    workCenter?: string;
    assignedOperator?: string;
    actualHours?: number;
    outputQty?: number;
  }
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (workOrder.workspaceId && workOrder.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant work order access denied.');
    }
    if (workOrder.status === 'Cancelled') {
      throw new NexvoraAppError('VALIDATION_ERROR', `Cannot update a Cancelled Work Order (${workOrder.code}).`);
    }
    const woMeta = parseWorkOrderPayload(workOrder);
    const nextStatus = updates.status ?? (workOrder.status as WorkOrderStatus);
    const nextWorkCenter = sanitizeString(updates.workCenter ?? woMeta.workCenter, 80);
    const nextOperator = sanitizeString(updates.assignedOperator ?? woMeta.assignedOperator, 120);
    const nextActualHours =
      updates.actualHours !== undefined ? Math.max(0, Number(updates.actualHours)) : woMeta.actualHours;
    const nextOutputQty =
      updates.outputQty !== undefined ? Math.max(0, Number(updates.outputQty)) : woMeta.outputQty;
    const today = new Date().toISOString().slice(0, 10);

    const updatedPayload: WorkOrderStructuredPayload = {
      ...woMeta,
      workCenter: nextWorkCenter,
      assignedOperator: nextOperator,
      actualHours: nextActualHours,
      outputQty: nextOutputQty,
      completedDate: nextStatus === 'Completed' ? today : woMeta.completedDate,
    };

    try {
      await writeBatch(db)
        .update(doc(db, 'workspaces', ctx.workspaceId, 'records', workOrder.recordId), {
          status: nextStatus,
          category: nextWorkCenter,
          partyName: nextOperator,
          taxAmount: nextActualHours,
          balance: nextOutputQty,
          notes: serializeWorkOrderPayload(updatedPayload),
          updatedAt: serverTimestamp(),
        })
        .commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `workspaces/${ctx.workspaceId}/records/${workOrder.recordId}`
      );
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.work_order_updated',
      targetType: 'work_order',
      targetId: workOrder.recordId,
      summary: `Updated Work Order ${workOrder.code} (${woMeta.productionOrderCode}): Status=${nextStatus}, WorkCenter=${nextWorkCenter}, Operator=${nextOperator}.`,
      severity: 'info',
    });
  });
}

/**
 * Replenishes a Raw Material SKU in Inventory and logs a Stock In (+) movement so operators can resolve shortages immediately.
 */
export async function quickRestockRawMaterial(
  ctx: TenantSecurityContext,
  materialCode: string,
  materialTitle: string,
  addQty: number,
  unitCost: number,
  existingProducts: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanQty = Math.max(1, Number(addQty) || 25);
    const cleanCost = Math.max(0, Number(unitCost) || 500);
    const today = new Date().toISOString().slice(0, 10);
    const batch = writeBatch(db);

    const existing = existingProducts.find(
      (p) => p.code.toLowerCase() === materialCode.trim().toLowerCase()
    );

    let nextStock = cleanQty;
    if (existing) {
      nextStock = Math.round((existing.quantity + cleanQty) * 100) / 100;
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', existing.recordId), {
        quantity: nextStock,
        balance: nextStock,
        status: nextStock <= existing.minThreshold ? 'Low Stock' : 'Active',
        updatedAt: serverTimestamp(),
      });
    } else {
      const prodId = generateSafeId('prod');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', prodId),
        buildRawRecordDoc(ctx, prodId, {
          module: 'product',
          code: materialCode,
          title: materialTitle,
          subtitle: 'Raw Material Input · WH-RAW-MATERIALS',
          status: 'Active',
          category: 'WH-RAW-MATERIALS',
          priority: 'high',
          amount: Math.round(cleanCost * 1.25),
          taxAmount: cleanCost,
          quantity: cleanQty,
          minThreshold: 15,
          balance: cleanQty,
          partyName: 'Primary Material Supplier',
          partyEmail: '',
          referenceCode: 'LOT-RM-2026',
          dateIso: today,
          notes: `Raw material stocked for BOM production.`,
        })
      );
    }

    const movId = generateSafeId('mov');
    batch.set(
      doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
      buildRawRecordDoc(ctx, movId, {
        module: 'stock_movement',
        code: `MOV-RM-${Date.now().toString().slice(-5)}`,
        title: `Raw Material Replenishment — ${materialTitle}`,
        subtitle: `SKU ${materialCode} · WH-RAW-MATERIALS`,
        status: 'Stock In (+)',
        category: 'WH-RAW-MATERIALS',
        priority: 'medium',
        amount: cleanQty * cleanCost,
        taxAmount: cleanCost,
        quantity: cleanQty,
        minThreshold: nextStock,
        balance: nextStock,
        partyName: ctx.actorName,
        partyEmail: materialCode,
        referenceCode: materialCode,
        dateIso: today,
        notes: `Replenished +${cleanQty} units of raw material ${materialCode}. Available stock: ${nextStock}.`,
      })
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'manufacturing.raw_material_restocked',
      targetType: 'product',
      targetId: existing?.recordId || materialCode,
      summary: `Replenished +${cleanQty} units of raw material ${materialCode} (${materialTitle}). New stock: ${nextStock}.`,
      severity: 'info',
    });
  });
}

/**
 * Seeds vertical-adaptive Manufacturing BOMs, Raw Materials, Finished Goods, Production Orders, and Work Orders.
 */
export async function seedManufacturingSampleData(
  ctx: TenantSecurityContext,
  businessType: BusinessType,
  existingRecords: WorkspaceRecord[]
): Promise<number> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const v = getBusinessTypeConfig(businessType);
    const today = new Date().toISOString().slice(0, 10);
    const batch = writeBatch(db);
    let createdCount = 0;

    const rm1Id = generateSafeId('prod');
    const rm2Id = generateSafeId('prod');
    const rm3Id = generateSafeId('prod');
    const fg1Id = generateSafeId('prod');
    const fg2Id = generateSafeId('prod');

    const rm1Code = 'RM-4101';
    const rm2Code = 'RM-4102';
    const rm3Code = 'RM-4103';
    const fg1Code = 'FG-5101';
    const fg2Code = 'FG-5102';

    const existingCodes = new Set(existingRecords.map((r) => r.code.toUpperCase()));

    // 1. Raw Materials (2 sufficient, 1 intentionally low to demonstrate shortage checks)
    const rawMaterials = [
      {
        id: rm1Id,
        code: rm1Code,
        title: `${v.label} Primary Grade Input A`,
        subtitle: `${v.terminology.rawMaterialEntity} · WH-RAW-01`,
        status: 'Active',
        qty: 120,
        minThreshold: 25,
        unitCost: 850,
        unit: 'units',
      },
      {
        id: rm2Id,
        code: rm2Code,
        title: `${v.label} Precision Sub-Component B`,
        subtitle: `${v.terminology.rawMaterialEntity} · WH-RAW-01`,
        status: 'Active',
        qty: 85,
        minThreshold: 20,
        unitCost: 620,
        unit: 'units',
      },
      {
        id: rm3Id,
        code: rm3Code,
        title: `${v.label} Specialized Catalyst / Trim C`,
        subtitle: `${v.terminology.rawMaterialEntity} · WH-RAW-02`,
        status: 'Low Stock',
        qty: 8,
        minThreshold: 20,
        unitCost: 1400,
        unit: 'kg',
      },
    ];

    for (const rm of rawMaterials) {
      if (!existingCodes.has(rm.code)) {
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', rm.id),
          buildRawRecordDoc(ctx, rm.id, {
            module: 'product',
            code: rm.code,
            title: rm.title,
            subtitle: rm.subtitle,
            status: rm.status,
            category: 'WH-RAW-MATERIALS',
            priority: rm.status === 'Low Stock' ? 'critical' : 'high',
            amount: Math.round(rm.unitCost * 1.3),
            taxAmount: rm.unitCost,
            quantity: rm.qty,
            minThreshold: rm.minThreshold,
            balance: rm.qty,
            partyName: 'Apex Industrial & Supply Co.',
            partyEmail: 'supply@apexsupply.in',
            referenceCode: 'LOT-RM-2026',
            dateIso: today,
            notes: `Raw Material (${rm.unit}) for ${v.terminology.bomEntity}. Unit Cost: ${rm.unitCost}.`,
          })
        );
        createdCount += 1;
      }
    }

    // 2. Finished Goods in Inventory
    const finishedGoods = [
      {
        id: fg1Id,
        code: fg1Code,
        title: `${v.label} Flagship Assembly Alpha`,
        subtitle: `${v.terminology.finishedGoodEntity} · BOM-2026-01`,
        sellingPrice: 9800,
        unitCost: 5940,
        qty: 14,
      },
      {
        id: fg2Id,
        code: fg2Code,
        title: `${v.label} Pro Series Batch Beta`,
        subtitle: `${v.terminology.finishedGoodEntity} · BOM-2026-02`,
        sellingPrice: 16500,
        unitCost: 10450,
        qty: 4,
      },
    ];

    for (const fg of finishedGoods) {
      if (!existingCodes.has(fg.code)) {
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', fg.id),
          buildRawRecordDoc(ctx, fg.id, {
            module: 'product',
            code: fg.code,
            title: fg.title,
            subtitle: fg.subtitle,
            status: 'Active',
            category: 'WH-FINISHED-GOODS',
            priority: 'high',
            amount: fg.sellingPrice,
            taxAmount: fg.unitCost,
            quantity: fg.qty,
            minThreshold: 5,
            balance: fg.qty,
            partyName: 'In-House Production',
            partyEmail: '',
            referenceCode: 'BOM-2026-01',
            dateIso: today,
            notes: `Finished Product produced internally. Standard Unit Cost: ${fg.unitCost}.`,
          })
        );
        createdCount += 1;
      }
    }

    const wc1 = v.terminology.defaultWorkCenters[0] || 'WC-CELL-01';
    const wc2 = v.terminology.defaultWorkCenters[1] || 'WC-CELL-02';

    // 3. BOM 1 (Ready to run — materials sufficient)
    const bom1Id = generateSafeId('bom');
    const bom1Payload: BomStructuredPayload = {
      finishedProductId: fg1Id,
      finishedProductCode: fg1Code,
      finishedProductTitle: `${v.label} Flagship Assembly Alpha`,
      outputUnit: 'units',
      baseOutputQty: 1,
      laborCostPerUnit: 750,
      overheadCostPerUnit: 450,
      defaultWorkCenter: wc1,
      routingSummary: 'Stage 10 Precision Kitting -> Stage 20 Core Assembly & Calibration',
      materials: [
        {
          materialRecordId: rm1Id,
          materialCode: rm1Code,
          materialTitle: `${v.label} Primary Grade Input A`,
          qtyPerUnit: 3,
          unit: 'units',
          wastagePct: 5,
          unitCost: 850,
        },
        {
          materialRecordId: rm2Id,
          materialCode: rm2Code,
          materialTitle: `${v.label} Precision Sub-Component B`,
          qtyPerUnit: 2,
          unit: 'units',
          wastagePct: 4,
          unitCost: 620,
        },
      ],
    };
    const bom1Costs = calculateBomUnitCosts(bom1Payload);

    if (!existingCodes.has('BOM-2026-01')) {
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', bom1Id),
        buildRawRecordDoc(ctx, bom1Id, {
          module: 'bom',
          code: 'BOM-2026-01',
          title: `${v.label} Flagship Assembly Alpha — Master BOM`,
          subtitle: `Output: 1 units of ${fg1Code} (2 Raw Materials · 4.5% Avg Wastage)`,
          status: 'Active',
          category: wc1,
          priority: 'high',
          amount: bom1Costs.standardUnitCost,
          taxAmount: bom1Costs.laborOverheadPerUnit,
          quantity: 1,
          minThreshold: 4.5,
          balance: 2,
          partyName: `${v.label} Flagship Assembly Alpha`,
          partyEmail: fg1Code,
          referenceCode: fg1Code,
          dateIso: today,
          notes: serializeBomPayload(bom1Payload),
        })
      );
      createdCount += 1;
    }

    // 4. BOM 2 (Uses RM-4103 which has low stock, demonstrating live shortage detection)
    const bom2Id = generateSafeId('bom');
    const bom2Payload: BomStructuredPayload = {
      finishedProductId: fg2Id,
      finishedProductCode: fg2Code,
      finishedProductTitle: `${v.label} Pro Series Batch Beta`,
      outputUnit: 'units',
      baseOutputQty: 1,
      laborCostPerUnit: 1200,
      overheadCostPerUnit: 800,
      defaultWorkCenter: wc2,
      routingSummary: 'Stage 10 High-Spec Mixing -> Stage 20 Thermal Cure & QA',
      materials: [
        {
          materialRecordId: rm1Id,
          materialCode: rm1Code,
          materialTitle: `${v.label} Primary Grade Input A`,
          qtyPerUnit: 2,
          unit: 'units',
          wastagePct: 5,
          unitCost: 850,
        },
        {
          materialRecordId: rm3Id,
          materialCode: rm3Code,
          materialTitle: `${v.label} Specialized Catalyst / Trim C`,
          qtyPerUnit: 2,
          unit: 'kg',
          wastagePct: 10,
          unitCost: 1400,
        },
      ],
    };
    const bom2Costs = calculateBomUnitCosts(bom2Payload);

    if (!existingCodes.has('BOM-2026-02')) {
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', bom2Id),
        buildRawRecordDoc(ctx, bom2Id, {
          module: 'bom',
          code: 'BOM-2026-02',
          title: `${v.label} Pro Series Batch Beta — High-Spec BOM`,
          subtitle: `Output: 1 units of ${fg2Code} (2 Raw Materials · 7.5% Avg Wastage)`,
          status: 'Active',
          category: wc2,
          priority: 'high',
          amount: bom2Costs.standardUnitCost,
          taxAmount: bom2Costs.laborOverheadPerUnit,
          quantity: 1,
          minThreshold: 7.5,
          balance: 2,
          partyName: `${v.label} Pro Series Batch Beta`,
          partyEmail: fg2Code,
          referenceCode: fg2Code,
          dateIso: today,
          notes: serializeBomPayload(bom2Payload),
        })
      );
      createdCount += 1;
    }

    // 5. Production Order 1: Planned (Ready to Start — 10 units of FG-5101)
    const prd1Id = generateSafeId('prd');
    const prd1StdMat = Math.round(10 * bom1Costs.materialCostPerUnit * 100) / 100;
    const prd1StdLab = Math.round(10 * bom1Costs.laborOverheadPerUnit * 100) / 100;
    const prd1StdTot = Math.round((prd1StdMat + prd1StdLab) * 100) / 100;
    const prd1Payload: ProductionOrderStructuredPayload = {
      bomRecordId: bom1Id,
      bomCode: 'BOM-2026-01',
      bomTitle: `${v.label} Flagship Assembly Alpha — Master BOM`,
      finishedProductId: fg1Id,
      finishedProductCode: fg1Code,
      finishedProductTitle: `${v.label} Flagship Assembly Alpha`,
      outputUnit: 'units',
      plannedQty: 10,
      consumedQty: 0,
      outputQty: 0,
      scrapQty: 0,
      workCenter: wc1,
      assignedOperator: 'Ananya Deshmukh',
      assignedOperatorEmail: 'ananya@workspace.in',
      plannedStartDate: today,
      targetEndDate: today,
      completedDate: '',
      standardMaterialCost: prd1StdMat,
      standardLaborOverheadCost: prd1StdLab,
      standardTotalCost: prd1StdTot,
      actualMaterialCost: 0,
      actualLaborOverheadCost: 0,
      actualTotalCost: 0,
      costVariance: 0,
      materialsReservedOrConsumed: false,
      finishedGoodsCredited: false,
      consumedManifest: [],
      remarks: 'Materials available in WH-RAW-MATERIALS. Ready for 1-click Start Production.',
    };

    if (!existingCodes.has('PRD-2026-101')) {
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', prd1Id),
        buildRawRecordDoc(ctx, prd1Id, {
          module: 'production_order',
          code: 'PRD-2026-101',
          title: `${v.label} Flagship Assembly Alpha (10 units)`,
          subtitle: `BOM-2026-01 · ${wc1}`,
          status: 'Planned',
          category: wc1,
          priority: 'high',
          amount: prd1StdTot,
          taxAmount: 0,
          quantity: 10,
          minThreshold: 0,
          balance: 0,
          partyName: 'Ananya Deshmukh',
          partyEmail: fg1Code,
          referenceCode: 'BOM-2026-01',
          dateIso: `${today} -> ${today}`,
          notes: serializeProductionOrderPayload(prd1Payload),
        })
      );
      createdCount += 1;
    }

    // 6. Production Order 2: In Progress (Materials already reserved/consumed — ready to Complete or Rollback)
    const prd2Id = generateSafeId('prd');
    const prd2StdMat = Math.round(5 * bom1Costs.materialCostPerUnit * 100) / 100;
    const prd2StdLab = Math.round(5 * bom1Costs.laborOverheadPerUnit * 100) / 100;
    const prd2StdTot = Math.round((prd2StdMat + prd2StdLab) * 100) / 100;
    const prd2Payload: ProductionOrderStructuredPayload = {
      bomRecordId: bom1Id,
      bomCode: 'BOM-2026-01',
      bomTitle: `${v.label} Flagship Assembly Alpha — Master BOM`,
      finishedProductId: fg1Id,
      finishedProductCode: fg1Code,
      finishedProductTitle: `${v.label} Flagship Assembly Alpha`,
      outputUnit: 'units',
      plannedQty: 5,
      consumedQty: 26.15,
      outputQty: 0,
      scrapQty: 0,
      workCenter: wc1,
      assignedOperator: 'Rohan Kulkarni',
      assignedOperatorEmail: 'rohan@workspace.in',
      plannedStartDate: today,
      targetEndDate: today,
      completedDate: '',
      standardMaterialCost: prd2StdMat,
      standardLaborOverheadCost: prd2StdLab,
      standardTotalCost: prd2StdTot,
      actualMaterialCost: prd2StdMat,
      actualLaborOverheadCost: prd2StdLab,
      actualTotalCost: prd2StdTot,
      costVariance: 0,
      materialsReservedOrConsumed: true,
      finishedGoodsCredited: false,
      consumedManifest: [
        {
          materialRecordId: rm1Id,
          materialCode: rm1Code,
          materialTitle: `${v.label} Primary Grade Input A`,
          unit: 'units',
          plannedQtyWithWastage: 15.75,
          consumedQty: 15.75,
          unitCost: 850,
          totalCost: 13387.5,
        },
        {
          materialRecordId: rm2Id,
          materialCode: rm2Code,
          materialTitle: `${v.label} Precision Sub-Component B`,
          unit: 'units',
          plannedQtyWithWastage: 10.4,
          consumedQty: 10.4,
          unitCost: 620,
          totalCost: 6448,
        },
      ],
      remarks: 'Active shop-floor batch. Ready to Complete (adds +5 FG-5101) or Rollback (restores raw materials).',
    };

    if (!existingCodes.has('PRD-2026-102')) {
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', prd2Id),
        buildRawRecordDoc(ctx, prd2Id, {
          module: 'production_order',
          code: 'PRD-2026-102',
          title: `${v.label} Flagship Assembly Alpha (5 units)`,
          subtitle: `BOM-2026-01 · ${wc1}`,
          status: 'In Progress',
          category: wc1,
          priority: 'high',
          amount: prd2StdTot,
          taxAmount: prd2StdTot,
          quantity: 5,
          minThreshold: 26.15,
          balance: 0,
          partyName: 'Rohan Kulkarni',
          partyEmail: fg1Code,
          referenceCode: 'BOM-2026-01',
          dateIso: `${today} -> ${today}`,
          notes: serializeProductionOrderPayload(prd2Payload),
        })
      );
      createdCount += 1;
    }

    // 7. Production Order 3: Completed (With actual output & slight cost variance)
    const prd3Id = generateSafeId('prd');
    const prd3StdMat = Math.round(8 * bom1Costs.materialCostPerUnit * 100) / 100;
    const prd3StdLab = Math.round(8 * bom1Costs.laborOverheadPerUnit * 100) / 100;
    const prd3StdTot = Math.round((prd3StdMat + prd3StdLab) * 100) / 100;
    const prd3ActMat = Math.round((prd3StdMat - 640) * 100) / 100; // Favorable variance (-640)
    const prd3ActTot = Math.round((prd3ActMat + prd3StdLab) * 100) / 100;
    const prd3Payload: ProductionOrderStructuredPayload = {
      bomRecordId: bom1Id,
      bomCode: 'BOM-2026-01',
      bomTitle: `${v.label} Flagship Assembly Alpha — Master BOM`,
      finishedProductId: fg1Id,
      finishedProductCode: fg1Code,
      finishedProductTitle: `${v.label} Flagship Assembly Alpha`,
      outputUnit: 'units',
      plannedQty: 8,
      consumedQty: 41.84,
      outputQty: 8,
      scrapQty: 0,
      workCenter: wc1,
      assignedOperator: 'Ananya Deshmukh',
      assignedOperatorEmail: 'ananya@workspace.in',
      plannedStartDate: today,
      targetEndDate: today,
      completedDate: today,
      standardMaterialCost: prd3StdMat,
      standardLaborOverheadCost: prd3StdLab,
      standardTotalCost: prd3StdTot,
      actualMaterialCost: prd3ActMat,
      actualLaborOverheadCost: prd3StdLab,
      actualTotalCost: prd3ActTot,
      costVariance: -640,
      materialsReservedOrConsumed: true,
      finishedGoodsCredited: true,
      consumedManifest: [],
      remarks: 'Completed with 100% yield and ₹640 favorable material efficiency variance.',
    };

    if (!existingCodes.has('PRD-2026-100')) {
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', prd3Id),
        buildRawRecordDoc(ctx, prd3Id, {
          module: 'production_order',
          code: 'PRD-2026-100',
          title: `${v.label} Flagship Assembly Alpha (8 units)`,
          subtitle: `BOM-2026-01 · ${wc1}`,
          status: 'Completed',
          category: wc1,
          priority: 'matched',
          amount: prd3StdTot,
          taxAmount: prd3ActTot,
          quantity: 8,
          minThreshold: 41.84,
          balance: 8,
          partyName: 'Ananya Deshmukh',
          partyEmail: fg1Code,
          referenceCode: 'BOM-2026-01',
          dateIso: `${today} -> ${today}`,
          notes: serializeProductionOrderPayload(prd3Payload),
        })
      );
      createdCount += 1;
    }

    // 8. Production Order 4: Planned High-Spec Batch (Has RM-4103 shortage to showcase Material Shortage Alert)
    const prd4Id = generateSafeId('prd');
    const prd4StdMat = Math.round(6 * bom2Costs.materialCostPerUnit * 100) / 100;
    const prd4StdLab = Math.round(6 * bom2Costs.laborOverheadPerUnit * 100) / 100;
    const prd4StdTot = Math.round((prd4StdMat + prd4StdLab) * 100) / 100;
    const prd4Payload: ProductionOrderStructuredPayload = {
      bomRecordId: bom2Id,
      bomCode: 'BOM-2026-02',
      bomTitle: `${v.label} Pro Series Batch Beta — High-Spec BOM`,
      finishedProductId: fg2Id,
      finishedProductCode: fg2Code,
      finishedProductTitle: `${v.label} Pro Series Batch Beta`,
      outputUnit: 'units',
      plannedQty: 6,
      consumedQty: 0,
      outputQty: 0,
      scrapQty: 0,
      workCenter: wc2,
      assignedOperator: 'Vikramaditya Sethi',
      assignedOperatorEmail: 'vikram@workspace.in',
      plannedStartDate: today,
      targetEndDate: today,
      completedDate: '',
      standardMaterialCost: prd4StdMat,
      standardLaborOverheadCost: prd4StdLab,
      standardTotalCost: prd4StdTot,
      actualMaterialCost: 0,
      actualLaborOverheadCost: 0,
      actualTotalCost: 0,
      costVariance: 0,
      materialsReservedOrConsumed: false,
      finishedGoodsCredited: false,
      consumedManifest: [],
      remarks: 'Requires 13.2 kg of RM-4103 (incl. 10% wastage), only 8 kg in stock (Shortage: 5.2 kg).',
    };

    if (!existingCodes.has('PRD-2026-103')) {
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', prd4Id),
        buildRawRecordDoc(ctx, prd4Id, {
          module: 'production_order',
          code: 'PRD-2026-103',
          title: `${v.label} Pro Series Batch Beta (6 units)`,
          subtitle: `BOM-2026-02 · ${wc2}`,
          status: 'Planned',
          category: wc2,
          priority: 'critical',
          amount: prd4StdTot,
          taxAmount: 0,
          quantity: 6,
          minThreshold: 0,
          balance: 0,
          partyName: 'Vikramaditya Sethi',
          partyEmail: fg2Code,
          referenceCode: 'BOM-2026-02',
          dateIso: `${today} -> ${today}`,
          notes: serializeProductionOrderPayload(prd4Payload),
        })
      );
      createdCount += 1;
    }

    // 9. Linked Shop-Floor Work Orders
    const sampleWorkOrders: {
      code: string;
      prdId: string;
      prdCode: string;
      bomCode: string;
      fgCode: string;
      step: string;
      seq: number;
      wc: string;
      operator: string;
      status: WorkOrderStatus;
      plannedQty: number;
      consumedQty: number;
      outputQty: number;
      plannedHours: number;
      actualHours: number;
    }[] = [
      {
        code: 'WO-2026-101-10',
        prdId: prd1Id,
        prdCode: 'PRD-2026-101',
        bomCode: 'BOM-2026-01',
        fgCode: fg1Code,
        step: `Stage 10: Material Kitting & Sub-Assembly — ${fg1Code}`,
        seq: 10,
        wc: wc1,
        operator: 'Ananya Deshmukh',
        status: 'Queued',
        plannedQty: 10,
        consumedQty: 0,
        outputQty: 0,
        plannedHours: 3.5,
        actualHours: 0,
      },
      {
        code: 'WO-2026-102-10',
        prdId: prd2Id,
        prdCode: 'PRD-2026-102',
        bomCode: 'BOM-2026-01',
        fgCode: fg1Code,
        step: `Stage 10: Core Fabrication & Calibration — ${fg1Code}`,
        seq: 10,
        wc: wc1,
        operator: 'Rohan Kulkarni',
        status: 'In Progress',
        plannedQty: 5,
        consumedQty: 26.15,
        outputQty: 0,
        plannedHours: 4.0,
        actualHours: 2.5,
      },
      {
        code: 'WO-2026-100-20',
        prdId: prd3Id,
        prdCode: 'PRD-2026-100',
        bomCode: 'BOM-2026-01',
        fgCode: fg1Code,
        step: `Stage 20: Final QA & Finished Goods Transfer — ${fg1Code}`,
        seq: 20,
        wc: wc1,
        operator: 'Ananya Deshmukh',
        status: 'Completed',
        plannedQty: 8,
        consumedQty: 41.84,
        outputQty: 8,
        plannedHours: 5.0,
        actualHours: 4.5,
      },
    ];

    for (const wo of sampleWorkOrders) {
      if (existingCodes.has(wo.code)) continue;
      const woId = generateSafeId('wo');
      const woPayload: WorkOrderStructuredPayload = {
        productionOrderId: wo.prdId,
        productionOrderCode: wo.prdCode,
        bomCode: wo.bomCode,
        finishedProductCode: wo.fgCode,
        operationStep: wo.step,
        sequenceNumber: wo.seq,
        workCenter: wo.wc,
        assignedOperator: wo.operator,
        plannedQty: wo.plannedQty,
        consumedQty: wo.consumedQty,
        outputQty: wo.outputQty,
        plannedHours: wo.plannedHours,
        actualHours: wo.actualHours,
        scheduledDate: today,
        completedDate: wo.status === 'Completed' ? today : '',
        instructions: `Execute ${wo.step} at ${wo.wc}.`,
      };

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', woId),
        buildRawRecordDoc(ctx, woId, {
          module: 'work_order',
          code: wo.code,
          title: wo.step,
          subtitle: `${wo.prdCode} · ${wo.wc}`,
          status: wo.status,
          category: wo.wc,
          priority: 'high',
          amount: wo.plannedHours,
          taxAmount: wo.actualHours,
          quantity: wo.plannedQty,
          minThreshold: wo.consumedQty,
          balance: wo.outputQty,
          partyName: wo.operator,
          partyEmail: wo.fgCode,
          referenceCode: wo.prdCode,
          dateIso: today,
          notes: serializeWorkOrderPayload(woPayload),
        })
      );
      createdCount += 1;
    }

    if (createdCount > 0) {
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'manufacturing.sample_data_seeded',
        targetType: 'Workspace',
        targetId: ctx.workspaceId,
        summary: `Seeded ${createdCount} ${v.label} Manufacturing records (Raw Materials, Finished Goods, Multi-Line BOMs, Production Orders, and Shop-Floor Work Orders).`,
        severity: 'info',
      });
    }

    return createdCount;
  });
}
