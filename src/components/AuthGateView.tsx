import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Phone,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { BUSINESS_TYPE_LIST } from '../config/businessTypes';
import {
  formatInrCurrency,
  getPlansForCycle,
  V1_SUBSCRIPTION_PLANS,
  type PaidBillingCycle,
} from '../config/subscriptionPlans';
import { useTenant } from '../context/TenantContext';
import { useTheme } from '../context/ThemeContext';
import { firebaseConfig } from '../lib/firebase';
import { formatAppError, getAuthErrorCode } from '../lib/errors';
import { NexvoraLogo } from './ui/NexvoraLogo';
import { AppleLogo } from './ui/AppleLogo';
import { GoogleLogo } from './ui/GoogleLogo';
import type { ConfirmationResult } from 'firebase/auth';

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

export const AuthGateView: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    sendPhoneOtp,
    confirmPhoneOtp,
    signInWithApple,
    notification,
    dismissNotification,
    notify,
    notifyError,
  } = useTenant();

  const { theme, toggleTheme } = useTheme();

  // Active auth tab: 'google' | 'email' | 'phone' | 'apple'
  const [authTab, setAuthTab] = useState<'email' | 'phone' | 'google' | 'apple'>('email');
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [showcaseCycle, setShowcaseCycle] = useState<PaidBillingCycle>('annual');

  // Email form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');

  // Phone form state
  const [selectedCountryCode, setSelectedCountryCode] = useState('+91');
  const [rawPhoneNumber, setRawPhoneNumber] = useState('');
  const [phoneStep, setPhoneStep] = useState<'enter_phone' | 'verify_otp'>('enter_phone');
  const [otpCode, setOtpCode] = useState('');
  const [phoneConfirmation, setPhoneConfirmation] = useState<ConfirmationResult | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Apple credentials checklist modal
  const [appleChecklistOpen, setAppleChecklistOpen] = useState(false);

  // Loading state
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [providerSetupNotice, setProviderSetupNotice] = useState<{
    code: string;
    providerLabel: string;
    message: string;
  } | null>(null);
  const [verificationStatus, setVerificationStatus] = useState<string | null>(null);

  // Timer countdown for resend cooldown
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const handleAuthFailure = (err: unknown, providerLabel: string) => {
    const authCode = getAuthErrorCode(err);
    const formatted = formatAppError(err);

    if (
      authCode === 'auth/operation-not-allowed' ||
      authCode === 'auth/configuration-not-found' ||
      authCode === 'auth/unauthorized-domain'
    ) {
      setProviderSetupNotice({
        code: authCode,
        providerLabel,
        message: formatted.message,
      });
      setErrorMessage(null);
      return;
    }

    setProviderSetupNotice(null);
    setErrorMessage(formatted.message);
  };

  const handleGoogleAuth = async () => {
    setBusy(true);
    setErrorMessage(null);
    setProviderSetupNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      handleAuthFailure(err, 'Google Sign-In');
    } finally {
      setBusy(false);
    }
  };

  const handleAppleAuth = async () => {
    setBusy(true);
    setErrorMessage(null);
    setProviderSetupNotice(null);
    try {
      await signInWithApple();
    } catch (err) {
      const authCode = getAuthErrorCode(err);
      if (
        authCode === 'auth/operation-not-allowed' ||
        authCode === 'auth/configuration-not-found'
      ) {
        setAppleChecklistOpen(true);
        handleAuthFailure(err, 'Sign in with Apple');
      } else {
        handleAuthFailure(err, 'Sign in with Apple');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Please enter a valid work or business email address.');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }
    if (emailMode === 'signup' && password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    setProviderSetupNotice(null);

    try {
      if (emailMode === 'signin') {
        await signInWithEmail(cleanEmail, password);
      } else {
        await signUpWithEmail(cleanEmail, password, displayName.trim());
      }
    } catch (err) {
      handleAuthFailure(err, 'Email & Password');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanForgotEmail = forgotEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanForgotEmail)) {
      notifyError(new Error('Please enter a valid email address.'));
      return;
    }
    setBusy(true);
    try {
      await sendPasswordReset(cleanForgotEmail);
      setForgotPasswordOpen(false);
      setForgotEmail('');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestPhoneOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanDigits = rawPhoneNumber.replace(/\D/g, '');
    if (cleanDigits.length < 7 || cleanDigits.length > 15) {
      setErrorMessage('Please enter a valid phone number (7 to 15 digits).');
      return;
    }

    const fullPhoneNumber = `${selectedCountryCode}${cleanDigits}`;
    setBusy(true);
    setErrorMessage(null);
    setProviderSetupNotice(null);

    try {
      let cooldownSeconds = 60;
      setVerificationStatus('Checking security rate-limiting policy...');
      try {
        const rateCheckRes = await fetch('/api/v1/auth/rate-limit-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: fullPhoneNumber }),
        });
        const rateCheck = await rateCheckRes.json().catch(() => null);
        if (rateCheckRes.status === 429 || rateCheck?.allowed === false) {
          throw new Error(rateCheck?.error?.message || 'Too many OTP attempts. Please wait before retrying.');
        }
        if (typeof rateCheck?.cooldownSeconds === 'number') {
          cooldownSeconds = rateCheck.cooldownSeconds;
        }
      } catch (rateErr: any) {
        if (rateErr?.message && rateErr.message.includes('OTP attempts')) {
          throw rateErr;
        }
        // If backend rate-limit endpoint is unreachable in static deployments, proceed with Firebase Phone Auth reCAPTCHA protection
      }

      setVerificationStatus('Dispatching 6-digit SMS verification code...');
      const confirmation = await sendPhoneOtp(fullPhoneNumber, 'recaptcha-container');
      setPhoneConfirmation(confirmation);
      setPhoneStep('verify_otp');
      setResendCooldown(cooldownSeconds);
    } catch (err) {
      handleAuthFailure(err, 'Phone Number OTP');
    } finally {
      setBusy(false);
      setVerificationStatus(null);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneConfirmation) {
      setErrorMessage('No active verification session. Please request a new OTP.');
      setPhoneStep('enter_phone');
      return;
    }
    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMessage('Please enter the full 6-digit numeric verification code.');
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    setProviderSetupNotice(null);
    try {
      setVerificationStatus('Verifying 6-digit code with Firebase Authentication...');
      await confirmPhoneOtp(phoneConfirmation, cleanOtp);
    } catch (err) {
      handleAuthFailure(err, 'Phone Number OTP');
    } finally {
      setBusy(false);
      setVerificationStatus(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#080c15] text-slate-100 flex flex-col justify-between selection:bg-emerald-500/20 selection:text-emerald-300">
      {/* Invisible Recaptcha Mount Point */}
      <div id="recaptcha-container" />

      {/* Header */}
      <header className="w-full border-b border-slate-800/80 bg-[#080c15]/90 backdrop-blur-md sticky top-0 z-30 px-6 lg:px-12 py-3.5 flex items-center justify-between">
        <a href="#top" className="inline-flex items-center gap-2 text-slate-100 hover:text-white transition-opacity">
          <NexvoraLogo size="md" variant="full" brandTextColor="#FFFFFF" />
        </a>

        <nav className="hidden md:flex items-center gap-8 text-xs font-medium text-slate-400">
          <a href="#plans" className="hover:text-white transition-colors">
            V1 Plans & Pricing
          </a>
          <a href="#verticals" className="hover:text-white transition-colors">
            Adaptive Verticals
          </a>
          <a href="#security" className="hover:text-white transition-colors">
            Security & RBAC
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-emerald-400 hidden sm:inline">
            20-Day Free Trial · V1 Release
          </span>
          {/* Light / Dark Mode Toggle Button */}
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="px-2.5 py-1.5 text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 rounded-md cursor-pointer transition-colors inline-flex items-center gap-1.5 text-xs font-medium"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline text-[11px] font-mono">Light Mode</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden sm:inline text-[11px] font-mono">Dark Mode</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* System Notification Banner */}
      {notification && (
        <div className="max-w-7xl w-full mx-auto px-6 lg:px-12 pt-4">
          <div className="p-3.5 rounded-lg border border-slate-700 bg-slate-900/90 text-slate-200 text-xs flex items-center justify-between gap-4">
            <div>
              <span className="font-semibold text-white">{notification.title}:</span> {notification.message}
            </div>
            <button
              type="button"
              onClick={dismissNotification}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Hero Section with Unified Authentication Card */}
      <main className="max-w-7xl w-full mx-auto px-6 lg:px-12 py-10 lg:py-16 space-y-16">
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          {/* Left Column: Brand Statement & Value Props */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex items-center gap-2 text-xs text-emerald-400 font-mono">
              <span className="highlight-designed-emerald">NEXVORA Business Platform</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Production Version 1</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>Zero-Trust RBAC</span>
            </div>

            <h1
              className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-tight font-display"
              style={{ textWrap: 'balance' }}
            >
              The unified operating system for ambitious businesses.
            </h1>

            {/* Simple Universal Explanatory Line */}
            <div className="p-3.5 rounded-lg border border-emerald-500/40 bg-emerald-950/30 text-emerald-100 text-sm font-medium leading-relaxed">
              <span className="font-semibold text-emerald-300">Simple Overview: </span>
              NEXVORA is an all-in-one business operating system that runs your{' '}
              <span className="highlight-designed-sky mx-1">accounting</span>,{' '}
              <span className="highlight-designed-emerald mx-1">inventory</span>,{' '}
              <span className="highlight-designed-amber mx-1">billing</span>,{' '}
              <span className="highlight-designed-purple mx-1">team access</span>, and daily operations in one secure cloud workspace.
            </div>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
              Replace fragmented software stacks with one disciplined multi-tenant platform.
              From double-entry financial accounting and GST invoicing to warehouse management,
              manufacturing BOMs, and POS checkouts—adapted natively to your industry vertical.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-4 text-xs font-mono text-slate-400">
              <span className="text-white font-semibold">20-Day Full Access Trial</span>
              <span aria-hidden="true">·</span>
              <span>Starter from ₹389</span>
              <span aria-hidden="true">·</span>
              <span>Growth from ₹899</span>
              <span aria-hidden="true">·</span>
              <span>Enterprise from ₹1,999 (Save up to ₹3,999)</span>
            </div>

            <div className="pt-6 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <div className="text-lg font-bold text-white font-mono">20 Days Free</div>
                <div className="text-xs text-slate-400 mt-1">
                  Full Enterprise tier access unlocked for 20 days with zero payment friction.
                </div>
              </div>
              <div>
                <div className="text-lg font-bold text-white font-mono">Multiple Verticals</div>
                <div className="text-xs text-slate-400 mt-1">
                  Technology, Retail, Restaurant, Fashion, Manufacturing, Healthcare, Real Estate &amp; More.
                </div>
              </div>
              <div>
                <div className="text-lg font-bold text-white font-mono">Safe Read-Only</div>
                <div className="text-xs text-slate-400 mt-1">
                  Zero data loss guarantee: expired workspaces lock writes safely.
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Unified Production Auth Card */}
          <div className="lg:col-span-5 border border-slate-800 bg-[#0c1220]/80 rounded-xl p-6 sm:p-7 shadow-2xl backdrop-blur-md space-y-6">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Sign In to NEXVORA</h2>
                <span className="text-[11px] font-mono text-slate-400">V1 Authentication</span>
              </div>
              <p className="text-xs text-slate-400">
                Authenticate with your corporate email, Google, phone OTP, or Apple account.
              </p>
            </div>

            {/* Provider Setup Notice (auth/operation-not-allowed / unauthorized-domain) */}
            {providerSetupNotice && (
              <div className="p-3.5 rounded-lg border border-amber-500/40 bg-amber-950/30 text-amber-100 text-xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-semibold text-amber-200">
                        {providerSetupNotice.code === 'auth/unauthorized-domain'
                          ? 'Authorize App Domain in Firebase Console'
                          : `${providerSetupNotice.providerLabel} is Not Enabled in Firebase`}
                      </div>
                      <p className="text-[11px] text-amber-100/90 leading-relaxed">
                        {providerSetupNotice.message}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setProviderSetupNotice(null)}
                    aria-label="Dismiss provider notice"
                    className="text-amber-300/70 hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-[11px] font-mono bg-slate-950/70 border border-amber-500/20 rounded p-2.5 space-y-1 text-slate-300">
                  {providerSetupNotice.code === 'auth/unauthorized-domain' ? (
                    <>
                      <div>1. Open Firebase Console → Authentication → Settings → Authorized domains</div>
                      <div>2. Add host: <span className="text-emerald-300">{typeof window !== 'undefined' ? window.location.hostname : 'your-app.run.app'}</span></div>
                    </>
                  ) : (
                    <>
                      <div>1. Open Firebase Console → Authentication → Sign-in method</div>
                      <div>2. Enable <span className="text-emerald-300">{providerSetupNotice.providerLabel}</span> for project <span className="text-emerald-300">{firebaseConfig.projectId}</span></div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleGoogleAuth}
                    disabled={busy}
                    className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <GoogleLogo className="w-3.5 h-3.5 shrink-0" />
                    <span>Continue with Google (Ready Now)</span>
                  </button>
                  <a
                    href={
                      providerSetupNotice.code === 'auth/unauthorized-domain'
                        ? `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`
                        : `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 border border-amber-500/40 hover:bg-amber-500/10 text-amber-200 rounded-md text-[11px] font-medium transition-colors"
                  >
                    Open Firebase Console
                  </a>
                </div>
              </div>
            )}

            {/* Error Banner */}
            {errorMessage && (
              <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-rose-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMessage}</span>
              </div>
            )}

            {/* Quick 1-Click Identity Providers (Google & Apple) */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={busy}
                className="py-2.5 px-3 border border-emerald-500/50 bg-emerald-950/25 hover:bg-emerald-950/40 text-white rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-xs"
              >
                <GoogleLogo className="w-4 h-4 shrink-0" />
                <span>Continue with Google</span>
              </button>

              <button
                type="button"
                onClick={handleAppleAuth}
                disabled={busy}
                className="py-2.5 px-3 border border-slate-700 bg-slate-900/60 hover:bg-slate-800 text-slate-200 hover:text-white rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-xs"
              >
                <AppleLogo className="w-4 h-4 shrink-0 text-white" />
                <span>Apple</span>
              </button>
            </div>

            {/* Tab Switcher: Email / Phone */}
            <div className="flex border-b border-slate-800 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('email');
                  setErrorMessage(null);
                  setProviderSetupNotice(null);
                }}
                className={`flex-1 py-2 text-center transition-colors cursor-pointer border-b-2 -mb-px flex items-center justify-center gap-2 ${
                  authTab === 'email'
                    ? 'border-emerald-500 text-white font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email & Password</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthTab('phone');
                  setErrorMessage(null);
                  setProviderSetupNotice(null);
                }}
                className={`flex-1 py-2 text-center transition-colors cursor-pointer border-b-2 -mb-px flex items-center justify-center gap-2 ${
                  authTab === 'phone'
                    ? 'border-emerald-500 text-white font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Phone Number OTP</span>
              </button>
            </div>

            {/* TAB 1: Email & Password */}
            {authTab === 'email' && (
              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    {emailMode === 'signin' ? 'Need an account?' : 'Already registered?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode(emailMode === 'signin' ? 'signup' : 'signin');
                      setErrorMessage(null);
                    }}
                    className="text-emerald-400 hover:text-emerald-300 font-medium underline underline-offset-2 cursor-pointer"
                  >
                    {emailMode === 'signin' ? 'Create Account' : 'Sign In instead'}
                  </button>
                </div>

                {emailMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g., Rajesh Sharma"
                      className="w-full px-3 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Business / Work Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.in"
                    className="w-full px-3 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-300">Password</label>
                    {emailMode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setForgotEmail(email);
                          setForgotPasswordOpen(true);
                        }}
                        className="text-[11px] text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3 py-2 pr-10 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {busy ? (
                    <span>Processing...</span>
                  ) : (
                    <span>{emailMode === 'signin' ? 'Sign In with Email' : 'Create V1 Account'}</span>
                  )}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {/* TAB 2: Phone Number OTP Authentication */}
            {authTab === 'phone' && (
              <div className="space-y-4">
                {verificationStatus && (
                  <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-950/30 text-emerald-200 text-xs flex items-center gap-2 animate-pulse">
                    <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                    <span>{verificationStatus}</span>
                  </div>
                )}
                {phoneStep === 'enter_phone' ? (
                  <form onSubmit={handleRequestPhoneOtp} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Select Country Code & Mobile Number
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={selectedCountryCode}
                          onChange={(e) => setSelectedCountryCode(e.target.value)}
                          className="px-2.5 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
                        >
                          {COUNTRY_CODES.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.flag} {item.code} ({item.country})
                            </option>
                          ))}
                        </select>
                        <input
                          type="tel"
                          required
                          value={rawPhoneNumber}
                          onChange={(e) => setRawPhoneNumber(e.target.value)}
                          placeholder="98765 43210"
                          className="flex-1 px-3 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        We send an SMS verification code via Firebase Authentication with rate-limiting abuse protection.
                      </p>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {busy ? <span>Sending Code...</span> : <span>Send 6-Digit OTP</span>}
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyOtpSubmit} className="space-y-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">
                        Code sent to <span className="font-mono text-white">{selectedCountryCode} {rawPhoneNumber}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPhoneStep('enter_phone');
                          setOtpCode('');
                          setErrorMessage(null);
                        }}
                        className="text-emerald-400 hover:text-emerald-300 underline cursor-pointer"
                      >
                        Change
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Enter 6-Digit Code
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        pattern="[0-9]{6}"
                        autoFocus
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="123456"
                        className="w-full tracking-widest text-center text-lg font-mono px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Didn&apos;t receive SMS?</span>
                      {resendCooldown > 0 ? (
                        <span className="font-mono text-slate-500">Resend in {resendCooldown}s</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRequestPhoneOtp()}
                          disabled={busy}
                          className="text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
                        >
                          Resend Code
                        </button>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={busy || otpCode.length !== 6}
                      className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {busy ? <span>Verifying...</span> : <span>Confirm OTP & Sign In</span>}
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Apple Developer Setup Notice Trigger */}
            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-emerald-400" />
                <span>Enterprise Tenant Boundary Enforced</span>
              </span>
              <button
                type="button"
                onClick={() => setAppleChecklistOpen(true)}
                className="text-slate-400 hover:text-slate-200 transition-colors inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Apple Setup Guide</span>
                <HelpCircle className="w-3 h-3" />
              </button>
            </div>
          </div>
        </section>

        {/* SECTION 2: Anchor Pricing & Subscription Plans Showcase */}
        <section id="plans" className="space-y-8 border-t border-slate-800/80 pt-14">
          <div className="text-center max-w-2xl mx-auto space-y-2.5">
            <div className="text-xs font-mono text-emerald-400">
              20-Day Free Trial with Full Enterprise Tier Access
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-sans">
              Transparent pricing engineered to scale with your operations.
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              Every new workspace starts with a 20-day Enterprise Free Trial at ₹0—unlocking Unlimited Users, Custom AI Agent & Autopilot Radar, APIs, and Unlimited AI Queries.
            </p>
          </div>

          {/* 3-Way Billing Cycle Switcher */}
          <div className="flex justify-center">
            <div className="inline-flex flex-wrap items-center gap-1.5 p-1 bg-slate-900 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setShowcaseCycle('monthly')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                  showcaseCycle === 'monthly'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                1 Month
              </button>
              <button
                type="button"
                onClick={() => setShowcaseCycle('semi_annual')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  showcaseCycle === 'semi_annual'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>6 Months</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                    showcaseCycle === 'semi_annual'
                      ? 'bg-slate-950 text-emerald-300'
                      : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  }`}
                >
                  Save up to ₹1,005
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowcaseCycle('annual')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  showcaseCycle === 'annual'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>12 Months</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                    showcaseCycle === 'annual'
                      ? 'bg-slate-950 text-emerald-300'
                      : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  }`}
                >
                  Save up to ₹3,999
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {getPlansForCycle(showcaseCycle).map((plan) => {
              const isEnterprise = plan.tier === 'enterprise';
              return (
                <div
                  key={plan.id}
                  className={`rounded-xl border p-6 flex flex-col justify-between space-y-5 transition-all relative ${
                    isEnterprise
                      ? 'border-emerald-500 bg-slate-900/95 ring-1 ring-emerald-500/40 shadow-2xl'
                      : 'border-slate-800 bg-slate-900/40 hover:border-slate-700'
                  }`}
                >
                  {isEnterprise && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500 text-slate-950 shadow-md whitespace-nowrap">
                      Most Popular · Best Value
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2 text-xs font-mono">
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-emerald-400">
                          {plan.targetAudience}
                        </div>
                        <div className="text-white text-base font-bold font-sans mt-0.5">{plan.name}</div>
                      </div>
                      {plan.savingsBadge && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0 tabular-nums">
                          {plan.savingsBadge}
                        </span>
                      )}
                    </div>

                    <div className="py-2 border-y border-slate-800/80">
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold text-white font-mono tabular-nums">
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
                      <div className="text-xs text-emerald-400 font-mono mt-1 tabular-nums">
                        ~{formatInrCurrency(plan.effectiveMonthlyInr)}/mo effective
                      </div>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed">
                      {plan.summary}
                    </p>

                    <div className="space-y-2 pt-2 border-t border-slate-800/80 text-xs text-slate-300">
                      {plan.features.map((feat, i) => (
                        <div key={i} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span className="leading-tight text-[11px] text-slate-200">{feat}</span>
                        </div>
                      ))}
                      {plan.excludedFeatures?.map((excl, i) => (
                        <div key={i} className="flex items-start gap-2 text-slate-500">
                          <X className="w-3.5 h-3.5 text-slate-600 shrink-0 mt-0.5" />
                          <span className="leading-tight text-[11px]">{excl}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800/80 text-[10px] text-slate-500 leading-normal">
                    {plan.renewalDisclosure}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="p-4 rounded-lg border border-emerald-500/30 bg-slate-900/50 text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <strong className="text-white">{V1_SUBSCRIPTION_PLANS.trial_20.name}:</strong> Sign up today to unlock 20 days of unrestricted Enterprise capabilities ({V1_SUBSCRIPTION_PLANS.trial_20.maxUsersLabel}, Custom AI Agent & Autopilot Radar, APIs) at ₹0.
            </div>
            <span className="text-emerald-400 font-mono text-[11px] shrink-0">
              Full Enterprise Trial Included
            </span>
          </div>
        </section>

        {/* SECTION 3: Adaptive Industry Verticals Preview */}
        <section id="verticals" className="space-y-6 border-t border-slate-800/80 pt-14">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="text-xs font-mono text-emerald-400">Industry Adaptability</div>
              <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight font-sans mt-1">
                One codebase. Multiple native domain vocabularies.
              </h2>
            </div>
            <div className="text-xs text-slate-400 font-mono">
              Preserves Underlying Ledger Integrity
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {BUSINESS_TYPE_LIST.map((vertical, idx) => (
              <div
                key={vertical.id}
                className="border border-slate-800 bg-slate-900/40 rounded-lg p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                    <span>
                      0{idx + 1} · {vertical.code}
                    </span>
                    <span className={vertical.theme.activeTextClass}>
                      Unit: {vertical.terminology.workspaceUnit}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-white">{vertical.label}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {vertical.shortDescription}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-800/80 text-[11px] text-slate-400 font-mono flex items-center justify-between">
                  <span>Sales: {vertical.terminology.orderEntity}</span>
                  <span>Inv: {vertical.terminology.catalogEntity}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Forgot Password Modal */}
      {forgotPasswordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="max-w-md w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                <span>Reset Your Password</span>
              </h3>
              <button
                type="button"
                onClick={() => setForgotPasswordOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Enter your registered business email. Firebase Authentication will dispatch a secure password reset link.
            </p>
            <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="you@company.in"
                  className="w-full px-3 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setForgotPasswordOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {busy ? 'Sending Link...' : 'Dispatch Reset Link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Apple Developer & Firebase Setup Checklist Modal */}
      {appleChecklistOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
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
                <span className="text-emerald-400">1.</span>
                <span>Apple Developer Program: Provision a Services ID (e.g. <code>io.nexvora.app.signin</code>).</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-400">2.</span>
                <span>Sign in with Apple Key: Generate a Private Key (.p8) and record Key ID & Team ID.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-400">3.</span>
                <span>Return URL: Configure <code>https://gen-lang-client-0897075558.firebaseapp.com/__/auth/handler</code> in Apple Developer Portal.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-400">4.</span>
                <span>Firebase Console: Navigate to Authentication &gt; Sign-in method &gt; Apple &gt; Enable &gt; paste Services ID, Team ID, Key ID, and private key.</span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setAppleChecklistOpen(false)}
                className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="w-full border-t border-slate-800/80 bg-[#080c15] px-6 lg:px-12 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <span>NEXVORA ERP © {new Date().getFullYear()} NEXVORA Technologies. All rights reserved.</span>
        </div>
        <div className="flex items-center gap-6">
          <span>Enterprise AI-Powered Operating System</span>
          <span className="hidden sm:inline">|</span>
          <span>Security & Compliance Verified</span>
        </div>
      </footer>
    </div>
  );
};
