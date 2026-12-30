/**
 * @vitest-environment happy-dom
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import React from 'react';
import { GlobalErrorBoundary } from '../components/GlobalErrorBoundary';
import { OfflineGame } from '../components/OfflineGame';

describe('Production Stability: GlobalErrorBoundary & OfflineGame', () => {
  const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

  const setNavigatorOnline = (online: boolean) => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      get: () => online,
    });
  };

  beforeEach(() => {
    setNavigatorOnline(true);
  });

  afterEach(() => {
    if (originalOnLineDescriptor) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLineDescriptor);
    }
    vi.restoreAllMocks();
  });

  describe('1. GlobalErrorBoundary', () => {
    it('catches uncaught child errors and renders recovery UI instead of blank screen', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const CrashingChild: React.FC = () => {
        throw new Error('Simulated fatal render error');
      };

      render(
        React.createElement(
          GlobalErrorBoundary,
          null,
          React.createElement(CrashingChild)
        )
      );

      expect(screen.getByText('Something went wrong')).toBeTruthy();
      expect(screen.getByText('Simulated fatal render error')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Try Again' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Reload App' })).toBeTruthy();
      expect(consoleErrorSpy).toHaveBeenCalled();
    });
  });

  describe('2. OfflineGame (NEXVORA: Cash Flow Catcher)', () => {
    it('does not render when navigator.onLine is true', () => {
      setNavigatorOnline(true);
      const { container } = render(React.createElement(OfflineGame));
      expect(container.firstChild).toBeNull();
    });

    it('renders on offline event, allows Skip Game dismissal, and hides on online event', () => {
      setNavigatorOnline(true);
      render(React.createElement(OfflineGame));
      expect(screen.queryByText(/Cash Flow Catcher/i)).toBeNull();

      // Transition offline
      act(() => {
        setNavigatorOnline(false);
        window.dispatchEvent(new Event('offline'));
      });

      expect(screen.getByRole('heading', { name: /NEXVORA: CASH FLOW CATCHER/i })).toBeTruthy();
      const skipBtn = screen.getByRole('button', { name: /Skip Game/i });
      expect(skipBtn).toBeTruthy();

      // Skip Game dismisses overlay
      fireEvent.click(skipBtn);
      expect(screen.queryByRole('heading', { name: /NEXVORA: CASH FLOW CATCHER/i })).toBeNull();

      // Going offline again brings it back unless skipped
      act(() => {
        window.dispatchEvent(new Event('offline'));
      });
      expect(screen.getByRole('heading', { name: /NEXVORA: CASH FLOW CATCHER/i })).toBeTruthy();

      // Online event hides it automatically
      act(() => {
        setNavigatorOnline(true);
        window.dispatchEvent(new Event('online'));
      });
      expect(screen.queryByRole('heading', { name: /NEXVORA: CASH FLOW CATCHER/i })).toBeNull();
    });
  });
});
