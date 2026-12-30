import React from 'react';

export const AppFooter: React.FC = () => {
  return (
    <footer className="w-full border-t border-slate-200 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#080c15] px-6 py-6 mt-auto">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-500">
        <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4">
          <span>NEXVORA ERP © {new Date().getFullYear()} NEXVORA Technologies. All rights reserved.</span>
          <span className="hidden sm:inline">|</span>
          <span className="font-mono">V1.0.0</span>
        </div>
        <div className="flex items-center gap-4">
          <a href="/terms" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">Terms of Service</a>
          <a href="/privacy" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">Privacy Policy</a>
        </div>
      </div>
    </footer>
  );
};
