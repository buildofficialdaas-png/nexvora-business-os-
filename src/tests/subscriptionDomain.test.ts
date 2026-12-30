/**
 * @vitest-environment happy-dom
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  calculateTrialMetrics,
  SUBSCRIPTION_STATE_CATALOG,
  SUBSCRIPTION_STATES_LIST,
  fetchOwnerSubscriptionLedger,
  transitionWorkspaceSubscriptionState,
  updateOwnerBillingMetadata,
} from '../services/subscriptionDomain';
import {
  enableInMemoryFirestoreTestStore,
  disableInMemoryFirestoreTestStore,
} from '../lib/firebase';
import { getPlanEntitlements, meetsPlanTier } from '../config/subscriptionPlans';
import { provisionWorkspaceMember } from '../services/workspaceService';
import { createWorkspaceRecord } from '../services/erpService';
import { commitCsvImport, type ParsedCsvRow } from '../services/csvDataService';
import {
  consumeMonthlyAiQueryQuota,
  getMonthlyAiQueryUsage,
  resetMonthlyAiQueryUsageForTests,
} from '../services/aiMonthlyQuotaService';
import type {
  SubscriptionLedger,
  SubscriptionStatus,
  TenantSecurityContext,
} from '../types/domain';

describe('Subscription Domain Service Unit Tests (Vitest)', () => {
  const wsId = 'ws_sub_domain_test_01';
  const ownerUid = 'usr_founder_01';
  const nonOwnerUid = 'usr_staff_02';

  const ownerCtx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId: ownerUid,
    actorUid: ownerUid,
    actorName: 'Aarav Founder',
    actorEmail: 'aarav@company.in',
    actorRole: 'owner',
    subscriptionStatus: 'trial',
    isReadOnly: false,
  };

  const staffCtx: TenantSecurityContext = {
    workspaceId: wsId,
    ownerId: ownerUid,
    actorUid: nonOwnerUid,
    actorName: 'Rohan Staff',
    actorEmail: 'rohan@company.in',
    actorRole: 'staff',
    subscriptionStatus: 'trial',
    isReadOnly: false,
  };

  let testStore: Map<string, any>;

  beforeEach(() => {
    testStore = enableInMemoryFirestoreTestStore();
  });

  afterEach(() => {
    disableInMemoryFirestoreTestStore();
  });

  describe('1. calculateTrialMetrics()', () => {
    const msPerDay = 86_400_000;
    const baseStart = 1_700_000_000_000; // Fixed epoch reference
    const trialDays = 20;
    const baseEnd = baseStart + trialDays * msPerDay;

    it('calculates fresh day-0 trial metrics accurately', () => {
      const metrics = calculateTrialMetrics(baseStart, baseEnd, baseStart, trialDays);
      expect(metrics.totalDays).toBe(20);
      expect(metrics.daysElapsed).toBe(0);
      expect(metrics.daysRemaining).toBe(20);
      expect(metrics.progressPercent).toBe(0);
      expect(metrics.isTrialWindowExpired).toBe(false);
    });

    it('calculates mid-trial metrics (e.g., day 10 of 20)', () => {
      const nowMs = baseStart + 10 * msPerDay + 3_600_000; // 10 days and 1 hour
      const metrics = calculateTrialMetrics(baseStart, baseEnd, nowMs, trialDays);
      expect(metrics.totalDays).toBe(20);
      expect(metrics.daysElapsed).toBe(10);
      expect(metrics.daysRemaining).toBe(10);
      expect(metrics.progressPercent).toBe(50);
      expect(metrics.isTrialWindowExpired).toBe(false);
    });

    it('calculates near-expiration metrics on day 19', () => {
      const nowMs = baseStart + 19 * msPerDay;
      const metrics = calculateTrialMetrics(baseStart, baseEnd, nowMs, trialDays);
      expect(metrics.totalDays).toBe(20);
      expect(metrics.daysElapsed).toBe(19);
      expect(metrics.daysRemaining).toBe(1);
      expect(metrics.progressPercent).toBe(95);
      expect(metrics.isTrialWindowExpired).toBe(false);
    });

    it('marks trial as expired when nowMs exactly equals trialEndsAtMs', () => {
      const metrics = calculateTrialMetrics(baseStart, baseEnd, baseEnd, trialDays);
      expect(metrics.totalDays).toBe(20);
      expect(metrics.daysElapsed).toBe(20);
      expect(metrics.daysRemaining).toBe(0);
      expect(metrics.progressPercent).toBe(100);
      expect(metrics.isTrialWindowExpired).toBe(true);
    });

    it('clamps values and expires cleanly when nowMs is well past trialEndsAtMs', () => {
      const postExpiredMs = baseEnd + 15 * msPerDay; // 15 days past expiration
      const metrics = calculateTrialMetrics(baseStart, baseEnd, postExpiredMs, trialDays);
      expect(metrics.totalDays).toBe(20);
      expect(metrics.daysElapsed).toBe(20);
      expect(metrics.daysRemaining).toBe(0);
      expect(metrics.progressPercent).toBe(100);
      expect(metrics.isTrialWindowExpired).toBe(true);
    });

    it('handles custom configured trial days (e.g. 14 days and 30 days)', () => {
      const end14 = baseStart + 14 * msPerDay;
      const metrics14 = calculateTrialMetrics(baseStart, end14, baseStart + 7 * msPerDay, 14);
      expect(metrics14.totalDays).toBe(14);
      expect(metrics14.daysElapsed).toBe(7);
      expect(metrics14.daysRemaining).toBe(7);
      expect(metrics14.progressPercent).toBe(50);

      const end30 = baseStart + 30 * msPerDay;
      const metrics30 = calculateTrialMetrics(baseStart, end30, baseStart + 15 * msPerDay, 30);
      expect(metrics30.totalDays).toBe(30);
      expect(metrics30.daysElapsed).toBe(15);
      expect(metrics30.daysRemaining).toBe(15);
      expect(metrics30.progressPercent).toBe(50);
    });

    it('prevents 23-day expansion bug and enforces strict 20-day default on invalid configured trial days', () => {
      const metrics = calculateTrialMetrics(baseStart, baseEnd, baseStart, 0);
      expect(metrics.totalDays).toBe(20);

      const metricsNegative = calculateTrialMetrics(baseStart, baseEnd, baseStart, -5);
      expect(metricsNegative.totalDays).toBe(20);
    });

    it('preserves legacy 100-day evaluation window records for backward compatibility', () => {
      const legacyEnd = baseStart + 100 * msPerDay;
      const metrics = calculateTrialMetrics(baseStart, legacyEnd, baseStart + 25 * msPerDay, 20);
      expect(metrics.totalDays).toBe(100);
      expect(metrics.daysElapsed).toBe(25);
      expect(metrics.daysRemaining).toBe(75);
      expect(metrics.progressPercent).toBe(25);
      expect(metrics.isTrialWindowExpired).toBe(false);
    });

    it('safely handles future start date without negative elapsed days', () => {
      const nowMs = baseStart - 2 * msPerDay;
      const metrics = calculateTrialMetrics(baseStart, baseEnd, nowMs, trialDays);
      expect(metrics.daysElapsed).toBe(0);
      expect(metrics.daysRemaining).toBe(20);
      expect(metrics.progressPercent).toBe(0);
      expect(metrics.isTrialWindowExpired).toBe(false);
    });

    it('handles fractional millisecond offsets accurately with Math.floor / Math.round rules', () => {
      const nowMs = baseStart + Math.floor(2.8 * msPerDay); // 2 full days and fractional hours
      const metrics = calculateTrialMetrics(baseStart, baseEnd, nowMs, trialDays);
      expect(metrics.daysElapsed).toBe(2);
      expect(metrics.daysRemaining).toBe(18);
      expect(metrics.progressPercent).toBe(10); // round((2/20)*100)
    });

    it('uses Date.now() when nowMs is omitted', () => {
      const now = Date.now();
      const start = now - 5 * msPerDay;
      const end = start + 20 * msPerDay;
      const metrics = calculateTrialMetrics(start, end);
      expect(metrics.totalDays).toBe(20);
      expect(metrics.daysElapsed).toBe(5);
      expect(metrics.daysRemaining).toBe(15);
      expect(metrics.progressPercent).toBe(25);
      expect(metrics.isTrialWindowExpired).toBe(false);
    });
  });

  describe('2. SUBSCRIPTION_STATE_CATALOG & SUBSCRIPTION_STATES_LIST', () => {
    it('defines complete state descriptor for all canonical subscription statuses', () => {
      const requiredStatuses: SubscriptionStatus[] = [
        'trial',
        'active',
        'past_due',
        'cancelled',
        'expired',
      ];

      for (const status of requiredStatuses) {
        const desc = SUBSCRIPTION_STATE_CATALOG[status];
        expect(desc).toBeDefined();
        expect(desc.status).toBe(status);
        expect(desc.label).toBeTruthy();
        expect(desc.accessLevelLabel).toBeTruthy();
        expect(desc.summary).toBeTruthy();
        expect(desc.operationalImpact).toBeTruthy();
      }
    });

    it('enforces correct read-only lock flags per status', () => {
      expect(SUBSCRIPTION_STATE_CATALOG.trial.isReadOnly).toBe(false);
      expect(SUBSCRIPTION_STATE_CATALOG.active.isReadOnly).toBe(false);
      expect(SUBSCRIPTION_STATE_CATALOG.past_due.isReadOnly).toBe(false);

      expect(SUBSCRIPTION_STATE_CATALOG.cancelled.isReadOnly).toBe(true);
      expect(SUBSCRIPTION_STATE_CATALOG.expired.isReadOnly).toBe(true);
    });

    it('enforces valid semantic tones across state transitions', () => {
      expect(SUBSCRIPTION_STATE_CATALOG.trial.semanticTone).toBe('nominal');
      expect(SUBSCRIPTION_STATE_CATALOG.active.semanticTone).toBe('nominal');
      expect(SUBSCRIPTION_STATE_CATALOG.past_due.semanticTone).toBe('warning');
      expect(SUBSCRIPTION_STATE_CATALOG.cancelled.semanticTone).toBe('critical');
      expect(SUBSCRIPTION_STATE_CATALOG.expired.semanticTone).toBe('critical');
    });

    it('lists all 5 states in SUBSCRIPTION_STATES_LIST in canonical order', () => {
      expect(SUBSCRIPTION_STATES_LIST).toHaveLength(5);
      const statuses = SUBSCRIPTION_STATES_LIST.map((s) => s.status);
      expect(statuses).toEqual(['trial', 'active', 'past_due', 'cancelled', 'expired']);
    });
  });

  describe('3. fetchOwnerSubscriptionLedger()', () => {
    it('returns null when billing document does not exist', async () => {
      const ledger = await fetchOwnerSubscriptionLedger(ownerCtx);
      expect(ledger).toBeNull();
    });

    it('returns authoritative ledger when document exists for workspace owner', async () => {
      const mockLedger: SubscriptionLedger = {
        billingId: 'sub_test_001',
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'yuktara_monthly_289',
        planName: 'Monthly Starter',
        monthlyPriceInr: 289,
        billingPeriod: 'monthly',
        currency: 'INR',
        status: 'active',
        trialDays: 20,
        trialStartsAtMs: Date.now() - 5000,
        trialEndsAtMs: Date.now() + 86400000,
        currentPeriodStartsAtMs: Date.now(),
        currentPeriodEndsAtMs: Date.now() + 30 * 86400000,
        readOnlyEnforced: false,
        billingEmail: 'billing@company.in',
        gstNumber: '27AABCU9603R1ZM',
        lastStateChangeNote: 'Initial activation',
        updatedAt: new Date().toISOString(),
      };

      testStore.set(`workspaces/${wsId}/billing/subscription`, mockLedger);

      const result = await fetchOwnerSubscriptionLedger(ownerCtx);
      expect(result).not.toBeNull();
      expect(result?.workspaceId).toBe(wsId);
      expect(result?.planId).toBe('yuktara_monthly_289');
      expect(result?.status).toBe('active');
      expect(result?.billingEmail).toBe('billing@company.in');
    });

    it('rejects non-owner staff member with RBAC security error', async () => {
      await expect(fetchOwnerSubscriptionLedger(staffCtx)).rejects.toThrow();
    });

    it('rejects spoofed identity where actor is not the true workspace owner', async () => {
      const spoofedOwnerCtx: TenantSecurityContext = {
        workspaceId: wsId,
        ownerId: ownerUid,
        actorUid: 'usr_attacker_99',
        actorName: 'Attacker',
        actorEmail: 'attacker@evil.com',
        actorRole: 'owner',
        subscriptionStatus: 'active',
        isReadOnly: false,
      };

      await expect(fetchOwnerSubscriptionLedger(spoofedOwnerCtx)).rejects.toThrow();
    });
  });

  describe('4. transitionWorkspaceSubscriptionState()', () => {
    let initialLedger: SubscriptionLedger;

    beforeEach(() => {
      initialLedger = {
        billingId: 'sub_test_002',
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'yuktara_monthly_289',
        planName: 'Monthly Starter',
        monthlyPriceInr: 289,
        billingPeriod: 'monthly',
        currency: 'INR',
        status: 'trial',
        trialDays: 20,
        trialStartsAtMs: Date.now() - 86400000,
        trialEndsAtMs: Date.now() + 19 * 86400000,
        currentPeriodStartsAtMs: Date.now() - 86400000,
        currentPeriodEndsAtMs: Date.now() + 19 * 86400000,
        readOnlyEnforced: false,
        billingEmail: 'accounts@company.in',
        gstNumber: '27AABCU9603R1ZM',
        lastStateChangeNote: 'Trial started',
        updatedAt: new Date().toISOString(),
      };

      testStore.set(`workspaces/${wsId}`, {
        workspaceId: wsId,
        ownerId: ownerUid,
        subscriptionStatus: 'trial',
        readOnlyMode: false,
      });

      testStore.set(`workspaces/${wsId}/billing/subscription`, initialLedger);
    });

    it('transitions from trial to active paid plan and preserves read/write access', async () => {
      await transitionWorkspaceSubscriptionState(
        ownerCtx,
        initialLedger,
        'active',
        'Payment settled via UPI/Razorpay',
        'yuktara_annual_2889'
      );

      const updatedWs = testStore.get(`workspaces/${wsId}`);
      expect(updatedWs.subscriptionStatus).toBe('active');
      expect(updatedWs.readOnlyMode).toBe(false);

      const updatedBilling = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(updatedBilling.status).toBe('active');
      expect(updatedBilling.readOnlyEnforced).toBe(false);
      expect(updatedBilling.lastStateChangeNote).toContain('Payment settled');

      const auditLogKey = Array.from(testStore.keys()).find((k) =>
        k.startsWith(`workspaces/${wsId}/auditLogs/`)
      );
      expect(auditLogKey).toBeTruthy();
      const auditLog = testStore.get(auditLogKey!);
      expect(auditLog.category).toBe('subscription');
      expect(auditLog.action).toContain('active');
    });

    it('transitions to expired state and locks down workspace into read-only mode', async () => {
      await transitionWorkspaceSubscriptionState(
        ownerCtx,
        initialLedger,
        'expired',
        'Trial duration lapsed without upgrade'
      );

      const updatedWs = testStore.get(`workspaces/${wsId}`);
      expect(updatedWs.subscriptionStatus).toBe('expired');
      expect(updatedWs.readOnlyMode).toBe(true);

      const updatedBilling = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(updatedBilling.status).toBe('expired');
      expect(updatedBilling.readOnlyEnforced).toBe(true);
    });

    it('transitions to cancelled state and locks down workspace into read-only archive', async () => {
      await transitionWorkspaceSubscriptionState(
        ownerCtx,
        initialLedger,
        'cancelled',
        'Owner requested cancellation'
      );

      const updatedWs = testStore.get(`workspaces/${wsId}`);
      expect(updatedWs.subscriptionStatus).toBe('cancelled');
      expect(updatedWs.readOnlyMode).toBe(true);

      const updatedBilling = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(updatedBilling.status).toBe('cancelled');
      expect(updatedBilling.readOnlyEnforced).toBe(true);
    });

    it('reactivates workspace from expired back to active, lifting read-only lock', async () => {
      await transitionWorkspaceSubscriptionState(
        ownerCtx,
        initialLedger,
        'expired',
        'Lapsed trial'
      );

      const expiredLedger = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(expiredLedger.status).toBe('expired');

      await transitionWorkspaceSubscriptionState(
        ownerCtx,
        expiredLedger,
        'active',
        'Owner purchased Annual Subscription',
        'yuktara_annual_2889'
      );

      const reactivatedWs = testStore.get(`workspaces/${wsId}`);
      expect(reactivatedWs.subscriptionStatus).toBe('active');
      expect(reactivatedWs.readOnlyMode).toBe(false);

      const reactivatedBilling = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(reactivatedBilling.status).toBe('active');
      expect(reactivatedBilling.readOnlyEnforced).toBe(false);
    });

    it('Phase 1: refuses ALL client-side plan/state activation outside the in-memory test store', async () => {
      disableInMemoryFirestoreTestStore();
      try {
        await expect(
          transitionWorkspaceSubscriptionState(
            ownerCtx,
            initialLedger,
            'active',
            'Attempted offline-ledger activation',
            'yuktara_annual_2889'
          )
        ).rejects.toThrow(/billing server/i);
      } finally {
        testStore = enableInMemoryFirestoreTestStore();
      }
    });

    it('strictly forbids non-owners from modifying subscription states', async () => {
      await expect(
        transitionWorkspaceSubscriptionState(
          staffCtx,
          initialLedger,
          'active',
          'Staff unauthorized attempt'
        )
      ).rejects.toThrow();
    });
  });

  describe('5. updateOwnerBillingMetadata()', () => {
    it('sanitizes and updates billing email and GST number for workspace owner', async () => {
      const currentLedger: SubscriptionLedger = {
        billingId: 'sub_test_003',
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'yuktara_monthly_289',
        planName: 'Monthly Starter',
        monthlyPriceInr: 289,
        billingPeriod: 'monthly',
        currency: 'INR',
        status: 'active',
        trialDays: 20,
        trialStartsAtMs: Date.now(),
        trialEndsAtMs: Date.now() + 86400000,
        currentPeriodStartsAtMs: Date.now(),
        currentPeriodEndsAtMs: Date.now() + 86400000,
        readOnlyEnforced: false,
        billingEmail: 'old@company.in',
        gstNumber: '27OLDGST1234Z1',
        lastStateChangeNote: 'Init',
        updatedAt: new Date().toISOString(),
      };

      testStore.set(`workspaces/${wsId}/billing/subscription`, currentLedger);

      await updateOwnerBillingMetadata(ownerCtx, currentLedger, {
        billingEmail: '  finance@nexvora-enterprise.in  ',
        gstNumber: ' 27AABCU9603R1ZM ',
        note: 'Updated statutory GST profile',
      });

      const updated = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(updated.billingEmail).toBe('finance@nexvora-enterprise.in');
      expect(updated.gstNumber).toBe('27AABCU9603R1ZM');
      expect(updated.lastStateChangeNote).toBe('Updated statutory GST profile');

      const logKey = Array.from(testStore.keys()).find((k) =>
        k.startsWith(`workspaces/${wsId}/auditLogs/`)
      );
      expect(logKey).toBeTruthy();
      const log = testStore.get(logKey!);
      expect(log.action).toBe('subscription.billing_profile_updated');
    });

    it('rejects non-owner from updating billing metadata', async () => {
      const currentLedger: SubscriptionLedger = {
        billingId: 'sub_test_004',
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'yuktara_monthly_289',
        planName: 'Monthly Starter',
        monthlyPriceInr: 289,
        billingPeriod: 'monthly',
        currency: 'INR',
        status: 'active',
        trialDays: 20,
        trialStartsAtMs: Date.now(),
        trialEndsAtMs: Date.now() + 86400000,
        currentPeriodStartsAtMs: Date.now(),
        currentPeriodEndsAtMs: Date.now() + 86400000,
        readOnlyEnforced: false,
        billingEmail: 'old@company.in',
        gstNumber: '27OLDGST1234Z1',
        lastStateChangeNote: 'Init',
        updatedAt: new Date().toISOString(),
      };

      await expect(
        updateOwnerBillingMetadata(staffCtx, currentLedger, {
          billingEmail: 'unauthorized@company.in',
          gstNumber: '27BADGST0000Z1',
        })
      ).rejects.toThrow();
    });
  });

  describe('6. getPlanEntitlements() & meetsPlanTier()', () => {
    it('grants Full Enterprise capabilities to the 20-Day Enterprise Free Trial', () => {
      const trialFromPlan = getPlanEntitlements('trial_20', 'trial');
      expect(trialFromPlan.tier).toBe('trial');
      expect(trialFromPlan.isTrialActive).toBe(true);
      expect(trialFromPlan.maxBusinesses).toBe(10);
      expect(trialFromPlan.maxUsers).toBe(Infinity);
      expect(trialFromPlan.maxInventoryItems).toBe(Infinity);
      expect(trialFromPlan.gstInvoicingIncluded).toBe(true);
      expect(trialFromPlan.advancedReportsIncluded).toBe(true);
      expect(trialFromPlan.monthlyAiQueriesLimit).toBe(Infinity);
      expect(trialFromPlan.aiAgentLevel).toBe('custom_autopilot');
      expect(trialFromPlan.autopilotRadarIncluded).toBe(true);
      expect(trialFromPlan.apiAndWebhookAccess).toBe(true);
      expect(trialFromPlan.dedicatedSupport).toBe(true);

      // Even if a lower planId is attached while subscriptionStatus === 'trial', trial keeps full Enterprise unlock
      const trialOverride = getPlanEntitlements('nexvora_starter_monthly', 'trial');
      expect(trialOverride.tier).toBe('trial');
      expect(trialOverride.aiAgentLevel).toBe('custom_autopilot');
      expect(trialOverride.autopilotRadarIncluded).toBe(true);
      expect(trialOverride.maxUsers).toBe(Infinity);
    });

    it('enforces exact Starter entitlements (1 biz, 1 user, 500 SKUs, no GST, basic reports, 50 AI/mo, no AI Agent)', () => {
      const starter = getPlanEntitlements('nexvora_starter_monthly', 'active');
      expect(starter.tier).toBe('starter');
      expect(starter.maxBusinesses).toBe(1);
      expect(starter.maxUsers).toBe(1);
      expect(starter.maxInventoryItems).toBe(500);
      expect(starter.gstInvoicingIncluded).toBe(false);
      expect(starter.advancedReportsIncluded).toBe(false);
      expect(starter.monthlyAiQueriesLimit).toBe(50);
      expect(starter.aiAgentLevel).toBe('none');
      expect(starter.autopilotRadarIncluded).toBe(false);
      expect(starter.apiAndWebhookAccess).toBe(false);
      expect(starter.dedicatedSupport).toBe(false);
    });

    it('enforces exact Growth entitlements (3 biz, 3 users, unlimited SKUs, GST, advanced reports, 500 AI/mo, Basic AI Agent)', () => {
      const growth = getPlanEntitlements('nexvora_growth_monthly', 'active');
      expect(growth.tier).toBe('growth');
      expect(growth.maxBusinesses).toBe(3);
      expect(growth.maxUsers).toBe(3);
      expect(growth.maxInventoryItems).toBe(Infinity);
      expect(growth.gstInvoicingIncluded).toBe(true);
      expect(growth.advancedReportsIncluded).toBe(true);
      expect(growth.monthlyAiQueriesLimit).toBe(500);
      expect(growth.aiAgentLevel).toBe('basic');
      expect(growth.autopilotRadarIncluded).toBe(false);
      expect(growth.apiAndWebhookAccess).toBe(false);
      expect(growth.dedicatedSupport).toBe(false);
    });

    it('enforces exact Enterprise entitlements (10 biz, unlimited users/SKUs/AI, Custom AI Agent, Autopilot, API/Webhooks, Dedicated Support)', () => {
      const ent = getPlanEntitlements('nexvora_enterprise_monthly', 'active');
      expect(ent.tier).toBe('enterprise');
      expect(ent.maxBusinesses).toBe(10);
      expect(ent.maxUsers).toBe(Infinity);
      expect(ent.maxInventoryItems).toBe(Infinity);
      expect(ent.gstInvoicingIncluded).toBe(true);
      expect(ent.advancedReportsIncluded).toBe(true);
      expect(ent.monthlyAiQueriesLimit).toBe(Infinity);
      expect(ent.aiAgentLevel).toBe('custom_autopilot');
      expect(ent.autopilotRadarIncluded).toBe(true);
      expect(ent.apiAndWebhookAccess).toBe(true);
      expect(ent.dedicatedSupport).toBe(true);
    });

    it('evaluates meetsPlanTier hierarchy accurately across Starter, Growth, Enterprise, and Trial', () => {
      expect(meetsPlanTier('starter', 'starter')).toBe(true);
      expect(meetsPlanTier('starter', 'growth')).toBe(false);
      expect(meetsPlanTier('starter', 'enterprise')).toBe(false);

      expect(meetsPlanTier('growth', 'starter')).toBe(true);
      expect(meetsPlanTier('growth', 'growth')).toBe(true);
      expect(meetsPlanTier('growth', 'enterprise')).toBe(false);

      expect(meetsPlanTier('enterprise', 'enterprise')).toBe(true);
      expect(meetsPlanTier('trial', 'enterprise')).toBe(true);
    });
  });

  describe('7. Plan Switching Persistence via transitionWorkspaceSubscriptionState()', () => {
    it('updates planId, planName, and monthlyPriceInr on both workspace and billing ledger when switching Starter -> Growth -> Enterprise', async () => {
      const starterLedger: SubscriptionLedger = {
        billingId: 'sub_switch_001',
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'nexvora_starter_monthly',
        planName: 'NEXVORA Starter',
        monthlyPriceInr: 389,
        billingPeriod: 'monthly',
        currency: 'INR',
        status: 'active',
        trialDays: 20,
        trialStartsAtMs: Date.now() - 86_400_000,
        trialEndsAtMs: Date.now() + 19 * 86_400_000,
        currentPeriodStartsAtMs: Date.now(),
        currentPeriodEndsAtMs: Date.now() + 30 * 86_400_000,
        readOnlyEnforced: false,
        billingEmail: 'owner@company.in',
        gstNumber: '27AABCU9603R1ZM',
        lastStateChangeNote: 'Started on Starter',
        updatedAt: new Date().toISOString(),
      };

      testStore.set(`workspaces/${wsId}`, {
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'nexvora_starter_monthly',
        subscriptionStatus: 'active',
        readOnlyMode: false,
      });
      testStore.set(`workspaces/${wsId}/billing/subscription`, starterLedger);

      await transitionWorkspaceSubscriptionState(
        ownerCtx,
        starterLedger,
        'active',
        'Upgraded to Growth',
        'nexvora_growth_monthly'
      );

      let wsDoc = testStore.get(`workspaces/${wsId}`);
      let billingDoc = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(wsDoc.planId).toBe('nexvora_growth_monthly');
      expect(billingDoc.planId).toBe('nexvora_growth_monthly');
      expect(billingDoc.planName).toBe('NEXVORA Growth');
      expect(billingDoc.monthlyPriceInr).toBe(899);

      await transitionWorkspaceSubscriptionState(
        ownerCtx,
        billingDoc,
        'active',
        'Upgraded to Enterprise',
        'nexvora_enterprise_monthly'
      );

      wsDoc = testStore.get(`workspaces/${wsId}`);
      billingDoc = testStore.get(`workspaces/${wsId}/billing/subscription`);
      expect(wsDoc.planId).toBe('nexvora_enterprise_monthly');
      expect(billingDoc.planId).toBe('nexvora_enterprise_monthly');
      expect(billingDoc.planName).toBe('NEXVORA Enterprise');
      expect(billingDoc.monthlyPriceInr).toBe(1999);
    });
  });

  describe('8. provisionWorkspaceMember() User Seat Caps', () => {
    const activeOwnerCtx: TenantSecurityContext = {
      ...ownerCtx,
      subscriptionStatus: 'active',
    };

    it('blocks provisioning any additional member on Starter (max 1 user = owner only)', async () => {
      testStore.set(`workspaces/${wsId}`, {
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'nexvora_starter_monthly',
        subscriptionStatus: 'active',
        readOnlyMode: false,
      });

      await expect(
        provisionWorkspaceMember(activeOwnerCtx, {
          userId: 'usr_mem_starter_1',
          displayName: 'Starter Extra Staff',
          email: 'extra@company.in',
          role: 'staff',
          department: 'Sales',
        })
      ).rejects.toMatchObject({ code: 'SUBSCRIPTION_USER_LIMIT_EXCEEDED' });
    });

    it('allows 2 additional members on Growth (3 total seats including owner) and blocks the 4th seat', async () => {
      testStore.set(`workspaces/${wsId}`, {
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'nexvora_growth_monthly',
        subscriptionStatus: 'active',
        readOnlyMode: false,
      });

      await provisionWorkspaceMember(activeOwnerCtx, {
        userId: 'usr_growth_1',
        displayName: 'Growth Manager',
        email: 'gm1@company.in',
        role: 'manager',
        department: 'Operations',
      });

      await provisionWorkspaceMember(activeOwnerCtx, {
        userId: 'usr_growth_2',
        displayName: 'Growth Staff',
        email: 'gs2@company.in',
        role: 'staff',
        department: 'Billing',
      });

      // 4th seat (owner + 2 active members = 3/3 full) must be rejected
      await expect(
        provisionWorkspaceMember(activeOwnerCtx, {
          userId: 'usr_growth_3',
          displayName: 'Growth Fourth Seat',
          email: 'gs4@company.in',
          role: 'viewer',
          department: 'Audit',
        })
      ).rejects.toMatchObject({ code: 'SUBSCRIPTION_USER_LIMIT_EXCEEDED' });

      // Revoking one active member frees a seat back up
      testStore.set(`workspaces/${wsId}/members/usr_growth_2`, {
        ...testStore.get(`workspaces/${wsId}/members/usr_growth_2`),
        status: 'revoked',
      });

      const replacementId = await provisionWorkspaceMember(activeOwnerCtx, {
        userId: 'usr_growth_replacement',
        displayName: 'Replacement Analyst',
        email: 'analyst@company.in',
        role: 'viewer',
        department: 'Finance',
      });
      expect(replacementId).toBe('usr_growth_replacement');
    });

    it('permits 4+ members cleanly on Enterprise and active 20-Day Enterprise Trial', async () => {
      testStore.set(`workspaces/${wsId}`, {
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'nexvora_enterprise_monthly',
        subscriptionStatus: 'active',
        readOnlyMode: false,
      });

      for (let i = 1; i <= 4; i++) {
        const id = await provisionWorkspaceMember(activeOwnerCtx, {
          userId: `usr_ent_${i}`,
          displayName: `Enterprise User ${i}`,
          email: `ent${i}@company.in`,
          role: 'staff',
          department: 'Ops',
        });
        expect(id).toBe(`usr_ent_${i}`);
      }
    });
  });

  describe('9. createWorkspaceRecord() & commitCsvImport() Inventory SKU Caps', () => {
    const activeOwnerCtx: TenantSecurityContext = {
      ...ownerCtx,
      subscriptionStatus: 'active',
    };

    function seedProducts(count: number) {
      for (let i = 0; i < count; i++) {
        const recId = `prd_seed_${i}`;
        testStore.set(`workspaces/${wsId}/records/${recId}`, {
          recordId: recId,
          workspaceId: wsId,
          ownerId: ownerUid,
          module: 'product',
          code: `SKU-${i}`,
          title: `Product ${i}`,
          status: 'In Stock',
        });
      }
    }

    it('blocks creating a 501st product SKU on Starter manually and via CSV import', async () => {
      testStore.set(`workspaces/${wsId}`, {
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'nexvora_starter_monthly',
        subscriptionStatus: 'active',
        readOnlyMode: false,
      });
      seedProducts(499);

      // 500th item succeeds
      const createdId = await createWorkspaceRecord(activeOwnerCtx, {
        module: 'product',
        code: 'SKU-500',
        title: '500th Item',
        status: 'In Stock',
        amount: 100,
        quantity: 10,
      });
      expect(createdId).toBeTruthy();

      // 501st manual item fails with SUBSCRIPTION_INVENTORY_LIMIT_EXCEEDED
      await expect(
        createWorkspaceRecord(activeOwnerCtx, {
          module: 'product',
          code: 'SKU-501',
          title: '501st Item',
          status: 'In Stock',
          amount: 100,
          quantity: 10,
        })
      ).rejects.toMatchObject({ code: 'SUBSCRIPTION_INVENTORY_LIMIT_EXCEEDED' });

      // CSV batch import exceeding 500 cap is also blocked atomically before writing
      const csvBatch: ParsedCsvRow[] = [
        {
          rowNumber: 1,
          raw: { Title: 'CSV Overflow Item', SKU: 'CSV-501' },
          title: 'CSV Overflow Item',
          code: 'CSV-501',
          status: 'In Stock',
          amount: 250,
          taxAmount: 0,
          quantity: 5,
        },
      ];
      await expect(
        commitCsvImport(activeOwnerCtx, 'product', csvBatch)
      ).rejects.toMatchObject({ code: 'SUBSCRIPTION_INVENTORY_LIMIT_EXCEEDED' });
    });

    it('allows adding SKUs past 500 once upgraded to Growth', async () => {
      testStore.set(`workspaces/${wsId}`, {
        workspaceId: wsId,
        ownerId: ownerUid,
        planId: 'nexvora_growth_monthly',
        subscriptionStatus: 'active',
        readOnlyMode: false,
      });
      seedProducts(505);

      const createdId = await createWorkspaceRecord(activeOwnerCtx, {
        module: 'product',
        code: 'SKU-506',
        title: 'Growth Item 506',
        status: 'In Stock',
        amount: 500,
        quantity: 20,
      });
      expect(createdId).toBeTruthy();
    });
  });

  describe('10. consumeMonthlyAiQueryQuota() & getMonthlyAiQueryUsage()', () => {
    const fixedDate = new Date('2026-11-15T10:00:00.000Z');

    beforeEach(() => {
      resetMonthlyAiQueryUsageForTests(wsId, fixedDate);
    });

    afterEach(() => {
      resetMonthlyAiQueryUsageForTests(wsId, fixedDate);
    });

    it('enforces strict 50 queries/month limit on Starter and throws SUBSCRIPTION_AI_QUOTA_EXCEEDED on the 51st', () => {
      for (let i = 1; i <= 50; i++) {
        const res = consumeMonthlyAiQueryQuota(
          wsId,
          'nexvora_starter_monthly',
          'active',
          [],
          fixedDate
        );
        expect(res.used).toBe(i);
        expect(res.remaining).toBe(50 - i);
      }

      const snapshot = getMonthlyAiQueryUsage(
        wsId,
        'nexvora_starter_monthly',
        'active',
        [],
        fixedDate
      );
      expect(snapshot.isExceeded).toBe(true);
      expect(snapshot.used).toBe(50);
      expect(snapshot.limit).toBe(50);

      expect(() =>
        consumeMonthlyAiQueryQuota(
          wsId,
          'nexvora_starter_monthly',
          'active',
          [],
          fixedDate
        )
      ).toThrowError(/monthly AI query quota/i);
    });

    it('enforces 500 queries/month limit on Growth', () => {
      for (let i = 1; i <= 500; i++) {
        consumeMonthlyAiQueryQuota(
          wsId,
          'nexvora_growth_monthly',
          'active',
          [],
          fixedDate
        );
      }

      expect(() =>
        consumeMonthlyAiQueryQuota(
          wsId,
          'nexvora_growth_monthly',
          'active',
          [],
          fixedDate
        )
      ).toThrowError(/500\/500/);
    });

    it('allows unlimited AI queries on Enterprise and 20-Day Enterprise Trial', () => {
      for (let i = 1; i <= 60; i++) {
        const entRes = consumeMonthlyAiQueryQuota(
          wsId,
          'nexvora_enterprise_monthly',
          'active',
          [],
          fixedDate
        );
        expect(entRes.isUnlimited).toBe(true);
        expect(entRes.remaining).toBe(Infinity);
      }

      const trialSnap = getMonthlyAiQueryUsage(
        wsId,
        'trial_20',
        'trial',
        [],
        fixedDate
      );
      expect(trialSnap.isUnlimited).toBe(true);
      expect(trialSnap.isExceeded).toBe(false);
    });
  });
});
