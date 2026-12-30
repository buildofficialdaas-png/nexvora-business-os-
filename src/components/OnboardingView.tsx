import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Globe,
  Info,
  Lock,
  Mail,
  Moon,
  Phone,
  Send,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { BUSINESS_TYPE_LIST, getBusinessTypeConfig } from '../config/businessTypes';
import {
  formatInrCurrency,
  getPlanDefinition,
  getPlansForCycle,
  V1_SUBSCRIPTION_PLANS,
  type PaidBillingCycle,
  type SubscriptionPlanId,
} from '../config/subscriptionPlans';
import { useTenant } from '../context/TenantContext';
import { useTheme } from '../context/ThemeContext';
import { toValidSlug } from '../security/primitives';
import type { BusinessType, SupportedCurrency } from '../types/domain';
import { NexvoraLogo } from './ui/NexvoraLogo';
import { PageHeader, StatusBadge } from './ui/DesignSystem';
import type { ConfirmationResult } from 'firebase/auth';

interface OnboardingViewProps {
  onCancel?: () => void;
  onSuccess?: () => void;
}

export const OnboardingView: React.FC<OnboardingViewProps> = ({ onCancel, onSuccess }) => {
  const {
    user,
    provisionNewWorkspace,
    signOutUser,
    sendPhoneOtp,
    confirmPhoneOtp,
    linkPhoneToAccount,
    resendVerificationEmail,
    notify,
    notifyError,
  } = useTenant();

  const { theme, toggleTheme } = useTheme();

  // Multi-step wizard: 1 (Identity & Contact) -> 2 (Business Details) -> 3 (Plan & Terms)
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // Step 1: Contact Methods Verification State
  const [phoneLinkingActive, setPhoneLinkingActive] = useState(false);
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [phoneConfirmation, setPhoneConfirmation] = useState<ConfirmationResult | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);

  // Step 2: Business Profile State
  const [name, setName] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('technology');
  const [tagline, setTagline] = useState('');
  const [currency, setCurrency] = useState<SupportedCurrency>('INR');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [taxId, setTaxId] = useState('');
  const [contactEmail, setContactEmail] = useState(user?.email || '');
  const [contactPhone, setContactPhone] = useState(user?.phoneNumber || '');
  const [address, setAddress] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');

  // Step 3: Plan Selection & Server Eligibility
  const [billingCycle, setBillingCycle] = useState<PaidBillingCycle>('annual');
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>('trial_20');
  const [confirmedTerms, setConfirmedTerms] = useState(false);
  const [eligibilityChecking, setEligibilityChecking] = useState(false);
  const [trialEligible, setTrialEligible] = useState<boolean | null>(null);
  const [eligibilityNotice, setEligibilityNotice] = useState<string | null>(null);
  const [loadSampleData, setLoadSampleData] = useState(false);

  // Provisioning Submission
  const [submitting, setSubmitting] = useState(false);

  const selectedVertical = getBusinessTypeConfig(businessType);
  const effectiveSlug = customSlug ? toValidSlug(customSlug) : toValidSlug(name || 'my-workspace');
  const selectedPlan = getPlanDefinition(selectedPlanId);

  // Resend cooldown timer
  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setInterval(() => setOtpCooldown((prev) => (prev > 0 ? prev - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [otpCooldown]);

  // Check trial eligibility on entering Step 3
  useEffect(() => {
    if (currentStep !== 3 || !user) return;
    let active = true;
    setEligibilityChecking(true);

    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/v1/workspaces/trial-eligibility', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            userUid: user.uid,
            email: contactEmail || user.email,
            phone: contactPhone,
            taxId,
            businessName: name,
          }),
        });
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (active && data) {
          setTrialEligible(data.eligible);
          setEligibilityNotice(data.message);
          if (!data.eligible && selectedPlanId === 'trial_20') {
            setSelectedPlanId('nexvora_starter_monthly');
          }
        }
      } catch {
        if (active) setTrialEligible(true);
      } finally {
        if (active) setEligibilityChecking(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [currentStep, user, contactEmail, contactPhone, taxId, name]);

  const handleSendPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = phoneDigits.replace(/\D/g, '');
    if (clean.length < 7) {
      notifyError(new Error('Please enter a valid phone number.'));
      return;
    }
    const full = `${countryCode}${clean}`;
    setOtpBusy(true);
    try {
      // Abuse protection check
      const checkRes = await fetch('/api/v1/auth/rate-limit-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: full }),
      });
      const check = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok || check.allowed === false) {
        throw new Error(check.error?.message || 'Rate limit exceeded.');
      }
      const confirmation = await sendPhoneOtp(full, 'onboarding-recaptcha');
      setPhoneConfirmation(confirmation);
      setOtpCooldown(check.cooldownSeconds || 60);
    } catch (err) {
      notifyError(err);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneConfirmation) return;
    if (otpCode.trim().length !== 6) {
      notifyError(new Error('Please enter the full 6-digit code.'));
      return;
    }
    setOtpBusy(true);
    try {
      await linkPhoneToAccount(phoneConfirmation, otpCode.trim());
      setContactPhone(`${countryCode}${phoneDigits}`);
      setPhoneLinkingActive(false);
      setPhoneConfirmation(null);
      setOtpCode('');
      notify('info', 'Phone Verified', 'Your phone number has been linked to this account.');
    } catch (err) {
      notifyError(err);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleResendVerificationEmail = async () => {
    try {
      await resendVerificationEmail();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleFinalSubmit = async () => {
    if (!name.trim() || name.trim().length < 2) {
      setCurrentStep(2);
      notifyError(new Error('Please enter a business name (at least 2 characters).'));
      return;
    }
    if (!confirmedTerms) {
      notifyError(new Error('Please confirm the billing period and renewal terms to proceed.'));
      return;
    }

    setSubmitting(true);
    try {
      // If trial was chosen, register consumption on server to enforce duplicate prevention
      if (selectedPlanId === 'trial_20' && user) {
        const token = await user.getIdToken();
        await fetch('/api/v1/workspaces/trial-eligibility', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            userUid: user.uid,
            email: contactEmail || user.email,
            phone: contactPhone,
            taxId,
            businessName: name,
            registerConsumption: true,
          }),
        }).catch(() => null);
      }

      await provisionNewWorkspace(
        {
          name: name.trim(),
          slug: effectiveSlug,
          businessType,
          tagline: tagline.trim() || selectedVertical.defaultTagline,
          currency,
          timezone,
          taxId: taxId.trim(),
          contactEmail: contactEmail.trim() || user?.email || 'build.official.daas@gmail.com',
          contactPhone: contactPhone.trim(),
          address: address.trim(),
          planId: selectedPlanId,
        },
        loadSampleData
      );

      if (onSuccess) onSuccess();
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-[#080c15] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-4 shadow-2xl">
          <Shield className="w-10 h-10 text-emerald-400 mx-auto" />
          <h2 className="text-xl font-bold text-white">Authentication Required</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            You must be signed in via Firebase Authentication to proceed with business workspace onboarding.
          </p>
          <button
            type="button"
            onClick={onCancel || (() => window.location.reload())}
            className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            Return to Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080c15] text-slate-100 flex flex-col justify-between selection:bg-emerald-500/20 selection:text-emerald-300">
      <div id="onboarding-recaptcha" />

      {/* Header */}
      <header className="border-b border-slate-800/80 bg-[#080c15]/90 backdrop-blur-md sticky top-0 z-20 px-6 lg:px-12 py-3.5 flex items-center justify-between">
        <div className="inline-flex items-center gap-2">
          <NexvoraLogo size="md" variant="full" />
        </div>

        {/* Step Progress Indicators */}
        <div className="hidden sm:flex items-center gap-4 text-xs font-mono text-slate-400">
          <button
            type="button"
            onClick={() => setCurrentStep(1)}
            className={`cursor-pointer ${currentStep === 1 ? 'text-emerald-400 font-semibold' : 'hover:text-slate-200'}`}
          >
            1. Identity & Contact
          </button>
          <span className="text-slate-600">/</span>
          <button
            type="button"
            onClick={() => setCurrentStep(2)}
            className={`cursor-pointer ${currentStep === 2 ? 'text-emerald-400 font-semibold' : 'hover:text-slate-200'}`}
          >
            2. Business Vertical
          </button>
          <span className="text-slate-600">/</span>
          <button
            type="button"
            onClick={() => {
              if (name.trim().length >= 2) setCurrentStep(3);
            }}
            className={`cursor-pointer ${currentStep === 3 ? 'text-emerald-400 font-semibold' : 'hover:text-slate-200'}`}
          >
            3. Plan & Activation
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono text-slate-400 hidden md:inline">{user?.email}</span>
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
                <span className="hidden sm:inline text-[11px] font-mono">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden sm:inline text-[11px] font-mono">Dark</span>
              </>
            )}
          </button>
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-900 border border-slate-700 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-3 py-1.5 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              Sign Out
            </button>
          )}
        </div>
      </header>

      {/* Main Form Body */}
      <main className="max-w-5xl w-full mx-auto px-6 lg:px-12 py-8 lg:py-12 space-y-8">
        {/* STEP 1: Identity & Contact Verification */}
        {currentStep === 1 && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400">
                <span className="highlight-designed-emerald">Step 1 of 3</span>
                <span className="text-slate-600">·</span>
                <span>Identity & Access Verification</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-display mt-2">
                Verify Your Contact & Identity Methods
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-xl">
                Before provisioning your isolated business tenant, link and verify your primary corporate
                contact channels for security alerts, billing invoices, and audit recovery.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Email Verification Card */}
              <div className="border border-slate-800 bg-[#0c1220] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Mail className="w-4 h-4 text-emerald-400" />
                    <span>Business Email</span>
                  </div>
                  {user?.emailVerified ? (
                    <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-amber-400 flex items-center gap-1">
                      <Info className="w-3.5 h-3.5" /> Unverified
                    </span>
                  )}
                </div>

                <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 font-mono text-xs text-slate-300 break-all">
                  {user?.email || 'No email attached'}
                </div>

                {!user?.emailVerified && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      We sent a verification link to your email. Click it to verify your account or resend below.
                    </p>
                    <button
                      type="button"
                      onClick={handleResendVerificationEmail}
                      className="px-3 py-1.5 text-xs border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 rounded-md transition-colors cursor-pointer"
                    >
                      Resend Verification Email
                    </button>
                  </div>
                )}
              </div>

              {/* Phone OTP Verification Card */}
              <div className="border border-slate-800 bg-[#0c1220] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Phone className="w-4 h-4 text-emerald-400" />
                    <span>Mobile Phone Number</span>
                  </div>
                  {user?.phoneNumber ? (
                    <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Linked
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-slate-400">Optional for V1</span>
                  )}
                </div>

                {user?.phoneNumber ? (
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 font-mono text-xs text-slate-300">
                    {user.phoneNumber}
                  </div>
                ) : (
                  <div>
                    {!phoneLinkingActive ? (
                      <div className="space-y-3">
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          Link a mobile number with SMS OTP to enable two-factor recovery and emergency security alerts.
                        </p>
                        <button
                          type="button"
                          onClick={() => setPhoneLinkingActive(true)}
                          className="px-3 py-1.5 text-xs font-medium text-emerald-400 border border-emerald-500/40 bg-emerald-950/20 hover:bg-emerald-950/40 rounded-md transition-colors cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>Link Phone Number</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3 pt-1">
                        {!phoneConfirmation ? (
                          <form onSubmit={handleSendPhoneOtp} className="space-y-2.5">
                            <div className="flex gap-2">
                              <select
                                value={countryCode}
                                onChange={(e) => setCountryCode(e.target.value)}
                                className="px-2 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-md text-white"
                              >
                                <option value="+91">🇮🇳 +91</option>
                                <option value="+1">🇺🇸 +1</option>
                                <option value="+44">🇬🇧 +44</option>
                                <option value="+971">🇦🇪 +971</option>
                                <option value="+65">🇸🇬 +65</option>
                              </select>
                              <input
                                type="tel"
                                required
                                value={phoneDigits}
                                onChange={(e) => setPhoneDigits(e.target.value)}
                                placeholder="9876543210"
                                className="flex-1 px-3 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-md text-white placeholder-slate-500"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="submit"
                                disabled={otpBusy}
                                className="px-3 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md cursor-pointer disabled:opacity-60"
                              >
                                {otpBusy ? 'Sending...' : 'Send SMS OTP'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPhoneLinkingActive(false)}
                                className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : (
                          <form onSubmit={handleConfirmOtp} className="space-y-2.5">
                            <input
                              type="text"
                              required
                              maxLength={6}
                              value={otpCode}
                              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                              placeholder="6-digit code"
                              className="w-full text-center tracking-widest font-mono text-sm px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-md text-white"
                            />
                            <div className="flex items-center justify-between text-[11px] text-slate-400">
                              <span>Enter code from SMS</span>
                              {otpCooldown > 0 ? (
                                <span>Wait {otpCooldown}s</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={handleSendPhoneOtp}
                                  className="text-emerald-400 underline cursor-pointer"
                                >
                                  Resend
                                </button>
                              )}
                            </div>
                            <button
                              type="submit"
                              disabled={otpBusy || otpCode.length !== 6}
                              className="w-full py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md cursor-pointer disabled:opacity-60"
                            >
                              {otpBusy ? 'Verifying...' : 'Link Phone'}
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="px-5 py-2.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <span>Continue to Business Profile</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Business Profile & Adaptive Vertical */}
        {currentStep === 2 && (
          <div className="space-y-8">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400">
                <span className="highlight-designed-emerald">Step 2 of 3</span>
                <span className="text-slate-600">·</span>
                <span>Adaptive Vertical Configuration</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-display mt-2">
                Configure Your Adaptive Business Tenant
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-xl">
                Select your industry vertical to adapt domain taxonomy, inventory units, and invoices
                without breaking double-entry ledger compatibility.
              </p>
            </div>

            {/* Vertical Selection Grid */}
            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-300">
                Select Industry Vertical
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {BUSINESS_TYPE_LIST.map((vertical) => {
                  const isSelected = vertical.id === businessType;
                  return (
                    <button
                      key={vertical.id}
                      type="button"
                      onClick={() => setBusinessType(vertical.id)}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? `${vertical.theme.activeBorderClass} bg-slate-900/90 ring-1 ring-emerald-500/30`
                          : 'border-slate-800 bg-slate-900/30 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-white">{vertical.label}</span>
                        <span
                          className={`text-xs font-mono ${
                            isSelected ? vertical.theme.activeTextClass : 'text-slate-500'
                          }`}
                        >
                          {vertical.code}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                        {vertical.shortDescription}
                      </p>
                      <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                        <span>Unit: {vertical.terminology.workspaceUnit}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Business Details Form */}
            <div className="border border-slate-800 bg-[#0c1220] rounded-xl p-6 space-y-5">
              <h2 className="text-sm font-semibold text-white">Company Identity & Registration</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Business Operating / Legal Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Bharat Precision Tools Pvt Ltd"
                    className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tenant Handle (URL Slug)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={customSlug}
                    onChange={(e) => setCustomSlug(e.target.value)}
                    placeholder={effectiveSlug}
                    className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    GSTIN / Tax Registration ID
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value.toUpperCase())}
                    placeholder="27AAACB1234F1Z5"
                    className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    Used as organizational deduplication anchor for trial eligibility checks.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Primary Operations Email
                  </label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder={user?.email || 'ops@company.in'}
                    className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Base Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
                    className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="INR">INR — Indian Rupee (₹)</option>
                    <option value="USD">USD — US Dollar ($)</option>
                    <option value="EUR">EUR — Euro (€)</option>
                    <option value="GBP">GBP — British Pound (£)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Registered Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="City, State, Country"
                    className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Business Website URL <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="url"
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                    placeholder="https://company.in"
                    className="w-full px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Back to Identity
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!name.trim() || name.trim().length < 2) {
                    notifyError(new Error('Please enter a business name (at least 2 characters).'));
                    return;
                  }
                  setCurrentStep(3);
                }}
                className="px-5 py-2.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <span>Continue to Plan Selection</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Plan Selection & Terms Confirmation */}
        {currentStep === 3 && (
          <div className="space-y-8">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400">
                <span className="highlight-designed-emerald">Step 3 of 3</span>
                <span className="text-slate-600">·</span>
                <span>Plan Selection & Sovereign Activation</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-display mt-2">
                Choose Your V1 Subscription Model
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-xl">
                Compare evaluation and paid plans. All plans include 100% of ERP modules and vertical customization.
              </p>
            </div>

            {/* Server Eligibility Check Banner */}
            {eligibilityNotice && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-3 ${
                  trialEligible
                    ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
                    : 'border-amber-500/40 bg-amber-950/20 text-amber-200'
                }`}
              >
                <Shield className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">Server-Enforced Eligibility Status:</div>
                  <div className="text-[11px] leading-relaxed">{eligibilityNotice}</div>
                </div>
              </div>
            )}

            {/* 20-Day Full Enterprise Free Trial Option */}
            {(() => {
              const trialPlan = V1_SUBSCRIPTION_PLANS.trial_20;
              const isTrialSelected = selectedPlanId === 'trial_20';
              const isTrialDisabled = trialEligible === false;
              return (
                <button
                  type="button"
                  disabled={isTrialDisabled}
                  onClick={() => setSelectedPlanId('trial_20')}
                  className={`w-full text-left rounded-xl border p-5 transition-all cursor-pointer ${
                    isTrialSelected
                      ? 'border-emerald-500 bg-slate-900/95 ring-2 ring-emerald-500/30'
                      : isTrialDisabled
                      ? 'opacity-40 border-slate-800 bg-slate-950 cursor-not-allowed'
                      : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white">{trialPlan.name}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                          Full Enterprise Access Unlocked
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        Experience Unlimited Users & Roles, Custom AI Agent & Autopilot Radar, API & Webhook Access, Dedicated Support, and Unlimited AI Queries free for 20 days.
                      </p>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right font-mono">
                        <div className="text-2xl font-bold text-white tabular-nums">₹0</div>
                        <div className="text-[10px] text-emerald-400">₹1,999/mo Enterprise Value</div>
                      </div>
                      <div className="text-xs font-mono">
                        {isTrialSelected ? (
                          <span className="px-3 py-1.5 rounded-md bg-emerald-500 text-slate-950 font-bold inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" /> Selected
                          </span>
                        ) : (
                          <span className="px-3 py-1.5 rounded-md border border-slate-700 text-slate-300">
                            Select Trial
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })()}

            {/* 3-Way Billing Cycle Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs font-semibold text-slate-300">
                Or select a direct paid plan (1-Month, 6-Month, or 12-Month billing):
              </div>
              <div className="inline-flex flex-wrap items-center gap-1.5 p-1 bg-slate-900 border border-slate-800 rounded-lg self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                    billingCycle === 'monthly'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  1 Month
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('semi_annual')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                    billingCycle === 'semi_annual'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>6 Months</span>
                  <span className="text-[10px] font-mono opacity-85">Save up to ₹1,005</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('annual')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                    billingCycle === 'annual'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>12 Months</span>
                  <span className="text-[10px] font-mono opacity-85">Save up to ₹3,999</span>
                </button>
              </div>
            </div>

            {/* 3-Tier Plan Comparison Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {getPlansForCycle(billingCycle).map((plan) => {
                const isSelected = selectedPlanId === plan.id;
                const isEnterprise = plan.tier === 'enterprise';

                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`text-left rounded-xl border p-5 flex flex-col justify-between space-y-4 transition-all cursor-pointer relative ${
                      isSelected
                        ? 'border-emerald-500 bg-slate-900/95 ring-2 ring-emerald-500/30'
                        : isEnterprise
                        ? 'border-emerald-500/60 bg-slate-900/75 hover:border-emerald-400'
                        : 'border-slate-800 bg-slate-900/40 hover:border-slate-700'
                    }`}
                  >
                    {isEnterprise && (
                      <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500 text-slate-950 whitespace-nowrap">
                        Most Popular · Best Value
                      </div>
                    )}

                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-mono uppercase text-emerald-400">
                            {plan.targetAudience}
                          </div>
                          <div className="font-bold text-white text-base mt-0.5">{plan.name}</div>
                        </div>
                        {plan.savingsBadge && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0 tabular-nums">
                            {plan.savingsBadge}
                          </span>
                        )}
                      </div>

                      <div>
                        <div className="flex items-baseline gap-2">
                          <span className="text-2xl font-bold text-white font-mono tabular-nums">
                            {formatInrCurrency(plan.totalPriceInr)}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            / {plan.durationLabel}
                          </span>
                          {plan.compareAtPriceInr && (
                            <span className="text-xs text-slate-500 font-mono line-through tabular-nums">
                              {formatInrCurrency(plan.compareAtPriceInr)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-emerald-400 mt-0.5 tabular-nums">
                          Effective ~{formatInrCurrency(plan.effectiveMonthlyInr)}/month
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-slate-800/80 text-[11px]">
                        {plan.features.map((feat, idx) => (
                          <div key={idx} className="flex items-start gap-1.5 text-slate-200">
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </div>
                        ))}
                        {plan.excludedFeatures?.map((excl, idx) => (
                          <div key={idx} className="flex items-start gap-1.5 text-slate-500">
                            <X className="w-3.5 h-3.5 text-slate-600 shrink-0 mt-0.5" />
                            <span>{excl}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs font-mono">
                      <span className="text-[10px] text-slate-500">{plan.durationDays} Days</span>
                      {isSelected ? (
                        <span className="text-emerald-400 font-semibold flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Selected
                        </span>
                      ) : (
                        <span className="text-slate-400">Select</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Renewal Terms & Checkout-Not-Configured Disclosure */}
            <div className="border border-slate-800 bg-[#0c1220] rounded-xl p-5 space-y-4">
              <div className="flex items-start gap-3">
                <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-slate-300">
                  <div className="font-semibold text-white">V1 Billing Terms & Gateway Notice</div>
                  <p className="leading-relaxed text-slate-400">
                    Each paid plan&apos;s billing period and renewal terms must be confirmed before activation.
                    In Version 1, payment gateway integrations (Razorpay / Stripe) operate in offline ledger
                    mode—your subscription ledger document will record the active plan and enforce safe read-only
                    preservation without billing gateway fees.
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-3 pt-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={confirmedTerms}
                  onChange={(e) => setConfirmedTerms(e.target.checked)}
                  className="mt-0.5 accent-emerald-500 w-4 h-4 rounded cursor-pointer"
                />
                <span className="leading-relaxed">
                  I confirm the selected <strong className="text-white">{selectedPlan.name}</strong> ({selectedPlan.durationLabel})
                  and accept the {selectedPlan.renewalDisclosure}
                </span>
              </label>

              <label className="flex items-start gap-3 pt-2 border-t border-slate-800/80 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={loadSampleData}
                  onChange={(e) => setLoadSampleData(e.target.checked)}
                  className="mt-0.5 accent-emerald-500 w-4 h-4 rounded cursor-pointer"
                />
                <span className="leading-relaxed">
                  Load optional demo sample records (leave unchecked to start cleanly with a ₹0 live financial ledger)
                </span>
              </label>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Back to Business Profile
              </button>
              <button
                type="button"
                onClick={handleFinalSubmit}
                disabled={submitting || !confirmedTerms}
                className="px-6 py-2.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <span>Provisioning Workspace...</span>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Launch {selectedVertical.label} Workspace</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 bg-[#080c15] px-6 lg:px-12 py-4 text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-3">
        <span>NEXVORA ERP © {new Date().getFullYear()} NEXVORA Technologies. All rights reserved.</span>
        <span className="hidden sm:inline">|</span>
        <span>Enterprise AI-Powered Operating System</span>
      </footer>
    </div>
  );
};
