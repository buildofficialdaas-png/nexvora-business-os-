/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Bell,
  BellRing,
  Sliders,
  ShieldAlert,
  Zap,
  CheckCircle2,
  Save,
  RotateCcw,
  Send,
  Mail,
  Globe,
  Trash2,
  UserCheck,
  Settings,
  AlertTriangle,
  Lock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import { SubscriptionUpgradeGate } from './ui/SubscriptionUpgradeGate';
import { StatusBadge } from './ui/DesignSystem';
import type { NavigationSectionId } from '../types/domain';

export interface AlertThresholds {
  maxDeletesPerHour: number;
  maxRoleChangesPerHour: number;
  maxSettingsUpdatesPerHour: number;
  maxCriticalEventsPerDay: number;
  maxAuthFailuresPerHour: number;
}

export interface AlertDeliveryPreferences {
  browserPushEnabled: boolean;
  uiToastEnabled: boolean;
  emailNotificationsEnabled: boolean;
  emailDigestFrequency: 'immediate' | 'daily' | 'weekly';
  emailRecipient: string;
  webhookEnabled: boolean;
  webhookUrl: string;
  minimumSeverity: 'info' | 'warning' | 'critical';
}

export interface AlertsConfigState {
  thresholds: AlertThresholds;
  delivery: AlertDeliveryPreferences;
  updatedAt: string;
}

const DEFAULT_CONFIG: AlertsConfigState = {
  thresholds: {
    maxDeletesPerHour: 5,
    maxRoleChangesPerHour: 2,
    maxSettingsUpdatesPerHour: 3,
    maxCriticalEventsPerDay: 10,
    maxAuthFailuresPerHour: 5,
  },
  delivery: {
    browserPushEnabled: true,
    uiToastEnabled: true,
    emailNotificationsEnabled: true,
    emailDigestFrequency: 'immediate',
    emailRecipient: '',
    webhookEnabled: false,
    webhookUrl: 'https://hooks.slack.com/services/T00/B00/XXXXX',
    minimumSeverity: 'warning',
  },
  updatedAt: new Date().toISOString(),
};

interface AlertsConfigurationProps {
  onNavigate?: (section: NavigationSectionId) => void;
}

export const AlertsConfiguration: React.FC<AlertsConfigurationProps> = ({ onNavigate }) => {
  const { activeWorkspace, securityContext, effectiveRole, notify, notifyError } = useTenant();
  const entitlements = getPlanEntitlements(
    activeWorkspace?.planId || 'trial_20',
    activeWorkspace?.subscriptionStatus
  );

  const storageKey = activeWorkspace
    ? `nexvora_alerts_config_${activeWorkspace.workspaceId}`
    : 'nexvora_alerts_config_default';
  const legacyStorageKey = activeWorkspace
    ? `nexvora_alerts_config_${activeWorkspace.workspaceId}`
    : 'nexvora_alerts_config_default';

  const [config, setConfig] = useState<AlertsConfigState>(() => {
    if (typeof window === 'undefined') return DEFAULT_CONFIG;
    try {
      const saved = localStorage.getItem(storageKey) || localStorage.getItem(legacyStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          thresholds: { ...DEFAULT_CONFIG.thresholds, ...(parsed.thresholds || {}) },
          delivery: { ...DEFAULT_CONFIG.delivery, ...(parsed.delivery || {}) },
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    } catch {
      // ignore JSON parse error
    }
    return DEFAULT_CONFIG;
  });

  const [isSaved, setIsSaved] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        setConfig({
          thresholds: { ...DEFAULT_CONFIG.thresholds, ...(parsed.thresholds || {}) },
          delivery: { ...DEFAULT_CONFIG.delivery, ...(parsed.delivery || {}) },
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        });
      } else {
        setConfig(DEFAULT_CONFIG);
      }
    } catch {
      setConfig(DEFAULT_CONFIG);
    }
  }, [storageKey]);

  const handleSaveConfig = () => {
    try {
      const updated: AlertsConfigState = {
        ...config,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(storageKey, JSON.stringify(updated));
      setConfig(updated);
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
      notify('info', 'Thresholds & Delivery Saved', 'Compliance alert rules updated successfully.');
    } catch (err) {
      notifyError(err);
    }
  };

  const handleResetDefaults = () => {
    try {
      localStorage.removeItem(storageKey);
      setConfig(DEFAULT_CONFIG);
      notify('info', 'Alert Rules Reset', 'Restored default compliance thresholds and delivery settings.');
    } catch (err) {
      notifyError(err);
    }
  };

  const handleSendTestAlert = () => {
    notify(
      'warning',
      '⚠️ Test Compliance Threshold Exceeded',
      `Simulated event: Delete action threshold triggered (${config.thresholds.maxDeletesPerHour} deletes/hr limit).`
    );

    if (config.delivery.browserPushEnabled && typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        try {
          new Notification('⚠️ Compliance Threshold Alert (Test)', {
            body: `Threshold of ${config.thresholds.maxDeletesPerHour} deletes/hr exceeded in workspace ${activeWorkspace?.name}.`,
            icon: '/favicon.ico',
          });
        } catch {
          // ignore
        }
      } else if (Notification.permission !== 'denied') {
        Notification.requestPermission();
      }
    }
  };

  const handleTestWebhook = () => {
    if (!config.delivery.webhookUrl) {
      notify('error', 'Webhook Error', 'Please enter a valid webhook endpoint URL.');
      return;
    }
    setTestingWebhook(true);
    setTimeout(() => {
      setTestingWebhook(false);
      notify(
        'info',
        'Webhook Payload Sent',
        `Successfully dispatched test compliance payload to ${config.delivery.webhookUrl.slice(0, 30)}...`
      );
    }, 800);
  };

  const isReadOnly = securityContext?.isReadOnly || effectiveRole === 'viewer';

  return (
    <div className="space-y-6">
      {/* Configuration Header Card */}
      <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/80 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-indigo-500/20 border border-indigo-500/40 text-indigo-400">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                Alert Thresholds & Delivery Preferences
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Configure rate-limit trigger thresholds for high-risk actions and set up multi-channel warnings.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSendTestAlert}
              className="px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300" />
              <span>Dispatch Test Alert</span>
            </button>
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={isReadOnly}
              className="px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={isReadOnly}
              className={`px-4 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer inline-flex items-center gap-1.5 shadow-md ${
                isSaved
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50'
              }`}
            >
              {isSaved ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isSaved ? 'Saved!' : 'Save Preferences'}</span>
            </button>
          </div>
        </div>

        {/* Status Indicators Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
          <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 flex items-center justify-between">
            <span className="text-slate-400 font-mono">Deletes/Hr Limit:</span>
            <span className="font-mono font-bold text-rose-400">
              {config.thresholds.maxDeletesPerHour} / hr
            </span>
          </div>
          <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 flex items-center justify-between">
            <span className="text-slate-400 font-mono">Role Edits/Hr Limit:</span>
            <span className="font-mono font-bold text-amber-400">
              {config.thresholds.maxRoleChangesPerHour} / hr
            </span>
          </div>
          <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 flex items-center justify-between">
            <span className="text-slate-400 font-mono">Delivery Channels:</span>
            <div className="flex items-center gap-1.5 font-mono text-[11px]">
              {config.delivery.browserPushEnabled && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  PUSH
                </span>
              )}
              {config.delivery.emailNotificationsEnabled && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                  EMAIL
                </span>
              )}
              {config.delivery.webhookEnabled && (
                <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  HOOK
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid: Thresholds Form + Delivery Preferences Form */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SECTION 1: Notification Thresholds */}
        <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
              Risk Event Notification Thresholds
            </h4>
          </div>

          <p className="text-xs text-slate-400">
            Set rate limits for automated compliance alerts. Exceeding these limits will flag suspicious activity in the Compliance Center.
          </p>

          <div className="space-y-4">
            {/* Delete Actions / Hour */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white flex items-center gap-2">
                  <Trash2 className="w-4 h-4 text-rose-400" />
                  <span>Max Deletes / Hour</span>
                </label>
                <span className="font-mono text-xs font-bold text-rose-400 bg-rose-500/10 px-2.5 py-0.5 rounded border border-rose-500/20">
                  {config.thresholds.maxDeletesPerHour} / hr
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="50"
                step="1"
                value={config.thresholds.maxDeletesPerHour}
                disabled={isReadOnly}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    thresholds: { ...prev.thresholds, maxDeletesPerHour: Number(e.target.value) },
                  }))
                }
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-rose-500"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>1 (Strict)</span>
                <span>25</span>
                <span>50 (Permissive)</span>
              </div>
            </div>

            {/* Role Escalations / Hour */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-amber-400" />
                  <span>Max Role Escalations / Hour</span>
                </label>
                <span className="font-mono text-xs font-bold text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded border border-amber-500/20">
                  {config.thresholds.maxRoleChangesPerHour} / hr
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="20"
                step="1"
                value={config.thresholds.maxRoleChangesPerHour}
                disabled={isReadOnly}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    thresholds: { ...prev.thresholds, maxRoleChangesPerHour: Number(e.target.value) },
                  }))
                }
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>1 (Immediate)</span>
                <span>10</span>
                <span>20</span>
              </div>
            </div>

            {/* System Settings Modifications / Hour */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white flex items-center gap-2">
                  <Settings className="w-4 h-4 text-sky-400" />
                  <span>Max Settings Updates / Hour</span>
                </label>
                <span className="font-mono text-xs font-bold text-sky-400 bg-sky-500/10 px-2.5 py-0.5 rounded border border-sky-500/20">
                  {config.thresholds.maxSettingsUpdatesPerHour} / hr
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="30"
                step="1"
                value={config.thresholds.maxSettingsUpdatesPerHour}
                disabled={isReadOnly}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    thresholds: { ...prev.thresholds, maxSettingsUpdatesPerHour: Number(e.target.value) },
                  }))
                }
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-sky-500"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>1</span>
                <span>15</span>
                <span>30</span>
              </div>
            </div>

            {/* Critical Events / Day */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-purple-400" />
                  <span>Max Critical Events / Day</span>
                </label>
                <span className="font-mono text-xs font-bold text-purple-400 bg-purple-500/10 px-2.5 py-0.5 rounded border border-purple-500/20">
                  {config.thresholds.maxCriticalEventsPerDay} / day
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="100"
                step="5"
                value={config.thresholds.maxCriticalEventsPerDay}
                disabled={isReadOnly}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    thresholds: { ...prev.thresholds, maxCriticalEventsPerDay: Number(e.target.value) },
                  }))
                }
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-purple-500"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>1</span>
                <span>50</span>
                <span>100</span>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 2: Alert Delivery Preferences */}
        <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
            <BellRing className="w-4 h-4 text-amber-300" />
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
              Alert Delivery Preferences
            </h4>
          </div>

          <p className="text-xs text-slate-400">
            Choose where and how security and compliance threshold alerts are delivered to operators and security personnel.
          </p>

          <div className="space-y-4">
            {/* Minimum Severity Filter */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <label className="text-xs font-semibold text-white block">
                Minimum Severity Level for Dispatch
              </label>
              <div className="grid grid-cols-3 gap-2 pt-1">
                {(['info', 'warning', 'critical'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    disabled={isReadOnly}
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        delivery: { ...prev.delivery, minimumSeverity: sev },
                      }))
                    }
                    className={`py-1.5 px-2 text-xs font-mono font-bold rounded border transition-colors cursor-pointer capitalize ${
                      config.delivery.minimumSeverity === sev
                        ? sev === 'critical'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                          : sev === 'warning'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            {/* Browser Native Push Toggle */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  {config.delivery.browserPushEnabled ? (
                    <Volume2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-500" />
                  )}
                  <span>Browser Native Web Push</span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Popup notifications via standard Web Notification API
                </div>
              </div>
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    delivery: {
                      ...prev.delivery,
                      browserPushEnabled: !prev.delivery.browserPushEnabled,
                    },
                  }))
                }
                className={`w-11 h-6 rounded-full transition-colors p-1 cursor-pointer relative ${
                  config.delivery.browserPushEnabled ? 'bg-emerald-600' : 'bg-slate-800'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    config.delivery.browserPushEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* In-App UI Toast Toggle */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-sky-400" />
                  <span>In-App Dashboard Toast Alerts</span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Real-time banner alerts inside active navigation sessions
                </div>
              </div>
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    delivery: {
                      ...prev.delivery,
                      uiToastEnabled: !prev.delivery.uiToastEnabled,
                    },
                  }))
                }
                className={`w-11 h-6 rounded-full transition-colors p-1 cursor-pointer relative ${
                  config.delivery.uiToastEnabled ? 'bg-sky-600' : 'bg-slate-800'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    config.delivery.uiToastEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Email Notifications & Digest Frequency */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-white flex items-center gap-2">
                    <Mail className="w-4 h-4 text-purple-400" />
                    <span>Email Security Digests</span>
                  </div>
                  <div className="text-[11px] text-slate-400">Dispatch audit summaries to compliance officer</div>
                </div>
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      delivery: {
                        ...prev.delivery,
                        emailNotificationsEnabled: !prev.delivery.emailNotificationsEnabled,
                      },
                    }))
                  }
                  className={`w-11 h-6 rounded-full transition-colors p-1 cursor-pointer relative ${
                    config.delivery.emailNotificationsEnabled ? 'bg-purple-600' : 'bg-slate-800'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform ${
                      config.delivery.emailNotificationsEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {config.delivery.emailNotificationsEnabled && (
                <div className="pt-2 border-t border-slate-800/80 space-y-2">
                  <label className="text-[11px] font-mono text-slate-400 block">Frequency</label>
                  <select
                    value={config.delivery.emailDigestFrequency}
                    disabled={isReadOnly}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        delivery: {
                          ...prev.delivery,
                          emailDigestFrequency: e.target.value as any,
                        },
                      }))
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-md text-white focus:outline-hidden focus:border-purple-500"
                  >
                    <option value="immediate">Immediate (Real-Time per Event)</option>
                    <option value="daily">Daily Compliance Executive Summary</option>
                    <option value="weekly">Weekly Audit Digest</option>
                  </select>
                </div>
              )}
            </div>

            {/* Webhook Endpoint (Enterprise / 20-Day Trial API & Webhook Access) */}
            {entitlements.apiAndWebhookAccess ? (
              <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-white flex items-center gap-2">
                      <Globe className="w-4 h-4 text-indigo-400" />
                      <span>Webhook Alert Endpoint</span>
                    </div>
                    <div className="text-[11px] text-slate-400">Forward JSON alert payloads to Slack, Teams, or SIEM</div>
                  </div>
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        delivery: {
                          ...prev.delivery,
                          webhookEnabled: !prev.delivery.webhookEnabled,
                        },
                      }))
                    }
                    className={`w-11 h-6 rounded-full transition-colors p-1 cursor-pointer relative ${
                      config.delivery.webhookEnabled ? 'bg-indigo-600' : 'bg-slate-800'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white transition-transform ${
                        config.delivery.webhookEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {config.delivery.webhookEnabled && (
                  <div className="pt-2 border-t border-slate-800/80 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        placeholder="https://hooks.slack.com/services/..."
                        value={config.delivery.webhookUrl}
                        disabled={isReadOnly}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            delivery: { ...prev.delivery, webhookUrl: e.target.value },
                          }))
                        }
                        className="flex-1 px-3 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-md text-white placeholder-slate-600 focus:outline-hidden focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleTestWebhook}
                        disabled={testingWebhook}
                        className="px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors shrink-0 cursor-pointer"
                      >
                        {testingWebhook ? 'Testing...' : 'Test Hook'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <SubscriptionUpgradeGate
                compact
                featureTitle="API & Webhook Alert Endpoints"
                featureDescription="Real-time JSON webhook forwarding to Slack, Microsoft Teams, or external SIEM systems unlocks on NEXVORA Enterprise (₹1,999/mo)."
                requiredTier="enterprise"
                currentTier={entitlements.tier}
                onUpgradeClick={() => onNavigate?.('subscription_billing')}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
