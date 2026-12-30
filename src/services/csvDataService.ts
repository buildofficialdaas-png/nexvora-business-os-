import { getPlanEntitlements } from '../config/subscriptionPlans';
import {
  collection,
  db,
  doc,
  getDoc,
  getDocs,
  getLocalCollectionDocs,
} from '../lib/firebase';
import { NexvoraAppError } from '../lib/errors';
import { BLUEPRINT_CONSTRAINTS, hasPermission } from '../security/primitives';
import { writeAuditLog } from './workspaceService';
import { createWorkspaceRecord } from './erpService';
import type {
  RecordModuleType,
  TenantSecurityContext,
  Workspace,
  WorkspaceRecord,
  WorkspaceRole,
} from '../types/domain';

export interface CsvValidationIssue {
  rowNumber: number;
  field: string;
  message: string;
  value?: string;
}

export interface ParsedCsvRow {
  rowNumber: number;
  raw: Record<string, string>;
  title: string;
  code?: string;
  subtitle?: string;
  category?: string;
  amount: number;
  taxAmount: number;
  quantity: number;
  partyName?: string;
  partyEmail?: string;
  status: string;
  notes?: string;
  isDuplicate?: boolean;
}

export interface CsvImportAnalysis {
  module: RecordModuleType;
  totalRows: number;
  validRows: ParsedCsvRow[];
  invalidRows: { rowNumber: number; raw: Record<string, string>; errors: string[] }[];
  duplicateCount: number;
  detectedHeaders: string[];
}

/**
 * Sanitizes a CSV cell to prevent Formula Injection (CSV Injection / DDE).
 * Prepends a single quote if the value begins with '=', '+', '-', '@', '\t', or '\r'.
 */
export function sanitizeCsvCell(val: unknown): string {
  if (val === undefined || val === null) return '""';
  let str = String(val).trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Parses raw CSV string into rows and header dictionary.
 * Supports quoted strings with embedded commas and escaped quotes.
 */
export function parseRawCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const parseLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim());
    return result;
  };

  const rawHeaders = parseLine(lines[0]);
  const headers = rawHeaders.map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ''));
  const rows: Record<string, string>[] = [];

  for (let idx = 1; idx < lines.length; idx++) {
    const values = parseLine(lines[idx]);
    if (values.every((v) => v.length === 0)) continue;
    const rowObj: Record<string, string> = {};
    headers.forEach((h, hIdx) => {
      rowObj[h] = values[hIdx] ?? '';
    });
    rows.push(rowObj);
  }

  return { headers, rows };
}

/**
 * Validates file constraints, required columns, and data types for customer, product, and vendor imports.
 */
export function validateCsvImport(
  csvText: string,
  targetModule: 'customer' | 'product' | 'vendor',
  existingRecords: WorkspaceRecord[]
): CsvImportAnalysis {
  // 1. File size limit: max 2MB (~2,000,000 characters)
  if (csvText.length > 2_000_000) {
    throw new NexvoraAppError('VALIDATION_ERROR', 'CSV file size exceeds the 2MB limit.');
  }

  const { headers, rows } = parseRawCsvText(csvText);
  if (headers.length === 0 || rows.length === 0) {
    throw new NexvoraAppError('VALIDATION_ERROR', 'The uploaded CSV file is empty or missing data rows.');
  }

  if (rows.length > 500) {
    throw new NexvoraAppError('VALIDATION_ERROR', 'CSV import batch size is capped at 500 rows per upload.');
  }

  // 2. Required column check
  const requiredFieldsByModule: Record<'customer' | 'product' | 'vendor', string[]> = {
    customer: ['name'], // accepts name or title
    product: ['title'],  // accepts title or name
    vendor: ['name'],    // accepts name or title
  };

  const hasField = (variants: string[]) => variants.some((v) => headers.includes(v));

  if (targetModule === 'customer' && !hasField(['name', 'title', 'customername'])) {
    throw new NexvoraAppError('VALIDATION_ERROR', 'Missing required column: "Name" or "Title".');
  }
  if (targetModule === 'product' && !hasField(['title', 'name', 'producttitle', 'sku'])) {
    throw new NexvoraAppError('VALIDATION_ERROR', 'Missing required column: "Title" or "Name".');
  }
  if (targetModule === 'vendor' && !hasField(['name', 'title', 'vendorname'])) {
    throw new NexvoraAppError('VALIDATION_ERROR', 'Missing required column: "Name" or "Title".');
  }

  const existingTitles = new Set(
    existingRecords
      .filter((r) => r.module === targetModule)
      .map((r) => r.title.toLowerCase().trim())
  );
  const existingCodes = new Set(
    existingRecords
      .filter((r) => r.module === targetModule)
      .map((r) => r.code.toLowerCase().trim())
  );

  const seenInBatch = new Set<string>();
  const validRows: ParsedCsvRow[] = [];
  const invalidRows: { rowNumber: number; raw: Record<string, string>; errors: string[] }[] = [];
  let duplicateCount = 0;

  rows.forEach((row, idx) => {
    const rowNum = idx + 2; // header is line 1
    const errors: string[] = [];

    const rawTitle = row.title || row.name || row.customername || row.producttitle || row.vendorname || '';
    const title = rawTitle.trim();
    if (!title) {
      errors.push('Title/Name is required.');
    } else if (title.length < 2 || title.length > 100) {
      errors.push('Title/Name must be between 2 and 100 characters.');
    }

    const rawEmail = row.email || row.partyemail || row.contactemail || '';
    const email = rawEmail.trim().toLowerCase();
    if (email && (email.length < 3 || email.length > 254 || !email.includes('@'))) {
      errors.push('Email format is invalid.');
    }

    const rawAmount = row.amount || row.price || row.rate || row.unitprice || '0';
    const numAmount = Number(rawAmount.replace(/[^0-9.-]/g, ''));
    if (isNaN(numAmount) || numAmount < 0) {
      errors.push('Price/Amount must be a non-negative number.');
    }

    const rawQty = row.quantity || row.qty || row.stock || (targetModule === 'product' ? '1' : '0');
    const numQty = Number(rawQty.replace(/[^0-9.-]/g, ''));
    if (isNaN(numQty) || numQty < 0) {
      errors.push('Quantity must be a valid non-negative number.');
    }

    // Check duplicate
    const dedupKey = title.toLowerCase();
    const isDuplicate = existingTitles.has(dedupKey) || seenInBatch.has(dedupKey);
    if (isDuplicate) {
      duplicateCount++;
    }
    seenInBatch.add(dedupKey);

    const category = (row.category || row.type || 'General').trim().slice(0, 40);
    const code = (row.code || row.sku || '').trim().slice(0, 40);
    const subtitle = (row.subtitle || row.description || row.phone || '').trim().slice(0, 120);

    if (errors.length > 0) {
      invalidRows.push({ rowNumber: rowNum, raw: row, errors });
    } else {
      validRows.push({
        rowNumber: rowNum,
        raw: row,
        title,
        code: code || undefined,
        subtitle: subtitle || undefined,
        category,
        amount: numAmount,
        taxAmount: targetModule === 'product' ? Math.round(numAmount * 0.18 * 100) / 100 : 0,
        quantity: numQty,
        partyName: targetModule === 'customer' ? title : row.partyname || undefined,
        partyEmail: email || undefined,
        status: targetModule === 'customer' ? 'Active Customer' : targetModule === 'product' ? 'In Stock' : 'Active Vendor',
        notes: `Imported via CSV on ${new Date().toISOString()}`,
        isDuplicate,
      });
    }
  });

  return {
    module: targetModule,
    totalRows: rows.length,
    validRows,
    invalidRows,
    duplicateCount,
    detectedHeaders: headers,
  };
}

/**
 * Commits verified valid CSV rows to the workspace with audit trail logging.
 */
export async function commitCsvImport(
  ctx: TenantSecurityContext,
  moduleType: 'customer' | 'product' | 'vendor',
  rowsToImport: ParsedCsvRow[]
): Promise<{ importedCount: number }> {
  if (ctx.isReadOnly) {
    throw new NexvoraAppError('SUBSCRIPTION_READ_ONLY_LOCK', 'Cannot import records in read-only mode.');
  }
  if (!hasPermission(ctx.actorRole, 'module:write')) {
    throw new NexvoraAppError('RBAC_PERMISSION_DENIED', 'Missing required permission "module:write".');
  }

  if (moduleType === 'product') {
    const wsSnap = await getDoc(doc(db, 'workspaces', ctx.workspaceId));
    if (wsSnap.exists()) {
      const ws = wsSnap.data() as Workspace;
      const entitlements = getPlanEntitlements(
        ws.planId || 'trial_20',
        ws.subscriptionStatus || ctx.subscriptionStatus
      );
      if (Number.isFinite(entitlements.maxInventoryItems)) {
        let existingRecords: WorkspaceRecord[] = [];
        try {
          const recSnap = await getDocs(
            collection(db, 'workspaces', ctx.workspaceId, 'records')
          );
          existingRecords = recSnap.docs.map((d) => d.data() as WorkspaceRecord);
        } catch {
          existingRecords = getLocalCollectionDocs(
            `workspaces/${ctx.workspaceId}/records`
          ) as WorkspaceRecord[];
        }
        const existingProductCount = existingRecords.filter(
          (r) => r.module === 'product'
        ).length;
        if (existingProductCount + rowsToImport.length > entitlements.maxInventoryItems) {
          throw new NexvoraAppError(
            'SUBSCRIPTION_INVENTORY_LIMIT_EXCEEDED',
            `Importing ${rowsToImport.length} products would exceed your ${entitlements.effectivePlan.name} limit of ${entitlements.maxInventoryItems} SKUs (currently ${existingProductCount}/${entitlements.maxInventoryItems}). Upgrade to Growth (₹899/mo) for unlimited inventory.`
          );
        }
      }
    }
  }

  const prefixMap: Record<string, string> = {
    customer: 'CUST',
    product: 'PRD',
    vendor: 'VND',
  };
  const prefix = prefixMap[moduleType] || 'REC';

  let count = 0;
  for (const item of rowsToImport) {
    const code = item.code || `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
    await createWorkspaceRecord(ctx, {
      module: moduleType,
      code,
      title: item.title,
      subtitle: item.subtitle || `${moduleType.toUpperCase()} Record`,
      status: item.status,
      category: item.category || 'General',
      priority: 'medium',
      amount: item.amount,
      taxAmount: item.taxAmount,
      quantity: item.quantity,
      minThreshold: moduleType === 'product' ? 5 : 0,
      balance: moduleType === 'product' ? item.quantity : 0,
      partyName: item.partyName || item.title,
      partyEmail: item.partyEmail || '',
      referenceCode: `CSV-IMP-${Date.now().toString(36)}`,
      notes: item.notes || 'Imported via CSV',
    });
    count++;
  }

  await writeAuditLog(ctx, {
    category: 'workspace',
    action: 'csv.import_completed',
    targetType: 'WorkspaceRecord',
    targetId: `${moduleType}-batch`,
    summary: `Imported ${count} ${moduleType} records via validated CSV file.`,
    severity: 'info',
  });

  return { importedCount: count };
}

/**
 * Exports workspace records to a safe, formula-injection protected CSV string.
 */
export function generateSafeCsvContent(
  records: WorkspaceRecord[],
  moduleType: RecordModuleType,
  effectiveRole: WorkspaceRole
): string {
  if (!hasPermission(effectiveRole, 'module:read')) {
    throw new NexvoraAppError('RBAC_PERMISSION_DENIED', 'Missing required permission "module:read" to export data.');
  }

  const headers = [
    'Code',
    'Module',
    'Title',
    'Status',
    'Category',
    'PartyName',
    'PartyEmail',
    'Amount',
    'TaxAmount',
    'Quantity',
    'Balance',
    'Date',
    'Notes',
  ];

  const rows = records.map((r) => [
    sanitizeCsvCell(r.code),
    sanitizeCsvCell(r.module),
    sanitizeCsvCell(r.title),
    sanitizeCsvCell(r.status),
    sanitizeCsvCell(r.category),
    sanitizeCsvCell(r.partyName),
    sanitizeCsvCell(r.partyEmail),
    sanitizeCsvCell(r.amount),
    sanitizeCsvCell(r.taxAmount),
    sanitizeCsvCell(r.quantity),
    sanitizeCsvCell(r.balance),
    sanitizeCsvCell(r.dateIso),
    sanitizeCsvCell(r.notes),
  ]);

  return [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
}

/**
 * Generates sample CSV template for users to download.
 */
export function generateSampleCsvTemplate(moduleType: 'customer' | 'product' | 'vendor'): string {
  if (moduleType === 'customer') {
    return `Name,Email,Phone,Category\n"Acme Corp","contact@acme.com","+919876543210","Enterprise"\n"Starlight Retail","info@starlight.in","+919123456789","Retail"`;
  }
  if (moduleType === 'product') {
    return `Title,SKU,Price,Stock,Category\n"Ergonomic Task Chair","CHAIR-001","8500","40","Furniture"\n"Wireless Charging Pad","PAD-002","1299","150","Electronics"`;
  }
  return `Name,Email,Phone,Category\n"National Steel Works","orders@nationalsteel.in","+919988776655","Raw Materials"\n"FastTrack Logistics","support@fasttrack.in","+919888777666","Shipping"`;
}
