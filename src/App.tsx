/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, Suspense } from 'react';
import {
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  CreditCard,
  Factory,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  HeartPulse,
  LayoutDashboard,
  Lock,
  Megaphone,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Sun,
  TrendingUp,
  Truck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { NexvoraLogo } from './components/ui/NexvoraLogo';
import { DashboardSkeleton } from './components/ui/DesignSystem';
import { AIQuotaStatusBar } from './components/AIQuotaStatusBar';
import { AppFooter } from './components/AppFooter';
import { HelpSupportFab } from './components/HelpSupportFab';
import { SEO } from './components/SEO';
import { ViewErrorBoundary } from './components/ViewErrorBoundary';
import { lazy } from 'react';
const AuditLogView = lazy(() => import('./components/AuditLogView').then((m) => ({ default: m.AuditLogView })));
const ComplianceCenterView = lazy(() => import('./components/ComplianceCenterView').then((m) => ({ default: m.ComplianceCenterView })));
const AssetsEquipmentView = lazy(() => import('./components/AssetsEquipmentView').then((m) => ({ default: m.AssetsEquipmentView })));
import { AuthGateView } from './components/AuthGateView';
import { OfflineGame } from './components/OfflineGame';
const BusinessGrowthTerminalView = lazy(() => import('./components/BusinessGrowthTerminalView').then((m) => ({ default: m.BusinessGrowthTerminalView })));
const BusinessHealthCenterView = lazy(() => import('./components/BusinessHealthCenterView').then((m) => ({ default: m.BusinessHealthCenterView })));
const CalendarActivitiesView = lazy(() => import('./components/CalendarActivitiesView').then((m) => ({ default: m.CalendarActivitiesView })));
import { CommandPaletteModal } from './components/CommandPaletteModal';
const DashboardView = lazy(() => import('./components/DashboardView').then((m) => ({ default: m.DashboardView })));
const EcommerceOrdersView = lazy(() => import('./components/EcommerceOrdersView').then((m) => ({ default: m.EcommerceOrdersView })));
const ErpModulesView = lazy(() => import('./components/ErpModulesView').then((m) => ({ default: m.ErpModulesView })));
const ManufacturingView = lazy(() => import('./components/ManufacturingView').then((m) => ({ default: m.ManufacturingView })));
const MarketingCampaignsView = lazy(() => import('./components/MarketingCampaignsView').then((m) => ({ default: m.MarketingCampaignsView })));
import { OnboardingView } from './components/OnboardingView';
const RbacSecurityView = lazy(() => import('./components/RbacSecurityView').then((m) => ({ default: m.RbacSecurityView })));
const SubscriptionBillingView = lazy(() => import('./components/SubscriptionBillingView').then((m) => ({ default: m.SubscriptionBillingView })));
const SystemSettingsView = lazy(() => import('./components/SystemSettingsView').then((m) => ({ default: m.SystemSettingsView })));
const TaxationGstView = lazy(() => import('./components/TaxationGstView').then((m) => ({ default: m.TaxationGstView })));
const WorkspaceProfileView = lazy(() => import('./components/WorkspaceProfileView').then((m) => ({ default: m.WorkspaceProfileView })));
import { TenantProvider, useTenant } from './context/TenantContext';
import { useTheme } from './context/ThemeContext';
import { auth } from './lib/firebase';
import { getPlanEntitlements, meetsPlanTier } from './config/subscriptionPlans';
import { SubscriptionUpgradeGate } from './components/ui/SubscriptionUpgradeGate';
import {
  evaluateSectionAccess,
  getSidebarVisibilitySummary,
  parseSectionFromLocation,
} from './security/navigationAccess';
import { calculateTrialMetrics } from './services/subscriptionDomain';
import type { NavigationSectionId } from './types/domain';

interface NavGroup {
  groupLabel: string;
  groupBadge?: string;
  items: {
    id: NavigationSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tierBadge?: string;
    locked?: boolean;
  }[];
}

const ViewLoader: React.FC = () => <DashboardSkeleton />;

export const AppShell: React.FC<{ onOpenOfflineGame?: () => void }> = ({ onOpenOfflineGame }) => {
  const {
    authReady,
    user,
    workspaces,
    workspacesLoading,
    activeWorkspace,
    businessConfig,
    effectiveRole,
    isPlatformOwner,
    selectWorkspace,
    notification,
    dismissNotification,
  } = useTenant();

  const { theme, toggleTheme } = useTheme();
  const [activeSection, setActiveSection] = useState<NavigationSectionId>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    return (
      parseSectionFromLocation(
        window.location.search,
        window.location.hash,
        window.location.pathname
      ) || 'dashboard'
    );
  });
  const [quickCreateNonce, setQuickCreateNonce] = useState(0);
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [creatingNewWorkspace, setCreatingNewWorkspace] = useState(false);
  const [creditsRemaining, setCreditsRemaining] = useState<number | null>(null);

  const navigateToSection = (section: NavigationSectionId, options?: { openCreate?: boolean }) => {
    setActiveSection(section);
    if (options?.openCreate) {
      setQuickCreateNonce((n) => n + 1);
    }
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      try {
        const nextUrl = new URL(window.location.href);
        if (section === 'dashboard') {
          nextUrl.searchParams.delete('section');
          nextUrl.searchParams.delete('view');
        } else {
          nextUrl.searchParams.set('section', section);
        }
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      } catch {
        // Ignore history restriction errors inside sandboxed iframes
      }
    }
  };

  // Sync section when user manually changes URL (?section=... / #section / /section) or clicks Back/Forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      const parsed = parseSectionFromLocation(
        window.location.search,
        window.location.hash,
        window.location.pathname
      );
      if (parsed) {
        setActiveSection(parsed);
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, []);

  // Reset transient shell state cleanly whenever session signs out
  useEffect(() => {
    if (authReady && !user) {
      setCreatingNewWorkspace(false);
      setCommandOpen(false);
      setMobileMenuOpen(false);
      setCreditsRemaining(null);
      setActiveSection('dashboard');
    }
  }, [authReady, user]);

  const handleNavigate = (section: NavigationSectionId, options?: { openCreate?: boolean }) => {
    navigateToSection(section, options);
  };

  useEffect(() => {
    if (!activeWorkspace?.workspaceId) return;
    const fetchUsage = async () => {
      try {
        const activeUser = user ?? auth.currentUser;
        if (!activeUser) return;
        const token = await activeUser.getIdToken();
        const res = await fetch(`/api/v1/ai/usage?workspaceId=${encodeURIComponent(activeWorkspace.workspaceId)}`, {
          headers: {
            'Authorization': `Bearer ${token}`,
            'x-nexvora-workspace-id': activeWorkspace.workspaceId,
          },
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (typeof data?.tokensRemainingToday === 'number') {
            setCreditsRemaining(data.tokensRemainingToday);
          } else if (typeof data?.remaining === 'number') {
            setCreditsRemaining(data.remaining);
          }
        }
      } catch {
        // Non-blocking usage readout
      }
    };
    void fetchUsage();
    const interval = setInterval(() => void fetchUsage(), 45000);
    return () => clearInterval(interval);
  }, [activeWorkspace?.workspaceId, user]);

  // Global keyboard shortcut Cmd+K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Dedicated Splash Screen: block Login and Dashboard rendering until Firebase Auth resolves
  if (!authReady) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading application"
        className="min-h-screen bg-[#080c15] text-slate-100 flex flex-col items-center justify-center px-6"
      >
        <div className="flex flex-col items-center space-y-5 text-center">
          <NexvoraLogo size="lg" variant="full" brandTextColor="#FFFFFF" />
          <div className="w-48 h-1 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
            <div className="h-full w-1/2 bg-emerald-500 animate-pulse rounded-full" />
          </div>
          <p className="text-xs font-mono text-slate-400 tracking-wide">
            Verifying authentication session...
          </p>
        </div>
      </div>
    );
  }

  // Strictly redirect unauthenticated users to Login screen — never show Dashboard
  if (!user) {
    return <AuthGateView />;
  }

  if (workspacesLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100">
        <div className="border-b border-slate-200 dark:border-slate-800/80 px-6 py-4 flex items-center justify-between max-w-7xl mx-auto">
          <NexvoraLogo size="md" variant="full" subtitle="Synchronizing workspace..." />
          <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
            Loading tenant workspace...
          </span>
        </div>
        <DashboardSkeleton fullScreen={false} />
      </div>
    );
  }

  if (workspaces.length === 0 || creatingNewWorkspace || !activeWorkspace) {
    return (
      <OnboardingView
        onCancel={
          workspaces.length > 0 ? () => setCreatingNewWorkspace(false) : undefined
        }
        onSuccess={() => {
          setCreatingNewWorkspace(false);
          setActiveSection('dashboard');
        }}
      />
    );
  }

  const trialMetrics = calculateTrialMetrics(
    activeWorkspace.trialStartsAtMs,
    activeWorkspace.trialEndsAtMs
  );

  const entitlements = getPlanEntitlements(
    activeWorkspace.planId,
    activeWorkspace.subscriptionStatus
  );
  const isEnterpriseTrial = activeWorkspace.subscriptionStatus === 'trial';
  const displayMonthlyPrice =
    activeWorkspace.monthlyPriceInr === 289
      ? 389
      : activeWorkspace.monthlyPriceInr || entitlements.effectivePlan.effectiveMonthlyInr || 389;
  const planShortName = entitlements.isTrialActive
    ? 'Enterprise Unlocked'
    : `${entitlements.effectivePlan.name.replace('NEXVORA ', '')} · ₹${Math.round(displayMonthlyPrice)}/mo`;

  const hasGrowthTier = meetsPlanTier(entitlements.tier, 'growth');
  const sidebarVisibility = getSidebarVisibilitySummary(isPlatformOwner, entitlements.tier);

  const navGroups: NavGroup[] = [
    {
      groupLabel: 'Overview & Intelligence',
      items: [
        { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard },
        {
          id: 'business_growth',
          label: 'Business Growth & P&L',
          icon: TrendingUp,
          locked: !hasGrowthTier,
          tierBadge: !hasGrowthTier ? 'Growth+' : undefined,
        },
        { id: 'business_health', label: 'Business Health Center', icon: HeartPulse },
        { id: 'calendar_activities', label: businessConfig.terminology.calendarSectionLabel, icon: Calendar },
        { id: 'reports_ai', label: 'BI Reports & AI Assistant', icon: BarChart3 },
      ],
    },
    {
      groupLabel: 'Finance & Taxation',
      items: [
        {
          id: 'invoicing',
          label: entitlements.gstInvoicingIncluded
            ? 'GST Invoicing & Retainers'
            : 'Basic Billing & Receipts',
          icon: Receipt,
          tierBadge: !entitlements.gstInvoicingIncluded ? 'Basic' : undefined,
        },
        {
          id: 'taxation_gst',
          label: entitlements.gstInvoicingIncluded
            ? 'Taxation & GST'
            : 'Basic Bill of Supply',
          icon: FileSpreadsheet,
          tierBadge: !entitlements.gstInvoicingIncluded ? 'Basic' : undefined,
        },
      ],
    },
    {
      groupLabel: 'Growth, Sales & POS',
      groupBadge: sidebarVisibility.isGrowthSalesPosLocked ? 'Locked' : undefined,
      items: [
        {
          id: 'marketing_campaigns',
          label: businessConfig.terminology.marketingSectionLabel,
          icon: Megaphone,
          locked: sidebarVisibility.isGrowthSalesPosLocked,
        },
        {
          id: 'ecommerce_orders',
          label: businessConfig.terminology.ecommerceSectionLabel,
          icon: ShoppingBag,
          locked: sidebarVisibility.isGrowthSalesPosLocked,
        },
        {
          id: 'crm',
          label: 'Customers & CRM',
          icon: Users,
          locked: sidebarVisibility.isGrowthSalesPosLocked,
        },
        {
          id: 'sales_pos',
          label: 'Quotations, Orders & POS',
          icon: ShoppingCart,
          locked: sidebarVisibility.isGrowthSalesPosLocked,
        },
      ],
    },
    {
      groupLabel: 'Supply Chain, Finance & Ops',
      groupBadge: sidebarVisibility.isSupplyChainFinanceOpsLocked
        ? 'Locked - Upgrade to view'
        : undefined,
      items: [
        {
          id: 'inventory',
          label: 'Inventory & Warehouses',
          icon: Package,
          locked: sidebarVisibility.isSupplyChainFinanceOpsLocked,
        },
        {
          id: 'manufacturing',
          label: businessConfig.terminology.manufacturingSectionLabel,
          icon: Factory,
          locked: sidebarVisibility.isSupplyChainFinanceOpsLocked,
        },
        {
          id: 'assets_equipment',
          label: businessConfig.terminology.assetsSectionLabel,
          icon: Wrench,
          locked: sidebarVisibility.isSupplyChainFinanceOpsLocked,
        },
        {
          id: 'purchasing',
          label: 'Purchasing & 3-Way Match',
          icon: Truck,
          locked: sidebarVisibility.isSupplyChainFinanceOpsLocked,
        },
        {
          id: 'accounting',
          label: 'Double-Entry Accounting',
          icon: BookOpen,
          locked: sidebarVisibility.isSupplyChainFinanceOpsLocked,
        },
        {
          id: 'hr_projects',
          label: 'Employees, HR & Projects',
          icon: Briefcase,
          locked: sidebarVisibility.isSupplyChainFinanceOpsLocked,
        },
        {
          id: 'documents_helpdesk',
          label: 'Vault & Helpdesk SLA',
          icon: FolderKanban,
          locked: sidebarVisibility.isSupplyChainFinanceOpsLocked,
        },
      ],
    },
  ];

  // Strictly visible ONLY to verified Platform Owner (Founder) — never visible to workspace owners or staff
  if (sidebarVisibility.showTenantGovernance) {
    navGroups.push({
      groupLabel: 'Tenant Governance',
      items: [
        { id: 'workspace_profile', label: 'Company & Vertical', icon: Building2 },
        { id: 'rbac_security', label: 'RBAC & Team Access', icon: Shield },
        { id: 'subscription_billing', label: 'Subscription & Billing', icon: CreditCard },
        { id: 'audit_log', label: 'Immutable Audit Log', icon: FileText },
        { id: 'compliance_center', label: 'Compliance & Risk Center', icon: ShieldAlert },
        { id: 'system_settings', label: 'System & Boundaries', icon: Settings },
      ],
    });
  }

  const activeNavItem = navGroups
    .flatMap((g) => g.items)
    .find((i) => i.id === activeSection);

  const renderMainView = () => {
    const accessDecision = evaluateSectionAccess(activeSection, {
      isPlatformOwner,
      currentTier: entitlements.tier,
    });

    if (!accessDecision.allowed && accessDecision.reason === 'restricted_platform_owner') {
      return (
        <div className="max-w-2xl mx-auto my-8 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-white dark:bg-slate-900/75 p-6 sm:p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-rose-500/10 border border-rose-500/30 text-[11px] font-mono font-semibold text-rose-700 dark:text-rose-300 uppercase">
              Restricted Access · Platform Owner Only
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              {accessDecision.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {accessDecision.description}
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => navigateToSection('dashboard')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 cursor-pointer transition-colors"
            >
              Return to Executive Dashboard
            </button>
          </div>
        </div>
      );
    }

    if (!accessDecision.allowed && accessDecision.reason === 'upgrade_required') {
      return (
        <div className="max-w-3xl mx-auto my-6 space-y-4">
          <SubscriptionUpgradeGate
            featureTitle={accessDecision.title}
            featureDescription={accessDecision.description}
            requiredTier={accessDecision.requiredTier}
            currentTier={entitlements.tier}
            highlights={[
              'Full Growth, Sales & POS Suite (Marketing, E-Commerce, CRM & Express POS)',
              'Full Supply Chain, Finance & Ops (Inventory, Manufacturing, Purchasing & Double-Entry Accounting)',
              'Complete GST Invoicing & Input/Output CGST, SGST, IGST, UTGST Return Summary',
              'Up to 3 Business Workspaces & 500 Monthly AI Assistant Queries',
            ]}
            onUpgradeClick={() => navigateToSection('subscription_billing')}
          />
          <div className="text-center">
            <button
              type="button"
              onClick={() => navigateToSection('dashboard')}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer transition-colors"
            >
              Back to Executive Dashboard
            </button>
          </div>
        </div>
      );
    }

    switch (activeSection) {
      case 'dashboard':
        return <DashboardView onNavigate={handleNavigate} />;
      case 'business_growth':
        return <BusinessGrowthTerminalView onNavigate={navigateToSection} />;
      case 'business_health':
        return <BusinessHealthCenterView onNavigate={navigateToSection} />;
      case 'calendar_activities':
        return <CalendarActivitiesView onNavigate={navigateToSection} />;
      case 'marketing_campaigns':
        return <MarketingCampaignsView onNavigate={navigateToSection} />;
      case 'ecommerce_orders':
        return <EcommerceOrdersView onNavigate={navigateToSection} />;
      case 'manufacturing':
        return <ManufacturingView onNavigate={navigateToSection} />;
      case 'assets_equipment':
        return <AssetsEquipmentView onNavigate={navigateToSection} />;
      case 'taxation_gst':
        return <TaxationGstView onNavigate={handleNavigate} />;
      case 'workspace_profile':
        return <WorkspaceProfileView />;
      case 'rbac_security':
        return <RbacSecurityView onNavigate={navigateToSection} />;
      case 'subscription_billing':
        return <SubscriptionBillingView />;
      case 'audit_log':
        return <AuditLogView />;
      case 'compliance_center':
        return <ComplianceCenterView onNavigate={navigateToSection} />;
      case 'system_settings':
        return (
          <SystemSettingsView
            onOpenNewWorkspace={() => setCreatingNewWorkspace(true)}
            onNavigate={navigateToSection}
          />
        );
      default:
        return (
          <ErpModulesView
            section={activeSection}
            onSelectSection={navigateToSection}
            quickCreateNonce={quickCreateNonce}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex">
      <SEO
        title={`${activeNavItem?.label || 'Executive Operating System'} — ${activeWorkspace?.name || 'NEXVORA ERP'}`}
        description={`Manage ${businessConfig?.label || 'Enterprise Operations'} with NEXVORA ERP. Live multi-tenant workspace for ${activeWorkspace?.businessType || 'business'}.`}
      />
      {/* Desktop Sidebar (264px) */}
      <aside className="hidden lg:flex w-66 shrink-0 border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0b101b] flex-col justify-between sticky top-0 h-screen">
        <div className="p-4 space-y-5 overflow-y-auto flex-1">
          {/* Brand + Active Workspace Switcher */}
          <div className="space-y-3 border-b border-slate-200 dark:border-slate-800/80 pb-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => navigateToSection('dashboard')}
                className="cursor-pointer transition-opacity hover:opacity-90"
                title="Go to Executive Dashboard"
              >
                <NexvoraLogo
                  size="md"
                  variant="full"
                  themeAccent={businessConfig.theme.accentHex}
                />
              </button>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="desktop-workspace-select"
                className="block text-[10px] font-mono uppercase tracking-wider text-slate-500"
              >
                Active Business Tenant
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  id="desktop-workspace-select"
                  value={activeWorkspace.workspaceId}
                  onChange={(e) => void selectWorkspace(e.target.value)}
                  aria-label="Select Active Tenant Workspace"
                  className="w-full px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-md text-slate-900 dark:text-white truncate transition-colors"
                >
                  {workspaces.map((ws) => (
                    <option key={ws.workspaceId} value={ws.workspaceId}>
                      {ws.name} ({ws.businessType})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setCreatingNewWorkspace(true)}
                  title="Provision New Business Workspace"
                  aria-label="Provision New Business Workspace"
                  className="p-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-md text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Navigation Groups */}
          <nav aria-label="Primary ERP Navigation" className="space-y-5">
            {navGroups.map((group) => (
              <div key={group.groupLabel} className="space-y-1">
                <div className="px-2.5 flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  <span className="truncate">{group.groupLabel}</span>
                  {group.groupBadge && (
                    <span className="inline-flex items-center gap-1 text-[9px] text-amber-600 dark:text-amber-400 shrink-0 normal-case font-semibold">
                      <Lock className="w-2.5 h-2.5" />
                      <span>{group.groupBadge}</span>
                    </span>
                  )}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => navigateToSection(item.id)}
                      className={`w-full px-2.5 py-2 rounded-md text-xs font-medium flex items-center gap-2.5 transition-all whitespace-nowrap cursor-pointer ${
                        isActive
                          ? `bg-slate-100 dark:bg-slate-900/95 text-slate-900 dark:text-white border ${businessConfig.theme.activeBorderClass} shadow-xs`
                          : item.locked
                          ? 'text-slate-500 dark:text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100/60 dark:hover:bg-slate-900/40 border border-transparent opacity-80'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-900/40 border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? businessConfig.theme.activeTextClass : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                      <span className="truncate flex-1 text-left">{item.label}</span>
                      {item.locked ? (
                        <Lock
                          className="w-3 h-3 text-amber-500 dark:text-amber-400 shrink-0"
                          aria-label="Locked on Starter plan"
                        />
                      ) : (
                        item.tierBadge && (
                          <span className="text-[9px] font-mono text-amber-500 dark:text-amber-400 shrink-0">
                            {item.tierBadge}
                          </span>
                        )
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Sidebar Subscription Footer */}
        <div className="p-2 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50/90 dark:bg-[#090d16]/80 space-y-1">
          <AIQuotaStatusBar />
          <button
            type="button"
            onClick={() => navigateToSection('subscription_billing')}
            className="w-full text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-slate-900 dark:text-slate-200 font-semibold uppercase">
                {entitlements.effectivePlan.name.replace('NEXVORA ', '')} · {activeWorkspace.subscriptionStatus}
              </span>
              {isEnterpriseTrial && (
                <span className="text-emerald-600 dark:text-emerald-400 tabular-nums font-medium">
                  {trialMetrics.daysRemaining}d left
                </span>
              )}
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-950 rounded-full overflow-hidden border border-slate-200 dark:border-slate-800/80">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{
                  width: `${
                    isEnterpriseTrial
                      ? Math.min(100, Math.max(6, 100 - trialMetrics.progressPercent))
                      : 100
                  }%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              <span>{planShortName}</span>
              <span>{isEnterpriseTrial ? `${activeWorkspace.trialDays || 20}-Day Trial` : entitlements.effectivePlan.durationLabel}</span>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#090d16]/90 backdrop-blur-md px-4 lg:px-8 py-3 flex items-center justify-between gap-4">
          {/* Left Zone: Mobile Menu + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md cursor-pointer"
              aria-label="Open Navigation Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('dashboard')}
              className="cursor-pointer flex items-center gap-2 hover:opacity-90 shrink-0"
              title="Go to NEXVORA Operating System Dashboard"
            >
              <NexvoraLogo size="sm" variant="mark" themeAccent={businessConfig.theme.accentHex} />
            </button>
            <div className="flex items-center gap-2 text-xs truncate">
              <span className="px-2 py-0.5 rounded bg-emerald-500/10 dark:bg-slate-900/90 border border-emerald-500/30 dark:border-slate-700/80 text-emerald-700 dark:text-emerald-400 font-bold truncate max-w-[160px] sm:max-w-xs font-brand tracking-tight">
                {(activeWorkspace?.name || 'Workspace').toUpperCase()}
              </span>
              <span className="text-slate-400 dark:text-slate-500 font-mono">/</span>
              <span className="hidden sm:inline text-slate-600 dark:text-slate-300 font-medium">
                {businessConfig.label}
              </span>
              <span className="hidden sm:inline text-slate-400 dark:text-slate-500 font-mono">/</span>
              <span
                className={`font-semibold truncate ${businessConfig.theme.activeTextClass}`}
              >
                {activeNavItem?.label ?? activeSection}
              </span>
            </div>
          </div>

          {/* Center Zone: Command & Search Trigger */}
          <div className="hidden md:flex items-center">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="px-3.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-100/80 dark:bg-slate-900/90 hover:bg-slate-200/70 dark:hover:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-md inline-flex items-center gap-6 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                <span>Jump to module, record, SKU, or command...</span>
              </span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-slate-950 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded">
                ⌘K
              </kbd>
            </button>
          </div>

          {/* Right Zone: AI Credits, Role, Dark/Light Mode Switch & Subscription Action */}
          <div className="flex items-center gap-2">
            {/* Real-time AI Credits Counter Badge */}
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-500/30 rounded-md shadow-2xs"
              title="Daily Gemini AI Copilot & Autopilot Credits Remaining"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="font-semibold">{(creditsRemaining ?? 0).toLocaleString()}</span>
              <span className="hidden sm:inline text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
                Credits
              </span>
            </div>

            <span className="hidden xl:inline-flex items-center px-2.5 py-1 text-[11px] font-mono text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 rounded-md">
              Role: {(effectiveRole || 'owner').toUpperCase()}
            </span>

            {/* Dark / Light Mode Toggle Switch */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-pressed={theme === 'light'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-md text-slate-700 dark:text-slate-200 cursor-pointer transition-colors shrink-0"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="md:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md cursor-pointer"
              aria-label="Open Command Search"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigateToSection('subscription_billing')}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-mono bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer tabular-nums transition-colors"
            >
              {isEnterpriseTrial
                ? `TRIAL (${trialMetrics.daysRemaining}d) · Enterprise Unlocked`
                : `${(entitlements?.effectivePlan?.name || 'NEXVORA').replace('NEXVORA ', '').toUpperCase()} · ₹${Math.round(displayMonthlyPrice)}/mo`}
            </button>
          </div>
        </header>

        {/* Global Notification Toast Banner */}
        {notification && (
          <div className="px-4 lg:px-8 pt-4 max-w-7xl w-full mx-auto">
            <div
              role="status"
              aria-live="polite"
              className={`p-3.5 rounded-lg border flex items-center justify-between gap-4 text-xs shadow-lg ${
                notification.tone === 'error'
                  ? 'border-rose-300 dark:border-rose-500/50 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                  : notification.tone === 'warning'
                  ? 'border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                  : 'border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              <div className="leading-relaxed">
                <span className="font-semibold">{notification.title}:</span>{' '}
                <span>{notification.message}</span>
              </div>
              <button
                type="button"
                onClick={dismissNotification}
                aria-label="Dismiss notification"
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active View Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col justify-between">
          <ViewErrorBoundary key={activeSection} fallbackTitle="Module View Error">
            <Suspense fallback={<ViewLoader />}>
              {renderMainView()}
            </Suspense>
          </ViewErrorBoundary>
          <AppFooter />
        </main>
      </div>

      {/* Mobile Slide-Over Drawer Navigation */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation Drawer"
          className="fixed inset-0 z-50 lg:hidden bg-black/75 backdrop-blur-[1px] flex"
        >
          <div className="w-76 max-w-[85vw] bg-[#0b101b] border-r border-slate-800 p-4 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <NexvoraLogo
                    size="md"
                    variant="full"
                    themeAccent={businessConfig.theme.accentHex}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close Navigation Menu"
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mobile Workspace Switcher */}
              <div className="space-y-1.5 border-b border-slate-800/80 pb-4">
                <label
                  htmlFor="mobile-workspace-select"
                  className="block text-[10px] font-mono uppercase tracking-wider text-slate-500"
                >
                  Active Business Tenant
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    id="mobile-workspace-select"
                    value={activeWorkspace.workspaceId}
                    onChange={(e) => {
                      void selectWorkspace(e.target.value);
                      setMobileMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-medium bg-slate-900 border border-slate-800 rounded-md text-white truncate"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.workspaceId} value={ws.workspaceId}>
                        {ws.name} ({ws.businessType})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setCreatingNewWorkspace(true);
                    }}
                    title="Provision New Workspace"
                    className="p-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-md text-slate-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {navGroups.map((group) => (
                <div key={group.groupLabel} className="space-y-1">
                  <div className="px-2 flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    <span className="truncate">{group.groupLabel}</span>
                    {group.groupBadge && (
                      <span className="inline-flex items-center gap-1 text-[9px] text-amber-400 shrink-0 normal-case font-semibold">
                        <Lock className="w-2.5 h-2.5" />
                        <span>{group.groupBadge}</span>
                      </span>
                    )}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          navigateToSection(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-md text-xs font-medium flex items-center gap-2.5 cursor-pointer ${
                          isActive
                            ? `bg-slate-900 text-white border ${businessConfig.theme.activeBorderClass}`
                            : item.locked
                            ? 'text-slate-500 hover:text-slate-200 border border-transparent opacity-80'
                            : 'text-slate-400 hover:text-white border border-transparent'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? businessConfig.theme.activeTextClass : 'text-slate-500'
                          }`}
                        />
                        <span className="truncate flex-1 text-left">{item.label}</span>
                        {item.locked ? (
                          <Lock
                            className="w-3 h-3 text-amber-400 shrink-0"
                            aria-label="Locked on Starter plan"
                          />
                        ) : (
                          item.tierBadge && (
                            <span className="text-[9px] font-mono text-amber-400 shrink-0">
                              {item.tierBadge}
                            </span>
                          )
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="pt-4 mt-4 border-t border-slate-800 space-y-3">

              <button
                type="button"
                onClick={() => {
                  navigateToSection('subscription_billing');
                  setMobileMenuOpen(false);
                }}
                className="w-full text-left p-3 rounded-lg border border-slate-800 bg-slate-900/50 text-xs font-mono space-y-1 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-white uppercase">
                    {entitlements.effectivePlan.name.replace('NEXVORA ', '')} · {activeWorkspace.subscriptionStatus}
                  </span>
                  {isEnterpriseTrial && (
                    <span className="text-emerald-400">{trialMetrics.daysRemaining}d left</span>
                  )}
                </div>
                <div className="text-slate-400">
                  {planShortName} · {isEnterpriseTrial ? `${activeWorkspace.trialDays || 20}-Day Trial` : entitlements.effectivePlan.durationLabel}
                </div>
              </button>
            </div>
          </div>
          <div
            className="flex-1"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Command Palette Modal (⌘K) */}
      <CommandPaletteModal
        isOpen={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={navigateToSection}
        onOpenNewWorkspace={() => setCreatingNewWorkspace(true)}
      />

      {/* Floating Help & Quick Guide Button */}
      <HelpSupportFab onNavigate={handleNavigate} onOpenOfflineGame={onOpenOfflineGame} />
    </div>
  );
};

export default function App() {
  const [testOfflineGame, setTestOfflineGame] = useState(false);

  return (
    <TenantProvider>
      <AppShell onOpenOfflineGame={() => setTestOfflineGame(true)} />
      {/* Offline Mini-Game (Cash Flow Catcher) active across all routes when offline */}
      <OfflineGame forceShow={testOfflineGame} onCloseTest={() => setTestOfflineGame(false)} />
    </TenantProvider>
  );
}
