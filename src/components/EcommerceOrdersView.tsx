import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Globe,
  MapPin,
  MessageCircle,
  Monitor,
  Package,
  Plus,
  Receipt,
  Search,
  Share2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tag,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { hasPermission } from '../security/primitives';
import {
  advanceOnlineOrderStatus,
  createOnlineOrderWithIntegratedErpSync,
  evaluateEcommerceAnalytics,
  ONLINE_ORDER_STATUS_LIST,
  ONLINE_PAYMENT_METHOD_LIST,
  parseOnlineOrderPayload,
  parseStorefrontListingPayload,
  seedEcommerceSampleData,
  settleOnlineOrderPayment,
  SHIPPING_DELIVERY_MODE_LIST,
  STOREFRONT_STATUS_LIST,
  upsertStorefrontListing,
} from '../services/ecommerceOrderService';
import { deleteWorkspaceRecord } from '../services/erpService';
import { SUBSCRIPTION_STATE_CATALOG } from '../services/subscriptionDomain';
import type {
  NavigationSectionId,
  OnlineOrderStatus,
  OnlinePaymentMethodSim,
  ShippingDeliveryMode,
  StorefrontListingStatus,
  WorkspaceRecord,
} from '../types/domain';
import {
  ConfirmDestructiveModal,
  EmptyStatePanel,
  FilterToolbar,
  KpiCard,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
} from './ui/DesignSystem';

interface EcommerceOrdersViewProps {
  onNavigate: (section: NavigationSectionId) => void;
}

type EcommerceSubTab = 'catalog' | 'orders' | 'analytics' | 'website';

export const EcommerceOrdersView: React.FC<EcommerceOrdersViewProps> = ({
  onNavigate,
}) => {
  const {
    activeWorkspace,
    businessConfig,
    records,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [activeTab, setActiveTab] = useState<EcommerceSubTab>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('ALL');
  const [seeding, setSeeding] = useState(false);

  // Website & Storefront Builder Preview State
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [websiteCategoryFilter, setWebsiteCategoryFilter] = useState('ALL');
  const [copiedLink, setCopiedLink] = useState(false);

  // Storefront Listing Modal State
  const [showListingModal, setShowListingModal] = useState(false);
  const [editingListing, setEditingListing] = useState<WorkspaceRecord | undefined>(
    undefined
  );
  const [listingProductId, setListingProductId] = useState('');
  const [listingTitle, setListingTitle] = useState('');
  const [listingCategory, setListingCategory] = useState('');
  const [listingBasePrice, setListingBasePrice] = useState('1500');
  const [listingDiscountPct, setListingDiscountPct] = useState('10');
  const [listingDiscountCode, setListingDiscountCode] = useState('STORE10');
  const [listingTaxRatePct, setListingTaxRatePct] = useState('18');
  const [listingMinOrderQty, setListingMinOrderQty] = useState('1');
  const [listingShippingMode, setListingShippingMode] = useState<ShippingDeliveryMode>(
    'Standard Courier (3-5 Days)'
  );
  const [listingDeliveryDays, setListingDeliveryDays] = useState('3');
  const [listingStatus, setListingStatus] =
    useState<StorefrontListingStatus>('Published');
  const [listingHighlight, setListingHighlight] = useState('');
  const [listingNotes, setListingNotes] = useState('');
  const [savingListing, setSavingListing] = useState(false);

  // Create Online Order Modal State
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [orderItemRecordId, setOrderItemRecordId] = useState('');
  const [orderQty, setOrderQty] = useState('1');
  const [orderCustomerId, setOrderCustomerId] = useState('');
  const [orderCustomerName, setOrderCustomerName] = useState('');
  const [orderCustomerEmail, setOrderCustomerEmail] = useState('');
  const [orderCustomerPhone, setOrderCustomerPhone] = useState('+91 98450 11223');
  const [orderAddress, setOrderAddress] = useState(
    '100 Feet Road, Indiranagar Commercial Wing'
  );
  const [orderCityPin, setOrderCityPin] = useState('Bengaluru · 560038');
  const [orderDeliveryMode, setOrderDeliveryMode] = useState<ShippingDeliveryMode>(
    'Standard Courier (3-5 Days)'
  );
  const [orderCarrierName, setOrderCarrierName] = useState(
    'Delhivery / BlueDart Priority'
  );
  const [orderPaymentMethod, setOrderPaymentMethod] =
    useState<OnlinePaymentMethodSim>('Invoice Net-15 (B2B)');
  const [orderSettleImmediately, setOrderSettleImmediately] = useState(true);
  const [orderPromoCode, setOrderPromoCode] = useState('');
  const [orderExtraDiscountPct, setOrderExtraDiscountPct] = useState('0');
  const [orderShippingFee, setOrderShippingFee] = useState('0');
  const [orderNotes, setOrderNotes] = useState('');
  const [savingOrder, setSavingOrder] = useState(false);

  // Inspect Order Fulfillment Modal
  const [inspectedOrder, setInspectedOrder] = useState<WorkspaceRecord | null>(null);
  const [trackingCarrierInput, setTrackingCarrierInput] = useState('');
  const [trackingNumberInput, setTrackingNumberInput] = useState('');
  const [pendingDeleteListing, setPendingDeleteListing] =
    useState<WorkspaceRecord | null>(null);

  const productsList = useMemo(
    () => records.filter((r) => r.module === 'product'),
    [records]
  );
  const customersList = useMemo(
    () => records.filter((r) => r.module === 'customer'),
    [records]
  );
  const storefrontListings = useMemo(
    () => records.filter((r) => r.module === 'storefront_listing'),
    [records]
  );
  const onlineOrders = useMemo(
    () => records.filter((r) => r.module === 'online_order'),
    [records]
  );

  const analytics = useMemo(() => evaluateEcommerceAnalytics(records), [records]);

  const unPublishedProducts = useMemo(() => {
    const listedCodes = new Set(
      storefrontListings.map((l) =>
        parseStorefrontListingPayload(l, records).linkedProductCode.toLowerCase()
      )
    );
    return productsList.filter((p) => !listedCodes.has(p.code.toLowerCase()));
  }, [productsList, storefrontListings, records]);

  const categoriesList = useMemo(() => {
    const set = new Set<string>();
    for (const l of storefrontListings) {
      const meta = parseStorefrontListingPayload(l, records);
      if (meta.storefrontCategory) set.add(meta.storefrontCategory);
    }
    for (const p of productsList) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set);
  }, [storefrontListings, productsList, records]);

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return storefrontListings.filter((lst) => {
      const meta = parseStorefrontListingPayload(lst, records);
      if (
        categoryFilter !== 'ALL' &&
        meta.storefrontCategory.toLowerCase() !== categoryFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        lst.code.toLowerCase().includes(q) ||
        lst.title.toLowerCase().includes(q) ||
        meta.linkedProductCode.toLowerCase().includes(q) ||
        meta.storefrontCategory.toLowerCase().includes(q) ||
        meta.discountCode.toLowerCase().includes(q)
      );
    });
  }, [storefrontListings, records, categoryFilter, searchQuery]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return onlineOrders.filter((ord) => {
      const meta = parseOnlineOrderPayload(ord);
      if (orderStatusFilter !== 'ALL' && ord.status !== orderStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ord.code.toLowerCase().includes(q) ||
        ord.title.toLowerCase().includes(q) ||
        meta.customerName.toLowerCase().includes(q) ||
        meta.customerCode.toLowerCase().includes(q) ||
        meta.trackingNumber.toLowerCase().includes(q) ||
        meta.linkedSalesOrderCode.toLowerCase().includes(q) ||
        meta.linkedInvoiceCode.toLowerCase().includes(q)
      );
    });
  }, [onlineOrders, orderStatusFilter, searchQuery]);

  if (!activeWorkspace || !securityContext) return null;

  const canWrite =
    hasPermission(effectiveRole, 'module:write') && !securityContext.isReadOnly;
  const subMeta = SUBSCRIPTION_STATE_CATALOG[activeWorkspace.subscriptionStatus];

  const handleSeedEcommerce = async () => {
    setSeeding(true);
    try {
      const count = await seedEcommerceSampleData(
        securityContext,
        activeWorkspace.businessType,
        records
      );
      if (count > 0) {
        notify(
          'info',
          'Storefront & Orders Seeded',
          `Populated ${count} ${businessConfig.label} storefront listings and online orders.`
        );
      } else {
        notify(
          'info',
          'Storefront Already Populated',
          'Storefront catalog and online orders are already present in this workspace.'
        );
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setSeeding(false);
    }
  };

  const openCreateListingModal = (prefillProduct?: WorkspaceRecord) => {
    setEditingListing(undefined);
    if (prefillProduct) {
      setListingProductId(prefillProduct.recordId);
      setListingTitle(prefillProduct.title);
      setListingCategory(prefillProduct.category || 'Featured Catalog');
      setListingBasePrice(String(prefillProduct.amount || 1500));
    } else {
      const firstProd = productsList[0];
      setListingProductId(firstProd?.recordId || '');
      setListingTitle(firstProd?.title || '');
      setListingCategory(firstProd?.category || 'Featured Catalog');
      setListingBasePrice(String(firstProd?.amount || 1500));
    }
    setListingDiscountPct('10');
    setListingDiscountCode('ONLINE10');
    setListingTaxRatePct('18');
    setListingMinOrderQty('1');
    setListingShippingMode('Standard Courier (3-5 Days)');
    setListingDeliveryDays('3');
    setListingStatus('Published');
    setListingHighlight('Storefront-ready SKU synced with live warehouse inventory');
    setListingNotes('');
    setShowListingModal(true);
  };

  const openEditListingModal = (listingRec: WorkspaceRecord) => {
    const meta = parseStorefrontListingPayload(listingRec, records);
    setEditingListing(listingRec);
    setListingProductId(meta.linkedProductRecordId);
    setListingTitle(listingRec.title);
    setListingCategory(meta.storefrontCategory);
    setListingBasePrice(String(meta.basePrice));
    setListingDiscountPct(String(meta.discountPct));
    setListingDiscountCode(meta.discountCode);
    setListingTaxRatePct(String(meta.taxRatePct));
    setListingMinOrderQty(String(meta.minOrderQty));
    setListingShippingMode(meta.shippingMode);
    setListingDeliveryDays(String(meta.estimatedDeliveryDays));
    setListingStatus((listingRec.status as StorefrontListingStatus) || 'Published');
    setListingHighlight(meta.shortHighlight);
    setListingNotes(meta.merchandisingNotes);
    setShowListingModal(true);
  };

  const handleSaveListing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingListing(true);
    try {
      const code = await upsertStorefrontListing(
        securityContext,
        {
          existingListingRecord: editingListing,
          productRecordId: listingProductId,
          title: listingTitle,
          storefrontCategory: listingCategory,
          basePrice: Number(listingBasePrice) || 0,
          discountPct: Number(listingDiscountPct) || 0,
          discountCode: listingDiscountCode,
          taxRatePct: Number(listingTaxRatePct) || 18,
          minOrderQty: Number(listingMinOrderQty) || 1,
          shippingMode: listingShippingMode,
          estimatedDeliveryDays: Number(listingDeliveryDays) || 3,
          status: listingStatus,
          shortHighlight: listingHighlight,
          merchandisingNotes: listingNotes,
        },
        records
      );
      setShowListingModal(false);
      notify(
        'info',
        editingListing ? 'Storefront Listing Updated' : 'Storefront Listing Published',
        `Saved ${code} with live Inventory SKU linkage.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingListing(false);
    }
  };

  const openCreateOrderModal = (preselectedItemRec?: WorkspaceRecord) => {
    const defaultItem =
      preselectedItemRec || storefrontListings[0] || productsList[0];
    setOrderItemRecordId(defaultItem?.recordId || '');
    setOrderQty('1');
    const firstCustomer = customersList[0];
    setOrderCustomerId(firstCustomer?.recordId || '');
    setOrderCustomerName(firstCustomer?.title || 'Alpha FinTech Systems Pvt Ltd');
    setOrderCustomerEmail(firstCustomer?.partyEmail || 'v.rao@alpha-enterprise.in');
    setOrderCustomerPhone('+91 98450 11223');
    setOrderAddress('Tower B, Outer Ring Road Commercial Hub');
    setOrderCityPin('Bengaluru · 560103');
    if (defaultItem?.module === 'storefront_listing') {
      const meta = parseStorefrontListingPayload(defaultItem, records);
      setOrderDeliveryMode(meta.shippingMode);
      setOrderPromoCode(meta.discountCode);
      setOrderExtraDiscountPct(String(meta.discountPct));
    } else {
      setOrderDeliveryMode('Standard Courier (3-5 Days)');
      setOrderPromoCode('');
      setOrderExtraDiscountPct('0');
    }
    setOrderCarrierName('Delhivery / BlueDart Priority');
    setOrderPaymentMethod('Invoice Net-15 (B2B)');
    setOrderSettleImmediately(true);
    setOrderShippingFee('0');
    setOrderNotes('');
    setShowOrderModal(true);
  };

  const handleCreateOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOrder(true);
    try {
      const res = await createOnlineOrderWithIntegratedErpSync(
        securityContext,
        {
          listingOrProductRecordId: orderItemRecordId,
          orderQty: Number(orderQty) || 1,
          customerRecordId: orderCustomerId,
          customerName: orderCustomerName,
          customerEmail: orderCustomerEmail,
          customerPhone: orderCustomerPhone,
          shippingAddress: orderAddress,
          shippingCityPin: orderCityPin,
          deliveryMode: orderDeliveryMode,
          carrierName: orderCarrierName,
          paymentMethodSim: orderPaymentMethod,
          settleImmediately: orderSettleImmediately,
          promoCodeInput: orderPromoCode,
          extraDiscountPct: Number(orderExtraDiscountPct) || 0,
          shippingFee: Number(orderShippingFee) || 0,
          orderNotes,
        },
        records
      );
      setShowOrderModal(false);
      setActiveTab('orders');
      notify(
        'info',
        'Online Order Placed & Synced',
        `Created ${res.onlineOrderCode}, deducted Inventory stock, and generated ${res.salesOrderCode} + ${res.invoiceCode}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingOrder(false);
    }
  };

  const openOrderInspector = (ordRec: WorkspaceRecord) => {
    const meta = parseOnlineOrderPayload(ordRec);
    setInspectedOrder(ordRec);
    setTrackingCarrierInput(meta.carrierName);
    setTrackingNumberInput(meta.trackingNumber);
  };

  return (
    <div className="space-y-8">
      {/* Safe Read-Only Expiration Banner */}
      {securityContext.isReadOnly && (
        <div className="border border-amber-500/40 bg-amber-950/20 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-amber-200">
                Safe Read-Only Mode Active ({subMeta.label})
              </div>
              <p className="text-xs text-amber-300/80 mt-0.5">
                {subMeta.operationalImpact} Storefront catalog and online order history remain
                accessible for inspection.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('subscription_billing')}
            className="px-3.5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md whitespace-nowrap cursor-pointer"
          >
            Manage Subscription State
          </button>
        </div>
      )}

      {/* Module Header */}
      <PageHeader
        badge={`${businessConfig.label} · ${businessConfig.terminology.storefrontCatalogEntity} · Domain Settlement`}
        title={businessConfig.terminology.ecommerceSectionLabel}
        description="Storefront-ready product merchandising, promotional discounts, customer-facing online orders, carrier dispatch lifecycle, and atomic synchronization with Inventory, CRM, Sales Orders, GST Invoicing, and Accounting."
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <>
            {storefrontListings.length === 0 && onlineOrders.length === 0 && (
              <button
                type="button"
                disabled={seeding || !canWrite}
                onClick={() => void handleSeedEcommerce()}
                className="px-3.5 py-2 text-xs font-medium text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/10 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {seeding ? 'Seeding...' : `Seed ${businessConfig.label} Storefront`}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={!canWrite}
              onClick={() => openCreateListingModal()}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Tag className="w-3.5 h-3.5" />
              <span>+ Publish Catalog Listing</span>
            </button>
            <button
              type="button"
              disabled={!canWrite}
              onClick={() => openCreateOrderModal()}
              className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>+ Place Online Order</span>
            </button>
          </>
        }
      />

      {/* 6-Card E-Commerce & Online Orders KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
        <KpiCard
          label="Storefront Catalog"
          value={`${analytics.totalStorefrontListings} Listings`}
          sublabel={`${analytics.publishedListingsCount} Live · ${analytics.activePromoListingsCount} Promos`}
          tone="default"
        />
        <KpiCard
          label="Online Orders"
          value={`${analytics.totalOnlineOrders} Orders`}
          sublabel={`${analytics.pendingConfirmationCount} Pending · ${analytics.inFulfillmentOrTransitCount} In Transit`}
          tone="sky"
        />
        <KpiCard
          label="Delivered vs Returned"
          value={`${analytics.deliveredOrdersCount} Delivered`}
          sublabel={`${analytics.cancelledOrdersCount} Cancelled / Restocked`}
          tone="emerald"
        />
        <KpiCard
          label="Gross Online GMV"
          value={`${activeWorkspace.currency} ${analytics.grossOnlineGmv.toLocaleString()}`}
          sublabel={`AOV: ${activeWorkspace.currency} ${analytics.averageOrderValue.toLocaleString()}`}
          tone="default"
        />
        <KpiCard
          label="Settled Online Revenue"
          value={`${activeWorkspace.currency} ${analytics.settledOnlineRevenue.toLocaleString()}`}
          sublabel={`Due: ${activeWorkspace.currency} ${analytics.pendingOnlineReceivables.toLocaleString()}`}
          tone="emerald"
        />
        <KpiCard
          label="Promo Discounts Applied"
          value={`${activeWorkspace.currency} ${analytics.totalDiscountsGranted.toLocaleString()}`}
          sublabel={`${productsList.length} Synced Warehouse SKUs`}
          tone="amber"
        />
      </section>

      {/* Sub-Navigation & Filter Bar */}
      <div className="space-y-4">
        <SegmentedTabs
          tabs={[
            {
              id: 'catalog' as const,
              label: 'Storefront Catalog & Pricing',
              count: storefrontListings.length,
              icon: ShoppingBag,
            },
            {
              id: 'orders' as const,
              label: 'Customer Online Orders & Dispatch',
              count: onlineOrders.length,
              icon: Truck,
            },
            {
              id: 'analytics' as const,
              label: 'Omnichannel Fulfillment & BI',
              icon: BarChart3,
            },
            {
              id: 'website' as const,
              label: 'Public Website & Storefront',
              count: storefrontListings.length,
              icon: Globe,
            },
          ]}
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab)}
          activeTextClass={businessConfig.theme.activeTextClass}
        />

        {activeTab !== 'website' && (
          <FilterToolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search SKU, promo code, customer, order ID, or tracking..."
            filters={
              <>
                {activeTab === 'catalog' && (
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                  >
                    <option value="ALL">All Categories</option>
                    {categoriesList.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}

              {activeTab === 'orders' && (
                <select
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                >
                  <option value="ALL">All Order Lifecycle States</option>
                  {ONLINE_ORDER_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              )}
            </>
          }
        />
        )}
      </div>

      {/* TAB 1: STOREFRONT CATALOG, PRICING & DISCOUNTS */}
      {activeTab === 'catalog' && (
        <div className="space-y-6">
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-medium text-white">
                Published Storefront Merchandising Catalog (Connected to Live Inventory SKUs)
              </div>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-mono text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                <span>Inspect Warehouse Stock ({productsList.length} SKUs)</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            <div className="overflow-hidden rounded-b-lg">
              <table className="w-full text-left border-collapse text-xs table-fixed">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                    <th className="py-3 px-4 w-[120px]">Listing · SKU</th>
                    <th className="py-3 px-4 w-auto">Product & Category</th>
                    <th className="py-3 px-4 w-[100px]">Status</th>
                    <th className="py-3 px-4 w-[100px] text-right">Base</th>
                    <th className="py-3 px-4 w-[140px] text-right">Discount</th>
                    <th className="py-3 px-4 w-[120px] text-right">Price</th>
                    <th className="py-3 px-4 w-[90px] text-right">Stock</th>
                    <th className="py-3 px-4 w-[180px] text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredListings.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        No storefront listings found. Click "+ Publish Catalog Listing" or
                        "Seed {businessConfig.label} Storefront" to publish catalog data.
                      </td>
                    </tr>
                  ) : (
                    filteredListings.map((lst) => {
                      const meta = parseStorefrontListingPayload(lst, records);
                      return (
                        <tr key={lst.recordId} className="hover:bg-slate-800/30">
                          <td className="py-3 px-4 font-mono truncate">
                            <div className="text-white font-semibold truncate">{lst.code}</div>
                            <div className="text-slate-400 truncate">
                              SKU: {meta.linkedProductCode}
                            </div>
                          </td>
                          <td className="py-3 px-4 truncate">
                            <div className="font-medium text-white truncate">{lst.title}</div>
                            <div className="text-slate-400 truncate">
                              {meta.storefrontCategory} · {meta.shippingMode}
                            </div>
                            {meta.shortHighlight && (
                              <div className="text-slate-500 mt-0.5 truncate text-[10px]">
                                {meta.shortHighlight}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono truncate">
                            <StatusBadge status={lst.status} />
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 truncate">
                            {activeWorkspace.currency} {meta.basePrice.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums truncate">
                            {meta.discountPct > 0 ? (
                              <span className="text-amber-400">
                                -{meta.discountPct}%{' '}
                                {meta.discountCode ? `(${meta.discountCode})` : ''}
                              </span>
                            ) : (
                              <span className="text-slate-500">0%</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-white truncate">
                            {activeWorkspace.currency}{' '}
                            {meta.finalStorefrontPrice.toLocaleString()}
                            <div className="text-slate-500 font-normal text-[10px]">
                              +{meta.taxRatePct}% GST
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums truncate">
                            <span
                              className={
                                meta.availableStock <= 0
                                  ? 'text-rose-400'
                                  : meta.availableStock <= 10
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                              }
                            >
                              {meta.availableStock} u
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono truncate">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!canWrite || meta.availableStock <= 0}
                                onClick={() => openCreateOrderModal(lst)}
                                className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer"
                              >
                                Order
                              </button>
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() => openEditListingModal(lst)}
                                className="text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() => setPendingDeleteListing(lst)}
                                className="text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                                title="Remove Storefront Listing"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Unlisted Warehouse Products Ready for 1-Click Storefront Publishing */}
          {unPublishedProducts.length > 0 && (
            <div className="border border-slate-800/80 bg-slate-900/30 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-white">
                    Warehouse Inventory SKUs Available for Storefront Publication (
                    {unPublishedProducts.length})
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Publish existing Inventory SKUs directly to the online catalog without
                    duplicating product records.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {unPublishedProducts.map((prod) => (
                  <div
                    key={prod.recordId}
                    className="p-3.5 bg-slate-950/70 border border-slate-800 rounded flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-slate-400">
                        {prod.code} · Stock: {prod.quantity}
                      </div>
                      <div className="font-medium text-white truncate mt-0.5">
                        {prod.title}
                      </div>
                      <div className="font-mono text-slate-400 mt-0.5">
                        Base: {activeWorkspace.currency} {prod.amount.toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!canWrite}
                      onClick={() => openCreateListingModal(prod)}
                      className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded whitespace-nowrap cursor-pointer disabled:opacity-40"
                    >
                      Publish SKU
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CUSTOMER-FACING ONLINE ORDERS & LIFECYCLE */}
      {activeTab === 'orders' && (
        <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs font-medium text-white">
              Customer Online Orders · Lifecycle & Shipping Fulfillment · Synced with Sales &
              Invoicing
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400">
              <button
                type="button"
                onClick={() => onNavigate('sales_pos')}
                className="hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>Sales Orders</span>
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('invoicing')}
                className="hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>GST Invoices</span>
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('crm')}
                className="hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>CRM Customers</span>
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-b-lg">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[110px]">Order · Date</th>
                  <th className="py-3 px-4 w-auto">Customer & Items</th>
                  <th className="py-3 px-4 w-[180px]">Shipping & Track</th>
                  <th className="py-3 px-4 w-[140px]">Lifecycle</th>
                  <th className="py-3 px-4 w-[110px]">ERP Links</th>
                  <th className="py-3 px-4 w-[100px] text-right">Total</th>
                  <th className="py-3 px-4 w-[100px] text-right">Status</th>
                  <th className="py-3 px-4 w-[140px] text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      No online orders match the current filter. Click "+ Place Online Order"
                      to create one.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((ord) => {
                    const meta = parseOnlineOrderPayload(ord);
                    const isSettled =
                      meta.paymentSettlementStatus === 'Settled & Reconciled' ||
                      ord.balance <= 0;
                    const isCancelled = ord.status === 'Cancelled / Returned';

                    return (
                      <tr key={ord.recordId} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono truncate">
                          <div className="text-white font-semibold truncate">{ord.code}</div>
                          <div className="text-slate-500 truncate text-[10px]">{ord.dateIso}</div>
                        </td>
                        <td className="py-3 px-4 truncate">
                          <div className="font-medium text-white truncate">{meta.customerName}</div>
                          <div className="text-slate-400 font-mono truncate text-[10px]">
                            {meta.customerCode} · {ord.quantity}u
                            {meta.promoCodeApplied ? ` · ${meta.promoCodeApplied}` : ''}
                          </div>
                          <div className="text-slate-500 truncate text-[10px]">
                            {ord.title}
                          </div>
                        </td>
                        <td className="py-3 px-4 truncate">
                          <div className="text-slate-200 truncate">{meta.deliveryMode}</div>
                          <div className="text-slate-400 font-mono truncate text-[10px]">
                            {meta.carrierName}
                            {meta.trackingNumber ? ` · ${meta.trackingNumber}` : ''}
                          </div>
                          <div className="text-slate-500 truncate text-[10px]">{meta.shippingCityPin}</div>
                        </td>
                        <td className="py-3 px-4 font-mono truncate">
                          {!canWrite ? (
                            <span className="text-slate-300 truncate">{ord.status}</span>
                          ) : (
                            <select
                              value={ord.status}
                              onChange={(e) =>
                                void advanceOnlineOrderStatus(
                                  securityContext,
                                  ord,
                                  e.target.value as OnlineOrderStatus,
                                  {},
                                  records
                                )
                                  .then(() =>
                                    notify(
                                      'info',
                                      'Order Lifecycle Updated',
                                      `Updated ${ord.code} to "${e.target.value}".`
                                    )
                                  )
                                  .catch(notifyError)
                              }
                              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-white w-full"
                            >
                              {ONLINE_ORDER_STATUS_LIST.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono truncate text-[10px]">
                          <div className="text-slate-300 truncate">
                            SO: {meta.linkedSalesOrderCode || 'Sync'}
                          </div>
                          <div className="text-slate-400 truncate">
                            INV: {meta.linkedInvoiceCode || 'Sync'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums truncate">
                          <div className="text-white font-semibold truncate">
                            {activeWorkspace.currency} {meta.grandTotal.toLocaleString()}
                          </div>
                          {meta.discountAmount > 0 && (
                            <div className="text-amber-400 text-[10px] truncate">
                              -{activeWorkspace.currency}{' '}
                              {meta.discountAmount.toLocaleString()}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono truncate">
                          <div
                            className={`truncate ${
                              isCancelled
                                ? 'text-rose-400'
                                : isSettled
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {isCancelled
                              ? 'Void'
                              : isSettled
                              ? 'Settled'
                              : 'Pending'}
                          </div>
                          <div className="text-slate-500 text-[10px] truncate">{meta.paymentMethodSim}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono truncate">
                          <div className="inline-flex items-center gap-2">
                            {!isSettled && !isCancelled && (
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() =>
                                  void settleOnlineOrderPayment(
                                    securityContext,
                                    ord,
                                    records
                                  )
                                    .then(() =>
                                      notify(
                                        'info',
                                        'Online Order Payment Settled',
                                        `Reconciled ${ord.code}, marked ${meta.linkedInvoiceCode} Paid, and posted Bank/AR journal.`
                                      )
                                    )
                                    .catch(notifyError)
                                }
                                className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer"
                              >
                                Settle
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openOrderInspector(ord)}
                              className="text-slate-300 hover:text-white cursor-pointer"
                            >
                              Inspect
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: OMNICHANNEL FULFILLMENT & BI ANALYTICS */}
      {activeTab === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Storefront Revenue by Category
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Aggregated from active customer-facing online orders.
                </p>
              </div>
              <ShoppingBag className="w-4 h-4 text-emerald-400" />
            </div>

            {analytics.categoryBreakdown.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No category sales recorded yet.
              </div>
            ) : (
              <div className="space-y-3">
                {analytics.categoryBreakdown.map((item) => (
                  <div
                    key={item.category}
                    className="p-3.5 bg-slate-950/70 border border-slate-800 rounded flex items-center justify-between text-xs font-mono"
                  >
                    <div>
                      <div className="text-white font-sans font-medium">
                        {item.category}
                      </div>
                      <div className="text-slate-400 mt-0.5">
                        {item.ordersCount} Orders · {item.unitsSold} Units Dispatched
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-emerald-400 font-semibold tabular-nums">
                        {activeWorkspace.currency} {item.revenue.toLocaleString()}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Cross-Module ERP Synchronization Ledger
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Every online order connects directly to Inventory, CRM, Sales, Invoicing,
                  and Accounting without duplicate silos.
                </p>
              </div>
              <BarChart3 className="w-4 h-4 text-emerald-400" />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">Inventory & Stock</div>
                <div className="text-white font-semibold mt-1">
                  {productsList.length} Synced SKUs
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open Inventory</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('sales_pos')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">Commercial Sales Orders</div>
                <div className="text-white font-semibold mt-1">
                  {records.filter((r) => r.module === 'sales_order').length} Orders
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open Sales & POS</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('invoicing')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">GST Tax Invoices</div>
                <div className="text-white font-semibold mt-1">
                  {records.filter((r) => r.module === 'invoice').length} Invoices
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open Invoicing</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('reports_ai')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">BI Reports & Analytics</div>
                <div className="text-white font-semibold mt-1">
                  GMV & Attribution BI
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open Reports & AI</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PUBLIC BUSINESS WEBSITE & STOREFRONT PREVIEW */}
      {activeTab === 'website' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 bg-slate-900/60 border border-slate-800 rounded-lg">
            <div>
              <h2 className="text-sm font-semibold text-white inline-flex items-center gap-2">
                <Globe className="w-4 h-4 text-emerald-400" />
                <span>Live Public Business Website & Storefront Preview</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Automatically generated from your active workspace profile, catalog listings, and pricing. Ready for customers.
              </p>
            </div>
            <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
              <div className="bg-slate-950 border border-slate-800 rounded-lg p-1 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`px-3 py-1 rounded text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    previewDevice === 'desktop'
                      ? 'bg-emerald-600 text-white font-medium'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Desktop View</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`px-3 py-1 rounded text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    previewDevice === 'mobile'
                      ? 'bg-emerald-600 text-white font-medium'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mobile View</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const url = `https://${activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.nexvora.app`;
                  navigator.clipboard.writeText(url);
                  setCopiedLink(true);
                  notify('info', 'Website Link Copied', `Copied ${url} to clipboard.`);
                  setTimeout(() => setCopiedLink(false), 3000);
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs rounded font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied Link' : 'Copy Store URL'}</span>
              </button>

              <a
                href={`https://wa.me/${(activeWorkspace.contactPhone || '+919845011223').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                  `Hello ${activeWorkspace.name}, I am visiting your online storefront catalog and would like to inquire about products.`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Test WhatsApp Chat</span>
              </a>
            </div>
          </div>

          {/* Website Frame Container */}
          <div className="flex justify-center">
            <div
              className={`transition-all duration-300 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden shadow-2xl ${
                previewDevice === 'mobile' ? 'w-full max-w-sm' : 'w-full'
              }`}
            >
              {/* Browser Address Bar Header */}
              <div className="bg-slate-900 border-b border-slate-800 px-4 py-2.5 flex items-center justify-between text-xs font-mono text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span>
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span>
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
                  <span className="ml-2 bg-slate-950 border border-slate-800 px-3 py-1 rounded text-slate-300 select-all">
                    https://{activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.nexvora.app
                  </span>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>SSL Secured · Live Catalog</span>
                </div>
              </div>

              {/* Simulated Website Body */}
              <div className="bg-slate-950 text-slate-100 min-h-[600px] font-sans">
                {/* Website Header */}
                <header className="border-b border-slate-800 bg-slate-900/80 px-6 py-4 flex items-center justify-between">
                  <div>
                    <h1 className="text-base font-bold text-white tracking-tight">{activeWorkspace.name}</h1>
                    <p className="text-xs text-slate-400">{activeWorkspace.taxId ? `GST: ${activeWorkspace.taxId}` : 'Authorized Merchant Storefront'}</p>
                  </div>
                  <div className="hidden sm:flex items-center gap-4 text-xs">
                    <span className="text-slate-300">{activeWorkspace.contactEmail}</span>
                    <a
                      href={`https://wa.me/${(activeWorkspace.contactPhone || '+919845011223').replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 bg-emerald-600 text-white font-medium rounded-full inline-flex items-center gap-1.5 hover:bg-emerald-500"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp Order</span>
                    </a>
                  </div>
                </header>

                {/* Hero Section */}
                <section className="px-6 py-10 sm:py-14 bg-gradient-to-b from-slate-900/60 to-slate-950 border-b border-slate-800 text-center space-y-4">
                  <span className="px-3 py-1 bg-emerald-950/80 border border-emerald-800/60 text-emerald-300 text-xs font-mono rounded-full inline-block">
                    {businessConfig.label} · Official Storefront
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                    Quality Products & Professional Services
                  </h2>
                  <p className="text-sm text-slate-300 max-w-xl mx-auto">
                    Browse our live catalog, check real-time stock availability, and place orders directly with verified instant invoicing and courier dispatch.
                  </p>
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                    <a
                      href="#catalog-grid"
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs rounded-lg inline-flex items-center gap-1.5"
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>Explore Catalog ({storefrontListings.length})</span>
                    </a>
                    <a
                      href={`https://wa.me/${(activeWorkspace.contactPhone || '+919845011223').replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-medium text-xs rounded-lg inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-4 h-4 text-emerald-400" />
                      <span>Contact on WhatsApp</span>
                    </a>
                  </div>
                </section>

                {/* Catalog Grid Section */}
                <section id="catalog-grid" className="p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">Featured Products & Services</h3>
                      <p className="text-xs text-slate-400">Live synced with enterprise inventory and pricing rules</p>
                    </div>
                    <select
                      value={websiteCategoryFilter}
                      onChange={(e) => setWebsiteCategoryFilter(e.target.value)}
                      className="px-3 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded text-slate-200"
                    >
                      <option value="ALL">All Categories</option>
                      {categoriesList.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {storefrontListings
                      .filter((lst) => {
                        const meta = parseStorefrontListingPayload(lst, records);
                        if (websiteCategoryFilter !== 'ALL' && meta.storefrontCategory.toLowerCase() !== websiteCategoryFilter.toLowerCase()) {
                          return false;
                        }
                        return true;
                      })
                      .map((lst) => {
                        const meta = parseStorefrontListingPayload(lst, records);
                        return (
                          <div
                            key={lst.recordId}
                            className="bg-slate-900/60 border border-slate-800 hover:border-slate-700 rounded-lg p-4 flex flex-col justify-between space-y-4"
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-xs">
                                <span className="px-2 py-0.5 bg-slate-800 text-slate-300 font-mono rounded">
                                  {meta.storefrontCategory}
                                </span>
                                <span className="text-emerald-400 font-mono font-medium">
                                  {meta.availableStock > 0 ? `${meta.availableStock} in stock` : 'Out of Stock'}
                                </span>
                              </div>
                              <h4 className="text-sm font-bold text-white">{lst.title}</h4>
                              <p className="text-xs text-slate-400 line-clamp-2">
                                {meta.shortHighlight || lst.notes || 'High-grade commercial SKU ready for prompt dispatch.'}
                              </p>
                            </div>

                            <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                              <div>
                                <div className="text-xs text-slate-400 line-through font-mono">
                                  {activeWorkspace.currency} {meta.basePrice.toLocaleString()}
                                </div>
                                <div className="text-sm font-extrabold text-white font-mono">
                                  {activeWorkspace.currency} {meta.finalStorefrontPrice.toLocaleString()}
                                </div>
                              </div>
                              <a
                                href={`https://wa.me/${(activeWorkspace.contactPhone || '+919845011223').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                                  `Hi, I would like to order "${lst.title}" (SKU: ${lst.code}) priced at ${activeWorkspace.currency} ${meta.finalStorefrontPrice}. Please confirm availability.`
                                )}`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium rounded inline-flex items-center gap-1 cursor-pointer"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>Order via WhatsApp</span>
                              </a>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </section>

                {/* Business Information & Hours */}
                <section className="p-6 bg-slate-900/40 border-t border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                  <div className="space-y-2">
                    <div className="font-semibold text-white inline-flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-emerald-400" />
                      <span>Opening Hours</span>
                    </div>
                    <p className="text-slate-400">Monday — Saturday: 9:00 AM – 7:00 PM</p>
                    <p className="text-slate-400">Sunday: Closed / Support via Email</p>
                  </div>
                  <div className="space-y-2">
                    <div className="font-semibold text-white inline-flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-emerald-400" />
                      <span>Business Location</span>
                    </div>
                    <p className="text-slate-400">{activeWorkspace.address || 'Commercial Hub, Business District'}</p>
                    <p className="text-slate-400">Email: {activeWorkspace.contactEmail}</p>
                  </div>
                  <div className="space-y-2">
                    <div className="font-semibold text-white inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      <span>Verified Business</span>
                    </div>
                    <p className="text-slate-400">Tax ID / GSTIN: {activeWorkspace.taxId || 'Registered'}</p>
                    <p className="text-slate-400 font-mono">Currency: {activeWorkspace.currency}</p>
                  </div>
                </section>

                {/* Website Footer */}
                <footer className="px-6 py-4 bg-slate-900 border-t border-slate-800 text-center text-xs text-slate-500">
                  <p>© {new Date().getFullYear()} {activeWorkspace.name}. All rights reserved. Powered by NEXVORA Business Operating Platform.</p>
                </footer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Storefront Listing Create / Edit Modal */}
      {showListingModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-white">
                {editingListing
                  ? `Edit Storefront Listing (${editingListing.code})`
                  : 'Publish Storefront Product Listing'}
              </h2>
              <button
                type="button"
                onClick={() => setShowListingModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveListing} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Link to Existing Inventory SKU (No Duplicate Product Created)
                  </label>
                  <select
                    value={listingProductId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setListingProductId(pid);
                      const found = productsList.find((p) => p.recordId === pid);
                      if (found && !editingListing) {
                        setListingTitle(found.title);
                        setListingCategory(found.category || 'Featured Catalog');
                        setListingBasePrice(String(found.amount || 1500));
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">Standalone Storefront Catalog Item</option>
                    {productsList.map((p) => (
                      <option key={p.recordId} value={p.recordId}>
                        {p.code} — {p.title} (Stock: {p.quantity} · ₹{p.amount})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Storefront Display Title *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={listingTitle}
                    onChange={(e) => setListingTitle(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Storefront Category</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={listingCategory}
                    onChange={(e) => setListingCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Catalog Status</label>
                  <select
                    value={listingStatus}
                    onChange={(e) =>
                      setListingStatus(e.target.value as StorefrontListingStatus)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {STOREFRONT_STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Base List Price ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={listingBasePrice}
                    onChange={(e) => setListingBasePrice(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Promotional Discount (%)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min={0}
                    max={80}
                    value={listingDiscountPct}
                    onChange={(e) => setListingDiscountPct(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Promo / Coupon Code</label>
                  <input
                    type="text"
                    maxLength={30}
                    value={listingDiscountCode}
                    onChange={(e) => setListingDiscountCode(e.target.value.toUpperCase())}
                    placeholder="e.g. LAUNCH10"
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">GST Tax Rate (%)</label>
                  <input
                    type="number"
                    step="1"
                    min={0}
                    max={28}
                    value={listingTaxRatePct}
                    onChange={(e) => setListingTaxRatePct(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Default Shipping Mode
                  </label>
                  <select
                    value={listingShippingMode}
                    onChange={(e) =>
                      setListingShippingMode(e.target.value as ShippingDeliveryMode)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {SHIPPING_DELIVERY_MODE_LIST.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Estimated Delivery SLA (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={listingDeliveryDays}
                    onChange={(e) => setListingDeliveryDays(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Storefront Merchandising Highlight
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={listingHighlight}
                    onChange={(e) => setListingHighlight(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowListingModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingListing}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {savingListing ? 'Saving...' : 'Save Storefront Listing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Place Customer Online Order Modal */}
      {showOrderModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Place Customer-Facing Online Order (Unified ERP Checkout)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Atomically reserves/deducts Inventory stock and creates linked Sales Order,
                  GST Invoice, and Double-Entry Journal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOrderModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateOrderSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Select Storefront Listing or Inventory SKU *
                  </label>
                  <select
                    required
                    value={orderItemRecordId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setOrderItemRecordId(id);
                      const lst = storefrontListings.find((l) => l.recordId === id);
                      if (lst) {
                        const meta = parseStorefrontListingPayload(lst, records);
                        setOrderDeliveryMode(meta.shippingMode);
                        setOrderPromoCode(meta.discountCode);
                        setOrderExtraDiscountPct(String(meta.discountPct));
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {storefrontListings.map((lst) => {
                      const meta = parseStorefrontListingPayload(lst, records);
                      return (
                        <option key={lst.recordId} value={lst.recordId}>
                          [Storefront] {lst.code} — {lst.title} ({activeWorkspace.currency}{' '}
                          {meta.finalStorefrontPrice.toLocaleString()} · Stock:{' '}
                          {meta.availableStock})
                        </option>
                      );
                    })}
                    {productsList.map((prd) => (
                      <option key={prd.recordId} value={prd.recordId}>
                        [Warehouse SKU] {prd.code} — {prd.title} ({activeWorkspace.currency}{' '}
                        {prd.amount.toLocaleString()} · Stock: {prd.quantity})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Order Quantity *</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={orderQty}
                    onChange={(e) => setOrderQty(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Promo Discount (%) Applied
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={orderExtraDiscountPct}
                    onChange={(e) => setOrderExtraDiscountPct(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Link Existing CRM Customer (Optional)
                  </label>
                  <select
                    value={orderCustomerId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setOrderCustomerId(cid);
                      const found = customersList.find((c) => c.recordId === cid);
                      if (found) {
                        setOrderCustomerName(found.title);
                        setOrderCustomerEmail(found.partyEmail);
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">-- New or Custom Buyer --</option>
                    {customersList.map((c) => (
                      <option key={c.recordId} value={c.recordId}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Customer / Account Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={orderCustomerName}
                    onChange={(e) => setOrderCustomerName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Customer Email</label>
                  <input
                    type="email"
                    maxLength={254}
                    value={orderCustomerEmail}
                    onChange={(e) => setOrderCustomerEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Contact Phone</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={orderCustomerPhone}
                    onChange={(e) => setOrderCustomerPhone(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Shipping / Delivery Street Address *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={orderAddress}
                    onChange={(e) => setOrderAddress(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">City & PIN / Postal Code</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={orderCityPin}
                    onChange={(e) => setOrderCityPin(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Shipping / Delivery Mode</label>
                  <select
                    value={orderDeliveryMode}
                    onChange={(e) =>
                      setOrderDeliveryMode(e.target.value as ShippingDeliveryMode)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {SHIPPING_DELIVERY_MODE_LIST.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Logistics Carrier / Dispatch Fleet
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={orderCarrierName}
                    onChange={(e) => setOrderCarrierName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Domain Settlement Mode (No External Gateway)
                  </label>
                  <select
                    value={orderPaymentMethod}
                    onChange={(e) =>
                      setOrderPaymentMethod(e.target.value as OnlinePaymentMethodSim)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {ONLINE_PAYMENT_METHOD_LIST.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                  <input
                    id="settle-immediately-checkbox"
                    type="checkbox"
                    checked={orderSettleImmediately}
                    onChange={(e) => setOrderSettleImmediately(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950"
                  />
                  <label
                    htmlFor="settle-immediately-checkbox"
                    className="text-slate-300 cursor-pointer"
                  >
                    Mark payment settled immediately (marks linked GST Invoice as Paid and
                    posts Bank/AR settlement journal)
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowOrderModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingOrder}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {savingOrder
                    ? 'Processing Order...'
                    : 'Confirm Order & Sync Inventory/Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect Order Fulfillment, Shipping & Cross-Module Links Modal */}
      {inspectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          {(() => {
            const meta = parseOnlineOrderPayload(inspectedOrder);
            return (
              <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between border-b border-slate-800 pb-3">
                  <div>
                    <div className="text-xs font-mono text-emerald-400">
                      ONLINE ORDER FULFILLMENT & ERP LEDGER · {inspectedOrder.code}
                    </div>
                    <h2 className="text-base font-semibold text-white mt-0.5">
                      {inspectedOrder.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedOrder(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded space-y-1.5">
                    <div className="text-slate-400 font-mono">Customer & Destination</div>
                    <div className="text-white font-semibold">{meta.customerName}</div>
                    <div className="text-slate-300">{meta.shippingAddress}</div>
                    <div className="text-slate-400 font-mono">{meta.shippingCityPin}</div>
                    <div className="text-slate-400 font-mono">
                      {meta.customerEmail} · {meta.customerPhone}
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded space-y-1.5 font-mono">
                    <div className="text-slate-400">Connected ERP Documents</div>
                    <div className="text-white">
                      Customer Code: <span className="text-emerald-400">{meta.customerCode}</span>
                    </div>
                    <div className="text-white">
                      Sales Order:{' '}
                      <span className="text-emerald-400">
                        {meta.linkedSalesOrderCode || 'Synced'}
                      </span>
                    </div>
                    <div className="text-white">
                      GST Invoice:{' '}
                      <span className="text-emerald-400">
                        {meta.linkedInvoiceCode || 'Synced'}
                      </span>
                    </div>
                    <div className="text-white">
                      Accounting Journal:{' '}
                      <span className="text-emerald-400">
                        {meta.linkedJournalCode || 'Posted'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Carrier & Tracking Updater */}
                <div className="p-4 bg-slate-950/70 border border-slate-800 rounded space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-white inline-flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-emerald-400" />
                      <span>Shipping & Carrier Dispatch Details</span>
                    </div>
                    <span className="font-mono text-slate-400">
                      Est. Delivery: {meta.estimatedDeliveryDateIso}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-slate-400 mb-1">Carrier Name</label>
                      <input
                        type="text"
                        value={trackingCarrierInput}
                        onChange={(e) => setTrackingCarrierInput(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">AWB / Tracking Code</label>
                      <input
                        type="text"
                        value={trackingNumberInput}
                        onChange={(e) => setTrackingNumberInput(e.target.value)}
                        className="w-full px-3 py-1.5 font-mono bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!canWrite}
                      onClick={() =>
                        void advanceOnlineOrderStatus(
                          securityContext,
                          inspectedOrder,
                          inspectedOrder.status as OnlineOrderStatus,
                          {
                            carrierName: trackingCarrierInput,
                            trackingNumber: trackingNumberInput,
                          },
                          records
                        )
                          .then(() => {
                            notify(
                              'info',
                              'Carrier Tracking Saved',
                              `Updated shipment tracking for ${inspectedOrder.code}.`
                            );
                            setInspectedOrder(null);
                          })
                          .catch(notifyError)
                      }
                      className="px-3 py-1.5 font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded cursor-pointer disabled:opacity-40"
                    >
                      Save Tracking Info
                    </button>
                  </div>
                </div>

                {/* Quick Cross-Module Navigation Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedOrder(null);
                        onNavigate('sales_pos');
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                    >
                      View Sales Order
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedOrder(null);
                        onNavigate('invoicing');
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                    >
                      View GST Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedOrder(null);
                        onNavigate('inventory');
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                    >
                      View Stock Movement
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedOrder(null)}
                    className="px-4 py-1.5 text-slate-400 hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      <ConfirmDestructiveModal
        open={Boolean(pendingDeleteListing)}
        title="Remove Storefront Listing"
        recordLabel={
          pendingDeleteListing
            ? `${pendingDeleteListing.code} — ${pendingDeleteListing.title}`
            : undefined
        }
        description="This catalog listing will be removed from the online storefront. The underlying warehouse Inventory SKU will not be deleted."
        confirmLabel="Remove Listing"
        onCancel={() => setPendingDeleteListing(null)}
        onConfirm={() => {
          if (!pendingDeleteListing) return;
          const target = pendingDeleteListing;
          setPendingDeleteListing(null);
          void deleteWorkspaceRecord(securityContext, target).catch(notifyError);
        }}
      />
    </div>
  );
};

export default EcommerceOrdersView;
