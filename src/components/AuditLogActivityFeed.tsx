/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { Users, Activity } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import type { AuditLog } from '../types/domain';

export interface AuditLogActivityFeedProps {
  auditLogs: AuditLog[];
  className?: string;
}

function formatAuditTime(val: unknown): string {
  if (!val) return new Date().toISOString().slice(0, 10);
  if (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
  }
  if (typeof val === 'string') {
    return val.slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export const AuditLogActivityFeed: React.FC<AuditLogActivityFeedProps> = ({
  auditLogs,
  className = '',
}) => {
  const { chartData, totalLogsIn30Days, roleCounts } = useMemo(() => {
    const now = new Date();
    const daysMap: Record<
      string,
      {
        date: string;
        displayDate: string;
        owner: number;
        admin: number;
        manager: number;
        staff: number;
        viewer: number;
      }
    > = {};

    // Generate last 30 consecutive days
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const isoDate = d.toISOString().slice(0, 10);
      const displayDate = d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });

      daysMap[isoDate] = {
        date: isoDate,
        displayDate,
        owner: 0,
        admin: 0,
        manager: 0,
        staff: 0,
        viewer: 0,
      };
    }

    const roleTotals = {
      owner: 0,
      admin: 0,
      manager: 0,
      staff: 0,
      viewer: 0,
    };

    let countInWindow = 0;

    for (const log of auditLogs) {
      const logDateIso = formatAuditTime(log.createdAt);
      const rawRole = (log.actorRole || 'viewer').toLowerCase();
      const role: keyof typeof roleTotals =
        rawRole === 'owner' ||
        rawRole === 'admin' ||
        rawRole === 'manager' ||
        rawRole === 'staff'
          ? rawRole
          : 'viewer';

      if (daysMap[logDateIso]) {
        daysMap[logDateIso][role] += 1;
        roleTotals[role] += 1;
        countInWindow += 1;
      } else if (Object.keys(daysMap).length > 0) {
        const firstKey = Object.keys(daysMap)[0];
        if (logDateIso < firstKey) {
          daysMap[firstKey][role] += 1;
          roleTotals[role] += 1;
          countInWindow += 1;
        }
      }
    }

    return {
      chartData: Object.values(daysMap),
      totalLogsIn30Days: countInWindow,
      roleCounts: roleTotals,
    };
  }, [auditLogs]);

  return (
    <div
      className={`p-6 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-4 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 pb-3 gap-2">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              30-Day Audit Activity Feed by User Role
            </h3>
            <p className="text-[11px] text-slate-400">
              Activity frequency categorized across user roles (Past 30 Days)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-300 bg-slate-950 px-2.5 py-1 rounded-md border border-slate-800">
            <Activity className="w-3.5 h-3.5 text-indigo-400" />
            <span className="text-indigo-400 font-bold">{totalLogsIn30Days}</span> Events
          </span>
        </div>
      </div>

      {/* Role Distribution Pill Badges */}
      <div className="flex flex-wrap items-center gap-2 pt-1 overflow-hidden">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-mono text-emerald-400 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span>
          <span className="truncate">Owner: {roleCounts.owner}</span>
        </div>
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-[10px] font-mono text-indigo-400 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0"></span>
          <span className="truncate">Admin: {roleCounts.admin}</span>
        </div>
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-cyan-500/10 border border-cyan-500/20 text-[10px] font-mono text-cyan-400 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0"></span>
          <span className="truncate">Mgr: {roleCounts.manager}</span>
        </div>
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/20 text-[10px] font-mono text-amber-400 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"></span>
          <span className="truncate">Staff: {roleCounts.staff}</span>
        </div>
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-purple-500/10 border border-purple-500/20 text-[10px] font-mono text-purple-400 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-purple-400 shrink-0"></span>
          <span className="truncate">View: {roleCounts.viewer}</span>
        </div>
      </div>

      <div className="w-full h-64 pt-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 10, right: 10, bottom: 20, left: -20 }}>
            <XAxis dataKey="displayDate" stroke="#64748b" fontSize={11} tickLine={false} />
            <YAxis stroke="#64748b" fontSize={11} tickLine={false} allowDecimals={false} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#020617',
                borderColor: '#1e293b',
                borderRadius: '8px',
                color: '#fff',
                fontSize: '11px',
                boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
            <Bar dataKey="owner" name="Owner" fill="#10b981" stackId="roleStack" />
            <Bar dataKey="admin" name="Admin" fill="#6366f1" stackId="roleStack" />
            <Bar dataKey="manager" name="Manager" fill="#06b6d4" stackId="roleStack" />
            <Bar dataKey="staff" name="Staff" fill="#f59e0b" stackId="roleStack" />
            <Bar
              dataKey="viewer"
              name="Viewer"
              fill="#8b5cf6"
              stackId="roleStack"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default AuditLogActivityFeed;
