/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Role-Based Sidebar Visibility, Subscription Plan Locks, and URL Access Gates.
 *
 * Enforces:
 * 1. "Tenant Governance" is strictly visible and accessible ONLY to the Platform Owner (Founder).
 * 2. "Growth, Sales & POS" and "Supply Chain, Finance & Ops" require Growth, Enterprise, or 20-Day Trial.
 *    Starter users see a clean "Locked" / "Locked - Upgrade to view" state in the sidebar and an
 *    "Upgrade Plan" gate if accessed directly or via URL.
 * 3. "Finance & Taxation" (Basic Billing & Basic Bill of Supply vs GST Invoicing & Taxation & GST)
 *    adapts cleanly based on plan tier.
 */

import { meetsPlanTier, type PlanTier } from '../config/subscriptionPlans';
import type { NavigationSectionId } from '../types/domain';

export const ALL_VALID_SECTIONS: readonly NavigationSectionId[] = [
  'dashboard',
  'business_growth',
  'business_health',
  'calendar_activities',
  'marketing_campaigns',
  'ecommerce_orders',
  'crm',
  'inventory',
  'manufacturing',
  'assets_equipment',
  'sales_pos',
  'invoicing',
  'taxation_gst',
  'purchasing',
  'accounting',
  'hr_projects',
  'documents_helpdesk',
  'reports_ai',
  'workspace_profile',
  'rbac_security',
  'subscription_billing',
  'audit_log',
  'compliance_center',
  'system_settings',
] as const;

const VALID_SECTION_SET = new Set<string>(ALL_VALID_SECTIONS);

export const GOVERNANCE_ONLY_SECTIONS: readonly NavigationSectionId[] = [
  'workspace_profile',
  'rbac_security',
  'audit_log',
  'compliance_center',
  'system_settings',
] as const;

const GOVERNANCE_SECTION_SET = new Set<NavigationSectionId>(GOVERNANCE_ONLY_SECTIONS);

export const GROWTH_SALES_POS_SECTIONS: readonly NavigationSectionId[] = [
  'marketing_campaigns',
  'ecommerce_orders',
  'crm',
  'sales_pos',
] as const;

export const SUPPLY_CHAIN_FINANCE_OPS_SECTIONS: readonly NavigationSectionId[] = [
  'inventory',
  'manufacturing',
  'assets_equipment',
  'purchasing',
  'accounting',
  'hr_projects',
  'documents_helpdesk',
] as const;

export const GROWTH_REQUIRED_SECTIONS: readonly NavigationSectionId[] = [
  'business_growth',
  ...GROWTH_SALES_POS_SECTIONS,
  ...SUPPLY_CHAIN_FINANCE_OPS_SECTIONS,
] as const;

const GROWTH_REQUIRED_SET = new Set<NavigationSectionId>(GROWTH_REQUIRED_SECTIONS);

export const SECTION_TITLES: Record<NavigationSectionId, string> = {
  dashboard: 'Executive Dashboard',
  business_growth: 'Business Growth & P&L',
  business_health: 'Business Health Center',
  calendar_activities: 'Calendar & Activities',
  marketing_campaigns: 'Marketing & Campaigns',
  ecommerce_orders: 'E-Commerce & Storefront',
  crm: 'Customers & CRM',
  inventory: 'Inventory & Warehouses',
  manufacturing: 'Manufacturing & BOM',
  assets_equipment: 'Assets & Equipment',
  sales_pos: 'Quotations, Orders & POS',
  invoicing: 'Invoicing & Billing',
  taxation_gst: 'Taxation & GST',
  purchasing: 'Purchasing & 3-Way Match',
  accounting: 'Double-Entry Accounting',
  hr_projects: 'Employees, HR & Projects',
  documents_helpdesk: 'Vault & Helpdesk SLA',
  reports_ai: 'BI Reports & AI Assistant',
  workspace_profile: 'Company & Vertical',
  rbac_security: 'RBAC & Team Access',
  subscription_billing: 'Subscription & Billing',
  audit_log: 'Immutable Audit Log',
  compliance_center: 'Compliance & Risk Center',
  system_settings: 'System & Boundaries',
};

export function isValidNavigationSection(value: string | null | undefined): value is NavigationSectionId {
  return Boolean(value && VALID_SECTION_SET.has(value));
}

export function isGovernanceOnlySection(section: NavigationSectionId): boolean {
  return GOVERNANCE_SECTION_SET.has(section);
}

export function isGrowthRequiredSection(section: NavigationSectionId): boolean {
  return GROWTH_REQUIRED_SET.has(section);
}

export type SectionAccessDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'restricted_platform_owner';
      title: string;
      description: string;
    }
  | {
      allowed: false;
      reason: 'upgrade_required';
      requiredTier: 'growth';
      title: string;
      description: string;
    };

export function evaluateSectionAccess(
  section: NavigationSectionId,
  context: {
    isPlatformOwner: boolean;
    currentTier: PlanTier;
  }
): SectionAccessDecision {
  if (isGovernanceOnlySection(section) && !context.isPlatformOwner) {
    return {
      allowed: false,
      reason: 'restricted_platform_owner',
      title: `Restricted Access — ${SECTION_TITLES[section]}`,
      description:
        'Tenant Governance controls are strictly restricted to the Platform Owner (Founder). Workspace owners and staff do not have access to platform governance views.',
    };
  }

  if (isGrowthRequiredSection(section) && !meetsPlanTier(context.currentTier, 'growth')) {
    return {
      allowed: false,
      reason: 'upgrade_required',
      requiredTier: 'growth',
      title: `Upgrade Plan to Access ${SECTION_TITLES[section]}`,
      description:
        'Growth, Sales & POS and Supply Chain, Finance & Ops modules require the NEXVORA Growth (₹899/mo) or Enterprise (₹1,999/mo) plan. Your active Starter plan includes Executive Dashboard, Business Health, AI Reports, Basic Billing, and Basic Bill of Supply.',
    };
  }

  return { allowed: true };
}

/**
 * Resolves an optional deep-linked section from URL search params (`?section=...`, `?view=...`),
 * URL hash (`#inventory` or `#section=inventory`), or single-segment path (`/inventory`).
 */
export function parseSectionFromLocation(
  search: string,
  hash: string,
  pathname: string
): NavigationSectionId | null {
  try {
    if (search) {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
      const candidate = params.get('section') || params.get('view');
      if (isValidNavigationSection(candidate)) {
        return candidate;
      }
    }
  } catch {
    // Ignore malformed query string
  }

  if (hash) {
    const rawHash = hash.replace(/^#\/?/, '').trim();
    if (rawHash.startsWith('section=')) {
      const candidate = rawHash.slice('section='.length).trim();
      if (isValidNavigationSection(candidate)) {
        return candidate;
      }
    } else if (isValidNavigationSection(rawHash)) {
      return rawHash;
    }
  }

  if (pathname) {
    const cleanPath = pathname.replace(/^\/+|\/+$/g, '');
    if (cleanPath && !cleanPath.includes('/') && isValidNavigationSection(cleanPath)) {
      return cleanPath;
    }
  }

  return null;
}

export interface SidebarVisibilitySummary {
  showTenantGovernance: boolean;
  isGrowthSalesPosLocked: boolean;
  isSupplyChainFinanceOpsLocked: boolean;
}

export function getSidebarVisibilitySummary(
  isPlatformOwner: boolean,
  currentTier: PlanTier
): SidebarVisibilitySummary {
  const hasGrowth = meetsPlanTier(currentTier, 'growth');
  return {
    showTenantGovernance: isPlatformOwner === true,
    isGrowthSalesPosLocked: !hasGrowth,
    isSupplyChainFinanceOpsLocked: !hasGrowth,
  };
}
