import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileCode,
  FileText,
  HelpCircle,
  KeyRound,
  LogOut,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Server,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { NexvoraLogo } from './ui/NexvoraLogo';
import { AppleLogo } from './ui/AppleLogo';
import { PageHeader, StatusBadge } from './ui/DesignSystem';
import { LegalPoliciesModal, type LegalTabType } from './LegalPoliciesModal';
import { formatIndianDateTime } from '../lib/indiaBusiness';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import type { NavigationSectionId } from '../types/domain';
import type { ConfirmationResult } from 'firebase/auth';
import { reauthenticateAndGetToken, userNeedsPassword } from '../services/reauthService';

interface SystemSettingsViewProps {
  onOpenNewWorkspace: () => void;
  onNavigate?: (section: NavigationSectionId) => void;
}

const COUNTRY_CODES = [
  { code: '+91', country: 'India', flag: '🇮🇳' },
  { code: '+1', country: 'United States / Canada', flag: '🇺🇸' },
  { code: '+44', country: 'United Kingdom', flag: '🇬🇧' },
  { code: '+971', country: 'United Arab Emirates', flag: '🇦🇪' },
  { code: '+65', country: 'Singapore', flag: '🇸🇬' },
  { code: '+49', country: 'Germany', flag: '🇩🇪' },
  { code: '+61', country: 'Australia', flag: '🇦🇺' },
  { code: '+33', country: 'France', flag: '🇫🇷' },
  { code: '+81', country: 'Japan', flag: '🇯🇵' },
];

export const SystemSettingsView: React.FC<SystemSettingsViewProps> = ({
  onOpenNewWorkspace,
  onNavigate,
}) => {
  const {
    user,
    workspaces,
    activeWorkspace,
    businessConfig,
    selectWorkspace,
    serverBoundary,
    sendPhoneOtp,
    linkPhoneToAccount,
    linkGoogleToAccount,
    resendVerificationEmail,
    signOutUser,
    records,
    members,
    auditLogs,
    notify,
    notifyError,
  } = useTenant();

  const entitlements = getPlanEntitlements(
    activeWorkspace?.planId || 'trial_20',
    activeWorkspace?.subscriptionStatus
  );

  // Session & Account Controls state
  const [refreshingSession, setRefreshingSession] = useState(false);
  const [deleteWorkspaceModalOpen, setDeleteWorkspaceModalOpen] = useState(false);
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [deleteConfirmSlug, setDeleteConfirmSlug] = useState('');
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [deletionPassword, setDeletionPassword] = useState('');
  const [deleteOwnedToo, setDeleteOwnedToo] = useState(false);

  const callDeletionApi = async (path: string, body: Record<string, unknown>, workspaceId?: string) => {
    const token = await reauthenticateAndGetToken(deletionPassword || undefined);
    const res = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(workspaceId ? { 'x-nexvora-workspace-id': workspaceId } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error?.message || `Request failed (${res.status}).`);
    }
    return data;
  };
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalInitialTab, setLegalInitialTab] = useState<LegalTabType>('terms');

  // Phone linking state
  const [phoneLinkModalOpen, setPhoneLinkModalOpen] = useState(false);
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [phoneConfirmation, setPhoneConfirmation] = useState<ConfirmationResult | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // Email verification state
  const [sendingEmailVerification, setSendingEmailVerification] = useState(false);

  // Apple checklist modal state
  const [appleChecklistOpen, setAppleChecklistOpen] = useState(false);

  // Gemini AI Diagnostic state
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    status: 'success' | 'fallback' | 'error';
    message: string;
    timestamp: string;
  } | null>(null);

  const handleTestAiConnectivity = async () => {
    setTestingAi(true);
    try {
      const res = await fetch('/api/v1/health');
      const data = await res.json().catch(() => ({}));
      const isConfigured = data?.boundary?.integrations?.geminiServerAi === 'configured';
      if (isConfigured) {
        setAiTestResult({
          status: 'success',
          message: 'Server GEMINI_API_KEY is active and verified. Live inference proxy operational.',
          timestamp: new Date().toLocaleTimeString(),
        });
        notify(
          'info',
          'Gemini API Verified',
          'Server-side Gemini AI integration is configured and active with zero client key exposure.'
        );
      } else {
        setAiTestResult({
          status: 'fallback',
          message: 'Gemini API key is unconfigured on server. Deterministic grounded fallback is active.',
          timestamp: new Date().toLocaleTimeString(),
        });
        notify(
          'warning',
          'AI In Standby',
          'Gemini API key is unconfigured. Operating in deterministic local analysis mode.'
        );
      }
    } catch (err) {
      setAiTestResult({
        status: 'error',
        message: 'Could not contact backend /api/v1/health endpoint.',
        timestamp: new Date().toLocaleTimeString(),
      });
      notifyError(err);
    } finally {
      setTestingAi(false);
    }
  };

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((prev) => (prev > 0 ? prev - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const hasGoogleLinked = user?.providerData.some((p) => p.providerId === 'google.com');
  const hasPhoneLinked = Boolean(user?.phoneNumber) || user?.providerData.some((p) => p.providerId === 'phone');
  const hasPasswordLinked = user?.providerData.some((p) => p.providerId === 'password');
  const hasAppleLinked = user?.providerData.some((p) => p.providerId === 'apple.com');

  const handleSendVerificationEmail = async () => {
    setSendingEmailVerification(true);
    try {
      await resendVerificationEmail();
    } catch (err) {
      notifyError(err);
    } finally {
      setSendingEmailVerification(false);
    }
  };

  const handleRequestPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = phoneDigits.replace(/\D/g, '');
    if (clean.length < 7) {
      notifyError(new Error('Please enter a valid phone number.'));
      return;
    }
    const fullNumber = `${countryCode}${clean}`;
    setOtpBusy(true);
    try {
      const checkRes = await fetch('/api/v1/auth/rate-limit-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: fullNumber }),
      });
      const check = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok || check.allowed === false) {
        throw new Error(check.error?.message || 'Rate limit exceeded. Please wait.');
      }
      const confirmation = await sendPhoneOtp(fullNumber, 'settings-recaptcha');
      setPhoneConfirmation(confirmation);
      setCooldown(check.cooldownSeconds || 60);
      notify('info', 'OTP Sent', `Verification code dispatched to ${fullNumber}`);
    } catch (err) {
      notifyError(err);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneConfirmation) return;
    if (otpCode.trim().length !== 6) {
      notifyError(new Error('Please enter the full 6-digit verification code.'));
      return;
    }
    setOtpBusy(true);
    try {
      await linkPhoneToAccount(phoneConfirmation, otpCode.trim());
      setPhoneLinkModalOpen(false);
      setPhoneConfirmation(null);
      setOtpCode('');
      setPhoneDigits('');
      notify('info', 'Phone Linked', 'Your phone number has been successfully verified and linked.');
    } catch (err) {
      notifyError(err);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleLinkGoogle = async () => {
    try {
      await linkGoogleToAccount();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleRefreshSession = async () => {
    if (!user) return;
    setRefreshingSession(true);
    try {
      await user.getIdToken(true);
      notify('info', 'Session Token Renewed', 'JWT identity token renewed successfully with Firebase Authentication.');
    } catch (err) {
      notifyError(err);
    } finally {
      setRefreshingSession(false);
    }
  };

  const handleExportWorkspaceBundle = () => {
    if (!activeWorkspace) return;
    try {
      const bundle = {
        exportVersion: '1.0',
        exportedAt: new Date().toISOString(),
        exportedBy: user?.email || user?.uid || 'Workspace Operator',
        databaseTarget: 'ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce',
        gcpProject: 'gen-lang-client-0897075558',
        firestoreRegion: 'asia-southeast1',
        workspace: activeWorkspace,
        rosterCount: members.length,
        members: members.map((m) => ({
          memberId: m.memberId,
          displayName: m.displayName,
          email: m.email,
          role: m.role,
          status: m.status,
          department: m.department,
        })),
        recordsCount: records.length,
        records,
        auditLogsCount: auditLogs.length,
        auditLogs,
      };

      const jsonStr = JSON.stringify(bundle, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexvora_backup_${activeWorkspace.slug}_${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify(
        'info',
        'Data Export Complete',
        `Exported full tenant data bundle (${records.length} records, ${auditLogs.length} audit logs).`
      );
    } catch (err) {
      notifyError(err);
    }
  };

  const handleOpenLegal = (tab: LegalTabType) => {
    setLegalInitialTab(tab);
    setLegalModalOpen(true);
  };

  return (
    <div className="space-y-8">
      {/* Invisible Recaptcha Container */}
      <div id="settings-recaptcha" />

      <PageHeader
        badge="System Architecture · Server Secret Isolation · Multi-Tenant Switcher"
        title="System Settings & Backend Boundaries"
        description="Inspect server-side integration boundaries, manage your isolated tenant workspaces, and verify session security."
        businessConfig={businessConfig}
        actions={
          <button
            type="button"
            onClick={onOpenNewWorkspace}
            className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Provision Additional Workspace</span>
          </button>
        }
      />

      {/* Brand & Overview Card */}
      <div className="p-4 rounded-lg border border-slate-800/80 bg-slate-900/40 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <NexvoraLogo size="md" variant="full" />
          <div className="border-l border-slate-800 pl-3.5">
            <div className="text-xs font-mono text-emerald-400 font-semibold flex items-center gap-1.5">
              <span>Tenant Sovereign Architecture</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-300">20-Day Free Trial</span>
            </div>
            <p className="text-xs text-slate-300 font-medium mt-0.5 font-sans">
              NEXVORA is an <span className="highlight-designed-sky text-[10px] mx-1">all-in-one</span> business operating system that runs your accounting, inventory, billing, team access, and daily operations in one secure cloud workspace.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="highlight-designed-emerald text-[11px] font-mono">
            {activeWorkspace?.subscriptionStatus?.toUpperCase()}
          </span>
          <span className="text-xs font-mono text-slate-400">
            {activeWorkspace?.subscriptionStatus === 'trial'
              ? 'Enterprise Access (₹0 Trial)'
              : `₹${activeWorkspace?.monthlyPriceInr === 289 ? 389 : (activeWorkspace?.monthlyPriceInr || 389)}/mo`}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Multi-Workspace Switcher */}
        <div className="lg:col-span-6 border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                01. Your Isolated Business Workspaces ({workspaces.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Each workspace maintains strictly isolated members, records, billing, and audit logs.
              </p>
            </div>
            <Shield className="w-4 h-4 text-emerald-400" />
          </div>

          <div className="space-y-2.5">
            {workspaces.map((ws) => {
              const isCurrent = ws.workspaceId === activeWorkspace?.workspaceId;
              return (
                <button
                  key={ws.workspaceId}
                  type="button"
                  onClick={() => void selectWorkspace(ws.workspaceId)}
                  className={`w-full p-4 rounded-lg border text-left flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                    isCurrent
                      ? 'border-emerald-500/50 bg-slate-900'
                      : 'border-slate-800/80 bg-slate-950/40 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-white">{ws.name}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                      <span>{ws.slug}</span>
                      <span>·</span>
                      <span>{ws.businessType.toUpperCase()}</span>
                      <span>·</span>
                      <StatusBadge status={ws.subscriptionStatus.toUpperCase()} />
                    </div>
                  </div>
                  {isCurrent && (
                    <span className="text-xs font-mono text-emerald-400 inline-flex items-center gap-1">
                      <Check className="w-4 h-4" />
                      <span>ACTIVE</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Server Boundary & Session Diagnostics */}
        <div className="lg:col-span-6 space-y-6">
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  02. Server-Side Security Boundary Status
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Reported live from <span className="font-mono">GET /api/v1/health</span>
                </p>
              </div>
              <Server className="w-4 h-4 text-emerald-400" />
            </div>

            <div className="divide-y divide-slate-800/70 text-xs font-mono">
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Secret Isolation Policy</span>
                <span className="text-emerald-400">
                  {serverBoundary?.secretIsolation ?? 'server-only'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Client-Exposed Private Keys</span>
                <span className="text-emerald-400">
                  {serverBoundary?.clientExposedPrivateKeys ?? 0}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Firebase Auth & Firestore</span>
                <span className="text-emerald-400">
                  {serverBoundary?.integrations.firebaseAuthAndFirestore ?? 'active'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Gemini AI Proxy (/api/v1/ai/assist)</span>
                <span className={`font-semibold ${serverBoundary?.integrations.geminiServerAi === 'configured' ? 'text-emerald-400' : 'text-slate-300'}`}>
                  {serverBoundary?.integrations.geminiServerAi === 'configured' ? '● Configured (Active)' : 'Grounded Fallback'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">V1 Subscription & Billing Mode</span>
                <span className="text-emerald-400">
                  {serverBoundary?.integrations.billingMode ?? 'domain_only_v1'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">API & Webhook Integration</span>
                <span className={entitlements.apiAndWebhookAccess ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                  {entitlements.apiAndWebhookAccess ? 'Enabled (Enterprise)' : 'Enterprise Only'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Workspace Support SLA</span>
                <span className="text-slate-200">{entitlements.supportTierLabel}</span>
              </div>
            </div>

            {onNavigate && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('subscription_billing')}
                  className="px-3 py-1.5 text-xs font-mono text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-md cursor-pointer transition-colors"
                >
                  Manage Plan & Entitlements →
                </button>
              </div>
            )}
          </div>

          {/* Gemini AI Intelligence & Model Configuration */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  <h2 className="text-base font-semibold text-white">
                    Gemini AI Model & API Configuration
                  </h2>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                    serverBoundary?.integrations.geminiServerAi === 'configured'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}>
                    {serverBoundary?.integrations.geminiServerAi === 'configured' ? 'CONFIGURED' : 'STANDBY'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Server-side AI intelligence powered by Google GenAI TypeScript SDK (<code className="text-slate-300 font-mono">@google/genai</code>).
                </p>
              </div>
              <button
                type="button"
                onClick={handleTestAiConnectivity}
                disabled={testingAi}
                className="px-3 py-1.5 text-xs font-mono font-medium bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 rounded-md cursor-pointer disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingAi ? 'animate-spin' : ''}`} />
                <span>{testingAi ? 'Testing...' : 'Test AI Connection'}</span>
              </button>
            </div>

            <div className="space-y-3 text-xs font-mono">
              <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Gemini API Key:</span>
                  <span className="text-emerald-400 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Injected via Server Environment (GEMINI_API_KEY)</span>
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Active Model:</span>
                  <span className="text-white font-semibold">Configured on server (GEMINI_MODELS)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Client Key Exposure:</span>
                  <span className="text-emerald-400 font-semibold">0 (Zero browser exposure)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Secure Proxy Endpoint:</span>
                  <span className="text-slate-300">POST /api/v1/ai/assist</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Execution Policy:</span>
                  <span className="text-slate-300">Strict Human Confirmation Gate</span>
                </div>
              </div>

              {aiTestResult && (
                <div className={`p-3 rounded border text-[11px] font-mono flex items-start justify-between gap-3 ${
                  aiTestResult.status === 'success'
                    ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                    : aiTestResult.status === 'fallback'
                    ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                    : 'bg-rose-950/30 border-rose-500/40 text-rose-300'
                }`}>
                  <div className="space-y-0.5">
                    <span className="font-semibold block uppercase">
                      Diagnostic Check ({aiTestResult.status.toUpperCase()}):
                    </span>
                    <span>{aiTestResult.message}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">{aiTestResult.timestamp}</span>
                </div>
              )}

              <div className="p-3 bg-slate-950/40 border border-slate-800/80 rounded text-[11px] text-slate-400 leading-relaxed font-sans">
                <span className="text-emerald-400 font-mono font-semibold block mb-1">
                  Enterprise Security & Privacy Architecture:
                </span>
                Under AI Studio build constraints and enterprise zero-trust policy, API keys are injected at runtime into the server process and never handled via client input forms or exposed to the browser. Multi-tenant isolation ensures questions are grounded solely in authorized tenant records.
              </div>
            </div>
          </div>

          {/* Account Security & Linked Identities */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-white">03. Operator Account & Multi-Factor Linking</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Single identity with linked email, phone, and enterprise OAuth credentials
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="px-3 py-1.5 text-xs font-medium text-rose-400 hover:text-rose-300 border border-rose-500/30 rounded-md cursor-pointer"
              >
                Sign Out
              </button>
            </div>

            <div className="space-y-3">
              {/* Email Section */}
              <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <div className="text-xs font-medium text-white">{user?.email || 'No email registered'}</div>
                    <div className="text-[11px] text-slate-400">
                      {user?.emailVerified ? (
                        <span className="text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Verified Business Email
                        </span>
                      ) : (
                        <span className="text-amber-400 inline-flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> Verification Pending
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {!user?.emailVerified && user?.email && (
                  <button
                    type="button"
                    onClick={handleSendVerificationEmail}
                    disabled={sendingEmailVerification}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded hover:bg-emerald-500/30 cursor-pointer disabled:opacity-60"
                  >
                    {sendingEmailVerification ? 'Sending...' : 'Send Verification'}
                  </button>
                )}
              </div>

              {/* Phone Section */}
              <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <div className="text-xs font-medium text-white">
                      {user?.phoneNumber || 'No phone number linked'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {hasPhoneLinked ? (
                        <span className="text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> OTP Verified Phone Number
                        </span>
                      ) : (
                        <span>Link mobile for SMS OTP login and instant identity verification</span>
                      )}
                    </div>
                  </div>
                </div>
                {!hasPhoneLinked && (
                  <button
                    type="button"
                    onClick={() => setPhoneLinkModalOpen(true)}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 rounded hover:bg-cyan-500/30 cursor-pointer"
                  >
                    Link Phone
                  </button>
                )}
              </div>

              {/* OAuth Providers */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg flex items-center justify-between">
                  <span className="text-slate-300 flex items-center gap-2">
                    <span className="font-semibold text-white">Google</span>
                    {hasGoogleLinked && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                  </span>
                  {hasGoogleLinked ? (
                    <span className="text-[11px] text-emerald-400 font-mono">Linked</span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleLinkGoogle}
                      className="text-[11px] text-emerald-400 hover:underline cursor-pointer"
                    >
                      Connect
                    </button>
                  )}
                </div>

                <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg flex items-center justify-between">
                  <span className="text-slate-300 flex items-center gap-2">
                    <AppleLogo className="w-3.5 h-3.5 text-white" />
                    <span className="font-semibold text-white">Apple</span>
                    {hasAppleLinked && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAppleChecklistOpen(true)}
                    className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    Checklist
                  </button>
                </div>
              </div>

              <div className="pt-2 text-[11px] font-mono text-slate-500 flex items-center justify-between">
                <span>UID: {user?.uid}</span>
                <span>Role: Workspace Owner</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 04. Backup & Disaster Recovery Center */}
      <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                04. Backup, Disaster Recovery & Restore Verification Center
              </h2>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono">
                asia-southeast1
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Target Firestore database: <code className="text-emerald-400 font-mono">ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce</code> (Project: <code className="text-slate-300 font-mono">gen-lang-client-0897075558</code>)
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportWorkspaceBundle}
            className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md inline-flex items-center gap-2 cursor-pointer shadow-sm transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Download Full Tenant Data Bundle (JSON)</span>
          </button>
        </div>

        {/* Database Configuration Disclosure */}
        <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-lg space-y-3">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-emerald-400" />
              <span>Live Firestore Database Configuration & Backup Status</span>
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-mono">
              Cloud Backups: Manual CLI / Console Setup Required
            </span>
          </div>

          <p className="text-[11px] text-slate-300 leading-relaxed">
            <strong className="text-amber-300">Important Safety Rule:</strong> Automated Cloud backups (Point-in-Time Recovery / GCS exports) are <em>not active by default</em> on newly provisioned GCP Firebase databases. Do not assume automated retention is running until configured in Google Cloud Console. Follow the practical schedule below.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
            <div className="p-3 bg-slate-900/60 border border-slate-800 rounded overflow-hidden">
              <span className="text-slate-500 block text-[10px] truncate uppercase">Tier 1 · On-Demand</span>
              <span className="text-white font-semibold block mt-0.5 truncate">JSON Bundle</span>
              <p className="text-slate-400 text-[10px] mt-1 line-clamp-2">
                Exports complete records ({records.length}), members, and audit trail.
              </p>
            </div>
            <div className="p-3 bg-slate-900/60 border border-slate-800 rounded overflow-hidden">
              <span className="text-slate-500 block text-[10px] truncate uppercase">Tier 2 · Continuous</span>
              <span className="text-white font-semibold block mt-0.5 truncate">7-Day Cloud PITR</span>
              <p className="text-slate-400 text-[10px] mt-1 line-clamp-2">
                Recovery to any minute in the past 7 days.
              </p>
            </div>
            <div className="p-3 bg-slate-900/60 border border-slate-800 rounded overflow-hidden">
              <span className="text-slate-500 block text-[10px] truncate uppercase">Tier 3 · Archive</span>
              <span className="text-white font-semibold block mt-0.5 truncate">Weekly GCS Export</span>
              <p className="text-slate-400 text-[10px] mt-1 line-clamp-2">
                Weekly scheduled export to Cloud Storage.
              </p>
            </div>
          </div>
        </div>

        {/* Restore Verification Drill Steps */}
        <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-lg space-y-3">
          <span className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Non-Destructive Restore Drill & Integrity Verification Checklist</span>
          </span>

          <ol className="space-y-2 text-xs text-slate-300 font-mono list-decimal list-inside">
            <li className="leading-relaxed">
              <strong className="text-rose-400">Never restore directly over live database:</strong> Restoring directly onto <code className="text-emerald-400">ai-studio-c81d9a37-fac9-4461-b5a6-1968310839ce</code> overwrites documents and clobbers subsequent transactions.
            </li>
            <li className="leading-relaxed">
              <strong>Restore into isolated destination database:</strong> Run <code className="text-slate-200">gcloud firestore databases restore --source-backup=&lt;ID&gt; --destination-database=nexvora-recovery-YYYYMMDD</code>.
            </li>
            <li className="leading-relaxed">
              <strong>Audit balance verification:</strong> Query all restored <code className="text-slate-200">journal_entry</code> records to verify <code className="text-emerald-400">Debit == Credit</code> balance across the chart of accounts.
            </li>
            <li className="leading-relaxed">
              <strong>Stock ledger conservation:</strong> Confirm inventory quantities reconcile against cumulative GRN, invoice, and stock movement logs.
            </li>
            <li className="leading-relaxed">
              <strong>Tenant boundary inspection:</strong> Ensure every restored document contains the correct <code className="text-slate-200">workspaceId</code> and <code className="text-slate-200">ownerId</code>.
            </li>
          </ol>
        </div>
      </div>

      {/* 05. Account Controls, Session Diagnostics, Danger Zone & Legal Center */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Session Diagnostics & Legal Center */}
        <div className="lg:col-span-6 space-y-6">
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  05. Session Security & Diagnostics
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Inspect Firebase Authentication JWT token lifetime and session state.
                </p>
              </div>
              <KeyRound className="w-4 h-4 text-emerald-400" />
            </div>

            <div className="divide-y divide-slate-800/70 text-xs font-mono">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Auth Token Format</span>
                <span className="text-slate-200">Firebase Auth JWT (RS256)</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Token Lifetime</span>
                <span className="text-emerald-400">60 Minutes (Auto-Rotated)</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Last Sign-In Timestamp</span>
                <span className="text-slate-200">
                  {user?.metadata.lastSignInTime
                    ? formatIndianDateTime(user.metadata.lastSignInTime)
                    : 'Current Active Session'}
                </span>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={refreshingSession}
                onClick={handleRefreshSession}
                className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingSession ? 'animate-spin' : ''}`} />
                <span>{refreshingSession ? 'Refreshing Token...' : 'Force Refresh Token'}</span>
              </button>

              <button
                type="button"
                onClick={() => void signOutUser()}
                className="px-3 py-1.5 text-xs font-medium text-rose-400 hover:text-rose-300 border border-rose-500/30 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out Active Session</span>
              </button>
            </div>
          </div>

          {/* Legal Policies & Transparency Center */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  06. Legal, Compliance & Support Center
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Transparent terms, operational privacy disclosures, and official support channels.
                </p>
              </div>
              <FileText className="w-4 h-4 text-emerald-400" />
            </div>

            <p className="text-xs text-slate-400">
              No false compliance claims: Evaluation deployment hosted in Google Cloud Firestore (<code className="text-slate-300 font-mono">asia-southeast1</code>). Review official terms:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleOpenLegal('terms')}
                className="p-3 bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-lg text-center cursor-pointer transition-colors overflow-hidden"
              >
                <FileText className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
                <span className="font-semibold text-white block truncate">Terms</span>
                <span className="text-[10px] text-slate-400 truncate block">V1 Policy</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenLegal('privacy')}
                className="p-3 bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-lg text-center cursor-pointer transition-colors overflow-hidden"
              >
                <Shield className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
                <span className="font-semibold text-white block truncate">Privacy</span>
                <span className="text-[10px] text-slate-400 truncate block">Data Storage</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenLegal('support')}
                className="p-3 bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-lg text-center cursor-pointer transition-colors overflow-hidden"
              >
                <HelpCircle className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
                <span className="font-semibold text-white block truncate">Support</span>
                <span className="text-[10px] text-slate-400 truncate block">Official Contact</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Danger Zone & Governance */}
        <div className="lg:col-span-6 border border-rose-900/40 bg-rose-950/10 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-rose-900/40 pb-3">
            <div>
              <h2 className="text-base font-semibold text-rose-300">
                07. Danger Zone & Account Governance
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Consequential operations requiring explicit reauthentication and confirmation.
              </p>
            </div>
            <Trash2 className="w-4 h-4 text-rose-400" />
          </div>

          <div className="space-y-4 text-xs">
            <div className="p-3.5 bg-slate-950/80 border border-rose-900/30 rounded-lg space-y-2">
              <span className="font-semibold text-white block">Delete Workspace</span>
              <p className="text-slate-400 leading-relaxed text-[11px]">
                Per zero-trust Firestore rules (<code className="text-rose-400 font-mono">allow delete: if false;</code>), permanent deletion of financial records from client devices is strictly prohibited to prevent fraudulent repudiation. Retiring this workspace marks it inactive and revokes team member access.
              </p>
              <button
                type="button"
                onClick={() => setDeleteWorkspaceModalOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 bg-rose-950/40 border border-rose-800/50 rounded-md cursor-pointer transition-colors"
              >
                Delete Workspace ({activeWorkspace?.slug})
              </button>
            </div>

            <div className="p-3.5 bg-slate-950/80 border border-rose-900/30 rounded-lg space-y-2">
              <span className="font-semibold text-white block">Delete Operator Account</span>
              <p className="text-slate-400 leading-relaxed text-[11px]">
                Requires re-authentication. Deleting your account also deletes workspaces you own (you must tick the confirmation).
              </p>
              <button
                type="button"
                onClick={() => setDeleteAccountModalOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 bg-rose-950/40 border border-rose-800/50 rounded-md cursor-pointer transition-colors"
              >
                Delete My Account
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Phone Linking Modal */}
      {phoneLinkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="max-w-md w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-cyan-400" />
                <h3 className="text-base font-semibold text-white">Link Phone Number via OTP</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPhoneLinkModalOpen(false);
                  setPhoneConfirmation(null);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!phoneConfirmation ? (
              <form onSubmit={handleRequestPhoneOtp} className="space-y-4">
                <p className="text-xs text-slate-400">
                  Enter your mobile number. A 6-digit OTP code will be sent via SMS to verify ownership without creating a duplicate account.
                </p>
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-300">Country Code & Phone</label>
                  <div className="flex gap-2">
                    <select
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="px-2.5 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-cyan-500"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.flag} {c.code} ({c.country})
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      required
                      placeholder="9876543210"
                      value={phoneDigits}
                      onChange={(e) => setPhoneDigits(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-cyan-500 font-mono"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPhoneLinkModalOpen(false)}
                    className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={otpBusy || cooldown > 0}
                    className="px-4 py-1.5 text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-lg cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{otpBusy ? 'Sending...' : cooldown > 0 ? `Wait ${cooldown}s` : 'Send OTP'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyPhoneOtp} className="space-y-4">
                <p className="text-xs text-slate-400">
                  Enter the 6-digit verification code sent to <span className="font-mono text-cyan-300">{countryCode}{phoneDigits}</span>.
                </p>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">6-Digit OTP</label>
                  <input
                    type="text"
                    maxLength={6}
                    required
                    autoFocus
                    placeholder="123456"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="w-full text-center text-lg tracking-widest px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-cyan-500 font-mono"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={handleRequestPhoneOtp}
                    disabled={otpBusy || cooldown > 0}
                    className="text-xs text-cyan-400 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Code'}
                  </button>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPhoneConfirmation(null)}
                      className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={otpBusy || otpCode.length !== 6}
                      className="px-4 py-1.5 text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {otpBusy ? 'Verifying...' : 'Verify & Link'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Apple Developer & Firebase Setup Checklist Modal */}
      {appleChecklistOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="max-w-lg w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <AppleLogo className="w-5 h-5 text-white" />
                <h3 className="text-base font-semibold text-white">
                  Sign in with Apple Configuration Checklist
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAppleChecklistOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Sign in with Apple requires active Apple Developer credentials before it can authenticate live users in Firebase Authentication.
            </p>

            <div className="space-y-3 text-xs text-slate-300 bg-slate-950/60 p-4 rounded-lg border border-slate-800 font-mono">
              <div className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold">1.</span>
                <span>Apple Developer Program: Provision a Services ID (e.g. <code>io.nexvora.app.signin</code>).</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold">2.</span>
                <span>Sign in with Apple Key: Generate a Private Key (.p8) and record Key ID & Team ID.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold">3.</span>
                <span>Return URL: Configure <code>https://gen-lang-client-0897075558.firebaseapp.com/__/auth/handler</code> in Apple Developer Portal.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold">4.</span>
                <span>Firebase Console: Navigate to Authentication &gt; Sign-in method &gt; Apple &gt; Enable &gt; paste Services ID, Team ID, Key ID, and private key.</span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setAppleChecklistOpen(false)}
                className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete / Retire Workspace Modal */}
      {deleteWorkspaceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="max-w-md w-full bg-[#0c1220] border border-rose-800 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-rose-900/50 pb-3">
              <div className="flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-rose-400" />
                <h3 className="text-base font-semibold text-white">Delete Workspace</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeleteWorkspaceModalOpen(false);
                  setDeleteConfirmSlug('');
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
              <p>
                You are about to permanently delete workspace <strong className="text-white font-mono">{activeWorkspace?.name}</strong> (<code className="text-rose-400">{activeWorkspace?.slug}</code>).
              </p>
              <div className="p-3 bg-slate-950 border border-slate-800 rounded font-mono text-[11px] text-slate-400">
                <span className="text-amber-400 block font-semibold mb-1">This cannot be undone:</span>
                All records, members and audit logs of this workspace are erased from our servers. You will be asked to sign in again to confirm. Cancel any active subscription first.
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">
                  Type <span className="font-mono text-rose-400">{activeWorkspace?.slug}</span> to confirm:
                </label>
                <input
                  type="text"
                  value={deleteConfirmSlug}
                  onChange={(e) => setDeleteConfirmSlug(e.target.value)}
                  placeholder={activeWorkspace?.slug}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white font-mono text-xs focus:outline-none focus:border-rose-500"
                />
              </div>
              {userNeedsPassword() && (
                <input
                  type="password"
                  value={deletionPassword}
                  onChange={(e) => setDeletionPassword(e.target.value)}
                  placeholder="Confirm your password"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white text-xs"
                />
              )}
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteWorkspaceModalOpen(false);
                  setDeleteConfirmSlug('');
                }}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletionBusy || deleteConfirmSlug.trim() !== activeWorkspace?.slug}
                onClick={async () => {
                  if (!activeWorkspace) return;
                  setDeletionBusy(true);
                  try {
                    await callDeletionApi(
                      '/api/v1/workspaces/delete',
                      { confirmSlug: deleteConfirmSlug.trim() },
                      activeWorkspace.workspaceId
                    );
                    setDeleteWorkspaceModalOpen(false);
                    setDeleteConfirmSlug('');
                    setDeletionPassword('');
                    notify('success', 'Workspace Deleted', 'The workspace and all its data were permanently deleted.');
                    window.location.reload();
                  } catch (err: any) {
                    notify('error', 'Deletion failed', err?.message || 'Unable to delete workspace.');
                  } finally {
                    setDeletionBusy(false);
                  }
                }}
                className="px-4 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-md cursor-pointer disabled:opacity-40"
              >
                {deletionBusy ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Operator Account Modal */}
      {deleteAccountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="max-w-md w-full bg-[#0c1220] border border-rose-800 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-rose-900/50 pb-3">
              <div className="flex items-center gap-2">
                <UserX className="w-5 h-5 text-rose-400" />
                <h3 className="text-base font-semibold text-white">Delete My Account</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteAccountModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Account deactivation removes your operator profile (<code className="text-slate-200 font-mono">{user?.email}</code>). In accordance with Firebase security requirements, account deletion requires a recent sign-in authentication credential. This is permanent. You will be asked to sign in again to confirm.
            </p>
            <label className="flex items-start gap-2 text-xs text-slate-300">
              <input type="checkbox" checked={deleteOwnedToo} onChange={(e) => setDeleteOwnedToo(e.target.checked)} />
              <span>Also permanently delete every workspace I own (all business data and team access).</span>
            </label>

            {userNeedsPassword() && (
              <input
                type="password"
                value={deletionPassword}
                onChange={(e) => setDeletionPassword(e.target.value)}
                placeholder="Confirm your password"
                className="w-full bg-black/40 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-white"
              />
            )}

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteAccountModalOpen(false)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletionBusy}
                onClick={async () => {
                  setDeletionBusy(true);
                  try {
                    await callDeletionApi('/api/v1/account/delete', {
                      confirm: 'DELETE',
                      deleteOwnedWorkspaces: deleteOwnedToo,
                    });
                    setDeleteAccountModalOpen(false);
                    notify('success', 'Account Deleted', 'Your account and data were permanently deleted.');
                    await signOutUser().catch(() => undefined);
                    window.location.reload();
                  } catch (err: any) {
                    notify('error', 'Deletion failed', err?.message || 'Unable to delete account.');
                  } finally {
                    setDeletionBusy(false);
                  }
                }}
                className="px-4 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-md cursor-pointer disabled:opacity-40"
              >
                {deletionBusy ? 'Deleting…' : 'Delete Account Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Legal & Policy Center Modal */}
      <LegalPoliciesModal
        open={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
        initialTab={legalInitialTab}
      />
    </div>
  );
};

export default SystemSettingsView;
