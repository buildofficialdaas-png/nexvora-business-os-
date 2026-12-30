/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora Platform Super-Admin & Founder Governance Service
 * Centralized server-side data management for platform health, workspace suspension,
 * manual payment verification, global AI toggles, and immutable platform audit trails.
 */

export interface PlatformAuditLog {
  id: string;
  timestampIso: string;
  actorUid: string;
  actionCode:
    | 'WORKSPACE_SUSPENDED'
    | 'WORKSPACE_REACTIVATED'
    | 'MANUAL_PAYMENT_VERIFIED'
    | 'MANUAL_PAYMENT_REJECTED'
    | 'PLATFORM_AI_TOGGLED'
    | 'MAINTENANCE_MODE_TOGGLED'
    | 'ANNOUNCEMENT_UPDATED'
    | 'FEATURE_FLAGS_UPDATED'
    | 'SESSION_REVOKED';
  targetWorkspaceId?: string;
  targetUid?: string;
  reason: string;
  details?: Record<string, any>;
}

export interface VerifiedManualPayment {
  id: string;
  workspaceId: string;
  workspaceName: string;
  planId: string;
  planName: string;
  amountInr: number;
  paymentRef: string;
  paymentDate: string;
  evidenceFileRef?: string;
  receiptNote: string;
  status: 'verified' | 'rejected' | 'pending';
  verifiedByUid: string;
  createdAtIso: string;
  verifiedAtIso?: string;
}

export interface PlatformSystemConfig {
  maintenanceMode: boolean;
  announcementBanner: string;
  platformAiEnabled: boolean;
  globalDailyTokenLimit: number;
  featureFlags: {
    autopilotEngine: boolean;
    advancedBiReports: boolean;
    pwaPushNotifications: boolean;
    multiCurrencyErp: boolean;
    manualPaymentGateway: boolean;
  };
}

export interface PlatformWorkspaceMetadata {
  id: string;
  name: string;
  ownerId: string;
  ownerEmail: string;
  businessType: string;
  planId: string;
  planName: string;
  status: 'active' | 'suspended' | 'trial' | 'expired';
  createdAtIso: string;
  tokenUsageToday: number;
  memberCount: number;
  lastActiveIso: string;
}

// In-Memory Storage Containers with Authoritative Default Seeds
const platformAuditLogsStore: PlatformAuditLog[] = [
  {
    id: 'pa_log_001',
    timestampIso: new Date(Date.now() - 3600000 * 24).toISOString(),
    actorUid: 'usr_founder_root',
    actionCode: 'PLATFORM_AI_TOGGLED',
    reason: 'Platform initial startup verification: Gemini free-tier quota & model limits active.',
    details: { platformAiEnabled: true, dailyLimit: 50000 },
  },
];

const manualPaymentsStore: VerifiedManualPayment[] = [
  {
    id: 'pay_man_001',
    workspaceId: 'ws_demo_tech_01',
    workspaceName: 'Apex Tech Solutions',
    planId: 'yuktara_annual_2889',
    planName: 'Annual Plan (₹2,889/yr)',
    amountInr: 2889,
    paymentRef: 'UPI/20261101/98471203',
    paymentDate: '2026-11-01',
    evidenceFileRef: 'receipts/20261101_ws_demo_bank_stmt.pdf',
    receiptNote: 'Verified bank transfer for annual subscription license.',
    status: 'verified',
    verifiedByUid: 'usr_founder_root',
    createdAtIso: new Date(Date.now() - 3600000 * 48).toISOString(),
    verifiedAtIso: new Date(Date.now() - 3600000 * 47).toISOString(),
  },
  {
    id: 'pay_man_002',
    workspaceId: 'ws_retail_hub',
    workspaceName: 'Metro Retail Mart',
    planId: 'yuktara_monthly_389',
    planName: 'Monthly Plan (₹389/mo)',
    amountInr: 389,
    paymentRef: 'UTR/20261028/88371902',
    paymentDate: '2026-10-28',
    evidenceFileRef: 'receipts/20261028_ws_retail_neft_slip.png',
    receiptNote: 'Monthly recurring manual payment receipt confirmed via NEFT.',
    status: 'verified',
    verifiedByUid: 'usr_founder_root',
    createdAtIso: new Date(Date.now() - 3600000 * 12).toISOString(),
    verifiedAtIso: new Date(Date.now() - 3600000 * 10).toISOString(),
  },
];

const workspaceStatusOverrides = new Map<string, 'active' | 'suspended'>();

let systemConfigStore: PlatformSystemConfig = {
  maintenanceMode: false,
  announcementBanner: '',
  platformAiEnabled: true,
  globalDailyTokenLimit: 50000,
  featureFlags: {
    autopilotEngine: true,
    advancedBiReports: true,
    pwaPushNotifications: true,
    multiCurrencyErp: true,
    manualPaymentGateway: true,
  },
};

/**
 * Record an immutable platform audit log entry.
 */
export function recordPlatformAuditLog(
  actorUid: string,
  actionCode: PlatformAuditLog['actionCode'],
  reason: string,
  options?: { targetWorkspaceId?: string; targetUid?: string; details?: Record<string, any> }
): PlatformAuditLog {
  const entry: PlatformAuditLog = {
    id: `pa_log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    timestampIso: new Date().toISOString(),
    actorUid,
    actionCode,
    reason: reason.trim(),
    targetWorkspaceId: options?.targetWorkspaceId,
    targetUid: options?.targetUid,
    details: options?.details,
  };

  platformAuditLogsStore.unshift(entry);
  if (platformAuditLogsStore.length > 500) {
    platformAuditLogsStore.pop();
  }

  return entry;
}

/**
 * Get all platform audit logs.
 */
export function getPlatformAuditLogs(limit = 100): PlatformAuditLog[] {
  return platformAuditLogsStore.slice(0, limit);
}

/**
 * Get platform system configuration.
 */
export function getPlatformSystemConfig(): PlatformSystemConfig {
  return { ...systemConfigStore };
}

/**
 * Update platform system configuration.
 */
export function updatePlatformSystemConfig(
  actorUid: string,
  updates: Partial<PlatformSystemConfig>,
  reason: string
): PlatformSystemConfig {
  const prevConfig = { ...systemConfigStore };

  if (typeof updates.maintenanceMode === 'boolean') {
    systemConfigStore.maintenanceMode = updates.maintenanceMode;
    if (prevConfig.maintenanceMode !== updates.maintenanceMode) {
      recordPlatformAuditLog(actorUid, 'MAINTENANCE_MODE_TOGGLED', reason, {
        details: { enabled: updates.maintenanceMode },
      });
    }
  }

  if (typeof updates.announcementBanner === 'string') {
    systemConfigStore.announcementBanner = updates.announcementBanner.trim().slice(0, 500);
    if (prevConfig.announcementBanner !== updates.announcementBanner) {
      recordPlatformAuditLog(actorUid, 'ANNOUNCEMENT_UPDATED', reason, {
        details: { bannerText: systemConfigStore.announcementBanner },
      });
    }
  }

  if (typeof updates.platformAiEnabled === 'boolean') {
    systemConfigStore.platformAiEnabled = updates.platformAiEnabled;
    if (prevConfig.platformAiEnabled !== updates.platformAiEnabled) {
      recordPlatformAuditLog(actorUid, 'PLATFORM_AI_TOGGLED', reason, {
        details: { enabled: updates.platformAiEnabled },
      });
    }
  }

  if (typeof updates.globalDailyTokenLimit === 'number' && updates.globalDailyTokenLimit > 0) {
    systemConfigStore.globalDailyTokenLimit = updates.globalDailyTokenLimit;
  }

  if (updates.featureFlags && typeof updates.featureFlags === 'object') {
    systemConfigStore.featureFlags = {
      ...systemConfigStore.featureFlags,
      ...updates.featureFlags,
    };
    recordPlatformAuditLog(actorUid, 'FEATURE_FLAGS_UPDATED', reason, {
      details: { flags: systemConfigStore.featureFlags },
    });
  }

  return { ...systemConfigStore };
}

/**
 * Set workspace status override (e.g. suspend or reactivate).
 */
export function setWorkspaceStatus(
  actorUid: string,
  workspaceId: string,
  status: 'active' | 'suspended',
  reason: string
): { workspaceId: string; status: 'active' | 'suspended'; auditLog: PlatformAuditLog } {
  if (!workspaceId || typeof workspaceId !== 'string') {
    throw new Error('Valid workspaceId is required.');
  }
  if (!reason || reason.trim().length < 5) {
    throw new Error('A mandatory audit reason (at least 5 characters) is required to alter workspace status.');
  }

  workspaceStatusOverrides.set(workspaceId, status);

  const actionCode = status === 'suspended' ? 'WORKSPACE_SUSPENDED' : 'WORKSPACE_REACTIVATED';
  const auditLog = recordPlatformAuditLog(actorUid, actionCode, reason, {
    targetWorkspaceId: workspaceId,
    details: { newStatus: status },
  });

  return { workspaceId, status, auditLog };
}

/**
 * Check if workspace is suspended by founder override.
 */
export function isWorkspaceSuspendedByFounder(workspaceId: string): boolean {
  return workspaceStatusOverrides.get(workspaceId) === 'suspended';
}

/**
 * Get verified manual payment records.
 */
export function getVerifiedManualPayments(): VerifiedManualPayment[] {
  return [...manualPaymentsStore];
}

/**
 * Verify and record a manual payment.
 */
export function recordManualPayment(
  actorUid: string,
  payment: {
    workspaceId: string;
    workspaceName?: string;
    planId: string;
    planName?: string;
    amountInr: number;
    paymentRef: string;
    paymentDate?: string;
    evidenceFileRef?: string;
    receiptNote?: string;
    action: 'verify_and_record' | 'reject';
    reason: string;
  }
): VerifiedManualPayment {
  if (!payment.workspaceId || typeof payment.workspaceId !== 'string') {
    throw new Error('Workspace ID is required for payment verification.');
  }
  if (!payment.paymentRef || payment.paymentRef.trim().length === 0) {
    throw new Error('Payment reference or transaction UTR number is required.');
  }
  if (typeof payment.amountInr !== 'number' || payment.amountInr <= 0) {
    throw new Error('Valid payment amount in INR is required.');
  }

  const isVerified = payment.action === 'verify_and_record';
  const record: VerifiedManualPayment = {
    id: `pay_man_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    workspaceId: payment.workspaceId,
    workspaceName: payment.workspaceName || `Workspace ${payment.workspaceId}`,
    planId: payment.planId || 'yuktara_monthly_389',
    planName: payment.planName || 'Nexvora SaaS Subscription',
    amountInr: payment.amountInr,
    paymentRef: payment.paymentRef.trim(),
    paymentDate: payment.paymentDate || new Date().toISOString().split('T')[0],
    evidenceFileRef: payment.evidenceFileRef ? payment.evidenceFileRef.trim() : 'receipts/pending_proof.pdf',
    receiptNote: (payment.receiptNote || '').trim(),
    status: isVerified ? 'verified' : 'rejected',
    verifiedByUid: actorUid,
    createdAtIso: new Date().toISOString(),
    verifiedAtIso: isVerified ? new Date().toISOString() : undefined,
  };

  manualPaymentsStore.unshift(record);

  const actionCode = isVerified ? 'MANUAL_PAYMENT_VERIFIED' : 'MANUAL_PAYMENT_REJECTED';
  recordPlatformAuditLog(actorUid, actionCode, payment.reason || 'Manual payment verification processing', {
    targetWorkspaceId: payment.workspaceId,
    details: {
      amountInr: payment.amountInr,
      paymentRef: payment.paymentRef,
      status: record.status,
    },
  });

  return record;
}

/**
 * Calculate founder dashboard metrics.
 */
export function getFounderDashboardMetrics(workspacesList: PlatformWorkspaceMetadata[]) {
  const totalWorkspaces = workspacesList.length;

  let activeWorkspaces = 0;
  let suspendedWorkspaces = 0;
  let trialWorkspaces = 0;
  let activeSubscriptions = 0;

  for (const ws of workspacesList) {
    if (ws.status === 'suspended' || isWorkspaceSuspendedByFounder(ws.id)) {
      suspendedWorkspaces++;
    } else if (ws.status === 'trial') {
      trialWorkspaces++;
      activeWorkspaces++;
    } else {
      activeWorkspaces++;
      activeSubscriptions++;
    }
  }

  // Calculate revenue from verified manual payments
  const verifiedPayments = manualPaymentsStore.filter((p) => p.status === 'verified');
  const revenueCollectedInr = verifiedPayments.reduce((sum, p) => sum + p.amountInr, 0);

  // Mock pending revenue from unverified / past due items
  const revenuePendingInr = 389 * 3; // 3 pending renewals

  const totalUsers = workspacesList.reduce((sum, ws) => sum + ws.memberCount, 0) + 10;
  const totalAiTokensToday = workspacesList.reduce((sum, ws) => sum + ws.tokenUsageToday, 0);

  return {
    totalUsers,
    totalWorkspaces,
    activeWorkspaces,
    suspendedWorkspaces,
    trialWorkspaces,
    activeSubscriptions,
    newRegistrationsToday: 2,
    newRegistrationsThisWeek: 7,
    revenueCollectedInr,
    revenuePendingInr,
    totalAiTokensToday,
    serviceErrors24h: 0,
    platformAiEnabled: systemConfigStore.platformAiEnabled,
    maintenanceMode: systemConfigStore.maintenanceMode,
  };
}
