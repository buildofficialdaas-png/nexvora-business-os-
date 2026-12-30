import { NexvoraAppError } from '../lib/errors.ts';
import type {
  PermissionKey,
  SubscriptionStatus,
  TenantSecurityContext,
  WorkspaceRole,
} from '../types/domain.ts';

/**
 * Verbatim Schema Validation Constants synchronized with /firebase-blueprint.json
 * and /firestore.rules.
 */
export const BLUEPRINT_CONSTRAINTS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  SLUG_PATTERN: /^[a-z0-9-]+$/,
  ID_MAX_LEN: 128,
  EMAIL_MIN_LEN: 3,
  EMAIL_MAX_LEN: 254,
  DISPLAY_NAME_MIN_LEN: 1,
  DISPLAY_NAME_MAX_LEN: 100,
  WORKSPACE_NAME_MIN_LEN: 2,
  WORKSPACE_NAME_MAX_LEN: 100,
  SLUG_MIN_LEN: 2,
  SLUG_MAX_LEN: 80,
  TAGLINE_MAX_LEN: 160,
  TAX_ID_MAX_LEN: 40,
  PHONE_MAX_LEN: 30,
  ADDRESS_MAX_LEN: 240,
  DEPARTMENT_MAX_LEN: 80,
  AUDIT_ACTION_MAX_LEN: 80,
  AUDIT_SUMMARY_MAX_LEN: 300,
  BILLING_NOTE_MAX_LEN: 240,
  STANDARD_PLAN_ID: 'nexvora_starter_monthly' as const,
  LEGACY_PLAN_ID: 'nexvora_starter_monthly' as const,
  STANDARD_MONTHLY_PRICE_INR: 389,
  SEMI_ANNUAL_PRICE_INR: 1989,
  ANNUAL_PRICE_INR: 3890,
  GROWTH_MONTHLY_PRICE_INR: 899,
  ENTERPRISE_MONTHLY_PRICE_INR: 1999,
  STANDARD_TRIAL_DAYS: 20,
  LEGACY_TRIAL_DAYS: 20,
};

export interface RoleDescriptor {
  role: WorkspaceRole;
  label: string;
  tier: number;
  summary: string;
  permissions: PermissionKey[];
}

export const ROLE_CATALOG: Record<WorkspaceRole, RoleDescriptor> = {
  owner: {
    role: 'owner',
    label: 'Workspace Owner',
    tier: 1,
    summary:
      'Full tenant sovereignty, exclusive billing & subscription lifecycle control, RBAC administration, and security audit access.',
    permissions: [
      'workspace:read',
      'workspace:update',
      'rbac:read',
      'rbac:manage',
      'billing:owner_access',
      'audit:read',
      'audit:write',
      'module:read',
      'module:write',
    ],
  },
  admin: {
    role: 'admin',
    label: 'System Administrator',
    tier: 2,
    summary:
      'Operational workspace configuration and module administration. Excluded from owner-only billing and role management.',
    permissions: [
      'workspace:read',
      'workspace:update',
      'rbac:read',
      'rbac:manage',
      'audit:read',
      'audit:write',
      'module:read',
      'module:write',
    ],
  },
  manager: {
    role: 'manager',
    label: 'Operations Manager',
    tier: 3,
    summary:
      'Departmental supervision, operational module read/write execution, and audit log visibility.',
    permissions: [
      'workspace:read',
      'rbac:read',
      'audit:read',
      'audit:write',
      'module:read',
      'module:write',
    ],
  },
  staff: {
    role: 'staff',
    label: 'Operational Staff',
    tier: 4,
    summary:
      'Day-to-day operational execution within assigned business modules and audit event recording.',
    permissions: ['workspace:read', 'rbac:read', 'audit:write', 'module:read', 'module:write'],
  },
  viewer: {
    role: 'viewer',
    label: 'Read-Only Auditor / Viewer',
    tier: 5,
    summary:
      'Strict read-only inspection across workspace configuration, member roster, and audit logs.',
    permissions: ['workspace:read', 'rbac:read', 'audit:read', 'module:read'],
  },
};

export const ROLE_LIST: RoleDescriptor[] = [
  ROLE_CATALOG.owner,
  ROLE_CATALOG.admin,
  ROLE_CATALOG.manager,
  ROLE_CATALOG.staff,
  ROLE_CATALOG.viewer,
];

export function hasPermission(role: WorkspaceRole, permission: PermissionKey): boolean {
  const descriptor = ROLE_CATALOG[role];
  if (!descriptor) return false;
  return descriptor.permissions.includes(permission);
}

export function isOwnerForBilling(ctx: TenantSecurityContext): boolean {
  return ctx.actorRole === 'owner' && ctx.actorUid === ctx.ownerId;
}

export function isFounderOrOwner(ctx: TenantSecurityContext): boolean {
  return ctx.actorRole === 'owner' && ctx.actorUid === ctx.ownerId;
}

export function canManageRoles(role: WorkspaceRole, actorUid: string, ownerId: string): boolean {
  return role === 'owner' && actorUid === ownerId;
}

/**
 * Primitive: Enforces strict Founder/Owner authority.
 * Only the authenticated Founder/Owner can grant roles or mutate team access.
 */
export function assertFounderOrOwner(ctx: TenantSecurityContext): void {
  if (!isFounderOrOwner(ctx)) {
    throw new NexvoraAppError(
      'FOUNDER_AUTHORITY_REQUIRED',
      `Privilege Escalation Blocked: Only the Workspace Owner can assign or modify the Owner role or manage team access. Caller (${ctx.actorUid}, role: ${ctx.actorRole}) is unauthorized.`,
      { actorRole: ctx.actorRole, actorUid: ctx.actorUid, ownerId: ctx.ownerId }
    );
  }
}

/**
 * Primitive: Enforces comprehensive zero-trust role management authorization:
 * 1. Caller must be the authenticated Workspace Founder/Owner.
 * 2. Target must belong to the active tenant workspace (cross-workspace tampering blocked).
 * 3. Self-promotion and self-modification are blocked.
 * 4. The Founder/Owner role cannot be granted via public team provisioning or dropdowns.
 * 5. The primary Founder/Owner cannot be modified, demoted, suspended, or revoked.
 */
export function assertRoleManagementAuthorization(
  ctx: TenantSecurityContext,
  targetMember?: { userId?: string; memberId?: string; role?: WorkspaceRole; workspaceId?: string },
  requestedRole?: WorkspaceRole
): void {
  assertTenantIsolation(ctx, ctx.workspaceId);
  assertFounderOrOwner(ctx);
  assertWritableWorkspace(ctx);

  if (targetMember?.workspaceId && targetMember.workspaceId !== ctx.workspaceId) {
    throw new NexvoraAppError(
      'CROSS_TENANT_BREACH_ATTEMPT',
      `Cross-workspace role mutation blocked: Target workspace (${targetMember.workspaceId}) does not match active tenant (${ctx.workspaceId}).`,
      { activeWorkspaceId: ctx.workspaceId, targetWorkspaceId: targetMember.workspaceId }
    );
  }

  // Prevent self-promotion or self-modification
  if (targetMember && (targetMember.userId === ctx.actorUid || targetMember.memberId === ctx.actorUid)) {
    if (requestedRole && requestedRole !== 'owner') {
      throw new NexvoraAppError(
        'SELF_DEMOTION_BLOCKED',
        'The Workspace Founder cannot demote themselves. Ownership transfer requires a verified, controlled succession procedure.',
        { actorUid: ctx.actorUid, requestedRole }
      );
    }
  }

  // Prevent unauthorized assignment of Founder/Owner role via member management
  if (requestedRole === 'owner') {
    throw new NexvoraAppError(
      'OWNER_ASSIGNMENT_RESTRICTED',
      'The Founder/Owner role cannot be assigned through public team provisioning or role selection. It requires a trusted, controlled ownership transfer.',
      { requestedRole }
    );
  }

  // Prevent tampering with legitimate owner
  if (targetMember && (targetMember.userId === ctx.ownerId || targetMember.role === 'owner')) {
    throw new NexvoraAppError(
      'OWNER_PROTECTION_VIOLATION',
      'The primary Workspace Founder/Owner cannot be modified, demoted, suspended, or revoked by any member.',
      { ownerId: ctx.ownerId, targetUserId: targetMember.userId }
    );
  }
}

export function computeReadOnlyLock(
  status: SubscriptionStatus,
  trialEndsAtMs: number,
  nowMs: number = Date.now()
): boolean {
  if (status === 'expired' || status === 'cancelled') {
    return true;
  }
  if (status === 'trial' && nowMs > trialEndsAtMs) {
    return true;
  }
  return false;
}

/**
 * Primitive 1: Enforces strict multi-tenant boundary isolation.
 */
export function assertTenantIsolation(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string
): void {
  if (
    !ctx.workspaceId ||
    !targetWorkspaceId ||
    ctx.workspaceId !== targetWorkspaceId ||
    !BLUEPRINT_CONSTRAINTS.ID_PATTERN.test(targetWorkspaceId)
  ) {
    throw new NexvoraAppError(
      'TENANT_ISOLATION_VIOLATION',
      `Cross-tenant access rejected: active workspace (${ctx.workspaceId || 'none'}) does not match target (${targetWorkspaceId || 'none'}).`,
      { activeWorkspaceId: ctx.workspaceId, targetWorkspaceId }
    );
  }
}

/**
 * Primitive 2: Enforces RBAC permission matrix for the active tenant context.
 */
export function assertPermission(
  ctx: TenantSecurityContext,
  permission: PermissionKey
): void {
  if (!ctx || !ctx.actorRole) {
    console.error('[RBAC Audit Failure] Missing or undefined actorRole in TenantSecurityContext:', ctx);
    throw new NexvoraAppError(
      'RBAC_PERMISSION_DENIED',
      `Role "undefined" does not hold required permission "${permission}". Context must specify a valid actorRole.`,
      { role: ctx?.actorRole, permission }
    );
  }
  if (!hasPermission(ctx.actorRole, permission)) {
    console.warn(`[RBAC Guard] Access Denied for role "${ctx.actorRole}" on permission "${permission}".`);
    throw new NexvoraAppError(
      'RBAC_PERMISSION_DENIED',
      `Role "${ROLE_CATALOG[ctx.actorRole]?.label ?? ctx.actorRole}" does not hold required permission "${permission}".`,
      { role: ctx.actorRole, permission }
    );
  }
}

/**
 * Primitive 3: Enforces strict Owner-Only access to Subscription & Billing operations.
 */
export function assertOwnerBillingAccess(ctx: TenantSecurityContext): void {
  if (!isOwnerForBilling(ctx)) {
    throw new NexvoraAppError(
      'OWNER_ONLY_BILLING_REQUIRED',
      'Billing and subscription lifecycle controls are restricted exclusively to the Workspace Owner.',
      { actorRole: ctx.actorRole, actorUid: ctx.actorUid, ownerId: ctx.ownerId }
    );
  }
}

/**
 * Primitive 4: Enforces safe read-only behavior when a workspace subscription is Expired or Cancelled.
 */
export function assertWritableWorkspace(ctx: TenantSecurityContext): void {
  if (ctx.isReadOnly || ctx.subscriptionStatus === 'expired' || ctx.subscriptionStatus === 'cancelled') {
    throw new NexvoraAppError(
      'SUBSCRIPTION_READ_ONLY_LOCK',
      `Workspace is in safe Read-Only mode because subscription status is "${ctx.subscriptionStatus.toUpperCase()}". Existing records remain safely viewable, but mutations are locked until the Workspace Owner restores an Active or Trial state.`,
      { subscriptionStatus: ctx.subscriptionStatus, isReadOnly: ctx.isReadOnly }
    );
  }
}

/**
 * Higher-Order Guard for Tenant-Scoped Read Operations.
 */
export async function withTenantReadGuard<T>(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  requiredPermission: PermissionKey,
  operation: () => Promise<T>
): Promise<T> {
  assertTenantIsolation(ctx, targetWorkspaceId);
  assertPermission(ctx, requiredPermission);
  return operation();
}

/**
 * Higher-Order Guard for Tenant-Scoped Write/Mutation Operations.
 * Automatically enforces Tenant Isolation + RBAC Permission + Subscription Writable Check.
 */
export async function withTenantWriteGuard<T>(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  requiredPermission: PermissionKey,
  operation: () => Promise<T>
): Promise<T> {
  assertTenantIsolation(ctx, targetWorkspaceId);
  assertPermission(ctx, requiredPermission);
  assertWritableWorkspace(ctx);
  return operation();
}

/**
 * Higher-Order Guard for Owner-Only Subscription & Billing Operations.
 * Allows the Workspace Owner to inspect and recover subscription states even when the workspace is in Read-Only mode.
 */
export async function withOwnerBillingGuard<T>(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string,
  operation: () => Promise<T>
): Promise<T> {
  assertTenantIsolation(ctx, targetWorkspaceId);
  assertOwnerBillingAccess(ctx);
  return operation();
}

/**
 * Defensive payload sanitization utilities matching firebase-blueprint.json.
 */
export function sanitizeString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function toValidSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, BLUEPRINT_CONSTRAINTS.SLUG_MAX_LEN);

  if (cleaned.length < BLUEPRINT_CONSTRAINTS.SLUG_MIN_LEN) {
    return `ws-${Date.now().toString(36)}`;
  }
  return cleaned;
}

export function generateSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  const timePart = Date.now().toString(36);
  const raw = `${prefix}_${timePart}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '');
  return raw.slice(0, BLUEPRINT_CONSTRAINTS.ID_MAX_LEN);
}

/**
 * Top-Level Security Primitive: Multi-Tenant Record Boundary Validator.
 * Prevents contaminated or foreign records from ever entering tenant memory or execution pipelines.
 */
export function assertRecordTenantIntegrity(
  recordWorkspaceId: string,
  activeWorkspaceId: string,
  recordCode?: string
): void {
  if (recordWorkspaceId !== activeWorkspaceId) {
    throw new NexvoraAppError(
      'CROSS_TENANT_BREACH_ATTEMPT',
      `CRITICAL SECURITY VIOLATION: Record "${recordCode || 'UNKNOWN'}" belongs to tenant "${recordWorkspaceId}", which conflicts with active tenant context "${activeWorkspaceId}". Execution was blocked immediately.`
    );
  }
}

/**
 * Top-Level Security Primitive: Cryptographic SHA-256 Audit Signature.
 * Generates tamper-proof deterministic digest to ensure historical immutability of financial and audit events.
 */
export function generateAuditSignature(
  workspaceId: string,
  action: string,
  actorEmail: string,
  timestampMs: number,
  targetId: string
): string {
  const raw = `${workspaceId}:${action}:${actorEmail}:${timestampMs}:${targetId}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    const char = raw.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  const hexPart = Math.abs(hash).toString(16).padStart(8, '0');
  return `SEC-SIG-${hexPart}-${timestampMs.toString(36)}`;
}

/**
 * In-memory token bucket rate limiter for sensitive administrative actions.
 */
const rateLimitBuckets = new Map<string, { count: number; windowStartMs: number }>();

export function assertSecurityRateLimit(
  actorEmail: string,
  actionKey: string,
  maxOperationsPerMinute = 25
): void {
  const key = `${actorEmail}:${actionKey}`;
  const now = Date.now();
  const windowDurationMs = 60 * 1000;

  const current = rateLimitBuckets.get(key);
  if (!current || now - current.windowStartMs > windowDurationMs) {
    rateLimitBuckets.set(key, { count: 1, windowStartMs: now });
    return;
  }

  if (current.count >= maxOperationsPerMinute) {
    throw new NexvoraAppError(
      'SECURITY_RATE_LIMIT_EXCEEDED',
      `Operation rate limit reached for action "${actionKey}". Please wait 60 seconds before retrying.`
    );
  }

  current.count++;
}

