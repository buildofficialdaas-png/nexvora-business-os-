/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora — Executive Business Operating System Dashboard
 * Dynamic multi-tenant executive dashboard featuring financial vitals, real-time revenue analytics,
 * industry-adaptive local procurement modal, PWA installation controls, and security posture.
 */

import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  DollarSign,
  Package,
  PackagePlus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  X,
  Zap,
  Layers,
} from 'lucide-react';

import { NexvoraLogo } from './ui/NexvoraLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { MultiUnitConsoleModal } from './MultiUnitConsoleModal';
import { getIndustryProcurementPreset } from '../config/procurementPresets';
import { useTenant } from '../context/TenantContext';
import { useTheme } from '../context/ThemeContext';
import { recordLocalUnbilledPurchase, calculateRevenueComparison } from '../services/erpService';
import { getPlanEntitlements, meetsPlanTier } from '../config/subscriptionPlans';
import { computeWorkspaceGstSummary } from '../lib/indiaBusiness';
import { calculateTrialMetrics } from '../services/subscriptionDomain';
import type { NavigationSectionId } from '../types/domain';

export interface DashboardViewProps {
  onNavigate: (section: NavigationSectionId, options?: { openCreate?: boolean }) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const {
    user,
    activeWorkspace,
    businessConfig,
    records,
    securityContext,
    notify,
    notifyError,
  } = useTenant();
  const { theme } = useTheme();

  const [showMultiUnitModal, setShowMultiUnitModal] = useState(false);

  const welcomeName = useMemo(() => {
    const raw = user?.displayName?.trim() || user?.email?.split('@')[0]?.trim() || 'Founder';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [user?.displayName, user?.email]);

  // Industry-Aware Procurement Preset Registry
  const procurementPreset = useMemo(
    () => getIndustryProcurementPreset(activeWorkspace?.businessType),
    [activeWorkspace?.businessType]
  );

  // Quick Unbilled Local Procurement Modal State (Industry Adaptive)
  const [showQuickCashPurchase, setShowQuickCashPurchase] = useState(false);
  const [quickItemName, setQuickItemName] = useState(procurementPreset.defaultItemName);
  const [quickQty, setQuickQty] = useState(procurementPreset.defaultQty);
  const [quickUnit, setQuickUnit] = useState(procurementPreset.defaultUnit);
  const [quickCashPaid, setQuickCashPaid] = useState(procurementPreset.defaultCashPaid);
  const [quickVendor, setQuickVendor] = useState(procurementPreset.defaultVendor);
  const [quickBenchmarkRate, setQuickBenchmarkRate] = useState(procurementPreset.defaultBenchmarkRate);
  const [quickWeighVerified, setQuickWeighVerified] = useState(true);
  const [quickStaffVerifier, setQuickStaffVerifier] = useState(procurementPreset.verifierLabel);
  const [quickPurchasing, setQuickPurchasing] = useState(false);

  const handleOpenQuickCashPurchase = () => {
    const preset = getIndustryProcurementPreset(activeWorkspace?.businessType);
    setQuickItemName(preset.defaultItemName);
    setQuickQty(preset.defaultQty);
    setQuickUnit(preset.defaultUnit);
    setQuickBenchmarkRate(preset.defaultBenchmarkRate);
    setQuickCashPaid(preset.defaultCashPaid);
    setQuickVendor(preset.defaultVendor);
    setQuickStaffVerifier(preset.verifierLabel);
    setQuickWeighVerified(true);
    setShowQuickCashPurchase(true);
  };

  const handleQuickCashPurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !securityContext) return;
    setQuickPurchasing(true);

    try {
      const res = await recordLocalUnbilledPurchase(
        securityContext,
        {
          itemName: quickItemName.trim(),
          quantity: Number(quickQty) || 1,
          unit: quickUnit,
          totalCashPaid: Number(quickCashPaid) || 0,
          vendorOrSource: quickVendor.trim() || 'Local Cash Vendor',
          mandiBenchmarkRate: Number(quickBenchmarkRate) || 0,
          weighScaleVerified: quickWeighVerified,
          verifiedByStaff: quickStaffVerifier.trim() || 'Storekeeper',
        },
        records
      );

      if (res.isPriceInflated) {
        notify(
          'warning',
          '⚠️ Tampering Alert: Price Inflation Flagged',
          `Rate ₹${((Number(quickCashPaid) || 0) / (Number(quickQty) || 1)).toFixed(2)}/${quickUnit} is +${res.priceVariancePct}% above standard rate ₹${quickBenchmarkRate}. Flagged for Owner Audit.`
        );
      } else {
        notify(
          'info',
          'Stock & Cash In Hand Updated',
          `Added +${quickQty} ${quickUnit} of ${quickItemName} to Inventory. Deducted ₹${quickCashPaid} cash paid from Gulla/Cash in Hand.`
        );
      }
      setShowQuickCashPurchase(false);
    } catch (err) {
      notifyError(err);
    } finally {
      setQuickPurchasing(false);
    }
  };

  // Metrics Calculation
  const metrics = useMemo(() => {
    let receivables = 0;
    let paidRevenue = 0;
    let expenses = 0;
    let productsCount = 0;
    let lowStockCount = 0;
    let customersCount = 0;
    let leadsCount = 0;
    let bomsCount = 0;
    let activeProductionCount = 0;
    let tasksCount = 0;
    let ordersCount = 0;
    let ticketsCount = 0;

    let hasFinancialEntries = false;

    for (const r of records) {
      if (r.status === 'Cancelled' || r.status === 'Void') continue;
      if (r.module === 'invoice') {
        hasFinancialEntries = true;
        const openBal = Math.max(0, r.balance || 0);
        receivables += openBal;
        if (r.status === 'Paid' || openBal === 0) {
          paidRevenue += Math.max(0, r.amount || 0);
        } else {
          const gross = Math.max(0, (r.amount || 0) + (r.taxAmount || 0));
          const collectedGross = Math.max(0, gross - openBal);
          paidRevenue += Math.min(Math.max(0, r.amount || 0), collectedGross);
        }
      } else if (r.module === 'pos_receipt' || r.module === 'online_order') {
        hasFinancialEntries = true;
        paidRevenue += Math.max(0, r.amount || 0);
      } else if (r.module === 'expense' || r.module === 'vendor_bill') {
        hasFinancialEntries = true;
        expenses += Math.max(0, r.amount || 0);
      } else if (r.module === 'purchase_order') {
        hasFinancialEntries = true;
      } else if (r.module === 'product') {
        productsCount++;
        if ((r.quantity || 0) <= (r.minThreshold || 5)) lowStockCount++;
      } else if (r.module === 'customer') {
        customersCount++;
      } else if (r.module === 'lead') {
        leadsCount++;
      } else if (r.module === 'bom') {
        bomsCount++;
      } else if (r.module === 'production_order') {
        if (r.status === 'in_progress' || r.status === 'scheduled') activeProductionCount++;
      } else if (r.module === 'task') {
        tasksCount++;
      } else if (r.module === 'sales_order') {
        ordersCount++;
      } else if (r.module === 'support_ticket') {
        ticketsCount++;
      }
    }

    const netOperatingProfit = hasFinancialEntries ? paidRevenue - expenses : 0;
    const revComp = hasFinancialEntries
      ? calculateRevenueComparison(records)
      : { currentMonthRevenue: 0, lastMonthRevenue: 0, pctChange: 0 };

    return {
      hasFinancialEntries,
      receivables: hasFinancialEntries ? receivables : 0,
      paidRevenue: hasFinancialEntries ? paidRevenue : 0,
      expenses: hasFinancialEntries ? expenses : 0,
      netOperatingProfit,
      productsCount,
      lowStockCount,
      customersCount,
      leadsCount,
      bomsCount,
      activeProductionCount,
      tasksCount,
      ordersCount,
      ticketsCount,
      revComp,
    };
  }, [records]);

  const entitlements = useMemo(
    () =>
      getPlanEntitlements(
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus
      ),
    [activeWorkspace?.planId, activeWorkspace?.subscriptionStatus]
  );

  const subMeta = calculateTrialMetrics(
    activeWorkspace?.trialStartsAtMs || Date.now(),
    activeWorkspace?.trialEndsAtMs || Date.now() + 14 * 86400000
  );

  const formatInr = (val: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(val);

  // Weekly Revenue Analytics Chart Data
  const weeklyActivityData = useMemo(() => {
    const days: { day: string; fullDate: string; revenue: number; expenses: number }[] = [];
    const now = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const isoDate = d.toISOString().slice(0, 10);
      const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
      const displayDate = `${dayName} ${d.getMonth() + 1}/${d.getDate()}`;

      let rev = 0;
      let exp = 0;
      for (const r of records) {
        if (r.status === 'Cancelled' || r.status === 'Void') continue;
        let recDate = r.dateIso ? r.dateIso.slice(0, 10) : '';
        if (!recDate) {
          if (typeof r.createdAt === 'string') {
            recDate = r.createdAt.slice(0, 10);
          } else if (r.createdAt && typeof r.createdAt === 'object' && 'toDate' in (r.createdAt as Record<string, unknown>)) {
            recDate = (r.createdAt as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
          }
        }
        if (recDate === isoDate) {
          if (r.module === 'invoice' || r.module === 'pos_receipt' || r.module === 'online_order') {
            rev += Math.max(0, r.amount || 0);
          } else if (r.module === 'expense' || r.module === 'vendor_bill') {
            exp += Math.max(0, r.amount || 0);
          }
        }
      }

      days.push({
        day: displayDate,
        fullDate: isoDate,
        revenue: rev,
        expenses: exp,
      });
    }

    return days;
  }, [records]);

  const hasGrowthTier = meetsPlanTier(entitlements.tier, 'growth');

  const gstSummaryForCard = useMemo(
    () =>
      metrics.hasFinancialEntries
        ? computeWorkspaceGstSummary(records, activeWorkspace?.taxId || '27')
        : null,
    [metrics.hasFinancialEntries, records, activeWorkspace?.taxId]
  );

  const quickModules = [
    {
      id: 'invoicing' as NavigationSectionId,
      title: entitlements.gstInvoicingIncluded
        ? 'GST Invoicing & Retainers'
        : 'Basic Billing & Receipts',
      metric: `${formatInr(metrics.receivables)} due`,
      subtitle: entitlements.gstInvoicingIncluded
        ? 'Tax invoices, receipts, and recurring schedules'
        : 'Basic customer bills & payment receipts (Non-GST)',
      category: 'CORE_ERP',
    },
    {
      id: 'taxation_gst' as NavigationSectionId,
      title: entitlements.gstInvoicingIncluded
        ? 'Taxation & GST (ITC Ledger)'
        : 'Basic Bill of Supply',
      metric: entitlements.gstInvoicingIncluded
        ? gstSummaryForCard
          ? gstSummaryForCard.position === 'REFUNDABLE'
            ? `${formatInr(gstSummaryForCard.netTaxRefundable)} refundable`
            : `${formatInr(gstSummaryForCard.netTaxPayable)} payable`
          : '₹0 net GST'
        : 'Starter Non-GST Bill of Supply',
      subtitle: entitlements.gstInvoicingIncluded
        ? 'Input vs Output CGST/SGST/IGST/UTGST & GST Returns'
        : 'Non-GST bills · Upgrade to Growth for CGST/SGST/IGST',
      category: 'CORE_ERP',
    },
    {
      id: 'accounting' as NavigationSectionId,
      title: 'Double-Entry Accounting',
      metric: hasGrowthTier ? `Net ${formatInr(metrics.netOperatingProfit)}` : 'Locked · Growth+',
      subtitle: 'General ledger, balanced debits/credits & P&L',
      category: 'CORE_ERP',
    },
    {
      id: 'crm' as NavigationSectionId,
      title: 'Customer Directory & Deals',
      metric: hasGrowthTier
        ? `${metrics.customersCount} accounts · ${metrics.leadsCount} deals`
        : 'Locked · Growth+',
      subtitle: businessConfig.terminology.customerEntity,
      category: 'CORE_ERP',
    },
    {
      id: 'sales_pos' as NavigationSectionId,
      title: 'Quotations, Orders & POS',
      metric: hasGrowthTier ? 'Fast POS & 1-click orders' : 'Locked · Growth+',
      subtitle: businessConfig.terminology.orderEntity,
      category: 'CORE_ERP',
    },
    {
      id: 'purchasing' as NavigationSectionId,
      title: 'Purchasing & 3-Way Match',
      metric: hasGrowthTier ? 'PO → GRN → Vendor Bill' : 'Locked · Growth+',
      subtitle: 'Spend reconciliation and supplier bills',
      category: 'CORE_ERP',
    },
    {
      id: 'inventory' as NavigationSectionId,
      title: 'Inventory & Stock Reorders',
      metric: hasGrowthTier
        ? Number.isFinite(entitlements.maxInventoryItems)
          ? `${metrics.productsCount} / ${entitlements.maxInventoryItems} SKUs · ${metrics.lowStockCount} low`
          : `${metrics.productsCount} SKUs · ${metrics.lowStockCount} low stock`
        : 'Locked · Growth+',
      subtitle: businessConfig.terminology.catalogEntity,
      category: 'OPS_MFG',
    },
    {
      id: 'manufacturing' as NavigationSectionId,
      title: businessConfig.terminology.manufacturingSectionLabel,
      metric: hasGrowthTier
        ? `${metrics.bomsCount} BOMs · ${metrics.activeProductionCount} active orders`
        : 'Locked · Growth+',
      subtitle: businessConfig.terminology.productionOrderEntity,
      category: 'OPS_MFG',
    },
    {
      id: 'assets_equipment' as NavigationSectionId,
      title: businessConfig.terminology.assetsSectionLabel,
      metric: hasGrowthTier ? 'Equipment roster & maintenance' : 'Locked · Growth+',
      subtitle: businessConfig.terminology.assetEntity,
      category: 'OPS_MFG',
    },
    {
      id: 'hr_projects' as NavigationSectionId,
      title: 'Workforce HR & Projects',
      metric: hasGrowthTier ? `${metrics.tasksCount} execution tasks` : 'Locked · Growth+',
      subtitle: businessConfig.terminology.operationsEntity,
      category: 'OPS_MFG',
    },
    {
      id: 'business_health' as NavigationSectionId,
      title: 'Business Health Center',
      metric: 'Vitals & Risk Radar',
      subtitle: 'Automated health audit and risk mitigation',
      category: 'GOVERNANCE',
    },
  ];

  return (
    <div className="flex flex-col min-h-screen space-y-8 max-w-7xl mx-auto w-full">
      {/* Read-Only Expiration Banner */}
      {securityContext?.isReadOnly && (
        <div className="border border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/20 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Safe Read-Only Mode Active ({subMeta.isTrialWindowExpired ? 'Trial Expired' : 'Grace Period'})
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300/80 mt-0.5">
                Data mutations restricted. ({records.length} stored records preserved)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('subscription_billing')}
            className="px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-md whitespace-nowrap cursor-pointer transition-colors"
          >
            Manage Subscription
          </button>
        </div>
      )}

      {/* Growth Advisor Notification Banner */}
      {metrics.revComp.pctChange < -10 && (
        <div className="border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/20 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs animate-pulse">
          <div className="flex items-start gap-3">
            <Zap className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                Actionable Growth Insights Available
              </div>
              <p className="text-xs text-indigo-800 dark:text-indigo-300/80 mt-0.5">
                Our scanner detected a {Math.abs(metrics.revComp.pctChange)}% revenue drop. Automated recommendations are ready in your Growth Plan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('business_growth')}
            className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-md whitespace-nowrap cursor-pointer transition-colors"
          >
            Review Growth Plan
          </button>
        </div>
      )}

      {/* Welcome Banner */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800/90 bg-gradient-to-br from-white via-emerald-50/40 to-sky-50/40 dark:from-[#0f172a] dark:via-[#0b1322] dark:to-[#0d1924] p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <NexvoraLogo size="md" variant="mark" />
              <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                {activeWorkspace?.name || 'Active Workspace'} · {businessConfig.label}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white font-display">
              Welcome, {welcomeName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Your real-time NEXVORA command center ({entitlements.effectivePlan.name}) for {entitlements.gstInvoicingIncluded ? 'GST invoicing' : 'basic billing'}, inventory velocity, customer pipelines, and AI-powered profit analysis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => onNavigate('reports_ai')}
              className="px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-md cursor-pointer transition-colors shadow-xs inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>AI Assistant</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('business_growth')}
              className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md cursor-pointer transition-colors shadow-xs"
            >
              {entitlements.advancedReportsIncluded ? 'Launch P&L Terminal' : 'P&L Terminal (Growth+)'}
            </button>
          </div>
        </div>
      </section>

      {/* Quick Action Row */}
      <section aria-label="Quick Daily Actions" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
            Quick Actions
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
            Jump straight into daily operations
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('invoicing', { openCreate: true })}
            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/75 hover:border-emerald-500/50 dark:hover:border-emerald-500/50 text-left flex items-center gap-3 transition-all cursor-pointer group shadow-2xs"
          >
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0 group-hover:scale-105 transition-transform">
              <Receipt className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                {entitlements.gstInvoicingIncluded ? 'Create Invoice' : 'Create Basic Bill'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {entitlements.gstInvoicingIncluded ? 'Issue GST bill & UPI QR' : 'Issue non-GST bill & UPI QR'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('crm', { openCreate: true })}
            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/75 hover:border-sky-500/50 dark:hover:border-sky-500/50 text-left flex items-center gap-3 transition-all cursor-pointer group shadow-2xs"
          >
            <div className="w-9 h-9 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0 group-hover:scale-105 transition-transform">
              <UserPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                Add Customer
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                New client or CRM account
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory', { openCreate: true })}
            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/75 hover:border-indigo-500/50 dark:hover:border-indigo-500/50 text-left flex items-center gap-3 transition-all cursor-pointer group shadow-2xs"
          >
            <div className="w-9 h-9 rounded-lg bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:scale-105 transition-transform">
              <PackagePlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                Add Product
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Add SKU &amp; stock threshold
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={handleOpenQuickCashPurchase}
            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/75 hover:border-amber-500/50 dark:hover:border-amber-500/50 text-left flex items-center gap-3 transition-all cursor-pointer group shadow-2xs"
          >
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 group-hover:scale-105 transition-transform">
              <Wallet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                Quick Procurement
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Log cash purchase &amp; stock
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Empty State Banner if Firestore has no invoice or purchase entries */}
      {!metrics.hasFinancialEntries && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
          <div className="flex items-center gap-3">
            <BarChart3 className="w-5 h-5 text-slate-500 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-200">
                Workspace Ready — 0 Invoices or Purchases Recorded Yet
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Your financial dashboard shows strictly ₹0 until you record your first invoice or purchase entry.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('invoicing', { openCreate: true })}
            className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md transition-colors shrink-0 cursor-pointer"
          >
            Create First Invoice
          </button>
        </div>
      )}

      {/* Financial Vitals Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>Net Profit</span>
            <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {formatInr(metrics.netOperatingProfit)}
          </div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
            {!metrics.hasFinancialEntries ? 'No data available' : `Paid: ${formatInr(metrics.paidRevenue)}`}
          </div>
        </div>

        <div className="p-4 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>Receivables (Unpaid)</span>
            <TrendingUp className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-xl font-bold text-amber-600 dark:text-amber-300 font-mono tabular-nums">
            {formatInr(metrics.receivables)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            {!metrics.hasFinancialEntries ? 'No data available' : 'Outstanding customer bills'}
          </div>
        </div>

        <div className="p-4 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>Total Expenses</span>
            <Activity className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="text-xl font-bold text-rose-600 dark:text-rose-300 font-mono tabular-nums">
            {formatInr(metrics.expenses)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            {!metrics.hasFinancialEntries ? 'No data available' : 'Direct vendor spend & cash purchases'}
          </div>
        </div>

        <div className="p-4 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
            <span>Active SKUs &amp; Stock</span>
            <Package className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="text-xl font-bold text-indigo-700 dark:text-indigo-200 font-mono tabular-nums">
            {metrics.productsCount === 0 ? '0 Items' : `${metrics.productsCount} Items`}
          </div>
          <div className="text-[11px] text-amber-600 dark:text-amber-400 font-mono">
            {metrics.productsCount === 0 ? 'No data available' : `${metrics.lowStockCount} items below threshold`}
          </div>
        </div>
      </div>

      {/* Revenue Analytics Chart */}
      <div className="p-5 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4 shadow-2xs">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Weekly Revenue &amp; Spend Velocity
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Real-time financial movement across sales and procurement
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowMultiUnitModal(true)}
            className="px-3 py-1.5 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
          >
            Multi-Unit Console
          </button>
        </div>

        <div className="h-56 w-full pt-2">
          {!metrics.hasFinancialEntries ? (
            <div className="h-full w-full rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col items-center justify-center text-center p-4 space-y-2.5">
              <BarChart3 className="w-7 h-7 text-slate-400" />
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                No transactions recorded yet — Revenue &amp; Expenses are ₹0
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md">
                Create your first invoice or record a purchase to populate your 7-day real-time cash flow chart.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('invoicing', { openCreate: true })}
                className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md cursor-pointer transition-colors"
              >
                Create First Invoice
              </button>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={weeklyActivityData}>
                <defs>
                  <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colorExp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="day" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip
                  contentStyle={
                    theme === 'light'
                      ? { backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '0.5rem', color: '#0f172a', fontSize: '12px' }
                      : { backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.5rem', color: '#ffffff', fontSize: '12px' }
                  }
                />
                <Area type="monotone" dataKey="revenue" stroke="#10b981" fillOpacity={1} fill="url(#colorRev)" name="Revenue (₹)" />
                <Area type="monotone" dataKey="expenses" stroke="#f43f5e" fillOpacity={1} fill="url(#colorExp)" name="Expense (₹)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Quick Modules Directory */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          Enterprise ERP Core Modules
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {quickModules.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onNavigate(m.id)}
              className="p-4 bg-white dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl text-left transition-all cursor-pointer group shadow-2xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                  {m.title}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400 font-medium mt-1">{m.metric}</div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{m.subtitle}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Multi-Unit Console Modal */}
      {showMultiUnitModal && (
        <MultiUnitConsoleModal
          isOpen={showMultiUnitModal}
          onClose={() => setShowMultiUnitModal(false)}
        />
      )}

      {/* Quick Unbilled Cash Procurement Modal (Industry Adaptive) */}
      {showQuickCashPurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full shadow-2xl overflow-hidden space-y-4">
            <div className="p-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-400">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">{procurementPreset.modalTitle}</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {procurementPreset.modalSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickCashPurchase(false)}
                className="p-1 text-slate-400 hover:text-white rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleQuickCashPurchaseSubmit} className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-amber-950/20 border border-amber-500/30 rounded-lg text-amber-200/90 text-[11px] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong>NEXVORA Anti-Tampering Shield Active:</strong> Directly updates inventory stock for <strong>{activeWorkspace?.businessType || 'General Business'}</strong>, debits <strong>Cash in Hand</strong>, and automatically audits rate & quantity against fraud.
                </div>
              </div>

              {/* Quick Pick Suggestion Chips */}
              {procurementPreset.itemSuggestions.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-[11px] text-slate-400 font-medium">
                    Quick Pick Suggestions for {activeWorkspace?.businessType || 'Business'}:
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {procurementPreset.itemSuggestions.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setQuickItemName(item)}
                        className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors cursor-pointer ${
                          quickItemName === item
                            ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 font-medium'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        + {item}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Item / Service Name</label>
                <input
                  type="text"
                  required
                  value={quickItemName}
                  onChange={(e) => setQuickItemName(e.target.value)}
                  placeholder={`e.g. ${procurementPreset.defaultItemName}`}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-slate-300 font-medium">Quantity</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={quickQty}
                    onChange={(e) => setQuickQty(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:border-amber-500 focus:outline-none font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-slate-300 font-medium">Unit of Measure</label>
                  <select
                    value={quickUnit}
                    onChange={(e) => setQuickUnit(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:border-amber-500 focus:outline-none"
                  >
                    {procurementPreset.unitOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-slate-300 font-medium">Total Cash Paid (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={quickCashPaid}
                    onChange={(e) => setQuickCashPaid(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-emerald-400 font-bold text-xs focus:border-amber-500 focus:outline-none font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-slate-300 font-medium">Source / Vendor</label>
                  <input
                    type="text"
                    value={quickVendor}
                    onChange={(e) => setQuickVendor(e.target.value)}
                    placeholder={`e.g. ${procurementPreset.defaultVendor}`}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Anti-Fraud Price & Quantity Guard Section */}
              <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                    Anti-Tampering & Benchmark Rate Guard
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    Calculated Rate: <strong className="text-white">₹{((Number(quickCashPaid) || 0) / (Number(quickQty) || 1)).toFixed(2)}</strong>/{quickUnit}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">Benchmark Rate (₹/{quickUnit})</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={quickBenchmarkRate}
                      onChange={(e) => setQuickBenchmarkRate(e.target.value)}
                      placeholder={`e.g. ${procurementPreset.defaultBenchmarkRate}`}
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-slate-200 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">Receiving Staff / Verifier</label>
                    <input
                      type="text"
                      value={quickStaffVerifier}
                      onChange={(e) => setQuickStaffVerifier(e.target.value)}
                      placeholder={`e.g. ${procurementPreset.verifierLabel}`}
                      className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-slate-200 text-xs"
                    />
                  </div>
                </div>

                {/* Live Price Variance Detection Warning */}
                {Number(quickBenchmarkRate) > 0 &&
                  (Number(quickCashPaid) || 0) / (Number(quickQty) || 1) > Number(quickBenchmarkRate) * 1.15 && (
                    <div className="p-2 bg-rose-950/40 border border-rose-500/40 rounded text-rose-300 text-[11px] flex items-start gap-1.5 animate-pulse">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <strong>Price Inflation Detected!</strong> Rate of ₹{((Number(quickCashPaid) || 0) / (Number(quickQty) || 1)).toFixed(2)}/{quickUnit} is +{Math.round(((((Number(quickCashPaid) || 0) / (Number(quickQty) || 1)) - Number(quickBenchmarkRate)) / Number(quickBenchmarkRate)) * 100)}% higher than benchmark ₹{quickBenchmarkRate}. This entry will be flagged for Owner audit.
                      </div>
                    </div>
                  )}

                {/* Weigh Scale & Quantity Verification Check */}
                <div className="flex items-center gap-2 pt-1 border-t border-slate-850">
                  <input
                    type="checkbox"
                    id="quickWeighScale"
                    checked={quickWeighVerified}
                    onChange={(e) => setQuickWeighVerified(e.target.checked)}
                    className="rounded border-slate-700 text-amber-500 focus:ring-0 cursor-pointer"
                  />
                  <label htmlFor="quickWeighScale" className="text-[11px] text-slate-300 cursor-pointer select-none">
                    {procurementPreset.quantityCheckNotice}
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowQuickCashPurchase(false)}
                  className="px-3.5 py-1.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={quickPurchasing}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{quickPurchasing ? 'Recording...' : 'Add Stock & Deduct Cash'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
