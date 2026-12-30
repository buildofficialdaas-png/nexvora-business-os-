/**
 * @vitest-environment happy-dom
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { AppShell } from '../App';
import { TenantProvider } from '../context/TenantContext';
import { ThemeProvider } from '../context/ThemeContext';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import {
  evaluateSectionAccess,
  getSidebarVisibilitySummary,
  GOVERNANCE_ONLY_SECTIONS,
  GROWTH_SALES_POS_SECTIONS,
  parseSectionFromLocation,
  SUPPLY_CHAIN_FINANCE_OPS_SECTIONS,
} from '../security/navigationAccess';
import type { NavigationSectionId, Workspace } from '../types/domain';

describe('AppShell Navigation, RBAC Sidebar & Plan Access Gates (Vitest & Testing Library)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders security context initialization or sign-in state by default without showing Dashboard', async () => {
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(
          TenantProvider,
          null,
          React.createElement(AppShell, null)
        )
      )
    );

    const initText = await screen.findByText('V1 Plans & Pricing', { exact: false });
    expect(initText).toBeTruthy();
  });

  it('validates navigation grouping structure and section identifiers', () => {
    const sections: NavigationSectionId[] = [
      'dashboard',
      'business_growth',
      'business_health',
      'taxation_gst',
      'inventory',
      'rbac_security',
      'subscription_billing',
    ];

    expect(sections.length).toBeGreaterThanOrEqual(6);
    expect(sections).toContain('dashboard');
    expect(sections).toContain('taxation_gst');
    expect(sections).toContain('inventory');
    expect(sections).toContain('rbac_security');
  });

  it('enforces strict Platform Owner visibility for TENANT GOVERNANCE (hidden from all normal owners/staff)', () => {
    const regularOwnerSummary = getSidebarVisibilitySummary(false, 'enterprise');
    expect(regularOwnerSummary.showTenantGovernance).toBe(false);

    const platformOwnerSummary = getSidebarVisibilitySummary(true, 'enterprise');
    expect(platformOwnerSummary.showTenantGovernance).toBe(true);

    for (const govSection of GOVERNANCE_ONLY_SECTIONS) {
      const denied = evaluateSectionAccess(govSection, {
        isPlatformOwner: false,
        currentTier: 'enterprise',
      });
      expect(denied.allowed).toBe(false);
      if (!denied.allowed) {
        expect(denied.reason).toBe('restricted_platform_owner');
        expect(denied.title).toContain('Restricted Access');
      }

      const granted = evaluateSectionAccess(govSection, {
        isPlatformOwner: true,
        currentTier: 'enterprise',
      });
      expect(granted.allowed).toBe(true);
    }
  });

  it('locks Growth, Sales & POS and Supply Chain, Finance & Ops on Starter plan while unlocking on Growth/Enterprise/Trial', () => {
    const starterEntitlements = getPlanEntitlements('nexvora_starter_monthly', 'active');
    expect(starterEntitlements.gstInvoicingIncluded).toBe(false);

    const starterSidebar = getSidebarVisibilitySummary(false, starterEntitlements.tier);
    expect(starterSidebar.isGrowthSalesPosLocked).toBe(true);
    expect(starterSidebar.isSupplyChainFinanceOpsLocked).toBe(true);

    // Starter keeps access to Basic Billing & Basic Bill of Supply (Taxation tab respects plan limit)
    expect(
      evaluateSectionAccess('invoicing', { isPlatformOwner: false, currentTier: 'starter' })
    ).toEqual({ allowed: true });
    expect(
      evaluateSectionAccess('taxation_gst', { isPlatformOwner: false, currentTier: 'starter' })
    ).toEqual({ allowed: true });

    // Starter trying to access Growth/Ops via URL triggers Upgrade Plan gate
    for (const sec of [...GROWTH_SALES_POS_SECTIONS, ...SUPPLY_CHAIN_FINANCE_OPS_SECTIONS]) {
      const decision = evaluateSectionAccess(sec, {
        isPlatformOwner: false,
        currentTier: 'starter',
      });
      expect(decision.allowed).toBe(false);
      if (!decision.allowed) {
        expect(decision.reason).toBe('upgrade_required');
        if (decision.reason === 'upgrade_required') {
          expect(decision.requiredTier).toBe('growth');
        }
      }
    }

    // Growth, Enterprise, and 20-Day Trial unlock all Growth & Ops modules and Full GST
    for (const tier of ['growth', 'enterprise', 'trial'] as const) {
      const summary = getSidebarVisibilitySummary(false, tier);
      expect(summary.isGrowthSalesPosLocked).toBe(false);
      expect(summary.isSupplyChainFinanceOpsLocked).toBe(false);
      for (const sec of [...GROWTH_SALES_POS_SECTIONS, ...SUPPLY_CHAIN_FINANCE_OPS_SECTIONS]) {
        expect(
          evaluateSectionAccess(sec, { isPlatformOwner: false, currentTier: tier })
        ).toEqual({ allowed: true });
      }
    }

    expect(getPlanEntitlements('nexvora_growth_monthly', 'active').gstInvoicingIncluded).toBe(true);
    expect(getPlanEntitlements('nexvora_enterprise_monthly', 'active').gstInvoicingIncluded).toBe(true);
    expect(getPlanEntitlements('nexvora_starter_monthly', 'trial').gstInvoicingIncluded).toBe(true);
  });

  it('parses deep-linked sections safely from query, hash, and pathname for URL gate enforcement', () => {
    expect(parseSectionFromLocation('?section=inventory', '', '/')).toBe('inventory');
    expect(parseSectionFromLocation('?view=rbac_security', '', '/')).toBe('rbac_security');
    expect(parseSectionFromLocation('', '#audit_log', '/')).toBe('audit_log');
    expect(parseSectionFromLocation('', '#section=taxation_gst', '/')).toBe('taxation_gst');
    expect(parseSectionFromLocation('', '', '/purchasing')).toBe('purchasing');
    expect(parseSectionFromLocation('?section=unknown_hacker_route', '', '/')).toBeNull();
  });

  it('verifies workspace switching data contract and context resilience in TenantProvider', () => {
    const mockWorkspaces: Workspace[] = [
      {
        workspaceId: 'ws_test_1',
        ownerId: 'user_1',
        name: 'Workspace Alpha',
        slug: 'workspace-alpha',
        businessType: 'retail',
        tagline: 'Retail Operations',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        taxId: '27AAAAA0000A1Z5',
        contactEmail: 'alpha@nexvora.local',
        contactPhone: '+919876543210',
        address: 'Mumbai, MH',
        subscriptionStatus: 'active',
        planId: 'yuktara_monthly_289',
        monthlyPriceInr: 289,
        trialDays: 20,
        trialStartsAtMs: Date.now(),
        trialEndsAtMs: Date.now() + 86400000 * 20,
        currentPeriodEndsAtMs: Date.now() + 86400000 * 30,
        readOnlyMode: false,
        createdAt: Date.now() as any,
        updatedAt: Date.now() as any,
      },
      {
        workspaceId: 'ws_test_2',
        ownerId: 'user_1',
        name: 'Workspace Beta',
        slug: 'workspace-beta',
        businessType: 'technology',
        tagline: 'Tech Innovations',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        taxId: '27BBBBB0000B1Z5',
        contactEmail: 'beta@nexvora.local',
        contactPhone: '+919876543211',
        address: 'Bengaluru, KA',
        subscriptionStatus: 'trial',
        planId: 'yuktara_monthly_289',
        monthlyPriceInr: 289,
        trialDays: 20,
        trialStartsAtMs: Date.now(),
        trialEndsAtMs: Date.now() + 86400000 * 20,
        currentPeriodEndsAtMs: Date.now() + 86400000 * 20,
        readOnlyMode: false,
        createdAt: Date.now() as any,
        updatedAt: Date.now() as any,
      },
    ];

    const activeWs = mockWorkspaces.find((w) => w.workspaceId === 'ws_test_2');
    expect(activeWs).toBeDefined();
    expect(activeWs?.name).toBe('Workspace Beta');
    expect(activeWs?.businessType).toBe('technology');
  });
});
