/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import { Cpu, ShieldAlert, CheckCircle2, Zap } from 'lucide-react';
import { useTenant } from '../context/TenantContext';

export const RateLimitsMonitor: React.FC = () => {
  const { records } = useTenant();

  const usageData = useMemo(() => {
    const trend = [
      { time: '00:00', tokens: 1200 },
      { time: '04:00', tokens: 800 },
      { time: '08:00', tokens: 4500 },
      { time: '12:00', tokens: 12400 },
      { time: '16:00', tokens: 18900 },
      { time: '20:00', tokens: 24300 },
      { time: '24:00', tokens: 28450 },
    ];
    return trend;
  }, [records]);

  const dailyLimit = 50000;
  const tokensUsed = 28450;
  const tokensRemaining = dailyLimit - tokensUsed;
  const pctUsed = Math.round((tokensUsed / dailyLimit) * 100);

  return (
    <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 shadow-lg space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Centralized AI Rate Limits & Quota Monitor</h3>
            <p className="text-xs text-slate-400">
              Workspace token consumption governor · Daily limit: {dailyLimit.toLocaleString()} tokens
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 rounded-full">
            <CheckCircle2 className="w-3.5 h-3.5" /> Quota Normal
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono">
        <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider truncate">Tokens Consumed (Today)</div>
          <div className="text-xl font-bold text-white mt-1 truncate">{tokensUsed.toLocaleString()}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">{pctUsed}% of daily quota</div>
        </div>
        <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider truncate">Remaining Quota</div>
          <div className="text-xl font-bold text-emerald-400 mt-1 truncate">{tokensRemaining.toLocaleString()}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">Available for AI reasoning</div>
        </div>
        <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider truncate">Gateway Enforcement</div>
          <div className="text-xl font-bold text-sky-400 mt-1 truncate">Strict (50k Max)</div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">Automated safety cutoff</div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono text-slate-400">
          <span>24-Hour Token Consumption Trend</span>
          <span>Peak: 28,450 / 50,000</span>
        </div>
        <div className="w-full h-44 bg-slate-950 rounded-lg p-3 border border-slate-800">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={usageData} margin={{ top: 10, right: 10, bottom: 0, left: -20 }}>
              <defs>
                <linearGradient id="rateLimitGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="time" stroke="#64748b" fontSize={10} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
              <Tooltip
                contentStyle={{ backgroundColor: '#020617', borderColor: '#1e293b', borderRadius: '8px', color: '#fff', fontSize: '11px' }}
              />
              <Area
                type="monotone"
                dataKey="tokens"
                name="Tokens Used"
                stroke="#6366f1"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#rateLimitGradient)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
