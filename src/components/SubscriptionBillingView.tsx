import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  HelpCircle,
  Info,
  Lock,
  Mail,
  Phone,
  Save,
  Shield,
  Smartphone,
  Sparkles,
  Zap,
  X,
} from 'lucide-react';
import {
  formatInrCurrency,
  getEffectiveWorkspacePlan,
  getPlanDefinition,
  getPlanEntitlements,
  getPlansForCycle,
  type PaidBillingCycle,
  type SubscriptionPlanId,
} from '../config/subscriptionPlans';
import { useTenant } from '../context/TenantContext';
import { isOwnerForBilling, ROLE_CATALOG } from '../security/primitives';
import {
  calculateTrialMetrics,
  SUBSCRIPTION_STATE_CATALOG,
  SUBSCRIPTION_STATES_LIST,
  updateOwnerBillingMetadata,
} from '../services/subscriptionDomain';
import type { SubscriptionStatus } from '../types/domain';
import { KpiCard, PageHeader, StatusBadge } from './ui/DesignSystem';
import { NexvoraLogo } from './ui/NexvoraLogo';

export const SubscriptionBillingView: React.FC = () => {
  const {
    user,
    activeWorkspace,
    businessConfig,
    subscriptionLedger,
    records,
    securityContext,
    effectiveRole,
    setRoleSimulationOverride,
    sendPhoneOtp,
    linkPhoneToAccount,
    resendVerificationEmail,
    notify,
    notifyError,
  } = useTenant();

  const [billingEmail, setBillingEmail] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [stateNote, setStateNote] = useState('');
  const [transitioning, setTransitioning] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);

  // Billing Cycle Toggle (1 Month / 6 Months / 12 Months)
  const [billingCycle, setBillingCycle] = useState<PaidBillingCycle>('annual');

  // Switch Plan Modal state
  const [switchPlanOpen, setSwitchPlanOpen] = useState(false);
  const [targetPlanId, setTargetPlanId] = useState<SubscriptionPlanId>('nexvora_enterprise_annual');
  const [confirmedPlanTerms, setConfirmedPlanTerms] = useState(false);
  const [checkoutNotice, setCheckoutNotice] = useState<{
    planName: string;
    message: string;
    setupGuide?: { supportedGateways: string[]; requiredEnvVars: string[] };
  } | null>(null);

  // Gateway checklist modal
  const [gatewayInfoOpen, setGatewayInfoOpen] = useState(false);

  useEffect(() => {
    if (subscriptionLedger) {
      setBillingEmail(subscriptionLedger.billingEmail);
      setGstNumber(subscriptionLedger.gstNumber);
    } else if (activeWorkspace) {
      setBillingEmail(activeWorkspace.contactEmail);
      setGstNumber(activeWorkspace.taxId);
    }
  }, [subscriptionLedger, activeWorkspace]);

  // Verify returning live Stripe Checkout session automatically when keys are configured
  useEffect(() => {
    if (typeof window === 'undefined' || !subscriptionLedger || !activeWorkspace || !securityContext) return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('stripe_session_id');
    const paidPlanId = params.get('plan_id') as SubscriptionPlanId | null;
    if (!sessionId || !paidPlanId) return;

    let active = true;
    (async () => {
      try {
        setTransitioning(true);
        const token = await user?.getIdToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'x-nexvora-workspace-id': activeWorkspace.workspaceId,
        };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const verifyRes = await fetch('/api/v1/billing/verify-stripe', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sessionId,
            workspaceId: activeWorkspace.workspaceId,
            planId: paidPlanId,
          }),
        });
        const verifyData = await verifyRes.json().catch(() => ({}));
        if (!verifyRes.ok || !verifyData.verified) {
          throw new Error(verifyData?.error?.message || 'Stripe payment verification failed.');
        }
        // Plan activation is performed by the trusted server after verifying the payment.
        const paidPlanDef = getPlanDefinition(paidPlanId);
        if (active) {
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, '', cleanUrl);
          notify(
            'info',
            'Live Payment Verified',
            `Subscription switched to ${paidPlanDef.name} (${paidPlanDef.durationLabel}).`
          );
        }
      } catch (err) {
        if (active) notifyError(err);
      } finally {
        if (active) setTransitioning(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [subscriptionLedger, activeWorkspace, securityContext, user]);

  if (!activeWorkspace || !securityContext) return null;

  const isOwnerAllowed = isOwnerForBilling(securityContext);

  // Enforce strict Owner-Only Billing Access
  if (!isOwnerAllowed) {
    return (
      <div className="max-w-3xl mx-auto py-12">
        <div className="border border-rose-500/40 bg-rose-950/20 rounded-xl p-8 space-y-5">
          <div className="flex items-center gap-3 text-rose-400">
            <Lock className="w-6 h-6 shrink-0" />
            <h1 className="text-xl font-bold text-white">
              Owner-Only Billing & Subscription Boundary
            </h1>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            Access to <span className="font-mono text-white">/billing/subscription</span> and
            subscription lifecycle transitions is restricted exclusively to the{' '}
            <span className="font-semibold text-white">Workspace Owner</span> (
            <span className="font-mono">billing:owner_access</span>). Your active role perspective
            is currently{' '}
            <span className="font-mono text-amber-300 font-semibold">
              {ROLE_CATALOG[effectiveRole]?.label ?? effectiveRole} ({effectiveRole})
            </span>
            .
          </p>

          <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-lg text-xs font-mono text-slate-400 space-y-1">
            <div>Security Gate: assertOwnerBillingAccess(ctx) -&gt; DENIED</div>
            <div>Firestore Rule: match /workspaces/&#123;workspaceId&#125;/billing/&#123;billingId&#125; -&gt; isWorkspaceOwner</div>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={() => setRoleSimulationOverride(null)}
              className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer"
            >
              Restore Workspace Owner Role Perspective
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentStatus = activeWorkspace.subscriptionStatus;
  const currentMeta = SUBSCRIPTION_STATE_CATALOG[currentStatus];
  const trialMetrics = calculateTrialMetrics(
    activeWorkspace.trialStartsAtMs,
    activeWorkspace.trialEndsAtMs
  );
  const currentPlan = getPlanDefinition(subscriptionLedger?.planId || activeWorkspace.planId);
  const effectivePlan = getEffectiveWorkspacePlan(
    subscriptionLedger?.planId || activeWorkspace.planId,
    currentStatus
  );
  const entitlements = getPlanEntitlements(
    subscriptionLedger?.planId || activeWorkspace.planId,
    currentStatus
  );
  const targetPlanDef = getPlanDefinition(targetPlanId);
  const displayPlansList = getPlansForCycle(billingCycle);

  // Only cancellation can be requested by the client, and it is executed by the trusted server.
  // Activation / trial / expiry transitions are system-managed (verified payment + time based).
  const handleStateChange = async (nextStatus: SubscriptionStatus) => {
    if (nextStatus !== 'cancelled') {
      notifyError(new Error('This state is managed automatically by Nexvora billing and cannot be set manually.'));
      return;
    }
    setTransitioning(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/v1/billing/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-nexvora-workspace-id': activeWorkspace.workspaceId,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          workspaceId: activeWorkspace.workspaceId,
          note: stateNote || 'Owner cancelled subscription',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data?.error?.message || 'Unable to cancel subscription.');
      }
      setStateNote('');
      notify('warning', `Subscription State: ${SUBSCRIPTION_STATE_CATALOG.cancelled.label}`, SUBSCRIPTION_STATE_CATALOG.cancelled.operationalImpact);
    } catch (err) {
      notifyError(err);
    } finally {
      setTransitioning(false);
    }
  };

  const handleSwitchPlanSubmit = async () => {
    if (!subscriptionLedger) return;
    if (!confirmedPlanTerms) {
      notifyError(new Error('Please confirm the renewal terms before proceeding.'));
      return;
    }
    setTransitioning(true);
    setCheckoutNotice(null);
    try {
      const token = await user?.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-nexvora-workspace-id': activeWorkspace.workspaceId,
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const intentRes = await fetch('/api/v1/billing/checkout-intent', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          planId: targetPlanId,
          workspaceId: activeWorkspace.workspaceId,
          originUrl: typeof window !== 'undefined' ? window.location.origin + window.location.pathname : undefined,
        }),
      });
      const intent = await intentRes.json().catch(() => ({}));
      if (intent?.error?.code === 'PAYMENTS_NOT_CONFIGURED') {
        setCheckoutNotice({
          planName: targetPlanDef.name,
          message: intent.error.message,
          setupGuide: intent.setupGuide,
        });
        return;
      }
      if (!intentRes.ok || intent.ok === false) {
        throw new Error(intent?.error?.message || 'Unable to initialize subscription checkout.');
      }

      // 1. Live Payment Gateway Mode (automatically active when Razorpay/Stripe server keys are configured)
      if (intent.status === 'GATEWAY_READY') {
        if (intent.gateway === 'stripe' && intent.checkoutUrl) {
          window.location.assign(intent.checkoutUrl);
          return;
        }

        if (intent.gateway === 'razorpay' && intent.orderId && intent.keyId) {
          const loadRazorpay = () =>
            new Promise<void>((resolve, reject) => {
              if ((window as any).Razorpay) {
                resolve();
                return;
              }
              const script = document.createElement('script');
              script.src = 'https://checkout.razorpay.com/v1/checkout.js';
              script.async = true;
              script.onload = () => resolve();
              script.onerror = () => reject(new Error('Failed to load Razorpay Checkout SDK.'));
              document.body.appendChild(script);
            });

          await loadRazorpay();

          await new Promise<void>((resolve, reject) => {
            const RazorpayCtor = (window as any).Razorpay;
            const rzp = new RazorpayCtor({
              key: intent.keyId,
              amount: intent.amountPaise,
              currency: intent.currency || 'INR',
              name: 'NEXVORA ERP',
              description: `${targetPlanDef.name} (${targetPlanDef.durationLabel})`,
              order_id: intent.orderId,
              prefill: {
                name: user?.displayName || activeWorkspace.name,
                email: billingEmail || user?.email || activeWorkspace.contactEmail,
              },
              handler: async (response: {
                razorpay_order_id: string;
                razorpay_payment_id: string;
                razorpay_signature: string;
              }) => {
                try {
                  const verifyRes = await fetch('/api/v1/billing/verify-razorpay', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                      ...response,
                      workspaceId: activeWorkspace.workspaceId,
                      planId: targetPlanId,
                    }),
                  });
                  const verifyData = await verifyRes.json().catch(() => ({}));
                  if (!verifyRes.ok || !verifyData.verified) {
                    throw new Error(verifyData?.error?.message || 'Razorpay signature verification failed.');
                  }
                  // Server verified the payment (order, amount, plan, workspace) and activated the plan.
                  resolve();
                } catch (verifyErr) {
                  reject(verifyErr);
                }
              },
              modal: {
                ondismiss: () => reject(new Error('Payment window closed before completing checkout.')),
              },
            });
            rzp.open();
          });

          setSwitchPlanOpen(false);
          setConfirmedPlanTerms(false);
          notify(
            'info',
            'Live Payment Verified & Plan Activated',
            `Workspace switched to ${targetPlanDef.name} (${targetPlanDef.durationLabel}).`
          );
          return;
        }
      }

      // No offline / simulated activation exists: if the gateway did not return GATEWAY_READY, nothing is activated.
      throw new Error('Checkout could not be started. No plan was activated.');
    } catch (err) {
      notifyError(err);
    } finally {
      setTransitioning(false);
    }
  };

  const handleSaveBillingProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subscriptionLedger) return;
    setSavingMeta(true);
    try {
      await updateOwnerBillingMetadata(securityContext, subscriptionLedger, {
        billingEmail,
        gstNumber,
        note: 'Updated owner billing email and GSTIN',
      });
      notify('info', 'Billing Profile Saved', 'Updated owner billing invoice email and GSTIN.');
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <PageHeader
        badge="NEXVORA Governance · 20-Day Free Trial Applied · Owner Sovereignty"
        title="Subscription Plans, Billing & Commercial Governance"
        description="Oversee your active NEXVORA workspace plan, 20-day trial evaluation window, renewal terms, and safe read-only data preservation."
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        metaRight={
          <div className="px-3.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/80 text-xs font-mono text-slate-300">
            Records Preserved: <strong className="text-white">{records.length}</strong>
          </div>
        }
      />

      {/* 4-KPI Overview Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active Commercial Plan"
          value={currentStatus === 'trial' ? '20-Day Enterprise Trial' : currentPlan.name}
          sublabel={
            currentStatus === 'trial' || currentPlan.totalPriceInr === 0
              ? 'Full Enterprise Access Unlocked · ₹0'
              : `${formatInrCurrency(currentPlan.totalPriceInr)} / ${currentPlan.durationLabel}`
          }
          tone="default"
        />
        <KpiCard
          label="Lifecycle Status"
          value={currentMeta.label}
          sublabel={currentMeta.accessLevelLabel}
          tone={currentMeta.isReadOnly ? 'amber' : 'emerald'}
        />
        <KpiCard
          label="Trial Window Countdown"
          value={`${trialMetrics.daysRemaining} Days Left`}
          sublabel={`${trialMetrics.daysElapsed} of ${trialMetrics.totalDays} days consumed`}
          tone="sky"
        />
        <KpiCard
          label="Workspace Write Lock"
          value={securityContext.isReadOnly ? 'READ-ONLY LOCKED' : 'WRITABLE'}
          sublabel={`Period Ends: ${new Date(activeWorkspace.currentPeriodEndsAtMs).toISOString().slice(0, 10)}`}
          tone={securityContext.isReadOnly ? 'amber' : 'emerald'}
        />
      </section>

      {/* 20-Day Enterprise Free Trial OR Active Paid Plan Entitlements Card */}
      {currentStatus === 'trial' ? (
        <section className="border border-emerald-500/30 bg-[#0c1220] rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <NexvoraLogo size="md" variant="full" className="shrink-0" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    20-Day Free Trial — Full Enterprise Tier Access Unlocked
                  </h2>
                  <span className="highlight-designed-emerald">Enterprise Features Active</span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Enjoy Unlimited Users & Roles, Custom AI Agent & Autopilot Radar, API & Webhook Access, and Unlimited AI Queries during trial ({new Date(activeWorkspace.trialStartsAtMs).toISOString().slice(0, 10)} to {new Date(activeWorkspace.trialEndsAtMs).toISOString().slice(0, 10)}).
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="highlight-designed-sky tabular-nums">
                {trialMetrics.daysRemaining} / {trialMetrics.totalDays} Days Left
              </span>
              <button
                type="button"
                onClick={() => {
                  setTargetPlanId('nexvora_enterprise_annual');
                  setSwitchPlanOpen(true);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors cursor-pointer"
              >
                Keep Enterprise Access
              </button>
            </div>
          </div>

          <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all"
              style={{ width: `${Math.max(5, 100 - trialMetrics.progressPercent)}%` }}
            />
          </div>

          <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>
              Active Entitlements: <strong className="text-slate-200">{effectivePlan.maxUsersLabel}</strong> ·{' '}
              <strong className="text-slate-200">{effectivePlan.aiQueriesQuota}</strong> ·{' '}
              Zero data loss guarantee across all {records.length} records.
            </span>
            <span className="font-mono text-slate-300">
              NEXVORA Ledger Verified
            </span>
          </div>
        </section>
      ) : (
        <section className="border border-slate-800 bg-[#0c1220] rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <NexvoraLogo size="md" variant="full" className="shrink-0" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    Active Subscription: {currentPlan.name} ({currentPlan.durationLabel})
                  </h2>
                  <StatusBadge
                    status={currentMeta.label}
                    tone={
                      currentMeta.semanticTone === 'critical'
                        ? 'danger'
                        : currentMeta.semanticTone === 'warning'
                          ? 'warning'
                          : 'success'
                    }
                  />
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {currentPlan.summary} · Support Tier: <span className="text-slate-200 font-medium">{entitlements.supportTierLabel}</span>
                </p>
              </div>
            </div>
            {entitlements.tier !== 'enterprise' && (
              <button
                type="button"
                onClick={() => {
                  setTargetPlanId(entitlements.tier === 'starter' ? 'nexvora_growth_annual' : 'nexvora_enterprise_annual');
                  setSwitchPlanOpen(true);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                Upgrade Tier
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
              <span className="text-[10px] font-mono text-slate-500 uppercase block">Businesses</span>
              <span className="font-semibold text-white">{entitlements.maxBusinesses} Max</span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
              <span className="text-[10px] font-mono text-slate-500 uppercase block">Team Seats</span>
              <span className="font-semibold text-white">
                {Number.isFinite(entitlements.maxUsers) ? `${entitlements.maxUsers} User${entitlements.maxUsers > 1 ? 's' : ''}` : 'Unlimited'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
              <span className="text-[10px] font-mono text-slate-500 uppercase block">Inventory SKUs</span>
              <span className="font-semibold text-white">
                {Number.isFinite(entitlements.maxInventoryItems) ? `Max ${entitlements.maxInventoryItems}` : 'Unlimited'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
              <span className="text-[10px] font-mono text-slate-500 uppercase block">GST Invoicing</span>
              <span className={`font-semibold ${entitlements.gstInvoicingIncluded ? 'text-emerald-400' : 'text-amber-400'}`}>
                {entitlements.gstInvoicingIncluded ? 'Included' : 'Locked (Growth+)'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
              <span className="text-[10px] font-mono text-slate-500 uppercase block">AI Queries / Mo</span>
              <span className="font-semibold text-white">
                {Number.isFinite(entitlements.monthlyAiQueriesLimit) ? `${entitlements.monthlyAiQueriesLimit}/mo` : 'Unlimited'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
              <span className="text-[10px] font-mono text-slate-500 uppercase block">AI & Webhooks</span>
              <span className="font-semibold text-white">
                {entitlements.aiAgentLevel === 'custom_autopilot'
                  ? 'Autopilot + API'
                  : entitlements.aiAgentLevel === 'basic'
                    ? 'Basic AI Agent'
                    : 'No AI Agent'}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* NEXVORA Pricing & Subscription Plans Selection Grid */}
      <section className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-emerald-400" />
              <h2 className="text-lg font-bold text-white">NEXVORA Commercial Plans</h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Compare 1-Month, 6-Month, and 12-Month billing. Save up to ₹3,999 with Enterprise annual billing.
            </p>
          </div>

          {/* 3-Way Billing Cycle Toggle: 1 Month / 6 Months / 12 Months */}
          <div className="inline-flex flex-wrap items-center gap-1.5 p-1 bg-slate-900 border border-slate-800 rounded-lg self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              1 Month
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('semi_annual')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                billingCycle === 'semi_annual'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span>6 Months</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  billingCycle === 'semi_annual'
                    ? 'bg-slate-950 text-emerald-300'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                Save up to ₹1,005
              </span>
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                billingCycle === 'annual'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span>12 Months</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  billingCycle === 'annual'
                    ? 'bg-slate-950 text-emerald-300'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                Save up to ₹3,999
              </span>
            </button>
          </div>
        </div>

        {/* 3 Plans Grid (Anchor Pricing: Enterprise Highlighted) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {displayPlansList.map((plan) => {
            const isCurrent = activeWorkspace.planId === plan.id && currentStatus === 'active';
            const isEnterprise = plan.tier === 'enterprise';
            return (
              <div
                key={plan.id}
                className={`rounded-xl border p-6 flex flex-col justify-between space-y-5 transition-all relative ${
                  isEnterprise
                    ? 'border-emerald-500 bg-slate-900/95 ring-1 ring-emerald-500/50 shadow-2xl'
                    : 'border-slate-800 bg-[#0c1220] hover:border-slate-700'
                }`}
              >
                {isEnterprise && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500 text-slate-950 shadow-md whitespace-nowrap">
                    Most Popular · Best Value
                  </div>
                )}

                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-bold font-mono text-emerald-400 uppercase tracking-wide">
                        {plan.targetAudience}
                      </span>
                      <h3 className="text-xl font-extrabold text-white font-brand mt-0.5">{plan.name}</h3>
                    </div>
                    {plan.savingsBadge && (
                      <span className="px-2.5 py-1 rounded-md text-[11px] font-bold font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0 tabular-nums">
                        {plan.savingsBadge}
                      </span>
                    )}
                  </div>

                  <div className="py-3 border-y border-slate-800/80 space-y-1">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-3xl font-extrabold text-white font-mono tabular-nums">
                        {formatInrCurrency(plan.totalPriceInr)}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        / {plan.durationLabel}
                      </span>
                      {plan.compareAtPriceInr && (
                        <span className="text-xs text-slate-500 font-mono line-through tabular-nums">
                          {formatInrCurrency(plan.compareAtPriceInr)}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-emerald-400 font-mono tabular-nums">
                      Effective: ~{formatInrCurrency(plan.effectiveMonthlyInr)}/month
                    </div>
                    {plan.savingsLabel && (
                      <div className="text-[11px] text-slate-400 font-mono">
                        {plan.savingsLabel}
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {plan.summary}
                  </p>

                  <div className="space-y-2 pt-2 border-t border-slate-800/80">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      Included Capabilities:
                    </div>
                    {plan.features.map((feat, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-xs text-slate-200">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </div>
                    ))}
                    {plan.excludedFeatures && plan.excludedFeatures.length > 0 && (
                      <div className="pt-1.5 space-y-1.5">
                        {plan.excludedFeatures.map((excl, idx) => (
                          <div key={idx} className="flex items-start gap-2 text-xs text-slate-500">
                            <X className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                            <span>{excl}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-3 pt-4 border-t border-slate-800/80">
                  <div className="text-[10px] text-slate-500 leading-normal">
                    {plan.renewalDisclosure}
                  </div>

                  {isCurrent ? (
                    <div className="py-2.5 text-center text-xs font-semibold text-emerald-400 bg-emerald-950/40 border border-emerald-500/40 rounded-lg">
                      Currently Active Plan
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setTargetPlanId(plan.id);
                        setSwitchPlanOpen(true);
                      }}
                      className={`w-full py-2.5 px-4 text-xs font-bold rounded-lg transition-colors cursor-pointer shadow-md ${
                        isEnterprise
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                      }`}
                    >
                      Select {plan.name} ({plan.durationLabel})
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Side-by-Side Tier Capability Breakdown Matrix */}
        <div className="border border-slate-800 bg-[#0c1220] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">Subscription Tier Entitlement Matrix</h3>
              <p className="text-[11px] text-slate-400">
                Exact division of ERP modules, inventory capacity, team seats, AI quotas, and automation across NEXVORA plans.
              </p>
            </div>
            <span className="text-[10px] font-mono text-emerald-400">20-Day Trial = Full Enterprise</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-mono text-slate-400">
                  <th className="py-2.5 px-4">Capability / Limit</th>
                  <th className="py-2.5 px-4">Starter (₹389/mo)</th>
                  <th className="py-2.5 px-4">Growth (₹899/mo)</th>
                  <th className="py-2.5 px-4 text-emerald-400">Enterprise (₹1,999/mo) & Trial</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-300">
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">Billing & GST Compliance</td>
                  <td className="py-2.5 px-4 text-amber-300">Basic Billing Only (No GST)</td>
                  <td className="py-2.5 px-4 text-emerald-400">Full GST Invoicing & GSTR</td>
                  <td className="py-2.5 px-4 text-emerald-400">Full GST Invoicing & GSTR</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">Inventory Capacity</td>
                  <td className="py-2.5 px-4">Max 500 SKUs</td>
                  <td className="py-2.5 px-4 text-emerald-400">Unlimited SKUs</td>
                  <td className="py-2.5 px-4 text-emerald-400">Unlimited SKUs</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">Users & Team Seats</td>
                  <td className="py-2.5 px-4">1 User (Solo Owner)</td>
                  <td className="py-2.5 px-4">Up to 3 Users</td>
                  <td className="py-2.5 px-4 text-emerald-400">Unlimited Users & 5-Tier RBAC</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">Multi-Business Workspaces</td>
                  <td className="py-2.5 px-4">1 Business</td>
                  <td className="py-2.5 px-4">Up to 3 Businesses</td>
                  <td className="py-2.5 px-4 text-emerald-400">Up to 10 Businesses</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">Reports & Analytics</td>
                  <td className="py-2.5 px-4">Basic Reports</td>
                  <td className="py-2.5 px-4 text-emerald-400">Advanced Reports & P&L Terminal</td>
                  <td className="py-2.5 px-4 text-emerald-400">Advanced Reports, P&L & Forecasting</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">Monthly AI Queries</td>
                  <td className="py-2.5 px-4">50 AI Queries / mo</td>
                  <td className="py-2.5 px-4">500 AI Queries / mo</td>
                  <td className="py-2.5 px-4 text-emerald-400">Unlimited AI Queries</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">AI Agent & Automation</td>
                  <td className="py-2.5 px-4 text-slate-500">No AI Agent</td>
                  <td className="py-2.5 px-4 text-cyan-300">Basic AI Agent (Growth Advisor)</td>
                  <td className="py-2.5 px-4 text-emerald-400">Custom AI Agent & Autopilot Radar</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium text-white">API, Webhooks & Support</td>
                  <td className="py-2.5 px-4">Standard Self-Serve</td>
                  <td className="py-2.5 px-4">Priority Email Support</td>
                  <td className="py-2.5 px-4 text-emerald-400">API & Webhooks + Dedicated Manager</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>


      {/* Account Contact Methods & Verification Status */}
      <section className="border border-slate-800 bg-[#0c1220] rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">
            Account Security & Contact Verification
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Verified contact methods for tenant sovereignty recovery and billing alerts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-emerald-400" /> Primary Email
              </span>
              {user?.emailVerified ? (
                <span className="text-emerald-400 font-mono text-[11px] flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Verified
                </span>
              ) : (
                <span className="text-amber-400 font-mono text-[11px]">Unverified</span>
              )}
            </div>
            <div className="font-mono text-sm text-white break-all">{user?.email || 'None'}</div>
            {!user?.emailVerified && (
              <button
                type="button"
                onClick={() => void resendVerificationEmail()}
                className="text-xs text-emerald-400 hover:underline cursor-pointer"
              >
                Send Verification Email
              </button>
            )}
          </div>

          <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" /> Linked Mobile Phone
              </span>
              {user?.phoneNumber ? (
                <span className="text-emerald-400 font-mono text-[11px] flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Linked
                </span>
              ) : (
                <span className="text-slate-500 font-mono text-[11px]">Not linked</span>
              )}
            </div>
            <div className="font-mono text-sm text-white">
              {user?.phoneNumber || 'No phone credential'}
            </div>
            <p className="text-[10px] text-slate-500">
              Phone linking is verified via Firebase Authentication with server-side abuse protection.
            </p>
          </div>
        </div>
      </section>

      {/* Lifecycle Controller & Billing Profile Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: 5 Lifecycle States Controller */}
        <div className="lg:col-span-7 border border-slate-800 bg-[#0c1220] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                Subscription Lifecycle State Controller
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Subscription states are managed by verified payments and time. You can only cancel manually.
              </p>
            </div>
            <Shield className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Audit Reason Note for State Transition
            </label>
            <input
              type="text"
              maxLength={240}
              value={stateNote}
              onChange={(e) => setStateNote(e.target.value)}
              placeholder="e.g., Transitioned to Active upon quarterly review"
              className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="space-y-2.5">
            {SUBSCRIPTION_STATES_LIST.map((item) => {
              const isCurrent = item.status === currentStatus;
              return (
                <div
                  key={item.status}
                  className={`p-3.5 rounded-lg border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isCurrent
                      ? 'border-emerald-500/80 bg-slate-900/90'
                      : 'border-slate-800 bg-slate-950/40 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-white">{item.label}</span>
                      {isCurrent && (
                        <span className="text-[10px] font-mono text-emerald-400">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 leading-relaxed">
                      {item.summary}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent || transitioning || item.status !== 'cancelled' || currentStatus === 'expired'}
                    onClick={() => handleStateChange(item.status)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      item.isReadOnly
                        ? 'bg-amber-600 hover:bg-amber-500 text-white'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    }`}
                  >
                    {isCurrent ? 'Current State' : item.status === 'cancelled' ? 'Cancel Subscription' : 'System-managed'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Owner Billing Profile */}
        <div className="lg:col-span-5 border border-slate-800 bg-[#0c1220] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-white">Owner Billing Profile</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Saved to <span className="font-mono text-white">/billing/subscription</span>.
              </p>
            </div>
            <CreditCard className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>

          <form onSubmit={handleSaveBillingProfile} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Billing Invoice Email Address
              </label>
              <input
                type="email"
                required
                maxLength={254}
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
                placeholder="invoices@company.in"
                className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Corporate GSTIN / Tax Identification
              </label>
              <input
                type="text"
                maxLength={40}
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                placeholder="27AAACB1234F1Z5"
                className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={savingMeta}
                className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingMeta ? 'Saving Profile...' : 'Save Billing Profile'}</span>
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Switch Plan Activation Modal */}
      {switchPlanOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="max-w-lg w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-white">
                Confirm Plan Activation: {targetPlanDef.name}
              </h3>
              <button
                type="button"
                onClick={() => setSwitchPlanOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {checkoutNotice ? (
              <div className="space-y-4">
                <div className="p-4 rounded-lg border border-amber-500/40 bg-amber-950/20 space-y-3">
                  <div className="flex items-center gap-2.5 text-amber-300 font-semibold text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Live Checkout Gateway Not Configured (Server-Side)</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {checkoutNotice.message}
                  </p>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    In compliance with NEXVORA production-readiness standards, simulated / fake payment success is disabled. Subscriptions cannot be transitioned to an active paid state without verified gateway credentials.
                  </p>
                  {checkoutNotice.setupGuide && (
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded font-mono text-[11px] text-slate-300 space-y-1.5">
                      <div className="text-amber-400 font-semibold">Required Server Environment Variables:</div>
                      <div>{checkoutNotice.setupGuide.requiredEnvVars.join(', ')}</div>
                      <div className="text-slate-500 pt-1">
                        Supported: {checkoutNotice.setupGuide.supportedGateways.join(' · ')}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutNotice(null);
                      setSwitchPlanOpen(false);
                    }}
                    className="px-4 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer"
                  >
                    Acknowledge & Close
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-3 text-xs text-slate-300">
                  <div className="grid grid-cols-2 gap-3 bg-slate-950 p-4 rounded-lg border border-slate-800 font-mono">
                    <div>
                      <span className="text-slate-500">Duration:</span>
                      <div className="text-white font-semibold">{targetPlanDef.durationLabel}</div>
                    </div>
                    <div>
                      <span className="text-slate-500">Total Price:</span>
                      <div className="text-white font-semibold">{formatInrCurrency(targetPlanDef.totalPriceInr)}</div>
                    </div>
                    <div>
                      <span className="text-slate-500">Effective Monthly:</span>
                      <div className="text-emerald-400 font-semibold">~{formatInrCurrency(targetPlanDef.effectiveMonthlyInr)}/mo</div>
                    </div>
                    <div>
                      <span className="text-slate-500">Savings:</span>
                      <div className="text-emerald-400">{targetPlanDef.savingsLabel || 'Standard'}</div>
                    </div>
                  </div>

                  <p className="text-slate-400 leading-relaxed text-[11px]">
                    {targetPlanDef.renewalDisclosure}
                  </p>

                  <label className="flex items-start gap-2.5 pt-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={confirmedPlanTerms}
                      onChange={(e) => setConfirmedPlanTerms(e.target.checked)}
                      className="mt-0.5 accent-emerald-500 w-4 h-4 rounded cursor-pointer"
                    />
                    <span className="text-[11px] leading-relaxed">
                      I confirm the billing duration ({targetPlanDef.durationLabel}) and authorize this plan activation for workspace{' '}
                      <strong className="text-white">{activeWorkspace.name}</strong>.
                    </span>
                  </label>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSwitchPlanOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={transitioning || !confirmedPlanTerms}
                    onClick={handleSwitchPlanSubmit}
                    className="px-5 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {transitioning ? 'Verifying Checkout...' : `Activate ${targetPlanDef.name}`}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Gateway Integration Info Modal */}
      {gatewayInfoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="max-w-lg w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-400" />
                <h3 className="text-base font-semibold text-white">Payment Gateway Architecture Notice</h3>
              </div>
              <button
                type="button"
                onClick={() => setGatewayInfoOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              In Version 1, NEXVORA operates in verified offline ledger mode. Payment gateway credentials are
              isolated server-side to guarantee zero client-side secret exposure.
            </p>

            <div className="space-y-2 text-xs text-slate-300 bg-slate-950 p-4 rounded-lg border border-slate-800 font-mono">
              <div>Supported Gateways: Razorpay (India UPI/Cards) · Stripe (International)</div>
              <div>Server Environment Variables:</div>
              <div className="text-slate-400">RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET</div>
              <div className="text-slate-400">STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET</div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setGatewayInfoOpen(false)}
                className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SubscriptionBillingView;
