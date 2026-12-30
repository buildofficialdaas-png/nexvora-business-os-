/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora trusted server-side billing authority.
 *
 * SECURITY MODEL:
 * - Browsers can NEVER write subscriptionStatus / planId / monthlyPriceInr / trial / period /
 *   readOnlyMode (see firestore.rules). Only this module, running with the Admin SDK on the
 *   trusted server, may activate a paid plan, and only AFTER a gateway payment has been verified
 *   against the plan catalog (amount + workspace + plan binding).
 * - Activation is idempotent per payment reference (replay-safe).
 */

import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  V1_SUBSCRIPTION_PLANS,
  type SubscriptionPlanDefinition,
  type SubscriptionPlanId,
} from '../config/subscriptionPlans.ts';
import { getFirebaseAdminApp } from '../security/serverAuth.ts';

/** Paid plan ids that may be purchased through checkout (canonical Nexvora catalog only). */
export const PURCHASABLE_PLAN_IDS: readonly SubscriptionPlanId[] = [
  'nexvora_starter_monthly',
  'nexvora_starter_semi_annual',
  'nexvora_starter_annual',
  'nexvora_growth_monthly',
  'nexvora_growth_semi_annual',
  'nexvora_growth_annual',
  'nexvora_enterprise_monthly',
  'nexvora_enterprise_semi_annual',
  'nexvora_enterprise_annual',
] as const;

const DAY_MS = 86_400_000;

/**
 * Returns the catalog definition for a purchasable plan, or null for trial / legacy / unknown ids.
 * The price is ALWAYS taken from this server-side catalog, never from the client.
 */
export function getPurchasablePlan(planId: unknown): SubscriptionPlanDefinition | null {
  if (typeof planId !== 'string') return null;
  if (!(PURCHASABLE_PLAN_IDS as readonly string[]).includes(planId)) return null;
  const plan = V1_SUBSCRIPTION_PLANS[planId as SubscriptionPlanId];
  return plan && plan.totalPriceInr > 0 ? plan : null;
}

export function planAmountPaise(plan: SubscriptionPlanDefinition): number {
  return Math.round(plan.totalPriceInr * 100);
}

let cachedDb: Firestore | null = null;
function getAdminDb(): Firestore {
  if (!cachedDb) {
    cachedDb = getFirestore(getFirebaseAdminApp(), firebaseConfig.firestoreDatabaseId);
  }
  return cachedDb;
}

/** Test hook: inject a fake Firestore. */
export function setBillingDbForTests(db: Firestore | null): void {
  cachedDb = db;
}

export interface ActivatePaidPlanInput {
  workspaceId: string;
  ownerId: string;
  planId: string;
  gateway: 'razorpay' | 'stripe';
  /** Unique gateway payment reference (razorpay payment id / stripe session id). */
  paymentRef: string;
  amountPaise: number;
}

export interface ActivatePaidPlanResult {
  activated: boolean;
  alreadyProcessed: boolean;
  planId: string;
  currentPeriodEndsAtMs: number;
}

function sanitizeRef(ref: string): string {
  return ref.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

/**
 * Idempotently activates a paid plan after a VERIFIED payment.
 * Writes workspace + billing ledger + payment receipt + audit log in one transaction.
 */
export async function activatePaidPlan(input: ActivatePaidPlanInput): Promise<ActivatePaidPlanResult> {
  const plan = getPurchasablePlan(input.planId);
  if (!plan) {
    throw new Error('PLAN_NOT_PURCHASABLE');
  }
  if (input.amountPaise !== planAmountPaise(plan)) {
    throw new Error('AMOUNT_MISMATCH');
  }
  const db = getAdminDb();
  const wsRef = db.collection('workspaces').doc(input.workspaceId);
  const billingRef = wsRef.collection('billing').doc('subscription');
  const paymentRef = wsRef.collection('payments').doc(sanitizeRef(`${input.gateway}_${input.paymentRef}`));
  const auditRef = wsRef.collection('auditLogs').doc(`log_pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  return db.runTransaction(async (tx) => {
    const [wsSnap, billingSnap, paySnap] = await Promise.all([
      tx.get(wsRef),
      tx.get(billingRef),
      tx.get(paymentRef),
    ]);

    if (!wsSnap.exists) throw new Error('WORKSPACE_NOT_FOUND');
    const ws = wsSnap.data() || {};
    if (ws.ownerId !== input.ownerId) throw new Error('NOT_WORKSPACE_OWNER');

    if (paySnap.exists) {
      const prev = paySnap.data() || {};
      return {
        activated: false,
        alreadyProcessed: true,
        planId: String(prev.planId || input.planId),
        currentPeriodEndsAtMs: Number(prev.currentPeriodEndsAtMs || ws.currentPeriodEndsAtMs || 0),
      };
    }

    const nowMs = Date.now();
    const currentlyActive =
      (ws.subscriptionStatus === 'active' || ws.subscriptionStatus === 'past_due') &&
      typeof ws.currentPeriodEndsAtMs === 'number' &&
      ws.currentPeriodEndsAtMs > nowMs;
    const periodStartsAtMs = currentlyActive ? (ws.currentPeriodEndsAtMs as number) : nowMs;
    const periodEndsAtMs = periodStartsAtMs + plan.durationDays * DAY_MS;
    const monthlyPriceInr = Math.round(plan.effectiveMonthlyInr);
    const note = `Verified ${input.gateway} payment ${input.paymentRef} activated ${plan.name} (${plan.durationLabel}).`.slice(0, 240);

    tx.set(paymentRef, {
      gateway: input.gateway,
      paymentRef: input.paymentRef,
      workspaceId: input.workspaceId,
      ownerId: input.ownerId,
      planId: plan.id,
      amountPaise: input.amountPaise,
      currency: 'INR',
      currentPeriodEndsAtMs: periodEndsAtMs,
      createdAt: FieldValue.serverTimestamp(),
    });

    tx.update(wsRef, {
      subscriptionStatus: 'active',
      planId: plan.id,
      monthlyPriceInr,
      currentPeriodEndsAtMs: periodEndsAtMs,
      readOnlyMode: false,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const ledgerCommon = {
      status: 'active',
      planId: plan.id,
      planName: plan.name,
      monthlyPriceInr,
      currentPeriodStartsAtMs: periodStartsAtMs,
      currentPeriodEndsAtMs: periodEndsAtMs,
      readOnlyEnforced: false,
      lastStateChangeNote: note,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (billingSnap.exists) {
      tx.update(billingRef, ledgerCommon);
    } else {
      tx.set(billingRef, {
        billingId: 'subscription',
        workspaceId: input.workspaceId,
        ownerId: input.ownerId,
        currency: 'INR',
        trialDays: Number(ws.trialDays || 20),
        trialStartsAtMs: Number(ws.trialStartsAtMs || nowMs),
        trialEndsAtMs: Number(ws.trialEndsAtMs || nowMs),
        billingEmail: String(ws.contactEmail || ''),
        gstNumber: String(ws.taxId || ''),
        createdAt: FieldValue.serverTimestamp(),
        ...ledgerCommon,
      });
    }

    tx.set(auditRef, {
      logId: auditRef.id,
      workspaceId: input.workspaceId,
      ownerId: input.ownerId,
      actorId: input.ownerId,
      actorName: 'Nexvora Billing (verified payment)',
      actorRole: 'owner',
      category: 'subscription',
      action: 'subscription.payment_verified_activation',
      targetType: 'SubscriptionLedger',
      targetId: 'subscription',
      summary: note,
      severity: 'info',
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      activated: true,
      alreadyProcessed: false,
      planId: plan.id,
      currentPeriodEndsAtMs: periodEndsAtMs,
    };
  });
}

/**
 * Owner-initiated cancellation: workspace becomes safe read-only. Re-activation requires a new
 * verified payment (there is no client path back to 'active').
 */
export async function cancelSubscriptionServerSide(params: {
  workspaceId: string;
  ownerId: string;
  note?: string;
}): Promise<void> {
  const db = getAdminDb();
  const wsRef = db.collection('workspaces').doc(params.workspaceId);
  const billingRef = wsRef.collection('billing').doc('subscription');
  const auditRef = wsRef.collection('auditLogs').doc(`log_cancel_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const note = (params.note || 'Owner cancelled subscription; workspace set to safe read-only.').slice(0, 240);

  await db.runTransaction(async (tx) => {
    const [wsSnap, billingSnap] = await Promise.all([tx.get(wsRef), tx.get(billingRef)]);
    if (!wsSnap.exists) throw new Error('WORKSPACE_NOT_FOUND');
    if ((wsSnap.data() || {}).ownerId !== params.ownerId) throw new Error('NOT_WORKSPACE_OWNER');

    tx.update(wsRef, {
      subscriptionStatus: 'cancelled',
      readOnlyMode: true,
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (billingSnap.exists) {
      tx.update(billingRef, {
        status: 'cancelled',
        readOnlyEnforced: true,
        lastStateChangeNote: note,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    tx.set(auditRef, {
      logId: auditRef.id,
      workspaceId: params.workspaceId,
      ownerId: params.ownerId,
      actorId: params.ownerId,
      actorName: 'Workspace Owner',
      actorRole: 'owner',
      category: 'subscription',
      action: 'subscription.cancelled',
      targetType: 'SubscriptionLedger',
      targetId: 'subscription',
      summary: note,
      severity: 'warning',
      createdAt: FieldValue.serverTimestamp(),
    });
  });
}
