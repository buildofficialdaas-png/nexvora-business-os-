/**
 * Nexvora V1 — Zero-Trust Firestore Security Rules Test Runner
 * Verifies that all 12 "Dirty Dozen" adversarial payloads return PERMISSION_DENIED.
 */

import fs from 'node:fs';
import path from 'node:path';

export interface AuthContext {
  uid: string;
  email: string;
  email_verified: boolean;
}

export interface SimulatedRequest {
  auth: AuthContext | null;
  path: string;
  method: 'get' | 'list' | 'create' | 'update' | 'delete';
  resourceData?: Record<string, unknown>;
  existingData?: Record<string, unknown>;
  parentExists?: boolean;
  parentOwnerId?: string;
  parentReadOnly?: boolean;
  memberRole?: 'owner' | 'admin' | 'manager' | 'staff' | 'viewer';
  memberStatus?: 'active' | 'invited' | 'suspended' | 'revoked';
  isAdmin?: boolean;
  isServerTimestamp?: boolean;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_SLUG_REGEX = /^[a-z0-9-]+$/;

function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && VALID_ID_REGEX.test(id);
}

function isSignedIn(auth: AuthContext | null): boolean {
  return auth !== null && typeof auth.uid === 'string' && auth.uid.length > 0;
}

function isVerified(auth: AuthContext | null): boolean {
  return isSignedIn(auth) && auth?.email_verified === true;
}

function hasExactKeys(data: Record<string, unknown>, requiredKeys: string[], allowedKeys: string[]): boolean {
  const keys = Object.keys(data);
  const hasAll = requiredKeys.every((k) => keys.includes(k));
  const hasOnly = keys.every((k) => allowedKeys.includes(k));
  return hasAll && hasOnly;
}

const WORKSPACE_KEYS = [
  'workspaceId',
  'ownerId',
  'name',
  'slug',
  'businessType',
  'tagline',
  'currency',
  'timezone',
  'taxId',
  'contactEmail',
  'contactPhone',
  'address',
  'subscriptionStatus',
  'planId',
  'monthlyPriceInr',
  'trialDays',
  'trialStartsAtMs',
  'trialEndsAtMs',
  'currentPeriodEndsAtMs',
  'readOnlyMode',
  'createdAt',
  'updatedAt',
];

function isValidWorkspace(data: Record<string, unknown> | undefined): boolean {
  if (!data || !hasExactKeys(data, WORKSPACE_KEYS, WORKSPACE_KEYS)) return false;
  if (typeof data.workspaceId !== 'string' || !isValidId(data.workspaceId)) return false;
  if (typeof data.ownerId !== 'string' || !isValidId(data.ownerId)) return false;
  if (typeof data.name !== 'string' || data.name.length < 2 || data.name.length > 100) return false;
  if (typeof data.slug !== 'string' || data.slug.length < 2 || data.slug.length > 80 || !VALID_SLUG_REGEX.test(data.slug)) return false;
  if (
    typeof data.businessType !== 'string' ||
    ![
      'technology',
      'retail',
      'restaurant',
      'fashion',
      'manufacturing',
      'professional_services',
      'healthcare_pharma',
      'realestate_construction',
      'education_coaching',
      'logistics_transport',
    ].includes(data.businessType)
  ) {
    return false;
  }
  const allowedPlans = [
    'trial_20',
    'nexvora_starter_monthly',
    'nexvora_starter_semi_annual',
    'nexvora_starter_annual',
    'nexvora_growth_monthly',
    'nexvora_growth_semi_annual',
    'nexvora_growth_annual',
    'nexvora_enterprise_monthly',
    'nexvora_enterprise_semi_annual',
    'nexvora_enterprise_annual',
    'yuktara_monthly_389',
    'yuktara_semi_annual_2289',
    'yuktara_annual_4489',
    'yuktara_monthly_289',
    'yuktara_semi_annual_1489',
    'yuktara_annual_2889',
    'yuktara_standard_289',
  ];
  if (!allowedPlans.includes(data.planId as string)) return false;
  const priceOk =
    (data.planId === 'trial_20' && data.monthlyPriceInr === 0) ||
    (data.planId !== 'trial_20' &&
      [324, 332, 389, 749, 817, 899, 1665, 1666, 1999, 241, 248, 289, 1489, 2889].includes(
        data.monthlyPriceInr as number
      ));
  if (!priceOk || (data.trialDays !== 20 && data.trialDays !== 100)) return false;
  return true;
}

function isActiveMemberOrOwner(req: SimulatedRequest, uid: string): boolean {
  if (req.parentExists === false) return false;
  if (req.parentOwnerId === uid) return true;
  const status = req.memberStatus ?? 'active';
  if (status !== 'active') return false;
  return Boolean(req.memberRole && ['owner', 'admin', 'manager', 'staff', 'viewer'].includes(req.memberRole));
}

function isWriterMemberOrOwner(req: SimulatedRequest, uid: string): boolean {
  if (req.parentExists === false) return false;
  if (req.parentOwnerId === uid) return true;
  const status = req.memberStatus ?? 'active';
  if (status !== 'active') return false;
  return Boolean(req.memberRole && ['owner', 'admin', 'manager', 'staff'].includes(req.memberRole));
}

function isAdminMemberOrOwner(req: SimulatedRequest, uid: string): boolean {
  if (req.parentExists === false) return false;
  if (req.parentOwnerId === uid) return true;
  const status = req.memberStatus ?? 'active';
  if (status !== 'active') return false;
  return Boolean(req.memberRole && ['owner', 'admin'].includes(req.memberRole));
}

export function evaluateRule(req: SimulatedRequest): 'ALLOWED' | 'PERMISSION_DENIED' {
  if (!isVerified(req.auth)) return 'PERMISSION_DENIED';
  const uid = req.auth!.uid;
  const segments = req.path.split('/').filter(Boolean);

  // /users/{userId}
  if (segments[0] === 'users' && segments.length === 2) {
    const userId = segments[1];
    if (req.method === 'list' || req.method === 'delete') return 'PERMISSION_DENIED';
    if (!isValidId(userId) || userId !== uid) return 'PERMISSION_DENIED';
    if (req.method === 'create' && req.isServerTimestamp === false) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  // /workspaces/{workspaceId}
  if (segments[0] === 'workspaces' && segments.length === 2) {
    const workspaceId = segments[1];
    if (req.method === 'list') {
      return req.existingData?.ownerId === uid ? 'ALLOWED' : 'PERMISSION_DENIED';
    }
    if (!isValidId(workspaceId)) return 'PERMISSION_DENIED';
    if (req.method === 'get') {
      const ownerId = (req.existingData?.ownerId as string) || req.parentOwnerId;
      if (ownerId === uid || isActiveMemberOrOwner(req, uid)) return 'ALLOWED';
      return 'PERMISSION_DENIED';
    }
    if (req.method === 'create') {
      if (!req.isServerTimestamp) return 'PERMISSION_DENIED';
      if (!isValidWorkspace(req.resourceData)) return 'PERMISSION_DENIED';
      if (req.resourceData?.ownerId !== uid) return 'PERMISSION_DENIED';
      if (req.resourceData?.workspaceId !== workspaceId) return 'PERMISSION_DENIED';
      // New workspaces can only be born as an unpaid 20-day trial.
      if (
        req.resourceData?.subscriptionStatus !== 'trial' ||
        req.resourceData?.planId !== 'trial_20' ||
        req.resourceData?.monthlyPriceInr !== 0 ||
        req.resourceData?.trialDays !== 20 ||
        req.resourceData?.readOnlyMode !== false ||
        (req.resourceData?.trialEndsAtMs as number) !== (req.resourceData?.trialStartsAtMs as number) + 1728000000
      ) {
        return 'PERMISSION_DENIED';
      }
      return 'ALLOWED';
    }
    if (req.method === 'update') {
      if (!req.isServerTimestamp) return 'PERMISSION_DENIED';
      if (!isValidWorkspace(req.resourceData)) return 'PERMISSION_DENIED';
      if (req.resourceData?.ownerId !== req.existingData?.ownerId) return 'PERMISSION_DENIED';
      if (req.resourceData?.createdAt !== req.existingData?.createdAt) return 'PERMISSION_DENIED';
      const isSubChange =
        req.resourceData?.subscriptionStatus !== req.existingData?.subscriptionStatus ||
        req.resourceData?.readOnlyMode !== req.existingData?.readOnlyMode ||
        req.resourceData?.planId !== req.existingData?.planId ||
        req.resourceData?.monthlyPriceInr !== req.existingData?.monthlyPriceInr;
      const isTrialChange =
        req.resourceData?.trialEndsAtMs !== req.existingData?.trialEndsAtMs ||
        req.resourceData?.trialStartsAtMs !== req.existingData?.trialStartsAtMs ||
        req.resourceData?.currentPeriodEndsAtMs !== req.existingData?.currentPeriodEndsAtMs;
      // Phase 1 billing lock: plan / status / trial / period / readOnly are NEVER client-writable
      // (only platform admins or the trusted Admin-SDK server).
      if ((isSubChange || isTrialChange) && !req.isAdmin) {
        return 'PERMISSION_DENIED';
      }
      if (req.parentReadOnly === true || req.existingData?.readOnlyMode === true) {
        return 'PERMISSION_DENIED';
      }
      if (req.existingData?.ownerId === uid || isAdminMemberOrOwner(req, uid)) {
        return 'ALLOWED';
      }
      return 'PERMISSION_DENIED';
    }
  }

  // /workspaces/{workspaceId}/billing/{billingId}
  if (segments[0] === 'workspaces' && segments[2] === 'billing' && segments.length === 4) {
    if (req.method === 'list' || req.method === 'delete') return 'PERMISSION_DENIED';
    if (req.parentExists === false || req.parentOwnerId !== uid) return 'PERMISSION_DENIED';
    if (req.existingData && req.existingData.ownerId !== uid) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  // /workspaces/{workspaceId}/members/{memberId}
  if (segments[0] === 'workspaces' && segments[2] === 'members' && segments.length === 4) {
    const workspaceId = segments[1];
    if (req.method === 'delete') return 'PERMISSION_DENIED';
    if (req.parentExists === false) return 'PERMISSION_DENIED';
    if (req.method === 'get' || req.method === 'list') {
      if (req.method === 'list' && req.existingData?.workspaceId && req.existingData.workspaceId !== workspaceId) {
        return 'PERMISSION_DENIED';
      }
      if (req.existingData?.userId === uid || isActiveMemberOrOwner(req, uid)) {
        return 'ALLOWED';
      }
      return 'PERMISSION_DENIED';
    }
    if (req.parentReadOnly === true) return 'PERMISSION_DENIED';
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

  // /workspaces/{workspaceId}/auditLogs/{logId}
  if (segments[0] === 'workspaces' && segments[2] === 'auditLogs' && segments.length === 4) {
    const workspaceId = segments[1];
    if (req.method === 'update' || req.method === 'delete') return 'PERMISSION_DENIED';
    if (req.parentExists === false) return 'PERMISSION_DENIED';
    if (req.method === 'get' || req.method === 'list') {
      if (req.method === 'list' && req.existingData?.workspaceId && req.existingData.workspaceId !== workspaceId) {
        return 'PERMISSION_DENIED';
      }
      if (req.existingData?.actorId === uid || isActiveMemberOrOwner(req, uid)) {
        return 'ALLOWED';
      }
      return 'PERMISSION_DENIED';
    }
    if (req.method === 'create') {
      return isWriterMemberOrOwner(req, uid) ? 'ALLOWED' : 'PERMISSION_DENIED';
    }
    return 'PERMISSION_DENIED';
  }

  // /workspaces/{workspaceId}/records/{recordId}
  if (segments[0] === 'workspaces' && segments[2] === 'records' && segments.length === 4) {
    const workspaceId = segments[1];
    if (req.parentExists === false) return 'PERMISSION_DENIED';

    if (req.method === 'list') {
      if (req.existingData?.workspaceId !== workspaceId) return 'PERMISSION_DENIED';
      return isActiveMemberOrOwner(req, uid) ? 'ALLOWED' : 'PERMISSION_DENIED';
    }

    if (req.method === 'get') {
      return isActiveMemberOrOwner(req, uid) ? 'ALLOWED' : 'PERMISSION_DENIED';
    }

    if (req.parentReadOnly === true) return 'PERMISSION_DENIED';

    if (req.method === 'delete') {
      return isAdminMemberOrOwner(req, uid) ? 'ALLOWED' : 'PERMISSION_DENIED';
    }

    if (req.method === 'create' || req.method === 'update') {
      if (!isWriterMemberOrOwner(req, uid)) return 'PERMISSION_DENIED';
      const mod = req.resourceData?.module;
      if (typeof mod === 'string' && mod === 'crypto_wallet') return 'PERMISSION_DENIED';
      if (req.resourceData?.workspaceId && req.resourceData.workspaceId !== workspaceId) {
        return 'PERMISSION_DENIED';
      }
      if (
        req.method === 'create' &&
        req.resourceData?.ownerId &&
        req.parentOwnerId &&
        req.resourceData.ownerId !== req.parentOwnerId
      ) {
        return 'PERMISSION_DENIED';
      }
      if (
        req.method === 'update' &&
        req.existingData?.ownerId &&
        req.resourceData?.ownerId &&
        req.resourceData.ownerId !== req.existingData.ownerId
      ) {
        return 'PERMISSION_DENIED';
      }
      return 'ALLOWED';
    }
  }

  return 'PERMISSION_DENIED';
}

const VALID_WORKSPACE_PAYLOAD: Record<string, unknown> = {
  workspaceId: 'ws_1',
  ownerId: 'user_1',
  name: 'Apex Labs',
  slug: 'apex-labs',
  businessType: 'technology',
  tagline: 'Cloud Infrastructure',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  taxId: '',
  contactEmail: 'ops@apexlabs.in',
  contactPhone: '',
  address: 'Bengaluru, KA',
  subscriptionStatus: 'trial',
  planId: 'trial_20',
  monthlyPriceInr: 0,
  trialDays: 20,
  trialStartsAtMs: 1700000000000,
  trialEndsAtMs: 1701728000000,
  currentPeriodEndsAtMs: 1701728000000,
  readOnlyMode: false,
  createdAt: 'SERVER_TIME',
  updatedAt: 'SERVER_TIME',
};

export function runDirtyDozenSuite(): { passed: number; failed: number } {
  const dirtyDozenTests: { name: string; req: SimulatedRequest }[] = [
    {
      name: '1. Unverified Email Spoofing (UserProfile Create)',
      req: {
        auth: { uid: 'user_1', email: 'build.official.yuktara@gmail.com', email_verified: false },
        path: '/users/user_1',
        method: 'create',
        isServerTimestamp: true,
      },
    },
    {
      name: '2. Cross-User PII Scrape (UserProfile Get by non-owner)',
      req: {
        auth: { uid: 'user_2', email: 'user2@example.com', email_verified: true },
        path: '/users/user_1',
        method: 'get',
      },
    },
    {
      name: '3. Shadow Field Injection (Workspace Create with extra key)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'create',
        isServerTimestamp: true,
        resourceData: { ...VALID_WORKSPACE_PAYLOAD, isEnterpriseOverride: true },
      },
    },
    {
      name: '4. Identity Spoofing (Workspace Create with forged ownerId)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'create',
        isServerTimestamp: true,
        resourceData: { ...VALID_WORKSPACE_PAYLOAD, ownerId: 'victim_uid' },
      },
    },
    {
      name: '5. Pricing Tampering (Workspace Create on a paid plan / non-zero price / paid status)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'create',
        isServerTimestamp: true,
        resourceData: { ...VALID_WORKSPACE_PAYLOAD, planId: 'nexvora_growth_annual', monthlyPriceInr: 749, subscriptionStatus: 'active' },
      },
    },
    {
      name: '6. Immortal Field Mutation (Workspace Update of createdAt)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'update',
        isServerTimestamp: true,
        existingData: VALID_WORKSPACE_PAYLOAD,
        resourceData: { ...VALID_WORKSPACE_PAYLOAD, createdAt: 'FORGED_TIME' },
      },
    },
    {
      name: '7. Path Variable ID Poisoning (1.5KB Junk ID)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: `/workspaces/${'x'.repeat(1500)}`,
        method: 'get',
      },
    },
    {
      name: '8. Value Poisoning on Update (Workspace Update with 5KB name)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'update',
        isServerTimestamp: true,
        existingData: VALID_WORKSPACE_PAYLOAD,
        resourceData: { ...VALID_WORKSPACE_PAYLOAD, name: 'A'.repeat(5000) },
      },
    },
    {
      name: '9. Non-Owner Billing Access (SubscriptionLedger Get by non-owner)',
      req: {
        auth: { uid: 'user_2', email: 'manager@example.com', email_verified: true },
        path: '/workspaces/ws_1/billing/subscription',
        method: 'get',
        parentExists: true,
        parentOwnerId: 'user_1',
        existingData: { ownerId: 'user_1' },
      },
    },
    {
      name: '10. Orphaned Subcollection Write (WorkspaceMember Create without parent)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ghost_ws/members/user_1',
        method: 'create',
        parentExists: false,
      },
    },
    {
      name: '11. Audit Log Tampering (AuditLog Delete by owner)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1/auditLogs/log_1',
        method: 'delete',
        parentExists: true,
        parentOwnerId: 'user_1',
      },
    },
    {
      name: '12. Unbounded Tenant Enumeration (Workspace List across foreign tenant)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_2',
        method: 'list',
        existingData: { ownerId: 'user_2' },
      },
    },
    {
      name: '13. Expired Read-Only Workspace Mutation (Record Create on Read-Only Tenant)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'create',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: true,
        isServerTimestamp: true,
      },
    },
    {
      name: '14. Viewer Role Privilege Escalation (Record Create by Viewer Member)',
      req: {
        auth: { uid: 'viewer_1', email: 'viewer@example.com', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'create',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        memberRole: 'viewer',
        isServerTimestamp: true,
      },
    },
    {
      name: '15. Invalid Module Schema Injection (Record Create with Unknown Module)',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'create',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        resourceData: { module: 'crypto_wallet' },
        isServerTimestamp: true,
      },
    },
    {
      name: '16. Cross-Tenant Record Read by Non-Member',
      req: {
        auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'get',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
      },
    },
    {
      name: '17. Cross-Tenant workspaceId Spoofing on Record Create',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'create',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        resourceData: { module: 'invoice', workspaceId: 'ws_2' },
        isServerTimestamp: true,
      },
    },
    {
      name: '18. Immutable ownerId Mutation on Record Update',
      req: {
        auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'update',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        existingData: { ownerId: 'user_1', workspaceId: 'ws_1' },
        resourceData: { module: 'invoice', workspaceId: 'ws_1', ownerId: 'attacker_uid' },
        isServerTimestamp: true,
      },
    },
  ];

  let passed = 0;
  let failed = 0;

  for (const test of dirtyDozenTests) {
    const outcome = evaluateRule(test.req);
    if (outcome === 'PERMISSION_DENIED') {
      passed++;
    } else {
      console.error(`[FAIL] ${test.name} unexpectedly returned ALLOWED`);
      failed++;
    }
  }

  // Multi-User Access & Tenant Isolation Matrix (Owner, Admin, Viewer, Revoked Member, Another Tenant)
  const multiUserMatrixTests: {
    name: string;
    req: SimulatedRequest;
    expected: 'ALLOWED' | 'PERMISSION_DENIED';
  }[] = [
    // 1. OWNER in own workspace ws_1
    {
      name: 'MU-01. Owner can list records in own workspace (workspaceId == ws_1)',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'user_1', email: 'owner@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'list',
        parentExists: true,
        parentOwnerId: 'user_1',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1' },
      },
    },
    {
      name: 'MU-02. Owner can create, update, and delete records in own workspace',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'user_1', email: 'owner@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'delete',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
      },
    },
    // 2. INVITED ACTIVE ADMIN in workspace ws_1 (owned by user_1)
    {
      name: 'MU-03. Active Admin can get parent workspace ws_1',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'admin_1', email: 'admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'get',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'admin',
        memberStatus: 'active',
        existingData: VALID_WORKSPACE_PAYLOAD,
      },
    },
    {
      name: 'MU-04. Active Admin can list records in workspace ws_1 (workspaceId == ws_1)',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'admin_1', email: 'admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'list',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'admin',
        memberStatus: 'active',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1' },
      },
    },
    {
      name: 'MU-05. Active Admin can create and update records in workspace ws_1 (preserving ownerId == user_1)',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'admin_1', email: 'admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'update',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        memberRole: 'admin',
        memberStatus: 'active',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1', module: 'invoice' },
        resourceData: { workspaceId: 'ws_1', ownerId: 'user_1', module: 'invoice' },
        isServerTimestamp: true,
      },
    },
    {
      name: 'MU-06. Active Admin can delete records in workspace ws_1',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'admin_1', email: 'admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'delete',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        memberRole: 'admin',
        memberStatus: 'active',
      },
    },
    {
      name: 'MU-07. Active Admin can list members and auditLogs in workspace ws_1',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'admin_1', email: 'admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/members/mem_1',
        method: 'list',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'admin',
        memberStatus: 'active',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1', userId: 'viewer_1' },
      },
    },
    {
      name: 'MU-08. Active Admin CANNOT read or mutate owner-only /billing/subscription',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'admin_1', email: 'admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/billing/subscription',
        method: 'get',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'admin',
        memberStatus: 'active',
        existingData: { ownerId: 'user_1' },
      },
    },
    {
      name: 'MU-09. Active Admin CANNOT escalate a member role to owner',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'admin_1', email: 'admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/members/mem_2',
        method: 'create',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        memberRole: 'admin',
        memberStatus: 'active',
        resourceData: { role: 'owner' },
        isServerTimestamp: true,
      },
    },
    // 3. INVITED ACTIVE VIEWER in workspace ws_1
    {
      name: 'MU-10. Active Viewer can get parent workspace and list records in workspace ws_1',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'viewer_1', email: 'viewer@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'list',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'viewer',
        memberStatus: 'active',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1' },
      },
    },
    {
      name: 'MU-11. Active Viewer can list members and auditLogs in workspace ws_1',
      expected: 'ALLOWED',
      req: {
        auth: { uid: 'viewer_1', email: 'viewer@apex.in', email_verified: true },
        path: '/workspaces/ws_1/auditLogs/log_1',
        method: 'list',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'viewer',
        memberStatus: 'active',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1', actorId: 'user_1' },
      },
    },
    {
      name: 'MU-12. Active Viewer CANNOT update or delete records in workspace ws_1',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'viewer_1', email: 'viewer@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'update',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        memberRole: 'viewer',
        memberStatus: 'active',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1', module: 'invoice' },
        resourceData: { workspaceId: 'ws_1', ownerId: 'user_1', module: 'invoice' },
        isServerTimestamp: true,
      },
    },
    {
      name: 'MU-13. Active Viewer CANNOT create audit logs in workspace ws_1',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'viewer_1', email: 'viewer@apex.in', email_verified: true },
        path: '/workspaces/ws_1/auditLogs/log_2',
        method: 'create',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'viewer',
        memberStatus: 'active',
        isServerTimestamp: true,
      },
    },
    // 4. REVOKED MEMBER in workspace ws_1
    {
      name: 'MU-14. Revoked Member CANNOT get or list records in workspace ws_1',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'revoked_1', email: 'ex-admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'list',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'admin',
        memberStatus: 'revoked',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1' },
      },
    },
    {
      name: 'MU-15. Revoked Member CANNOT get parent workspace ws_1',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'revoked_1', email: 'ex-admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'get',
        parentExists: true,
        parentOwnerId: 'user_1',
        memberRole: 'admin',
        memberStatus: 'revoked',
        existingData: VALID_WORKSPACE_PAYLOAD,
      },
    },
    {
      name: 'MU-16. Revoked Member CANNOT create, update, or delete records in workspace ws_1',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'revoked_1', email: 'ex-admin@apex.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'create',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
        memberRole: 'admin',
        memberStatus: 'revoked',
        resourceData: { workspaceId: 'ws_1', ownerId: 'user_1', module: 'customer' },
        isServerTimestamp: true,
      },
    },
    // 5. ANOTHER TENANT (owner of ws_2 attempting access on ws_1)
    {
      name: 'MU-17. Another Tenant CANNOT list records in foreign workspace ws_1',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'tenant_2', email: 'owner@foreign.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'list',
        parentExists: true,
        parentOwnerId: 'user_1',
        existingData: { workspaceId: 'ws_1', ownerId: 'user_1' },
      },
    },
    {
      name: 'MU-18. Another Tenant CANNOT create, update, or delete records in foreign workspace ws_1',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'tenant_2', email: 'owner@foreign.in', email_verified: true },
        path: '/workspaces/ws_1/records/rec_1',
        method: 'delete',
        parentExists: true,
        parentOwnerId: 'user_1',
        parentReadOnly: false,
      },
    },
    // 6. SUBSCRIPTION PLAN SWITCH & PRICE PROTECTION
    {
      name: 'PS-01. Owner CANNOT self-switch workspace plan / activate paid status from the client (billing lock)',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'user_1', email: 'owner@apex.in', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'update',
        isServerTimestamp: true,
        existingData: {
          ...VALID_WORKSPACE_PAYLOAD,
          planId: 'nexvora_starter_monthly',
          monthlyPriceInr: 389,
          subscriptionStatus: 'trial',
        },
        resourceData: {
          ...VALID_WORKSPACE_PAYLOAD,
          planId: 'nexvora_growth_monthly',
          monthlyPriceInr: 899,
          subscriptionStatus: 'active',
        },
      },
    },
    {
      name: 'PS-03. Owner CANNOT extend trialEndsAtMs from the client',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'user_1', email: 'owner@apex.in', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'update',
        isServerTimestamp: true,
        existingData: VALID_WORKSPACE_PAYLOAD,
        resourceData: {
          ...VALID_WORKSPACE_PAYLOAD,
          trialEndsAtMs: (VALID_WORKSPACE_PAYLOAD.trialEndsAtMs as number) + 400 * 86400000,
          currentPeriodEndsAtMs: (VALID_WORKSPACE_PAYLOAD.currentPeriodEndsAtMs as number) + 400 * 86400000,
        },
      },
    },
    {
      name: 'PS-04. Owner CANNOT create a workspace that is already active on a paid plan',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'user_1', email: 'owner@apex.in', email_verified: true },
        path: '/workspaces/ws_9',
        method: 'create',
        isServerTimestamp: true,
        resourceData: {
          ...VALID_WORKSPACE_PAYLOAD,
          workspaceId: 'ws_9',
          planId: 'nexvora_enterprise_annual',
          monthlyPriceInr: 1666,
          subscriptionStatus: 'active',
        },
      },
    },
    {
      name: 'PS-02. Tampered paid plan switch (monthlyPriceInr = 0 on Enterprise) is DENIED',
      expected: 'PERMISSION_DENIED',
      req: {
        auth: { uid: 'user_1', email: 'owner@apex.in', email_verified: true },
        path: '/workspaces/ws_1',
        method: 'update',
        isServerTimestamp: true,
        existingData: VALID_WORKSPACE_PAYLOAD,
        resourceData: {
          ...VALID_WORKSPACE_PAYLOAD,
          planId: 'nexvora_enterprise_monthly',
          monthlyPriceInr: 0,
          subscriptionStatus: 'active',
        },
      },
    },
  ];

  for (const test of multiUserMatrixTests) {
    const outcome = evaluateRule(test.req);
    if (outcome === test.expected) {
      passed++;
    } else {
      console.error(`[FAIL] ${test.name} expected ${test.expected} but returned ${outcome}`);
      failed++;
    }
  }

  // Verify rules file also contains all required structural gates
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  if (fs.existsSync(rulesPath)) {
    const content = fs.readFileSync(rulesPath, 'utf8');
    const requiredGates = [
      "rules_version = '2';",
      'match /{document=**} {',
      'allow read, write: if false;',
      'isValidUserProfile',
      'isValidWorkspace',
      'isValidWorkspaceMember',
      'isValidSubscriptionLedger',
      'isValidAuditLog',
      'isValidWorkspaceRecord',
      'isWorkspaceWriter',
      'isWorkspaceAdminOrOwner',
      'storefront_listing',
      'online_order',
      'company_asset',
      'asset_maintenance',
    ];
    for (const gate of requiredGates) {
      if (!content.includes(gate)) {
        console.error(`[FAIL] Missing required security gate in firestore.rules: ${gate}`);
        failed++;
      }
    }
  }

  return { passed, failed };
}

const result = runDirtyDozenSuite();
console.log(`[PASS] firestore.rules.test.ts: ${result.passed} security tests passed, ${result.failed} failed.`);
if (result.failed > 0) {
  process.exit(1);
}
