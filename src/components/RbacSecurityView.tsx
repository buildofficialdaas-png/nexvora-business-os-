import React, { useMemo, useState } from 'react';
import { Briefcase, Check, Crown, Eye, Lock, Search, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import {
  hasPermission,
  ROLE_CATALOG,
  ROLE_LIST,
} from '../security/primitives';
import {
  provisionWorkspaceMember,
  removeWorkspaceMember,
  updateWorkspaceMemberAccess,
} from '../services/workspaceService';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import type {
  MemberStatus,
  NavigationSectionId,
  PermissionKey,
  WorkspaceMember,
  WorkspaceRole,
} from '../types/domain';
import {
  ConfirmDestructiveModal,
  EmptyStatePanel,
  PageHeader,
  StatusBadge,
} from './ui/DesignSystem';
import { SubscriptionUpgradeGate } from './ui/SubscriptionUpgradeGate';
import { NexvoraLogo } from './ui/NexvoraLogo';

const ALL_PERMISSIONS: PermissionKey[] = [
  'workspace:read',
  'workspace:update',
  'rbac:read',
  'rbac:manage',
  'billing:owner_access',
  'audit:read',
  'audit:write',
  'module:read',
  'module:write',
];

interface RbacSecurityViewProps {
  onNavigate?: (section: NavigationSectionId) => void;
}

export const RbacSecurityView: React.FC<RbacSecurityViewProps> = ({ onNavigate }) => {
  const {
    activeWorkspace,
    businessConfig,
    members,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [searchQuery, setSearchQuery] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<WorkspaceRole>('manager');
  const [newMemberDept, setNewMemberDept] = useState('');
  const [newMemberStatus, setNewMemberStatus] = useState<MemberStatus>('active');
  const [submitting, setSubmitting] = useState(false);
  const [pendingRevokeMember, setPendingRevokeMember] = useState<WorkspaceMember | null>(null);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q)
    );
  }, [members, searchQuery]);

  if (!activeWorkspace || !securityContext) return null;

  const isFounderOwner = Boolean(
    securityContext &&
    securityContext.actorRole === 'owner' &&
    securityContext.actorUid === activeWorkspace.ownerId
  );
  const canManageRbac = isFounderOwner;
  const entitlements = getPlanEntitlements(
    activeWorkspace.planId || 'trial_20',
    activeWorkspace.subscriptionStatus
  );
  const nonOwnerActiveCount = members.filter(
    (m) =>
      m.status !== 'revoked' &&
      m.role !== 'owner' &&
      m.userId !== activeWorkspace.ownerId
  ).length;
  const occupiedSeats = 1 + nonOwnerActiveCount;
  const isAtUserSeatLimit =
    Number.isFinite(entitlements.maxUsers) && occupiedSeats >= entitlements.maxUsers;
  const isMutationLocked = !canManageRbac || securityContext.isReadOnly;

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFounderOwner) {
      notify('error', 'Privilege Escalation Blocked', 'Only the authenticated Workspace Founder/Owner may provision team members.');
      return;
    }
    setSubmitting(true);
    try {
      await provisionWorkspaceMember(securityContext, {
        displayName: newMemberName,
        email: newMemberEmail,
        role: newMemberRole,
        department: newMemberDept || businessConfig.terminology.workspaceUnit,
        status: newMemberStatus,
      });
      setNewMemberName('');
      setNewMemberEmail('');
      setNewMemberDept('');
      notify(
        'info',
        newMemberStatus === 'invited' ? 'Invitation Recorded' : 'Member Provisioned',
        `${newMemberStatus === 'invited' ? 'Invited' : 'Added'} ${newMemberName} with role "${newMemberRole.toUpperCase()}".`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateMember = async (
    member: WorkspaceMember,
    updates: { role?: WorkspaceRole; status?: MemberStatus }
  ) => {
    if (!isFounderOwner) {
      notify('error', 'Privilege Escalation Blocked', 'Only the authenticated Workspace Founder/Owner may modify member access.');
      return;
    }
    try {
      await updateWorkspaceMemberAccess(securityContext, member, updates);
      notify(
        'info',
        'Member Access Updated',
        `Updated ${member.displayName} in tenant RBAC roster.`
      );
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <PageHeader
        badge="Tenant RBAC Governance · Zero-Trust Role Hierarchy · Subcollection /members"
        title="Role-Based Access Control & Security Matrix"
        description="Manage workspace operators, inspect the permission matrix, and test role perspectives against security primitives."
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs font-mono text-slate-300 tabular-nums">
              <span>
                Seats:{' '}
                <strong className={isAtUserSeatLimit ? 'text-amber-400' : 'text-emerald-400'}>
                  {occupiedSeats} / {Number.isFinite(entitlements.maxUsers) ? entitlements.maxUsers : 'Unlimited'}
                </strong>
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">{entitlements.effectivePlan.name}</span>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs font-mono text-slate-300">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Role Governance: Strictly Enforced</span>
            </div>
          </div>
        }
      />

      {/* Operational Authority Tiers: Founder · Manager · Employee · Customer/User Control */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <NexvoraLogo size="md" variant="mark" className="shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">
                  01. Four-Tier Operational Authority Deck
                </h2>
                <span className="highlight-designed-emerald">Zero-Trust RBAC</span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Granular access segmentation separating founder governance, manager supervision, employee execution, and customer viewing.
              </p>
            </div>
          </div>
          <span className="highlight-designed-sky">
            Active Perspective: {effectiveRole.toUpperCase()}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Owner Sovereignty Tier */}
          <div className={`p-4 rounded-lg border transition-all ${effectiveRole === 'owner' ? 'border-emerald-500/60 bg-emerald-950/20 shadow-sm' : 'border-slate-800/80 bg-slate-900/40'}`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-bold font-mono text-white uppercase tracking-wider">Owner Sovereignty</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Tier 1</span>
            </div>
            <p className="text-xs text-slate-300 mb-3 leading-relaxed">
              Full tenant sovereignty, billing gateway configuration, subscription renewal, legal profile governance, and immutable audit forensics.
            </p>
            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between">
              <span className="text-[11px] font-mono text-slate-400">Role: owner</span>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                effectiveRole === 'owner' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold' : 'text-slate-500'
              }`}>
                {effectiveRole === 'owner' ? '● CURRENT' : 'PROTECTED'}
              </span>
            </div>
          </div>

          {/* Manager Control */}
          <div className={`p-4 rounded-lg border transition-all ${effectiveRole === 'admin' || effectiveRole === 'manager' ? 'border-sky-500/60 bg-sky-950/20 shadow-sm' : 'border-slate-800/80 bg-slate-900/40'}`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sky-400" />
                <span className="text-xs font-bold font-mono text-white uppercase tracking-wider">Manager Control</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">Tier 2-3</span>
            </div>
            <p className="text-xs text-slate-300 mb-3 leading-relaxed">
              Team roster onboarding, production BOM approvals, warehouse transfers, vendor bill authorization, and marketing campaigns.
            </p>
            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between">
              <span className="text-[11px] font-mono text-slate-400">Role: manager</span>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                effectiveRole === 'manager' || effectiveRole === 'admin' ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 font-bold' : 'text-slate-500'
              }`}>
                {effectiveRole === 'manager' || effectiveRole === 'admin' ? '● CURRENT' : 'ASSIGNED'}
              </span>
            </div>
          </div>

          {/* Employee Control */}
          <div className={`p-4 rounded-lg border transition-all ${effectiveRole === 'staff' ? 'border-purple-500/60 bg-purple-950/20 shadow-sm' : 'border-slate-800/80 bg-slate-900/40'}`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-purple-400" />
                <span className="text-xs font-bold font-mono text-white uppercase tracking-wider">Employee Control</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30">Tier 4</span>
            </div>
            <p className="text-xs text-slate-300 mb-3 leading-relaxed">
              Point-of-Sale checkouts, invoice draft creation, customer communication, inventory cycle counts, and assigned project tasks.
            </p>
            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between">
              <span className="text-[11px] font-mono text-slate-400">Role: staff</span>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                effectiveRole === 'staff' ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40 font-bold' : 'text-slate-500'
              }`}>
                {effectiveRole === 'staff' ? '● CURRENT' : 'ASSIGNED'}
              </span>
            </div>
          </div>

          {/* Customer / User Control */}
          <div className={`p-4 rounded-lg border transition-all ${effectiveRole === 'viewer' ? 'border-amber-500/60 bg-amber-950/20 shadow-sm' : 'border-slate-800/80 bg-slate-900/40'}`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-bold font-mono text-white uppercase tracking-wider">Customer / User Control</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">Tier 5</span>
            </div>
            <p className="text-xs text-slate-300 mb-3 leading-relaxed">
              Read-only client portal view: inspection of finalized quotations, invoices, dispatch orders, and balance statements. Mutations blocked.
            </p>
            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between">
              <span className="text-[11px] font-mono text-slate-400">Role: viewer</span>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                effectiveRole === 'viewer' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold' : 'text-slate-500'
              }`}>
                {effectiveRole === 'viewer' ? '● CURRENT' : 'READ-ONLY'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. RBAC Permission Matrix Table */}
      <section className="border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">
              02. Canonical Permission Matrix
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Enforced by <span className="font-mono">assertPermission()</span> and{' '}
              <span className="font-mono">assertOwnerBillingAccess()</span> across all services.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            9 Granular Permission Gates
          </span>
        </div>

        <div className="w-full">
          <table className="w-full text-left border-collapse text-xs table-fixed">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                <th className="py-3 px-4 w-[180px]">Permission Gate</th>
                {ROLE_LIST.map((r) => (
                  <th key={r.role} className="py-3 px-4 text-center truncate" title={`${r.label} (${r.role})`}>
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {ALL_PERMISSIONS.map((perm) => (
                <tr key={perm} className="hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-mono text-slate-200 truncate" title={perm}>{perm}</td>
                  {ROLE_LIST.map((r) => {
                    const allowed = r.permissions.includes(perm);
                    return (
                      <td key={r.role} className="py-2.5 px-4 text-center font-mono">
                        {allowed ? (
                          <span className="text-emerald-400 inline-flex items-center justify-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">ALLOW</span>
                          </span>
                        ) : (
                          <span className="text-slate-600 hidden sm:inline">DENY</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Provision Member & Roster Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Provision New Member Form */}
        <div className="lg:col-span-4 border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-semibold text-white">02. Provision Team Member</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Requires <span className="font-mono">rbac:manage</span> & writable subscription
              </p>
            </div>
            <UserPlus className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>

          {!isFounderOwner ? (
            <div className="border border-slate-800 bg-slate-950/60 rounded-md p-5 space-y-3">
              <div className="flex items-center gap-2 text-amber-400 font-semibold text-xs">
                <Lock className="w-4 h-4 shrink-0" />
                <span>Founder Authority Required</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Team member provisioning, role modification, and access revocation are strictly restricted to the verified Founder/Owner of <span className="text-slate-200 font-semibold">{activeWorkspace.name}</span>.
              </p>
              <div className="text-[11px] font-mono text-slate-500 pt-3 border-t border-slate-800">
                Your authenticated role: <span className="text-slate-300 font-bold uppercase">{effectiveRole}</span>
              </div>
            </div>
          ) : isAtUserSeatLimit ? (
            <SubscriptionUpgradeGate
              featureTitle={`User Seat Cap Reached (${occupiedSeats}/${entitlements.maxUsers})`}
              featureDescription={
                entitlements.tier === 'starter'
                  ? 'NEXVORA Starter is designed for solo founders and includes 1 user seat. Upgrade to Growth (up to 3 users) or Enterprise (Unlimited users & 5-tier RBAC) to invite team members.'
                  : 'NEXVORA Growth includes up to 3 team seats. Upgrade to Enterprise (₹1,999/mo) for Unlimited Users & Roles.'
              }
              requiredTier={entitlements.tier === 'starter' ? 'growth' : 'enterprise'}
              currentTier={entitlements.tier}
              highlights={
                entitlements.tier === 'starter'
                  ? ['Up to 3 users on Growth (₹899/mo)', 'Unlimited team seats on Enterprise', 'Full GST Invoicing & Advanced Reports']
                  : ['Unlimited Users & 5-Tier RBAC Roles', 'Custom AI Agent & Autopilot Radar', 'API & Webhooks + Dedicated Manager']
              }
              onUpgradeClick={() => onNavigate?.('subscription_billing')}
            />
          ) : (
            <form onSubmit={handleAddMember} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Full Display Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  disabled={isMutationLocked}
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="e.g., Arjun Mehta"
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Work Email *
                </label>
                <input
                  type="email"
                  required
                  maxLength={254}
                  disabled={isMutationLocked}
                  value={newMemberEmail}
                  onChange={(e) => setNewMemberEmail(e.target.value)}
                  placeholder="arjun@company.in"
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Assigned RBAC Role
                </label>
                <select
                  disabled={isMutationLocked}
                  value={newMemberRole}
                  onChange={(e) => setNewMemberRole(e.target.value as WorkspaceRole)}
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-50"
                >
                  <option value="admin">System Administrator (admin)</option>
                  <option value="manager">Operations Manager (manager)</option>
                  <option value="staff">Operational Staff (staff)</option>
                  <option value="viewer">Read-Only Auditor (viewer)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  {businessConfig.terminology.workspaceUnit} / Department
                </label>
                <input
                  type="text"
                  maxLength={80}
                  disabled={isMutationLocked}
                  value={newMemberDept}
                  onChange={(e) => setNewMemberDept(e.target.value)}
                  placeholder={businessConfig.terminology.workspaceUnit}
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Initial Membership State
                </label>
                <select
                  disabled={isMutationLocked}
                  value={newMemberStatus}
                  onChange={(e) => setNewMemberStatus(e.target.value as MemberStatus)}
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-50"
                >
                  <option value="active">Active (Immediate full access per role)</option>
                  <option value="invited">Invited (Pending operator verification)</option>
                </select>
              </div>

              {isMutationLocked && (
                <div className="text-xs text-amber-300 font-mono flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {securityContext.isReadOnly
                      ? 'Locked in Read-Only Subscription Mode'
                      : `Role "${effectiveRole}" cannot mutate RBAC`}
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || isMutationLocked}
                className={`w-full py-2.5 px-4 text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
              >
                {submitting ? 'Provisioning Member...' : 'Assign Role & Add to Roster'}
              </button>
            </form>
          )}
        </div>

        {/* Right: Active Workspace Member Roster */}
        <div className="lg:col-span-8 border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden flex flex-col">
          <div className="p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                03. Tenant Member Roster ({filteredMembers.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Revoked memberships enter a terminal security state per Firestore rules.
              </p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by name, email, role..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="w-full">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[220px]">Operator</th>
                  <th className="py-3 px-4 w-[160px]">Unit / Department</th>
                  <th className="py-3 px-4 w-[100px]">Role</th>
                  <th className="py-3 px-4 w-[100px]">Status</th>
                  <th className="py-3 px-4 text-right">Governance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredMembers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6">
                      <EmptyStatePanel
                        title="No Matching Workspace Members"
                        description="No workspace operators match the current search filter."
                      />
                    </td>
                  </tr>
                ) : (
                  filteredMembers.map((m) => {
                    const isWorkspaceOwnerRecord = m.userId === activeWorkspace.ownerId;
                    const isRevoked = m.status === 'revoked';
                    return (
                      <tr key={m.memberId} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 min-w-0">
                          <div className="font-medium text-white truncate" title={m.displayName}>{m.displayName}</div>
                          <div className="text-slate-400 font-mono truncate" title={m.email}>{m.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-300 truncate" title={m.department || businessConfig.terminology.workspaceUnit}>
                          {m.department || businessConfig.terminology.workspaceUnit}
                        </td>
                        <td className="py-3 px-4 font-mono">
                          {isWorkspaceOwnerRecord || !isFounderOwner || isMutationLocked || isRevoked ? (
                            <span className="text-slate-200">{m.role.toUpperCase()}</span>
                          ) : (
                            <span className="text-slate-200">{m.role.toUpperCase()}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono">
                          <StatusBadge
                            status={m.status.toUpperCase()}
                            tone={
                              m.status === 'active'
                                ? 'success'
                                : m.status === 'revoked'
                                ? 'danger'
                                : 'warning'
                            }
                          />
                        </td>
                        <td className="py-3 px-4 text-right font-mono">
                          {isWorkspaceOwnerRecord ? (
                            <span className="text-slate-500">Primary Owner</span>
                          ) : isRevoked ? (
                            <span className="text-slate-500">Terminal Lock</span>
                          ) : !isFounderOwner ? (
                            <span className="text-slate-500">View Only</span>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              {m.status !== 'suspended' ? (
                                <button
                                  type="button"
                                  disabled={isMutationLocked}
                                  onClick={() =>
                                    void handleUpdateMember(m, { status: 'suspended' })
                                  }
                                  className="text-amber-400 hover:underline disabled:opacity-40 cursor-pointer"
                                >
                                  Suspend
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isMutationLocked}
                                  onClick={() =>
                                    void handleUpdateMember(m, { status: 'active' })
                                  }
                                  className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer"
                                >
                                  Activate
                                </button>
                              )}
                              <span aria-hidden="true" className="text-slate-600">
                                ·
                              </span>
                              <button
                                type="button"
                                disabled={isMutationLocked}
                                onClick={() => setPendingRevokeMember(m)}
                                className="text-rose-400 hover:underline disabled:opacity-40 cursor-pointer"
                              >
                                Revoke
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <ConfirmDestructiveModal
        open={Boolean(pendingRevokeMember)}
        title="Confirm Terminal Member Revocation"
        recordLabel={
          pendingRevokeMember
            ? `${pendingRevokeMember.displayName} (${pendingRevokeMember.email}) · ${pendingRevokeMember.role.toUpperCase()}`
            : undefined
        }
        description="Per zero-trust Firestore security rules, revoked memberships enter a terminal lock state and cannot be reactivated in-place."
        confirmLabel="Revoke Access"
        onCancel={() => setPendingRevokeMember(null)}
        onConfirm={() => {
          if (!pendingRevokeMember) return;
          const target = pendingRevokeMember;
          setPendingRevokeMember(null);
          void removeWorkspaceMember(securityContext, target)
            .then(() => {
              notify(
                'info',
                'Member Access Revoked',
                `Access for ${target.displayName} (${target.email}) has been permanently terminated.`
              );
            })
            .catch((err) => notifyError(err));
        }}
      />
    </div>
  );
};

export default RbacSecurityView;
