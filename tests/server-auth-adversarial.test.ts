/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  verifyFirebaseIdToken,
  resolveTrustedWorkspaceContext,
  requireAuthenticatedServerUser,
  setServerAuthTestOverrides,
  type AuthenticatedRequest,
} from '../src/security/serverAuth.ts';
import { TenantSecurityContext } from '../src/types/domain';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

async function runServerAuthAdversarialTests() {
  console.log('=== Starting Server Auth & Token Verification Adversarial Suite ===\n');

  const wsA = 'ws_auth_test_A';
  const wsB = 'ws_auth_test_B';

  const ownerA = 'usr_owner_A';
  const staffA = 'usr_staff_A';
  const ownerB = 'usr_owner_B';

  // Seed mock token resolver and trusted workspace resolver
  setServerAuthTestOverrides(
    async (token: string) => {
      if (token === 'valid_owner_token_A') return { uid: ownerA, email: 'ownerA@company.in', emailVerified: true };
      if (token === 'valid_staff_token_A') return { uid: staffA, email: 'staffA@company.in', emailVerified: true };
      if (token === 'valid_owner_token_B') return { uid: ownerB, email: 'ownerB@company.in', emailVerified: true };
      return null; // Invalid token
    },
    async (uid: string, workspaceId: string) => {
      if (workspaceId === wsA) {
        if (uid === ownerA) return { role: 'owner', ownerId: ownerA, isReadOnly: false };
        if (uid === staffA) return { role: 'staff', ownerId: ownerA, isReadOnly: false };
      }
      if (workspaceId === wsB) {
        if (uid === ownerB) return { role: 'owner', ownerId: ownerB, isReadOnly: false };
      }
      return null; // Not a member of requested workspace
    }
  );

  // ==========================================
  // Vector 1: Missing Bearer Token
  // ==========================================
  console.log('\n--- Vector 1: Missing Bearer Token ---');
  let missingTokenCaught = false;
  try {
    await verifyFirebaseIdToken('');
  } catch (err: any) {
    missingTokenCaught = true;
    assert(err.code === 'AUTH_REQUIRED', 'Rejects missing token with AUTH_REQUIRED');
  }
  assert(missingTokenCaught, 'Missing token correctly rejected');

  // ==========================================
  // Vector 2: Malformed / Invalid Token
  // ==========================================
  console.log('\n--- Vector 2: Malformed / Invalid Token ---');
  let invalidTokenCaught = false;
  try {
    await verifyFirebaseIdToken('forged_fake_token_123');
  } catch (err: any) {
    invalidTokenCaught = true;
    assert(err.code === 'AUTH_REQUIRED', 'Rejects forged token with AUTH_REQUIRED');
  }
  assert(invalidTokenCaught, 'Invalid/forged token correctly rejected');

  // ==========================================
  // Vector 3: Cryptographic Token Verification Returns Verified Identity
  // ==========================================
  console.log('\n--- Vector 3: Verified Token Identity Resolution ---');
  const ownerIdentity = await verifyFirebaseIdToken('valid_owner_token_A');
  assert(ownerIdentity.uid === ownerA, 'Verified UID derived from valid token');
  assert(ownerIdentity.email === 'ownerA@company.in', 'Verified email derived from token');

  // ==========================================
  // Vector 4: Trusted Workspace Role & Authorization Resolution
  // ==========================================
  console.log('\n--- Vector 4: Trusted Workspace Role Resolution ---');
  const trustedCtxOwner = await resolveTrustedWorkspaceContext(ownerA, wsA);
  assert(trustedCtxOwner.actorRole === 'owner', 'Derived role is owner for primary workspace owner');
  assert(trustedCtxOwner.ownerId === ownerA, 'Workspace owner ID loaded from trusted storage');

  const trustedCtxStaff = await resolveTrustedWorkspaceContext(staffA, wsA);
  assert(trustedCtxStaff.actorRole === 'staff', 'Derived role is staff for staff member');

  // ==========================================
  // Vector 5: Cross-Workspace Membership Rejection
  // ==========================================
  console.log('\n--- Vector 5: Cross-Workspace Membership Rejection ---');
  let crossTenantCaught = false;
  try {
    await resolveTrustedWorkspaceContext(ownerA, wsB);
  } catch (err: any) {
    crossTenantCaught = true;
    assert(err.code === 'TENANT_ISOLATION_VIOLATION', 'Cross-workspace access rejected with TENANT_ISOLATION_VIOLATION');
  }
  assert(crossTenantCaught, 'User from Workspace A cannot access Workspace B');

  // ==========================================
  // Vector 6: Express Middleware Forgery Prevention
  // ==========================================
  console.log('\n--- Vector 6: Express Middleware Forgery Prevention ---');
  const middleware = requireAuthenticatedServerUser({ requireOwner: true });

  // Test 6a: Forged headers without valid Bearer token
  let statusResult = 0;
  let jsonResult: any = null;

  const reqForged = {
    headers: {
      'authorization': 'Bearer forged_token',
      'x-yuktara-actor-uid': ownerA, // Forged header!
      'x-yuktara-actor-role': 'owner', // Forged header!
      'x-yuktara-workspace-id': wsA,
    },
    body: {},
    query: {},
  } as unknown as AuthenticatedRequest;

  const resForged = {
    status(code: number) {
      statusResult = code;
      return this;
    },
    json(data: any) {
      jsonResult = data;
      return this;
    },
  } as any;

  const flags = {
    called6a: false,
    called6b: false,
    called6c: false,
  };

  await middleware(reqForged, resForged, () => {
    flags.called6a = true;
  });

  assert(flags.called6a === false, 'Middleware blocked forged token request from proceeding');
  assert(statusResult === 401, 'HTTP 401 returned for invalid Bearer token despite forged headers');
  assert(jsonResult?.error?.code === 'AUTH_REQUIRED', 'Error code is AUTH_REQUIRED');

  // Test 6b: Staff token attempting owner-required endpoint
  const reqStaff = {
    headers: {
      'authorization': 'Bearer valid_staff_token_A',
      'x-yuktara-actor-role': 'owner', // Attempted header forgery by staff!
      'x-yuktara-workspace-id': wsA,
    },
    body: {},
    query: {},
  } as unknown as AuthenticatedRequest;

  statusResult = 0;
  jsonResult = null;

  await middleware(reqStaff, resForged, () => {
    flags.called6b = true;
  });

  assert(flags.called6b === false, 'Middleware blocked staff member from accessing owner-only route');
  assert(statusResult === 403, 'HTTP 403 Forbidden returned when staff attempts owner operation');
  assert(jsonResult?.error?.code === 'FOUNDER_AUTHORITY_REQUIRED', 'Error code is FOUNDER_AUTHORITY_REQUIRED');

  // Test 6c: Legitimate owner token
  const reqOwner = {
    headers: {
      'authorization': 'Bearer valid_owner_token_A',
      'x-yuktara-workspace-id': wsA,
    },
    body: {},
    query: {},
  } as unknown as AuthenticatedRequest;

  await middleware(reqOwner, resForged, () => {
    flags.called6c = true;
  });

  assert(flags.called6c === true, 'Middleware allowed legitimate owner token to proceed');
  assert(reqOwner.authContext?.actorRole === 'owner', 'Context holds trusted owner role');

  console.log('\n[ALL PASS] Server Auth & Token Verification Adversarial Suite Passed Successfully.');
}

runServerAuthAdversarialTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] Server Auth Adversarial Tests failed:', err);
    process.exit(1);
  });
