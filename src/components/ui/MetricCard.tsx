/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ResponsiveContainer, AreaChart, Area, Tooltip } from 'recharts';
import { TrendingUp, TrendingDown, ArrowUpRight } from 'lucide-react';

interface MetricCardProps {
  title: string;
  value: string | number;
  change?: string | number;
  isPositive?: boolean;
  data: { value: number; label?: string }[];
  color?: string;
  icon?: React.ComponentType<{ className?: string }>;
  onClick?: () => void;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  change,
  isPositive = true,
  data,
  color = '#10b981',
  icon: Icon,
  onClick,
}) => {
  const gradientId = `colorGradient-${title.replace(/\s+/g, '-')}`;

  return (
    <div
      onClick={onClick}
      className={`p-5 rounded-xl border border-slate-800/80 bg-slate-900/60 shadow-lg space-y-4 transition-all flex flex-col justify-between ${
        onClick ? 'cursor-pointer hover:border-emerald-500/50 hover:bg-slate-900/90 group' : 'hover:border-slate-700'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-mono text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
          {title}
          {onClick && <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-emerald-400 transition-colors" />}
        </span>
        {Icon && (
          <div className="w-8 h-8 rounded-lg bg-slate-800/80 border border-slate-700/50 flex items-center justify-center text-slate-300">
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>

      <div className="flex items-baseline justify-between gap-4 min-w-0">
        <div className="space-y-1 min-w-0 overflow-hidden">
          <div className={`font-bold font-mono tracking-tight text-white truncate ${
            String(value).length > 12 ? 'text-xl' : String(value).length > 8 ? 'text-2xl' : 'text-3xl'
          }`}>{value}</div>
          {change !== undefined && (
            <div className="flex items-center gap-1.5 text-xs font-mono whitespace-nowrap">
              {isPositive ? (
                <span className="inline-flex items-center gap-0.5 text-emerald-400 font-semibold">
                  <TrendingUp className="w-3.5 h-3.5" /> +{change}%
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 text-rose-400 font-semibold">
                  <TrendingDown className="w-3.5 h-3.5" /> {change}%
                </span>
              )}
              <span className="text-slate-500">vs last month</span>
            </div>
          )}
        </div>

        {/* Historical Trend AreaChart Sparkline */}
        <div className="w-32 h-14 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.4} />
                  <stop offset="95%" stopColor={color} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    return (
                      <div className="bg-slate-950 border border-slate-800 p-1.5 rounded text-[10px] font-mono text-white shadow-md">
                        <div>{payload[0].payload.label || 'Trend'}: {payload[0].value}</div>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={color}
                strokeWidth={2}
                fillOpacity={1}
                fill={`url(#${gradientId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
