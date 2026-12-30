import { getBusinessTypeConfig } from '../config/businessTypes';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import {
  collection,
  db,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getLocalCollectionDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from '../lib/firebase';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors';
import {
  generateSafeId,
  sanitizeString,
  withTenantWriteGuard,
} from '../security/primitives';
import type {
  BusinessType,
  RecordModuleType,
  TenantSecurityContext,
  Workspace,
  WorkspaceRecord,
} from '../types/domain';
import { assertLiveActorMembership, writeAuditLog } from './workspaceService';
import { seedManufacturingSampleData } from './manufacturingService';
import { seedCalendarAndActivitiesSampleData } from './calendarActivityService';
import { seedMarketingCampaignsSampleData } from './marketingCampaignService';
import { seedEcommerceSampleData } from './ecommerceOrderService';
import { seedAssetsAndEquipmentSampleData } from './assetManagementService';

export interface CreateRecordInput {
  module: RecordModuleType;
  code: string;
  title: string;
  subtitle?: string;
  status: string;
  category?: string;
  priority?: string;
  amount?: number;
  taxAmount?: number;
  quantity?: number;
  minThreshold?: number;
  balance?: number;
  partyName?: string;
  partyEmail?: string;
  referenceCode?: string;
  dateIso?: string;
  notes?: string;
}

function buildRecordPayload(
  ctx: TenantSecurityContext,
  recordId: string,
  input: CreateRecordInput
) {
  return {
    recordId,
    workspaceId: ctx.workspaceId,
    ownerId: ctx.ownerId,
    module: input.module,
    code: sanitizeString(input.code || 'REC-001', 80),
    title: sanitizeString(input.title || 'Untitled Record', 160),
    subtitle: sanitizeString(input.subtitle || '', 160),
    status: sanitizeString(input.status || 'active', 40),
    category: sanitizeString(input.category || 'General', 80),
    priority: sanitizeString(input.priority || 'medium', 30),
    amount: Number.isFinite(input.amount) ? Number(input.amount) : 0,
    taxAmount: Number.isFinite(input.taxAmount) ? Number(input.taxAmount) : 0,
    quantity: Number.isFinite(input.quantity) ? Number(input.quantity) : 0,
    minThreshold: Number.isFinite(input.minThreshold) ? Number(input.minThreshold) : 0,
    balance: Number.isFinite(input.balance) ? Number(input.balance) : 0,
    partyName: sanitizeString(input.partyName || '', 120),
    partyEmail: sanitizeString(input.partyEmail || '', 254),
    referenceCode: sanitizeString(input.referenceCode || '', 80),
    dateIso: sanitizeString(input.dateIso || new Date().toISOString().slice(0, 10), 40),
    notes: sanitizeString(input.notes || '', 2000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Creates a tenant-isolated operational record inside `/workspaces/{workspaceId}/records/{recordId}`.
 */
export async function createWorkspaceRecord(
  ctx: TenantSecurityContext,
  input: CreateRecordInput
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    await assertLiveActorMembership(ctx, ctx.workspaceId);
    if (!input.title || input.title.trim().length < 1) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Record title is required.');
    }

    const numAmount = Number.isFinite(input.amount) ? Number(input.amount) : 0;
    const numTax = Number.isFinite(input.taxAmount) ? Number(input.taxAmount) : 0;
    const numQty = Number.isFinite(input.quantity) ? Number(input.quantity) : 0;

    if (numAmount < 0 || numTax < 0 || numQty < 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Numeric amounts, tax values, and quantities cannot be negative.'
      );
    }

    // Validate double-entry journal balance (Debit == Credit)
    if (input.module === 'journal_entry') {
      if (numAmount <= 0 || Math.abs(numAmount - numTax) > 0.01) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Double-entry journal rejected: Debit (${numAmount.toFixed(2)}) must equal Credit (${numTax.toFixed(2)}) and be greater than zero.`
        );
      }
    }

    // Enforce subscription inventory SKU limit (Starter max 500 items; Growth/Enterprise/Trial unlimited)
    if (input.module === 'product') {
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
          const productCount = existingRecords.filter(
            (r) => r.module === 'product'
          ).length;
          if (productCount >= entitlements.maxInventoryItems) {
            throw new NexvoraAppError(
              'SUBSCRIPTION_INVENTORY_LIMIT_EXCEEDED',
              `Your ${entitlements.effectivePlan.name} plan is capped at ${entitlements.maxInventoryItems} inventory SKUs (${productCount}/${entitlements.maxInventoryItems} used). Upgrade to NEXVORA Growth (₹899/mo) or Enterprise for unlimited inventory items.`
            );
          }
        }
      }
    }

    const recordId = generateSafeId(input.module.slice(0, 4));
    const path = `workspaces/${ctx.workspaceId}/records/${recordId}`;
    const payload = buildRecordPayload(ctx, recordId, input);
    const today = new Date().toISOString().slice(0, 10);
    const batch = writeBatch(db);

    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', recordId), payload);

    // If creating a Paid & Settled Expense, atomically post a balanced double-entry journal
    if (
      input.module === 'expense' &&
      (payload.status === 'Paid & Settled' || payload.status === 'Paid') &&
      numAmount + numTax > 0
    ) {
      const grossExpense = Math.round((numAmount + numTax) * 100) / 100;
      const jrnId = generateSafeId('jrn');
      const jrnCode = `JRN-EXP-${Date.now().toString().slice(-5)}`;
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId),
        buildRecordPayload(ctx, jrnId, {
          module: 'journal_entry',
          code: jrnCode,
          title: `Operating Expense Settlement — ${payload.code}`,
          subtitle: 'Dr 5200 Operating Expenses + Dr 1400 Input GST / Cr 1020 Operating Bank',
          status: 'Posted',
          category: '5200 · 1400 · 1020',
          priority: 'matched',
          amount: grossExpense,
          taxAmount: grossExpense,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: payload.partyName,
          partyEmail: payload.partyEmail,
          referenceCode: payload.code,
          dateIso: today,
          notes: `Dr 5200 OPEX: ${numAmount.toFixed(2)} | Dr 1400 Input GST: ${numTax.toFixed(2)} | Cr 1020 Bank: ${grossExpense.toFixed(2)}`,
        })
      );
    }

    // If creating a Product with initial stock > 0, atomically log an Initial Opening Stock Movement
    if (input.module === 'product' && numQty > 0) {
      const movId = generateSafeId('mov');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
        buildRecordPayload(ctx, movId, {
          module: 'stock_movement',
          code: `MOV-INIT-${payload.code.slice(-4)}`,
          title: `Initial Opening Stock — ${payload.title}`,
          subtitle: `Initial Stock Intake for SKU ${payload.code}`,
          status: 'Stock In (+)',
          category: payload.category || 'WH-MAIN',
          priority: 'low',
          amount: Math.round(numQty * (payload.taxAmount || 0) * 100) / 100,
          taxAmount: payload.taxAmount || 0,
          quantity: numQty,
          minThreshold: payload.minThreshold || 0,
          balance: numQty,
          partyName: payload.partyName || ctx.actorName,
          partyEmail: payload.partyEmail || ctx.actorEmail,
          referenceCode: payload.code,
          dateIso: today,
          notes: `Initial opening inventory logged during product creation for SKU ${payload.code}.`,
        })
      );
    }

    // If creating a Helpdesk Support Ticket, atomically emit an SLA Notification
    if (input.module === 'support_ticket') {
      const ntfId = generateSafeId('ntf');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', ntfId),
        buildRecordPayload(ctx, ntfId, {
          module: 'notification',
          code: `NTF-SLA-${Date.now().toString().slice(-4)}`,
          title: `Helpdesk SLA Ticket Opened: ${payload.title}`,
          subtitle: `Ticket ${payload.code} · Target SLA: ${numAmount || 12}h · ${payload.partyName || 'Customer'}`,
          status: 'Unread',
          category: 'Helpdesk SLA Alert',
          priority: payload.priority === 'critical' ? 'critical' : 'high',
          amount: numAmount || 12,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: payload.partyName || ctx.actorName,
          partyEmail: payload.partyEmail || ctx.actorEmail,
          referenceCode: payload.code,
          dateIso: today,
          notes: `Support ticket ${payload.code} logged (${payload.status}). ${payload.notes}`,
        })
      );
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: `${input.module}.created`,
      targetType: input.module,
      targetId: recordId,
      summary: `Created ${input.module} [${payload.code}] "${payload.title}".`,
      severity: 'info',
    });

    return recordId;
  });
}

/**
 * Updates an existing operational record with atomic field validation and audit logging.
 */
export async function updateWorkspaceRecord(
  ctx: TenantSecurityContext,
  existing: WorkspaceRecord,
  updates: Partial<CreateRecordInput>
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    existing.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      await assertLiveActorMembership(ctx, existing.workspaceId || ctx.workspaceId);
      const path = `workspaces/${ctx.workspaceId}/records/${existing.recordId}`;
      const nextAmount = updates.amount !== undefined ? Number(updates.amount) : existing.amount;
      const nextTax =
        updates.taxAmount !== undefined ? Number(updates.taxAmount) : existing.taxAmount;
      const nextQuantity =
        updates.quantity !== undefined ? Number(updates.quantity) : existing.quantity;
      const nextStatus = sanitizeString(updates.status ?? existing.status, 40);

      if (nextAmount < 0 || nextTax < 0 || nextQuantity < 0) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          'Numeric amounts, tax values, and quantities cannot be negative.'
        );
      }

      if (
        existing.module === 'journal_entry' &&
        (nextAmount <= 0 || Math.abs(nextAmount - nextTax) > 0.01)
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          'Double-entry journal update rejected: Debit and Credit totals must remain positive and balanced.'
        );
      }

      if (
        (existing.module === 'invoice' || existing.module === 'vendor_bill') &&
        existing.status === 'Paid' &&
        nextStatus !== 'Paid'
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `${existing.code} is already settled and locked in Paid state.`
        );
      }

      const nextBalance =
        updates.balance !== undefined
          ? Number(updates.balance)
          : nextStatus === 'Cancelled' || nextStatus === 'Paid'
          ? 0
          : existing.balance;

      try {
        await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', existing.recordId), {
          code: sanitizeString(updates.code ?? existing.code, 80),
          title: sanitizeString(updates.title ?? existing.title, 160),
          subtitle: sanitizeString(updates.subtitle ?? existing.subtitle, 160),
          status: nextStatus,
          category: sanitizeString(updates.category ?? existing.category, 80),
          priority: sanitizeString(updates.priority ?? existing.priority, 30),
          amount: nextAmount,
          taxAmount: nextTax,
          quantity: nextQuantity,
          minThreshold:
            updates.minThreshold !== undefined ? Number(updates.minThreshold) : existing.minThreshold,
          balance: nextBalance,
          partyName: sanitizeString(updates.partyName ?? existing.partyName, 120),
          partyEmail: sanitizeString(updates.partyEmail ?? existing.partyEmail, 254),
          referenceCode: sanitizeString(updates.referenceCode ?? existing.referenceCode, 80),
          dateIso: sanitizeString(updates.dateIso ?? existing.dateIso, 40),
          notes: sanitizeString(updates.notes ?? existing.notes, 2000),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: `${existing.module}.updated`,
        targetType: existing.module,
        targetId: existing.recordId,
        summary: `Updated ${existing.module} [${existing.code}] status="${nextStatus}".`,
        severity: nextStatus === 'Cancelled' ? 'warning' : 'info',
      });
    }
  );
}

/**
 * Deletes a record (Admin or Owner only).
 */
export async function deleteWorkspaceRecord(
  ctx: TenantSecurityContext,
  record: WorkspaceRecord
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    record.workspaceId || ctx.workspaceId,
    'workspace:update',
    async () => {
      await assertLiveActorMembership(ctx, record.workspaceId || ctx.workspaceId);
      const path = `workspaces/${ctx.workspaceId}/records/${record.recordId}`;
      try {
        await deleteDoc(doc(db, 'workspaces', ctx.workspaceId, 'records', record.recordId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: `${record.module}.deleted`,
        targetType: record.module,
        targetId: record.recordId,
        summary: `Deleted ${record.module} [${record.code}] "${record.title}".`,
        severity: 'warning',
      });
    }
  );
}

/**
 * Atomic Composite Workflow 1: Convert CRM Lead to Active Customer (Idempotent & Deduplicated).
 */
export async function convertLeadToCustomer(
  ctx: TenantSecurityContext,
  lead: WorkspaceRecord,
  existingRecords: WorkspaceRecord[] = []
): Promise<string> {
  return withTenantWriteGuard(
    ctx,
    lead.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (lead.module !== 'lead') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only CRM Lead records can be converted.');
      }

      const liveLead = existingRecords.find((r) => r.recordId === lead.recordId) ?? lead;
      if (
        lead.status === 'Closed Won' ||
        lead.status === 'Converted' ||
        liveLead.status === 'Closed Won' ||
        liveLead.status === 'Converted'
      ) {
        throw new NexvoraAppError('VALIDATION_ERROR', `Lead ${lead.code} has already been converted.`);
      }
      if (lead.status === 'Closed Lost' || liveLead.status === 'Closed Lost') {
        throw new NexvoraAppError('VALIDATION_ERROR', `Cannot convert Closed Lost lead ${lead.code}.`);
      }

      // Guard against repeated conversion of the exact same lead code
      if (
        Boolean(lead.code?.trim()) &&
        existingRecords.some(
          (r) =>
            r.module === 'customer' &&
            Boolean(r.referenceCode?.trim()) &&
            r.referenceCode.trim().toLowerCase() === lead.code.trim().toLowerCase()
        )
      ) {
        throw new NexvoraAppError('VALIDATION_ERROR', `Lead ${lead.code} has already been converted.`);
      }

      const batch = writeBatch(db);
      const targetParty = (lead.partyName || lead.title).trim().toLowerCase();
      const existingCustomer = existingRecords.find(
        (r) =>
          r.module === 'customer' &&
          ((Boolean(lead.partyEmail?.trim()) &&
            r.partyEmail.trim().toLowerCase() === lead.partyEmail.trim().toLowerCase()) ||
            (Boolean(targetParty) &&
              (r.title.trim().toLowerCase() === targetParty ||
                r.partyName.trim().toLowerCase() === targetParty)))
      );

      const customerId = existingCustomer?.recordId || generateSafeId('cust');
      const customerCode =
        existingCustomer?.code || `CUST-${Math.floor(1000 + Math.random() * 9000)}`;

      const leadRef = doc(db, 'workspaces', ctx.workspaceId, 'records', lead.recordId);
      batch.update(leadRef, {
        status: 'Closed Won',
        minThreshold: 100,
        referenceCode: customerCode,
        updatedAt: serverTimestamp(),
      });

      const customerRef = doc(db, 'workspaces', ctx.workspaceId, 'records', customerId);
      if (existingCustomer) {
        batch.update(customerRef, {
          status: 'Active',
          amount: Math.round((existingCustomer.amount + lead.amount) * 100) / 100,
          quantity: existingCustomer.quantity + 1,
          referenceCode: lead.code || existingCustomer.referenceCode,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(
          customerRef,
          buildRecordPayload(ctx, customerId, {
            module: 'customer',
            code: customerCode,
            title: lead.partyName || lead.title,
            subtitle: lead.title,
            status: 'Active',
            category: lead.category || 'Enterprise',
            priority: lead.priority || 'high',
            amount: lead.amount,
            taxAmount: 0,
            quantity: 1,
            minThreshold: 0,
            balance: 0,
            partyName: lead.partyName || lead.title,
            partyEmail: lead.partyEmail,
            referenceCode: lead.code,
            dateIso: new Date().toISOString().slice(0, 10),
            notes: `Converted from CRM Lead ${lead.code}. ${lead.notes}`,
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
        action: 'crm.lead_converted',
        targetType: 'customer',
        targetId: customerId,
        summary: `Converted CRM Lead ${lead.code} into Customer ${customerCode} (${lead.partyName || lead.title}).`,
        severity: 'info',
      });

      return customerId;
    }
  );
}

/**
 * Atomic Composite Workflow 2: Convert Quotation -> Sales Order -> GST Invoice + Double-Entry Revenue Accrual + Customer Receivable Sync.
 */
export async function convertQuoteToOrderAndInvoice(
  ctx: TenantSecurityContext,
  quote: WorkspaceRecord,
  existingRecords: WorkspaceRecord[] = []
): Promise<{ salesOrderId: string; invoiceId: string }> {
  return withTenantWriteGuard(
    ctx,
    quote.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (quote.module !== 'quotation') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only Quotation records can be converted.');
      }

      const liveQuote = existingRecords.find((r) => r.recordId === quote.recordId) ?? quote;
      if (quote.status === 'Accepted' || liveQuote.status === 'Accepted') {
        throw new NexvoraAppError('VALIDATION_ERROR', `Quotation ${quote.code} is already accepted.`);
      }
      if (
        quote.status === 'Rejected' ||
        quote.status === 'Expired' ||
        quote.status === 'Cancelled' ||
        liveQuote.status === 'Rejected' ||
        liveQuote.status === 'Expired' ||
        liveQuote.status === 'Cancelled'
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Cannot convert ${liveQuote.status} quotation ${quote.code}.`
        );
      }
      if (quote.amount <= 0 || quote.taxAmount < 0) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Quotation ${quote.code} must have a positive amount to generate an invoice.`
        );
      }
      if (
        Boolean(quote.code?.trim()) &&
        existingRecords.some(
          (r) =>
            r.module === 'sales_order' &&
            r.referenceCode?.toLowerCase() === quote.code.trim().toLowerCase()
        )
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Quotation ${quote.code} has already been converted to a Sales Order and Invoice.`
        );
      }

      const batch = writeBatch(db);
      const orderId = generateSafeId('so');
      const invoiceId = generateSafeId('inv');
      const journalId = generateSafeId('jrn');

      const orderCode = `SO-${Date.now().toString().slice(-5)}`;
      const invoiceCode = `INV-${Date.now().toString().slice(-5)}`;
      const journalCode = `JRN-INV-${Date.now().toString().slice(-5)}`;
      const grossTotal = Math.round((quote.amount + quote.taxAmount) * 100) / 100;
      const today = new Date().toISOString().slice(0, 10);

      // 1. Mark Quotation Accepted
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', quote.recordId), {
        status: 'Accepted',
        referenceCode: orderCode,
        updatedAt: serverTimestamp(),
      });

      // 2. Sync Customer Receivable Balance if linked Customer exists
      const linkedCustomer = existingRecords.find(
        (r) =>
          r.module === 'customer' &&
          ((Boolean(quote.referenceCode?.trim()) &&
            r.code.trim().toLowerCase() === quote.referenceCode.trim().toLowerCase()) ||
            (Boolean(quote.partyEmail?.trim()) &&
              r.partyEmail.trim().toLowerCase() === quote.partyEmail.trim().toLowerCase()) ||
            (Boolean(quote.partyName?.trim()) &&
              (r.partyName.trim().toLowerCase() === quote.partyName.trim().toLowerCase() ||
                r.title.trim().toLowerCase() === quote.partyName.trim().toLowerCase())))
      );
      if (linkedCustomer) {
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedCustomer.recordId), {
          balance: Math.round((linkedCustomer.balance + grossTotal) * 100) / 100,
          amount: Math.round((linkedCustomer.amount + quote.amount) * 100) / 100,
          quantity: (linkedCustomer.quantity || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      // 3. Create Confirmed Sales Order
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', orderId),
        buildRecordPayload(ctx, orderId, {
          module: 'sales_order',
          code: orderCode,
          title: quote.title,
          subtitle: `Converted from ${quote.code}`,
          status: 'Confirmed',
          category: quote.category,
          priority: 'high',
          amount: quote.amount,
          taxAmount: quote.taxAmount,
          quantity: quote.quantity || 1,
          minThreshold: 0,
          balance: grossTotal,
          partyName: quote.partyName,
          partyEmail: quote.partyEmail,
          referenceCode: invoiceCode,
          dateIso: today,
          notes: quote.notes,
        })
      );

      // 4. Create GST Tax Invoice
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', invoiceId),
        buildRecordPayload(ctx, invoiceId, {
          module: 'invoice',
          code: invoiceCode,
          title: `Tax Invoice for ${quote.partyName || quote.title}`,
          subtitle: `Linked Order ${orderCode}`,
          status: 'Sent',
          category: 'GST Tax Invoice',
          priority: 'high',
          amount: quote.amount,
          taxAmount: quote.taxAmount,
          quantity: quote.quantity || 1,
          minThreshold: 18,
          balance: grossTotal,
          partyName: quote.partyName,
          partyEmail: quote.partyEmail,
          referenceCode: orderCode,
          dateIso: today,
          notes: `Auto-generated from Quotation ${quote.code} / Order ${orderCode}.`,
        })
      );

      // 5. Post Balanced Double-Entry Revenue Accrual Journal (Dr 1200 AR / Cr 4000 Revenue + 2200 Output GST)
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', journalId),
        buildRecordPayload(ctx, journalId, {
          module: 'journal_entry',
          code: journalCode,
          title: `Revenue Accrual — ${invoiceCode}`,
          subtitle: 'Dr 1200 Accounts Receivable / Cr 4000 Sales Revenue + Cr 2200 Output GST',
          status: 'Posted',
          category: '1200 · 4000 · 2200',
          priority: 'matched',
          amount: grossTotal,
          taxAmount: grossTotal,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: quote.partyName,
          partyEmail: quote.partyEmail,
          referenceCode: invoiceCode,
          dateIso: today,
          notes: `Dr 1200 AR: ${grossTotal.toFixed(2)} | Cr 4000 Revenue: ${quote.amount.toFixed(2)} | Cr 2200 Output GST: ${quote.taxAmount.toFixed(2)}`,
        })
      );

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'sales.quote_converted_to_invoice',
        targetType: 'invoice',
        targetId: invoiceId,
        summary: `Atomically converted ${quote.code} -> ${orderCode} -> ${invoiceCode} with balanced journal ${journalCode}.`,
        severity: 'info',
      });

      return { salesOrderId: orderId, invoiceId };
    }
  );
}

/**
 * Atomic Composite Workflow 3: Settle Invoice Payment & Post Bank/AR Double-Entry Journal + Customer Balance Sync.
 */
export async function settleInvoicePayment(
  ctx: TenantSecurityContext,
  invoice: WorkspaceRecord,
  paymentMethod: string = 'UPI / Bank NEFT',
  existingRecords: WorkspaceRecord[] = []
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    invoice.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (invoice.module !== 'invoice') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only Invoice records can be settled.');
      }

      const liveInvoice = existingRecords.find((r) => r.recordId === invoice.recordId) ?? invoice;
      if (liveInvoice.status === 'Cancelled' || invoice.status === 'Cancelled') {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Cannot settle Cancelled invoice ${invoice.code}.`
        );
      }
      if (
        liveInvoice.status === 'Paid' ||
        liveInvoice.balance <= 0 ||
        invoice.status === 'Paid' ||
        invoice.balance <= 0
      ) {
        throw new NexvoraAppError('VALIDATION_ERROR', `Invoice ${invoice.code} is already settled.`);
      }

      const batch = writeBatch(db);
      const settleAmount = liveInvoice.balance;
      const journalId = generateSafeId('jrn');
      const journalCode = `JRN-PAY-${Date.now().toString().slice(-5)}`;
      const today = new Date().toISOString().slice(0, 10);

      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', invoice.recordId), {
        status: 'Paid',
        balance: 0,
        notes: `${liveInvoice.notes} | Settled via ${paymentMethod} (${today})`.slice(0, 600),
        updatedAt: serverTimestamp(),
      });

      // Reduce linked Customer receivable balance if present
      const linkedCustomer = existingRecords.find(
        (r) =>
          r.module === 'customer' &&
          ((Boolean(liveInvoice.partyEmail?.trim()) &&
            r.partyEmail.trim().toLowerCase() === liveInvoice.partyEmail.trim().toLowerCase()) ||
            (Boolean(liveInvoice.partyName?.trim()) &&
              (r.partyName.trim().toLowerCase() === liveInvoice.partyName.trim().toLowerCase() ||
                r.title.trim().toLowerCase() === liveInvoice.partyName.trim().toLowerCase())))
      );
      if (linkedCustomer && linkedCustomer.balance > 0) {
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedCustomer.recordId), {
          balance: Math.max(0, Math.round((linkedCustomer.balance - settleAmount) * 100) / 100),
          updatedAt: serverTimestamp(),
        });
      }

      // Sync linked Sales Order balance if present
      if (liveInvoice.referenceCode) {
        const linkedSo = existingRecords.find(
          (r) =>
            r.module === 'sales_order' &&
            (r.code.toLowerCase() === liveInvoice.referenceCode.toLowerCase() ||
              r.referenceCode.toLowerCase() === liveInvoice.code.toLowerCase())
        );
        if (linkedSo && linkedSo.balance > 0) {
          batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedSo.recordId), {
            balance: 0,
            updatedAt: serverTimestamp(),
          });
        }

        // Also sync linked Online Order if invoice originated from E-Commerce
        const linkedOnlineOrder = existingRecords.find(
          (r) =>
            r.module === 'online_order' &&
            r.code.toLowerCase() === liveInvoice.referenceCode.toLowerCase()
        );
        if (linkedOnlineOrder && linkedOnlineOrder.balance > 0) {
          let updatedNotes = linkedOnlineOrder.notes;
          try {
            if (linkedOnlineOrder.notes.trim().startsWith('{')) {
              const parsed = JSON.parse(linkedOnlineOrder.notes);
              parsed.paymentSettlementStatus = 'Settled & Reconciled';
              updatedNotes = JSON.stringify(parsed).slice(0, 2000);
            }
          } catch {
            // preserve notes if not JSON
          }
          batch.update(
            doc(db, 'workspaces', ctx.workspaceId, 'records', linkedOnlineOrder.recordId),
            {
              balance: 0,
              notes: updatedNotes,
              updatedAt: serverTimestamp(),
            }
          );
        }
      }

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', journalId),
        buildRecordPayload(ctx, journalId, {
          module: 'journal_entry',
          code: journalCode,
          title: `Invoice Settlement — ${liveInvoice.code}`,
          subtitle: `Dr 1020 Operating Bank (${paymentMethod}) / Cr 1200 Accounts Receivable`,
          status: 'Posted',
          category: '1020 · 1200',
          priority: 'matched',
          amount: settleAmount,
          taxAmount: settleAmount,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: liveInvoice.partyName,
          partyEmail: liveInvoice.partyEmail,
          referenceCode: liveInvoice.code,
          dateIso: today,
          notes: `Dr 1020 Operating Bank: ${settleAmount.toFixed(2)} | Cr 1200 Accounts Receivable: ${settleAmount.toFixed(2)}`,
        })
      );

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'invoice.payment_settled',
        targetType: 'invoice',
        targetId: liveInvoice.recordId,
        summary: `Settled ${liveInvoice.code} (${settleAmount.toFixed(2)}) via ${paymentMethod} and posted ${journalCode}.`,
        severity: 'info',
      });
    }
  );
}

/**
 * Atomic Composite Workflow 4: Execute Point of Sale (POS) Checkout.
 * Atomically deducts Product stock & balance, logs Stock Movement, creates POS Receipt, Paid Invoice, and Double-Entry Journal.
 */
export async function executePosCheckout(
  ctx: TenantSecurityContext,
  product: WorkspaceRecord,
  qty: number,
  customerName: string,
  paymentMethod: string,
  existingRecords: WorkspaceRecord[] = [],
  options?: { gstEnabled?: boolean }
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    product.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (product.module !== 'product') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'POS checkout requires a valid Product record.');
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new NexvoraAppError('VALIDATION_ERROR', 'POS checkout quantity must be at least 1.');
      }

      const liveProduct = existingRecords.find((r) => r.recordId === product.recordId) ?? product;
      if (liveProduct.amount <= 0) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Product ${liveProduct.code} must have a positive unit price for POS checkout.`
        );
      }
      if (liveProduct.quantity < qty) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Insufficient stock for ${liveProduct.title}: available ${liveProduct.quantity}, requested ${qty}.`
        );
      }

      const gstEnabled = options?.gstEnabled !== false;
      const batch = writeBatch(db);
      const today = new Date().toISOString().slice(0, 10);
      const subtotal = Math.round(liveProduct.amount * qty * 100) / 100;
      const gstAmount = gstEnabled ? Math.round(subtotal * 0.18 * 100) / 100 : 0;
      const grandTotal = Math.round((subtotal + gstAmount) * 100) / 100;
      const nextStock = Math.round((liveProduct.quantity - qty) * 100) / 100;

      const posId = generateSafeId('pos');
      const movId = generateSafeId('mov');
      const invId = generateSafeId('inv');
      const jrnId = generateSafeId('jrn');

      const posCode = `POS-${Date.now().toString().slice(-5)}`;
      const invCode = `INV-POS-${Date.now().toString().slice(-5)}`;
      const jrnCode = `JRN-POS-${Date.now().toString().slice(-5)}`;

      // 1. Deduct Product Stock & Balance
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', liveProduct.recordId), {
        quantity: nextStock,
        balance: nextStock,
        status:
          nextStock <= 0
            ? 'Out of Stock'
            : nextStock <= liveProduct.minThreshold
            ? 'Low Stock'
            : 'Active',
        updatedAt: serverTimestamp(),
      });

      // Sync any linked Storefront Listing stock if present
      const linkedListing = existingRecords.find(
        (r) =>
          r.module === 'storefront_listing' &&
          r.referenceCode.toLowerCase() === liveProduct.code.toLowerCase()
      );
      if (linkedListing) {
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedListing.recordId), {
          quantity: nextStock,
          status:
            nextStock <= 0
              ? 'Out of Stock'
              : nextStock <= liveProduct.minThreshold
              ? 'Low Stock'
              : linkedListing.status,
          updatedAt: serverTimestamp(),
        });
      }

      // 2. Log Stock Movement
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
        buildRecordPayload(ctx, movId, {
          module: 'stock_movement',
          code: `MOV-${Date.now().toString().slice(-5)}`,
          title: `POS Dispatch — ${liveProduct.title}`,
          subtitle: `SKU ${liveProduct.code} · Warehouse: ${liveProduct.category || 'WH-MAIN'}`,
          status: 'Stock Out (-)',
          category: liveProduct.category || 'WH-MAIN',
          priority: nextStock <= liveProduct.minThreshold ? 'high' : 'low',
          amount: subtotal,
          taxAmount: liveProduct.taxAmount * qty,
          quantity: qty,
          minThreshold: nextStock,
          balance: nextStock,
          partyName: customerName || 'Walk-In Counter Customer',
          partyEmail: '',
          referenceCode: liveProduct.code,
          dateIso: today,
          notes: `POS sale of ${qty} units of SKU ${liveProduct.code} via POS receipt ${posCode}. Remaining stock: ${nextStock}.`,
        })
      );

      // 3. Emit Low-Stock Notification if threshold breached
      if (nextStock <= liveProduct.minThreshold) {
        const ntfId = generateSafeId('ntf');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', ntfId),
          buildRecordPayload(ctx, ntfId, {
            module: 'notification',
            code: `ALT-POS-${Date.now().toString().slice(-4)}`,
            title: `Low Stock Alert: ${liveProduct.code} (${liveProduct.title})`,
            subtitle: `Remaining: ${nextStock} units (Threshold: ${liveProduct.minThreshold})`,
            status: 'Unread',
            category: 'Inventory Alert',
            priority: nextStock <= 0 ? 'critical' : 'high',
            amount: nextStock,
            taxAmount: 0,
            quantity: nextStock,
            minThreshold: liveProduct.minThreshold,
            balance: 0,
            partyName: ctx.actorName,
            partyEmail: ctx.actorEmail,
            referenceCode: liveProduct.code,
            dateIso: today,
            notes: `Stock dropped to ${nextStock} after POS checkout ${posCode}.`,
          })
        );
      }

      // 4. Create POS Receipt
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', posId),
        buildRecordPayload(ctx, posId, {
          module: 'pos_receipt',
          code: posCode,
          title: `${liveProduct.title} × ${qty}`,
          subtitle: `Tender: ${paymentMethod}`,
          status: 'Completed',
          category: paymentMethod,
          priority: 'medium',
          amount: subtotal,
          taxAmount: gstAmount,
          quantity: qty,
          minThreshold: gstEnabled ? 18 : 0,
          balance: 0,
          partyName: customerName || 'Walk-In Counter Customer',
          partyEmail: '',
          referenceCode: invCode,
          dateIso: today,
          notes: `POS Counter Sale (${paymentMethod}) · Linked Bill ${invCode}${gstEnabled ? '' : ' · Non-GST Basic Billing'}.`,
        })
      );

      // 5. Create Settled POS Invoice
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', invId),
        buildRecordPayload(ctx, invId, {
          module: 'invoice',
          code: invCode,
          title: `${gstEnabled ? 'POS Receipt Invoice' : 'POS Basic Bill'} — ${liveProduct.title}`,
          subtitle: `${qty} × ${liveProduct.code} (${paymentMethod})`,
          status: 'Paid',
          category: gstEnabled ? 'POS Tax Invoice' : 'POS Basic Receipt',
          priority: 'medium',
          amount: subtotal,
          taxAmount: gstAmount,
          quantity: qty,
          minThreshold: gstEnabled ? 18 : 0,
          balance: 0,
          partyName: customerName || 'Walk-In Counter Customer',
          partyEmail: '',
          referenceCode: posCode,
          dateIso: today,
          notes: `Settled immediately at POS register via ${paymentMethod}.`,
        })
      );

      // 6. Post Balanced Double-Entry Journal (Dr 1020 Bank/Cash / Cr 4100 POS Revenue [+ Cr 2200 Output GST])
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId),
        buildRecordPayload(ctx, jrnId, {
          module: 'journal_entry',
          code: jrnCode,
          title: `POS Counter Settlement — ${posCode}`,
          subtitle: gstEnabled
            ? 'Dr 1020 Cash/UPI Treasury / Cr 4100 POS Revenue + Cr 2200 Output GST'
            : 'Dr 1020 Cash/UPI Treasury / Cr 4100 POS Revenue',
          status: 'Posted',
          category: gstEnabled ? '1020 · 4100 · 2200' : '1020 · 4100',
          priority: 'matched',
          amount: grandTotal,
          taxAmount: grandTotal,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: customerName || 'Walk-In Counter Customer',
          partyEmail: '',
          referenceCode: posCode,
          dateIso: today,
          notes: gstEnabled
            ? `Dr 1020 Treasury: ${grandTotal.toFixed(2)} | Cr 4100 POS Revenue: ${subtotal.toFixed(2)} | Cr 2200 Output GST: ${gstAmount.toFixed(2)}`
            : `Dr 1020 Treasury: ${grandTotal.toFixed(2)} | Cr 4100 POS Revenue: ${subtotal.toFixed(2)}`,
        })
      );

      // 7. Sync Customer LTV if customerName matches an existing Customer record
      const cleanCustomerName = (customerName || '').trim().toLowerCase();
      if (cleanCustomerName && cleanCustomerName !== 'walk-in counter customer') {
        const linkedCustomer = existingRecords.find(
          (r) =>
            r.module === 'customer' &&
            (r.title.trim().toLowerCase() === cleanCustomerName ||
              r.partyName.trim().toLowerCase() === cleanCustomerName)
        );
        if (linkedCustomer) {
          batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedCustomer.recordId), {
            amount: Math.round((linkedCustomer.amount + subtotal) * 100) / 100,
            quantity: (linkedCustomer.quantity || 0) + 1,
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'pos.checkout_completed',
        targetType: 'pos_receipt',
        targetId: posId,
        summary: `Completed POS checkout ${posCode} (${qty} × ${liveProduct.title} = ${grandTotal.toFixed(2)}) with atomic stock deduction and journal ${jrnCode}.`,
        severity: 'info',
      });
    }
  );
}

/**
 * Atomic Composite Workflow 5: Receive Purchase Order Stock (GRN) + Stock Movement + 3-Way Matched Vendor Bill + AP Journal.
 */
export async function receivePurchaseOrderWithGrnAndBill(
  ctx: TenantSecurityContext,
  po: WorkspaceRecord,
  matchingProduct: WorkspaceRecord | undefined,
  existingRecords: WorkspaceRecord[] = []
): Promise<{ grnId: string; billId: string }> {
  return withTenantWriteGuard(
    ctx,
    po.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (po.module !== 'purchase_order') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only Purchase Order records can be received.');
      }

      const livePo = existingRecords.find((r) => r.recordId === po.recordId) ?? po;
      if (
        po.status === 'Received' ||
        livePo.status === 'Received' ||
        (Boolean(po.code?.trim()) &&
          existingRecords.some(
            (r) =>
              r.module === 'grn' &&
              r.referenceCode.trim().toLowerCase() === po.code.trim().toLowerCase()
          ))
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Purchase Order ${po.code} has already been received.`
        );
      }
      if (po.status === 'Cancelled' || livePo.status === 'Cancelled') {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Cannot receive Cancelled Purchase Order ${po.code}.`
        );
      }

      const batch = writeBatch(db);
      const today = new Date().toISOString().slice(0, 10);
      const grnId = generateSafeId('grn');
      const billId = generateSafeId('vb');
      const jrnId = generateSafeId('jrn');

      const grnCode = `GRN-${Date.now().toString().slice(-5)}`;
      const billCode = `VB-${Date.now().toString().slice(-5)}`;
      const jrnCode = `JRN-VB-${Date.now().toString().slice(-5)}`;
      const receivedQty = Math.max(1, livePo.quantity || 10);
      const grossPayable = Math.round((livePo.amount + livePo.taxAmount) * 100) / 100;

      // 1. Update PO Status
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', livePo.recordId), {
        status: 'Received',
        balance: 0,
        referenceCode: grnCode,
        updatedAt: serverTimestamp(),
      });

      // 2. Increase Product Stock & Log Stock Movement if linked product exists
      const resolvedProduct =
        matchingProduct
          ? existingRecords.find((r) => r.recordId === matchingProduct.recordId) ?? matchingProduct
          : existingRecords.find(
              (r) =>
                r.module === 'product' &&
                Boolean(livePo.referenceCode?.trim()) &&
                r.code.trim().toLowerCase() === livePo.referenceCode.trim().toLowerCase()
            );

      if (resolvedProduct) {
        const nextStock = Math.round((resolvedProduct.quantity + receivedQty) * 100) / 100;
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', resolvedProduct.recordId), {
          quantity: nextStock,
          balance: nextStock,
          status: nextStock <= resolvedProduct.minThreshold ? 'Low Stock' : 'Active',
          updatedAt: serverTimestamp(),
        });

        const movId = generateSafeId('mov');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
          buildRecordPayload(ctx, movId, {
            module: 'stock_movement',
            code: `MOV-GRN-${Date.now().toString().slice(-5)}`,
            title: `GRN Stock Intake — ${resolvedProduct.title}`,
            subtitle: `PO ${livePo.code} · GRN ${grnCode}`,
            status: 'Stock In (+)',
            category: livePo.category || 'WH-MAIN',
            priority: 'medium',
            amount: livePo.amount,
            taxAmount: Math.round((livePo.amount / receivedQty) * 100) / 100,
            quantity: receivedQty,
            minThreshold: nextStock,
            balance: nextStock,
            partyName: livePo.partyName,
            partyEmail: livePo.partyEmail,
            referenceCode: resolvedProduct.code,
            dateIso: today,
            notes: `Received +${receivedQty} units of SKU ${resolvedProduct.code} via GRN ${grnCode}. Updated stock: ${nextStock}.`,
          })
        );
      }

      // 3. Update Vendor Payable Balance if matching vendor exists
      const linkedVendor = existingRecords.find(
        (r) =>
          r.module === 'vendor' &&
          ((Boolean(livePo.partyEmail?.trim()) &&
            r.partyEmail.trim().toLowerCase() === livePo.partyEmail.trim().toLowerCase()) ||
            (Boolean(livePo.partyName?.trim()) &&
              (r.title.trim().toLowerCase() === livePo.partyName.trim().toLowerCase() ||
                r.partyName.trim().toLowerCase() === livePo.partyName.trim().toLowerCase())))
      );
      if (linkedVendor) {
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedVendor.recordId), {
          amount: Math.round((linkedVendor.amount + livePo.amount) * 100) / 100,
          balance: Math.round((linkedVendor.balance + grossPayable) * 100) / 100,
          updatedAt: serverTimestamp(),
        });
      }

      // 4. Create Goods Receipt Note (GRN)
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', grnId),
        buildRecordPayload(ctx, grnId, {
          module: 'grn',
          code: grnCode,
          title: `GRN Intake for ${livePo.title}`,
          subtitle: `Linked PO ${livePo.code} · QC Accepted`,
          status: 'Accepted',
          category: livePo.category || 'WH-MAIN',
          priority: 'matched',
          amount: livePo.amount,
          taxAmount: livePo.taxAmount,
          quantity: receivedQty,
          minThreshold: 100,
          balance: 0,
          partyName: livePo.partyName,
          partyEmail: livePo.partyEmail,
          referenceCode: livePo.code,
          dateIso: today,
          notes: `Received ${receivedQty} units against ${livePo.code}. Batch verified.`,
        })
      );

      // 5. Create 3-Way Matched Vendor Bill
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', billId),
        buildRecordPayload(ctx, billId, {
          module: 'vendor_bill',
          code: billCode,
          title: `Vendor Bill — ${livePo.partyName || livePo.title}`,
          subtitle: `3-Way Matched: ${livePo.code} = ${grnCode} = ${billCode}`,
          status: 'Approved (3-Way Matched)',
          category: '3-Way Matched',
          priority: 'matched',
          amount: livePo.amount,
          taxAmount: livePo.taxAmount,
          quantity: receivedQty,
          minThreshold: 0,
          balance: grossPayable,
          partyName: livePo.partyName,
          partyEmail: livePo.partyEmail,
          referenceCode: `${livePo.code} · ${grnCode}`,
          dateIso: today,
          notes: `Zero variance between PO (${livePo.code}), GRN (${grnCode}), and Vendor Bill (${billCode}).`,
        })
      );

      // 6. Post Balanced Double-Entry AP & Input GST Journal (Dr 5000 COGS/Inventory + Dr 1400 Input GST / Cr 2100 Accounts Payable)
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId),
        buildRecordPayload(ctx, jrnId, {
          module: 'journal_entry',
          code: jrnCode,
          title: `3-Way Matched AP Accrual — ${billCode}`,
          subtitle: 'Dr 5000 Procurement & Inventory + Dr 1400 Input GST / Cr 2100 Accounts Payable',
          status: 'Posted',
          category: '5000 · 1400 · 2100',
          priority: 'matched',
          amount: grossPayable,
          taxAmount: grossPayable,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: livePo.partyName,
          partyEmail: livePo.partyEmail,
          referenceCode: billCode,
          dateIso: today,
          notes: `Dr 5000 COGS: ${livePo.amount.toFixed(2)} | Dr 1400 Input GST: ${livePo.taxAmount.toFixed(2)} | Cr 2100 AP: ${grossPayable.toFixed(2)}`,
        })
      );

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'purchasing.three_way_match_posted',
        targetType: 'vendor_bill',
        targetId: billId,
        summary: `Completed PO ${livePo.code} -> GRN ${grnCode} -> 3-Way Matched Bill ${billCode} and posted ${jrnCode}.`,
        severity: 'info',
      });

      return { grnId, billId };
    }
  );
}

/**
 * Atomic Composite Workflow 6: Settle 3-Way Matched Vendor Bill (AP -> Payment -> Accounting).
 */
export async function settleVendorBillPayment(
  ctx: TenantSecurityContext,
  bill: WorkspaceRecord,
  existingRecords: WorkspaceRecord[] = []
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    bill.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (bill.module !== 'vendor_bill') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Only Vendor Bill records can be settled.');
      }

      const liveBill = existingRecords.find((r) => r.recordId === bill.recordId) ?? bill;
      if (
        bill.status === 'Cancelled' ||
        bill.status === 'Disputed' ||
        liveBill.status === 'Cancelled' ||
        liveBill.status === 'Disputed'
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Cannot settle ${liveBill.status} Vendor Bill ${bill.code}.`
        );
      }
      if (
        bill.status === 'Paid' ||
        bill.balance <= 0 ||
        liveBill.status === 'Paid' ||
        liveBill.balance <= 0
      ) {
        throw new NexvoraAppError('VALIDATION_ERROR', `Vendor Bill ${bill.code} is already paid.`);
      }

      const batch = writeBatch(db);
      const today = new Date().toISOString().slice(0, 10);
      const settleAmount =
        liveBill.balance > 0 ? liveBill.balance : liveBill.amount + liveBill.taxAmount;
      const jrnId = generateSafeId('jrn');
      const jrnCode = `JRN-AP-${Date.now().toString().slice(-5)}`;

      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', liveBill.recordId), {
        status: 'Paid',
        balance: 0,
        notes: `${liveBill.notes} | Paid via NEFT Treasury (${today})`.slice(0, 600),
        updatedAt: serverTimestamp(),
      });

      const linkedVendor = existingRecords.find(
        (r) =>
          r.module === 'vendor' &&
          ((Boolean(liveBill.partyEmail?.trim()) &&
            r.partyEmail.trim().toLowerCase() === liveBill.partyEmail.trim().toLowerCase()) ||
            (Boolean(liveBill.partyName?.trim()) &&
              (r.title.trim().toLowerCase() === liveBill.partyName.trim().toLowerCase() ||
                r.partyName.trim().toLowerCase() === liveBill.partyName.trim().toLowerCase())))
      );
      if (linkedVendor && linkedVendor.balance > 0) {
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedVendor.recordId), {
          balance: Math.max(0, Math.round((linkedVendor.balance - settleAmount) * 100) / 100),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId),
        buildRecordPayload(ctx, jrnId, {
          module: 'journal_entry',
          code: jrnCode,
          title: `Vendor Bill AP Settlement — ${liveBill.code}`,
          subtitle: 'Dr 2100 Accounts Payable / Cr 1020 Operating Bank (NEFT)',
          status: 'Posted',
          category: '2100 · 1020',
          priority: 'matched',
          amount: settleAmount,
          taxAmount: settleAmount,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: liveBill.partyName,
          partyEmail: liveBill.partyEmail,
          referenceCode: liveBill.code,
          dateIso: today,
          notes: `Dr 2100 Accounts Payable: ${settleAmount.toFixed(2)} | Cr 1020 Operating Bank: ${settleAmount.toFixed(2)}`,
        })
      );

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'purchasing.vendor_bill_paid',
        targetType: 'vendor_bill',
        targetId: liveBill.recordId,
        summary: `Settled Vendor Bill ${liveBill.code} (${settleAmount.toFixed(2)}) and posted balanced AP journal ${jrnCode}.`,
        severity: 'info',
      });
    }
  );
}

/**
 * Atomic Composite Workflow 7: Execute Recurring Retainer Schedule Cycle -> GST Invoice + Balanced Revenue Journal.
 */
export async function runRecurringInvoiceCycle(
  ctx: TenantSecurityContext,
  schedule: WorkspaceRecord,
  existingRecords: WorkspaceRecord[] = []
): Promise<string> {
  return withTenantWriteGuard(
    ctx,
    schedule.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (schedule.module !== 'recurring_schedule') {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          'Only Recurring Schedule records can execute a billing cycle.'
        );
      }

      const liveSchedule = existingRecords.find((r) => r.recordId === schedule.recordId) ?? schedule;
      if (schedule.status !== 'Active' || liveSchedule.status !== 'Active') {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Recurring schedule ${schedule.code} must be Active to generate a cycle invoice.`
        );
      }
      if (liveSchedule.amount <= 0) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Recurring schedule ${schedule.code} must have a positive amount.`
        );
      }

      const batch = writeBatch(db);
      const today = new Date().toISOString().slice(0, 10);
      const nextCycleNumber = (schedule.quantity || 0) + 1;
      const invId = generateSafeId('inv');
      const jrnId = generateSafeId('jrn');
      const invCode = `INV-REC-${schedule.code.slice(-3)}-C${nextCycleNumber}`;
      const jrnCode = `JRN-REC-${schedule.code.slice(-3)}-C${nextCycleNumber}`;

      // Idempotency check: prevent duplicate cycle invoice code or duplicate cycle run on stale schedule reference
      if (
        (liveSchedule.quantity || 0) >= nextCycleNumber ||
        existingRecords.some(
          (r) =>
            r.module === 'invoice' &&
            (r.code.toUpperCase() === invCode.toUpperCase() ||
              (r.referenceCode.toUpperCase() === schedule.code.toUpperCase() &&
                r.title.includes(`(Cycle #${nextCycleNumber})`)))
        )
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Cycle #${nextCycleNumber} invoice (${invCode}) has already been generated.`
        );
      }

      const grossTotal = Math.round((liveSchedule.amount + liveSchedule.taxAmount) * 100) / 100;

      // 1. Increment completed cycle count on Recurring Schedule
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', liveSchedule.recordId), {
        quantity: nextCycleNumber,
        dateIso: today,
        notes: `${liveSchedule.notes} | Cycle #${nextCycleNumber} billed (${invCode} on ${today})`.slice(
          0,
          600
        ),
        updatedAt: serverTimestamp(),
      });

      // 2. Create GST Tax Invoice for Cycle
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', invId),
        buildRecordPayload(ctx, invId, {
          module: 'invoice',
          code: invCode,
          title: `${liveSchedule.title} (Cycle #${nextCycleNumber})`,
          subtitle: `Recurring Schedule ${liveSchedule.code} · ${liveSchedule.category}`,
          status: 'Sent',
          category: 'Recurring Retainer Invoice',
          priority: 'high',
          amount: liveSchedule.amount,
          taxAmount: liveSchedule.taxAmount,
          quantity: 1,
          minThreshold: 18,
          balance: grossTotal,
          partyName: liveSchedule.partyName,
          partyEmail: liveSchedule.partyEmail,
          referenceCode: liveSchedule.code,
          dateIso: today,
          notes: `Generated from Recurring Retainer Schedule ${liveSchedule.code} (Cycle #${nextCycleNumber}).`,
        })
      );

      // 3. Update Customer Receivable Balance if linked customer exists
      const linkedCustomer = existingRecords.find(
        (r) =>
          r.module === 'customer' &&
          ((Boolean(liveSchedule.referenceCode?.trim()) &&
            r.code.trim().toLowerCase() === liveSchedule.referenceCode.trim().toLowerCase()) ||
            (Boolean(liveSchedule.partyEmail?.trim()) &&
              r.partyEmail.trim().toLowerCase() === liveSchedule.partyEmail.trim().toLowerCase()) ||
            (Boolean(liveSchedule.partyName?.trim()) &&
              (r.partyName.trim().toLowerCase() === liveSchedule.partyName.trim().toLowerCase() ||
                r.title.trim().toLowerCase() === liveSchedule.partyName.trim().toLowerCase())))
      );
      if (linkedCustomer) {
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', linkedCustomer.recordId), {
          balance: Math.round((linkedCustomer.balance + grossTotal) * 100) / 100,
          amount: Math.round((linkedCustomer.amount + liveSchedule.amount) * 100) / 100,
          updatedAt: serverTimestamp(),
        });
      }

      // 4. Post Balanced Double-Entry Revenue Accrual Journal
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId),
        buildRecordPayload(ctx, jrnId, {
          module: 'journal_entry',
          code: jrnCode,
          title: `Recurring Retainer Accrual — ${invCode}`,
          subtitle: 'Dr 1200 Accounts Receivable / Cr 4000 Recurring Revenue + Cr 2200 Output GST',
          status: 'Posted',
          category: '1200 · 4000 · 2200',
          priority: 'matched',
          amount: grossTotal,
          taxAmount: grossTotal,
          quantity: 2,
          minThreshold: 100,
          balance: 0,
          partyName: liveSchedule.partyName,
          partyEmail: liveSchedule.partyEmail,
          referenceCode: invCode,
          dateIso: today,
          notes: `Dr 1200 AR: ${grossTotal.toFixed(2)} | Cr 4000 Retainer Revenue: ${liveSchedule.amount.toFixed(2)} | Cr 2200 Output GST: ${liveSchedule.taxAmount.toFixed(2)}`,
        })
      );

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'invoicing.recurring_cycle_billed',
        targetType: 'invoice',
        targetId: invId,
        summary: `Executed Cycle #${nextCycleNumber} of ${liveSchedule.code}: generated ${invCode} (${grossTotal.toFixed(2)}) and journal ${jrnCode}.`,
        severity: 'info',
      });

      return invCode;
    }
  );
}

/**
 * Atomic Composite Workflow 8: Execute Inter-Warehouse / Bin Stock Transfer.
 */
export async function executeWarehouseTransfer(
  ctx: TenantSecurityContext,
  product: WorkspaceRecord,
  transferQty: number,
  targetWarehouseBin: string,
  existingRecords: WorkspaceRecord[] = []
): Promise<void> {
  return withTenantWriteGuard(
    ctx,
    product.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (product.module !== 'product') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Warehouse transfer requires a Product record.');
      }
      const liveProduct = existingRecords.find((r) => r.recordId === product.recordId) ?? product;
      const cleanBin = sanitizeString(targetWarehouseBin, 80);
      if (!cleanBin) {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Target warehouse / bin location is required.');
      }
      const fromBin = (liveProduct.category || 'WH-MAIN').trim();
      if (cleanBin.toLowerCase() === fromBin.toLowerCase()) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Product ${liveProduct.code} is already located in warehouse bin "${fromBin}".`
        );
      }
      if (
        !Number.isFinite(transferQty) ||
        transferQty <= 0 ||
        transferQty > liveProduct.quantity
      ) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Transfer quantity must be between 1 and available stock (${liveProduct.quantity}).`
        );
      }

      const batch = writeBatch(db);
      const today = new Date().toISOString().slice(0, 10);
      const movId = generateSafeId('mov');
      const movCode = `MOV-TRF-${Date.now().toString().slice(-5)}`;

      if (transferQty === liveProduct.quantity) {
        // Full bin relocation of entire lot
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', liveProduct.recordId), {
          category: cleanBin,
          subtitle: `Warehouse: ${cleanBin} · Batch ${liveProduct.referenceCode || 'LOT-2026'}`,
          updatedAt: serverTimestamp(),
        });
      } else {
        // Partial bin transfer: deduct from source bin and allocate to target bin while conserving total stock
        const remainingSourceQty = Math.round((liveProduct.quantity - transferQty) * 100) / 100;
        batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', liveProduct.recordId), {
          quantity: remainingSourceQty,
          balance: remainingSourceQty,
          status:
            remainingSourceQty <= 0
              ? 'Out of Stock'
              : remainingSourceQty <= liveProduct.minThreshold
              ? 'Low Stock'
              : 'Active',
          updatedAt: serverTimestamp(),
        });

        const existingTargetBinProduct = existingRecords.find(
          (r) =>
            r.module === 'product' &&
            r.recordId !== liveProduct.recordId &&
            r.title.trim().toLowerCase() === liveProduct.title.trim().toLowerCase() &&
            r.category.trim().toLowerCase() === cleanBin.toLowerCase()
        );

        if (existingTargetBinProduct) {
          const nextDestQty =
            Math.round((existingTargetBinProduct.quantity + transferQty) * 100) / 100;
          batch.update(
            doc(db, 'workspaces', ctx.workspaceId, 'records', existingTargetBinProduct.recordId),
            {
              quantity: nextDestQty,
              balance: nextDestQty,
              status:
                nextDestQty <= existingTargetBinProduct.minThreshold ? 'Low Stock' : 'Active',
              updatedAt: serverTimestamp(),
            }
          );
        } else {
          const destProdId = generateSafeId('prod');
          const binSuffix = cleanBin.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || 'BIN2';
          batch.set(
            doc(db, 'workspaces', ctx.workspaceId, 'records', destProdId),
            buildRecordPayload(ctx, destProdId, {
              module: 'product',
              code: `${liveProduct.code}-${binSuffix}`,
              title: liveProduct.title,
              subtitle: `Warehouse: ${cleanBin} · Batch ${liveProduct.referenceCode || 'LOT-2026'}`,
              status: transferQty <= liveProduct.minThreshold ? 'Low Stock' : 'Active',
              category: cleanBin,
              priority: liveProduct.priority,
              amount: liveProduct.amount,
              taxAmount: liveProduct.taxAmount,
              quantity: transferQty,
              minThreshold: liveProduct.minThreshold,
              balance: transferQty,
              partyName: liveProduct.partyName,
              partyEmail: liveProduct.partyEmail,
              referenceCode: liveProduct.referenceCode,
              dateIso: liveProduct.dateIso,
              notes: `Split bin stock transferred from ${fromBin} (${movCode}).`,
            })
          );
        }
      }

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', movId),
        buildRecordPayload(ctx, movId, {
          module: 'stock_movement',
          code: movCode,
          title: `Warehouse Bin Transfer — ${liveProduct.title}`,
          subtitle: `${fromBin} → ${cleanBin} (${transferQty} units)`,
          status: 'Transfer (WH)',
          category: `${fromBin} → ${cleanBin}`.slice(0, 80),
          priority: 'medium',
          amount: Math.round(transferQty * liveProduct.taxAmount * 100) / 100,
          taxAmount: liveProduct.taxAmount,
          quantity: transferQty,
          minThreshold: liveProduct.quantity,
          balance: liveProduct.quantity,
          partyName: ctx.actorName,
          partyEmail: ctx.actorEmail,
          referenceCode: liveProduct.code,
          dateIso: today,
          notes: `Transferred ${transferQty} units of ${liveProduct.code} from ${fromBin} to ${cleanBin}. Total on-hand stock unchanged (${liveProduct.quantity}).`,
        })
      );

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'inventory.warehouse_transfer',
        targetType: 'stock_movement',
        targetId: movId,
        summary: `Transferred ${transferQty}u of ${liveProduct.code} from ${fromBin} to ${cleanBin} (${movCode}).`,
        severity: 'info',
      });
    }
  );
}

/**
 * Seeds industry-tailored operational records across all Nexvora modules for the active business type.
 * Strictly idempotent: checks existing record codes to prevent duplicate records.
 */
export async function seedIndustryWorkspaceData(
  ctx: TenantSecurityContext,
  businessType: BusinessType,
  existingRecords: WorkspaceRecord[] = []
): Promise<number> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const v = getBusinessTypeConfig(businessType);
    const today = new Date().toISOString().slice(0, 10);
    const existingCodes = new Set(existingRecords.map((r) => r.code.toUpperCase()));

    const seedItems: CreateRecordInput[] = [
      // Customers
      {
        module: 'customer',
        code: 'CUST-1001',
        title: `${v.label} Flagship Client Alpha`,
        subtitle: v.terminology.customerEntity,
        status: 'Active',
        category: 'Enterprise Tier',
        priority: 'high',
        amount: 145000,
        taxAmount: 0,
        quantity: 4,
        minThreshold: 0,
        balance: 29500,
        partyName: 'Vikramaditya Rao',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'GST-29AAACA1001Z',
        dateIso: today,
        notes: `Primary ${v.terminology.customerEntity} account in ${v.label} vertical.`,
      },
      {
        module: 'customer',
        code: 'CUST-1002',
        title: `Horizon ${v.label} Partners`,
        subtitle: v.terminology.customerEntity,
        status: 'Active',
        category: 'Growth Tier',
        priority: 'medium',
        amount: 82000,
        taxAmount: 0,
        quantity: 2,
        minThreshold: 0,
        balance: 0,
        partyName: 'Meera Nair',
        partyEmail: 'meera@horizonpartners.in',
        referenceCode: 'GST-27AABCH2002Z',
        dateIso: today,
        notes: 'Settled all prior invoices on time.',
      },
      // CRM Leads
      {
        module: 'lead',
        code: 'LEAD-2001',
        title: `Q4 ${v.terminology.orderEntity} Expansion`,
        subtitle: 'Proposal / Quote Sent',
        status: 'Proposal Sent',
        category: 'Inbound Enterprise',
        priority: 'high',
        amount: 95000,
        taxAmount: 17100,
        quantity: 1,
        minThreshold: 75,
        balance: 0,
        partyName: 'Zenith Global Corp',
        partyEmail: 'procurement@zenithglobal.in',
        referenceCode: 'FOLLOWUP-3D',
        dateIso: today,
        notes: 'Technical and commercial evaluation completed.',
      },
      // Products & Inventory
      {
        module: 'product',
        code: 'SKU-3001',
        title: `${v.label} Core Offering Pack A`,
        subtitle: `Warehouse: WH-MAIN · Batch LOT-2026-A`,
        status: 'Active',
        category: 'WH-MAIN · Bin A1',
        priority: 'high',
        amount: 12500,
        taxAmount: 7200,
        quantity: 48,
        minThreshold: 12,
        balance: 48,
        partyName: 'Primary Supplier Ltd',
        partyEmail: 'supply@primaryvendor.in',
        referenceCode: 'LOT-2026-A',
        dateIso: '2027-06-30',
        notes: `FEFO Rotation Active. Unit Price: 12,500 | Unit Cost: 7,200.`,
      },
      {
        module: 'product',
        code: 'SKU-3002',
        title: `${v.label} Precision Unit B`,
        subtitle: `Warehouse: WH-MAIN · Batch LOT-2026-B`,
        status: 'Low Stock',
        category: 'WH-MAIN · Bin B4',
        priority: 'critical',
        amount: 4500,
        taxAmount: 2600,
        quantity: 6,
        minThreshold: 10,
        balance: 6,
        partyName: 'Apex Components India',
        partyEmail: 'orders@apexcomponents.in',
        referenceCode: 'LOT-2026-B',
        dateIso: '2027-03-15',
        notes: 'Below minimum reorder threshold (6 <= 10).',
      },
      // Quotation
      {
        module: 'quotation',
        code: 'QT-2026-101',
        title: `${v.terminology.orderEntity} Proposal — Flagship Client Alpha`,
        subtitle: '2 × SKU-3001 (@ 12,500 + 18% GST)',
        status: 'Sent',
        category: v.terminology.orderEntity,
        priority: 'high',
        amount: 25000,
        taxAmount: 4500,
        quantity: 2,
        minThreshold: 18,
        balance: 29500,
        partyName: 'Vikramaditya Rao',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'CUST-1001',
        dateIso: today,
        notes: 'Valid for 30 days. Ready for 1-click Order & Invoice conversion.',
      },
      // Sales Orders
      {
        module: 'sales_order',
        code: 'SO-2026-101',
        title: `${v.terminology.orderEntity} — Horizon ${v.label} Partners`,
        subtitle: '4 × SKU-3001 · Fulfilled & Invoiced',
        status: 'Delivered',
        category: v.terminology.orderEntity,
        priority: 'medium',
        amount: 50000,
        taxAmount: 9000,
        quantity: 4,
        minThreshold: 0,
        balance: 0,
        partyName: 'Meera Nair',
        partyEmail: 'meera@horizonpartners.in',
        referenceCode: 'INV-2026-101',
        dateIso: today,
        notes: 'Fulfilled and settled against INV-2026-101.',
      },
      {
        module: 'sales_order',
        code: 'SO-2026-102',
        title: `${v.terminology.orderEntity} — Flagship Client Alpha`,
        subtitle: '2 × SKU-3001 · Net 15 Terms',
        status: 'Confirmed',
        category: v.terminology.orderEntity,
        priority: 'high',
        amount: 25000,
        taxAmount: 4500,
        quantity: 2,
        minThreshold: 0,
        balance: 29500,
        partyName: 'Vikramaditya Rao',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'INV-2026-102',
        dateIso: today,
        notes: 'Linked to commercial tax invoice INV-2026-102.',
      },
      // Invoices
      {
        module: 'invoice',
        code: 'INV-2026-101',
        title: `Tax Invoice — Horizon ${v.label} Partners`,
        subtitle: '4 × SKU-3001 (Paid via NEFT)',
        status: 'Paid',
        category: 'GST Tax Invoice',
        priority: 'medium',
        amount: 50000,
        taxAmount: 9000,
        quantity: 4,
        minThreshold: 18,
        balance: 0,
        partyName: 'Meera Nair',
        partyEmail: 'meera@horizonpartners.in',
        referenceCode: 'SO-2026-101',
        dateIso: today,
        notes: 'Full payment settled and reconciled in General Ledger.',
      },
      {
        module: 'invoice',
        code: 'INV-2026-102',
        title: `Tax Invoice — Flagship Client Alpha`,
        subtitle: '2 × SKU-3001 (Net 15 Terms)',
        status: 'Sent',
        category: 'GST Tax Invoice',
        priority: 'high',
        amount: 25000,
        taxAmount: 4500,
        quantity: 2,
        minThreshold: 18,
        balance: 29500,
        partyName: 'Vikramaditya Rao',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'SO-2026-102',
        dateIso: today,
        notes: 'Awaiting settlement of 29,500 (inclusive of 18% GST).',
      },
      // Recurring Retainer Schedule
      {
        module: 'recurring_schedule',
        code: 'REC-2026-01',
        title: `Monthly ${v.label} Retainer — Flagship Client Alpha`,
        subtitle: 'Frequency: Monthly · Auto GST 18%',
        status: 'Active',
        category: 'Monthly',
        priority: 'medium',
        amount: 20000,
        taxAmount: 3600,
        quantity: 1,
        minThreshold: 18,
        balance: 23600,
        partyName: 'Vikramaditya Rao',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'CUST-1001',
        dateIso: today,
        notes: 'Idempotent monthly cycle schedule.',
      },
      // Vendor & Purchase Order
      {
        module: 'vendor',
        code: 'VND-5001',
        title: 'Apex Industrial & Supply Co.',
        subtitle: 'Preferred Tier-1 Vendor · Net 30',
        status: 'Preferred Partner',
        category: 'Primary Procurement',
        priority: 'high',
        amount: 64000,
        taxAmount: 0,
        quantity: 3,
        minThreshold: 5,
        balance: 21240,
        partyName: 'Suresh Menon',
        partyEmail: 'billing@apexsupply.in',
        referenceCode: '29AABCA5001R1Z5',
        dateIso: today,
        notes: 'Lead time 5 days. 3-Way Match enabled.',
      },
      {
        module: 'purchase_order',
        code: 'PO-2026-401',
        title: `Replenishment PO — ${v.label} Precision Unit B`,
        subtitle: '10 × SKU-3002 @ 2,600 + 18% GST',
        status: 'Confirmed',
        category: 'WH-MAIN',
        priority: 'high',
        amount: 26000,
        taxAmount: 4680,
        quantity: 10,
        minThreshold: 18,
        balance: 30680,
        partyName: 'Apex Industrial & Supply Co.',
        partyEmail: 'billing@apexsupply.in',
        referenceCode: 'SKU-3002',
        dateIso: today,
        notes: 'Ready for GRN intake and 3-way vendor bill matching.',
      },
      // Expense & Balanced Double-Entry Journals
      {
        module: 'expense',
        code: 'EXP-2026-01',
        title: `${v.terminology.workspaceUnit} Cloud & Facility Operations`,
        subtitle: 'Account 5200 · Operating Infrastructure',
        status: 'Paid & Settled',
        category: '5200 · Infrastructure',
        priority: 'medium',
        amount: 14000,
        taxAmount: 2520,
        quantity: 1,
        minThreshold: 18,
        balance: 0,
        partyName: 'InfraGrid Utilities',
        partyEmail: 'accounts@infragrid.in',
        referenceCode: 'UTR-99201842',
        dateIso: today,
        notes: 'Settled via Operating Bank with 18% Input GST credit.',
      },
      {
        module: 'journal_entry',
        code: 'JRN-2026-001',
        title: 'Settled Invoice Revenue — INV-2026-101',
        subtitle: 'Dr 1020 Operating Bank / Cr 4000 Sales Revenue + Cr 2200 Output GST',
        status: 'Posted',
        category: '1020 · 4000 · 2200',
        priority: 'matched',
        amount: 59000,
        taxAmount: 59000,
        quantity: 2,
        minThreshold: 100,
        balance: 0,
        partyName: 'Meera Nair',
        partyEmail: 'meera@horizonpartners.in',
        referenceCode: 'INV-2026-101',
        dateIso: today,
        notes: 'Dr 1020 Bank: 59,000.00 | Cr 4000 Revenue: 50,000.00 | Cr 2200 Output GST: 9,000.00',
      },
      {
        module: 'journal_entry',
        code: 'JRN-2026-002',
        title: 'Operating Expense Settlement — EXP-2026-01',
        subtitle: 'Dr 5200 Operating Expenses + Dr 1400 Input GST / Cr 1020 Operating Bank',
        status: 'Posted',
        category: '5200 · 1400 · 1020',
        priority: 'matched',
        amount: 16520,
        taxAmount: 16520,
        quantity: 2,
        minThreshold: 100,
        balance: 0,
        partyName: 'InfraGrid Utilities',
        partyEmail: 'accounts@infragrid.in',
        referenceCode: 'EXP-2026-01',
        dateIso: today,
        notes: 'Dr 5200 OPEX: 14,000.00 | Dr 1400 Input GST: 2,520.00 | Cr 1020 Bank: 16,520.00',
      },
      // Employees, Projects & Tasks
      {
        module: 'employee',
        code: 'EMP-101',
        title: 'Ananya Deshmukh',
        subtitle: `Lead — ${v.terminology.workspaceUnit}`,
        status: 'Active',
        category: v.terminology.workspaceUnit,
        priority: 'high',
        amount: 85000,
        taxAmount: 8500,
        quantity: 22,
        minThreshold: 98,
        balance: 18,
        partyName: 'Ananya Deshmukh',
        partyEmail: 'ananya@workspace.in',
        referenceCode: 'ROLE-MANAGER',
        dateIso: today,
        notes: 'Full-Time · Attendance 98% · 18 Leave Days Available.',
      },
      {
        module: 'project',
        code: 'PRJ-2026-01',
        title: `${v.terminology.operationsEntity} Modernization Rollout`,
        subtitle: 'Client: Flagship Client Alpha',
        status: 'Active',
        category: v.terminology.operationsEntity,
        priority: 'high',
        amount: 180000,
        taxAmount: 62000,
        quantity: 6,
        minThreshold: 68,
        balance: 118000,
        partyName: 'Ananya Deshmukh',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'CUST-1001',
        dateIso: today,
        notes: '68% milestone completion · Within allocated budget.',
      },
      {
        module: 'task',
        code: 'TSK-401',
        title: `Complete ${v.terminology.catalogEntity} Audit & QA Sign-Off`,
        subtitle: 'Project: PRJ-2026-01',
        status: 'In Progress',
        category: 'PRJ-2026-01',
        priority: 'high',
        amount: 12,
        taxAmount: 8,
        quantity: 1,
        minThreshold: 70,
        balance: 4,
        partyName: 'Ananya Deshmukh',
        partyEmail: 'ananya@workspace.in',
        referenceCode: 'PRJ-2026-01',
        dateIso: today,
        notes: 'Kanban sprint task linked to PRJ-2026-01.',
      },
      // Document Vault & Helpdesk Ticket
      {
        module: 'document',
        code: 'DOC-2026-01',
        title: `${v.label} Master Service & Compliance Charter.pdf`,
        subtitle: 'v2.0 · RBAC: Managers & Leadership',
        status: 'Verified v2',
        category: 'Compliance & Contracts',
        priority: 'high',
        amount: 420,
        taxAmount: 2,
        quantity: 1,
        minThreshold: 100,
        balance: 0,
        partyName: 'Vikramaditya Rao',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'CUST-1001',
        dateIso: today,
        notes: 'Linked to CUST-1001 · Multi-tenant isolated vault record.',
      },
      {
        module: 'support_ticket',
        code: 'TKT-2026-101',
        title: `Priority SLA Inquiry — ${v.terminology.orderEntity} Schedule`,
        subtitle: 'SLA Target: 12h (P1 High)',
        status: 'In Progress',
        category: 'Commercial SLA Support',
        priority: 'high',
        amount: 12,
        taxAmount: 2,
        quantity: 1,
        minThreshold: 90,
        balance: 0,
        partyName: 'Vikramaditya Rao',
        partyEmail: 'v.rao@alpha-enterprise.in',
        referenceCode: 'INV-2026-102',
        dateIso: today,
        notes: 'First response recorded within 2 hours. Assigned to Ananya Deshmukh.',
      },
      // Automation Rule
      {
        module: 'automation_rule',
        code: 'AUTO-STK-001',
        title: 'Low-Stock Reorder & Notification Escalation',
        subtitle: 'Trigger: stock <= minThreshold -> Action: Emit High-Priority Alert',
        status: 'Active',
        category: 'inventory -> notifications',
        priority: 'high',
        amount: 1,
        taxAmount: 0,
        quantity: 14,
        minThreshold: 10,
        balance: 0,
        partyName: 'System Automation Engine',
        partyEmail: '',
        referenceCode: 'SKU-3002',
        dateIso: today,
        notes: 'Automatically monitors SKU thresholds across tenant warehouses.',
      },
    ];

    const newSeedItems = seedItems.filter((item) => !existingCodes.has(item.code.toUpperCase()));
    if (newSeedItems.length > 0) {
      const batch = writeBatch(db);
      for (const item of newSeedItems) {
        const recordId = generateSafeId(item.module.slice(0, 4));
        const ref = doc(db, 'workspaces', ctx.workspaceId, 'records', recordId);
        batch.set(ref, buildRecordPayload(ctx, recordId, item));
      }

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }
    }

    const mfgCount = await seedManufacturingSampleData(ctx, businessType, existingRecords);
    const calCount = await seedCalendarAndActivitiesSampleData(ctx, businessType, existingRecords);
    const mktCount = await seedMarketingCampaignsSampleData(ctx, businessType, existingRecords);
    const ecmCount = await seedEcommerceSampleData(ctx, businessType, existingRecords);
    const astCount = await seedAssetsAndEquipmentSampleData(ctx, businessType, existingRecords);
    const totalSeeded =
      newSeedItems.length + mfgCount + calCount + mktCount + ecmCount + astCount;

    if (totalSeeded > 0) {
      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'workspace.industry_data_seeded',
        targetType: 'Workspace',
        targetId: ctx.workspaceId,
        summary: `Seeded ${totalSeeded} ${v.label} operational records across Calendar & Activities, Marketing & Campaigns, E-Commerce & Online Orders, CRM, Inventory, Manufacturing & BOMs, Assets & Equipment, Sales, Invoicing, Purchasing, Accounting, HR, Projects, Vault, and Helpdesk.`,
        severity: 'info',
      });
    }

    return totalSeeded;
  });
}

/**
 * Atomic Composite Workflow 9: Log Staff Attendance (Check-In/Out) and sync Employee Presence metrics.
 * Uses a true Firestore transaction and deterministic document ID (att_empId_YYYYMMDD) to prevent duplicate writes under concurrency.
 */
export async function createAttendanceRecord(
  ctx: TenantSecurityContext,
  employee: WorkspaceRecord,
  type: 'Present' | 'Absent' | 'Half Day' | 'Late',
  hours: number = 8,
  existingRecords: WorkspaceRecord[] = []
): Promise<string> {
  return withTenantWriteGuard(
    ctx,
    employee.workspaceId || ctx.workspaceId,
    'module:write',
    async () => {
      if (employee.module !== 'employee') {
        throw new NexvoraAppError('VALIDATION_ERROR', 'Attendance must be linked to a valid Employee record.');
      }

      if (employee.workspaceId && employee.workspaceId !== ctx.workspaceId) {
        throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cannot log attendance for employee in another workspace.');
      }

      const today = new Date().toISOString().slice(0, 10);
      const cleanEmpId = sanitizeString(employee.recordId, 80);
      const attId = `att_${cleanEmpId}_${today.replace(/-/g, '')}`;
      const attCode = `ATT-${employee.code.slice(-4)}-${today.replace(/-/g, '')}`;

      const targetWorkspaceId = ctx.workspaceId;
      const attRef = doc(db, 'workspaces', targetWorkspaceId, 'records', attId);
      const empRef = doc(db, 'workspaces', targetWorkspaceId, 'records', employee.recordId);

      try {
        await runTransaction(db, async (tx) => {
          const existingAtt = await tx.get(attRef);
          if (existingAtt.exists()) {
            throw new NexvoraAppError(
              'VALIDATION_ERROR',
              `Attendance for ${employee.title} has already been logged for today (${today}).`
            );
          }

          const empSnap = await tx.get(empRef);
          const liveEmpData = empSnap.exists() ? (empSnap.data() as WorkspaceRecord) : employee;

          if (liveEmpData.workspaceId && liveEmpData.workspaceId !== targetWorkspaceId) {
            throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Employee workspace mismatch during transaction.');
          }

          // 1. Create Attendance Record
          tx.set(
            attRef,
            buildRecordPayload(ctx, attId, {
              module: 'attendance',
              code: attCode,
              title: `Attendance: ${employee.title}`,
              subtitle: `${type} on ${today}`,
              status: type,
              category: employee.category || 'Staff',
              priority: type === 'Absent' ? 'high' : 'low',
              amount: hours, // Used for Worked Hours
              taxAmount: Math.max(0, hours - 8), // Used for Overtime
              quantity: 1, // Shift ID or multiplier
              minThreshold: 0,
              balance: 0,
              partyName: employee.title,
              partyEmail: employee.partyEmail,
              referenceCode: employee.recordId,
              dateIso: today,
              notes: `Logged manually via HR Attendance Roster.`,
            })
          );

          // 2. Increment Employee "Days Present" if Present/Late/Half
          if (type !== 'Absent') {
            const currentQty = typeof liveEmpData.quantity === 'number' ? liveEmpData.quantity : 0;
            const inc = type === 'Half Day' ? 0.5 : 1;
            tx.update(empRef, {
              quantity: currentQty + inc,
              updatedAt: serverTimestamp(),
            });
          }
        });
      } catch (error) {
        if (error instanceof NexvoraAppError) throw error;
        handleFirestoreError(error, OperationType.WRITE, `workspaces/${ctx.workspaceId}/records`);
      }

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'hr.attendance_logged',
        targetType: 'attendance',
        targetId: attId,
        summary: `Logged ${type} for ${employee.title} (${hours}h) on ${today}.`,
        severity: 'info',
      });

      return attId;
    }
  );
}

/**
 * Utility: Calculate period-over-period revenue metrics for business analytics.
 * Robust against month-end rollover bugs and calendar date timezone offsets.
 */
export function calculateRevenueComparison(records: WorkspaceRecord[], targetWorkspaceId?: string) {
  const filtered = targetWorkspaceId ? records.filter(r => r.workspaceId === targetWorkspaceId) : records;
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  
  const lastMonth = currentMonth === 0 ? 11 : currentMonth - 1;
  const lastMonthYear = currentMonth === 0 ? currentYear - 1 : currentYear;

  let currentMonthRevenue = 0;
  let lastMonthRevenue = 0;

  filtered.forEach(r => {
    if (r.module === 'invoice' && r.status === 'Paid' && r.dateIso) {
      const match = r.dateIso.match(/^(\d{4})-(\d{2})/);
      if (match) {
        const recYear = parseInt(match[1], 10);
        const recMonth = parseInt(match[2], 10) - 1;
        const amt = (r.amount || 0) + (r.taxAmount || 0);
        
        if (recMonth === currentMonth && recYear === currentYear) {
          currentMonthRevenue += amt;
        } else if (recMonth === lastMonth && recYear === lastMonthYear) {
          lastMonthRevenue += amt;
        }
      }
    }
  });

  const diff = currentMonthRevenue - lastMonthRevenue;
  const pctChange = lastMonthRevenue > 0 
    ? Math.round((diff / lastMonthRevenue) * 100) 
    : (currentMonthRevenue > 0 ? 100 : 0);

  return {
    currentMonthRevenue,
    lastMonthRevenue,
    diff,
    pctChange
  };
}

export interface LocalUnbilledPurchaseInput {
  itemName: string; // e.g. 'Fresh Tomato (Tamatar)', 'Potatoes (Aloo)'
  quantity: number; // e.g. 1.0 (kg)
  unit: string; // 'kg', 'g', 'pcs', 'crates', 'litre'
  totalCashPaid: number; // e.g. 30 (₹)
  vendorOrSource: string; // e.g. 'Local Thela / Sabzi Mandi'
  purchaseDateIso?: string;
  notes?: string;
  mandiBenchmarkRate?: number; // Market/baseline reference rate (e.g. ₹35/kg)
  weighScaleVerified?: boolean; // Weighed on digital scale
  verifiedByStaff?: string; // Name of receiving storekeeper / chef
}

/**
 * Handles unbilled, raw cash purchases from local thela / street vendors / mandi.
 * Includes automated anti-fraud price-variance and quantity tampering guards.
 * Automatically credits Raw Material Inventory and debits Cash in Hand ledger.
 */
export async function recordLocalUnbilledPurchase(
  ctx: TenantSecurityContext,
  input: LocalUnbilledPurchaseInput,
  records: WorkspaceRecord[]
): Promise<{ 
  productRecordId: string; 
  movementRecordId: string; 
  expenseRecordId: string; 
  isPriceInflated: boolean; 
  priceVariancePct: number;
  isQuantityUnverified: boolean;
}> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    await assertLiveActorMembership(ctx, ctx.workspaceId);
    const today = input.purchaseDateIso || new Date().toISOString().slice(0, 10);
    const sanitizedItem = sanitizeString(input.itemName, 80);
    const cleanQty = Math.max(0.01, Number(input.quantity) || 1);
    const cleanCash = Math.max(0, Number(input.totalCashPaid) || 0);
    const sanitizedVendor = sanitizeString(input.vendorOrSource || 'Local Thela / Mandi', 80);
    const unitPrice = Math.round((cleanCash / cleanQty) * 100) / 100;

    const batch = writeBatch(db);

    // 1. Check if product already exists in records, else create it
    const existingProduct = records.find(
      (r) => r.module === 'product' && r.title.toLowerCase().trim() === sanitizedItem.toLowerCase().trim()
    );

    // Anti-Tampering Check: Compare entered rate against Mandi benchmark or historical rate
    const benchmarkRate = (Number(input.mandiBenchmarkRate) > 0)
      ? Number(input.mandiBenchmarkRate)
      : (existingProduct && typeof existingProduct.amount === 'number' && existingProduct.amount > 0 ? existingProduct.amount : 0);
    
    const isPriceInflated = benchmarkRate > 0 && unitPrice > benchmarkRate * 1.15;
    const priceVariancePct = benchmarkRate > 0 ? Math.round(((unitPrice - benchmarkRate) / benchmarkRate) * 100) : 0;
    const isQuantityUnverified = !input.weighScaleVerified;

    let productRecordId = existingProduct ? existingProduct.recordId : generateSafeId('prod');
    const prevQty = existingProduct ? (existingProduct.quantity || 0) : 0;
    const nextQty = prevQty + cleanQty;

    // Moving average cost calculation
    const currentAssetVal = existingProduct ? (prevQty * (existingProduct.amount || unitPrice)) : 0;
    const blendedRate = nextQty > 0 ? Math.round(((currentAssetVal + cleanCash) / nextQty) * 100) / 100 : unitPrice;

    if (existingProduct) {
      const prodRef = doc(db, 'workspaces', ctx.workspaceId, 'records', existingProduct.recordId);
      batch.update(prodRef, {
        quantity: nextQty,
        amount: blendedRate,
        updatedAt: serverTimestamp(),
      });
    } else {
      const prodRef = doc(db, 'workspaces', ctx.workspaceId, 'records', productRecordId);
      const newProd = buildRecordPayload(ctx, productRecordId, {
        module: 'product',
        code: `RAW-${Date.now().toString().slice(-5)}`,
        title: sanitizedItem,
        subtitle: `Raw Material / Goods · Unit: ${input.unit || 'kg'}`,
        status: 'In Stock',
        category: 'Raw Materials',
        priority: 'medium',
        quantity: nextQty,
        minThreshold: 1,
        amount: unitPrice,
        taxAmount: 0,
        balance: 0,
        dateIso: today,
        notes: `Created via Direct Unbilled Cash Purchase (${sanitizedVendor})`,
      });
      batch.set(prodRef, newProd);
    }

    const flags: string[] = [];
    if (isPriceInflated) {
      flags.push(`[PRICE_INFLATION_ALERT: Rate ₹${unitPrice}/${input.unit || 'kg'} is +${priceVariancePct}% above benchmark ₹${benchmarkRate}]`);
    }
    if (isQuantityUnverified) {
      flags.push(`[UNVERIFIED_QUANTITY: Purchaser reported ${cleanQty} ${input.unit || 'kg'} without digital weigh scale confirmation]`);
    } else {
      flags.push(`[WEIGH_SCALE_VERIFIED: Confirmed by ${input.verifiedByStaff || 'Storekeeper'}]`);
    }

    // 2. Create Stock Inward Movement Record
    const movementRecordId = generateSafeId('stk_mov');
    const movRef = doc(db, 'workspaces', ctx.workspaceId, 'records', movementRecordId);
    const movementRecord = buildRecordPayload(ctx, movementRecordId, {
      module: 'stock_movement',
      code: `MOV-IN-${Date.now().toString().slice(-5)}`,
      title: `Stock In: ${cleanQty} ${input.unit || 'kg'} of ${sanitizedItem}`,
      subtitle: `Sourced from ${sanitizedVendor} (Rate: ₹${unitPrice}/${input.unit || 'kg'})`,
      status: isPriceInflated ? 'Flagged (Price Variance)' : isQuantityUnverified ? 'Pending Audit' : 'Completed',
      category: 'Inward Movement',
      priority: isPriceInflated ? 'high' : 'medium',
      quantity: cleanQty,
      amount: cleanCash,
      taxAmount: 0,
      balance: 0,
      partyName: sanitizedVendor,
      dateIso: today,
      notes: `${flags.join(' ')} Unbilled local cash purchase. Added +${cleanQty} ${input.unit || 'kg'} to Inventory.`,
    });
    batch.set(movRef, movementRecord);

    // 3. Create Cash Outflow / Expense Record
    const expenseRecordId = generateSafeId('exp');
    const expRef = doc(db, 'workspaces', ctx.workspaceId, 'records', expenseRecordId);
    const expenseRecord = buildRecordPayload(ctx, expenseRecordId, {
      module: 'expense',
      code: `EXP-CASH-${Date.now().toString().slice(-5)}`,
      title: `Cash Purchase: ${sanitizedItem} (${cleanQty} ${input.unit || 'kg'})`,
      subtitle: `Paid in Cash to ${sanitizedVendor} @ ₹${unitPrice}/${input.unit || 'kg'}`,
      status: isPriceInflated ? 'Under Review' : 'Paid',
      category: 'Raw Materials / Inventory Sourcing',
      priority: isPriceInflated ? 'high' : 'medium',
      amount: cleanCash,
      taxAmount: 0,
      quantity: 1,
      partyName: sanitizedVendor,
      dateIso: today,
      notes: `Direct cash payment disbursed from Cash in Hand / Gulla. ${flags.join(' ')} ${input.notes || ''}`.trim(),
    });
    batch.set(expRef, expenseRecord);

    await batch.commit();

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: isPriceInflated ? 'PURCHASE_PRICE_VARIANCE_FLAGGED' : 'LOCAL_UNBILLED_PURCHASE_RECORDED',
      targetType: 'stock_movement',
      targetId: movementRecordId,
      summary: isPriceInflated 
        ? `⚠️ SUSPICIOUS PRICE VARIANCE: ${cleanQty} ${input.unit} "${sanitizedItem}" purchased @ ₹${unitPrice}/${input.unit} (+${priceVariancePct}% vs baseline ₹${benchmarkRate}). Flagged for Owner Audit.`
        : `Recorded unbilled cash purchase of ${cleanQty} ${input.unit || 'kg'} "${sanitizedItem}" for ₹${cleanCash} from ${sanitizedVendor}. Stock updated: +${cleanQty}.`,
      severity: isPriceInflated ? 'warning' : 'info',
    });

    return { 
      productRecordId, 
      movementRecordId, 
      expenseRecordId, 
      isPriceInflated, 
      priceVariancePct,
      isQuantityUnverified
    };
  });
}

