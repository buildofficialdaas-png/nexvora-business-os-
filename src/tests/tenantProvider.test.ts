/**
 * @vitest-environment happy-dom
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import React from 'react';
import type { User } from 'firebase/auth';
import { computeReadOnlyLock, hasPermission } from '../security/primitives';
import type { Workspace } from '../types/domain';

const mockAuthState = {
  currentUser: null as User | null,
};

vi.mock('firebase/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/auth')>();
  return {
    ...actual,
    getRedirectResult: vi.fn(async () => null),
    onAuthStateChanged: vi.fn((_auth: unknown, callback: (user: User | null) => void) => {
      queueMicrotask(() => callback(mockAuthState.currentUser));
      return () => {};
    }),
    signInWithEmailAndPassword: vi.fn(async () => {
      throw Object.assign(new Error('Invalid credentials'), { code: 'auth/invalid-credential' });
    }),
    signOut: vi.fn(async () => {
      mockAuthState.currentUser = null;
    }),
  };
});

import { TenantProvider, useTenant } from '../context/TenantContext';

function createMockFirebaseUser(overrides?: Partial<User>): User {
  const uid = overrides?.uid || 'usr_test_owner_123';
  const email = overrides?.email || 'owner@nexvora.local';
  return {
    uid,
    email,
    displayName: overrides?.displayName || 'Default Test Owner',
    emailVerified: true,
    isAnonymous: false,
    metadata: { creationTime: new Date().toISOString(), lastSignInTime: new Date().toISOString() },
    providerData: [
      {
        uid,
        displayName: 'Default Test Owner',
        email,
        phoneNumber: null,
        photoURL: null,
        providerId: 'password',
      },
    ],
    refreshToken: 'mock-refresh',
    tenantId: null,
    phoneNumber: null,
    photoURL: null,
    providerId: 'password',
    delete: async () => {},
    getIdToken: async () => `firebase-test-token-${uid}`,
    getIdTokenResult: async () => ({
      authTime: new Date().toISOString(),
      claims: { user_id: uid },
      expirationTime: new Date(Date.now() + 3600000).toISOString(),
      issuedAtTime: new Date().toISOString(),
      signInProvider: 'password',
      signInSecondFactor: null,
      token: `firebase-test-token-${uid}`,
    }),
    reload: async () => {},
    toJSON: () => ({ uid, email }),
    ...overrides,
  };
}

// Wrapper component for renderHook
const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  React.createElement(TenantProvider, null, children)
);

describe('TenantProvider Context Suite (Vitest & Testing Library)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockAuthState.currentUser = createMockFirebaseUser();

    const mockWs1: Workspace = {
      workspaceId: 'ws_test_001',
      name: 'Primary HQ',
      slug: 'primary-hq',
      tagline: 'Main Enterprise HQ',
      currency: 'USD',
      timezone: 'UTC',
      taxId: 'TAX123',
      contactEmail: 'contact@acme.com',
      contactPhone: '+1-555-0100',
      address: '100 Tech Way',
      planId: 'yuktara_annual_2889',
      monthlyPriceInr: 9999,
      trialDays: 14,
      trialStartsAtMs: Date.now() - 86400000,
      trialEndsAtMs: Date.now() + 86400000 * 13,
      currentPeriodEndsAtMs: Date.now() + 86400000 * 30,
      readOnlyMode: false,
      ownerId: 'usr_test_owner_123',
      businessType: 'technology',
      subscriptionStatus: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const mockWs2: Workspace = {
      ...mockWs1,
      workspaceId: 'ws_test_002',
      name: 'Secondary Ops',
      slug: 'secondary-ops',
      trialStartsAtMs: Date.now() - 86400000,
      trialEndsAtMs: Date.now() + 86400000 * 13,
    };

    localStorage.setItem('nexvora_fs_doc:workspaces/ws_test_001', JSON.stringify(mockWs1));
    localStorage.setItem('nexvora_fs_doc:workspaces/ws_test_002', JSON.stringify(mockWs2));
  });

  describe('1. Strict Firebase Auth Session Hydration & No Dummy Bypass', () => {
    it('does NOT auto-login via localStorage when Firebase Auth reports unauthenticated', async () => {
      mockAuthState.currentUser = null;
      localStorage.setItem('nexvora_active_auth_user', JSON.stringify({ uid: 'fake_bypass' }));

      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.authReady).toBe(true);
      });

      expect(result.current.user).toBeNull();
      expect(result.current.workspaces).toHaveLength(0);
    });

    it('hydrates authenticated Firebase user cleanly and provides real token getters', async () => {
      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.authReady).toBe(true);
        expect(result.current.user).not.toBeNull();
      });

      expect(result.current.user?.uid).toBe('usr_test_owner_123');
      expect(result.current.user?.email).toBe('owner@nexvora.local');
      expect(result.current.user?.emailVerified).toBe(true);

      const token = await result.current.user!.getIdToken();
      expect(typeof token).toBe('string');
      expect(token.length).toBeGreaterThan(0);
    });

    it('rejects wrong email/password credentials without falling back to a logged-in state', async () => {
      mockAuthState.currentUser = null;
      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.authReady).toBe(true);
      });

      await expect(
        result.current.signInWithEmail('wrong@example.com', 'WrongPassword123')
      ).rejects.toThrow();

      expect(result.current.user).toBeNull();
    });
  });

  describe('2. Workspace Switching & Multi-Tenant Data Isolation', () => {
    it('initializes with default active workspace and workspace roster', async () => {
      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.workspaces.length).toBeGreaterThan(0);
      });
      expect(result.current.activeWorkspace).toBeDefined();
      expect(result.current.activeWorkspace?.workspaceId).toBe(result.current.workspaces[0].workspaceId);
    });

    it('switches active workspace when selectWorkspace is called', async () => {
      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.activeWorkspace).not.toBeNull();
      });

      const initialWsId = result.current.activeWorkspace?.workspaceId;
      const secondWs = result.current.workspaces.find((w) => w.workspaceId !== initialWsId);

      if (secondWs) {
        await act(async () => {
          await result.current.selectWorkspace(secondWs.workspaceId);
        });

        expect(result.current.activeWorkspace?.workspaceId).toBe(secondWs.workspaceId);
        expect(result.current.activeWorkspace?.name).toBe(secondWs.name);
      }
    });

    it('maintains isolated security context scoped to active workspace ID', async () => {
      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.securityContext).not.toBeNull();
      });

      const secCtx = result.current.securityContext;
      expect(secCtx).toBeDefined();
      if (secCtx && result.current.activeWorkspace) {
        expect(secCtx.workspaceId).toBe(result.current.activeWorkspace.workspaceId);
        expect(secCtx.ownerId).toBe(result.current.activeWorkspace.ownerId);
      }
    });
  });

  describe('3. RBAC-Scoped State Updates & Simulation Overrides', () => {
    it('computes effective role for workspace owner strictly as "owner" and keeps isPlatformOwner false for non-founders', async () => {
      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.activeWorkspace).not.toBeNull();
      });

      expect(result.current.effectiveRole).toBe('owner');
      expect(result.current.isPlatformOwner).toBe(false);
    });

    it('allows testing role perspective via role simulation overrides', async () => {
      const { result } = renderHook(() => useTenant(), { wrapper });

      await waitFor(() => {
        expect(result.current.activeWorkspace).not.toBeNull();
      });

      // Override role perspective to 'viewer'
      act(() => {
        result.current.setRoleSimulationOverride('viewer');
      });

      expect(result.current.effectiveRole).toBe('viewer');
      expect(result.current.securityContext?.actorRole).toBe('viewer');

      // Override role perspective to 'admin'
      act(() => {
        result.current.setRoleSimulationOverride('admin');
      });

      expect(result.current.effectiveRole).toBe('admin');
      expect(result.current.securityContext?.actorRole).toBe('admin');

      // Reset role simulation override
      act(() => {
        result.current.setRoleSimulationOverride(null);
      });

      expect(result.current.effectiveRole).toBe('owner');
    });

    it('enforces permission restrictions based on effective role', () => {
      const ownerCanWrite = hasPermission('owner', 'module:write');
      const viewerCanWrite = hasPermission('viewer', 'module:write');

      expect(ownerCanWrite).toBe(true);
      expect(viewerCanWrite).toBe(false);
    });

    it('dispatches and dismisses notification alerts correctly', () => {
      const { result } = renderHook(() => useTenant(), { wrapper });

      act(() => {
        result.current.notify('info', 'Test Notification', 'Context test alert message');
      });

      expect(result.current.notification).toBeDefined();
      expect(result.current.notification?.title).toBe('Test Notification');
      expect(result.current.notification?.type).toBe('info');

      act(() => {
        result.current.dismissNotification();
      });

      expect(result.current.notification).toBeNull();
    });
  });

  describe('4. Read-Only Lock & Trial Expiry Protections', () => {
    it('correctly evaluates computeReadOnlyLock for trial and expired states', () => {
      const nowMs = Date.now();

      // Active trial before expiry date
      const activeLock = computeReadOnlyLock('trial', nowMs + 86400000, nowMs);
      expect(activeLock).toBe(false);

      // Expired trial past end date
      const expiredTrialLock = computeReadOnlyLock('trial', nowMs - 86400000, nowMs);
      expect(expiredTrialLock).toBe(true);

      // Explicitly cancelled or expired subscription status
      expect(computeReadOnlyLock('expired', nowMs + 86400000, nowMs)).toBe(true);
      expect(computeReadOnlyLock('cancelled', nowMs + 86400000, nowMs)).toBe(true);
    });
  });
});
