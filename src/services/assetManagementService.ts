import { getBusinessTypeConfig } from '../config/businessTypes';
import { db, doc, getDoc, serverTimestamp, writeBatch } from '../lib/firebase';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors';
import { generateSafeId, withTenantWriteGuard } from '../security/primitives';
import type {
  AssetAssignmentLogEntry,
  AssetMaintenanceRecordStatus,
  AssetMaintenanceStatus,
  AssetMaintenanceStructuredPayload,
  AssetMaintenanceType,
  AssetWarrantyStatus,
  BusinessType,
  CompanyAssetLifecycleStatus,
  CompanyAssetStructuredPayload,
  DepreciationMethod,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../types/domain';
import { writeAuditLog } from './workspaceService';

export const ASSET_LIFECYCLE_STATUS_LIST: CompanyAssetLifecycleStatus[] = [
  'Available',
  'Assigned / In Use',
  'Under Maintenance',
  'Standby / Spare',
  'Retired / Disposed',
];

export const ASSET_WARRANTY_STATUS_LIST: AssetWarrantyStatus[] = [
  'Active Warranty',
  'Expiring Soon (<60d)',
  'Expired',
  'AMC Covered',
];

export const ASSET_MAINTENANCE_STATUS_LIST: AssetMaintenanceStatus[] = [
  'Operational / Healthy',
  'Inspection Due',
  'In Repair / Service',
  'Calibration Verified',
];

export const DEPRECIATION_METHOD_LIST: DepreciationMethod[] = [
  'Straight-Line (SLM)',
  'Written Down Value (WDV)',
];

export const ASSET_MAINTENANCE_TYPE_LIST: AssetMaintenanceType[] = [
  'Preventive Maintenance',
  'Breakdown / Repair',
  'Warranty Claim Service',
  'ISO Calibration / Safety Audit',
  'Upgrade / Overhaul',
];

export const ASSET_MAINTENANCE_RECORD_STATUS_LIST: AssetMaintenanceRecordStatus[] = [
  'Scheduled',
  'In Progress',
  'Completed',
  'Overdue',
  'Cancelled',
];

function todayDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function offsetDateIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function computeAssetDepreciationMetrics(
  purchaseValue: number,
  salvageValue: number,
  usefulLifeYears: number,
  purchaseDateIso: string,
  method: DepreciationMethod
): {
  annualDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
} {
  const cleanPurchase = Math.max(0, Number(purchaseValue) || 0);
  const cleanSalvage = Math.max(
    0,
    Math.min(cleanPurchase, Number(salvageValue) || 0)
  );
  const cleanYears = Math.max(1, Number(usefulLifeYears) || 5);
  const depreciableBase = Math.max(0, cleanPurchase - cleanSalvage);

  const annualSlm = Math.round((depreciableBase / cleanYears) * 100) / 100;
  const annualDepreciation =
    method === 'Written Down Value (WDV)'
      ? Math.round(cleanPurchase * (1 / cleanYears) * 1.35 * 100) / 100
      : annualSlm;

  // Estimate elapsed years since purchaseDateIso (0 for newly acquired assets today)
  let elapsedYears = 0;
  if (purchaseDateIso && /^\d{4}-\d{2}-\d{2}$/.test(purchaseDateIso.slice(0, 10))) {
    const pMs = new Date(`${purchaseDateIso.slice(0, 10)}T00:00:00`).getTime();
    const nowMs = Date.now();
    const diffYears = (nowMs - pMs) / (365.25 * 86_400_000);
    elapsedYears = diffYears > 0.08 ? Math.min(cleanYears, diffYears) : 0;
  }

  const rawAccumulated = Math.min(
    depreciableBase,
    Math.round(annualDepreciation * elapsedYears * 100) / 100
  );
  const netBookValue =
    Math.round(Math.max(cleanSalvage, cleanPurchase - rawAccumulated) * 100) / 100;

  return {
    annualDepreciation: Math.min(depreciableBase, annualDepreciation),
    accumulatedDepreciation: rawAccumulated,
    netBookValue,
  };
}

export function evaluateWarrantyStatusFromDate(
  warrantyExpiryDateIso: string
): AssetWarrantyStatus {
  if (
    !warrantyExpiryDateIso ||
    !/^\d{4}-\d{2}-\d{2}$/.test(warrantyExpiryDateIso.slice(0, 10))
  ) {
    return 'Active Warranty';
  }
  const targetMs = new Date(
    `${warrantyExpiryDateIso.slice(0, 10)}T00:00:00`
  ).getTime();
  const todayMs = new Date(`${todayDateIso()}T00:00:00`).getTime();
  const diffDays = Math.round((targetMs - todayMs) / 86_400_000);
  if (diffDays < 0) return 'Expired';
  if (diffDays <= 60) return 'Expiring Soon (<60d)';
  return 'Active Warranty';
}

export function serializeCompanyAssetPayload(
  payload: CompanyAssetStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseCompanyAssetPayload(
  record: WorkspaceRecord
): CompanyAssetStructuredPayload {
  let parsed: Partial<CompanyAssetStructuredPayload> = {};
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      parsed = JSON.parse(record.notes) as Partial<CompanyAssetStructuredPayload>;
    }
  } catch {
    parsed = {};
  }

  const purchaseValue =
    typeof parsed.purchaseValue === 'number' && parsed.purchaseValue > 0
      ? parsed.purchaseValue
      : record.amount;
  const salvageValue =
    typeof parsed.salvageValue === 'number'
      ? parsed.salvageValue
      : Math.round(purchaseValue * 0.1);
  const usefulLifeYears =
    typeof parsed.usefulLifeYears === 'number' && parsed.usefulLifeYears > 0
      ? parsed.usefulLifeYears
      : record.minThreshold > 0
      ? record.minThreshold
      : 5;
  const depreciationMethod: DepreciationMethod =
    parsed.depreciationMethod === 'Written Down Value (WDV)'
      ? 'Written Down Value (WDV)'
      : 'Straight-Line (SLM)';

  const purchaseDateIso = parsed.purchaseDateIso || record.dateIso || todayDateIso();
  const calc = computeAssetDepreciationMetrics(
    purchaseValue,
    salvageValue,
    usefulLifeYears,
    purchaseDateIso,
    depreciationMethod
  );

  const accumulatedDepreciation =
    typeof parsed.accumulatedDepreciation === 'number'
      ? parsed.accumulatedDepreciation
      : record.taxAmount > 0
      ? record.taxAmount
      : calc.accumulatedDepreciation;
  const netBookValue =
    typeof parsed.netBookValue === 'number'
      ? parsed.netBookValue
      : record.balance > 0
      ? record.balance
      : Math.max(salvageValue, purchaseValue - accumulatedDepreciation);

  const warrantyExpiryDateIso =
    parsed.warrantyExpiryDateIso || offsetDateIso(180);

  return {
    assetTagCode: parsed.assetTagCode || record.code,
    serialNumber: parsed.serialNumber || `SN-${record.code}`,
    assetCategory: parsed.assetCategory || record.category || 'Operations Equipment',
    purchaseDateIso,
    purchaseValue,
    salvageValue,
    usefulLifeYears,
    depreciationMethod,
    annualDepreciation:
      typeof parsed.annualDepreciation === 'number'
        ? parsed.annualDepreciation
        : calc.annualDepreciation,
    accumulatedDepreciation,
    netBookValue,
    locationFacility:
      parsed.locationFacility || record.subtitle || 'Primary Workspace Facility',
    assignedEmployeeId: parsed.assignedEmployeeId || '',
    assignedEmployeeName:
      typeof parsed.assignedEmployeeName === 'string'
        ? parsed.assignedEmployeeName
        : record.status === 'Assigned / In Use'
        ? record.partyName || ''
        : '',
    assignedEmployeeEmail:
      typeof parsed.assignedEmployeeEmail === 'string'
        ? parsed.assignedEmployeeEmail
        : record.partyEmail || '',
    assignedDateIso:
      typeof parsed.assignedDateIso === 'string'
        ? parsed.assignedDateIso
        : '',
    vendorName: parsed.vendorName || 'Primary Equipment OEM',
    vendorCode: parsed.vendorCode || 'VND-1001',
    purchaseOrderCode: parsed.purchaseOrderCode || record.referenceCode || 'PO-2026-001',
    warrantyExpiryDateIso,
    warrantyStatus:
      (parsed.warrantyStatus as AssetWarrantyStatus) ||
      evaluateWarrantyStatusFromDate(warrantyExpiryDateIso),
    maintenanceStatus:
      (parsed.maintenanceStatus as AssetMaintenanceStatus) || 'Operational / Healthy',
    lastMaintenanceDateIso: parsed.lastMaintenanceDateIso || purchaseDateIso,
    nextMaintenanceDueIso: parsed.nextMaintenanceDueIso || offsetDateIso(45),
    documentVaultCode: parsed.documentVaultCode || 'DOC-1001',
    depreciationJournalCode: parsed.depreciationJournalCode || '',
    assignmentHistory: Array.isArray(parsed.assignmentHistory)
      ? parsed.assignmentHistory
      : [],
    specifications: parsed.specifications || '',
  };
}

export function serializeAssetMaintenancePayload(
  payload: AssetMaintenanceStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseAssetMaintenancePayload(
  record: WorkspaceRecord
): AssetMaintenanceStructuredPayload {
  let parsed: Partial<AssetMaintenanceStructuredPayload> = {};
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      parsed = JSON.parse(record.notes) as Partial<AssetMaintenanceStructuredPayload>;
    }
  } catch {
    parsed = {};
  }

  return {
    assetRecordId: parsed.assetRecordId || '',
    assetCode: parsed.assetCode || record.referenceCode || 'AST-1001',
    assetTitle: parsed.assetTitle || record.title,
    assetCategory: parsed.assetCategory || record.category || 'Equipment Service',
    maintenanceType:
      (parsed.maintenanceType as AssetMaintenanceType) || 'Preventive Maintenance',
    scheduledDateIso: parsed.scheduledDateIso || record.dateIso || todayDateIso(),
    completedDateIso: parsed.completedDateIso || '',
    nextReminderDateIso: parsed.nextReminderDateIso || offsetDateIso(90),
    vendorOrTechnician:
      parsed.vendorOrTechnician || record.partyName || 'Authorized Service Engineer',
    vendorCode: parsed.vendorCode || 'VND-1001',
    assignedOwnerName: parsed.assignedOwnerName || 'Ananya Deshmukh',
    serviceCost:
      typeof parsed.serviceCost === 'number' ? parsed.serviceCost : record.amount,
    taxAmount:
      typeof parsed.taxAmount === 'number' ? parsed.taxAmount : record.taxAmount,
    coveredUnderWarranty: Boolean(parsed.coveredUnderWarranty),
    linkedExpenseCode: parsed.linkedExpenseCode || '',
    linkedDocumentCode: parsed.linkedDocumentCode || 'DOC-1001',
    workPerformedNotes: parsed.workPerformedNotes || record.subtitle || '',
  };
}

export interface AssetPortfolioKpiSummary {
  totalAssetsCount: number;
  assignedInUseCount: number;
  availableCount: number;
  underMaintenanceCount: number;
  retiredCount: number;
  utilizationRatePct: number;
  grossPurchaseValue: number;
  totalAccumulatedDepreciation: number;
  totalNetBookValue: number;
  annualDepreciationRunRate: number;
  warrantyExpiringOrExpiredCount: number;
  maintenanceDueOrOverdueCount: number;
  totalMaintenanceRecordsCount: number;
  totalMaintenanceSpend: number;
  categoryValuationBreakdown: {
    category: string;
    assetsCount: number;
    grossValue: number;
    netBookValue: number;
  }[];
}

export function evaluateAssetPortfolioKpis(
  records: WorkspaceRecord[]
): AssetPortfolioKpiSummary {
  const assets = records.filter((r) => r.module === 'company_asset');
  const maintenanceRecords = records.filter((r) => r.module === 'asset_maintenance');
  const today = todayDateIso();

  let assignedInUseCount = 0;
  let availableCount = 0;
  let underMaintenanceCount = 0;
  let retiredCount = 0;
  let grossPurchaseValue = 0;
  let totalAccumulatedDepreciation = 0;
  let totalNetBookValue = 0;
  let annualDepreciationRunRate = 0;
  let warrantyExpiringOrExpiredCount = 0;
  let maintenanceDueOrOverdueCount = 0;

  const catMap = new Map<
    string,
    { assetsCount: number; grossValue: number; netBookValue: number }
  >();

  for (const ast of assets) {
    const meta = parseCompanyAssetPayload(ast);
    if (ast.status === 'Assigned / In Use') assignedInUseCount += 1;
    else if (ast.status === 'Available' || ast.status === 'Standby / Spare')
      availableCount += 1;
    else if (ast.status === 'Under Maintenance') underMaintenanceCount += 1;
    else if (ast.status === 'Retired / Disposed') retiredCount += 1;

    if (ast.status !== 'Retired / Disposed') {
      grossPurchaseValue += meta.purchaseValue;
      totalAccumulatedDepreciation += meta.accumulatedDepreciation;
      totalNetBookValue += meta.netBookValue;
      annualDepreciationRunRate += meta.annualDepreciation;
    }

    if (
      meta.warrantyStatus === 'Expiring Soon (<60d)' ||
      meta.warrantyStatus === 'Expired'
    ) {
      warrantyExpiringOrExpiredCount += 1;
    }

    if (
      meta.maintenanceStatus === 'Inspection Due' ||
      meta.maintenanceStatus === 'In Repair / Service' ||
      (meta.nextMaintenanceDueIso && meta.nextMaintenanceDueIso <= today)
    ) {
      maintenanceDueOrOverdueCount += 1;
    }

    const catKey = meta.assetCategory || 'General Assets';
    const curr = catMap.get(catKey) || {
      assetsCount: 0,
      grossValue: 0,
      netBookValue: 0,
    };
    curr.assetsCount += 1;
    curr.grossValue += meta.purchaseValue;
    curr.netBookValue += meta.netBookValue;
    catMap.set(catKey, curr);
  }

  let totalMaintenanceSpend = 0;
  for (const mnt of maintenanceRecords) {
    const meta = parseAssetMaintenancePayload(mnt);
    if (mnt.status !== 'Cancelled') {
      totalMaintenanceSpend += meta.serviceCost + meta.taxAmount;
    }
    if (
      mnt.status === 'Overdue' ||
      (mnt.status === 'Scheduled' && meta.scheduledDateIso < today)
    ) {
      maintenanceDueOrOverdueCount += 1;
    }
  }

  const activePool = Math.max(0, assets.length - retiredCount);
  const utilizationRatePct =
    activePool > 0 ? Math.round((assignedInUseCount / activePool) * 100) : 0;

  const categoryValuationBreakdown = Array.from(catMap.entries())
    .map(([category, stats]) => ({
      category,
      assetsCount: stats.assetsCount,
      grossValue: Math.round(stats.grossValue * 100) / 100,
      netBookValue: Math.round(stats.netBookValue * 100) / 100,
    }))
    .sort((a, b) => b.netBookValue - a.netBookValue);

  return {
    totalAssetsCount: assets.length,
    assignedInUseCount,
    availableCount,
    underMaintenanceCount,
    retiredCount,
    utilizationRatePct,
    grossPurchaseValue: Math.round(grossPurchaseValue * 100) / 100,
    totalAccumulatedDepreciation:
      Math.round(totalAccumulatedDepreciation * 100) / 100,
    totalNetBookValue: Math.round(totalNetBookValue * 100) / 100,
    annualDepreciationRunRate: Math.round(annualDepreciationRunRate * 100) / 100,
    warrantyExpiringOrExpiredCount,
    maintenanceDueOrOverdueCount,
    totalMaintenanceRecordsCount: maintenanceRecords.length,
    totalMaintenanceSpend: Math.round(totalMaintenanceSpend * 100) / 100,
    categoryValuationBreakdown,
  };
}

export interface CreateCompanyAssetInput {
  title: string;
  serialNumber: string;
  assetCategory: string;
  purchaseDateIso: string;
  purchaseValue: number;
  salvageValue: number;
  usefulLifeYears: number;
  depreciationMethod: DepreciationMethod;
  locationFacility: string;
  assignedEmployeeRecordId: string;
  assignedEmployeeName: string;
  assignedEmployeeEmail: string;
  vendorRecordId: string;
  vendorName: string;
  purchaseOrderCode: string;
  warrantyExpiryDateIso: string;
  nextMaintenanceDueIso: string;
  lifecycleStatus: CompanyAssetLifecycleStatus;
  createVaultCertDocument: boolean;
  specifications: string;
}

export async function createCompanyAssetRecord(
  ctx: TenantSecurityContext,
  input: CreateCompanyAssetInput,
  existingRecords: WorkspaceRecord[]
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Asset name / title is required.');
    }
    if (
      !Number.isFinite(input.purchaseValue) ||
      Number(input.purchaseValue) < 0 ||
      Number(input.salvageValue) < 0
    ) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Asset purchase value and salvage value cannot be negative.'
      );
    }
    if (Number(input.salvageValue) > Number(input.purchaseValue)) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Salvage value cannot exceed asset purchase value.'
      );
    }
    if (input.usefulLifeYears !== undefined && Number(input.usefulLifeYears) <= 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Asset useful life years must be greater than zero.'
      );
    }

    const purchaseValue = Math.max(0, Number(input.purchaseValue) || 0);
    const salvageValue = Math.max(
      0,
      Math.min(purchaseValue, Number(input.salvageValue) || 0)
    );
    const usefulLifeYears = Math.max(1, Number(input.usefulLifeYears) || 5);
    const purchaseDateIso = input.purchaseDateIso || todayDateIso();

    const depMetrics = computeAssetDepreciationMetrics(
      purchaseValue,
      salvageValue,
      usefulLifeYears,
      purchaseDateIso,
      input.depreciationMethod
    );

    const empRec = existingRecords.find(
      (r) => r.module === 'employee' && r.recordId === input.assignedEmployeeRecordId
    );
    const vendorRec = existingRecords.find(
      (r) => r.module === 'vendor' && r.recordId === input.vendorRecordId
    );

    const assignedEmployeeName =
      empRec?.title || input.assignedEmployeeName.trim() || '';
    const assignedEmployeeEmail =
      empRec?.partyEmail || input.assignedEmployeeEmail.trim() || '';
    const vendorName =
      vendorRec?.title || input.vendorName.trim() || 'Authorized Equipment OEM';
    const vendorCode = vendorRec?.code || 'VND-1001';

    const assetsCount = existingRecords.filter(
      (r) => r.module === 'company_asset'
    ).length;
    const assetRecordId = generateSafeId('asst');
    const assetCode = `AST-${String(assetsCount + 1001)}`;
    const today = todayDateIso();

    const batch = writeBatch(db);

    let documentVaultCode = 'DOC-1001';
    if (input.createVaultCertDocument) {
      const docId = generateSafeId('docv');
      documentVaultCode = `DOC-AST-${String(assetsCount + 101)}`;
      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', docId), {
        recordId: docId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'document',
        code: documentVaultCode,
        title: `Asset Warranty & Commissioning Dossier — ${cleanTitle}`.slice(
          0,
          160
        ),
        subtitle: `Asset ${assetCode} · Vendor: ${vendorName} · Warranty Exp: ${input.warrantyExpiryDateIso}`.slice(
          0,
          160
        ),
        status: 'Verified',
        category: 'Asset & Warranty Vault',
        priority: 'medium',
        amount: purchaseValue,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: vendorName.slice(0, 120),
        partyEmail: assignedEmployeeEmail.slice(0, 254),
        referenceCode: assetCode,
        dateIso: today,
        notes: `Commissioning certificate and warranty schedule for ${assetCode} (${cleanTitle}).`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const initialHistory: AssetAssignmentLogEntry[] = assignedEmployeeName
      ? [
          {
            logId: generateSafeId('alog'),
            action: 'Assigned',
            employeeName: assignedEmployeeName,
            employeeEmail: assignedEmployeeEmail,
            location: input.locationFacility.trim() || 'Primary Facility',
            dateIso: today,
            conditionNote: 'Initial commissioning assignment',
          },
        ]
      : [];

    const warrantyStatus = evaluateWarrantyStatusFromDate(
      input.warrantyExpiryDateIso
    );

    let capJrnCode = '';
    if (purchaseValue > 0) {
      const capJrnId = generateSafeId('jrnl');
      capJrnCode = `JRN-CAP-${Date.now().toString(36).slice(-4).toUpperCase()}`;
      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', capJrnId), {
        recordId: capJrnId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'journal_entry',
        code: capJrnCode,
        title: `Fixed Asset Capitalization — ${assetCode} (${cleanTitle})`.slice(0, 160),
        subtitle: `Dr 1500 Fixed Assets (${purchaseValue}) / Cr 2100 Vendor AP · ${vendorCode} (${purchaseValue})`.slice(
          0,
          160
        ),
        status: 'Posted',
        category: 'Fixed Asset Capitalization',
        priority: 'matched',
        amount: purchaseValue,
        taxAmount: purchaseValue,
        quantity: 2,
        minThreshold: 100,
        balance: 0,
        partyName: vendorName.slice(0, 120),
        partyEmail: vendorRec?.partyEmail || '',
        referenceCode: assetCode,
        dateIso: purchaseDateIso,
        notes: `Capitalized Asset ${assetCode} against PO ${
          input.purchaseOrderCode.trim() || 'PO-2026-401'
        } (${vendorName}).`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const payload: CompanyAssetStructuredPayload = {
      assetTagCode: assetCode,
      serialNumber:
        input.serialNumber.trim() ||
        `SN-${Date.now().toString(36).slice(-6).toUpperCase()}`,
      assetCategory: input.assetCategory.trim() || 'Operations Equipment',
      purchaseDateIso,
      purchaseValue,
      salvageValue,
      usefulLifeYears,
      depreciationMethod: input.depreciationMethod,
      annualDepreciation: depMetrics.annualDepreciation,
      accumulatedDepreciation: depMetrics.accumulatedDepreciation,
      netBookValue: depMetrics.netBookValue,
      locationFacility: input.locationFacility.trim() || 'Primary Facility',
      assignedEmployeeId: empRec?.recordId || '',
      assignedEmployeeName,
      assignedEmployeeEmail,
      assignedDateIso: assignedEmployeeName ? today : '',
      vendorName,
      vendorCode,
      purchaseOrderCode: input.purchaseOrderCode.trim() || 'PO-2026-401',
      warrantyExpiryDateIso: input.warrantyExpiryDateIso || offsetDateIso(365),
      warrantyStatus,
      maintenanceStatus: 'Operational / Healthy',
      lastMaintenanceDateIso: purchaseDateIso,
      nextMaintenanceDueIso: input.nextMaintenanceDueIso || offsetDateIso(90),
      documentVaultCode,
      depreciationJournalCode: capJrnCode,
      assignmentHistory: initialHistory,
      specifications: input.specifications.trim(),
    };

    const effectiveLifecycle: CompanyAssetLifecycleStatus =
      assignedEmployeeName && input.lifecycleStatus === 'Available'
        ? 'Assigned / In Use'
        : input.lifecycleStatus;

    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', assetRecordId), {
      recordId: assetRecordId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'company_asset',
      code: assetCode,
      title: cleanTitle.slice(0, 160),
      subtitle: `${payload.locationFacility} · SN: ${payload.serialNumber} · ${warrantyStatus}`.slice(
        0,
        160
      ),
      status: effectiveLifecycle,
      category: payload.assetCategory.slice(0, 80),
      priority: warrantyStatus === 'Expiring Soon (<60d)' ? 'high' : 'medium',
      amount: purchaseValue,
      taxAmount: depMetrics.accumulatedDepreciation,
      quantity: 1,
      minThreshold: usefulLifeYears,
      balance: depMetrics.netBookValue,
      partyName: (assignedEmployeeName || vendorName).slice(0, 120),
      partyEmail: assignedEmployeeEmail.slice(0, 254),
      referenceCode: payload.purchaseOrderCode.slice(0, 80),
      dateIso: purchaseDateIso,
      notes: serializeCompanyAssetPayload(payload),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'asset.created',
      targetType: 'company_asset',
      targetId: assetRecordId,
      summary: `Registered Company Asset ${assetCode} (${cleanTitle}) valued at ${purchaseValue} (NBV: ${depMetrics.netBookValue}).`,
      severity: 'info',
    });

    return assetCode;
  });
}

export interface AssignOrReturnAssetInput {
  action: 'Assigned' | 'Returned' | 'Transferred';
  employeeRecordId?: string;
  employeeName: string;
  employeeEmail: string;
  locationFacility: string;
  conditionNote: string;
}

export async function assignOrReturnCompanyAsset(
  ctx: TenantSecurityContext,
  assetRecord: WorkspaceRecord,
  input: AssignOrReturnAssetInput,
  existingRecords: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (assetRecord.workspaceId && assetRecord.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant asset access denied.');
    }

    const freshAssetSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', assetRecord.recordId)
    );
    const effectiveAsset = freshAssetSnap.exists()
      ? ({ ...(freshAssetSnap.data() as WorkspaceRecord), recordId: assetRecord.recordId } as WorkspaceRecord)
      : assetRecord;

    if (effectiveAsset.status === 'Retired / Disposed') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot ${input.action.toLowerCase()} a Retired / Disposed asset (${effectiveAsset.code}).`
      );
    }

    const meta = parseCompanyAssetPayload(effectiveAsset);
    if (
      input.action === 'Returned' &&
      effectiveAsset.status === 'Available' &&
      !meta.assignedEmployeeName
    ) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Asset ${effectiveAsset.code} is already returned to the available equipment pool.`
      );
    }

    const today = todayDateIso();

    const empRec = existingRecords.find(
      (r) => r.module === 'employee' && r.recordId === input.employeeRecordId
    );
    const resolvedEmployeeName =
      input.action === 'Returned'
        ? ''
        : empRec?.title || input.employeeName.trim() || 'Assigned Staff';
    const resolvedEmployeeEmail =
      input.action === 'Returned'
        ? ''
        : empRec?.partyEmail || input.employeeEmail.trim() || '';

    const logEntry: AssetAssignmentLogEntry = {
      logId: generateSafeId('alog'),
      action: input.action,
      employeeName:
        input.action === 'Returned'
          ? meta.assignedEmployeeName || 'Previous Custodian'
          : resolvedEmployeeName,
      employeeEmail:
        input.action === 'Returned'
          ? meta.assignedEmployeeEmail
          : resolvedEmployeeEmail,
      location: input.locationFacility.trim() || meta.locationFacility,
      dateIso: today,
      conditionNote:
        input.conditionNote.trim() ||
        (input.action === 'Returned'
          ? 'Returned to equipment pool in good order'
          : 'Issued to employee custodian'),
    };

    const nextLifecycle: CompanyAssetLifecycleStatus =
      input.action === 'Returned' ? 'Available' : 'Assigned / In Use';

    const updatedMeta: CompanyAssetStructuredPayload = {
      ...meta,
      locationFacility: logEntry.location,
      assignedEmployeeId: input.action === 'Returned' ? '' : empRec?.recordId || '',
      assignedEmployeeName: resolvedEmployeeName,
      assignedEmployeeEmail: resolvedEmployeeEmail,
      assignedDateIso: input.action === 'Returned' ? '' : today,
      assignmentHistory: [logEntry, ...meta.assignmentHistory].slice(0, 12),
    };

    const batch = writeBatch(db);
    batch.update(
      doc(db, 'workspaces', ctx.workspaceId, 'records', assetRecord.recordId),
      {
        status: nextLifecycle,
        subtitle: `${updatedMeta.locationFacility} · SN: ${updatedMeta.serialNumber} · ${updatedMeta.warrantyStatus}`.slice(
          0,
          160
        ),
        partyName: (resolvedEmployeeName || updatedMeta.vendorName).slice(0, 120),
        partyEmail: resolvedEmployeeEmail.slice(0, 254),
        notes: serializeCompanyAssetPayload(updatedMeta),
        updatedAt: serverTimestamp(),
      }
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: `asset.${input.action.toLowerCase()}`,
      targetType: 'company_asset',
      targetId: assetRecord.recordId,
      summary: `${input.action} asset ${assetRecord.code} (${assetRecord.title}) — ${
        input.action === 'Returned'
          ? `Returned to ${logEntry.location}`
          : `Custodian: ${resolvedEmployeeName} at ${logEntry.location}`
      }.`,
      severity: 'info',
    });
  });
}

export async function postAssetDepreciationJournal(
  ctx: TenantSecurityContext,
  assetRecord: WorkspaceRecord
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (assetRecord.workspaceId && assetRecord.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant asset access denied.');
    }

    const freshAssetSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', assetRecord.recordId)
    );
    const effectiveAsset = freshAssetSnap.exists()
      ? ({ ...(freshAssetSnap.data() as WorkspaceRecord), recordId: assetRecord.recordId } as WorkspaceRecord)
      : assetRecord;

    if (effectiveAsset.status === 'Retired / Disposed') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot post depreciation for a Retired / Disposed asset (${effectiveAsset.code}).`
      );
    }

    const meta = parseCompanyAssetPayload(effectiveAsset);
    const today = todayDateIso();
    const maxDepreciable = Math.max(0, meta.purchaseValue - meta.salvageValue);
    const remainingDepreciable = Math.max(
      0,
      Math.round((maxDepreciable - meta.accumulatedDepreciation) * 100) / 100
    );

    if (remainingDepreciable <= 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Asset ${effectiveAsset.code} is already fully depreciated down to its salvage value (${meta.salvageValue}).`
      );
    }

    const depCharge = Math.min(
      remainingDepreciable,
      Math.max(100, meta.annualDepreciation)
    );
    const newAccumulated = Math.min(
      maxDepreciable,
      Math.round((meta.accumulatedDepreciation + depCharge) * 100) / 100
    );
    const newNbv = Math.max(
      meta.salvageValue,
      Math.round((meta.purchaseValue - newAccumulated) * 100) / 100
    );

    const jrnId = generateSafeId('jrnl');
    const jrnCode = `JRN-DEP-${Date.now().toString(36).slice(-4).toUpperCase()}`;

    const updatedMeta: CompanyAssetStructuredPayload = {
      ...meta,
      accumulatedDepreciation: newAccumulated,
      netBookValue: newNbv,
      depreciationJournalCode: jrnCode,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId), {
      recordId: jrnId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'journal_entry',
      code: jrnCode,
      title: `Asset Depreciation Charge (${meta.depreciationMethod}) — ${assetRecord.code}`,
      subtitle: `Dr 5400 Depreciation Expense (${depCharge}) / Cr 1510 Accumulated Depreciation (${depCharge})`,
      status: 'Posted',
      category: 'Fixed Asset Depreciation',
      priority: 'matched',
      amount: depCharge,
      taxAmount: depCharge,
      quantity: 2,
      minThreshold: 100,
      balance: newNbv,
      partyName: assetRecord.title.slice(0, 120),
      partyEmail: meta.assignedEmployeeEmail.slice(0, 254),
      referenceCode: assetRecord.code,
      dateIso: today,
      notes: `Posted periodic depreciation for ${assetRecord.code}. Updated Net Book Value: ${newNbv}.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(
      doc(db, 'workspaces', ctx.workspaceId, 'records', assetRecord.recordId),
      {
        taxAmount: newAccumulated,
        balance: newNbv,
        notes: serializeCompanyAssetPayload(updatedMeta),
        updatedAt: serverTimestamp(),
      }
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'asset.depreciation_posted',
      targetType: 'company_asset',
      targetId: assetRecord.recordId,
      summary: `Posted depreciation journal ${jrnCode} (${depCharge}) for Asset ${assetRecord.code}. New NBV: ${newNbv}.`,
      severity: 'info',
    });

    return jrnCode;
  });
}

export interface CreateAssetMaintenanceInput {
  assetRecordId: string;
  maintenanceType: AssetMaintenanceType;
  scheduledDateIso: string;
  nextReminderDateIso: string;
  vendorOrTechnician: string;
  serviceCost: number;
  taxAmount: number;
  coveredUnderWarranty: boolean;
  status: AssetMaintenanceRecordStatus;
  workPerformedNotes: string;
}

export async function createAssetMaintenanceRecord(
  ctx: TenantSecurityContext,
  input: CreateAssetMaintenanceInput,
  existingRecords: WorkspaceRecord[]
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (Number(input.serviceCost) < 0 || Number(input.taxAmount) < 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Maintenance service cost and tax amount cannot be negative.'
      );
    }

    const assetRec = existingRecords.find(
      (r) => r.module === 'company_asset' && r.recordId === input.assetRecordId
    );
    if (!assetRec) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Please select a valid Company Asset.');
    }
    if (assetRec.workspaceId && assetRec.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant asset access denied.');
    }

    const freshAssetSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', assetRec.recordId)
    );
    const effectiveAsset = freshAssetSnap.exists()
      ? ({ ...(freshAssetSnap.data() as WorkspaceRecord), recordId: assetRec.recordId } as WorkspaceRecord)
      : assetRec;

    if (effectiveAsset.status === 'Retired / Disposed') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot schedule or log maintenance for a Retired / Disposed asset (${effectiveAsset.code}).`
      );
    }

    const assetMeta = parseCompanyAssetPayload(effectiveAsset);
    const serviceCost = input.coveredUnderWarranty
      ? 0
      : Math.max(0, Number(input.serviceCost) || 0);
    const taxAmount = input.coveredUnderWarranty
      ? 0
      : Math.max(0, Number(input.taxAmount) || 0);
    const today = todayDateIso();

    const mntCount = existingRecords.filter(
      (r) => r.module === 'asset_maintenance'
    ).length;
    const mntRecordId = generateSafeId('amnt');
    const mntCode = `MNT-${String(mntCount + 101)}`;

    const batch = writeBatch(db);
    let linkedExpenseCode = '';
    const grossMaintenanceCost = Math.round((serviceCost + taxAmount) * 100) / 100;

    // If maintenance has a billable cost, record an Accounting Expense & Balanced Double-Entry Journal Entry
    if (serviceCost > 0) {
      const expId = generateSafeId('expn');
      const jrnId = generateSafeId('jrnl');
      linkedExpenseCode = `EXP-MNT-${String(mntCount + 101)}`;
      const jrnCode = `JRN-MNT-${String(mntCount + 101)}`;
      const vendorParty = (
        input.vendorOrTechnician.trim() || assetMeta.vendorName
      ).slice(0, 120);

      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', expId), {
        recordId: expId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'expense',
        code: linkedExpenseCode,
        title: `Equipment Maintenance: ${assetRec.code} (${input.maintenanceType})`.slice(
          0,
          160
        ),
        subtitle: `Technician/Vendor: ${vendorParty}`.slice(0, 160),
        status: 'Paid & Settled',
        category: '5300 · Asset Maintenance OPEX',
        priority: 'medium',
        amount: serviceCost,
        taxAmount,
        quantity: 1,
        minThreshold: 18,
        balance: 0,
        partyName: vendorParty,
        partyEmail: '',
        referenceCode: mntCode,
        dateIso: today,
        notes: `Maintenance expense linked to Asset ${assetRec.code}, Maintenance Log ${mntCode}, and Journal ${jrnCode}.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId), {
        recordId: jrnId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'journal_entry',
        code: jrnCode,
        title: `Asset Maintenance OPEX — ${mntCode} (${assetRec.code})`,
        subtitle: `Dr 5300 Maintenance OPEX (${serviceCost}) + Dr 1400 Input GST (${taxAmount}) / Cr 1020 Bank (${grossMaintenanceCost})`,
        status: 'Posted',
        category: '5300 · 1400 · 1020',
        priority: 'matched',
        amount: grossMaintenanceCost,
        taxAmount: grossMaintenanceCost,
        quantity: 2,
        minThreshold: 100,
        balance: 0,
        partyName: vendorParty,
        partyEmail: '',
        referenceCode: linkedExpenseCode,
        dateIso: today,
        notes: `Balanced double-entry maintenance journal for ${mntCode} (${assetRec.code}).`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const mntPayload: AssetMaintenanceStructuredPayload = {
      assetRecordId: assetRec.recordId,
      assetCode: assetRec.code,
      assetTitle: assetRec.title,
      assetCategory: assetMeta.assetCategory,
      maintenanceType: input.maintenanceType,
      scheduledDateIso: input.scheduledDateIso || today,
      completedDateIso: input.status === 'Completed' ? today : '',
      nextReminderDateIso: input.nextReminderDateIso || offsetDateIso(90),
      vendorOrTechnician:
        input.vendorOrTechnician.trim() || assetMeta.vendorName,
      vendorCode: assetMeta.vendorCode,
      assignedOwnerName: ctx.actorName,
      serviceCost,
      taxAmount,
      coveredUnderWarranty: input.coveredUnderWarranty,
      linkedExpenseCode,
      linkedDocumentCode: assetMeta.documentVaultCode,
      workPerformedNotes: input.workPerformedNotes.trim(),
    };

    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', mntRecordId), {
      recordId: mntRecordId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'asset_maintenance',
      code: mntCode,
      title: `${input.maintenanceType} — ${assetRec.title}`.slice(0, 160),
      subtitle: `${assetRec.code} · Next Due: ${mntPayload.nextReminderDateIso}${
        input.coveredUnderWarranty ? ' · Warranty Covered' : ''
      }`.slice(0, 160),
      status: input.status,
      category: input.maintenanceType.slice(0, 80),
      priority:
        input.maintenanceType === 'Breakdown / Repair' ? 'critical' : 'medium',
      amount: serviceCost,
      taxAmount,
      quantity: 1,
      minThreshold: 0,
      balance: 0,
      partyName: mntPayload.vendorOrTechnician.slice(0, 120),
      partyEmail: '',
      referenceCode: assetRec.code,
      dateIso: mntPayload.scheduledDateIso,
      notes: serializeAssetMaintenancePayload(mntPayload),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Update parent asset maintenance status & next due date
    const nextAssetMaintenanceStatus: AssetMaintenanceStatus =
      input.status === 'Completed'
        ? input.maintenanceType === 'ISO Calibration / Safety Audit'
          ? 'Calibration Verified'
          : 'Operational / Healthy'
        : input.status === 'In Progress'
        ? 'In Repair / Service'
        : 'Inspection Due';

    const nextAssetLifecycleStatus: CompanyAssetLifecycleStatus =
      input.status === 'In Progress'
        ? 'Under Maintenance'
        : input.status === 'Completed' && assetRec.status === 'Under Maintenance'
        ? assetMeta.assignedEmployeeName
          ? 'Assigned / In Use'
          : 'Available'
        : (assetRec.status as CompanyAssetLifecycleStatus);

    const updatedAssetMeta: CompanyAssetStructuredPayload = {
      ...assetMeta,
      maintenanceStatus: nextAssetMaintenanceStatus,
      lastMaintenanceDateIso:
        input.status === 'Completed' ? today : assetMeta.lastMaintenanceDateIso,
      nextMaintenanceDueIso: mntPayload.nextReminderDateIso,
    };

    batch.update(
      doc(db, 'workspaces', ctx.workspaceId, 'records', assetRec.recordId),
      {
        status: nextAssetLifecycleStatus,
        notes: serializeCompanyAssetPayload(updatedAssetMeta),
        updatedAt: serverTimestamp(),
      }
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'asset.maintenance.logged',
      targetType: 'asset_maintenance',
      targetId: mntRecordId,
      summary: `Logged ${input.maintenanceType} (${mntCode}) for Asset ${assetRec.code} (${
        input.coveredUnderWarranty ? 'Warranty Covered' : `Cost: ${serviceCost}`
      }).`,
      severity: 'info',
    });

    return mntCode;
  });
}

export async function completeAssetMaintenanceRecord(
  ctx: TenantSecurityContext,
  mntRecord: WorkspaceRecord,
  existingRecords: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (mntRecord.workspaceId && mntRecord.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant maintenance record access denied.');
    }

    const freshMntSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', mntRecord.recordId)
    );
    const effectiveMnt = freshMntSnap.exists()
      ? ({ ...(freshMntSnap.data() as WorkspaceRecord), recordId: mntRecord.recordId } as WorkspaceRecord)
      : mntRecord;

    if (effectiveMnt.status === 'Completed') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Maintenance record ${effectiveMnt.code} is already completed.`
      );
    }
    if (effectiveMnt.status === 'Cancelled') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot complete a Cancelled maintenance record (${effectiveMnt.code}).`
      );
    }

    const meta = parseAssetMaintenancePayload(effectiveMnt);
    const today = todayDateIso();
    const nextDue = offsetDateIso(90);

    const updatedMeta: AssetMaintenanceStructuredPayload = {
      ...meta,
      completedDateIso: today,
      nextReminderDateIso: nextDue,
    };

    const batch = writeBatch(db);
    batch.update(
      doc(db, 'workspaces', ctx.workspaceId, 'records', effectiveMnt.recordId),
      {
        status: 'Completed',
        notes: serializeAssetMaintenancePayload(updatedMeta),
        updatedAt: serverTimestamp(),
      }
    );

    const parentAsset = existingRecords.find(
      (r) =>
        r.module === 'company_asset' &&
        ((meta.assetRecordId && r.recordId === meta.assetRecordId) ||
          r.code.toLowerCase() === meta.assetCode.toLowerCase())
    );

    if (parentAsset) {
      const freshParentSnap = await getDoc(
        doc(db, 'workspaces', ctx.workspaceId, 'records', parentAsset.recordId)
      );
      const effectiveParent = freshParentSnap.exists()
        ? ({ ...(freshParentSnap.data() as WorkspaceRecord), recordId: parentAsset.recordId } as WorkspaceRecord)
        : parentAsset;

      const assetMeta = parseCompanyAssetPayload(effectiveParent);
      const updatedAssetMeta: CompanyAssetStructuredPayload = {
        ...assetMeta,
        maintenanceStatus:
          meta.maintenanceType === 'ISO Calibration / Safety Audit'
            ? 'Calibration Verified'
            : 'Operational / Healthy',
        lastMaintenanceDateIso: today,
        nextMaintenanceDueIso: nextDue,
      };
      batch.update(
        doc(db, 'workspaces', ctx.workspaceId, 'records', effectiveParent.recordId),
        {
          status:
            effectiveParent.status === 'Retired / Disposed'
              ? 'Retired / Disposed'
              : assetMeta.assignedEmployeeName
              ? 'Assigned / In Use'
              : 'Available',
          notes: serializeCompanyAssetPayload(updatedAssetMeta),
          updatedAt: serverTimestamp(),
        }
      );
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'asset.maintenance.completed',
      targetType: 'asset_maintenance',
      targetId: mntRecord.recordId,
      summary: `Completed maintenance ${mntRecord.code} for Asset ${meta.assetCode} and restored asset to operational status.`,
      severity: 'info',
    });
  });
}

export async function emitAssetMaintenanceAndWarrantyReminders(
  ctx: TenantSecurityContext,
  existingRecords: WorkspaceRecord[]
): Promise<number> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const assets = existingRecords.filter((r) => r.module === 'company_asset');
    const existingNotifRefs = new Set(
      existingRecords
        .filter((r) => r.module === 'notification')
        .map((r) => r.referenceCode.toLowerCase())
    );

    const today = todayDateIso();
    const batch = writeBatch(db);
    let emitted = 0;

    for (const ast of assets) {
      const meta = parseCompanyAssetPayload(ast);
      const needsAlert =
        meta.warrantyStatus === 'Expiring Soon (<60d)' ||
        meta.warrantyStatus === 'Expired' ||
        meta.maintenanceStatus === 'Inspection Due' ||
        meta.nextMaintenanceDueIso <= offsetDateIso(14);

      if (needsAlert && !existingNotifRefs.has(ast.code.toLowerCase())) {
        const notifId = generateSafeId('notf');
        batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', notifId), {
          recordId: notifId,
          workspaceId: ctx.workspaceId,
          ownerId: ctx.ownerId,
          module: 'notification',
          code: `ALT-AST-${String(emitted + 101)}`,
          title: `Asset Reminder: ${ast.code} (${ast.title})`.slice(0, 160),
          subtitle: `Warranty: ${meta.warrantyStatus} (${meta.warrantyExpiryDateIso}) · Next Service: ${meta.nextMaintenanceDueIso}`.slice(
            0,
            160
          ),
          status: 'Unread',
          category: 'Asset & Warranty Reminder',
          priority: 'high',
          amount: meta.netBookValue,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: (meta.assignedEmployeeName || ctx.actorName).slice(0, 120),
          partyEmail: (meta.assignedEmployeeEmail || ctx.actorEmail).slice(0, 254),
          referenceCode: ast.code,
          dateIso: today,
          notes: `Automated reminder for Asset ${ast.code} at ${meta.locationFacility}.`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        emitted += 1;
      }
    }

    if (emitted > 0) {
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'asset.reminders.emitted',
        targetType: 'Workspace',
        targetId: ctx.workspaceId,
        summary: `Emitted ${emitted} asset maintenance and warranty expiry reminder notifications.`,
        severity: 'info',
      });
    }

    return emitted;
  });
}

interface VerticalAssetSeedConfig {
  assets: {
    code: string;
    serialNumber: string;
    title: string;
    category: string;
    purchaseValue: number;
    salvageValue: number;
    usefulLifeYears: number;
    depreciationMethod: DepreciationMethod;
    location: string;
    assignedEmployeeName: string;
    assignedEmployeeEmail: string;
    vendorName: string;
    purchaseOrderCode: string;
    warrantyOffsetDays: number;
    nextServiceOffsetDays: number;
    status: CompanyAssetLifecycleStatus;
    maintenanceStatus: AssetMaintenanceStatus;
    specs: string;
  }[];
  maintenanceLogs: {
    code: string;
    assetCode: string;
    assetTitle: string;
    category: string;
    maintenanceType: AssetMaintenanceType;
    vendorOrTechnician: string;
    serviceCost: number;
    coveredUnderWarranty: boolean;
    status: AssetMaintenanceRecordStatus;
    notes: string;
  }[];
}

const VERTICAL_ASSET_SEEDS: Partial<Record<BusinessType, VerticalAssetSeedConfig>> = {
  technology: {
    assets: [
      {
        code: 'AST-1001',
        serialNumber: 'SN-NV-H100-BLR01',
        title: '8x GPU AI Inference Rack Cluster (Rack-04)',
        category: 'Compute & Server Infrastructure',
        purchaseValue: 1850000,
        salvageValue: 185000,
        usefulLifeYears: 5,
        depreciationMethod: 'Straight-Line (SLM)',
        location: 'Bengaluru DC-1 · Cage B4',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 420,
        nextServiceOffsetDays: 30,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Operational / Healthy',
        specs: 'Dual 200GbE InfiniBand, redundant 3kW titanium PSUs',
      },
      {
        code: 'AST-1002',
        serialNumber: 'SN-MBP-M3MAX-882',
        title: 'Engineering Fleet Workstation Pack (10x MacBook Pro 16")',
        category: 'Employee Engineering Fleet',
        purchaseValue: 2450000,
        salvageValue: 245000,
        usefulLifeYears: 4,
        depreciationMethod: 'Written Down Value (WDV)',
        location: 'Bengaluru HQ · Pod 2',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 42,
        nextServiceOffsetDays: 12,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Inspection Due',
        specs: 'MDM enrolled, FileVault encrypted, AppleCare+ Enterprise',
      },
    ],
    maintenanceLogs: [
      {
        code: 'MNT-101',
        assetCode: 'AST-1001',
        assetTitle: '8x GPU AI Inference Rack Cluster (Rack-04)',
        category: 'Compute & Server Infrastructure',
        maintenanceType: 'Preventive Maintenance',
        vendorOrTechnician: 'Bharat Cloud Field Engineering',
        serviceCost: 18000,
        coveredUnderWarranty: false,
        status: 'Completed',
        notes: 'Cleaned optical transceivers, updated BMC firmware, verified thermal delta.',
      },
      {
        code: 'MNT-102',
        assetCode: 'AST-1002',
        assetTitle: 'Engineering Fleet Workstation Pack (10x MacBook Pro 16")',
        category: 'Employee Engineering Fleet',
        maintenanceType: 'ISO Calibration / Safety Audit',
        vendorOrTechnician: 'SecOps Endpoint Audit Team',
        serviceCost: 0,
        coveredUnderWarranty: true,
        status: 'Scheduled',
        notes: 'Quarterly endpoint encryption & battery health diagnostic.',
      },
    ],
  },
  retail: {
    assets: [
      {
        code: 'AST-1001',
        serialNumber: 'SN-COLD-CHILL-401',
        title: 'Commercial Multi-Deck Cold-Chain Display Chiller (6-Door)',
        category: 'Cold-Chain & Store Fixtures',
        purchaseValue: 420000,
        salvageValue: 40000,
        usefulLifeYears: 7,
        depreciationMethod: 'Straight-Line (SLM)',
        location: 'Indiranagar Flagship Branch · Aisle 1',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 290,
        nextServiceOffsetDays: 25,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Operational / Healthy',
        specs: '+2°C to +6°C IoT telemetry sensor + inverter compressor',
      },
      {
        code: 'AST-1002',
        serialNumber: 'SN-POS-TERM-908',
        title: 'Dual-Screen Touch POS & Barcode Scanner Register Array (4 Counters)',
        category: 'POS & Checkout Hardware',
        purchaseValue: 260000,
        salvageValue: 20000,
        usefulLifeYears: 5,
        depreciationMethod: 'Written Down Value (WDV)',
        location: 'Indiranagar Flagship · Checkout Bay',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 35,
        nextServiceOffsetDays: 10,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Inspection Due',
        specs: 'Thermal printer + 2D omnidirectional barcode imager',
      },
    ],
    maintenanceLogs: [
      {
        code: 'MNT-101',
        assetCode: 'AST-1001',
        assetTitle: 'Commercial Multi-Deck Cold-Chain Display Chiller (6-Door)',
        category: 'Cold-Chain & Store Fixtures',
        maintenanceType: 'Preventive Maintenance',
        vendorOrTechnician: 'BlueStar Cold-Chain AMC Service',
        serviceCost: 8500,
        coveredUnderWarranty: false,
        status: 'Completed',
        notes: 'Condenser coil pressure wash, refrigerant pressure check, door gasket seal.',
      },
    ],
  },
  restaurant: {
    assets: [
      {
        code: 'AST-1001',
        serialNumber: 'SN-COMBI-OVEN-10',
        title: '10-Grid Programmable Steam Combi-Oven (Hot Line #1)',
        category: 'Kitchen & Culinary Appliances',
        purchaseValue: 680000,
        salvageValue: 65000,
        usefulLifeYears: 8,
        depreciationMethod: 'Straight-Line (SLM)',
        location: 'Central Commissary & Hot Kitchen Station',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 310,
        nextServiceOffsetDays: 20,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Operational / Healthy',
        specs: '3-phase 19kW, core temperature probe, auto-descaling boiler',
      },
      {
        code: 'AST-1002',
        serialNumber: 'SN-BLAST-CHILL-04',
        title: 'Commercial Shock Freezer & Walk-In Blast Chiller',
        category: 'Cold Storage & Pastry Station',
        purchaseValue: 510000,
        salvageValue: 50000,
        usefulLifeYears: 7,
        depreciationMethod: 'Straight-Line (SLM)',
        location: 'Pastry & Mise en Place Cold Room',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 45,
        nextServiceOffsetDays: 14,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Inspection Due',
        specs: 'FSSAI compliant -18°C rapid chill in 90 minutes',
      },
    ],
    maintenanceLogs: [
      {
        code: 'MNT-101',
        assetCode: 'AST-1001',
        assetTitle: '10-Grid Programmable Steam Combi-Oven (Hot Line #1)',
        category: 'Kitchen & Culinary Appliances',
        maintenanceType: 'Preventive Maintenance',
        vendorOrTechnician: 'Culinary Equipment AMC Engineers',
        serviceCost: 9500,
        coveredUnderWarranty: false,
        status: 'Completed',
        notes: 'Steam generator descaled, core probe calibrated to ±0.2°C.',
      },
    ],
  },
  fashion: {
    assets: [
      {
        code: 'AST-1001',
        serialNumber: 'SN-LASER-CUT-AT01',
        title: 'Automated Pattern Grading & Precision Fabric Laser Cutter',
        category: 'Atelier Production Machinery',
        purchaseValue: 920000,
        salvageValue: 90000,
        usefulLifeYears: 7,
        depreciationMethod: 'Straight-Line (SLM)',
        location: 'Mumbai Atelier · Cutting Floor',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 270,
        nextServiceOffsetDays: 35,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Calibration Verified',
        specs: '1800mm vacuum conveyor bed with optical selvedge alignment',
      },
      {
        code: 'AST-1002',
        serialNumber: 'SN-EMB-ZARI-12H',
        title: '12-Head Computerized Zari & Couture Embroidery Loom',
        category: 'Atelier Craft & Finishing',
        purchaseValue: 740000,
        salvageValue: 70000,
        usefulLifeYears: 8,
        depreciationMethod: 'Written Down Value (WDV)',
        location: 'Mumbai Atelier · Couture Wing',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 40,
        nextServiceOffsetDays: 10,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Inspection Due',
        specs: '1000 SPM servo drive with metallic thread tensioners',
      },
    ],
    maintenanceLogs: [
      {
        code: 'MNT-101',
        assetCode: 'AST-1001',
        assetTitle: 'Automated Pattern Grading & Precision Fabric Laser Cutter',
        category: 'Atelier Production Machinery',
        maintenanceType: 'ISO Calibration / Safety Audit',
        vendorOrTechnician: 'Atelier Precision Tooling Service',
        serviceCost: 12000,
        coveredUnderWarranty: false,
        status: 'Completed',
        notes: 'Laser optics aligned and silk edge-seal tolerance verified.',
      },
    ],
  },
  manufacturing: {
    assets: [
      {
        code: 'AST-1001',
        serialNumber: 'SN-CNC-5AX-PUNE01',
        title: '5-Axis Simultaneous Vertical CNC Machining Center (WC-CNC-CELL-01)',
        category: 'CNC & Heavy Plant Machinery',
        purchaseValue: 4800000,
        salvageValue: 480000,
        usefulLifeYears: 10,
        depreciationMethod: 'Straight-Line (SLM)',
        location: 'Plant Bay 1 · WC-CNC-CELL-01',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 330,
        nextServiceOffsetDays: 20,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Calibration Verified',
        specs: '18,000 RPM HSK-A63 spindle, 60-tool ATC, Renishaw laser probe',
      },
      {
        code: 'AST-1002',
        serialNumber: 'SN-ROBO-WELD-02',
        title: '6-DOF Articulated Robotic MIG/TIG Welding Cell (WC-WELD-FAB-02)',
        category: 'Robotic Fabrication Cells',
        purchaseValue: 3200000,
        salvageValue: 300000,
        usefulLifeYears: 8,
        depreciationMethod: 'Written Down Value (WDV)',
        location: 'Plant Bay 2 · WC-WELD-FAB-02',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 38,
        nextServiceOffsetDays: 7,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Inspection Due',
        specs: 'Dual-station rotary positioner + laser seam tracking',
      },
    ],
    maintenanceLogs: [
      {
        code: 'MNT-101',
        assetCode: 'AST-1001',
        assetTitle: '5-Axis Simultaneous Vertical CNC Machining Center (WC-CNC-CELL-01)',
        category: 'CNC & Heavy Plant Machinery',
        maintenanceType: 'ISO Calibration / Safety Audit',
        vendorOrTechnician: 'ISO-9001 Metrology & Spindle Lab',
        serviceCost: 24000,
        coveredUnderWarranty: false,
        status: 'Completed',
        notes: 'Ballbar circularity test passed within 2.4 microns; spindle drawbar force verified.',
      },
    ],
  },
  professional_services: {
    assets: [
      {
        code: 'AST-1001',
        serialNumber: 'SN-HSM-VAULT-01',
        title: 'On-Premise Air-Gapped Document Vault & HSM Appliance',
        category: 'Secure Vault & Compliance IT',
        purchaseValue: 960000,
        salvageValue: 80000,
        usefulLifeYears: 5,
        depreciationMethod: 'Straight-Line (SLM)',
        location: 'Mumbai Partner Chambers · Secure Server Room',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 390,
        nextServiceOffsetDays: 30,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Calibration Verified',
        specs: 'FIPS 140-3 Level 3 hardware security module + RAID-10 encrypted storage',
      },
      {
        code: 'AST-1002',
        serialNumber: 'SN-CONF-AV-4K',
        title: 'Boardroom Telepresence & Encrypted Briefing Suite',
        category: 'Practice Office & AV Equipment',
        purchaseValue: 540000,
        salvageValue: 50000,
        usefulLifeYears: 5,
        depreciationMethod: 'Written Down Value (WDV)',
        location: 'Executive Boardroom · Floor 14',
        assignedEmployeeName: 'Ananya Deshmukh',
        assignedEmployeeEmail: 'ananya.d@workspace-team.in',
        vendorName: 'Bharat Cloud & Industrial Supplies',
        purchaseOrderCode: 'PO-2026-001',
        warrantyOffsetDays: 48,
        nextServiceOffsetDays: 14,
        status: 'Assigned / In Use',
        maintenanceStatus: 'Inspection Due',
        specs: 'Dual 85" 4K displays, beamforming mic array, hardware codec',
      },
    ],
    maintenanceLogs: [
      {
        code: 'MNT-101',
        assetCode: 'AST-1001',
        assetTitle: 'On-Premise Air-Gapped Document Vault & HSM Appliance',
        category: 'Secure Vault & Compliance IT',
        maintenanceType: 'ISO Calibration / Safety Audit',
        vendorOrTechnician: 'CERT-In Empaneled Security Auditor',
        serviceCost: 15000,
        coveredUnderWarranty: false,
        status: 'Completed',
        notes: 'Verified tamper-evident seals, key rotation logs, and UPS failover.',
      },
    ],
  },
};

export async function seedAssetsAndEquipmentSampleData(
  ctx: TenantSecurityContext,
  businessType: BusinessType,
  existingRecords: WorkspaceRecord[] = []
): Promise<number> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const existingCodes = new Set(existingRecords.map((r) => r.code.toUpperCase()));
    const vConfig = getBusinessTypeConfig(businessType);
    const seedSpec =
      (VERTICAL_ASSET_SEEDS[businessType] || VERTICAL_ASSET_SEEDS.technology)!;
    const batch = writeBatch(db);
    const today = todayDateIso();
    const purchaseDateIso = offsetDateIso(-365);
    let count = 0;

    const linkedEmployee = existingRecords.find((r) => r.module === 'employee');
    const linkedVendor = existingRecords.find((r) => r.module === 'vendor');
    const linkedPo = existingRecords.find((r) => r.module === 'purchase_order');
    const linkedDoc = existingRecords.find((r) => r.module === 'document');

    for (const ast of seedSpec.assets) {
      if (existingCodes.has(ast.code.toUpperCase())) continue;

      const recordId = generateSafeId('asst');
      const depMetrics = computeAssetDepreciationMetrics(
        ast.purchaseValue,
        ast.salvageValue,
        ast.usefulLifeYears,
        purchaseDateIso,
        ast.depreciationMethod
      );
      const warrantyExpiryDateIso = offsetDateIso(ast.warrantyOffsetDays);
      const warrantyStatus = evaluateWarrantyStatusFromDate(warrantyExpiryDateIso);
      const nextMaintenanceDueIso = offsetDateIso(ast.nextServiceOffsetDays);

      const effectiveEmpName = ast.assignedEmployeeName
        ? linkedEmployee?.title || ast.assignedEmployeeName
        : '';
      const effectiveEmpEmail = ast.assignedEmployeeName
        ? linkedEmployee?.partyEmail || 'ananya@workspace.in'
        : '';
      const effectiveVendorName = linkedVendor?.title || ast.vendorName;
      const effectiveVendorCode = linkedVendor?.code || 'VND-5001';
      const effectivePoCode = linkedPo?.code || 'PO-2026-401';
      const effectiveDocCode = linkedDoc?.code || 'DOC-2026-01';

      const payload: CompanyAssetStructuredPayload = {
        assetTagCode: ast.code,
        serialNumber: ast.serialNumber,
        assetCategory: ast.category,
        purchaseDateIso,
        purchaseValue: ast.purchaseValue,
        salvageValue: ast.salvageValue,
        usefulLifeYears: ast.usefulLifeYears,
        depreciationMethod: ast.depreciationMethod,
        annualDepreciation: depMetrics.annualDepreciation,
        accumulatedDepreciation: depMetrics.accumulatedDepreciation,
        netBookValue: depMetrics.netBookValue,
        locationFacility: ast.location,
        assignedEmployeeId: effectiveEmpName ? linkedEmployee?.recordId || '' : '',
        assignedEmployeeName: effectiveEmpName,
        assignedEmployeeEmail: effectiveEmpEmail,
        assignedDateIso: effectiveEmpName ? purchaseDateIso : '',
        vendorName: effectiveVendorName,
        vendorCode: effectiveVendorCode,
        purchaseOrderCode: effectivePoCode,
        warrantyExpiryDateIso,
        warrantyStatus,
        maintenanceStatus: ast.maintenanceStatus,
        lastMaintenanceDateIso: today,
        nextMaintenanceDueIso,
        documentVaultCode: effectiveDocCode,
        depreciationJournalCode: 'JRN-2026-002',
        assignmentHistory: effectiveEmpName
          ? [
              {
                logId: generateSafeId('alog'),
                action: 'Assigned',
                employeeName: effectiveEmpName,
                employeeEmail: effectiveEmpEmail,
                location: ast.location,
                dateIso: purchaseDateIso,
                conditionNote: 'Commissioned and assigned to custodian after PO intake',
              },
            ]
          : [],
        specifications: ast.specs,
      };

      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', recordId), {
        recordId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'company_asset',
        code: ast.code,
        title: ast.title.slice(0, 160),
        subtitle: `${ast.location} · SN: ${ast.serialNumber} · ${warrantyStatus}`.slice(
          0,
          160
        ),
        status: ast.status,
        category: ast.category.slice(0, 80),
        priority: warrantyStatus === 'Expiring Soon (<60d)' ? 'high' : 'medium',
        amount: ast.purchaseValue,
        taxAmount: depMetrics.accumulatedDepreciation,
        quantity: 1,
        minThreshold: ast.usefulLifeYears,
        balance: depMetrics.netBookValue,
        partyName: (effectiveEmpName || effectiveVendorName).slice(0, 120),
        partyEmail: effectiveEmpEmail.slice(0, 254),
        referenceCode: effectivePoCode,
        dateIso: purchaseDateIso,
        notes: serializeCompanyAssetPayload(payload),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      existingCodes.add(ast.code.toUpperCase());
      count += 1;
    }

    for (const mnt of seedSpec.maintenanceLogs) {
      if (existingCodes.has(mnt.code.toUpperCase())) continue;

      const recordId = generateSafeId('amnt');
      const taxAmount = mnt.coveredUnderWarranty
        ? 0
        : Math.round(mnt.serviceCost * 0.18 * 100) / 100;
      const nextReminderDateIso = offsetDateIso(90);

      const payload: AssetMaintenanceStructuredPayload = {
        assetRecordId: '',
        assetCode: mnt.assetCode,
        assetTitle: mnt.assetTitle,
        assetCategory: mnt.category,
        maintenanceType: mnt.maintenanceType,
        scheduledDateIso: today,
        completedDateIso: mnt.status === 'Completed' ? today : '',
        nextReminderDateIso,
        vendorOrTechnician: mnt.vendorOrTechnician,
        vendorCode: linkedVendor?.code || 'VND-5001',
        assignedOwnerName: 'Ananya Deshmukh',
        serviceCost: mnt.serviceCost,
        taxAmount,
        coveredUnderWarranty: mnt.coveredUnderWarranty,
        linkedExpenseCode: mnt.serviceCost > 0 ? 'EXP-2026-01' : '',
        linkedDocumentCode: linkedDoc?.code || 'DOC-2026-01',
        workPerformedNotes: mnt.notes,
      };

      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', recordId), {
        recordId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'asset_maintenance',
        code: mnt.code,
        title: `${mnt.maintenanceType} — ${mnt.assetTitle}`.slice(0, 160),
        subtitle: `${mnt.assetCode} · Next Due: ${nextReminderDateIso}${
          mnt.coveredUnderWarranty ? ' · Warranty Covered' : ''
        }`.slice(0, 160),
        status: mnt.status,
        category: mnt.maintenanceType.slice(0, 80),
        priority: 'medium',
        amount: mnt.serviceCost,
        taxAmount,
        quantity: 1,
        minThreshold: 0,
        balance: 0,
        partyName: mnt.vendorOrTechnician.slice(0, 120),
        partyEmail: '',
        referenceCode: mnt.assetCode,
        dateIso: today,
        notes: serializeAssetMaintenancePayload(payload),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      existingCodes.add(mnt.code.toUpperCase());
      count += 1;
    }

    if (count > 0) {
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'asset.sample_data_seeded',
        targetType: 'Workspace',
        targetId: ctx.workspaceId,
        summary: `Seeded ${count} ${vConfig.label} Company Assets & Maintenance records connected to Employees, Vendors, Purchasing, Accounting, and Document Vault.`,
        severity: 'info',
      });
    }

    return count;
  });
}
