import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  HelpCircle,
  Keyboard,
  LifeBuoy,
  MessageSquare,
  Sparkles,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import type { NavigationSectionId } from '../types/domain';

interface HelpSupportFabProps {
  onNavigate: (section: NavigationSectionId) => void;
  onOpenOfflineGame?: () => void;
}

export const HelpSupportFab: React.FC<HelpSupportFabProps> = ({ onNavigate, onOpenOfflineGame }) => {
  const { activeWorkspace } = useTenant();
  const [open, setOpen] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const entitlements = getPlanEntitlements(
    activeWorkspace?.planId || 'trial_20',
    activeWorkspace?.subscriptionStatus
  );

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open]);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText('build.official.daas@gmail.com');
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // Clipboard blocked in sandboxed iframe; fallback silent
    }
  };

  const navigateAndClose = (section: NavigationSectionId) => {
    onNavigate(section);
    setOpen(false);
  };

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="NEXVORA Quick Guide and Support"
          className="w-[calc(100vw-2.5rem)] sm:w-96 max-h-[75vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#0f1623] text-slate-900 dark:text-slate-100 shadow-2xl p-4 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <LifeBuoy className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  NEXVORA Help & Quick Guide
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Shortcuts, workflows, and workspace support
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close help drawer"
              className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Quick Start Tips */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
              <span>Daily Workflow Guide</span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-white">
                  1. One-Click Creation from Dashboard
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  Use the Quick Actions row on the Executive Dashboard to create GST invoices, add customers, or add products immediately.
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-white">
                  2. Ask NEXVORA AI About Live Numbers
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  Open BI Reports & AI Assistant to run instant profit, top-SKU, and expense reduction audits against your tenant ledger.
                </p>
              </div>
            </div>
          </div>

          {/* Keyboard Shortcuts */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Keyboard className="w-3.5 h-3.5 text-sky-500" />
              <span>Keyboard Shortcuts</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded-md bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">Quick Search</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">
                  ⌘K
                </kbd>
              </div>
              <div className="p-2 rounded-md bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">Close Modal</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">
                  Esc
                </kbd>
              </div>
            </div>
          </div>

          {/* Quick Jump Support Actions */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => navigateAndClose('reports_ai')}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ask AI Assistant</span>
            </button>
            <button
              type="button"
              onClick={() => navigateAndClose('documents_helpdesk')}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Helpdesk SLA</span>
            </button>
          </div>

          {onOpenOfflineGame && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenOfflineGame();
              }}
              className="w-full py-2 px-3 rounded-lg text-xs font-mono font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <span>🎮 Test Offline Mini-Game ("Cash Flow Catcher")</span>
            </button>
          )}

          {/* Direct Email */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs gap-2">
            <div className="min-w-0">
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                {entitlements.supportTierLabel}
              </span>
              <strong className="text-slate-800 dark:text-slate-200 font-mono text-[11px]">
                build.official.daas@gmail.com
              </strong>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyEmail()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium cursor-pointer"
            >
              {copiedEmail ? (
                <>
                  <Check className="w-3 h-3 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="Open Help and Quick Guide"
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-lg shadow-emerald-950/30 border border-emerald-400/40 cursor-pointer transition-transform hover:scale-105"
      >
        {open ? <X className="w-4 h-4" /> : <HelpCircle className="w-4 h-4" />}
        <span>{open ? 'Close' : 'Help'}</span>
      </button>
    </div>
  );
};
