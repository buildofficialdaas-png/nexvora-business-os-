import React, { Component, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ViewErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[ViewErrorBoundary] Uncaught view error:', error, errorInfo);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.children !== this.props.children) {
      this.setState({ hasError: false, error: null });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  handleHardReload = () => {
    try {
      if (typeof window !== 'undefined') {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then((regs) => {
            regs.forEach((r) => r.unregister());
          });
        }
        if ('caches' in window) {
          caches.keys().then((names) => {
            names.forEach((n) => caches.delete(n));
          });
        }
        const cleanUrl = window.location.origin + window.location.pathname;
        window.location.replace(cleanUrl + '?t=' + Date.now());
      }
    } catch {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 max-w-2xl mx-auto my-12 bg-slate-900/90 border border-rose-500/40 rounded-2xl shadow-2xl text-center space-y-4">
          <div className="inline-flex p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-white">
              {this.props.fallbackTitle || 'Module Render Error'}
            </h3>
            <p className="text-xs text-slate-400">
              An unexpected error occurred while rendering this module view. The rest of your NEXVORA ERP workspace remains safe and fully functional.
            </p>
          </div>
          {this.state.error && (
            <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg text-left font-mono text-[11px] text-rose-300 overflow-x-auto max-h-32">
              {this.state.error.message}
            </div>
          )}
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-4 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-lg inline-flex items-center gap-2 cursor-pointer transition-colors border border-slate-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Module</span>
            </button>
            <button
              type="button"
              onClick={this.handleHardReload}
              className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload Workspace Session</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
