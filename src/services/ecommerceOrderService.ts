import { getBusinessTypeConfig } from '../config/businessTypes.ts';
import { db, doc, getDoc, serverTimestamp, writeBatch } from '../lib/firebase.ts';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors.ts';
import { generateSafeId, withTenantWriteGuard } from '../security/primitives.ts';
import type {
  BusinessType,
  OnlineOrderLineItem,
  OnlineOrderStatus,
  OnlineOrderStructuredPayload,
  OnlinePaymentMethodSim,
  OnlinePaymentSettlementStatus,
  ShippingDeliveryMode,
  StorefrontListingStatus,
  StorefrontListingStructuredPayload,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../types/domain.ts';
import { writeAuditLog } from './workspaceService.ts';

export const STOREFRONT_STATUS_LIST: StorefrontListingStatus[] = [
  'Published',
  'Featured',
  'Promo Active',
  'Low Stock',
  'Out of Stock',
  'Hidden / Draft',
];

export const ONLINE_ORDER_STATUS_LIST: OnlineOrderStatus[] = [
  'Pending Confirmation',
  'Confirmed',
  'Packed',
  'Shipped / Dispatched',
  'Out for Delivery',
  'Delivered',
  'Cancelled / Returned',
];

export const ONLINE_PAYMENT_METHOD_LIST: OnlinePaymentMethodSim[] = [
  'Invoice Net-15 (B2B)',
  'Bank Transfer / NEFT Sim',
  'Pay on Delivery (COD)',
  'Corporate Account Credit',
];

export const SHIPPING_DELIVERY_MODE_LIST: ShippingDeliveryMode[] = [
  'Standard Courier (3-5 Days)',
  'Express Air / Priority (24-48h)',
  'Hyperlocal / Same-Day Dispatch',
  'Store / Plant Pickup',
  'Digital / Cloud Provisioning',
];

function todayDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function offsetDateIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function serializeStorefrontListingPayload(
  payload: StorefrontListingStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseStorefrontListingPayload(
  record: WorkspaceRecord,
  allRecords?: WorkspaceRecord[]
): StorefrontListingStructuredPayload {
  let parsed: Partial<StorefrontListingStructuredPayload> = {};
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      parsed = JSON.parse(record.notes) as Partial<StorefrontListingStructuredPayload>;
    }
  } catch {
    parsed = {};
  }

  const linkedProductCode = parsed.linkedProductCode || record.referenceCode || record.code;
  const linkedProduct = allRecords?.find(
    (r) =>
      r.module === 'product' &&
      ((parsed.linkedProductRecordId && r.recordId === parsed.linkedProductRecordId) ||
        r.code.toLowerCase() === linkedProductCode.toLowerCase())
  );

  const basePrice =
    typeof parsed.basePrice === 'number' && parsed.basePrice > 0
      ? parsed.basePrice
      : record.balance > 0
      ? record.balance
      : record.amount;
  const discountPct =
    typeof parsed.discountPct === 'number'
      ? Math.max(0, Math.min(80, parsed.discountPct))
      : 0;
  const finalStorefrontPrice =
    typeof parsed.finalStorefrontPrice === 'number' && parsed.finalStorefrontPrice > 0
      ? parsed.finalStorefrontPrice
      : Math.round(basePrice * (1 - discountPct / 100) * 100) / 100;

  const availableStock = linkedProduct
    ? linkedProduct.quantity
    : typeof parsed.availableStock === 'number'
    ? parsed.availableStock
    : record.quantity;

  return {
    linkedProductRecordId:
      parsed.linkedProductRecordId || linkedProduct?.recordId || '',
    linkedProductCode: linkedProduct?.code || linkedProductCode,
    linkedProductTitle:
      parsed.linkedProductTitle || linkedProduct?.title || record.title,
    storefrontCategory:
      parsed.storefrontCategory || record.category || 'Featured Catalog',
    basePrice,
    discountPct,
    discountCode: parsed.discountCode || '',
    finalStorefrontPrice,
    taxRatePct: typeof parsed.taxRatePct === 'number' ? parsed.taxRatePct : 18,
    availableStock,
    minOrderQty: Math.max(1, Number(parsed.minOrderQty) || record.minThreshold || 1),
    shippingMode:
      (parsed.shippingMode as ShippingDeliveryMode) || 'Standard Courier (3-5 Days)',
    estimatedDeliveryDays:
      typeof parsed.estimatedDeliveryDays === 'number'
        ? parsed.estimatedDeliveryDays
        : 3,
    isFeatured: Boolean(parsed.isFeatured || record.status === 'Featured'),
    shortHighlight: parsed.shortHighlight || record.subtitle || '',
    merchandisingNotes: parsed.merchandisingNotes || '',
  };
}

export function serializeOnlineOrderPayload(
  payload: OnlineOrderStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseOnlineOrderPayload(
  record: WorkspaceRecord
): OnlineOrderStructuredPayload {
  let parsed: Partial<OnlineOrderStructuredPayload> = {};
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      parsed = JSON.parse(record.notes) as Partial<OnlineOrderStructuredPayload>;
    }
  } catch {
    parsed = {};
  }

  const taxableAmount =
    typeof parsed.taxableAmount === 'number' ? parsed.taxableAmount : record.amount;
  const taxAmount =
    typeof parsed.taxAmount === 'number' ? parsed.taxAmount : record.taxAmount;
  const grandTotal =
    typeof parsed.grandTotal === 'number'
      ? parsed.grandTotal
      : Math.round((taxableAmount + taxAmount) * 100) / 100;

  return {
    customerRecordId: parsed.customerRecordId || '',
    customerCode: parsed.customerCode || record.referenceCode || 'CUS-ONLINE',
    customerName: parsed.customerName || record.partyName || 'Online Customer',
    customerEmail: parsed.customerEmail || record.partyEmail || '',
    customerPhone: parsed.customerPhone || '',
    shippingAddress: parsed.shippingAddress || 'Primary Registered Delivery Address',
    shippingCityPin: parsed.shippingCityPin || 'Bengaluru · 560001',
    deliveryMode:
      (parsed.deliveryMode as ShippingDeliveryMode) || 'Standard Courier (3-5 Days)',
    carrierName: parsed.carrierName || 'BlueDart / Delhivery B2B',
    trackingNumber: parsed.trackingNumber || '',
    estimatedDeliveryDateIso:
      parsed.estimatedDeliveryDateIso || record.dateIso || todayDateIso(),
    deliveredAtIso: parsed.deliveredAtIso || '',
    paymentMethodSim:
      (parsed.paymentMethodSim as OnlinePaymentMethodSim) || 'Invoice Net-15 (B2B)',
    paymentSettlementStatus:
      (parsed.paymentSettlementStatus as OnlinePaymentSettlementStatus) ||
      (record.balance <= 0 ? 'Settled & Reconciled' : 'Pending Settlement'),
    promoCodeApplied: parsed.promoCodeApplied || '',
    subtotalBeforeDiscount:
      typeof parsed.subtotalBeforeDiscount === 'number'
        ? parsed.subtotalBeforeDiscount
        : taxableAmount,
    discountAmount:
      typeof parsed.discountAmount === 'number' ? parsed.discountAmount : 0,
    shippingFee: typeof parsed.shippingFee === 'number' ? parsed.shippingFee : 0,
    taxableAmount,
    taxAmount,
    grandTotal,
    items: Array.isArray(parsed.items) ? parsed.items : [],
    linkedSalesOrderCode: parsed.linkedSalesOrderCode || '',
    linkedInvoiceCode: parsed.linkedInvoiceCode || '',
    linkedJournalCode: parsed.linkedJournalCode || '',
    stockReservedOrDeducted:
      typeof parsed.stockReservedOrDeducted === 'boolean'
        ? parsed.stockReservedOrDeducted
        : true,
    orderNotes: parsed.orderNotes || '',
  };
}

export interface EcommerceAnalyticsSummary {
  totalStorefrontListings: number;
  publishedListingsCount: number;
  activePromoListingsCount: number;
  outOfStockListingsCount: number;
  totalOnlineOrders: number;
  pendingConfirmationCount: number;
  inFulfillmentOrTransitCount: number;
  deliveredOrdersCount: number;
  cancelledOrdersCount: number;
  grossOnlineGmv: number;
  settledOnlineRevenue: number;
  pendingOnlineReceivables: number;
  totalDiscountsGranted: number;
  averageOrderValue: number;
  categoryBreakdown: {
    category: string;
    ordersCount: number;
    unitsSold: number;
    revenue: number;
  }[];
}

export function evaluateEcommerceAnalytics(
  records: WorkspaceRecord[]
): EcommerceAnalyticsSummary {
  const listings = records.filter((r) => r.module === 'storefront_listing');
  const onlineOrders = records.filter((r) => r.module === 'online_order');

  let publishedListingsCount = 0;
  let activePromoListingsCount = 0;
  let outOfStockListingsCount = 0;

  for (const lst of listings) {
    const meta = parseStorefrontListingPayload(lst, records);
    if (lst.status !== 'Hidden / Draft') {
      publishedListingsCount += 1;
    }
    if (meta.discountPct > 0 || lst.status === 'Promo Active') {
      activePromoListingsCount += 1;
    }
    if (meta.availableStock <= 0 || lst.status === 'Out of Stock') {
      outOfStockListingsCount += 1;
    }
  }

  let pendingConfirmationCount = 0;
  let inFulfillmentOrTransitCount = 0;
  let deliveredOrdersCount = 0;
  let cancelledOrdersCount = 0;
  let grossOnlineGmv = 0;
  let settledOnlineRevenue = 0;
  let pendingOnlineReceivables = 0;
  let totalDiscountsGranted = 0;

  const categoryMap = new Map<
    string,
    { ordersCount: number; unitsSold: number; revenue: number }
  >();

  for (const ord of onlineOrders) {
    const meta = parseOnlineOrderPayload(ord);
    const isCancelled = ord.status === 'Cancelled / Returned';

    if (ord.status === 'Pending Confirmation') {
      pendingConfirmationCount += 1;
    } else if (
      ord.status === 'Confirmed' ||
      ord.status === 'Packed' ||
      ord.status === 'Shipped / Dispatched' ||
      ord.status === 'Out for Delivery'
    ) {
      inFulfillmentOrTransitCount += 1;
    } else if (ord.status === 'Delivered') {
      deliveredOrdersCount += 1;
    } else if (isCancelled) {
      cancelledOrdersCount += 1;
    }

    if (!isCancelled) {
      grossOnlineGmv += meta.grandTotal;
      totalDiscountsGranted += meta.discountAmount;

      if (meta.paymentSettlementStatus === 'Settled & Reconciled' || ord.balance <= 0) {
        settledOnlineRevenue += meta.grandTotal;
      } else {
        pendingOnlineReceivables += ord.balance > 0 ? ord.balance : meta.grandTotal;
      }

      const catKey = ord.category || 'Storefront General';
      const curr = categoryMap.get(catKey) || {
        ordersCount: 0,
        unitsSold: 0,
        revenue: 0,
      };
      curr.ordersCount += 1;
      curr.unitsSold += ord.quantity;
      curr.revenue += meta.grandTotal;
      categoryMap.set(catKey, curr);
    }
  }

  const activeValidOrdersCount = Math.max(
    0,
    onlineOrders.length - cancelledOrdersCount
  );
  const averageOrderValue =
    activeValidOrdersCount > 0
      ? Math.round((grossOnlineGmv / activeValidOrdersCount) * 100) / 100
      : 0;

  const categoryBreakdown = Array.from(categoryMap.entries())
    .map(([category, stats]) => ({
      category,
      ordersCount: stats.ordersCount,
      unitsSold: stats.unitsSold,
      revenue: Math.round(stats.revenue * 100) / 100,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  return {
    totalStorefrontListings: listings.length,
    publishedListingsCount,
    activePromoListingsCount,
    outOfStockListingsCount,
    totalOnlineOrders: onlineOrders.length,
    pendingConfirmationCount,
    inFulfillmentOrTransitCount,
    deliveredOrdersCount,
    cancelledOrdersCount,
    grossOnlineGmv: Math.round(grossOnlineGmv * 100) / 100,
    settledOnlineRevenue: Math.round(settledOnlineRevenue * 100) / 100,
    pendingOnlineReceivables: Math.round(pendingOnlineReceivables * 100) / 100,
    totalDiscountsGranted: Math.round(totalDiscountsGranted * 100) / 100,
    averageOrderValue,
    categoryBreakdown,
  };
}

export interface UpsertStorefrontListingInput {
  existingListingRecord?: WorkspaceRecord;
  productRecordId: string;
  title: string;
  storefrontCategory: string;
  basePrice: number;
  discountPct: number;
  discountCode: string;
  taxRatePct: number;
  minOrderQty: number;
  shippingMode: ShippingDeliveryMode;
  estimatedDeliveryDays: number;
  status: StorefrontListingStatus;
  shortHighlight: string;
  merchandisingNotes: string;
}

export async function upsertStorefrontListing(
  ctx: TenantSecurityContext,
  input: UpsertStorefrontListingInput,
  existingRecords: WorkspaceRecord[]
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (
      input.existingListingRecord?.workspaceId &&
      input.existingListingRecord.workspaceId !== ctx.workspaceId
    ) {
      throw new NexvoraAppError(
        'TENANT_ISOLATION_VIOLATION',
        'Cross-tenant storefront listing update denied.'
      );
    }
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Storefront item title is required.');
    }
    if (Number(input.basePrice) < 0 || Number(input.discountPct) < 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Storefront base price and discount percentage cannot be negative.'
      );
    }
    const basePrice = Math.max(0, Number(input.basePrice) || 0);
    const discountPct = Math.max(0, Math.min(80, Number(input.discountPct) || 0));
    const finalStorefrontPrice =
      Math.round(basePrice * (1 - discountPct / 100) * 100) / 100;
    const taxRatePct = Math.max(0, Math.min(28, Number(input.taxRatePct) || 18));
    const taxAmount = Math.round(finalStorefrontPrice * (taxRatePct / 100) * 100) / 100;

    const linkedProduct = existingRecords.find(
      (r) => r.module === 'product' && r.recordId === input.productRecordId
    );

    const availableStock = linkedProduct ? linkedProduct.quantity : 25;
    const linkedProductCode = linkedProduct?.code || 'SKU-DIRECT';

    const structured: StorefrontListingStructuredPayload = {
      linkedProductRecordId: linkedProduct?.recordId || '',
      linkedProductCode,
      linkedProductTitle: linkedProduct?.title || cleanTitle,
      storefrontCategory: input.storefrontCategory.trim() || 'Featured Catalog',
      basePrice,
      discountPct,
      discountCode: input.discountCode.trim().toUpperCase(),
      finalStorefrontPrice,
      taxRatePct,
      availableStock,
      minOrderQty: Math.max(1, Number(input.minOrderQty) || 1),
      shippingMode: input.shippingMode,
      estimatedDeliveryDays: Math.max(0, Number(input.estimatedDeliveryDays) || 3),
      isFeatured: input.status === 'Featured',
      shortHighlight: input.shortHighlight.trim(),
      merchandisingNotes: input.merchandisingNotes.trim(),
    };

    const batch = writeBatch(db);
    const recordId =
      input.existingListingRecord?.recordId || generateSafeId('stf');
    const code =
      input.existingListingRecord?.code ||
      `STF-${String(
        existingRecords.filter((r) => r.module === 'storefront_listing').length + 101
      )}`;

    const listingRef = doc(db, 'workspaces', ctx.workspaceId, 'records', recordId);
    const subtitleText =
      discountPct > 0
        ? `${discountPct}% OFF${structured.discountCode ? ` (${structured.discountCode})` : ''} · ${input.shippingMode}`
        : `${input.shortHighlight.trim() || input.shippingMode}`;

    if (input.existingListingRecord) {
      batch.update(listingRef, {
        title: cleanTitle.slice(0, 160),
        subtitle: subtitleText.slice(0, 160),
        status: input.status,
        category: structured.storefrontCategory.slice(0, 80),
        amount: finalStorefrontPrice,
        taxAmount,
        quantity: availableStock,
        minThreshold: structured.minOrderQty,
        balance: basePrice,
        referenceCode: linkedProductCode.slice(0, 80),
        notes: serializeStorefrontListingPayload(structured),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(listingRef, {
        recordId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'storefront_listing',
        code,
        title: cleanTitle.slice(0, 160),
        subtitle: subtitleText.slice(0, 160),
        status: input.status,
        category: structured.storefrontCategory.slice(0, 80),
        priority: discountPct > 0 ? 'high' : 'medium',
        amount: finalStorefrontPrice,
        taxAmount,
        quantity: availableStock,
        minThreshold: structured.minOrderQty,
        balance: basePrice,
        partyName: structured.discountCode || 'Storefront Catalog',
        partyEmail: '',
        referenceCode: linkedProductCode.slice(0, 80),
        dateIso: todayDateIso(),
        notes: serializeStorefrontListingPayload(structured),
        createdAt: serverTimestamp(),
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
      action: input.existingListingRecord
        ? 'ecommerce.listing.updated'
        : 'ecommerce.listing.created',
      targetType: 'storefront_listing',
      targetId: recordId,
      summary: `${input.existingListingRecord ? 'Updated' : 'Published'} storefront listing ${code} (${cleanTitle}) at ${finalStorefrontPrice} (${discountPct}% discount).`,
      severity: 'info',
    });

    return code;
  });
}

export interface CreateOnlineOrderInput {
  listingOrProductRecordId: string;
  orderQty: number;
  customerRecordId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCityPin: string;
  deliveryMode: ShippingDeliveryMode;
  carrierName: string;
  paymentMethodSim: OnlinePaymentMethodSim;
  settleImmediately: boolean;
  promoCodeInput: string;
  extraDiscountPct: number;
  shippingFee: number;
  orderNotes: string;
}

export async function createOnlineOrderWithIntegratedErpSync(
  ctx: TenantSecurityContext,
  input: CreateOnlineOrderInput,
  existingRecords: WorkspaceRecord[]
): Promise<{
  onlineOrderCode: string;
  salesOrderCode: string;
  invoiceCode: string;
}> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (!Number.isFinite(input.orderQty) || Number(input.orderQty) <= 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Online order quantity must be greater than zero.'
      );
    }
    if (Number(input.shippingFee) < 0 || Number(input.extraDiscountPct) < 0) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Shipping fee and discount percentage cannot be negative.'
      );
    }
    const qty = Math.max(1, Math.round(Number(input.orderQty)));

    // Resolve either Storefront Listing or Product record
    const listingRec = existingRecords.find(
      (r) =>
        r.module === 'storefront_listing' &&
        r.recordId === input.listingOrProductRecordId
    );
    const listingMeta = listingRec
      ? parseStorefrontListingPayload(listingRec, existingRecords)
      : null;

    const productRec = existingRecords.find(
      (r) =>
        r.module === 'product' &&
        (r.recordId === input.listingOrProductRecordId ||
          (listingMeta &&
            (r.recordId === listingMeta.linkedProductRecordId ||
              r.code.toLowerCase() === listingMeta.linkedProductCode.toLowerCase())))
    );

    if (!listingRec && !productRec) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Please select a valid Storefront Listing or Inventory SKU.'
      );
    }

    let liveProductQty = productRec ? productRec.quantity : 0;
    if (productRec) {
      const freshProdSnap = await getDoc(
        doc(db, 'workspaces', ctx.workspaceId, 'records', productRec.recordId)
      );
      if (freshProdSnap.exists()) {
        liveProductQty = Number(
          (freshProdSnap.data() as WorkspaceRecord).quantity ?? productRec.quantity
        );
      }
      if (liveProductQty < qty) {
        throw new NexvoraAppError(
          'VALIDATION_ERROR',
          `Insufficient stock for ${productRec.code} (${productRec.title}): requested ${qty}, available ${liveProductQty}.`
        );
      }
    }

    const baseUnitPrice = listingMeta
      ? listingMeta.basePrice
      : productRec?.amount || 1000;
    const listingDiscountPct = listingMeta ? listingMeta.discountPct : 0;
    const effectiveDiscountPct = Math.max(
      0,
      Math.min(80, Math.max(listingDiscountPct, Number(input.extraDiscountPct) || 0))
    );

    const subtotalBeforeDiscount = Math.round(baseUnitPrice * qty * 100) / 100;
    const discountAmount =
      Math.round(subtotalBeforeDiscount * (effectiveDiscountPct / 100) * 100) / 100;
    const shippingFee = Math.max(0, Number(input.shippingFee) || 0);
    const taxableAmount =
      Math.round((subtotalBeforeDiscount - discountAmount + shippingFee) * 100) / 100;
    const taxRatePct = listingMeta ? listingMeta.taxRatePct : 18;
    const taxAmount = Math.round(taxableAmount * (taxRatePct / 100) * 100) / 100;
    const grandTotal = Math.round((taxableAmount + taxAmount) * 100) / 100;

    // Resolve or link CRM customer without duplicating
    const existingCustomer = existingRecords.find(
      (r) =>
        r.module === 'customer' &&
        ((input.customerRecordId && r.recordId === input.customerRecordId) ||
          (input.customerEmail &&
            r.partyEmail.toLowerCase() === input.customerEmail.trim().toLowerCase()) ||
          (input.customerName &&
            r.title.toLowerCase() === input.customerName.trim().toLowerCase()))
    );

    const customerName =
      existingCustomer?.title || input.customerName.trim() || 'Online Store Buyer';
    const customerEmail =
      existingCustomer?.partyEmail || input.customerEmail.trim() || 'buyer@customer.in';
    let customerCode = existingCustomer?.code || '';
    let customerRecordId = existingCustomer?.recordId || '';

    const batch = writeBatch(db);
    const today = todayDateIso();

    if (!existingCustomer) {
      customerRecordId = generateSafeId('cust');
      customerCode = `CUS-WEB-${String(
        existingRecords.filter((r) => r.module === 'customer').length + 101
      )}`;
      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', customerRecordId), {
        recordId: customerRecordId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'customer',
        code: customerCode,
        title: customerName.slice(0, 160),
        subtitle: `Online Storefront Buyer · ${input.shippingCityPin.trim() || 'India'}`.slice(
          0,
          160
        ),
        status: 'Active',
        category: 'E-Commerce / Online',
        priority: 'medium',
        amount: grandTotal,
        taxAmount: 0,
        quantity: 1,
        minThreshold: 0,
        balance: input.settleImmediately ? 0 : grandTotal,
        partyName: customerName.slice(0, 120),
        partyEmail: customerEmail.slice(0, 254),
        referenceCode: 'STOREFRONT',
        dateIso: today,
        notes: `Created automatically from Online Storefront checkout. Address: ${input.shippingAddress.trim()}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      // Update existing customer LTV & balance in place
      const freshCustSnap = await getDoc(
        doc(db, 'workspaces', ctx.workspaceId, 'records', existingCustomer.recordId)
      );
      const currentCustAmount = freshCustSnap.exists()
        ? Number((freshCustSnap.data() as WorkspaceRecord).amount ?? existingCustomer.amount)
        : existingCustomer.amount;
      const currentCustBalance = freshCustSnap.exists()
        ? Number((freshCustSnap.data() as WorkspaceRecord).balance ?? existingCustomer.balance)
        : existingCustomer.balance;

      batch.update(
        doc(db, 'workspaces', ctx.workspaceId, 'records', existingCustomer.recordId),
        {
          amount: Math.round((currentCustAmount + grandTotal) * 100) / 100,
          balance: input.settleImmediately
            ? currentCustBalance
            : Math.round((currentCustBalance + grandTotal) * 100) / 100,
          updatedAt: serverTimestamp(),
        }
      );
    }

    const onlineOrdersCount = existingRecords.filter(
      (r) => r.module === 'online_order'
    ).length;
    const onlineOrderId = generateSafeId('ecmo');
    const onlineOrderCode = `ECM-ORD-${String(onlineOrdersCount + 1001)}`;
    const salesOrderId = generateSafeId('sord');
    const salesOrderCode = `SO-WEB-${String(onlineOrdersCount + 1001)}`;
    const invoiceId = generateSafeId('invc');
    const invoiceCode = `INV-WEB-${String(onlineOrdersCount + 1001)}`;
    const journalId = generateSafeId('jrnl');
    const journalCode = `JRN-WEB-${String(onlineOrdersCount + 1001)}`;

    // 1. Deduct stock from Inventory product & log stock_movement
    const productCode = productRec?.code || listingMeta?.linkedProductCode || 'SKU-ONLINE';
    const productTitle = productRec?.title || listingRec?.title || 'Storefront Item';
    const productCategory =
      listingMeta?.storefrontCategory || productRec?.category || 'Storefront Catalog';

    if (productRec) {
      const newStock = Math.max(0, Math.round((liveProductQty - qty) * 100) / 100);
      batch.update(
        doc(db, 'workspaces', ctx.workspaceId, 'records', productRec.recordId),
        {
          quantity: newStock,
          balance: newStock,
          status:
            newStock === 0
              ? 'Out of Stock'
              : newStock <= productRec.minThreshold
              ? 'Low Stock'
              : 'In Stock',
          updatedAt: serverTimestamp(),
        }
      );

      if (listingRec) {
        batch.update(
          doc(db, 'workspaces', ctx.workspaceId, 'records', listingRec.recordId),
          {
            quantity: newStock,
            status:
              newStock === 0
                ? 'Out of Stock'
                : newStock <= listingRec.minThreshold
                ? 'Low Stock'
                : listingRec.status,
            updatedAt: serverTimestamp(),
          }
        );
      }

      const movId = generateSafeId('stkm');
      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', movId), {
        recordId: movId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'stock_movement',
        code: `MOV-WEB-${Date.now().toString(36).slice(-4).toUpperCase()}`,
        title: `${productTitle} (-${qty})`,
        subtitle: `Online Order ${onlineOrderCode} · Remaining Stock: ${newStock}`,
        status: 'Stock Out (-)',
        category: productRec.category || 'Primary Warehouse',
        priority: newStock <= productRec.minThreshold ? 'high' : 'low',
        amount: taxableAmount,
        taxAmount: baseUnitPrice,
        quantity: qty,
        minThreshold: productRec.minThreshold,
        balance: newStock,
        partyName: customerName.slice(0, 120),
        partyEmail: customerEmail.slice(0, 254),
        referenceCode: onlineOrderCode,
        dateIso: today,
        notes: `Automatic inventory deduction for E-Commerce order ${onlineOrderCode}.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (newStock <= productRec.minThreshold) {
        const notifId = generateSafeId('notf');
        batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', notifId), {
          recordId: notifId,
          workspaceId: ctx.workspaceId,
          ownerId: ctx.ownerId,
          module: 'notification',
          code: `ALT-WEB-${Date.now().toString(36).slice(-4).toUpperCase()}`,
          title: `Low Stock Alert: ${productRec.code} (${productTitle})`,
          subtitle: `Remaining: ${newStock} units (Min threshold: ${productRec.minThreshold})`,
          status: 'Unread',
          category: 'Inventory Alert',
          priority: 'critical',
          amount: newStock,
          taxAmount: 0,
          quantity: newStock,
          minThreshold: productRec.minThreshold,
          balance: 0,
          partyName: ctx.actorName,
          partyEmail: ctx.actorEmail,
          referenceCode: productRec.code,
          dateIso: today,
          notes: `Triggered by online storefront order ${onlineOrderCode}.`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // 2. Create Linked Sales Order in Sales module (connected via referenceCode)
    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', salesOrderId), {
      recordId: salesOrderId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'sales_order',
      code: salesOrderCode,
      title: `Online Order: ${productTitle} (x${qty})`,
      subtitle: `Storefront Ref: ${onlineOrderCode} · ${input.deliveryMode}`,
      status: 'Confirmed',
      category: productCategory.slice(0, 80),
      priority: 'high',
      amount: taxableAmount,
      taxAmount,
      quantity: qty,
      minThreshold: 0,
      balance: input.settleImmediately ? 0 : grandTotal,
      partyName: customerName.slice(0, 120),
      partyEmail: customerEmail.slice(0, 254),
      referenceCode: onlineOrderCode,
      dateIso: today,
      notes: `Synced from E-Commerce Order ${onlineOrderCode}. Ship To: ${input.shippingAddress.trim()}, ${input.shippingCityPin.trim()}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 3. Create Linked Commercial GST Invoice in Invoicing module
    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', invoiceId), {
      recordId: invoiceId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'invoice',
      code: invoiceCode,
      title: `Storefront Tax Invoice — ${customerName}`,
      subtitle: `Order ${onlineOrderCode} · Sales Order ${salesOrderCode}`,
      status: input.settleImmediately ? 'Paid' : 'Issued',
      category: 'E-Commerce GST Invoice',
      priority: 'high',
      amount: taxableAmount,
      taxAmount,
      quantity: qty,
      minThreshold: 18,
      balance: input.settleImmediately ? 0 : grandTotal,
      partyName: customerName.slice(0, 120),
      partyEmail: customerEmail.slice(0, 254),
      referenceCode: onlineOrderCode,
      dateIso: today,
      notes: `Generated from Online Order ${onlineOrderCode} (${input.paymentMethodSim}).`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 4. Create Balanced Double-Entry Accounting Journal Entry (amount === taxAmount === grandTotal)
    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', journalId), {
      recordId: journalId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'journal_entry',
      code: journalCode,
      title: input.settleImmediately
        ? `Online Order Settlement — ${onlineOrderCode}`
        : `Online Order AR Accrual — ${onlineOrderCode}`,
      subtitle: input.settleImmediately
        ? `Dr 1020 Bank/Settlement (${grandTotal}) / Cr 4000 Online Sales (${taxableAmount}) + Cr 2200 Output GST (${taxAmount})`
        : `Dr 1200 Accounts Receivable (${grandTotal}) / Cr 4000 Online Sales (${taxableAmount}) + Cr 2200 Output GST (${taxAmount})`,
      status: 'Posted',
      category: 'E-Commerce Ledger',
      priority: 'matched',
      amount: grandTotal,
      taxAmount: grandTotal,
      quantity: 2,
      minThreshold: 100,
      balance: 0,
      partyName: customerName.slice(0, 120),
      partyEmail: customerEmail.slice(0, 254),
      referenceCode: invoiceCode,
      dateIso: today,
      notes: `Balanced double-entry journal for Online Order ${onlineOrderCode} & Invoice ${invoiceCode}: Dr ${grandTotal.toFixed(2)} = Cr ${taxableAmount.toFixed(2)} + GST ${taxAmount.toFixed(2)}.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 5. Create the primary Online Order record with full lifecycle & shipping payload
    const deliveryDays = listingMeta ? listingMeta.estimatedDeliveryDays : 3;
    const estimatedDeliveryDateIso = offsetDateIso(deliveryDays);
    const trackingNumber = `TRK-${Date.now().toString(36).slice(-6).toUpperCase()}`;

    const lineItem: OnlineOrderLineItem = {
      productRecordId: productRec?.recordId || '',
      productCode,
      productTitle,
      category: productCategory,
      qty,
      unitPrice: baseUnitPrice,
      discountPct: effectiveDiscountPct,
      lineSubtotal: Math.round((subtotalBeforeDiscount - discountAmount) * 100) / 100,
    };

    const orderPayload: OnlineOrderStructuredPayload = {
      customerRecordId,
      customerCode,
      customerName,
      customerEmail,
      customerPhone: input.customerPhone.trim(),
      shippingAddress:
        input.shippingAddress.trim() || 'Primary Customer Shipping Address',
      shippingCityPin: input.shippingCityPin.trim() || 'Bengaluru · 560001',
      deliveryMode: input.deliveryMode,
      carrierName: input.carrierName.trim() || 'Delhivery / BlueDart Priority',
      trackingNumber,
      estimatedDeliveryDateIso,
      deliveredAtIso: '',
      paymentMethodSim: input.paymentMethodSim,
      paymentSettlementStatus: input.settleImmediately
        ? 'Settled & Reconciled'
        : 'Pending Settlement',
      promoCodeApplied:
        input.promoCodeInput.trim().toUpperCase() ||
        listingMeta?.discountCode ||
        '',
      subtotalBeforeDiscount,
      discountAmount,
      shippingFee,
      taxableAmount,
      taxAmount,
      grandTotal,
      items: [lineItem],
      linkedSalesOrderCode: salesOrderCode,
      linkedInvoiceCode: invoiceCode,
      linkedJournalCode: journalCode,
      stockReservedOrDeducted: true,
      orderNotes: input.orderNotes.trim(),
    };

    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', onlineOrderId), {
      recordId: onlineOrderId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'online_order',
      code: onlineOrderCode,
      title: `${productTitle} (x${qty}) — ${customerName}`.slice(0, 160),
      subtitle: `${input.deliveryMode} · ${orderPayload.shippingCityPin} · Inv: ${invoiceCode}`.slice(
        0,
        160
      ),
      status: 'Confirmed',
      category: productCategory.slice(0, 80),
      priority: 'high',
      amount: taxableAmount,
      taxAmount,
      quantity: qty,
      minThreshold: discountAmount,
      balance: input.settleImmediately ? 0 : grandTotal,
      partyName: customerName.slice(0, 120),
      partyEmail: customerEmail.slice(0, 254),
      referenceCode: customerCode,
      dateIso: today,
      notes: serializeOnlineOrderPayload(orderPayload),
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
      action: 'ecommerce.order.created',
      targetType: 'online_order',
      targetId: onlineOrderId,
      summary: `Placed Online Order ${onlineOrderCode} for ${customerName} (${qty}x ${productCode}), deducted stock, and synced ${salesOrderCode} + ${invoiceCode}.`,
      severity: 'info',
    });

    return {
      onlineOrderCode,
      salesOrderCode,
      invoiceCode,
    };
  });
}

export async function advanceOnlineOrderStatus(
  ctx: TenantSecurityContext,
  orderRecord: WorkspaceRecord,
  nextStatus: OnlineOrderStatus,
  trackingUpdate: {
    carrierName?: string;
    trackingNumber?: string;
  },
  existingRecords: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (orderRecord.workspaceId && orderRecord.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant online order access denied.');
    }

    const freshOrderSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', orderRecord.recordId)
    );
    const effectiveOrder = freshOrderSnap.exists()
      ? ({ ...(freshOrderSnap.data() as WorkspaceRecord), recordId: orderRecord.recordId } as WorkspaceRecord)
      : orderRecord;

    if (effectiveOrder.status === 'Cancelled / Returned') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        nextStatus === 'Cancelled / Returned'
          ? `Online order ${effectiveOrder.code} is already Cancelled / Returned.`
          : `Cancelled / Returned order ${effectiveOrder.code} cannot transition back to ${nextStatus}.`
      );
    }

    if (
      effectiveOrder.status === 'Delivered' &&
      nextStatus !== 'Delivered' &&
      nextStatus !== 'Cancelled / Returned'
    ) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Delivered order ${effectiveOrder.code} cannot revert to ${nextStatus}; only return/cancellation is permitted.`
      );
    }

    const meta = parseOnlineOrderPayload(effectiveOrder);
    const today = todayDateIso();
    const batch = writeBatch(db);

    const updatedMeta: OnlineOrderStructuredPayload = {
      ...meta,
      carrierName: trackingUpdate.carrierName?.trim() || meta.carrierName,
      trackingNumber: trackingUpdate.trackingNumber?.trim() || meta.trackingNumber,
      deliveredAtIso: nextStatus === 'Delivered' ? today : meta.deliveredAtIso,
    };

    // Handle stock rollback + accounting reversal if transitioning to 'Cancelled / Returned'
    if (
      nextStatus === 'Cancelled / Returned' &&
      meta.stockReservedOrDeducted &&
      effectiveOrder.status !== 'Cancelled / Returned'
    ) {
      const runningRestoredByProdId = new Map<string, number>();
      for (const item of meta.items) {
        const prod = existingRecords.find(
          (r) =>
            r.module === 'product' &&
            ((item.productRecordId && r.recordId === item.productRecordId) ||
              r.code.toLowerCase() === item.productCode.toLowerCase())
        );
        if (prod) {
          const freshProdSnap = await getDoc(
            doc(db, 'workspaces', ctx.workspaceId, 'records', prod.recordId)
          );
          const currentProdStock = runningRestoredByProdId.has(prod.recordId)
            ? runningRestoredByProdId.get(prod.recordId)!
            : freshProdSnap.exists()
            ? Number((freshProdSnap.data() as WorkspaceRecord).quantity ?? prod.quantity)
            : prod.quantity;
          const restoredStock = Math.round((currentProdStock + item.qty) * 100) / 100;
          runningRestoredByProdId.set(prod.recordId, restoredStock);

          batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', prod.recordId), {
            quantity: restoredStock,
            balance: restoredStock,
            status:
              restoredStock <= prod.minThreshold ? 'Low Stock' : 'Active',
            updatedAt: serverTimestamp(),
          });

          // Also restore stock on any linked storefront listing
          const linkedListing = existingRecords.find(
            (r) =>
              r.module === 'storefront_listing' &&
              r.referenceCode.toLowerCase() === prod.code.toLowerCase()
          );
          if (linkedListing) {
            batch.update(
              doc(db, 'workspaces', ctx.workspaceId, 'records', linkedListing.recordId),
              {
                quantity: restoredStock,
                status:
                  restoredStock <= prod.minThreshold ? 'Low Stock' : 'Published',
                updatedAt: serverTimestamp(),
              }
            );
          }

          const movId = generateSafeId('stkm');
          batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', movId), {
            recordId: movId,
            workspaceId: ctx.workspaceId,
            ownerId: ctx.ownerId,
            module: 'stock_movement',
            code: `MOV-RET-${Date.now().toString(36).slice(-4).toUpperCase()}`,
            title: `Return / Cancel Restock: ${prod.title} (+${item.qty})`,
            subtitle: `Restored from ${effectiveOrder.code} · New Stock: ${restoredStock}`,
            status: 'Stock In (+)',
            category: prod.category || 'Primary Warehouse',
            priority: 'low',
            amount: item.lineSubtotal,
            taxAmount: item.unitPrice,
            quantity: item.qty,
            minThreshold: prod.minThreshold,
            balance: restoredStock,
            partyName: meta.customerName.slice(0, 120),
            partyEmail: meta.customerEmail.slice(0, 254),
            referenceCode: effectiveOrder.code,
            dateIso: today,
            notes: `Automatic inventory rollback from cancelled/returned online order ${effectiveOrder.code}.`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      // Post balanced reversal journal entry for cancelled/returned online order
      const revJrnId = generateSafeId('jrnl');
      const revJrnCode = `JRN-REV-${Date.now().toString(36).slice(-4).toUpperCase()}`;
      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', revJrnId), {
        recordId: revJrnId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'journal_entry',
        code: revJrnCode,
        title: `Online Order Cancellation Reversal — ${effectiveOrder.code}`,
        subtitle: `Dr 4000 Online Sales (${meta.taxableAmount}) + Dr 2200 Output GST (${meta.taxAmount}) / Cr AR or Bank (${meta.grandTotal})`,
        status: 'Posted',
        category: 'E-Commerce Reversal',
        priority: 'matched',
        amount: meta.grandTotal,
        taxAmount: meta.grandTotal,
        quantity: 2,
        minThreshold: 100,
        balance: 0,
        partyName: meta.customerName.slice(0, 120),
        partyEmail: meta.customerEmail.slice(0, 254),
        referenceCode: effectiveOrder.code,
        dateIso: today,
        notes: `Balanced credit reversal journal for cancelled/returned Online Order ${effectiveOrder.code}.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Reverse linked customer's LTV and receivable balance (if order was unsettled)
      if (meta.customerRecordId || meta.customerCode) {
        const cust = existingRecords.find(
          (r) =>
            r.module === 'customer' &&
            ((meta.customerRecordId && r.recordId === meta.customerRecordId) ||
              r.code.toLowerCase() === meta.customerCode.toLowerCase())
        );
        if (cust) {
          const freshCustSnap = await getDoc(
            doc(db, 'workspaces', ctx.workspaceId, 'records', cust.recordId)
          );
          const liveCustAmount = freshCustSnap.exists()
            ? Number((freshCustSnap.data() as WorkspaceRecord).amount ?? cust.amount)
            : cust.amount;
          const liveCustBalance = freshCustSnap.exists()
            ? Number((freshCustSnap.data() as WorkspaceRecord).balance ?? cust.balance)
            : cust.balance;

          const nextCustAmount = Math.max(
            0,
            Math.round((liveCustAmount - meta.grandTotal) * 100) / 100
          );
          const nextCustBalance =
            effectiveOrder.balance > 0
              ? Math.max(0, Math.round((liveCustBalance - effectiveOrder.balance) * 100) / 100)
              : liveCustBalance;

          batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', cust.recordId), {
            amount: nextCustAmount,
            balance: nextCustBalance,
            updatedAt: serverTimestamp(),
          });
        }
      }

      updatedMeta.stockReservedOrDeducted = false;
      updatedMeta.paymentSettlementStatus = 'Refunded / Voided';
    }

    // Update linked Sales Order status to stay in sync
    if (meta.linkedSalesOrderCode) {
      const linkedSo = existingRecords.find(
        (r) =>
          r.module === 'sales_order' &&
          r.code.toLowerCase() === meta.linkedSalesOrderCode.toLowerCase()
      );
      if (linkedSo) {
        const mappedSoStatus =
          nextStatus === 'Delivered'
            ? 'Delivered'
            : nextStatus === 'Shipped / Dispatched' || nextStatus === 'Out for Delivery'
            ? 'Dispatched'
            : nextStatus === 'Cancelled / Returned'
            ? 'Cancelled'
            : 'Confirmed';
        batch.update(
          doc(db, 'workspaces', ctx.workspaceId, 'records', linkedSo.recordId),
          {
            status: mappedSoStatus,
            balance: nextStatus === 'Cancelled / Returned' ? 0 : linkedSo.balance,
            updatedAt: serverTimestamp(),
          }
        );
      }
    }

    // If cancelled, also mark linked invoice as Cancelled
    if (nextStatus === 'Cancelled / Returned' && meta.linkedInvoiceCode) {
      const linkedInv = existingRecords.find(
        (r) =>
          r.module === 'invoice' &&
          r.code.toLowerCase() === meta.linkedInvoiceCode.toLowerCase()
      );
      if (linkedInv) {
        batch.update(
          doc(db, 'workspaces', ctx.workspaceId, 'records', linkedInv.recordId),
          {
            status: 'Cancelled',
            balance: 0,
            updatedAt: serverTimestamp(),
          }
        );
      }
    }

    batch.update(
      doc(db, 'workspaces', ctx.workspaceId, 'records', effectiveOrder.recordId),
      {
        status: nextStatus,
        balance:
          nextStatus === 'Cancelled / Returned' ? 0 : effectiveOrder.balance,
        notes: serializeOnlineOrderPayload(updatedMeta),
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
      action: 'ecommerce.order.status_updated',
      targetType: 'online_order',
      targetId: orderRecord.recordId,
      summary: `Updated Online Order ${orderRecord.code} status to "${nextStatus}"${
        nextStatus === 'Cancelled / Returned'
          ? ' with automatic inventory rollback and ledger reversal'
          : ''
      }.`,
      severity: nextStatus === 'Cancelled / Returned' ? 'warning' : 'info',
    });
  });
}

export async function settleOnlineOrderPayment(
  ctx: TenantSecurityContext,
  orderRecord: WorkspaceRecord,
  existingRecords: WorkspaceRecord[]
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    if (orderRecord.workspaceId && orderRecord.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError('TENANT_ISOLATION_VIOLATION', 'Cross-tenant online order access denied.');
    }

    const freshOrderSnap = await getDoc(
      doc(db, 'workspaces', ctx.workspaceId, 'records', orderRecord.recordId)
    );
    const effectiveOrder = freshOrderSnap.exists()
      ? ({ ...(freshOrderSnap.data() as WorkspaceRecord), recordId: orderRecord.recordId } as WorkspaceRecord)
      : orderRecord;

    if (effectiveOrder.status === 'Cancelled / Returned') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Cannot settle payment for Cancelled / Returned order ${effectiveOrder.code}.`
      );
    }

    const meta = parseOnlineOrderPayload(effectiveOrder);
    if (
      meta.paymentSettlementStatus === 'Settled & Reconciled' ||
      effectiveOrder.balance <= 0
    ) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        `Payment for Online Order ${effectiveOrder.code} is already settled and reconciled.`
      );
    }

    const batch = writeBatch(db);
    const today = todayDateIso();
    const settledAmount = effectiveOrder.balance > 0 ? effectiveOrder.balance : meta.grandTotal;

    const updatedMeta: OnlineOrderStructuredPayload = {
      ...meta,
      paymentSettlementStatus: 'Settled & Reconciled',
    };

    batch.update(
      doc(db, 'workspaces', ctx.workspaceId, 'records', effectiveOrder.recordId),
      {
        balance: 0,
        notes: serializeOnlineOrderPayload(updatedMeta),
        updatedAt: serverTimestamp(),
      }
    );

    // Settle linked Invoice if present
    if (meta.linkedInvoiceCode) {
      const linkedInv = existingRecords.find(
        (r) =>
          r.module === 'invoice' &&
          r.code.toLowerCase() === meta.linkedInvoiceCode.toLowerCase()
      );
      if (linkedInv) {
        batch.update(
          doc(db, 'workspaces', ctx.workspaceId, 'records', linkedInv.recordId),
          {
            status: 'Paid',
            balance: 0,
            updatedAt: serverTimestamp(),
          }
        );
      }
    }

    // Settle linked Sales Order balance if present
    if (meta.linkedSalesOrderCode) {
      const linkedSo = existingRecords.find(
        (r) =>
          r.module === 'sales_order' &&
          r.code.toLowerCase() === meta.linkedSalesOrderCode.toLowerCase()
      );
      if (linkedSo) {
        batch.update(
          doc(db, 'workspaces', ctx.workspaceId, 'records', linkedSo.recordId),
          {
            balance: 0,
            updatedAt: serverTimestamp(),
          }
        );
      }
    }

    // Reduce linked Customer receivable balance if present
    if (meta.customerRecordId || meta.customerCode) {
      const linkedCust = existingRecords.find(
        (r) =>
          r.module === 'customer' &&
          ((meta.customerRecordId && r.recordId === meta.customerRecordId) ||
            r.code.toLowerCase() === meta.customerCode.toLowerCase())
      );
      if (linkedCust) {
        const freshCustSnap = await getDoc(
          doc(db, 'workspaces', ctx.workspaceId, 'records', linkedCust.recordId)
        );
        const liveCustBalance = freshCustSnap.exists()
          ? Number((freshCustSnap.data() as WorkspaceRecord).balance ?? linkedCust.balance)
          : linkedCust.balance;

        if (liveCustBalance > 0) {
          batch.update(
            doc(db, 'workspaces', ctx.workspaceId, 'records', linkedCust.recordId),
            {
              balance: Math.max(0, Math.round((liveCustBalance - settledAmount) * 100) / 100),
              updatedAt: serverTimestamp(),
            }
          );
        }
      }
    }

    // Post Balanced Bank / AR Settlement Journal (amount === taxAmount === settledAmount)
    const jrnId = generateSafeId('jrnl');
    const jrnCode = `JRN-SET-${Date.now().toString(36).slice(-4).toUpperCase()}`;
    batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', jrnId), {
      recordId: jrnId,
      workspaceId: ctx.workspaceId,
      ownerId: ctx.ownerId,
      module: 'journal_entry',
      code: jrnCode,
      title: `Online Order Payment Receipt — ${orderRecord.code}`,
      subtitle: `Dr 1020 Bank Account (${settledAmount}) / Cr 1200 Accounts Receivable (${settledAmount})`,
      status: 'Posted',
      category: 'Payment Settlement',
      priority: 'matched',
      amount: settledAmount,
      taxAmount: settledAmount,
      quantity: 2,
      minThreshold: 100,
      balance: 0,
      partyName: meta.customerName.slice(0, 120),
      partyEmail: meta.customerEmail.slice(0, 254),
      referenceCode: meta.linkedInvoiceCode || orderRecord.code,
      dateIso: today,
      notes: `Dr 1020 Bank: ${settledAmount.toFixed(2)} | Cr 1200 Accounts Receivable: ${settledAmount.toFixed(2)} (${meta.paymentMethodSim}).`,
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
      action: 'ecommerce.order.payment_settled',
      targetType: 'online_order',
      targetId: orderRecord.recordId,
      summary: `Settled payment of ${settledAmount} for Online Order ${orderRecord.code}, marked Invoice ${meta.linkedInvoiceCode || 'linked'} Paid, and posted ${jrnCode}.`,
      severity: 'info',
    });
  });
}

interface VerticalEcommerceSeedConfig {
  listings: {
    code: string;
    linkedProductCode: string;
    title: string;
    category: string;
    basePrice: number;
    discountPct: number;
    discountCode: string;
    shippingMode: ShippingDeliveryMode;
    deliveryDays: number;
    status: StorefrontListingStatus;
    highlight: string;
  }[];
  orders: {
    code: string;
    productCode: string;
    productTitle: string;
    category: string;
    qty: number;
    unitPrice: number;
    discountPct: number;
    promoCode: string;
    customerCode: string;
    customerName: string;
    customerEmail: string;
    shippingAddress: string;
    shippingCityPin: string;
    deliveryMode: ShippingDeliveryMode;
    carrierName: string;
    trackingNumber: string;
    status: OnlineOrderStatus;
    paymentMethodSim: OnlinePaymentMethodSim;
    settled: boolean;
    linkedSalesOrderCode: string;
    linkedInvoiceCode: string;
  }[];
}

const VERTICAL_ECOMMERCE_SEEDS: Partial<Record<BusinessType, VerticalEcommerceSeedConfig>> = {
  technology: {
    listings: [
      {
        code: 'STF-101',
        linkedProductCode: 'SKU-1001',
        title: 'Enterprise Cloud Node License (Annual Self-Serve Pack)',
        category: 'Cloud Subscriptions',
        basePrice: 48000,
        discountPct: 10,
        discountCode: 'CLOUD10',
        shippingMode: 'Digital / Cloud Provisioning',
        deliveryDays: 1,
        status: 'Featured',
        highlight: 'Instant multi-region cluster activation + 99.95% SLA',
      },
      {
        code: 'STF-102',
        linkedProductCode: 'SKU-2002',
        title: 'Dedicated AI Inference GPU Appliance Kit',
        category: 'Edge Hardware Kits',
        basePrice: 85000,
        discountPct: 5,
        discountCode: 'AIEDGE5',
        shippingMode: 'Express Air / Priority (24-48h)',
        deliveryDays: 2,
        status: 'Promo Active',
        highlight: 'Pre-flashed rackmount node with hardware burn-in cert',
      },
    ],
    orders: [
      {
        code: 'ECM-ORD-1001',
        productCode: 'SKU-1001',
        productTitle: 'Enterprise Cloud Node License (Annual Self-Serve Pack)',
        category: 'Cloud Subscriptions',
        qty: 2,
        unitPrice: 48000,
        discountPct: 10,
        promoCode: 'CLOUD10',
        customerCode: 'CUS-1001',
        customerName: 'Alpha FinTech Systems Pvt Ltd',
        customerEmail: 'v.rao@alpha-enterprise.in',
        shippingAddress: 'Tower B, Outer Ring Road Tech Park',
        shippingCityPin: 'Bengaluru · 560103',
        deliveryMode: 'Digital / Cloud Provisioning',
        carrierName: 'Nexvora Cloud Provisioner',
        trackingNumber: 'PROV-99281-BLR',
        status: 'Delivered',
        paymentMethodSim: 'Bank Transfer / NEFT Sim',
        settled: true,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-101',
      },
      {
        code: 'ECM-ORD-1002',
        productCode: 'SKU-2002',
        productTitle: 'Dedicated AI Inference GPU Appliance Kit',
        category: 'Edge Hardware Kits',
        qty: 1,
        unitPrice: 85000,
        discountPct: 5,
        promoCode: 'AIEDGE5',
        customerCode: 'CUS-1002',
        customerName: 'Zenith Global Commerce LLP',
        customerEmail: 'meera.k@zenith-group.co.in',
        shippingAddress: 'Plot 14, HITEC City Cyber Towers',
        shippingCityPin: 'Hyderabad · 500081',
        deliveryMode: 'Express Air / Priority (24-48h)',
        carrierName: 'BlueDart Air Priority',
        trackingNumber: 'BDA-7741029',
        status: 'Shipped / Dispatched',
        paymentMethodSim: 'Invoice Net-15 (B2B)',
        settled: false,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-102',
      },
    ],
  },
  retail: {
    listings: [
      {
        code: 'STF-101',
        linkedProductCode: 'SKU-1001',
        title: 'Organic Arabica Roast 1kg (Omnichannel Multipack)',
        category: 'Gourmet Grocery',
        basePrice: 1450,
        discountPct: 15,
        discountCode: 'FESTIVE15',
        shippingMode: 'Hyperlocal / Same-Day Dispatch',
        deliveryDays: 1,
        status: 'Featured',
        highlight: 'Single-estate whole bean pack · Same-day city delivery',
      },
      {
        code: 'STF-102',
        linkedProductCode: 'SKU-2002',
        title: 'Artisanal Olive Oil 2L Tin (Cold Pressed)',
        category: 'Pantry Staples',
        basePrice: 2800,
        discountPct: 10,
        discountCode: 'VIPMEMBER10',
        shippingMode: 'Standard Courier (3-5 Days)',
        deliveryDays: 3,
        status: 'Promo Active',
        highlight: 'Imported extra-virgin cold press batch',
      },
    ],
    orders: [
      {
        code: 'ECM-ORD-1001',
        productCode: 'SKU-1001',
        productTitle: 'Organic Arabica Roast 1kg (Omnichannel Multipack)',
        category: 'Gourmet Grocery',
        qty: 6,
        unitPrice: 1450,
        discountPct: 15,
        promoCode: 'FESTIVE15',
        customerCode: 'CUS-1001',
        customerName: 'Metro Hypermarket Indiranagar',
        customerEmail: 'v.rao@alpha-enterprise.in',
        shippingAddress: '100 Feet Road, Indiranagar',
        shippingCityPin: 'Bengaluru · 560038',
        deliveryMode: 'Hyperlocal / Same-Day Dispatch',
        carrierName: 'Shadowfax Hyperlocal Fleet',
        trackingNumber: 'SF-HYP-88310',
        status: 'Delivered',
        paymentMethodSim: 'Bank Transfer / NEFT Sim',
        settled: true,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-101',
      },
      {
        code: 'ECM-ORD-1002',
        productCode: 'SKU-2002',
        productTitle: 'Artisanal Olive Oil 2L Tin (Cold Pressed)',
        category: 'Pantry Staples',
        qty: 4,
        unitPrice: 2800,
        discountPct: 10,
        promoCode: 'VIPMEMBER10',
        customerCode: 'CUS-1002',
        customerName: 'GreenBasket Superstores',
        customerEmail: 'meera.k@zenith-group.co.in',
        shippingAddress: 'Linking Road, Bandra West',
        shippingCityPin: 'Mumbai · 400050',
        deliveryMode: 'Standard Courier (3-5 Days)',
        carrierName: 'Delhivery Surface Express',
        trackingNumber: 'DLV-4491820',
        status: 'Out for Delivery',
        paymentMethodSim: 'Pay on Delivery (COD)',
        settled: false,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-102',
      },
    ],
  },
  restaurant: {
    listings: [
      {
        code: 'STF-101',
        linkedProductCode: 'SKU-1001',
        title: 'Truffle Burrata Risotto — Direct Delivery Tasting Box',
        category: 'Signature Mains & Combos',
        basePrice: 980,
        discountPct: 10,
        discountCode: 'DIRECT10',
        shippingMode: 'Hyperlocal / Same-Day Dispatch',
        deliveryDays: 0,
        status: 'Featured',
        highlight: 'Temperature-sealed gourmet packaging · 45-min dispatch',
      },
      {
        code: 'STF-102',
        linkedProductCode: 'SKU-2002',
        title: 'Executive Corporate Bento & Artisanal Platter (10 Covers)',
        category: 'Corporate Catering Boxes',
        basePrice: 12500,
        discountPct: 12,
        discountCode: 'BANQUET12',
        shippingMode: 'Hyperlocal / Same-Day Dispatch',
        deliveryDays: 1,
        status: 'Promo Active',
        highlight: 'Curated 5-course tasting box for boardroom lunches',
      },
    ],
    orders: [
      {
        code: 'ECM-ORD-1001',
        productCode: 'SKU-1001',
        productTitle: 'Truffle Burrata Risotto — Direct Delivery Tasting Box',
        category: 'Signature Mains & Combos',
        qty: 5,
        unitPrice: 980,
        discountPct: 10,
        promoCode: 'DIRECT10',
        customerCode: 'CUS-1001',
        customerName: 'Aurelia Corporate Dining Group',
        customerEmail: 'v.rao@alpha-enterprise.in',
        shippingAddress: 'Prestige Trade Tower, Palace Road',
        shippingCityPin: 'Bengaluru · 560001',
        deliveryMode: 'Hyperlocal / Same-Day Dispatch',
        carrierName: 'In-House Cold-Insulated Fleet',
        trackingNumber: 'KOT-DEL-109',
        status: 'Delivered',
        paymentMethodSim: 'Corporate Account Credit',
        settled: true,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-101',
      },
      {
        code: 'ECM-ORD-1002',
        productCode: 'SKU-2002',
        productTitle: 'Executive Corporate Bento & Artisanal Platter (10 Covers)',
        category: 'Corporate Catering Boxes',
        qty: 2,
        unitPrice: 12500,
        discountPct: 12,
        promoCode: 'BANQUET12',
        customerCode: 'CUS-1002',
        customerName: 'Royal Law Chambers Banquet',
        customerEmail: 'meera.k@zenith-group.co.in',
        shippingAddress: 'Nariman Point Executive Suites',
        shippingCityPin: 'Mumbai · 400021',
        deliveryMode: 'Hyperlocal / Same-Day Dispatch',
        carrierName: 'Commissary Van #02',
        trackingNumber: 'CAT-VAN-402',
        status: 'Confirmed',
        paymentMethodSim: 'Invoice Net-15 (B2B)',
        settled: false,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-102',
      },
    ],
  },
  fashion: {
    listings: [
      {
        code: 'STF-101',
        linkedProductCode: 'SKU-1001',
        title: 'Handloom Silk Trench — AW26 Digital Flagship Edition',
        category: 'Outerwear & Capsule',
        basePrice: 18500,
        discountPct: 10,
        discountCode: 'ATELIER10',
        shippingMode: 'Express Air / Priority (24-48h)',
        deliveryDays: 2,
        status: 'Featured',
        highlight: 'Numbered mulberry silk edition with garment dustbag',
      },
      {
        code: 'STF-102',
        linkedProductCode: 'SKU-2002',
        title: 'Bespoke Zari Embroidered Evening Ensemble',
        category: 'Couture & Trunk Show',
        basePrice: 34000,
        discountPct: 15,
        discountCode: 'PRIVPREVIEW15',
        shippingMode: 'Express Air / Priority (24-48h)',
        deliveryDays: 3,
        status: 'Promo Active',
        highlight: 'Hand-finished in atelier · Custom size matrix available',
      },
    ],
    orders: [
      {
        code: 'ECM-ORD-1001',
        productCode: 'SKU-1001',
        productTitle: 'Handloom Silk Trench — AW26 Digital Flagship Edition',
        category: 'Outerwear & Capsule',
        qty: 2,
        unitPrice: 18500,
        discountPct: 10,
        promoCode: 'ATELIER10',
        customerCode: 'CUS-1001',
        customerName: 'Maison Estelle Luxury Boutiques',
        customerEmail: 'v.rao@alpha-enterprise.in',
        shippingAddress: 'Kala Ghoda Design District',
        shippingCityPin: 'Mumbai · 400001',
        deliveryMode: 'Express Air / Priority (24-48h)',
        carrierName: 'DHL Express Couture',
        trackingNumber: 'DHL-9910482',
        status: 'Delivered',
        paymentMethodSim: 'Bank Transfer / NEFT Sim',
        settled: true,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-101',
      },
      {
        code: 'ECM-ORD-1002',
        productCode: 'SKU-2002',
        productTitle: 'Bespoke Zari Embroidered Evening Ensemble',
        category: 'Couture & Trunk Show',
        qty: 1,
        unitPrice: 34000,
        discountPct: 15,
        promoCode: 'PRIVPREVIEW15',
        customerCode: 'CUS-1002',
        customerName: 'Velvet Runway Collective',
        customerEmail: 'meera.k@zenith-group.co.in',
        shippingAddress: 'Mehrauli Design Quarter',
        shippingCityPin: 'New Delhi · 110030',
        deliveryMode: 'Express Air / Priority (24-48h)',
        carrierName: 'BlueDart Priority Air',
        trackingNumber: 'BDA-5581920',
        status: 'Packed',
        paymentMethodSim: 'Invoice Net-15 (B2B)',
        settled: false,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-102',
      },
    ],
  },
  manufacturing: {
    listings: [
      {
        code: 'STF-101',
        linkedProductCode: 'SKU-1001',
        title: 'CNC Precision Spindle Assembly — B2B Distributor Portal',
        category: 'Industrial Assemblies',
        basePrice: 34000,
        discountPct: 8,
        discountCode: 'OEMTIER8',
        shippingMode: 'Standard Courier (3-5 Days)',
        deliveryDays: 4,
        status: 'Featured',
        highlight: 'ISO-9001 batch certified with dynamic runout report',
      },
      {
        code: 'STF-102',
        linkedProductCode: 'SKU-2002',
        title: 'High-Torque Servo Actuator Kit (IP67 Sealed)',
        category: 'Automation Spares',
        basePrice: 19500,
        discountPct: 10,
        discountCode: 'SPARE10',
        shippingMode: 'Express Air / Priority (24-48h)',
        deliveryDays: 2,
        status: 'Promo Active',
        highlight: 'Direct plant dispatch for emergency line replacement',
      },
    ],
    orders: [
      {
        code: 'ECM-ORD-1001',
        productCode: 'SKU-1001',
        productTitle: 'CNC Precision Spindle Assembly — B2B Distributor Portal',
        category: 'Industrial Assemblies',
        qty: 3,
        unitPrice: 34000,
        discountPct: 8,
        promoCode: 'OEMTIER8',
        customerCode: 'CUS-1001',
        customerName: 'Bharat Heavy Dynamics OEM Ltd',
        customerEmail: 'v.rao@alpha-enterprise.in',
        shippingAddress: 'MIDC Chakan Industrial Phase II',
        shippingCityPin: 'Pune · 410501',
        deliveryMode: 'Standard Courier (3-5 Days)',
        carrierName: 'Safexpress Heavy Freight',
        trackingNumber: 'SFX-8820194',
        status: 'Delivered',
        paymentMethodSim: 'Bank Transfer / NEFT Sim',
        settled: true,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-101',
      },
      {
        code: 'ECM-ORD-1002',
        productCode: 'SKU-2002',
        productTitle: 'High-Torque Servo Actuator Kit (IP67 Sealed)',
        category: 'Automation Spares',
        qty: 4,
        unitPrice: 19500,
        discountPct: 10,
        promoCode: 'SPARE10',
        customerCode: 'CUS-1002',
        customerName: 'Kaveri Precision Robotics Corp',
        customerEmail: 'meera.k@zenith-group.co.in',
        shippingAddress: 'Peenya Industrial Area Stage 4',
        shippingCityPin: 'Bengaluru · 560058',
        deliveryMode: 'Express Air / Priority (24-48h)',
        carrierName: 'TCI Freight Priority',
        trackingNumber: 'TCI-3310942',
        status: 'Shipped / Dispatched',
        paymentMethodSim: 'Invoice Net-15 (B2B)',
        settled: false,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-102',
      },
    ],
  },
  professional_services: {
    listings: [
      {
        code: 'STF-101',
        linkedProductCode: 'SKU-1001',
        title: 'SOC2 & ISO-27001 Readiness Retainer Package (Fixed-Scope)',
        category: 'Compliance & Audit Packages',
        basePrice: 125000,
        discountPct: 10,
        discountCode: 'Q3RETAINER10',
        shippingMode: 'Digital / Cloud Provisioning',
        deliveryDays: 2,
        status: 'Featured',
        highlight: 'Includes gap assessment, policy vault, and partner sign-off',
      },
      {
        code: 'STF-102',
        linkedProductCode: 'SKU-2002',
        title: 'Cross-Border M&A Tax & FEMA Structuring Dossier',
        category: 'Transaction Advisory',
        basePrice: 95000,
        discountPct: 5,
        discountCode: 'ADVISORY5',
        shippingMode: 'Digital / Cloud Provisioning',
        deliveryDays: 3,
        status: 'Promo Active',
        highlight: 'Fixed-fee regulatory opinion + statutory valuation memo',
      },
    ],
    orders: [
      {
        code: 'ECM-ORD-1001',
        productCode: 'SKU-1001',
        productTitle: 'SOC2 & ISO-27001 Readiness Retainer Package (Fixed-Scope)',
        category: 'Compliance & Audit Packages',
        qty: 1,
        unitPrice: 125000,
        discountPct: 10,
        promoCode: 'Q3RETAINER10',
        customerCode: 'CUS-1001',
        customerName: 'Apex Sovereign Ventures Trust',
        customerEmail: 'v.rao@alpha-enterprise.in',
        shippingAddress: 'BKC Financial Center Tower 3',
        shippingCityPin: 'Mumbai · 400051',
        deliveryMode: 'Digital / Cloud Provisioning',
        carrierName: 'Client Secure Portal Vault',
        trackingNumber: 'SOW-PORTAL-701',
        status: 'Delivered',
        paymentMethodSim: 'Bank Transfer / NEFT Sim',
        settled: true,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-101',
      },
      {
        code: 'ECM-ORD-1002',
        productCode: 'SKU-2002',
        productTitle: 'Cross-Border M&A Tax & FEMA Structuring Dossier',
        category: 'Transaction Advisory',
        qty: 1,
        unitPrice: 95000,
        discountPct: 5,
        promoCode: 'ADVISORY5',
        customerCode: 'CUS-1002',
        customerName: 'Meridian Healthcare Holdings',
        customerEmail: 'meera.k@zenith-group.co.in',
        shippingAddress: 'DLF Cyber City Phase III',
        shippingCityPin: 'Gurugram · 122002',
        deliveryMode: 'Digital / Cloud Provisioning',
        carrierName: 'Client Secure Portal Vault',
        trackingNumber: 'SOW-PORTAL-702',
        status: 'Confirmed',
        paymentMethodSim: 'Invoice Net-15 (B2B)',
        settled: false,
        linkedSalesOrderCode: 'SO-2026-001',
        linkedInvoiceCode: 'INV-2026-102',
      },
    ],
  },
};

export async function seedEcommerceSampleData(
  ctx: TenantSecurityContext,
  businessType: BusinessType,
  existingRecords: WorkspaceRecord[] = []
): Promise<number> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const existingCodes = new Set(existingRecords.map((r) => r.code.toUpperCase()));
    const vConfig = getBusinessTypeConfig(businessType);
    const seedSpec =
      (VERTICAL_ECOMMERCE_SEEDS[businessType] || VERTICAL_ECOMMERCE_SEEDS.technology)!;
    const batch = writeBatch(db);
    const today = todayDateIso();
    let count = 0;

    for (let idx = 0; idx < seedSpec.listings.length; idx++) {
      const lst = seedSpec.listings[idx];
      if (existingCodes.has(lst.code.toUpperCase())) continue;

      const normalizedProductCode = idx === 0 ? 'SKU-3001' : 'SKU-3002';
      const linkedProd = existingRecords.find(
        (r) =>
          r.module === 'product' &&
          (r.code.toLowerCase() === normalizedProductCode.toLowerCase() ||
            r.code.toLowerCase() === lst.linkedProductCode.toLowerCase())
      );

      const recordId = generateSafeId('stf');
      const finalPrice =
        Math.round(lst.basePrice * (1 - lst.discountPct / 100) * 100) / 100;
      const taxAmount = Math.round(finalPrice * 0.18 * 100) / 100;
      const effectiveProductCode = linkedProd?.code || normalizedProductCode;
      const availableQty = linkedProd ? linkedProd.quantity : 42;

      const payload: StorefrontListingStructuredPayload = {
        linkedProductRecordId: linkedProd?.recordId || '',
        linkedProductCode: effectiveProductCode,
        linkedProductTitle: lst.title,
        storefrontCategory: lst.category,
        basePrice: lst.basePrice,
        discountPct: lst.discountPct,
        discountCode: lst.discountCode,
        finalStorefrontPrice: finalPrice,
        taxRatePct: 18,
        availableStock: availableQty,
        minOrderQty: 1,
        shippingMode: lst.shippingMode,
        estimatedDeliveryDays: lst.deliveryDays,
        isFeatured: lst.status === 'Featured',
        shortHighlight: lst.highlight,
        merchandisingNotes: `Seeded ${vConfig.label} storefront listing linked to ${effectiveProductCode}.`,
      };

      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', recordId), {
        recordId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'storefront_listing',
        code: lst.code,
        title: lst.title.slice(0, 160),
        subtitle: `${lst.discountPct}% OFF (${lst.discountCode}) · ${lst.shippingMode}`.slice(
          0,
          160
        ),
        status: lst.status,
        category: lst.category.slice(0, 80),
        priority: 'high',
        amount: finalPrice,
        taxAmount,
        quantity: availableQty,
        minThreshold: 1,
        balance: lst.basePrice,
        partyName: lst.discountCode,
        partyEmail: '',
        referenceCode: effectiveProductCode,
        dateIso: today,
        notes: serializeStorefrontListingPayload(payload),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      existingCodes.add(lst.code.toUpperCase());
      count += 1;
    }

    for (let idx = 0; idx < seedSpec.orders.length; idx++) {
      const ord = seedSpec.orders[idx];
      if (existingCodes.has(ord.code.toUpperCase())) continue;

      const normalizedProductCode = idx === 0 ? 'SKU-3001' : 'SKU-3002';
      const normalizedCustomerCode = idx === 0 ? 'CUST-1001' : 'CUST-1002';
      const normalizedSalesOrderCode = idx === 0 ? 'SO-2026-101' : 'SO-2026-102';
      const normalizedInvoiceCode = idx === 0 ? 'INV-2026-101' : 'INV-2026-102';

      const linkedProd = existingRecords.find(
        (r) =>
          r.module === 'product' &&
          (r.code.toLowerCase() === normalizedProductCode.toLowerCase() ||
            r.code.toLowerCase() === ord.productCode.toLowerCase())
      );
      const linkedCust = existingRecords.find(
        (r) =>
          r.module === 'customer' &&
          (r.code.toLowerCase() === normalizedCustomerCode.toLowerCase() ||
            r.code.toLowerCase() === ord.customerCode.toLowerCase())
      );

      const recordId = generateSafeId('ecmo');
      const subtotalBeforeDiscount =
        Math.round(ord.unitPrice * ord.qty * 100) / 100;
      const discountAmount =
        Math.round(subtotalBeforeDiscount * (ord.discountPct / 100) * 100) / 100;
      const taxableAmount =
        Math.round((subtotalBeforeDiscount - discountAmount) * 100) / 100;
      const taxAmount = Math.round(taxableAmount * 0.18 * 100) / 100;
      const grandTotal = Math.round((taxableAmount + taxAmount) * 100) / 100;

      const effectiveProductCode = linkedProd?.code || normalizedProductCode;
      const effectiveCustomerCode = linkedCust?.code || normalizedCustomerCode;

      const payload: OnlineOrderStructuredPayload = {
        customerRecordId: linkedCust?.recordId || '',
        customerCode: effectiveCustomerCode,
        customerName: linkedCust?.title || ord.customerName,
        customerEmail: linkedCust?.partyEmail || ord.customerEmail,
        customerPhone: '+91 98450 11223',
        shippingAddress: ord.shippingAddress,
        shippingCityPin: ord.shippingCityPin,
        deliveryMode: ord.deliveryMode,
        carrierName: ord.carrierName,
        trackingNumber: ord.trackingNumber,
        estimatedDeliveryDateIso: offsetDateIso(2),
        deliveredAtIso: ord.status === 'Delivered' ? today : '',
        paymentMethodSim: ord.paymentMethodSim,
        paymentSettlementStatus: ord.settled
          ? 'Settled & Reconciled'
          : 'Pending Settlement',
        promoCodeApplied: ord.promoCode,
        subtotalBeforeDiscount,
        discountAmount,
        shippingFee: 0,
        taxableAmount,
        taxAmount,
        grandTotal,
        items: [
          {
            productRecordId: linkedProd?.recordId || '',
            productCode: effectiveProductCode,
            productTitle: ord.productTitle,
            category: ord.category,
            qty: ord.qty,
            unitPrice: ord.unitPrice,
            discountPct: ord.discountPct,
            lineSubtotal: taxableAmount,
          },
        ],
        linkedSalesOrderCode: normalizedSalesOrderCode,
        linkedInvoiceCode: normalizedInvoiceCode,
        linkedJournalCode: 'JRN-2026-001',
        stockReservedOrDeducted: true,
        orderNotes: `Connected with ${normalizedSalesOrderCode} & ${normalizedInvoiceCode}.`,
      };

      batch.set(doc(db, 'workspaces', ctx.workspaceId, 'records', recordId), {
        recordId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        module: 'online_order',
        code: ord.code,
        title: `${ord.productTitle} (x${ord.qty}) — ${payload.customerName}`.slice(0, 160),
        subtitle: `${ord.deliveryMode} · ${ord.shippingCityPin} · Inv: ${normalizedInvoiceCode}`.slice(
          0,
          160
        ),
        status: ord.status,
        category: ord.category.slice(0, 80),
        priority: 'high',
        amount: taxableAmount,
        taxAmount,
        quantity: ord.qty,
        minThreshold: discountAmount,
        balance: ord.settled ? 0 : grandTotal,
        partyName: payload.customerName.slice(0, 120),
        partyEmail: payload.customerEmail.slice(0, 254),
        referenceCode: effectiveCustomerCode,
        dateIso: today,
        notes: serializeOnlineOrderPayload(payload),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      existingCodes.add(ord.code.toUpperCase());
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
        action: 'ecommerce.sample_data_seeded',
        targetType: 'Workspace',
        targetId: ctx.workspaceId,
        summary: `Seeded ${count} ${vConfig.label} E-Commerce & Online Order records connected to Inventory, CRM, Sales, and Invoicing.`,
        severity: 'info',
      });
    }

    return count;
  });
}
