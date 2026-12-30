import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import { BUSINESS_TYPE_LIST } from '../config/businessTypes';
import { getPlanEntitlements, meetsPlanTier } from '../config/subscriptionPlans';
import { useTenant } from '../context/TenantContext';
import { useTheme } from '../context/ThemeContext';
import { isGrowthRequiredSection } from '../security/navigationAccess';
import { NexvoraLogo } from './ui/NexvoraLogo';
import { ROLE_LIST } from '../security/primitives';
import type { NavigationSectionId, WorkspaceRole } from '../types/domain';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (section: NavigationSectionId) => void;
  onOpenNewWorkspace: () => void;
}

interface CommandItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  action: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  onNavigate,
  onOpenNewWorkspace,
}) => {
  const {
    workspaces,
    activeWorkspace,
    businessConfig,
    records,
    isPlatformOwner,
    selectWorkspace,
    setRoleSimulationOverride,
    notify,
  } = useTenant();
  const { theme, toggleTheme, setTheme } = useTheme();
  const [queryText, setQueryText] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const entitlements = useMemo(
    () =>
      getPlanEntitlements(
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus
      ),
    [activeWorkspace?.planId, activeWorkspace?.subscriptionStatus]
  );
  const hasGrowthTier = meetsPlanTier(entitlements.tier, 'growth');
  const lockSuffix = (section: NavigationSectionId) =>
    !hasGrowthTier && isGrowthRequiredSection(section) ? ' [Locked · Growth+]' : '';

  useEffect(() => {
    if (isOpen) {
      setQueryText('');
      setSelectedIndex(0);
    }
  }, [isOpen]);

  const commandItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'nav-dashboard',
        group: 'Navigation',
        title: 'Executive Dashboard',
        subtitle: `Overview · ${businessConfig.terminology.revenueMetricLabel} · Primitives`,
        action: () => {
          onNavigate('dashboard');
          onClose();
        },
      },
      {
        id: 'nav-growth',
        group: 'Navigation',
        title: `Business Growth & Recorded P&L Terminal${lockSuffix('business_growth')}`,
        subtitle: 'Real-time profit & loss candlestick terminal · Multi-representation graphs · Interactive historical timeline',
        action: () => {
          onNavigate('business_growth');
          onClose();
        },
      },
      {
        id: 'nav-health',
        group: 'Navigation',
        title: 'Business Health Center',
        subtitle: 'Live operational vitals · Prioritized risk mitigation · Workspace health index',
        action: () => {
          onNavigate('business_health');
          onClose();
        },
      },
      {
        id: 'nav-calendar',
        group: 'Navigation',
        title: businessConfig.terminology.calendarSectionLabel,
        subtitle: `Day/Week/Month Views · ${businessConfig.terminology.eventEntity} · ${businessConfig.terminology.activityEntity}`,
        action: () => {
          onNavigate('calendar_activities');
          onClose();
        },
      },
      {
        id: 'nav-marketing',
        group: 'Navigation',
        title: `${businessConfig.terminology.marketingSectionLabel}${lockSuffix('marketing_campaigns')}`,
        subtitle: `${businessConfig.terminology.campaignEntity} · ${businessConfig.terminology.audienceEntity} · ROI Attribution`,
        action: () => {
          onNavigate('marketing_campaigns');
          onClose();
        },
      },
      {
        id: 'nav-ecommerce',
        group: 'Navigation',
        title: `${businessConfig.terminology.ecommerceSectionLabel}${lockSuffix('ecommerce_orders')}`,
        subtitle: `${businessConfig.terminology.storefrontCatalogEntity} · ${businessConfig.terminology.onlineOrderEntity}`,
        action: () => {
          onNavigate('ecommerce_orders');
          onClose();
        },
      },
      {
        id: 'nav-crm',
        group: 'Navigation',
        title: `${businessConfig.terminology.customerEntity} & CRM Pipeline${lockSuffix('crm')}`,
        subtitle: 'Customers · Leads · 1-Click Lead to Customer Conversion',
        action: () => {
          onNavigate('crm');
          onClose();
        },
      },
      {
        id: 'nav-inventory',
        group: 'Navigation',
        title: `${businessConfig.terminology.catalogEntity} & Multi-Warehouse${lockSuffix('inventory')}`,
        subtitle: 'SKU Catalog · FEFO Batches · Warehouse Stock Movements',
        action: () => {
          onNavigate('inventory');
          onClose();
        },
      },
      {
        id: 'nav-manufacturing',
        group: 'Navigation',
        title: `${businessConfig.terminology.manufacturingSectionLabel}${lockSuffix('manufacturing')}`,
        subtitle: `${businessConfig.terminology.bomEntity} · ${businessConfig.terminology.productionOrderEntity} · ${businessConfig.terminology.workOrderEntity}`,
        action: () => {
          onNavigate('manufacturing');
          onClose();
        },
      },
      {
        id: 'nav-assets',
        group: 'Navigation',
        title: `${businessConfig.terminology.assetsSectionLabel}${lockSuffix('assets_equipment')}`,
        subtitle: `${businessConfig.terminology.assetEntity} · ${businessConfig.terminology.maintenanceEntity} · Depreciation`,
        action: () => {
          onNavigate('assets_equipment');
          onClose();
        },
      },
      {
        id: 'nav-sales',
        group: 'Navigation',
        title: `Quotations, ${businessConfig.terminology.orderEntity} & POS${lockSuffix('sales_pos')}`,
        subtitle: 'Commercial Quotes · Sales Orders · Express POS Register',
        action: () => {
          onNavigate('sales_pos');
          onClose();
        },
      },
      {
        id: 'nav-invoicing',
        group: 'Navigation',
        title: entitlements.gstInvoicingIncluded
          ? 'GST Invoicing & Recurring Retainers'
          : 'Basic Billing & Receipts',
        subtitle: entitlements.gstInvoicingIncluded
          ? 'Tax Invoices · Payment Settlements · Recurring Schedules'
          : 'Non-GST Customer Bills · Payment Receipts (Starter Tier)',
        action: () => {
          onNavigate('invoicing');
          onClose();
        },
      },
      {
        id: 'nav-purchasing',
        group: 'Navigation',
        title: `Purchasing, GRN & 3-Way Bill Matching${lockSuffix('purchasing')}`,
        subtitle: 'Vendors · Purchase Orders · GRN Intake · 3-Way Match',
        action: () => {
          onNavigate('purchasing');
          onClose();
        },
      },
      {
        id: 'nav-accounting',
        group: 'Navigation',
        title: `Double-Entry Accounting & P&L${lockSuffix('accounting')}`,
        subtitle: 'Balanced Dr/Cr Journals · Trial Balance · Expenses · GST',
        action: () => {
          onNavigate('accounting');
          onClose();
        },
      },
      {
        id: 'nav-taxation-gst',
        group: 'Navigation',
        title: entitlements.gstInvoicingIncluded
          ? 'Taxation & GST (ITC & Returns)'
          : 'Basic Bill of Supply (Starter)',
        subtitle: entitlements.gstInvoicingIncluded
          ? 'Input CGST/SGST/IGST/UTGST · Output Tax · Net Payable/Refundable · GSTR Summary'
          : 'Non-GST Bills of Supply · Upgrade to Growth for CGST/SGST/IGST & GSTR Returns',
        action: () => {
          onNavigate('taxation_gst');
          onClose();
        },
      },
      {
        id: 'nav-hr',
        group: 'Navigation',
        title: `Employees, HR & ${businessConfig.terminology.operationsEntity}${lockSuffix('hr_projects')}`,
        subtitle: 'Payroll · Attendance · Projects · Execution Tasks',
        action: () => {
          onNavigate('hr_projects');
          onClose();
        },
      },
      {
        id: 'nav-docs',
        group: 'Navigation',
        title: `Document Vault & Helpdesk SLA${lockSuffix('documents_helpdesk')}`,
        subtitle: 'RBAC File Vault · Support Tickets · Automation Rules',
        action: () => {
          onNavigate('documents_helpdesk');
          onClose();
        },
      },
      {
        id: 'nav-ai',
        group: 'Navigation',
        title: 'BI Reports & Grounded AI Assistant',
        subtitle: 'Cross-Module Analytics · Server-Routed AI Intelligence',
        action: () => {
          onNavigate('reports_ai');
          onClose();
        },
      },
      {
        id: 'nav-billing',
        group: 'Billing & Plan',
        title: 'Subscription & Billing (Starter ₹389 / Growth ₹899 / Enterprise ₹1,999)',
        subtitle: '20-Day Enterprise Trial · Plan Upgrades & Invoice Ledger',
        action: () => {
          onNavigate('subscription_billing');
          onClose();
        },
      },
      ...(isPlatformOwner
        ? [
            {
              id: 'nav-workspace',
              group: 'Tenant Governance',
              title: 'Company Profile & Business Type',
              subtitle: `Switch Industry Vertical (${businessConfig.label})`,
              action: () => {
                onNavigate('workspace_profile');
                onClose();
              },
            },
            {
              id: 'nav-rbac',
              group: 'Tenant Governance',
              title: 'RBAC & Security Primitives',
              subtitle: 'Member Roster · 5 Role Tiers · Permission Matrix',
              action: () => {
                onNavigate('rbac_security');
                onClose();
              },
            },
            {
              id: 'nav-audit',
              group: 'Tenant Governance',
              title: 'Immutable Audit Log',
              subtitle: 'Tenant-Isolated Security & Operational Event Ledger',
              action: () => {
                onNavigate('audit_log');
                onClose();
              },
            },
            {
              id: 'nav-settings',
              group: 'Tenant Governance',
              title: 'System & Server Boundaries',
              subtitle: 'Server Secret Isolation · Multi-Tenant Switcher',
              action: () => {
                onNavigate('system_settings');
                onClose();
              },
            },
          ]
        : []),
      {
        id: 'act-new-workspace',
        group: 'Tenant Actions',
        title: 'Provision New Business Workspace',
        subtitle: 'Create an additional isolated tenant with a 20-day trial',
        action: () => {
          onClose();
          onOpenNewWorkspace();
        },
      },
      {
        id: 'act-toggle-theme',
        group: 'Appearance & Theme',
        title: `Toggle Display Theme (Current: ${theme.toUpperCase()})`,
        subtitle: theme === 'dark' ? 'Switch to Light Mode for daylight legibility' : 'Switch to Dark Mode for high ERP contrast',
        action: () => {
          toggleTheme();
          notify('info', 'Display Theme Updated', `Switched theme to ${theme === 'dark' ? 'Light' : 'Dark'} mode.`);
          onClose();
        },
      },
      {
        id: 'act-theme-light',
        group: 'Appearance & Theme',
        title: 'Switch to Light Mode',
        subtitle: 'High-contrast light interface background with crisp text legibility',
        action: () => {
          setTheme('light');
          notify('info', 'Theme Changed', 'Display mode set to Light.');
          onClose();
        },
      },
      {
        id: 'act-theme-dark',
        group: 'Appearance & Theme',
        title: 'Switch to Dark Mode',
        subtitle: 'Deep contrast slate palette tailored for executive workflows',
        action: () => {
          setTheme('dark');
          notify('info', 'Theme Changed', 'Display mode set to Dark.');
          onClose();
        },
      },
    ];

    for (const ws of workspaces) {
      if (ws.workspaceId !== activeWorkspace?.workspaceId) {
        items.push({
          id: `switch-ws-${ws.workspaceId}`,
          group: 'Switch Tenant Workspace',
          title: `Switch to ${ws.name}`,
          subtitle: `${ws.businessType.toUpperCase()} · ${ws.subscriptionStatus.toUpperCase()}`,
          action: () => {
            void selectWorkspace(ws.workspaceId);
            onClose();
          },
        });
      }
    }

    if (isPlatformOwner) {
      for (const roleItem of ROLE_LIST) {
        items.push({
          id: `sim-role-${roleItem.role}`,
          group: 'RBAC Role Perspective Test',
          title: `Test as ${roleItem.label} (${roleItem.role.toUpperCase()})`,
          subtitle: `Tier ${roleItem.tier} · ${roleItem.permissions.length} permissions`,
          action: () => {
            setRoleSimulationOverride(
              roleItem.role === 'owner' ? null : (roleItem.role as WorkspaceRole)
            );
            notify(
              'info',
              `Role Perspective: ${roleItem.label}`,
              `Active security context set to "${roleItem.role}".`
            );
            onClose();
          },
        });
      }
    }

    for (const rec of records) {
      items.push({
        id: `rec-${rec.recordId}`,
        group: `Tenant Record · ${rec.module.toUpperCase()}`,
        title: `${rec.code} — ${rec.title}`,
        subtitle: `${rec.status} · ${rec.partyName || rec.category}`,
        action: () => {
          if (rec.module === 'customer' || rec.module === 'lead') onNavigate('crm');
          else if (
            rec.module === 'campaign' ||
            rec.module === 'campaign_audience' ||
            rec.module === 'campaign_activity'
          )
            onNavigate('marketing_campaigns');
          else if (
            rec.module === 'storefront_listing' ||
            rec.module === 'online_order'
          )
            onNavigate('ecommerce_orders');
          else if (
            rec.module === 'calendar_event' ||
            rec.module === 'business_activity' ||
            rec.module === 'notification'
          )
            onNavigate('calendar_activities');
          else if (rec.module === 'product' || rec.module === 'stock_movement')
            onNavigate('inventory');
          else if (
            rec.module === 'bom' ||
            rec.module === 'production_order' ||
            rec.module === 'work_order'
          )
            onNavigate('manufacturing');
          else if (
            rec.module === 'company_asset' ||
            rec.module === 'asset_maintenance'
          )
            onNavigate('assets_equipment');
          else if (
            rec.module === 'quotation' ||
            rec.module === 'sales_order' ||
            rec.module === 'pos_receipt'
          )
            onNavigate('sales_pos');
          else if (rec.module === 'invoice' || rec.module === 'recurring_schedule')
            onNavigate('invoicing');
          else if (
            rec.module === 'vendor' ||
            rec.module === 'purchase_order' ||
            rec.module === 'grn' ||
            rec.module === 'vendor_bill'
          )
            onNavigate('purchasing');
          else if (rec.module === 'expense' || rec.module === 'journal_entry')
            onNavigate('accounting');
          else if (
            rec.module === 'employee' ||
            rec.module === 'project' ||
            rec.module === 'task'
          )
            onNavigate('hr_projects');
          else onNavigate('documents_helpdesk');
          onClose();
        },
      });
    }

    if (isPlatformOwner) {
      for (const vert of BUSINESS_TYPE_LIST) {
        items.push({
          id: `vert-ref-${vert.id}`,
          group: 'Industry Vertical Reference',
          title: `${vert.label} (${vert.code})`,
          subtitle: `${vert.terminology.customerEntity} · ${vert.terminology.catalogEntity} · ${vert.terminology.orderEntity}`,
          action: () => {
            onNavigate('workspace_profile');
            onClose();
          },
        });
      }
    }

    return items;
  }, [
    businessConfig,
    workspaces,
    records,
    activeWorkspace?.workspaceId,
    isPlatformOwner,
    entitlements.gstInvoicingIncluded,
    hasGrowthTier,
    theme,
    toggleTheme,
    setTheme,
    onNavigate,
    onClose,
    onOpenNewWorkspace,
    selectWorkspace,
    setRoleSimulationOverride,
    notify,
  ]);

  const filteredItems = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return commandItems;
    return commandItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [commandItems, queryText]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [queryText]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (filteredItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredItems[selectedIndex] ?? filteredItems[0];
      if (target) target.action();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[1px] flex items-start justify-center pt-14 sm:pt-20 px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command and Search Palette"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#0f1623] border border-slate-800 rounded-lg shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950/70">
          <NexvoraLogo size="sm" variant="icon" />
          <Search className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search modules, tenant records, SKUs, invoices, or RBAC roles..."
            className="w-full bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => setQueryText('')}
              className="text-xs font-mono text-slate-400 hover:text-white px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
            aria-label="Close Command Palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-slate-800/60">
          {filteredItems.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-1">
              <div className="text-xs font-semibold text-white">
                No matching modules, records, or commands
              </div>
              <div className="text-xs text-slate-400">
                Try searching for an invoice code, SKU, module name, or RBAC role.
              </div>
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={item.action}
                  className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-4 cursor-pointer ${
                    isSelected ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                          isSelected
                            ? `${businessConfig.theme.activeBorderClass} ${businessConfig.theme.activeBgClass} ${businessConfig.theme.activeTextClass}`
                            : 'border-slate-800 bg-slate-900/70 text-slate-400'
                        }`}
                      >
                        {item.group}
                      </span>
                      <span className="text-sm font-semibold text-white truncate">
                        {item.title}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 truncate mt-1">
                      {item.subtitle}
                    </div>
                  </div>
                  <ArrowRight
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      isSelected ? 'text-white translate-x-0.5' : 'text-slate-600'
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-slate-950/90 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
          <span>
            Tenant: <strong className="text-slate-200">{activeWorkspace?.slug ?? 'none'}</strong> ·{' '}
            {filteredItems.length} commands
          </span>
          <span>↑↓ Navigate · ↵ Select · ESC Close</span>
        </div>
      </div>
    </div>
  );
};
