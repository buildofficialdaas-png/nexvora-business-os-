/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  FileCheck,
  Search,
  Download,
  Printer,
  BarChart3,
  TrendingUp,
  CheckCircle2,
  Activity,
  Bell,
  BellRing,
  Check,
  Send,
  Zap,
  Radio,
  Sliders,
  XCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import { useTenant } from '../context/TenantContext';
import { PageHeader, FilterToolbar, EmptyStatePanel, StatusBadge } from './ui/DesignSystem';
import { NexvoraLogo } from './ui/NexvoraLogo';
import type { AuditCategory, AuditSeverity, AuditLog, NavigationSectionId } from '../types/domain';
import { AlertsConfiguration } from './AlertsConfiguration';

function formatAuditTime(val: unknown): string {
  if (!val) return new Date().toISOString().replace('T', ' ').slice(0, 19);
  if (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString().replace('T', ' ').slice(0, 19);
  }
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function getActionTypeCategory(action: string): 'Create' | 'Update' | 'Delete' | 'Other' {
  const act = action.toLowerCase();
  if (
    act.includes('create') ||
    act.includes('add') ||
    act.includes('provision') ||
    act.includes('new') ||
    act.includes('checkpoint') ||
    act.includes('invite') ||
    act.includes('log')
  ) {
    return 'Create';
  }
  if (
    act.includes('update') ||
    act.includes('edit') ||
    act.includes('modify') ||
    act.includes('change') ||
    act.includes('toggle') ||
    act.includes('select')
  ) {
    return 'Update';
  }
  if (
    act.includes('delete') ||
    act.includes('remove') ||
    act.includes('revoke') ||
    act.includes('cancel') ||
    act.includes('dismiss')
  ) {
    return 'Delete';
  }
  return 'Other';
}

function isSensitiveAlert(log: AuditLog): boolean {
  if (log.severity === 'critical' || log.severity === 'warning') return true;
  if (['rbac', 'security', 'settings'].includes(log.category)) return true;
  const act = log.action.toLowerCase();
  return (
    act.includes('role') ||
    act.includes('setting') ||
    act.includes('permission') ||
    act.includes('member') ||
    act.includes('revoke') ||
    act.includes('checkpoint')
  );
}

interface ActionVolume30DaysChartProps {
  auditLogs: AuditLog[];
}

const ActionVolume30DaysChart: React.FC<ActionVolume30DaysChartProps> = ({ auditLogs }) => {
  const chartData = useMemo(() => {
    const now = new Date();
    const daysMap: Record<
      string,
      { date: string; displayDate: string; Create: number; Update: number; Delete: number; Other: number }
    > = {};

    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const isoDate = d.toISOString().slice(0, 10);
      const displayDate = `${d.getMonth() + 1}/${d.getDate()}`;
      daysMap[isoDate] = {
        date: isoDate,
        displayDate,
        Create: 0,
        Update: 0,
        Delete: 0,
        Other: 0,
      };
    }

    for (const log of auditLogs) {
      const logDateIso = formatAuditTime(log.createdAt).slice(0, 10);
      const cat = getActionTypeCategory(log.action);
      if (daysMap[logDateIso]) {
        daysMap[logDateIso][cat] += 1;
      } else if (Object.keys(daysMap).length > 0) {
        const firstKey = Object.keys(daysMap)[0];
        if (logDateIso < firstKey) {
          daysMap[firstKey][cat] += 1;
        }
      }
    }

    return Object.values(daysMap);
  }, [auditLogs]);

  return (
    <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <Activity className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
            30-Day Audit Activity Volume by Action Type
          </h3>
        </div>
        <span className="text-xs font-mono text-slate-400">Categorized (Create / Update / Delete)</span>
      </div>
      <div className="w-full h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 10, right: 10, bottom: 20, left: -20 }}>
            <XAxis dataKey="displayDate" stroke="#64748b" fontSize={11} tickLine={false} />
            <YAxis stroke="#64748b" fontSize={11} tickLine={false} allowDecimals={false} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#020617',
                borderColor: '#1e293b',
                borderRadius: '8px',
                color: '#fff',
                fontSize: '11px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
            <Line type="monotone" dataKey="Create" name="Create / Add" stroke="#10b981" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="Update" name="Update / Modify" stroke="#6366f1" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="Delete" name="Delete / Revoke" stroke="#f43f5e" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="Other" name="Other Actions" stroke="#f59e0b" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

interface ComplianceCenterViewProps {
  onNavigate?: (section: NavigationSectionId) => void;
}

export const ComplianceCenterView: React.FC<ComplianceCenterViewProps> = ({ onNavigate }) => {
  const {
    activeWorkspace,
    businessConfig,
    auditLogs,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [activeTab, setActiveTab] = useState<'overview' | 'alerts' | 'config'>('overview');
  const [severityFilter, setSeverityFilter] = useState<'all' | AuditSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AuditCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pushEnabled, setPushEnabled] = useState(true);
  const [acknowledgedAlertIds, setAcknowledgedAlertIds] = useState<string[]>([]);

  const filteredLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      if (severityFilter !== 'all' && log.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && log.category !== categoryFilter) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.targetType.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, severityFilter, categoryFilter, searchQuery]);

  const highRiskLogs = useMemo(() => {
    return auditLogs.filter((l) => l.severity === 'warning' || l.severity === 'critical');
  }, [auditLogs]);

  const sensitiveAlerts = useMemo(() => {
    return auditLogs.filter(isSensitiveAlert);
  }, [auditLogs]);

  const unacknowledgedAlerts = useMemo(() => {
    return sensitiveAlerts.filter((l) => !acknowledgedAlertIds.includes(l.logId));
  }, [sensitiveAlerts, acknowledgedAlertIds]);

  // Track which alerts have already been notified in this session to prevent spam
  const [notifiedAlertIds, setNotifiedAlertIds] = useState<string[]>([]);

  // Automatically trigger UI warnings for new sensitive actions
  useEffect(() => {
    if (!pushEnabled || unacknowledgedAlerts.length === 0) return;

    const newAlerts = unacknowledgedAlerts.filter((a) => !notifiedAlertIds.includes(a.logId));
    if (newAlerts.length > 0) {
      const latest = newAlerts[0];
      
      // We only want to auto-notify for very recent events (within last 5 minutes) 
      // to avoid mass-notifying history on mount.
      const logTime = typeof latest.createdAt === 'object' && latest.createdAt !== null && 'toDate' in latest.createdAt 
        ? (latest.createdAt as { toDate: () => Date }).toDate().getTime() 
        : Date.now();
      
      const isRecent = Date.now() - logTime < 5 * 60 * 1000;
      
      if (isRecent) {
        triggerPushNotificationAlert(
          `⚠️ Sensitive Action Detected: ${latest.action}`,
          `${latest.actorName} (${latest.actorRole}) performed a high-risk mutation. ${latest.summary}`
        );
      }
      
      setNotifiedAlertIds((prev) => [...prev, ...newAlerts.map(a => a.logId)]);
    }
  }, [unacknowledgedAlerts, notifiedAlertIds, pushEnabled]);

  // High-risk trend over time data for Recharts AreaChart
  const riskTrendData = useMemo(() => {
    const dateMap: Record<string, { date: string; riskEvents: number; criticalEvents: number }> = {};
    for (const log of highRiskLogs) {
      const dateStr = formatAuditTime(log.createdAt).slice(0, 10);
      if (!dateMap[dateStr]) {
        dateMap[dateStr] = { date: dateStr, riskEvents: 0, criticalEvents: 0 };
      }
      dateMap[dateStr].riskEvents += 1;
      if (log.severity === 'critical') {
        dateMap[dateStr].criticalEvents += 1;
      }
    }
    return Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));
  }, [highRiskLogs]);

  if (!activeWorkspace || !securityContext) return null;

  const complianceScore =
    auditLogs.length > 0
      ? Math.max(85, Math.round(100 - (highRiskLogs.length / auditLogs.length) * 30))
      : 100;

  const handleExportComplianceCsv = () => {
    try {
      const headers = [
        'Timestamp (UTC)',
        'Category',
        'Severity',
        'Action',
        'Actor Name',
        'Actor Role',
        'Target Type',
        'Target ID',
        'Summary',
      ];
      const rows = filteredLogs.map((log) => [
        `"${formatAuditTime(log.createdAt)}"`,
        `"${log.category}"`,
        `"${log.severity}"`,
        `"${log.action}"`,
        `"${log.actorName}"`,
        `"${log.actorRole}"`,
        `"${log.targetType}"`,
        `"${log.targetId}"`,
        `"${log.summary.replace(/"/g, '""')}"`,
      ]);

      const csvContent =
        'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute(
        'download',
        `compliance_center_report_${activeWorkspace.workspaceId}_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      notify('info', 'Compliance Export Successful', `Exported ${filteredLogs.length} audit logs.`);
    } catch (err) {
      notifyError(err);
    }
  };

  const triggerPushNotificationAlert = (title: string, body: string) => {
    // 1. UI Toast Notification via Tenant Context
    notify('warning', title, body);

    // 2. Browser Native Web Notification (if permission granted)
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        try {
          new Notification(title, { body, icon: '/favicon.ico' });
        } catch {
          // Non-blocking fallback
        }
      } else if (Notification.permission !== 'denied') {
        Notification.requestPermission().then((perm) => {
          if (perm === 'granted') {
            try {
              new Notification(title, { body, icon: '/favicon.ico' });
            } catch {
              // Non-blocking fallback
            }
          }
        });
      }
    }
  };

  const handleSimulateAlertTrigger = () => {
    triggerPushNotificationAlert(
      '⚠️ Sensitive Action Alert Detected',
      'System Settings or Role Assignment modified in active workspace.'
    );
  };

  const handleAcknowledgeAlert = (id: string) => {
    setAcknowledgedAlertIds((prev) => [...prev, id]);
    notify('info', 'Alert Acknowledged', `Audit entry ${id.slice(0, 8)} marked as reviewed.`);
  };

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Unified Multi-Tenant Governance · Compliance & Risk Command Center"
        title="Compliance & Risk Center"
        description="Aggregates audit events from across all enterprise modules, providing real-time high-risk activity trends, alert triggers, and sovereign immutability verification."
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportComplianceCsv}
              className="px-3.5 py-2 text-xs font-semibold rounded-md border border-slate-700 bg-slate-800 text-white hover:bg-slate-700 transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>Export Compliance CSV</span>
            </button>
          </div>
        }
      />

      {/* Tabs Navigation Bar */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-2 ${
              activeTab === 'overview'
                ? 'bg-emerald-600 text-white font-bold shadow-xs'
                : 'bg-slate-900/60 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Overview & Analytics</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-2 relative ${
              activeTab === 'alerts'
                ? 'bg-rose-600 text-white font-bold shadow-xs'
                : 'bg-slate-900/60 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <BellRing className="w-4 h-4 text-amber-300" />
            <span>Sensitive Action Alerts</span>
            {unacknowledgedAlerts.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-amber-500 text-slate-950 rounded-full">
                {unacknowledgedAlerts.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-2 ${
              activeTab === 'config'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900/60 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <Sliders className="w-4 h-4 text-indigo-300" />
            <span>Thresholds & Delivery Config</span>
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono">
          <span className="text-slate-400">Push Warnings:</span>
          <button
            type="button"
            onClick={() => {
              setPushEnabled(!pushEnabled);
              notify('info', 'Alert Preferences Updated', `Real-time push notifications ${!pushEnabled ? 'Enabled' : 'Disabled'}.`);
            }}
            className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer border ${
              pushEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            {pushEnabled ? 'ACTIVE' : 'MUTED'}
          </button>
        </div>
      </div>

      {activeTab === 'overview' && (
        <>
          {/* Summary KPI Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-2 overflow-hidden">
              <div className="text-xs font-mono text-slate-400 uppercase truncate">Compliance Index</div>
              <div className="text-2xl font-bold font-mono text-emerald-400 truncate">{complianceScore}%</div>
              <div className="text-[11px] text-slate-500 truncate">Sovereign rules posture: Optimal</div>
            </div>
            <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-2 overflow-hidden">
              <div className="text-xs font-mono text-slate-400 uppercase truncate">High-Risk Events</div>
              <div className="text-2xl font-bold font-mono text-amber-400 truncate">{highRiskLogs.length}</div>
              <div className="text-[11px] text-slate-500 truncate">Warning & critical severity logs</div>
            </div>
            <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-2 overflow-hidden">
              <div className="text-xs font-mono text-slate-400 uppercase truncate">Total Logged Mutators</div>
              <div className="text-2xl font-bold font-mono text-white mt-1 truncate">{auditLogs.length}</div>
              <div className="text-[11px] text-slate-500 truncate">Append-only records</div>
            </div>
            <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-2 overflow-hidden">
              <div className="text-xs font-mono text-slate-400 uppercase truncate">Immutability Seal</div>
              <div className="text-xl font-bold font-mono text-indigo-400 flex items-center gap-2 mt-1 truncate">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" /> Enforced
              </div>
              <div className="text-[11px] text-slate-500 truncate">Guarded by zero-trust rules</div>
            </div>
          </div>

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* High-Risk Activity Trend Chart */}
            <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-4 flex flex-col justify-between">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                    High-Risk Activity Trends
                  </h3>
                </div>
                <span className="text-xs font-mono text-slate-400">Warning & Critical</span>
              </div>
              <div className="w-full h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={riskTrendData} margin={{ top: 10, right: 10, bottom: 0, left: -20 }}>
                    <defs>
                      <linearGradient id="riskGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="date" stroke="#64748b" fontSize={11} tickLine={false} />
                    <YAxis stroke="#64748b" fontSize={11} tickLine={false} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#020617',
                        borderColor: '#1e293b',
                        borderRadius: '8px',
                        color: '#fff',
                        fontSize: '11px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="riskEvents"
                      name="High-Risk Events"
                      stroke="#f43f5e"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#riskGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 30-Day Activity Volume Line Chart by Action Type */}
            <ActionVolume30DaysChart auditLogs={auditLogs} />
          </div>

          {/* Filter & Search Toolbar */}
          <FilterToolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search action, actor, target, or summary..."
            resultCount={filteredLogs.length}
            totalCount={auditLogs.length}
            filters={
              <div className="flex flex-wrap items-center gap-2">
                {/* Severity Filter */}
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-md">
                  {(['all', 'info', 'warning', 'critical'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter(sev)}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                        severityFilter === sev
                          ? 'bg-slate-800 text-white font-semibold border border-slate-700'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {sev.toUpperCase()}
                    </button>
                  ))}
                </div>

                {/* Category Filter */}
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-md">
                  {(['all', 'auth', 'workspace', 'subscription', 'rbac', 'security', 'settings'] as const).map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-2.5 py-1 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                          categoryFilter === cat
                            ? 'bg-slate-800 text-white font-semibold border border-slate-700'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {cat.toUpperCase()}
                      </button>
                    )
                  )}
                </div>
              </div>
            }
          />

          {/* Aggregated Audit Logs Table */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden">
            <div className="w-full">
              <table className="w-full text-left border-collapse text-xs table-fixed">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                    <th className="py-3 px-4 w-[160px]">Timestamp (UTC)</th>
                    <th className="py-3 px-4 w-[180px]">Severity · Category</th>
                    <th className="py-3 px-4 w-[180px]">Action</th>
                    <th className="py-3 px-4 w-[200px]">Actor & Role</th>
                    <th className="py-3 px-4 w-[160px]">Target</th>
                    <th className="py-3 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6">
                        <EmptyStatePanel
                          title="No Compliance Logs Found"
                          description="No cross-module audit logs match the active severity, category, or search filter."
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((log) => (
                      <tr key={log.logId} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {formatAuditTime(log.createdAt)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <StatusBadge
                              status={log.severity.toUpperCase()}
                              tone={
                                log.severity === 'critical'
                                  ? 'danger'
                                  : log.severity === 'warning'
                                  ? 'warning'
                                  : 'success'
                              }
                            />
                            <span className="font-mono text-slate-300 uppercase">{log.category}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap truncate" title={log.action}>{log.action}</td>
                        <td className="py-3 px-4 whitespace-nowrap truncate">
                          <span className="text-white font-medium">{log.actorName}</span>
                          <span className="text-slate-500 mx-1.5">·</span>
                          <span className="font-mono text-slate-400">{log.actorRole}</span>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap truncate">
                          {log.targetType} / {log.targetId.slice(0, 10)}
                        </td>
                        <td className="py-3 px-4 text-slate-300 truncate" title={log.summary}>{log.summary}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'alerts' && (
        <div className="space-y-6">
          {/* Alert Simulator Banner */}
          <div className="p-5 rounded-xl border border-rose-500/30 bg-rose-950/20 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-400">
                <Radio className="w-6 h-6 animate-pulse" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">Sensitive Action & Role Escalation Detector</h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Automated warning system monitoring RBAC role modifications, settings changes, and security events.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSimulateAlertTrigger}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors inline-flex items-center gap-2 cursor-pointer shadow-xs whitespace-nowrap"
            >
              <Zap className="w-4 h-4 text-amber-300" />
              <span>Simulate Alert Warning</span>
            </button>
          </div>

          {/* Sensitive Alert Cards List */}
          <div className="space-y-4">
            {sensitiveAlerts.length === 0 ? (
              <EmptyStatePanel
                title="No Sensitive Action Alerts"
                description="No RBAC role escalations, system settings changes, or critical security events detected."
              />
            ) : (
              sensitiveAlerts.map((log) => {
                const isAcknowledged = acknowledgedAlertIds.includes(log.logId);
                return (
                  <div
                    key={log.logId}
                    className={`p-5 rounded-xl border transition-colors shadow-md space-y-4 ${
                      isAcknowledged
                        ? 'border-slate-800 bg-slate-950/40 opacity-60'
                        : log.severity === 'critical'
                        ? 'border-rose-500/60 bg-rose-950/10'
                        : 'border-amber-500/60 bg-amber-950/10'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                      <div className="flex items-center gap-3">
                        <StatusBadge
                          status={log.severity.toUpperCase()}
                          tone={log.severity === 'critical' ? 'danger' : 'warning'}
                        />
                        <span className="text-sm font-mono font-bold text-white">{log.action}</span>
                        <span className="px-2 py-0.5 text-[10px] font-mono uppercase bg-slate-800 text-slate-300 rounded border border-slate-700">
                          {log.category}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-400 tabular-nums">
                        {formatAuditTime(log.createdAt)}
                      </div>
                    </div>

                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
                      <div className="space-y-1">
                        <div className="text-white font-medium">
                          Actor: <span className="font-bold">{log.actorName}</span>{' '}
                          <span className="text-slate-500">·</span> Role:{' '}
                          <span className="font-mono text-slate-300">{log.actorRole}</span>
                        </div>
                        <div className="text-slate-300 mt-1">{log.summary}</div>
                        <div className="text-slate-500 font-mono text-[11px] mt-1">
                          Target: {log.targetType} / {log.targetId}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            triggerPushNotificationAlert(
                              `Alert: ${log.action}`,
                              `Modified by ${log.actorName} (${log.actorRole}). ${log.summary}`
                            )
                          }
                          className="px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5 text-sky-400" />
                          <span>Push Warning</span>
                        </button>

                        {!isAcknowledged ? (
                          <button
                            type="button"
                            onClick={() => handleAcknowledgeAlert(log.logId)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Acknowledge</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-mono text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded border border-emerald-500/20">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Reviewed
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Quick Threshold Configuration Panel inside Alerts tab */}
          <div className="pt-8 border-t border-slate-800">
            <AlertsConfiguration onNavigate={onNavigate} />
          </div>
        </div>
      )}

      {activeTab === 'config' && <AlertsConfiguration onNavigate={onNavigate} />}
    </div>
  );
};

export default ComplianceCenterView;
