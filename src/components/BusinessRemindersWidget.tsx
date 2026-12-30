import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Info,
  Package,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sliders,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import {
  evaluateRemindersFromRecords,
  getNotificationPreferences,
  saveNotificationPreferences,
  syncBusinessRemindersToFeed,
  type BusinessReminderItem,
  type NotificationPreferences,
} from '../services/businessReminderService';

interface BusinessRemindersWidgetProps {
  onNavigateSection?: (sectionId: string) => void;
}

export const BusinessRemindersWidget: React.FC<BusinessRemindersWidgetProps> = ({
  onNavigateSection,
}) => {
  const {
    activeWorkspace,
    records,
    securityContext,
    notify,
    notifyError,
  } = useTenant();

  const [prefsOpen, setPrefsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [prefs, setPrefs] = useState<NotificationPreferences>(() =>
    activeWorkspace ? getNotificationPreferences(activeWorkspace.workspaceId) : {
      overdueInvoices: true,
      lowStockAlerts: true,
      pendingApprovals: true,
      trialExpiry: true,
      channel: 'in_app_only',
    }
  );

  const activeReminders = useMemo(() => {
    if (!activeWorkspace) return [];
    return evaluateRemindersFromRecords(activeWorkspace, records, prefs);
  }, [activeWorkspace, records, prefs]);

  if (!activeWorkspace) return null;

  const handleTogglePref = (key: keyof Omit<NotificationPreferences, 'channel'>) => {
    const updated = { ...prefs, [key]: !prefs[key] };
    setPrefs(updated);
    saveNotificationPreferences(activeWorkspace.workspaceId, updated);
  };

  const handleSyncFeed = async () => {
    if (!securityContext) return;
    setSyncing(true);
    try {
      const res = await syncBusinessRemindersToFeed(securityContext, activeWorkspace, records);
      notify(
        'info',
        'Reminder Feed Synchronized',
        `Dispatched ${res.generated} new in-app alerts (${res.skippedDuplicates} duplicate alerts skipped).`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <Bell className="w-4 h-4 text-emerald-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">
              Business Reminders & Action Alerts ({activeReminders.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Automated operational monitoring across stock, invoices, approvals, and trial countdown.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={syncing || securityContext?.isReadOnly}
            onClick={handleSyncFeed}
            className="px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
            <span>Sync to Feed</span>
          </button>

          <button
            type="button"
            onClick={() => setPrefsOpen(true)}
            className="px-2.5 py-1 text-[11px] font-medium text-slate-400 hover:text-white bg-slate-950 border border-slate-800 rounded inline-flex items-center gap-1 cursor-pointer"
          >
            <Sliders className="w-3 h-3" />
            <span>Preferences</span>
          </button>
        </div>
      </div>

      {/* Delivery channel transparency notice */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded bg-slate-950/80 border border-slate-800/80 text-[11px] text-slate-400 font-mono">
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span>Channel: In-App Notification Feed Active</span>
        </span>
        <span className="text-slate-500 text-[10px]">
          SMS / Email Gateways Unconfigured (Zero fake delivery)
        </span>
      </div>

      {/* Reminders List */}
      {activeReminders.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400">
          <CheckCircle2 className="w-6 h-6 text-emerald-400/80 mx-auto mb-2" />
          <div>All operational boundaries are healthy. No pending business reminders.</div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {activeReminders.map((item) => {
            const isCrit = item.severity === 'critical';
            const isWarn = item.severity === 'warning';
            return (
              <div
                key={item.id}
                className={`p-3 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                  isCrit
                    ? 'border-rose-500/30 bg-rose-950/20 text-rose-200'
                    : isWarn
                    ? 'border-amber-500/30 bg-amber-950/20 text-amber-200'
                    : 'border-slate-800 bg-slate-950/40 text-slate-300'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {isCrit ? (
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  ) : isWarn ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <Clock className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold text-white">{item.title}</div>
                    <div className="text-[11px] text-slate-300 leading-relaxed mt-0.5">
                      {item.description}
                    </div>
                    {item.dueDateOrThreshold && (
                      <div className="text-[10px] text-slate-400 font-mono mt-1">
                        Anchor: {item.dueDateOrThreshold}
                      </div>
                    )}
                  </div>
                </div>

                {item.actionRoute && onNavigateSection && (
                  <button
                    type="button"
                    onClick={() => onNavigateSection(item.actionRoute!)}
                    className="shrink-0 px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-white rounded cursor-pointer transition-colors"
                  >
                    View Module
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Preferences Dialog */}
      {prefsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="max-w-md w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-emerald-400" />
                <h3 className="text-base font-semibold text-white">Business Reminder Preferences</h3>
              </div>
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-950/60 cursor-pointer">
                <div>
                  <div className="font-semibold text-white">Overdue Invoices</div>
                  <div className="text-slate-400 text-[11px]">Unpaid customer balances &gt; 15 days</div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.overdueInvoices}
                  onChange={() => handleTogglePref('overdueInvoices')}
                  className="accent-emerald-500 w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-950/60 cursor-pointer">
                <div>
                  <div className="font-semibold text-white">Low Stock Safety Alerts</div>
                  <div className="text-slate-400 text-[11px]">Products at or below reorder threshold</div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.lowStockAlerts}
                  onChange={() => handleTogglePref('lowStockAlerts')}
                  className="accent-emerald-500 w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-950/60 cursor-pointer">
                <div>
                  <div className="font-semibold text-white">Pending Team Approvals</div>
                  <div className="text-slate-400 text-[11px]">Leave requests and purchase orders</div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.pendingApprovals}
                  onChange={() => handleTogglePref('pendingApprovals')}
                  className="accent-emerald-500 w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-950/60 cursor-pointer">
                <div>
                  <div className="font-semibold text-white">Trial Countdown Expiry</div>
                  <div className="text-slate-400 text-[11px]">Advance alert when trial has &le; 5 days remaining</div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.trialExpiry}
                  onChange={() => handleTogglePref('trialExpiry')}
                  className="accent-emerald-500 w-4 h-4"
                />
              </label>
            </div>

            <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-slate-400 leading-relaxed font-mono">
              <strong className="text-white">Channel Integration Boundary:</strong> External email/SMS delivery is strictly disabled until SMTP/Twilio environment variables are provisioned. All alerts are delivered securely in-app.
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer"
              >
                Save Preferences
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
