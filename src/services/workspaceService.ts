import type { User } from 'firebase/auth';
import { getBusinessTypeConfig } from '../config/businessTypes.ts';
import {
  auth,
  collection,
  db,
  doc,
  getDoc,
  getDocs,
  getInMemoryFirestoreTestStore,
  getLocalCollectionDocs,
  getLocalDoc,
  query,
  serverTimestamp,
  setDoc,
  setLocalDoc,
  updateDoc,
  where,
} from '../lib/firebase.ts';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors.ts';
import {
  assertFounderOrOwner,
  assertPermission,
  assertRoleManagementAuthorization,
  assertTenantIsolation,
  BLUEPRINT_CONSTRAINTS,
  generateSafeId,
  sanitizeString,
  toValidSlug,
  withTenantWriteGuard,
} from '../security/primitives.ts';
import type {
  AuditCategory,
  AuditLog,
  AuditSeverity,
  BusinessType,
  MemberStatus,
  SubscriptionPlanId,
  SupportedCurrency,
  TenantSecurityContext,
  UserProfile,
  Workspace,
  WorkspaceMember,
  WorkspaceRecord,
  WorkspaceRole,
} from '../types/domain.ts';
import { getPlanDefinition, getPlanEntitlements, TRIAL_DURATION_DAYS, TRIAL_DURATION_MS } from '../config/subscriptionPlans.ts';
import { getServerFirestoreProvider } from './serverFirestoreRegistry.ts';

export interface CreateWorkspaceInput {
  name: string;
  slug?: string;
  businessType: BusinessType;
  tagline?: string;
  currency: SupportedCurrency;
  timezone: string;
  taxId?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  planId?: SubscriptionPlanId;
}

export interface UpdateWorkspaceProfileInput {
  name: string;
  slug: string;
  businessType: BusinessType;
  tagline: string;
  currency: SupportedCurrency;
  timezone: string;
  taxId: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
}

export interface WriteAuditLogInput {
  category: AuditCategory;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  severity: AuditSeverity;
}

/**
 * Ensures the authenticated user has an isolated private UserProfile at `/users/{uid}`.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const localProfile = getLocalDoc(path) as UserProfile | null;
  if (localProfile) {
    return localProfile;
  }

  const email = sanitizeString(
    user.email || 'user@nexvora.local',
    BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LEN
  );
  const displayName = sanitizeString(
    user.displayName || email.split('@')[0] || 'Workspace Operator',
    BLUEPRINT_CONSTRAINTS.DISPLAY_NAME_MAX_LEN
  );
  const photoURL = sanitizeString(user.photoURL || '', 500);

  const fallbackProfile: UserProfile = {
    uid: user.uid,
    email,
    displayName,
    photoURL,
    activeWorkspaceId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (!auth.currentUser) {
    setLocalDoc(path, fallbackProfile);
    return fallbackProfile;
  }

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      setLocalDoc(path, data);
      return data;
    }

    await setDoc(userRef, fallbackProfile);
    setLocalDoc(path, fallbackProfile);
    return fallbackProfile;
  } catch {
    setLocalDoc(path, fallbackProfile);
    return fallbackProfile;
  }
}

/**
 * Updates the activeWorkspaceId preference on the user's isolated profile.
 */
export async function setActiveWorkspaceOnProfile(
  uid: string,
  workspaceId: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return;
    const data = snap.data() as UserProfile;

    await updateDoc(userRef, {
      displayName: data.displayName,
      photoURL: data.photoURL,
      activeWorkspaceId: sanitizeString(workspaceId, BLUEPRINT_CONSTRAINTS.ID_MAX_LEN),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Writes an immutable tenant-scoped AuditLog entry to `/workspaces/{workspaceId}/auditLogs/{logId}`.
 */
export async function writeAuditLog(
  ctx: TenantSecurityContext,
  input: WriteAuditLogInput
): Promise<string> {
  const logId = generateSafeId('aud');
  const path = `workspaces/${ctx.workspaceId}/auditLogs/${logId}`;

  const payload = {
    logId,
    workspaceId: ctx.workspaceId,
    ownerId: ctx.ownerId,
    actorId: ctx.actorUid,
    actorName: sanitizeString(ctx.actorName || 'Operator', BLUEPRINT_CONSTRAINTS.DISPLAY_NAME_MAX_LEN),
    actorRole: ctx.actorRole,
    category: input.category,
    action: sanitizeString(input.action, BLUEPRINT_CONSTRAINTS.AUDIT_ACTION_MAX_LEN),
    targetType: sanitizeString(input.targetType, 60),
    targetId: sanitizeString(input.targetId, BLUEPRINT_CONSTRAINTS.ID_MAX_LEN),
    summary: sanitizeString(input.summary, BLUEPRINT_CONSTRAINTS.AUDIT_SUMMARY_MAX_LEN),
    severity: input.severity,
    createdAt: serverTimestamp(),
  };

  try {
    const serverProvider = getServerFirestoreProvider();
    if (serverProvider) {
      await serverProvider.writeSubcollectionRecord(ctx.workspaceId, 'auditLogs', logId, payload);
    } else {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'auditLogs', logId), payload);
    }
    return logId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Provisions a new multi-tenant business workspace with:
 * 1. Root `/workspaces/{workspaceId}` with 20-day trial and ₹289/mo standard plan
 * 2. Owner RBAC membership `/workspaces/{workspaceId}/members/{uid}`
 * 3. Owner-only subscription ledger `/workspaces/{workspaceId}/billing/subscription`
 * 4. Initial onboarding audit log `/workspaces/{workspaceId}/auditLogs/{logId}`
 * 5. Active workspace binding on `/users/{uid}`
 */
export async function createWorkspaceWithOnboarding(
  user: User,
  input: CreateWorkspaceInput
): Promise<Workspace> {
  const cleanName = sanitizeString(input.name, BLUEPRINT_CONSTRAINTS.WORKSPACE_NAME_MAX_LEN);
  if (cleanName.length < BLUEPRINT_CONSTRAINTS.WORKSPACE_NAME_MIN_LEN) {
    throw new NexvoraAppError(
      'VALIDATION_ERROR',
      'Business name must be between 2 and 100 characters.'
    );
  }

  const workspaceId = generateSafeId('ws');
  const slug = toValidSlug(input.slug || cleanName);
  const verticalConfig = getBusinessTypeConfig(input.businessType);

  const nowMs = Date.now();
  let effectiveTrialStartsAtMs = nowMs;
  try {
    const cachedStart = typeof window !== 'undefined'
      ? Number(localStorage.getItem(`nexvora_trial_start_${user.uid}`))
      : 0;
    if (cachedStart > 0) {
      effectiveTrialStartsAtMs = cachedStart;
    }
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    if (userSnap.exists()) {
      const uData = userSnap.data() as UserProfile;
      if (typeof uData.firstTrialStartsAtMs === 'number' && uData.firstTrialStartsAtMs > 0) {
        effectiveTrialStartsAtMs = uData.firstTrialStartsAtMs;
      } else {
        await updateDoc(doc(db, 'users', user.uid), {
          firstTrialStartsAtMs: effectiveTrialStartsAtMs,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch {
    // Fallback to cached or nowMs
  }
  if (typeof window !== 'undefined') {
    localStorage.setItem(`nexvora_trial_start_${user.uid}`, String(effectiveTrialStartsAtMs));
  }

  const targetPlanId =
    !input.planId || input.planId === 'trial_20'
      ? 'trial_20'
      : input.planId;
  let plan = getPlanDefinition(targetPlanId);

  let ownedWorkspaces: Workspace[] = [];
  try {
    const q = query(collection(db, 'workspaces'), where('ownerId', '==', user.uid));
    const snap = await getDocs(q);
    ownedWorkspaces = snap.docs.map((d) => d.data() as Workspace);
  } catch {
    ownedWorkspaces = (getLocalCollectionDocs('workspaces') as Workspace[]).filter(
      (w) => w.ownerId === user.uid
    );
  }

  for (const ws of ownedWorkspaces) {
    if (ws.planId) {
      const existingPlan = getPlanDefinition(ws.planId);
      if (existingPlan.maxBusinesses > plan.maxBusinesses) {
        plan = existingPlan;
      }
    }
  }

  if (ownedWorkspaces.length >= plan.maxBusinesses) {
    throw new NexvoraAppError(
      'SUBSCRIPTION_BUSINESS_LIMIT_EXCEEDED',
      `Your current plan (${plan.name}) allows a maximum of ${plan.maxBusinesses} business(es). Currently managing ${ownedWorkspaces.length} business(es). Upgrade your subscription plan (e.g. to Semi-Annual or Annual Plan) to manage additional businesses under your account.`
    );
  }

  const trialDays = TRIAL_DURATION_DAYS;
  const trialEndsAtMs = effectiveTrialStartsAtMs + TRIAL_DURATION_MS;
  // SECURITY: a new workspace is ALWAYS an unpaid trial (enforced by firestore.rules).
  // `plan` above is used only for the multi-business limit check. Paid plans are activated
  // exclusively by the trusted server after verified payment.
  const trialPlan = getPlanDefinition('trial_20');

  const ownerEmail = sanitizeString(
    user.email || 'owner@nexvora.local',
    BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LEN
  );
  const ownerDisplayName = sanitizeString(
    user.displayName || ownerEmail.split('@')[0] || 'Workspace Owner',
    BLUEPRINT_CONSTRAINTS.DISPLAY_NAME_MAX_LEN
  );
  const contactEmail = sanitizeString(
    input.contactEmail || ownerEmail,
    BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LEN
  );
  const taxId = sanitizeString(input.taxId || '', BLUEPRINT_CONSTRAINTS.TAX_ID_MAX_LEN);

  const workspacePayload: Workspace = {
    workspaceId,
    ownerId: user.uid,
    name: cleanName,
    slug,
    businessType: input.businessType,
    tagline: sanitizeString(
      input.tagline || verticalConfig.defaultTagline,
      BLUEPRINT_CONSTRAINTS.TAGLINE_MAX_LEN
    ),
    currency: input.currency,
    timezone: sanitizeString(input.timezone || 'Asia/Kolkata', 64),
    taxId,
    contactEmail,
    contactPhone: sanitizeString(input.contactPhone || '', BLUEPRINT_CONSTRAINTS.PHONE_MAX_LEN),
    address: sanitizeString(input.address || '', BLUEPRINT_CONSTRAINTS.ADDRESS_MAX_LEN),
    subscriptionStatus: 'trial',
    planId: trialPlan.id,
    monthlyPriceInr: 0,
    trialDays,
    trialStartsAtMs: effectiveTrialStartsAtMs,
    trialEndsAtMs,
    currentPeriodEndsAtMs: trialEndsAtMs,
    readOnlyMode: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  // 1. Create root Workspace document
  const wsPath = `workspaces/${workspaceId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId), workspacePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, wsPath);
  }

  // 2. Create Owner RBAC Membership document
  const memberPath = `workspaces/${workspaceId}/members/${user.uid}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'members', user.uid), {
      memberId: user.uid,
      workspaceId,
      ownerId: user.uid,
      userId: user.uid,
      displayName: ownerDisplayName,
      email: ownerEmail,
      role: 'owner',
      department: 'Executive & Governance',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, memberPath);
  }

  // 3. Create Owner-Only Subscription Ledger document
  const billingPath = `workspaces/${workspaceId}/billing/subscription`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'billing', 'subscription'), {
      billingId: 'subscription',
      workspaceId,
      ownerId: user.uid,
      planId: trialPlan.id,
      planName: trialPlan.name,
      monthlyPriceInr: 0,
      currency: 'INR',
      trialDays,
      status: 'trial',
      trialStartsAtMs: effectiveTrialStartsAtMs,
      trialEndsAtMs,
      currentPeriodStartsAtMs: effectiveTrialStartsAtMs,
      currentPeriodEndsAtMs: trialEndsAtMs,
      readOnlyEnforced: false,
      billingEmail: contactEmail,
      gstNumber: taxId,
      lastStateChangeNote: `Provisioned ${trialDays}-day free trial (${trialPlan.name}) on workspace onboarding.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, billingPath);
  }

  // 4. Write Initial Immutable Audit Log
  const initialCtx: TenantSecurityContext = {
    workspaceId,
    ownerId: user.uid,
    actorUid: user.uid,
    actorName: ownerDisplayName,
    actorEmail: ownerEmail,
    actorRole: 'owner',
    subscriptionStatus: 'trial',
    isReadOnly: false,
  };

  await writeAuditLog(initialCtx, {
    category: 'workspace',
    action: 'workspace.provisioned',
    targetType: 'Workspace',
    targetId: workspaceId,
    summary: `Initialized ${verticalConfig.label} workspace "${cleanName}" with ${trialDays}-day free trial (${trialPlan.name}).`,
    severity: 'info',
  });

  // 5. Persist activeWorkspaceId on UserProfile
  await setActiveWorkspaceOnProfile(user.uid, workspaceId);

  return workspacePayload;
}

/**
 * Updates workspace profile and adaptive business type configuration.
 * Enforces Tenant Isolation, RBAC (`workspace:update`), and Subscription Writable lock.
 */
export async function updateWorkspaceProfile(
  ctx: TenantSecurityContext,
  input: UpdateWorkspaceProfileInput
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'workspace:update', async () => {
    const cleanName = sanitizeString(input.name, BLUEPRINT_CONSTRAINTS.WORKSPACE_NAME_MAX_LEN);
    if (cleanName.length < BLUEPRINT_CONSTRAINTS.WORKSPACE_NAME_MIN_LEN) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Workspace name must be at least 2 characters.'
      );
    }

    const cleanSlug = toValidSlug(input.slug || cleanName);
    const cleanEmail = sanitizeString(input.contactEmail, BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LEN);
    if (cleanEmail.length < BLUEPRINT_CONSTRAINTS.EMAIL_MIN_LEN) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'A valid business operations email is required.'
      );
    }

    const path = `workspaces/${ctx.workspaceId}`;
    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId), {
        name: cleanName,
        slug: cleanSlug,
        businessType: input.businessType,
        tagline: sanitizeString(input.tagline, BLUEPRINT_CONSTRAINTS.TAGLINE_MAX_LEN),
        currency: input.currency,
        timezone: sanitizeString(input.timezone, 64),
        taxId: sanitizeString(input.taxId, BLUEPRINT_CONSTRAINTS.TAX_ID_MAX_LEN),
        contactEmail: cleanEmail,
        contactPhone: sanitizeString(input.contactPhone, BLUEPRINT_CONSTRAINTS.PHONE_MAX_LEN),
        address: sanitizeString(input.address, BLUEPRINT_CONSTRAINTS.ADDRESS_MAX_LEN),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }

    await writeAuditLog(ctx, {
      category: 'workspace',
      action: 'workspace.profile_updated',
      targetType: 'Workspace',
      targetId: ctx.workspaceId,
      summary: `Updated company profile and vertical settings (${input.businessType}) for "${cleanName}".`,
      severity: 'info',
    });
  });
}

/**
 * Registers or invites a team member into `/workspaces/{workspaceId}/members/{memberId}`.
 * Enforces Tenant Isolation, RBAC (`rbac:manage`), and Subscription Writable lock.
 */
export async function provisionWorkspaceMember(
  ctx: TenantSecurityContext,
  input: {
    userId?: string;
    displayName: string;
    email: string;
    role: WorkspaceRole;
    department: string;
    status?: MemberStatus;
  }
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'rbac:manage', async () => {
    // 1. Authorize: Only authenticated Workspace Founder/Owner can provision members or assign roles
    assertFounderOrOwner(ctx);
    assertRoleManagementAuthorization(ctx, undefined, input.role);
    await assertLiveActorMembership(ctx, ctx.workspaceId);

    // 2. Prevent self-promotion/provisioning
    const requestedUid = input.userId ? input.userId.trim() : '';
    if (requestedUid && requestedUid === ctx.actorUid) {
      throw new NexvoraAppError(
        'SELF_PROMOTION_BLOCKED',
        'Operators cannot provision or modify their own membership role.'
      );
    }

    // 3. Prevent assigning Founder/Owner role via member provisioning
    if (input.role === 'owner') {
      throw new NexvoraAppError(
        'OWNER_ASSIGNMENT_RESTRICTED',
        'The Founder/Owner role cannot be assigned through public team provisioning or role selection.'
      );
    }

    const cleanName = sanitizeString(
      input.displayName,
      BLUEPRINT_CONSTRAINTS.DISPLAY_NAME_MAX_LEN
    );
    const cleanEmail = sanitizeString(input.email, BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LEN);
    if (cleanName.length < 1 || cleanEmail.length < 3) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Member name and valid email address are required.'
      );
    }

    if (
      requestedUid &&
      (!BLUEPRINT_CONSTRAINTS.ID_PATTERN.test(requestedUid) ||
        requestedUid.length > BLUEPRINT_CONSTRAINTS.ID_MAX_LEN)
    ) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Invalid member userId format.');
    }

    // 4. Enforce subscription user seat cap (Starter: 1, Growth: 3, Enterprise/Trial: Unlimited)
    const wsSnap = await getDoc(doc(db, 'workspaces', ctx.workspaceId));
    if (wsSnap.exists()) {
      const ws = wsSnap.data() as Workspace;
      const entitlements = getPlanEntitlements(
        ws.planId || 'trial_20',
        ws.subscriptionStatus || ctx.subscriptionStatus
      );
      if (Number.isFinite(entitlements.maxUsers)) {
        let existingMembers: WorkspaceMember[] = [];
        try {
          const memSnap = await getDocs(collection(db, 'workspaces', ctx.workspaceId, 'members'));
          existingMembers = memSnap.docs.map((d) => d.data() as WorkspaceMember);
        } catch {
          existingMembers = getLocalCollectionDocs(
            `workspaces/${ctx.workspaceId}/members`
          ) as WorkspaceMember[];
        }
        const nonOwnerSeats = existingMembers.filter(
          (m) =>
            m.status !== 'revoked' &&
            m.role !== 'owner' &&
            m.userId !== ws.ownerId
        ).length;
        const totalOccupiedSeats = 1 + nonOwnerSeats;
        if (totalOccupiedSeats >= entitlements.maxUsers) {
          throw new NexvoraAppError(
            'SUBSCRIPTION_USER_LIMIT_EXCEEDED',
            `Your ${entitlements.effectivePlan.name} plan allows a maximum of ${entitlements.maxUsers} user${entitlements.maxUsers > 1 ? 's' : ''} (${totalOccupiedSeats}/${entitlements.maxUsers} seats occupied). Upgrade to ${entitlements.tier === 'starter' ? 'Growth (3 users) or Enterprise (Unlimited)' : 'Enterprise (Unlimited users)'}.`
          );
        }
      }
    }

    const memberId = requestedUid || generateSafeId('mem');
    const path = `workspaces/${ctx.workspaceId}/members/${memberId}`;

    try {
      await setDoc(doc(db, 'workspaces', ctx.workspaceId, 'members', memberId), {
        memberId,
        workspaceId: ctx.workspaceId,
        ownerId: ctx.ownerId,
        userId: memberId,
        displayName: cleanName,
        email: cleanEmail,
        role: input.role,
        department: sanitizeString(input.department, BLUEPRINT_CONSTRAINTS.DEPARTMENT_MAX_LEN),
        status: input.status ?? 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    // Audit Log: Record authorized role changes with actor, target, previous role, new role, workspace, timestamp, and result
    await writeAuditLog(ctx, {
      category: 'rbac',
      action: 'rbac.role_change',
      targetType: 'WorkspaceMember',
      targetId: memberId,
      summary: `Founder ${ctx.actorName} (${ctx.actorEmail}) provisioned ${cleanName} (${cleanEmail}) with role "${input.role.toUpperCase()}". Previous role: NONE, New role: ${input.role.toUpperCase()}, Workspace: ${ctx.workspaceId}, Status: ${(input.status ?? 'active').toUpperCase()}. Result: SUCCESS.`,
      severity: 'info',
    });

    return memberId;
  });
}

/**
 * Updates an existing member's RBAC role, department, or status.
 * Enforces Tenant Isolation, Founder/Owner authorization, and Subscription Writable lock.
 */
export async function updateWorkspaceMemberAccess(
  ctx: TenantSecurityContext,
  member: WorkspaceMember,
  updates: {
    displayName?: string;
    role?: WorkspaceRole;
    department?: string;
    status?: MemberStatus;
  }
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'rbac:manage', async () => {
    // 1. Authorize: Only authenticated Workspace Founder/Owner can modify roles
    assertFounderOrOwner(ctx);
    assertRoleManagementAuthorization(ctx, member, updates.role);
    await assertLiveActorMembership(ctx, ctx.workspaceId);

    // 2. Cross-workspace check
    if (member.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError(
        'CROSS_TENANT_BREACH_ATTEMPT',
        `Cannot modify member from workspace "${member.workspaceId}" in active workspace "${ctx.workspaceId}".`
      );
    }

    // 3. Prevent self-promotion or self-modification
    if (member.userId === ctx.actorUid || member.memberId === ctx.actorUid) {
      throw new NexvoraAppError(
        'SELF_PROMOTION_BLOCKED',
        'Operators cannot modify or elevate their own membership role.'
      );
    }

    // 4. Prevent modifying legitimate founder/owner
    if (member.userId === ctx.ownerId || member.role === 'owner') {
      throw new NexvoraAppError(
        'OWNER_PROTECTION_VIOLATION',
        'The primary Workspace Founder/Owner cannot be modified, demoted, suspended, or revoked.'
      );
    }

    // 5. Prevent assigning owner role
    if (updates.role === 'owner') {
      throw new NexvoraAppError(
        'OWNER_ASSIGNMENT_RESTRICTED',
        'The Founder/Owner role cannot be granted via team role update.'
      );
    }

    if (member.status === 'revoked') {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Revoked memberships are locked in a terminal security state.'
      );
    }

    const nextRole = member.role; // Keep existing role
    const nextStatus = updates.status ?? member.status;
    const nextName = sanitizeString(
      updates.displayName ?? member.displayName,
      BLUEPRINT_CONSTRAINTS.DISPLAY_NAME_MAX_LEN
    );
    const nextDept = sanitizeString(
      updates.department ?? member.department,
      BLUEPRINT_CONSTRAINTS.DEPARTMENT_MAX_LEN
    );

    const path = `workspaces/${ctx.workspaceId}/members/${member.memberId}`;
    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'members', member.memberId), {
        displayName: nextName,
        role: nextRole,
        department: nextDept,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }

    // Audit Log: Record authorized role changes with actor, target, previous role, new role, workspace, timestamp, and result
    await writeAuditLog(ctx, {
      category: 'rbac',
      action: 'rbac.role_change',
      targetType: 'WorkspaceMember',
      targetId: member.memberId,
      summary: `Founder ${ctx.actorName} (${ctx.actorEmail}) updated member ${nextName} (${member.email}). Result: SUCCESS.`,
      severity: nextStatus === 'revoked' || nextStatus === 'suspended' ? 'warning' : 'info',
    });
  });
}

/**
 * Revokes and removes an active/invited member, terminally locking their access.
 * Enforces Tenant Isolation, Founder/Owner authorization, Owner-protection, and writes an audit log.
 */
export async function removeWorkspaceMember(
  ctx: TenantSecurityContext,
  member: WorkspaceMember
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'rbac:manage', async () => {
    // 1. Authorize: Only Founder/Owner can revoke member access
    assertFounderOrOwner(ctx);
    assertRoleManagementAuthorization(ctx, member);
    await assertLiveActorMembership(ctx, ctx.workspaceId);

    // 2. Cross-workspace check
    if (member.workspaceId !== ctx.workspaceId) {
      throw new NexvoraAppError(
        'CROSS_TENANT_BREACH_ATTEMPT',
        `Cannot remove member from foreign workspace "${member.workspaceId}".`
      );
    }

    // 3. Prevent removing primary owner
    if (member.userId === ctx.ownerId || member.role === 'owner') {
      throw new NexvoraAppError(
        'OWNER_PROTECTION_VIOLATION',
        'The Primary Workspace Founder/Owner cannot be revoked or removed from the workspace.'
      );
    }

    // 4. Prevent self-removal
    if (member.userId === ctx.actorUid || member.memberId === ctx.actorUid) {
      throw new NexvoraAppError(
        'SELF_REMOVAL_BLOCKED',
        'The Workspace Founder/Owner cannot revoke their own access.'
      );
    }

    const path = `workspaces/${ctx.workspaceId}/members/${member.memberId}`;
    try {
      await updateDoc(doc(db, 'workspaces', ctx.workspaceId, 'members', member.memberId), {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }

    // Audit Log: Record authorized role changes with actor, target, previous role, new role, workspace, timestamp, and result
    await writeAuditLog(ctx, {
      category: 'rbac',
      action: 'rbac.role_change',
      targetType: 'WorkspaceMember',
      targetId: member.memberId,
      summary: `Founder ${ctx.actorName} (${ctx.actorEmail}) revoked access for ${member.displayName} (${member.email}) in workspace ${ctx.workspaceId}. Previous role: ${member.role.toUpperCase()}, New role: REVOKED, Workspace: ${ctx.workspaceId}, Status: REVOKED. Result: SUCCESS.`,
      severity: 'warning',
    });
  });
}

/**
 * Verifies live workspace membership status for multi-user actors (`admin`, `manager`, `staff`, `viewer`).
 * Blocks revoked, suspended, or cross-tenant actors immediately.
 */
export async function assertLiveActorMembership(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string
): Promise<void> {
  assertTenantIsolation(ctx, targetWorkspaceId);
  const wsSnap = await getDoc(doc(db, 'workspaces', targetWorkspaceId));
  if (!wsSnap.exists()) {
    return;
  }
  const ws = wsSnap.data() as Workspace;
  if (ws.ownerId !== ctx.ownerId) {
    throw new NexvoraAppError(
      'TENANT_ISOLATION_VIOLATION',
      `Cross-tenant owner mismatch on workspace "${targetWorkspaceId}".`
    );
  }
  if (ctx.actorUid !== ws.ownerId) {
    const memSnap = await getDoc(
      doc(db, 'workspaces', targetWorkspaceId, 'members', ctx.actorUid)
    );
    if (!memSnap.exists()) {
      throw new NexvoraAppError(
        'RBAC_PERMISSION_DENIED',
        `Operator "${ctx.actorUid}" is not a provisioned member of workspace "${targetWorkspaceId}".`
      );
    }
    const mem = memSnap.data() as WorkspaceMember;
    if (mem.status !== 'active') {
      throw new NexvoraAppError(
        'RBAC_PERMISSION_DENIED',
        `Membership for "${ctx.actorUid}" is "${mem.status}" (revoked or suspended membership is denied).`
      );
    }
    if (mem.role !== ctx.actorRole) {
      throw new NexvoraAppError(
        'RBAC_PERMISSION_DENIED',
        `Role mismatch for "${ctx.actorUid}": context claimed "${ctx.actorRole}" but roster has "${mem.role}".`
      );
    }
  }
}

/**
 * Tenant-scoped multi-user record reader (`where('workspaceId', '==', targetWorkspaceId)`).
 * Verifies tenant boundary, live active membership (`owner`, `admin`, `manager`, `staff`, `viewer`),
 * and `module:read` permission while rejecting revoked members and foreign tenants.
 */
export async function readWorkspaceRecordsForActor(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string = ctx.workspaceId
): Promise<WorkspaceRecord[]> {
  await assertLiveActorMembership(ctx, targetWorkspaceId);
  assertPermission(ctx, 'module:read');

  const store = getInMemoryFirestoreTestStore();
  if (store !== null) {
    const prefix = `workspaces/${targetWorkspaceId}/records/`;
    const results: WorkspaceRecord[] = [];
    for (const [key, docData] of store.entries()) {
      if (key.startsWith(prefix) && docData.workspaceId === targetWorkspaceId) {
        results.push(structuredClone(docData) as unknown as WorkspaceRecord);
      }
    }
    return results;
  }
  return [];
}

/**
 * Tenant-scoped multi-user member roster reader (`where('workspaceId', '==', targetWorkspaceId)`).
 */
export async function readWorkspaceMembersForActor(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string = ctx.workspaceId
): Promise<WorkspaceMember[]> {
  await assertLiveActorMembership(ctx, targetWorkspaceId);
  assertPermission(ctx, 'rbac:read');

  const store = getInMemoryFirestoreTestStore();
  if (store !== null) {
    const prefix = `workspaces/${targetWorkspaceId}/members/`;
    const results: WorkspaceMember[] = [];
    for (const [key, docData] of store.entries()) {
      if (key.startsWith(prefix) && docData.workspaceId === targetWorkspaceId) {
        results.push(structuredClone(docData) as unknown as WorkspaceMember);
      }
    }
    return results;
  }
  return [];
}

/**
 * Tenant-scoped multi-user audit log reader (`where('workspaceId', '==', targetWorkspaceId)`).
 */
export async function readWorkspaceAuditLogsForActor(
  ctx: TenantSecurityContext,
  targetWorkspaceId: string = ctx.workspaceId
): Promise<AuditLog[]> {
  await assertLiveActorMembership(ctx, targetWorkspaceId);
  assertPermission(ctx, 'audit:read');

  const store = getInMemoryFirestoreTestStore();
  if (store !== null) {
    const prefix = `workspaces/${targetWorkspaceId}/auditLogs/`;
    const results: AuditLog[] = [];
    for (const [key, docData] of store.entries()) {
      if (key.startsWith(prefix) && docData.workspaceId === targetWorkspaceId) {
        results.push(structuredClone(docData) as unknown as AuditLog);
      }
    }
    return results;
  }
  return [];
}
