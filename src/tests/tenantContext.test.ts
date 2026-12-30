/**
 * @vitest-environment happy-dom
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useTenant } from '../context/TenantContext';
import { computeReadOnlyLock } from '../security/primitives';
import type { User } from 'firebase/auth';
import type {
  TenantSecurityContext,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../types/domain';

function createTestFirebaseUser(params: {
  uid: string;
  email: string;
  displayName: string;
  providerId: string;
}): User {
  return {
    uid: params.uid,
    email: params.email,
    displayName: params.displayName,
    emailVerified: true,
    isAnonymous: false,
    metadata: { creationTime: new Date().toISOString(), lastSignInTime: new Date().toISOString() },
    providerData: [
      {
        uid: params.uid,
        displayName: params.displayName,
        email: params.email,
        phoneNumber: null,
        photoURL: null,
        providerId: params.providerId,
      },
    ],
    refreshToken: 'test-refresh-token',
    tenantId: null,
    phoneNumber: null,
    photoURL: null,
    providerId: params.providerId,
    delete: async () => {},
    getIdToken: async () => `test-id-token-${params.uid}`,
    getIdTokenResult: async () => ({
      authTime: new Date().toISOString(),
      claims: { user_id: params.uid },
      expirationTime: new Date(Date.now() + 3600 * 1000).toISOString(),
      issuedAtTime: new Date().toISOString(),
      signInProvider: params.providerId,
      signInSecondFactor: null,
      token: `test-id-token-${params.uid}`,
    }),
    reload: async () => {},
    toJSON: () => ({ uid: params.uid, email: params.email }),
  };
}

describe('TenantContext Domain & Security Regression Suite', () => {
  describe('1. Firebase User Fixture Contract', () => {
    it('constructs a compliant Firebase User object with specified credentials', async () => {
      const user = createTestFirebaseUser({
        uid: 'usr_test_101',
        email: 'test.operator@nexvora.local',
        displayName: 'Priya Sharma',
        providerId: 'password',
      });

      assert.equal(user.uid, 'usr_test_101');
      assert.equal(user.email, 'test.operator@nexvora.local');
      assert.equal(user.displayName, 'Priya Sharma');
      assert.equal(user.emailVerified, true);
      assert.equal(user.isAnonymous, false);

      assert.ok(Array.isArray(user.providerData));
      assert.equal(user.providerData.length, 1);
      assert.equal(user.providerData[0].providerId, 'password');
    });

    it('provides functional token getters (getIdToken and getIdTokenResult)', async () => {
      const user = createTestFirebaseUser({
        uid: 'usr_token_test_202',
        email: 'token.user@nexvora.local',
        displayName: 'Token User',
        providerId: 'google.com',
      });

      const token = await user.getIdToken();
      assert.equal(typeof token, 'string');
      assert.ok(token.length > 0);

      const tokenResult = await user.getIdTokenResult();
      assert.ok(tokenResult);
      assert.equal(typeof tokenResult.token, 'string');
      assert.equal(tokenResult.signInProvider, 'google.com');
    });
  });

  describe('2. useTenant() Hook Context Guard', () => {
    it('throws descriptive error when called outside of TenantProvider', () => {
      const TestConsumer: React.FC = () => {
        useTenant();
        return React.createElement('div', null, 'Consumer');
      };

      assert.throws(
        () => {
          renderToStaticMarkup(React.createElement(TestConsumer));
        },
        (err: any) => {
          assert.ok(err instanceof Error);
          assert.equal(err.message, 'useTenant must be used within a TenantProvider');
          return true;
        }
      );
    });
  });

  describe('3. Effective Role Determination Logic', () => {
    /**
     * Mirrors the deterministic role resolution algorithm defined in TenantContext:
     * - If activeWorkspace.ownerId === user.uid, role is strictly 'owner'.
     * - Else looks up matching member in members array where member.userId === user.uid and status === 'active'.
     * - Inactive members or non-members default safely to 'viewer'.
     * - Null user or activeWorkspace defaults to 'viewer'.
     */
    function resolveEffectiveRole(
      userUid: string | null | undefined,
      activeWorkspace: Workspace | null | undefined,
      members: WorkspaceMember[]
    ): WorkspaceRole {
      if (!userUid || !activeWorkspace) {
        return 'viewer';
      }
      const isTrueOwner = activeWorkspace.ownerId === userUid;
      if (isTrueOwner) {
        return 'owner';
      }
      const matchingMember = members.find(
        (m) => m.userId === userUid && m.status === 'active'
      );
      return matchingMember?.role ?? 'viewer';
    }

    const mockWorkspace: Workspace = {
      workspaceId: 'ws_role_test_01',
      ownerId: 'usr_founder_primary',
      name: 'Acme Technologies',
      slug: 'acme-tech',
      businessType: 'technology',
      tagline: 'Leading Tech OS',
      taxId: '27AABCU9603R1ZM',
      contactEmail: 'contact@acme.com',
      contactPhone: '+91 9876543210',
      address: 'Mumbai, India',
      planId: 'yuktara_monthly_289',
      subscriptionStatus: 'active',
      monthlyPriceInr: 289,
      trialDays: 20,
      trialStartsAtMs: Date.now() - 86400000,
      trialEndsAtMs: Date.now() + 19 * 86400000,
      currentPeriodEndsAtMs: Date.now() + 29 * 86400000,
      readOnlyMode: false,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const mockMembers: WorkspaceMember[] = [
      {
        memberId: 'mem_01',
        workspaceId: mockWorkspace.workspaceId,
        ownerId: mockWorkspace.ownerId,
        userId: 'usr_admin_01',
        email: 'admin@acme.com',
        displayName: 'Admin User',
        role: 'admin',
        department: 'Engineering',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        memberId: 'mem_02',
        workspaceId: mockWorkspace.workspaceId,
        ownerId: mockWorkspace.ownerId,
        userId: 'usr_manager_02',
        email: 'manager@acme.com',
        displayName: 'Manager User',
        role: 'manager',
        department: 'Operations',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        memberId: 'mem_03',
        workspaceId: mockWorkspace.workspaceId,
        ownerId: mockWorkspace.ownerId,
        userId: 'usr_staff_03',
        email: 'staff@acme.com',
        displayName: 'Staff User',
        role: 'staff',
        department: 'Support',
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        memberId: 'mem_04',
        workspaceId: mockWorkspace.workspaceId,
        ownerId: mockWorkspace.ownerId,
        userId: 'usr_revoked_04',
        email: 'revoked@acme.com',
        displayName: 'Revoked User',
        role: 'admin',
        department: 'Finance',
        status: 'revoked', // Inactive/revoked status
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    it('resolves primary workspace owner strictly to "owner" role', () => {
      const role = resolveEffectiveRole(mockWorkspace.ownerId, mockWorkspace, mockMembers);
      assert.equal(role, 'owner');
    });

    it('resolves registered active team members to their least-privilege roles', () => {
      assert.equal(resolveEffectiveRole('usr_admin_01', mockWorkspace, mockMembers), 'admin');
      assert.equal(resolveEffectiveRole('usr_manager_02', mockWorkspace, mockMembers), 'manager');
      assert.equal(resolveEffectiveRole('usr_staff_03', mockWorkspace, mockMembers), 'staff');
    });

    it('falls back to "viewer" for revoked or inactive team members', () => {
      const role = resolveEffectiveRole('usr_revoked_04', mockWorkspace, mockMembers);
      assert.equal(role, 'viewer', 'Revoked member must not retain admin privileges');
    });

    it('falls back to "viewer" for unknown or uninvited users', () => {
      const role = resolveEffectiveRole('usr_unregistered_99', mockWorkspace, mockMembers);
      assert.equal(role, 'viewer');
    });

    it('safely defaults to "viewer" when user or workspace is missing', () => {
      assert.equal(resolveEffectiveRole(null, mockWorkspace, mockMembers), 'viewer');
      assert.equal(resolveEffectiveRole('usr_admin_01', null, mockMembers), 'viewer');
      assert.equal(resolveEffectiveRole(undefined, undefined, mockMembers), 'viewer');
    });
  });

  describe('4. Security Context & Read-Only Safe Lock Computation', () => {
    /**
     * Mirrors the securityContext calculation performed in TenantContext:
     * Evaluates activeWorkspace.readOnlyMode and computeReadOnlyLock().
     */
    function computeSecurityContext(
      user: { uid: string; displayName?: string | null; email?: string | null } | null,
      workspace: Workspace | null,
      effectiveRole: WorkspaceRole,
      nowMs: number = Date.now()
    ): TenantSecurityContext | null {
      if (!user || !workspace) return null;
      const isReadOnly =
        workspace.readOnlyMode ||
        computeReadOnlyLock(workspace.subscriptionStatus, workspace.trialEndsAtMs, nowMs);

      return {
        workspaceId: workspace.workspaceId,
        ownerId: workspace.ownerId,
        actorUid: user.uid,
        actorName: user.displayName || user.email || 'Workspace Member',
        actorEmail: user.email || `${user.uid}@nexvora.local`,
        actorRole: effectiveRole,
        subscriptionStatus: workspace.subscriptionStatus,
        isReadOnly,
      };
    }

    const activeWorkspace: Workspace = {
      workspaceId: 'ws_sec_01',
      ownerId: 'usr_founder',
      name: 'Active Corp',
      slug: 'active-corp',
      businessType: 'technology',
      tagline: 'Modern Enterprise OS',
      taxId: '27AABCU9603R1ZM',
      contactEmail: 'contact@active.in',
      contactPhone: '+91 9876543210',
      address: 'Bengaluru, India',
      planId: 'yuktara_monthly_289',
      subscriptionStatus: 'active',
      monthlyPriceInr: 289,
      trialDays: 20,
      trialStartsAtMs: Date.now() - 86400000,
      trialEndsAtMs: Date.now() + 19 * 86400000,
      currentPeriodEndsAtMs: Date.now() + 29 * 86400000,
      readOnlyMode: false,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    it('constructs writable security context for active subscription', () => {
      const user = { uid: 'usr_founder', displayName: 'Aarav Founder', email: 'aarav@active.in' };
      const ctx = computeSecurityContext(user, activeWorkspace, 'owner');

      assert.ok(ctx);
      assert.equal(ctx.workspaceId, 'ws_sec_01');
      assert.equal(ctx.ownerId, 'usr_founder');
      assert.equal(ctx.actorUid, 'usr_founder');
      assert.equal(ctx.actorRole, 'owner');
      assert.equal(ctx.isReadOnly, false);
      assert.equal(ctx.subscriptionStatus, 'active');
    });

    it('enforces isReadOnly = true when workspace has explicit readOnlyMode flag', () => {
      const lockedWorkspace: Workspace = { ...activeWorkspace, readOnlyMode: true };
      const user = { uid: 'usr_founder', displayName: 'Aarav Founder', email: 'aarav@active.in' };
      const ctx = computeSecurityContext(user, lockedWorkspace, 'owner');

      assert.ok(ctx);
      assert.equal(ctx.isReadOnly, true, 'readOnlyMode must lock security context');
    });

    it('enforces isReadOnly = true when subscription is expired', () => {
      const expiredWorkspace: Workspace = {
        ...activeWorkspace,
        subscriptionStatus: 'expired',
        readOnlyMode: false,
      };
      const user = { uid: 'usr_founder', displayName: 'Aarav Founder', email: 'aarav@active.in' };
      const ctx = computeSecurityContext(user, expiredWorkspace, 'owner');

      assert.ok(ctx);
      assert.equal(ctx.isReadOnly, true, 'Expired subscription must force isReadOnly to true');
    });

    it('enforces isReadOnly = true when subscription is cancelled', () => {
      const cancelledWorkspace: Workspace = {
        ...activeWorkspace,
        subscriptionStatus: 'cancelled',
        readOnlyMode: false,
      };
      const user = { uid: 'usr_founder', displayName: 'Aarav Founder', email: 'aarav@active.in' };
      const ctx = computeSecurityContext(user, cancelledWorkspace, 'owner');

      assert.ok(ctx);
      assert.equal(ctx.isReadOnly, true, 'Cancelled subscription must force isReadOnly to true');
    });

    it('allows write access during past_due grace window', () => {
      const pastDueWorkspace: Workspace = {
        ...activeWorkspace,
        subscriptionStatus: 'past_due',
        readOnlyMode: false,
      };
      const user = { uid: 'usr_founder', displayName: 'Aarav Founder', email: 'aarav@active.in' };
      const ctx = computeSecurityContext(user, pastDueWorkspace, 'owner');

      assert.ok(ctx);
      assert.equal(ctx.isReadOnly, false, 'Past due grace window must remain writable');
    });

    it('enforces isReadOnly = true when trial period has elapsed', () => {
      const nowMs = 1_700_000_000_000;
      const trialExpiredWorkspace: Workspace = {
        ...activeWorkspace,
        subscriptionStatus: 'trial',
        trialStartsAtMs: nowMs - 25 * 86_400_000,
        trialEndsAtMs: nowMs - 5 * 86_400_000, // Ended 5 days ago
        readOnlyMode: false,
      };
      const user = { uid: 'usr_founder', displayName: 'Aarav Founder', email: 'aarav@active.in' };
      const ctx = computeSecurityContext(user, trialExpiredWorkspace, 'owner', nowMs);

      assert.ok(ctx);
      assert.equal(ctx.isReadOnly, true, 'Elapsed trial must enforce read-only lock');
    });

    it('returns null security context when user or workspace is missing', () => {
      assert.equal(computeSecurityContext(null, activeWorkspace, 'owner'), null);
      assert.equal(computeSecurityContext({ uid: 'u1' }, null, 'viewer'), null);
    });
  });
});
