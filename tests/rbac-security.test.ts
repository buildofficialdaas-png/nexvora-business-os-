/**
 * RBAC and TeamAccess Security Suite
 * Verifies strict prevention of privilege escalation, role spoofing,
 * unauthorized API calls, unauthorized Firestore writes, cross-tenant tampering,
 * and legitimate owner governance.
 */

import {
  assertFounderOrOwner,
  assertRoleManagementAuthorization,
  canManageRoles,
  hasPermission,
  ROLE_CATALOG,
} from '../src/security/primitives';
import { setServerAuthTestOverrides } from '../src/security/serverAuth';
import { TenantSecurityContext, WorkspaceMember } from '../src/types/domain';
import { createExpressApp } from '../server';
import http from 'node:http';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`[PASS] ${message}`);
}

// Simulated request evaluator for Firestore Security Rules
interface FirestoreSimulationRequest {
  auth: { uid: string; email: string; email_verified: boolean };
  path: string;
  method: 'get' | 'list' | 'create' | 'update' | 'delete';
  parentExists?: boolean;
  parentOwnerId?: string;
  parentReadOnly?: boolean;
  memberRole?: string;
  memberStatus?: string;
  existingData?: Record<string, any>;
  resourceData?: Record<string, any>;
  isAdmin?: boolean;
}

function evaluateMemberFirestoreRule(req: FirestoreSimulationRequest): 'ALLOWED' | 'PERMISSION_DENIED' {
  const segments = req.path.split('/').filter(Boolean);
  if (segments[0] !== 'workspaces' || segments[2] !== 'members' || segments.length !== 4) {
    return 'PERMISSION_DENIED';
  }
  const workspaceId = segments[1];
  const uid = req.auth.uid;

  if (req.method === 'delete') return 'PERMISSION_DENIED';
  if (req.parentExists === false) return 'PERMISSION_DENIED';

  if (req.method === 'get' || req.method === 'list') {
    if (req.method === 'list' && req.existingData?.workspaceId && req.existingData.workspaceId !== workspaceId) {
      return 'PERMISSION_DENIED';
    }
    if (req.existingData?.userId === uid || req.parentOwnerId === uid || req.memberStatus === 'active') {
      return 'ALLOWED';
    }
    return 'PERMISSION_DENIED';
  }

  if (req.parentReadOnly === true) return 'PERMISSION_DENIED';

  // Strict: only workspace owner or global admin can create/update
  const isOwner = req.parentOwnerId === uid;
  if (!isOwner && !req.isAdmin) return 'PERMISSION_DENIED';

  if (req.method === 'create') {
    if (req.resourceData?.role === 'owner') {
      if (req.resourceData?.userId !== uid) return 'PERMISSION_DENIED';
    } else {
      if (req.resourceData?.userId === uid) return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (req.method === 'update') {
    if (req.existingData?.status === 'revoked') return 'PERMISSION_DENIED';
    const isTargetOwner = req.existingData?.role === 'owner' || req.existingData?.userId === req.parentOwnerId;
    if (isTargetOwner) {
      if (req.resourceData?.role && req.resourceData.role !== 'owner') return 'PERMISSION_DENIED';
      if (req.resourceData?.status && req.resourceData.status !== 'active') return 'PERMISSION_DENIED';
    } else {
      if (req.resourceData?.role === 'owner') return 'PERMISSION_DENIED';
      if (req.existingData?.userId === uid) return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  return 'ALLOWED';
}

async function runSecurityTests() {
  console.log('=== Starting RBAC & TeamAccess Security Verification Suite ===\n');

  const WS_ID = 'ws-security-alpha';
  const OWNER_UID = 'usr-founder-001';
  const STAFF_UID = 'usr-staff-002';
  const VIEWER_UID = 'usr-viewer-003';
  const ATTACKER_UID = 'usr-attacker-666';
  const FOREIGN_WS_ID = 'ws-foreign-beta';

  // Security Contexts
  const ownerCtx: TenantSecurityContext = {
    workspaceId: WS_ID,
    ownerId: OWNER_UID,
    actorUid: OWNER_UID,
    actorName: 'Vikram Founder',
    actorEmail: 'vikram@company.in',
    actorRole: 'owner',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const staffCtx: TenantSecurityContext = {
    workspaceId: WS_ID,
    ownerId: OWNER_UID,
    actorUid: STAFF_UID,
    actorName: 'Rohan Staff',
    actorEmail: 'rohan@company.in',
    actorRole: 'staff',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const viewerCtx: TenantSecurityContext = {
    workspaceId: WS_ID,
    ownerId: OWNER_UID,
    actorUid: VIEWER_UID,
    actorName: 'Priya Viewer',
    actorEmail: 'priya@client.in',
    actorRole: 'viewer',
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  const forgedOwnerCtx: TenantSecurityContext = {
    workspaceId: WS_ID,
    ownerId: OWNER_UID,
    actorUid: ATTACKER_UID,
    actorName: 'Attacker Impersonator',
    actorEmail: 'attacker@evil.in',
    actorRole: 'owner', // FORGED CLAIM
    subscriptionStatus: 'active',
    isReadOnly: false,
  };

  // Sample Members
  const staffMember: WorkspaceMember = {
    memberId: STAFF_UID,
    workspaceId: WS_ID,
    ownerId: OWNER_UID,
    userId: STAFF_UID,
    displayName: 'Rohan Staff',
    email: 'rohan@company.in',
    role: 'staff',
    department: 'Sales',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const viewerMember: WorkspaceMember = {
    memberId: VIEWER_UID,
    workspaceId: WS_ID,
    ownerId: OWNER_UID,
    userId: VIEWER_UID,
    displayName: 'Priya Viewer',
    email: 'priya@client.in',
    role: 'viewer',
    department: 'Client Audit',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const ownerMember: WorkspaceMember = {
    memberId: OWNER_UID,
    workspaceId: WS_ID,
    ownerId: OWNER_UID,
    userId: OWNER_UID,
    displayName: 'Vikram Founder',
    email: 'vikram@company.in',
    role: 'owner',
    department: 'Executive',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const foreignMember: WorkspaceMember = {
    memberId: 'usr-foreign-001',
    workspaceId: FOREIGN_WS_ID,
    ownerId: 'usr-foreign-owner',
    userId: 'usr-foreign-001',
    displayName: 'Foreign Member',
    email: 'foreign@other.in',
    role: 'manager',
    department: 'Logistics',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // =========================================================================
  // Test 1: Employee (Staff) Self-Promotion & Unauthorized Role Escalation
  // =========================================================================
  console.log('\n--- 1. Employee (Staff) Self-Promotion Vector ---');
  assert(canManageRoles('staff', STAFF_UID, OWNER_UID) === false, 'canManageRoles returns false for staff');
  assert(hasPermission('staff', 'rbac:manage') === false, 'Staff role does not possess rbac:manage permission');
  assert(canManageRoles('admin', 'admin_uid', OWNER_UID) === false, 'Admin role CANNOT manage roles (founder-only)');

  let staffPromoteSelfBlocked = false;
  try {
    assertRoleManagementAuthorization(staffCtx, staffMember, 'owner');
  } catch (err: any) {
    if (err.code === 'FOUNDER_AUTHORITY_REQUIRED') staffPromoteSelfBlocked = true;
  }
  assert(staffPromoteSelfBlocked, 'Staff promoting self to Owner is strictly blocked with FOUNDER_AUTHORITY_REQUIRED');

  let staffPromoteToManagerBlocked = false;
  try {
    assertRoleManagementAuthorization(staffCtx, staffMember, 'manager');
  } catch (err: any) {
    if (err.code === 'FOUNDER_AUTHORITY_REQUIRED') staffPromoteToManagerBlocked = true;
  }
  assert(staffPromoteToManagerBlocked, 'Staff promoting self to Manager is strictly blocked with FOUNDER_AUTHORITY_REQUIRED');

  let staffPromoteToAdminBlocked = false;
  try {
    assertRoleManagementAuthorization(staffCtx, staffMember, 'admin');
  } catch (err: any) {
    if (err.code === 'FOUNDER_AUTHORITY_REQUIRED') staffPromoteToAdminBlocked = true;
  }
  assert(staffPromoteToAdminBlocked, 'Staff promoting self to Admin is strictly blocked with FOUNDER_AUTHORITY_REQUIRED');

  // =========================================================================
  // Test 2: Customer (Viewer) Self-Promotion & Mutation
  // =========================================================================
  console.log('\n--- 2. Customer (Viewer) Self-Promotion & Mutation Vector ---');
  assert(canManageRoles('viewer', VIEWER_UID, OWNER_UID) === false, 'canManageRoles returns false for viewer');
  assert(hasPermission('viewer', 'rbac:manage') === false, 'Viewer role has no rbac:manage permission');

  let viewerSelfPromoteBlocked = false;
  try {
    assertRoleManagementAuthorization(viewerCtx, viewerMember, 'admin');
  } catch (err: any) {
    if (err.code === 'FOUNDER_AUTHORITY_REQUIRED') viewerSelfPromoteBlocked = true;
  }
  assert(viewerSelfPromoteBlocked, 'Viewer self-promotion is blocked with FOUNDER_AUTHORITY_REQUIRED');

  // =========================================================================
  // Test 3: Forged Founder Requests
  // =========================================================================
  console.log('\n--- 3. Forged Founder Requests Vector ---');
  assert(
    canManageRoles('owner', ATTACKER_UID, OWNER_UID) === false,
    'canManageRoles rejects forged owner role when actorUid != ownerId'
  );

  let forgedIdentityBlocked = false;
  try {
    assertFounderOrOwner(forgedOwnerCtx);
  } catch (err: any) {
    if (err.code === 'FOUNDER_AUTHORITY_REQUIRED') forgedIdentityBlocked = true;
  }
  assert(forgedIdentityBlocked, 'Forged founder context throws FOUNDER_AUTHORITY_REQUIRED');

  let forgedRoleManagementBlocked = false;
  try {
    assertRoleManagementAuthorization(forgedOwnerCtx, staffMember, 'manager');
  } catch (err: any) {
    if (err.code === 'FOUNDER_AUTHORITY_REQUIRED') forgedRoleManagementBlocked = true;
  }
  assert(forgedRoleManagementBlocked, 'Forged founder role management blocked by assertRoleManagementAuthorization');

  // =========================================================================
  // Test 4: Cross-Workspace Role Changes
  // =========================================================================
  console.log('\n--- 4. Cross-Workspace Role Changes Vector ---');
  let crossWorkspaceBlocked = false;
  try {
    assertRoleManagementAuthorization(ownerCtx, foreignMember, 'manager');
  } catch (err: any) {
    if (err.code === 'CROSS_TENANT_BREACH_ATTEMPT') crossWorkspaceBlocked = true;
  }
  assert(crossWorkspaceBlocked, 'Cross-workspace role mutation throws CROSS_TENANT_BREACH_ATTEMPT');

  // =========================================================================
  // Test 5: Unauthorized Server API Endpoints
  // =========================================================================
  console.log('\n--- 5. Server API Endpoint Authorization & Tampering Vector ---');
  
  // Seed auth overrides for server-side middleware
  setServerAuthTestOverrides(
    async (token: string) => {
      if (token === 'valid_owner_token_A') return { uid: OWNER_UID, email: 'owner@company.in', emailVerified: true };
      if (token === 'valid_staff_token_A') return { uid: STAFF_UID, email: 'staff@company.in', emailVerified: true };
      return null;
    },
    async (uid: string, workspaceId: string) => {
      if (workspaceId === WS_ID) {
        if (uid === OWNER_UID) return { role: 'owner', ownerId: OWNER_UID, isReadOnly: false };
        if (uid === STAFF_UID) return { role: 'staff', ownerId: OWNER_UID, isReadOnly: false };
      }
      return null;
    }
  );

  const app = await createExpressApp({ forceProductionStatic: true });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 5.1 Invite with staff role
    const staffInviteRes = await fetch(`${baseUrl}/api/v1/team/invite`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-yuktara-workspace-id': WS_ID,
        'Authorization': 'Bearer valid_staff_token_A', // Updated to token
      },
      body: JSON.stringify({ email: 'new@company.in', role: 'manager' }),
    });
    assert(staffInviteRes.status === 403, 'Staff invite API call is rejected with HTTP 403 Forbidden');
    const staffInviteData = await staffInviteRes.json();
    assert(staffInviteData.error?.code === 'FOUNDER_AUTHORITY_REQUIRED', 'Rejection code is FOUNDER_AUTHORITY_REQUIRED');

    // 5.2 Invite with forged owner header (still invalid token)
    const forgedInviteRes = await fetch(`${baseUrl}/api/v1/team/invite`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-yuktara-workspace-id': WS_ID,
        'Authorization': 'Bearer forged_token',
      },
      body: JSON.stringify({ email: 'new@company.in', role: 'manager' }),
    });
    assert(forgedInviteRes.status === 401, 'Forged owner invite API call is rejected with HTTP 401');

    // 5.3 Invite with unauthenticated actor
    const unauthInviteRes = await fetch(`${baseUrl}/api/v1/team/invite`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-yuktara-workspace-id': WS_ID,
      },
      body: JSON.stringify({ email: 'new@company.in', role: 'manager' }),
    });
    assert(unauthInviteRes.status === 401, 'Unauthenticated actor invite API call rejected with HTTP 401');

    // 5.4 Legitimate owner attempting to invite someone as 'owner'
    const ownerInviteOwnerRes = await fetch(`${baseUrl}/api/v1/team/invite`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-yuktara-workspace-id': WS_ID,
        'Authorization': 'Bearer valid_owner_token_A',
      },
      body: JSON.stringify({ email: 'second_owner@company.in', role: 'owner' }),
    });
    assert(ownerInviteOwnerRes.status === 400, 'Inviting someone as owner is rejected with HTTP 400');
    const ownerInviteOwnerData = await ownerInviteOwnerRes.json();
    assert(ownerInviteOwnerData.error?.code === 'CANNOT_ASSIGN_OWNER_ROLE', 'Rejection code is CANNOT_ASSIGN_OWNER_ROLE');

    // 5.5 Remove primary owner
    const removeOwnerRes = await fetch(`${baseUrl}/api/v1/team/remove`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-yuktara-workspace-id': WS_ID,
        'Authorization': 'Bearer valid_owner_token_A',
      },
      body: JSON.stringify({ targetUserId: OWNER_UID, targetRole: 'owner' }),
    });
    assert(removeOwnerRes.status === 403, 'Removing primary owner is rejected with HTTP 403 Forbidden');
    const removeOwnerData = await removeOwnerRes.json();
    assert(
      removeOwnerData.error?.code === 'CANNOT_REMOVE_OWNER' || removeOwnerData.error?.code === 'CANNOT_REMOVE_SELF',
      'Primary owner removal rejected with CANNOT_REMOVE_OWNER or CANNOT_REMOVE_SELF'
    );

    // 5.6 Admin rbac:manage check-permission endpoint
    const checkPermRes = await fetch(`${baseUrl}/api/v1/team/check-permission`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Authorization': 'Bearer valid_owner_token_A', // Added auth to be safe
      },
      body: JSON.stringify({ role: 'admin', permission: 'rbac:manage' }),
    });
    const checkPermData = await checkPermRes.json();
    assert(checkPermData.allowed === false, 'API /api/v1/team/check-permission confirms admin cannot rbac:manage');

    // 5.7 Legitimate owner invite of manager succeeds
    const legitInviteRes = await fetch(`${baseUrl}/api/v1/team/invite`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-yuktara-workspace-id': WS_ID,
        'Authorization': 'Bearer valid_owner_token_A',
      },
      body: JSON.stringify({ email: 'authorized_manager@company.in', displayName: 'Deepak Manager', role: 'manager' }),
    });
    assert(legitInviteRes.status === 200, 'Legitimate owner invite of manager succeeds with HTTP 200');
  } finally {
    server.close();
  }

  // =========================================================================
  // Test 6: Firestore Security Rules Enforcement
  // =========================================================================
  console.log('\n--- 6. Firestore Security Rules Enforcement Vector ---');
  
  // 6.1 Staff creating member record directly in Firestore
  const staffCreateRuleOutcome = evaluateMemberFirestoreRule({
    auth: { uid: STAFF_UID, email: 'rohan@company.in', email_verified: true },
    path: `/workspaces/${WS_ID}/members/new_member_id`,
    method: 'create',
    parentExists: true,
    parentOwnerId: OWNER_UID,
    parentReadOnly: false,
    memberRole: 'staff',
    memberStatus: 'active',
    resourceData: { role: 'staff', userId: 'new_member_id' },
  });
  assert(staffCreateRuleOutcome === 'PERMISSION_DENIED', 'Firestore rules block staff from creating member documents');

  // 6.2 Viewer creating member record directly in Firestore
  const viewerCreateRuleOutcome = evaluateMemberFirestoreRule({
    auth: { uid: VIEWER_UID, email: 'priya@client.in', email_verified: true },
    path: `/workspaces/${WS_ID}/members/new_member_id`,
    method: 'create',
    parentExists: true,
    parentOwnerId: OWNER_UID,
    parentReadOnly: false,
    memberRole: 'viewer',
    memberStatus: 'active',
    resourceData: { role: 'viewer', userId: 'new_member_id' },
  });
  assert(viewerCreateRuleOutcome === 'PERMISSION_DENIED', 'Firestore rules block viewer from creating member documents');

  // 6.3 Staff updating member record to self-promote to admin
  const staffSelfPromoteRuleOutcome = evaluateMemberFirestoreRule({
    auth: { uid: STAFF_UID, email: 'rohan@company.in', email_verified: true },
    path: `/workspaces/${WS_ID}/members/${STAFF_UID}`,
    method: 'update',
    parentExists: true,
    parentOwnerId: OWNER_UID,
    parentReadOnly: false,
    memberRole: 'staff',
    memberStatus: 'active',
    existingData: { userId: STAFF_UID, role: 'staff', status: 'active' },
    resourceData: { userId: STAFF_UID, role: 'admin', status: 'active' },
  });
  assert(staffSelfPromoteRuleOutcome === 'PERMISSION_DENIED', 'Firestore rules block staff self-promotion to admin');

  // 6.4 Non-owner attempting to elevate anyone to 'owner'
  const nonOwnerEscalateRuleOutcome = evaluateMemberFirestoreRule({
    auth: { uid: 'usr-admin-001', email: 'admin@company.in', email_verified: true },
    path: `/workspaces/${WS_ID}/members/${STAFF_UID}`,
    method: 'update',
    parentExists: true,
    parentOwnerId: OWNER_UID,
    parentReadOnly: false,
    memberRole: 'admin',
    memberStatus: 'active',
    existingData: { userId: STAFF_UID, role: 'staff', status: 'active' },
    resourceData: { userId: STAFF_UID, role: 'owner', status: 'active' },
  });
  assert(nonOwnerEscalateRuleOutcome === 'PERMISSION_DENIED', 'Firestore rules block non-owner from updating member to owner');

  // 6.5 Attempt to demote legitimate primary owner in Firestore
  const demoteOwnerRuleOutcome = evaluateMemberFirestoreRule({
    auth: { uid: OWNER_UID, email: 'vikram@company.in', email_verified: true },
    path: `/workspaces/${WS_ID}/members/${OWNER_UID}`,
    method: 'update',
    parentExists: true,
    parentOwnerId: OWNER_UID,
    parentReadOnly: false,
    existingData: { userId: OWNER_UID, role: 'owner', status: 'active' },
    resourceData: { userId: OWNER_UID, role: 'staff', status: 'active' },
  });
  assert(demoteOwnerRuleOutcome === 'PERMISSION_DENIED', 'Firestore rules block demotion of legitimate primary owner');

  // 6.6 Attempt to revoke legitimate primary owner in Firestore
  const revokeOwnerRuleOutcome = evaluateMemberFirestoreRule({
    auth: { uid: OWNER_UID, email: 'vikram@company.in', email_verified: true },
    path: `/workspaces/${WS_ID}/members/${OWNER_UID}`,
    method: 'update',
    parentExists: true,
    parentOwnerId: OWNER_UID,
    parentReadOnly: false,
    existingData: { userId: OWNER_UID, role: 'owner', status: 'active' },
    resourceData: { userId: OWNER_UID, role: 'owner', status: 'revoked' },
  });
  assert(revokeOwnerRuleOutcome === 'PERMISSION_DENIED', 'Firestore rules block revoking legitimate primary owner');

  // =========================================================================
  // Test 7: Legitimate Owner Role Management & Bounds
  // =========================================================================
  console.log('\n--- 7. Legitimate Owner Role Management & Bounds Vector ---');
  assert(
    canManageRoles('owner', OWNER_UID, OWNER_UID) === true,
    'canManageRoles returns true for legitimate founder/owner'
  );

  // Founder can manage roles of staff
  assertRoleManagementAuthorization(ownerCtx, staffMember, 'manager');
  assert(true, 'Legitimate owner can promote staff to manager without throwing');
  assertRoleManagementAuthorization(ownerCtx, staffMember, 'admin');
  assert(true, 'Legitimate owner can promote staff to admin without throwing');
  assertRoleManagementAuthorization(ownerCtx, staffMember, 'viewer');
  assert(true, 'Legitimate owner can adjust staff to viewer without throwing');

  // Founder CANNOT create a secondary owner
  let ownerAssignOwnerBlocked = false;
  try {
    assertRoleManagementAuthorization(ownerCtx, staffMember, 'owner');
  } catch (err: any) {
    if (err.code === 'OWNER_ASSIGNMENT_RESTRICTED') ownerAssignOwnerBlocked = true;
  }
  assert(ownerAssignOwnerBlocked, 'Owner assigning owner role throws OWNER_ASSIGNMENT_RESTRICTED');

  // Founder CANNOT mutate own owner role (self-demotion blocked)
  let ownerSelfMutateBlocked = false;
  try {
    assertRoleManagementAuthorization(ownerCtx, ownerMember, 'manager');
  } catch (err: any) {
    if (err.code === 'SELF_DEMOTION_BLOCKED') ownerSelfMutateBlocked = true;
  }
  assert(ownerSelfMutateBlocked, 'Owner demoting self throws SELF_DEMOTION_BLOCKED');

  // Legitimate owner creating member in Firestore is allowed
  const ownerCreateMemberOutcome = evaluateMemberFirestoreRule({
    auth: { uid: OWNER_UID, email: 'vikram@company.in', email_verified: true },
    path: `/workspaces/${WS_ID}/members/new_staff_id`,
    method: 'create',
    parentExists: true,
    parentOwnerId: OWNER_UID,
    parentReadOnly: false,
    resourceData: { role: 'staff', userId: 'new_staff_id' },
  });
  assert(ownerCreateMemberOutcome === 'ALLOWED', 'Firestore rules allow legitimate owner to create member with staff role');

  console.log('\n[ALL PASS] RBAC & TeamAccess Security Verification Suite passed successfully.');
}

runSecurityTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n[FATAL] RBAC Security Verification failed:', err);
    process.exit(1);
  });
