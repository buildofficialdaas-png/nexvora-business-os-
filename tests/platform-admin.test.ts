/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora Platform Super-Admin Control Plane & Security Suite (Local In-Memory Unit Tests)
 * Verifies that platform super-admin authority is cryptographically isolated from
 * individual workspace owners, staff, viewers, and untrusted client headers.
 *
 * NOTE: All tests in this suite run against in-memory mocks and local test harnesses.
 * NO MUTATIONS ARE PERFORMED AGAINST LIVE FIREBASE AUTH OR CLOUD FIRESTORE.
 */

import {
  requirePlatformSuperAdmin,
  setServerAuthTestOverrides,
  setPlatformAdminTestOverride,
  type AuthenticatedRequest,
} from '../src/security/serverAuth.ts';
import { bootstrapPlatformAdmin } from '../scripts/bootstrapPlatformAdmin.ts';
import { enableInMemoryFirestoreTestStore } from '../src/lib/firebase.ts';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runPlatformAdminSecurityTests() {
  console.log('=== Starting Platform Super-Admin Security Suite (Simulated Local Unit Tests) ===\n');

  enableInMemoryFirestoreTestStore();

  const superAdminUid = 'usr_super_admin_01';
  const workspaceOwnerUid = 'usr_workspace_owner_01';
  const staffUid = 'usr_staff_member_01';
  const revokedAdminUid = 'usr_revoked_admin_01';
  const disabledAdminUid = 'usr_disabled_admin_01';
  const targetWs = 'ws_tenant_test_01';

  // Seed mock token resolver and platform admin resolver
  setServerAuthTestOverrides(
    async (token: string) => {
      if (token === 'valid_super_admin_token') {
        return { uid: superAdminUid, email: 'superadmin@nexvora.local', emailVerified: true };
      }
      if (token === 'valid_workspace_owner_token') {
        return { uid: workspaceOwnerUid, email: 'owner@workspace.local', emailVerified: true };
      }
      if (token === 'valid_staff_token') {
        return { uid: staffUid, email: 'staff@workspace.local', emailVerified: true };
      }
      if (token === 'revoked_admin_token') {
        return { uid: revokedAdminUid, email: 'revoked@nexvora.local', emailVerified: true };
      }
      if (token === 'disabled_admin_token') {
        return { uid: disabledAdminUid, email: 'disabled@nexvora.local', emailVerified: true };
      }
      return null; // Invalid token
    },
    async (uid: string, workspaceId: string) => {
      if (workspaceId === targetWs) {
        if (uid === workspaceOwnerUid) return { role: 'owner', ownerId: workspaceOwnerUid, isReadOnly: false };
        if (uid === staffUid) return { role: 'staff', ownerId: workspaceOwnerUid, isReadOnly: false };
      }
      return null;
    },
    async (uid: string) => {
      // Return true only for active super admin
      if (uid === superAdminUid) return true;
      return false; // Revoked, disabled, owner, or staff return false
    }
  );

  // ==========================================
  // Vector 1: Missing or Invalid Authentication
  // ==========================================
  console.log('\n--- Vector 1: Missing or Invalid Token [SIMULATED IN-MEMORY] ---');
  let middlewareStatus = 0;
  let middlewareJson: any = null;

  const middleware = requirePlatformSuperAdmin();

  const reqNoToken = {
    headers: {},
  } as unknown as AuthenticatedRequest;

  const resMock = {
    status(code: number) {
      middlewareStatus = code;
      return this;
    },
    json(data: any) {
      middlewareJson = data;
      return this;
    },
  } as any;

  await middleware(reqNoToken, resMock, () => {});
  assert(middlewareStatus === 401, 'Missing Bearer token returns HTTP 401');
  assert(middlewareJson?.error?.code === 'AUTH_REQUIRED', 'Error code is AUTH_REQUIRED');

  // ==========================================
  // Vector 2: Staff Member Attempting Platform Admin Endpoint
  // ==========================================
  console.log('\n--- Vector 2: Staff Access Rejection [SIMULATED IN-MEMORY] ---');
  middlewareStatus = 0;
  middlewareJson = null;

  const reqStaff = {
    headers: {
      authorization: 'Bearer valid_staff_token',
    },
  } as unknown as AuthenticatedRequest;

  await middleware(reqStaff, resMock, () => {});
  assert(middlewareStatus === 403, 'Staff token attempting platform admin returns HTTP 403');
  assert(middlewareJson?.error?.code === 'PLATFORM_SUPER_ADMIN_REQUIRED', 'Error code is PLATFORM_SUPER_ADMIN_REQUIRED');

  // ==========================================
  // Vector 3: Workspace Owner Attempting Platform Admin Endpoint
  // ==========================================
  console.log('\n--- Vector 3: Workspace Owner Boundary Enforced [SIMULATED IN-MEMORY] ---');
  middlewareStatus = 0;
  middlewareJson = null;

  const reqWsOwner = {
    headers: {
      authorization: 'Bearer valid_workspace_owner_token',
      'x-yuktara-actor-role': 'owner', // Header forgery attempt
    },
  } as unknown as AuthenticatedRequest;

  await middleware(reqWsOwner, resMock, () => {});
  assert(middlewareStatus === 403, 'Workspace owner without global privileges returns HTTP 403');
  assert(middlewareJson?.error?.code === 'PLATFORM_SUPER_ADMIN_REQUIRED', 'Error code is PLATFORM_SUPER_ADMIN_REQUIRED');

  // ==========================================
  // Vector 4: Forged Header Tampering Blocked
  // ==========================================
  console.log('\n--- Vector 4: Forged Role & UID Headers Blocked [SIMULATED IN-MEMORY] ---');
  middlewareStatus = 0;
  middlewareJson = null;

  const reqForged = {
    headers: {
      authorization: 'Bearer invalid_fake_token',
      'x-yuktara-actor-role': 'super_admin', // Forged role header
      'x-yuktara-actor-uid': superAdminUid, // Forged UID header
    },
  } as unknown as AuthenticatedRequest;

  await middleware(reqForged, resMock, () => {});
  assert(middlewareStatus === 401, 'Forged role/UID headers with invalid token return HTTP 401');

  // ==========================================
  // Vector 5: Authorized Platform Super-Admin Access
  // ==========================================
  console.log('\n--- Vector 5: Authorized Platform Super-Admin Access [SIMULATED IN-MEMORY] ---');
  let nextCalled: boolean = false;

  const reqSuperAdmin = {
    headers: {
      authorization: 'Bearer valid_super_admin_token',
    },
  } as unknown as AuthenticatedRequest;

  await middleware(reqSuperAdmin, resMock, () => {
    nextCalled = true;
  });

  assert(Boolean(nextCalled), 'Legitimate super-admin token proceeds to endpoint handler');
  assert(reqSuperAdmin.platformAdminContext?.role === 'super_admin', 'Context populated with super_admin role');
  assert(reqSuperAdmin.platformAdminContext?.uid === superAdminUid, 'Context populated with verified super-admin UID');

  // ==========================================
  // Vector 6: Revoked Admin Account Rejected
  // ==========================================
  console.log('\n--- Vector 6: Revoked Admin Account Rejection [SIMULATED IN-MEMORY] ---');
  middlewareStatus = 0;
  middlewareJson = null;
  let nextCalledRevoked = false;

  const reqRevoked = {
    headers: {
      authorization: 'Bearer revoked_admin_token',
    },
  } as unknown as AuthenticatedRequest;

  await middleware(reqRevoked, resMock, () => {
    nextCalledRevoked = true;
  });

  assert(!nextCalledRevoked, 'Revoked admin token DOES NOT proceed to endpoint handler');
  assert(middlewareStatus === 403, 'Revoked admin token returns HTTP 403');
  assert(middlewareJson?.error?.code === 'PLATFORM_SUPER_ADMIN_REQUIRED', 'Error code is PLATFORM_SUPER_ADMIN_REQUIRED');

  // ==========================================
  // Vector 7: Service Failure Fails Closed
  // ==========================================
  console.log('\n--- Vector 7: Unavailable Database/Auth Fails Closed [SIMULATED IN-MEMORY] ---');
  setPlatformAdminTestOverride(async () => {
    throw new Error('DATABASE_UNAVAILABLE: Connection to Firestore timed out.');
  });

  middlewareStatus = 0;
  middlewareJson = null;
  let nextCalledServiceErr = false;

  await middleware(reqSuperAdmin, resMock, () => {
    nextCalledServiceErr = true;
  });

  assert(!nextCalledServiceErr, 'Service failure DOES NOT allow request through');
  assert(middlewareStatus === 403, 'Service failure fails closed with HTTP 403');

  // Restore platform admin test resolver
  setPlatformAdminTestOverride(async (uid: string) => uid === superAdminUid);

  // ==========================================
  // Vector 8: Bootstrap Script Input Safety & Dry Run
  // ==========================================
  console.log('\n--- Vector 8: Bootstrap Script Safety & Dry-Run [SIMULATED LOCAL UNIT TEST] ---');
  let invalidUidCaught = false;
  try {
    await bootstrapPlatformAdmin('', { dryRun: true });
  } catch (err: any) {
    invalidUidCaught = true;
    assert(err.message.includes('INVALID_UID'), 'Bootstrap rejects empty UID');
  }
  assert(invalidUidCaught, 'Empty UID safely rejected by bootstrap script');

  let malformedUidCaught = false;
  try {
    await bootstrapPlatformAdmin('bad uid with spaces!', { dryRun: true });
  } catch (err: any) {
    malformedUidCaught = true;
    assert(err.message.includes('INVALID_UID'), 'Bootstrap rejects malformed UID with spaces or invalid chars');
  }
  assert(malformedUidCaught, 'Malformed UID safely rejected by bootstrap script');

  let confirmationRequiredCaught = false;
  try {
    await bootstrapPlatformAdmin('usr_test_valid_uid', { dryRun: false, confirm: false });
  } catch (err: any) {
    confirmationRequiredCaught = true;
    assert(err.message.includes('CONFIRMATION_REQUIRED'), 'Bootstrap requires --confirm flag for live mutation');
  }
  assert(confirmationRequiredCaught, 'Unconfirmed live bootstrap attempt safely rejected');

  console.log('\n[ALL PASS] Platform Super-Admin Security Suite passed successfully.');
}

runPlatformAdminSecurityTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] Platform Admin Security Suite failed:', err);
    process.exit(1);
  });
