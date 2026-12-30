/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';

interface NexvoraLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'full' | 'mark' | 'seal' | 'icon';
  themeAccent?: string;
  className?: string;
  subtitle?: string;
  brandTextColor?: string;
}

export const NexvoraLogo: React.FC<NexvoraLogoProps> = ({
  size = 'md',
  variant = 'full',
  themeAccent = '#10b981',
  className = '',
  subtitle,
  brandTextColor,
}) => {
  const [imgError, setImgError] = useState(false);

  const iconSizes = {
    sm: 'w-6 h-6',
    md: 'w-8 h-8',
    lg: 'w-10 h-10',
    xl: 'w-14 h-14',
  };

  const textSizes = {
    sm: 'text-sm font-bold tracking-wider',
    md: 'text-base font-bold tracking-wider',
    lg: 'text-xl font-extrabold tracking-wider',
    xl: 'text-2xl font-extrabold tracking-widest',
  };

  // Upward-Trending 'N' Growth Arrow Vector (Matches the user's uploaded logo)
  const renderMark = () => {
    if (!imgError) {
      return (
        <img
          src="/assets/aistudio/Screenshot__401__7576e485.png"
          alt="NEXVORA Logo"
          onError={() => setImgError(true)}
          className={`${iconSizes[size]} object-contain shrink-0 transition-transform hover:scale-105 rounded-md`}
        />
      );
    }

    return (
      <svg
        viewBox="0 0 200 200"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconSizes[size]} shrink-0 transition-transform hover:scale-105`}
      >
        <defs>
          <linearGradient id="nexvoraDarkSlate" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
          <linearGradient id="nexvoraGrowthGreen" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#059669" />
            <stop offset="50%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
        {/* Slanted Dark Left Stem */}
        <path
          d="M 30 160 L 75 50 C 85 30 115 35 125 55 L 90 160 Z"
          fill="url(#nexvoraDarkSlate)"
        />
        {/* Curved Emerald Green Arrow Right Stem */}
        <path
          d="M 90 160 C 110 180 135 160 145 130 L 170 55 L 140 70 L 175 30 L 190 75 L 170 55 Z"
          fill="url(#nexvoraGrowthGreen)"
        />
      </svg>
    );
  };

  if (variant === 'mark' || variant === 'icon') {
    return <div className={`inline-flex items-center ${className}`}>{renderMark()}</div>;
  }

  if (variant === 'seal') {
    return (
      <div className={`inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 ${className}`}>
        {renderMark()}
        <div className="flex flex-col">
          <span className="font-brand font-bold text-xs tracking-wider text-slate-900 dark:text-white">NEXVORA</span>
          <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400">CERTIFIED SECURE</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      {renderMark()}
      <div className="flex flex-col">
        <div className="flex items-center gap-2">
          <span
            className={`font-brand ${textSizes[size]} text-slate-900 dark:text-white tracking-wider font-display`}
            style={brandTextColor ? { color: brandTextColor } : undefined}
          >
            NEXVORA
          </span>
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
            V1
          </span>
        </div>
        {subtitle && (
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tracking-wide">{subtitle}</span>
        )}
      </div>
    </div>
  );
};

