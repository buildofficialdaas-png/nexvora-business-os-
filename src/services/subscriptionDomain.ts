import { db, doc, getDoc, getInMemoryFirestoreTestStore, serverTimestamp, updateDoc } from '../lib/firebase';
import { handleFirestoreError, NexvoraAppError, OperationType } from '../lib/errors';
import {
  BLUEPRINT_CONSTRAINTS,
  computeReadOnlyLock,
  sanitizeString,
  withOwnerBillingGuard,
} from '../security/primitives';
import {
  getPlanDefinition,
  TRIAL_DURATION_DAYS,
  TRIAL_DURATION_MS,
  type SubscriptionPlanId,
} from '../config/subscriptionPlans';
import type {
  SubscriptionLedger,
  SubscriptionStatus,
  TenantSecurityContext,
} from '../types/domain';
import { writeAuditLog } from './workspaceService';

export interface SubscriptionStateDescriptor {
  status: SubscriptionStatus;
  label: string;
  accessLevelLabel: string;
  isReadOnly: boolean;
  summary: string;
  operationalImpact: string;
  semanticTone: 'nominal' | 'warning' | 'critical';
}

export const SUBSCRIPTION_STATE_CATALOG: Record<
  SubscriptionStatus,
  SubscriptionStateDescriptor
> = {
  trial: {
    status: 'trial',
    label: '20-Day Free Trial',
    accessLevelLabel: 'Full Read / Write Access',
    isReadOnly: false,
    summary: 'Full multi-tenant operating system access during the 20-day evaluation window.',
    operationalImpact:
      'All workspace configuration, RBAC administration, and vertical foundation operations are fully writable.',
    semanticTone: 'nominal',
  },
  active: {
    status: 'active',
    label: 'Active Paid Plan',
    accessLevelLabel: 'Full Read / Write Access',
    isReadOnly: false,
    summary: 'Recurring subscription active across monthly, 6-month, or annual billing periods.',
    operationalImpact:
      'Unrestricted tenant operations, team role administration, and continuous audit trail logging.',
    semanticTone: 'nominal',
  },
  past_due: {
    status: 'past_due',
    label: 'Past Due — Grace Window',
    accessLevelLabel: 'Grace Period Read / Write',
    isReadOnly: false,
    summary: 'Renewal cycle requires attention; workspace remains operational during grace window.',
    operationalImpact:
      'Operations remain writable while the Workspace Owner resolves renewal status before expiration.',
    semanticTone: 'warning',
  },
  cancelled: {
    status: 'cancelled',
    label: 'Cancelled — Read-Only Archive',
    accessLevelLabel: 'Safe Read-Only Mode',
    isReadOnly: true,
    summary: 'Subscription has been cancelled by the Workspace Owner.',
    operationalImpact:
      'All tenant data and audit logs remain safely viewable. Mutations are locked until reactivated by the Owner.',
    semanticTone: 'critical',
  },
  expired: {
    status: 'expired',
    label: 'Expired — Safe Read-Only Lock',
    accessLevelLabel: 'Safe Read-Only Mode',
    isReadOnly: true,
    summary: '20-day trial or billing period has expired without active renewal.',
    operationalImpact:
      'Zero data loss: all historical records and configurations remain readable, while write mutations are safely blocked.',
    semanticTone: 'critical',
  },
};

export const SUBSCRIPTION_STATES_LIST: SubscriptionStateDescriptor[] = [
  SUBSCRIPTION_STATE_CATALOG.trial,
  SUBSCRIPTION_STATE_CATALOG.active,
  SUBSCRIPTION_STATE_CATALOG.past_due,
  SUBSCRIPTION_STATE_CATALOG.cancelled,
  SUBSCRIPTION_STATE_CATALOG.expired,
];

export function calculateTrialMetrics(
  trialStartsAtMs: number,
  trialEndsAtMs: number,
  nowMs: number = Date.now(),
  configuredTrialDays: number = TRIAL_DURATION_DAYS
): {
  totalDays: number;
  daysElapsed: number;
  daysRemaining: number;
  progressPercent: number;
  isTrialWindowExpired: boolean;
} {
  const msPerDay = 86_400_000;
  const rawSpanDays = Math.round((trialEndsAtMs - trialStartsAtMs) / msPerDay);
  // Total trial window is 100 for legacy records, otherwise strictly 20 days (preventing the 23-day expansion bug)
  const totalDays = rawSpanDays === 100 ? 100 : (configuredTrialDays > 0 ? configuredTrialDays : 20);

  // Exact calendar days elapsed from initial trial inception
  const elapsedFromStart = Math.max(0, Math.floor((nowMs - trialStartsAtMs) / msPerDay));
  const daysElapsed = Math.max(0, Math.min(totalDays, elapsedFromStart));
  const daysRemaining = Math.max(0, totalDays - daysElapsed);
  const progressPercent = Math.min(100, Math.max(0, Math.round((daysElapsed / totalDays) * 100)));

  return {
    totalDays,
    daysElapsed,
    daysRemaining,
    progressPercent,
    isTrialWindowExpired: nowMs >= trialEndsAtMs || daysRemaining === 0,
  };
}

/**
 * Fetches the owner-only SubscriptionLedger document at /workspaces/{workspaceId}/billing/subscription.
 */
export async function fetchOwnerSubscriptionLedger(
  ctx: TenantSecurityContext
): Promise<SubscriptionLedger | null> {
  return withOwnerBillingGuard(ctx, ctx.workspaceId, async () => {
    const path = `workspaces/${ctx.workspaceId}/billing/subscription`;
    try {
      const snap = await getDoc(doc(db, 'workspaces', ctx.workspaceId, 'billing', 'subscription'));
      if (!snap.exists()) return null;
      return snap.data() as SubscriptionLedger;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  });
}

/**
 * Owner-only subscription lifecycle transition.
 * Synchronizes both `/workspaces/{workspaceId}` and `/workspaces/{workspaceId}/billing/subscription`
 * and records an immutable security/subscription audit event.
 */
export async function transitionWorkspaceSubscriptionState(
  ctx: TenantSecurityContext,
  currentLedger: SubscriptionLedger,
  nextStatus: SubscriptionStatus,
  reasonNote: string,
  targetPlanId?: SubscriptionPlanId
): Promise<void> {
  // SECURITY (Phase 1 billing lock): subscription state is server-authoritative.
  // This client-side helper is retained ONLY for the in-memory test harness; in a real
  // runtime Firestore rules reject these writes and the helper refuses to run at all.
  if (getInMemoryFirestoreTestStore() === null) {
    throw new NexvoraAppError(
      'RBAC_PERMISSION_DENIED',
      'Subscription state can only be changed by the Nexvora billing server (verified payment or cancellation).'
    );
  }
  return withOwnerBillingGuard(ctx, ctx.workspaceId, async () => {
    const nowMs = Date.now();
    const plan = targetPlanId ? getPlanDefinition(targetPlanId) : getPlanDefinition(currentLedger.planId);
    const durationDaysMs = (plan.durationDays || 30) * 86_400_000;

    let nextTrialEndsAtMs = currentLedger.trialEndsAtMs;
    let nextPeriodStartsAtMs = currentLedger.currentPeriodStartsAtMs;
    let nextPeriodEndsAtMs = currentLedger.currentPeriodEndsAtMs;

    if (nextStatus === 'trial') {
      const trialSpanMs = (currentLedger.trialDays || TRIAL_DURATION_DAYS) * 86_400_000;
      nextTrialEndsAtMs = currentLedger.trialStartsAtMs + trialSpanMs;
      nextPeriodStartsAtMs = currentLedger.trialStartsAtMs;
      nextPeriodEndsAtMs = nextTrialEndsAtMs;
    } else if (nextStatus === 'active') {
      nextPeriodStartsAtMs = Math.max(nowMs, currentLedger.trialStartsAtMs);
      nextPeriodEndsAtMs = nextPeriodStartsAtMs + durationDaysMs;
    } else if (nextStatus === 'expired') {
      nextPeriodEndsAtMs = Math.max(currentLedger.trialStartsAtMs, nowMs - 60_000);
    }

    const readOnlyLock = computeReadOnlyLock(nextStatus, nextTrialEndsAtMs, nowMs);
    const cleanNote = sanitizeString(
      reasonNote || `Owner transitioned subscription state to ${nextStatus.toUpperCase()}`,
      BLUEPRINT_CONSTRAINTS.BILLING_NOTE_MAX_LEN
    );

    const chosenPlanId = targetPlanId || currentLedger.planId;
    const chosenPlanName = plan.name;
    const chosenMonthlyPrice = Math.round(plan.effectiveMonthlyInr);

    const workspacePath = `workspaces/${ctx.workspaceId}`;
    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId), {
        subscriptionStatus: nextStatus,
        planId: chosenPlanId,
        monthlyPriceInr: chosenMonthlyPrice,
        trialEndsAtMs: nextTrialEndsAtMs,
        currentPeriodEndsAtMs: nextPeriodEndsAtMs,
        readOnlyMode: readOnlyLock,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, workspacePath);
    }

    const billingPath = `workspaces/${ctx.workspaceId}/billing/subscription`;
    try {
      const billingPayload: Record<string, unknown> = {
        status: nextStatus,
        planId: chosenPlanId,
        planName: chosenPlanName,
        monthlyPriceInr: chosenMonthlyPrice,
        trialEndsAtMs: nextTrialEndsAtMs,
        currentPeriodStartsAtMs: nextPeriodStartsAtMs,
        currentPeriodEndsAtMs: nextPeriodEndsAtMs,
        readOnlyEnforced: readOnlyLock,
        lastStateChangeNote: cleanNote,
        updatedAt: serverTimestamp(),
      };

      if (currentLedger.status !== 'cancelled') {
        billingPayload.billingEmail = currentLedger.billingEmail;
        billingPayload.gstNumber = currentLedger.gstNumber;
      }

      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'billing', 'subscription'), billingPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, billingPath);
    }

    await writeAuditLog(ctx, {
      category: 'subscription',
      action: `subscription.state_${nextStatus}`,
      targetType: 'SubscriptionLedger',
      targetId: 'subscription',
      summary: `Subscription state changed from ${currentLedger.status.toUpperCase()} to ${nextStatus.toUpperCase()} (${readOnlyLock ? 'Read-Only Enforced' : 'Read/Write Active'}) on plan ${chosenPlanName}.`,
      severity: readOnlyLock ? 'warning' : 'info',
    });
  });
}

/**
 * Owner-only update for billing invoice email and GSTIN on the SubscriptionLedger.
 */
export async function updateOwnerBillingMetadata(
  ctx: TenantSecurityContext,
  currentLedger: SubscriptionLedger,
  input: { billingEmail: string; gstNumber: string; note?: string }
): Promise<void> {
  return withOwnerBillingGuard(ctx, ctx.workspaceId, async () => {
    const cleanEmail = sanitizeString(
      input.billingEmail,
      BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LEN
    );
    const cleanGst = sanitizeString(input.gstNumber, BLUEPRINT_CONSTRAINTS.TAX_ID_MAX_LEN);
    const cleanNote = sanitizeString(
      input.note || 'Updated billing invoice profile and GST details',
      BLUEPRINT_CONSTRAINTS.BILLING_NOTE_MAX_LEN
    );

    const billingPath = `workspaces/${ctx.workspaceId}/billing/subscription`;
    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'billing', 'subscription'), {
        status: currentLedger.status,
        trialEndsAtMs: currentLedger.trialEndsAtMs,
        currentPeriodStartsAtMs: currentLedger.currentPeriodStartsAtMs,
        currentPeriodEndsAtMs: currentLedger.currentPeriodEndsAtMs,
        readOnlyEnforced: currentLedger.readOnlyEnforced,
        billingEmail: cleanEmail,
        gstNumber: cleanGst,
        lastStateChangeNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, billingPath);
    }

    await writeAuditLog(ctx, {
      category: 'subscription',
      action: 'subscription.billing_profile_updated',
      targetType: 'SubscriptionLedger',
      targetId: 'subscription',
      summary: `Updated owner billing invoice profile (${cleanEmail}).`,
      severity: 'info',
    });
  });
}
