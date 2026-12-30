import { getBusinessTypeConfig } from '../config/businessTypes';
import { db, doc, serverTimestamp, writeBatch } from '../lib/firebase';
import { NexvoraAppError, handleFirestoreError, OperationType } from '../lib/errors';
import {
  generateSafeId,
  sanitizeString,
  withTenantWriteGuard,
} from '../security/primitives';
import type {
  AudienceSegmentFilterType,
  BusinessType,
  CampaignActivityChannel,
  CampaignActivityStatus,
  CampaignActivityStructuredPayload,
  CampaignAudienceStructuredPayload,
  CampaignObjective,
  CampaignStatus,
  CampaignStructuredPayload,
  CampaignType,
  TenantSecurityContext,
  WorkspaceRecord,
} from '../types/domain';
import { serializeBusinessActivityPayload } from './calendarActivityService';
import { writeAuditLog } from './workspaceService';

export interface EnrichedCampaignPerformance {
  record: WorkspaceRecord;
  meta: CampaignStructuredPayload;
  code: string;
  name: string;
  status: CampaignStatus;
  campaignType: CampaignType;
  objective: CampaignObjective;
  audienceSegmentCode: string;
  audienceSegmentName: string;
  ownerName: string;
  ownerEmail: string;
  startDateIso: string;
  endDateIso: string;
  budgetAmount: number;
  actualSpend: number;
  remainingBudget: number;
  budgetUtilizationPct: number;
  targetLeads: number;
  leadsGenerated: number;
  conversionsCount: number;
  customersAcquired: number;
  opportunitiesCount: number;
  attributedRevenue: number;
  netRoiPct: number;
  costPerLead: number;
  costPerAcquisition: number;
  conversionRatePct: number;
  activitiesCount: number;
  engagedActivitiesCount: number;
  linkedLeads: WorkspaceRecord[];
  linkedCustomers: WorkspaceRecord[];
  linkedOpportunities: WorkspaceRecord[];
  linkedCalendarActivities: WorkspaceRecord[];
  campaignActivities: WorkspaceRecord[];
}

export interface CampaignPortfolioAnalytics {
  totalCampaigns: number;
  activeCampaigns: number;
  completedCampaigns: number;
  totalAudienceSegments: number;
  totalEstimatedReach: number;
  totalActivitiesCount: number;
  totalBudget: number;
  totalSpend: number;
  budgetUtilizationPct: number;
  totalTargetLeads: number;
  totalLeadsGenerated: number;
  totalConversions: number;
  totalCustomersAcquired: number;
  totalOpportunities: number;
  totalAttributedRevenue: number;
  netProfitContribution: number;
  blendedRoiPct: number;
  blendedCostPerLead: number;
  blendedCostPerAcquisition: number;
  blendedConversionRatePct: number;
  channelBreakdown: {
    channel: CampaignActivityChannel;
    total: number;
    engagedOrResponded: number;
    converted: number;
  }[];
  enrichedCampaigns: EnrichedCampaignPerformance[];
}

export function calculateRoiPct(attributedRevenue: number, actualSpend: number): number {
  const rev = Math.max(0, Number(attributedRevenue) || 0);
  const spend = Math.max(0, Number(actualSpend) || 0);
  if (spend <= 0) {
    return rev > 0 ? 100 : 0;
  }
  return Math.round(((rev - spend) / spend) * 1000) / 10;
}

export function serializeCampaignPayload(payload: CampaignStructuredPayload): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseCampaignPayload(record: WorkspaceRecord): CampaignStructuredPayload {
  const fallbackDate =
    record.dateIso && record.dateIso.length >= 10
      ? record.dateIso.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<CampaignStructuredPayload>;
      const budgetAmount = Number(parsed.budgetAmount ?? record.amount) || 0;
      const actualSpend = Number(parsed.actualSpend ?? record.taxAmount) || 0;
      const attributedRevenue = Number(parsed.attributedRevenue) || 0;
      return {
        campaignType:
          (parsed.campaignType as CampaignType) ||
          (record.category as CampaignType) ||
          'Email & Newsletter',
        objective: (parsed.objective as CampaignObjective) || 'Lead Generation',
        audienceSegmentId: parsed.audienceSegmentId || '',
        audienceSegmentCode: parsed.audienceSegmentCode || record.referenceCode || 'AUD-ALL',
        audienceSegmentName: parsed.audienceSegmentName || record.subtitle || 'All CRM Contacts',
        targetSegmentCriteria: parsed.targetSegmentCriteria || 'Active CRM Accounts & Qualified Leads',
        startDateIso: parsed.startDateIso || fallbackDate,
        endDateIso: parsed.endDateIso || fallbackDate,
        ownerName: parsed.ownerName || record.partyName || 'Ananya Deshmukh',
        ownerEmail: parsed.ownerEmail || record.partyEmail || '',
        budgetAmount,
        actualSpend,
        targetLeads: Math.max(1, Number(parsed.targetLeads ?? record.minThreshold) || 20),
        leadsGenerated: Math.max(0, Number(parsed.leadsGenerated ?? record.quantity) || 0),
        conversionsCount: Math.max(0, Number(parsed.conversionsCount) || 0),
        customersAcquired: Math.max(0, Number(parsed.customersAcquired) || 0),
        opportunitiesCount: Math.max(0, Number(parsed.opportunitiesCount) || 0),
        attributedRevenue,
        roiPct:
          parsed.roiPct !== undefined
            ? Number(parsed.roiPct)
            : calculateRoiPct(attributedRevenue, actualSpend),
        linkedLeadCodes: Array.isArray(parsed.linkedLeadCodes) ? parsed.linkedLeadCodes : [],
        linkedCustomerCodes: Array.isArray(parsed.linkedCustomerCodes)
          ? parsed.linkedCustomerCodes
          : [],
        linkedOpportunityCodes: Array.isArray(parsed.linkedOpportunityCodes)
          ? parsed.linkedOpportunityCodes
          : [],
        linkedCalendarCodes: Array.isArray(parsed.linkedCalendarCodes)
          ? parsed.linkedCalendarCodes
          : [],
        keyMessage: parsed.keyMessage || '',
        notes: parsed.notes || '',
      };
    }
  } catch {
    // Fallback below
  }

  const budgetAmount = record.amount || 50000;
  const actualSpend = record.taxAmount || 20000;
  const leadsGenerated = record.quantity || 8;
  const attributedRevenue = budgetAmount * 2.4;

  return {
    campaignType: (record.category as CampaignType) || 'Email & Newsletter',
    objective: 'Lead Generation',
    audienceSegmentId: '',
    audienceSegmentCode: record.referenceCode || 'AUD-ALL',
    audienceSegmentName: record.subtitle || 'All CRM Contacts',
    targetSegmentCriteria: 'Active CRM Accounts & Qualified Leads',
    startDateIso: fallbackDate,
    endDateIso: fallbackDate,
    ownerName: record.partyName || 'Ananya Deshmukh',
    ownerEmail: record.partyEmail || '',
    budgetAmount,
    actualSpend,
    targetLeads: record.minThreshold || 20,
    leadsGenerated,
    conversionsCount: Math.max(1, Math.round(leadsGenerated * 0.35)),
    customersAcquired: Math.max(1, Math.round(leadsGenerated * 0.25)),
    opportunitiesCount: Math.max(1, Math.round(leadsGenerated * 0.4)),
    attributedRevenue,
    roiPct: calculateRoiPct(attributedRevenue, actualSpend),
    linkedLeadCodes: [],
    linkedCustomerCodes: [],
    linkedOpportunityCodes: [],
    linkedCalendarCodes: [],
    keyMessage: record.subtitle || '',
    notes: record.notes || '',
  };
}

export function serializeCampaignAudiencePayload(
  payload: CampaignAudienceStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseCampaignAudiencePayload(
  record: WorkspaceRecord
): CampaignAudienceStructuredPayload {
  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<CampaignAudienceStructuredPayload>;
      return {
        segmentFilterType:
          (parsed.segmentFilterType as AudienceSegmentFilterType) ||
          (record.category as AudienceSegmentFilterType) ||
          'All CRM Contacts',
        minLifetimeValue: Number(parsed.minLifetimeValue ?? record.minThreshold) || 0,
        includedStatuses: Array.isArray(parsed.includedStatuses) ? parsed.includedStatuses : [],
        matchedCustomerCodes: Array.isArray(parsed.matchedCustomerCodes)
          ? parsed.matchedCustomerCodes
          : [],
        matchedLeadCodes: Array.isArray(parsed.matchedLeadCodes) ? parsed.matchedLeadCodes : [],
        estimatedReach: Math.max(0, Number(parsed.estimatedReach ?? record.quantity) || 0),
        ownerName: parsed.ownerName || record.partyName || 'Ananya Deshmukh',
        description: parsed.description || record.subtitle || '',
      };
    }
  } catch {
    // Fallback below
  }

  return {
    segmentFilterType: (record.category as AudienceSegmentFilterType) || 'All CRM Contacts',
    minLifetimeValue: record.minThreshold || 0,
    includedStatuses: ['Active', 'VIP Account', 'Qualified'],
    matchedCustomerCodes: [],
    matchedLeadCodes: [],
    estimatedReach: record.quantity || 12,
    ownerName: record.partyName || 'Ananya Deshmukh',
    description: record.subtitle || record.notes || 'Dynamic CRM Segment',
  };
}

export function serializeCampaignActivityPayload(
  payload: CampaignActivityStructuredPayload
): string {
  return JSON.stringify(payload).slice(0, 2000);
}

export function parseCampaignActivityPayload(
  record: WorkspaceRecord
): CampaignActivityStructuredPayload {
  const fallbackDate =
    record.dateIso && record.dateIso.length >= 10
      ? record.dateIso.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  try {
    if (record.notes && record.notes.trim().startsWith('{')) {
      const parsed = JSON.parse(record.notes) as Partial<CampaignActivityStructuredPayload>;
      return {
        campaignRecordId: parsed.campaignRecordId || '',
        campaignCode: parsed.campaignCode || record.referenceCode || '',
        campaignName: parsed.campaignName || record.subtitle || '',
        channel:
          (parsed.channel as CampaignActivityChannel) ||
          (record.category as CampaignActivityChannel) ||
          'Email Outreach',
        audienceSegmentCode: parsed.audienceSegmentCode || '',
        recipientType: parsed.recipientType || 'Customer',
        recipientRecordId: parsed.recipientRecordId || '',
        recipientCode: parsed.recipientCode || '',
        recipientName: parsed.recipientName || record.partyName || '',
        recipientEmail: parsed.recipientEmail || record.partyEmail || '',
        assignedOwner: parsed.assignedOwner || 'Ananya Deshmukh',
        scheduledDateIso: parsed.scheduledDateIso || fallbackDate,
        executedAtIso: parsed.executedAtIso || fallbackDate,
        subjectOrHook: parsed.subjectOrHook || record.title,
        messageSummary: parsed.messageSummary || '',
        outcomeNotes: parsed.outcomeNotes || '',
        generatedLeadCode: parsed.generatedLeadCode || '',
        generatedOpportunityCode: parsed.generatedOpportunityCode || '',
        syncedCalendarActivityCode: parsed.syncedCalendarActivityCode || '',
      };
    }
  } catch {
    // Fallback below
  }

  return {
    campaignRecordId: '',
    campaignCode: record.referenceCode || '',
    campaignName: record.subtitle || '',
    channel: (record.category as CampaignActivityChannel) || 'Email Outreach',
    audienceSegmentCode: '',
    recipientType: 'Customer',
    recipientRecordId: '',
    recipientCode: '',
    recipientName: record.partyName || 'CRM Contact',
    recipientEmail: record.partyEmail || '',
    assignedOwner: 'Ananya Deshmukh',
    scheduledDateIso: fallbackDate,
    executedAtIso: fallbackDate,
    subjectOrHook: record.title,
    messageSummary: record.notes || '',
    outcomeNotes: '',
    generatedLeadCode: '',
    generatedOpportunityCode: '',
    syncedCalendarActivityCode: '',
  };
}

/**
 * Evaluates live CRM customers and leads against an audience segment criteria.
 */
export function evaluateAudienceSegmentReach(
  filterType: AudienceSegmentFilterType,
  minLifetimeValue: number,
  records: WorkspaceRecord[],
  customSelectedCodes?: string[]
): {
  matchedCustomers: WorkspaceRecord[];
  matchedLeads: WorkspaceRecord[];
  matchedCustomerCodes: string[];
  matchedLeadCodes: string[];
  estimatedReach: number;
  combinedValue: number;
} {
  const customers = records.filter((r) => r.module === 'customer');
  const leads = records.filter((r) => r.module === 'lead');
  const minVal = Math.max(0, Number(minLifetimeValue) || 0);

  let matchedCustomers: WorkspaceRecord[] = [];
  let matchedLeads: WorkspaceRecord[] = [];

  if (filterType === 'All CRM Contacts') {
    matchedCustomers = customers.filter((c) => c.amount >= minVal);
    matchedLeads = leads.filter((l) => l.amount >= minVal);
  } else if (filterType === 'Active Customers') {
    matchedCustomers = customers.filter(
      (c) => (c.status === 'Active' || c.status === 'VIP Account' || c.status === 'Onboarding') && c.amount >= minVal
    );
  } else if (filterType === 'VIP & High-Value') {
    const threshold = Math.max(minVal, 100000);
    matchedCustomers = customers.filter(
      (c) => c.status === 'VIP Account' || c.amount >= threshold
    );
    matchedLeads = leads.filter((l) => l.amount >= threshold);
  } else if (filterType === 'Open CRM Leads') {
    matchedLeads = leads.filter(
      (l) => l.status !== 'Closed Lost' && l.amount >= minVal
    );
  } else if (filterType === 'Industry / Vertical Match') {
    matchedCustomers = customers.filter((c) => c.amount >= minVal);
    matchedLeads = leads.filter((l) => l.status === 'Qualified' || l.status === 'Proposal Sent' || l.status === 'Negotiation');
  } else if (filterType === 'Custom CRM Selection' && Array.isArray(customSelectedCodes)) {
    const codeSet = new Set(customSelectedCodes.map((c) => c.toLowerCase()));
    matchedCustomers = customers.filter((c) => codeSet.has(c.code.toLowerCase()));
    matchedLeads = leads.filter((l) => codeSet.has(l.code.toLowerCase()));
  } else {
    matchedCustomers = customers;
    matchedLeads = leads;
  }

  const matchedCustomerCodes = matchedCustomers.map((c) => c.code);
  const matchedLeadCodes = matchedLeads.map((l) => l.code);
  const estimatedReach = Math.max(
    matchedCustomerCodes.length + matchedLeadCodes.length,
    customers.length + leads.length > 0 ? matchedCustomerCodes.length + matchedLeadCodes.length : 25
  );
  const combinedValue =
    matchedCustomers.reduce((acc, c) => acc + c.amount, 0) +
    matchedLeads.reduce((acc, l) => acc + l.amount, 0);

  return {
    matchedCustomers,
    matchedLeads,
    matchedCustomerCodes,
    matchedLeadCodes,
    estimatedReach,
    combinedValue,
  };
}

/**
 * Computes live full-funnel campaign performance and cross-module attribution
 * across Campaigns, Audiences, Outreach Activities, CRM Leads, Customers,
 * Sales Opportunities (Quotations/Orders/Invoices), and Calendar Activities.
 */
export function computeCampaignPortfolioAnalytics(
  records: WorkspaceRecord[]
): CampaignPortfolioAnalytics {
  const campaignRecords = records.filter((r) => r.module === 'campaign');
  const audienceRecords = records.filter((r) => r.module === 'campaign_audience');
  const activityRecords = records.filter((r) => r.module === 'campaign_activity');
  const allLeads = records.filter((r) => r.module === 'lead');
  const allCustomers = records.filter((r) => r.module === 'customer');
  const allOpportunities = records.filter(
    (r) => r.module === 'quotation' || r.module === 'sales_order' || r.module === 'invoice'
  );
  const allCalendarItems = records.filter(
    (r) => r.module === 'business_activity' || r.module === 'calendar_event'
  );

  const enrichedCampaigns: EnrichedCampaignPerformance[] = campaignRecords.map((rec) => {
    const meta = parseCampaignPayload(rec);
    const codeLower = rec.code.toLowerCase();

    const linkedLeads = allLeads.filter(
      (l) =>
        l.referenceCode.toLowerCase() === codeLower ||
        meta.linkedLeadCodes.some((c) => c.toLowerCase() === l.code.toLowerCase())
    );

    const linkedCustomers = allCustomers.filter(
      (c) =>
        c.referenceCode.toLowerCase() === codeLower ||
        meta.linkedCustomerCodes.some((code) => code.toLowerCase() === c.code.toLowerCase()) ||
        linkedLeads.some(
          (l) =>
            c.referenceCode.toLowerCase() === l.code.toLowerCase() ||
            (l.partyName && c.title.toLowerCase() === l.partyName.toLowerCase())
        )
    );

    const linkedOpportunities = allOpportunities.filter(
      (o) =>
        o.referenceCode.toLowerCase() === codeLower ||
        meta.linkedOpportunityCodes.some((code) => code.toLowerCase() === o.code.toLowerCase())
    );

    const linkedCalendarActivities = allCalendarItems.filter(
      (cal) =>
        cal.referenceCode.toLowerCase() === codeLower ||
        meta.linkedCalendarCodes.some((code) => code.toLowerCase() === cal.code.toLowerCase())
    );

    const campaignActivities = activityRecords.filter((act) => {
      const actMeta = parseCampaignActivityPayload(act);
      return (
        act.referenceCode.toLowerCase() === codeLower ||
        actMeta.campaignCode.toLowerCase() === codeLower ||
        actMeta.campaignRecordId === rec.recordId
      );
    });

    const convertedActivitiesCount = campaignActivities.filter(
      (a) => a.status === 'Converted'
    ).length;
    const engagedActivitiesCount = campaignActivities.filter(
      (a) =>
        a.status === 'Opened / Engaged' ||
        a.status === 'Responded' ||
        a.status === 'Converted'
    ).length;

    const closedWonLeadsCount = linkedLeads.filter(
      (l) => l.status === 'Closed Won' || l.status === 'Converted'
    ).length;

    const leadsGenerated = Math.max(meta.leadsGenerated, linkedLeads.length);
    const customersAcquired = Math.max(
      meta.customersAcquired,
      linkedCustomers.length,
      closedWonLeadsCount
    );
    const opportunitiesCount = Math.max(
      meta.opportunitiesCount,
      linkedOpportunities.length
    );
    const conversionsCount = Math.max(
      meta.conversionsCount,
      customersAcquired + convertedActivitiesCount,
      linkedOpportunities.filter((o) => o.status === 'Accepted' || o.status === 'Paid').length
    );

    const liveLinkedRevenue =
      linkedOpportunities.reduce((acc, o) => acc + o.amount + o.taxAmount, 0) +
      linkedCustomers.reduce((acc, c) => acc + c.amount, 0);
    const attributedRevenue = Math.max(meta.attributedRevenue, liveLinkedRevenue);

    const budgetAmount = Math.max(0, meta.budgetAmount);
    const actualSpend = Math.max(0, meta.actualSpend);
    const remainingBudget = Math.max(0, budgetAmount - actualSpend);
    const budgetUtilizationPct =
      budgetAmount > 0 ? Math.min(999, Math.round((actualSpend / budgetAmount) * 1000) / 10) : 0;

    const netRoiPct = calculateRoiPct(attributedRevenue, actualSpend);
    const costPerLead =
      leadsGenerated > 0 ? Math.round(actualSpend / leadsGenerated) : actualSpend;
    const costPerAcquisition =
      customersAcquired > 0 ? Math.round(actualSpend / customersAcquired) : actualSpend;
    const conversionRatePct =
      leadsGenerated > 0
        ? Math.min(100, Math.round((conversionsCount / leadsGenerated) * 1000) / 10)
        : 0;

    return {
      record: rec,
      meta,
      code: rec.code,
      name: rec.title,
      status: (rec.status as CampaignStatus) || 'Active',
      campaignType: meta.campaignType,
      objective: meta.objective,
      audienceSegmentCode: meta.audienceSegmentCode,
      audienceSegmentName: meta.audienceSegmentName,
      ownerName: meta.ownerName,
      ownerEmail: meta.ownerEmail,
      startDateIso: meta.startDateIso,
      endDateIso: meta.endDateIso,
      budgetAmount,
      actualSpend,
      remainingBudget,
      budgetUtilizationPct,
      targetLeads: meta.targetLeads,
      leadsGenerated,
      conversionsCount,
      customersAcquired,
      opportunitiesCount,
      attributedRevenue,
      netRoiPct,
      costPerLead,
      costPerAcquisition,
      conversionRatePct,
      activitiesCount: campaignActivities.length,
      engagedActivitiesCount,
      linkedLeads,
      linkedCustomers,
      linkedOpportunities,
      linkedCalendarActivities,
      campaignActivities,
    };
  });

  const totalBudget = enrichedCampaigns.reduce((acc, c) => acc + c.budgetAmount, 0);
  const totalSpend = enrichedCampaigns.reduce((acc, c) => acc + c.actualSpend, 0);
  const totalTargetLeads = enrichedCampaigns.reduce((acc, c) => acc + c.targetLeads, 0);
  const totalLeadsGenerated = enrichedCampaigns.reduce((acc, c) => acc + c.leadsGenerated, 0);
  const totalConversions = enrichedCampaigns.reduce((acc, c) => acc + c.conversionsCount, 0);
  const totalCustomersAcquired = enrichedCampaigns.reduce(
    (acc, c) => acc + c.customersAcquired,
    0
  );
  const totalOpportunities = enrichedCampaigns.reduce(
    (acc, c) => acc + c.opportunitiesCount,
    0
  );
  const totalAttributedRevenue = enrichedCampaigns.reduce(
    (acc, c) => acc + c.attributedRevenue,
    0
  );

  const totalEstimatedReach = audienceRecords.reduce((acc, a) => {
    const parsed = parseCampaignAudiencePayload(a);
    return acc + parsed.estimatedReach;
  }, 0);

  const channels: CampaignActivityChannel[] = [
    'Email Outreach',
    'Direct Message / SMS Sim',
    'Outbound Call',
    'Follow-Up Touchpoint',
    'Event Invitation',
  ];

  const channelBreakdown = channels.map((ch) => {
    const matching = activityRecords.filter(
      (a) => parseCampaignActivityPayload(a).channel === ch
    );
    const engagedOrResponded = matching.filter(
      (a) =>
        a.status === 'Opened / Engaged' ||
        a.status === 'Responded' ||
        a.status === 'Converted'
    ).length;
    const converted = matching.filter((a) => a.status === 'Converted').length;
    return {
      channel: ch,
      total: matching.length,
      engagedOrResponded,
      converted,
    };
  });

  return {
    totalCampaigns: enrichedCampaigns.length,
    activeCampaigns: enrichedCampaigns.filter((c) => c.status === 'Active').length,
    completedCampaigns: enrichedCampaigns.filter((c) => c.status === 'Completed').length,
    totalAudienceSegments: audienceRecords.length,
    totalEstimatedReach,
    totalActivitiesCount: activityRecords.length,
    totalBudget,
    totalSpend,
    budgetUtilizationPct:
      totalBudget > 0 ? Math.round((totalSpend / totalBudget) * 1000) / 10 : 0,
    totalTargetLeads,
    totalLeadsGenerated,
    totalConversions,
    totalCustomersAcquired,
    totalOpportunities,
    totalAttributedRevenue,
    netProfitContribution: totalAttributedRevenue - totalSpend,
    blendedRoiPct: calculateRoiPct(totalAttributedRevenue, totalSpend),
    blendedCostPerLead:
      totalLeadsGenerated > 0 ? Math.round(totalSpend / totalLeadsGenerated) : 0,
    blendedCostPerAcquisition:
      totalCustomersAcquired > 0 ? Math.round(totalSpend / totalCustomersAcquired) : 0,
    blendedConversionRatePct:
      totalLeadsGenerated > 0
        ? Math.min(100, Math.round((totalConversions / totalLeadsGenerated) * 1000) / 10)
        : 0,
    channelBreakdown,
    enrichedCampaigns,
  };
}

function buildRawRecordDoc(
  ctx: TenantSecurityContext,
  recordId: string,
  fields: {
    module: WorkspaceRecord['module'];
    code: string;
    title: string;
    subtitle: string;
    status: string;
    category: string;
    priority: string;
    amount: number;
    taxAmount: number;
    quantity: number;
    minThreshold: number;
    balance: number;
    partyName: string;
    partyEmail: string;
    referenceCode: string;
    dateIso: string;
    notes: string;
  }
) {
  return {
    recordId,
    workspaceId: ctx.workspaceId,
    ownerId: ctx.ownerId,
    module: fields.module,
    code: sanitizeString(fields.code, 80) || 'REC-001',
    title: sanitizeString(fields.title, 160) || 'Untitled Record',
    subtitle: sanitizeString(fields.subtitle, 160),
    status: sanitizeString(fields.status, 40) || 'Active',
    category: sanitizeString(fields.category, 80),
    priority: sanitizeString(fields.priority, 30) || 'medium',
    amount: Number(fields.amount) || 0,
    taxAmount: Number(fields.taxAmount) || 0,
    quantity: Number(fields.quantity) || 0,
    minThreshold: Number(fields.minThreshold) || 0,
    balance: Number(fields.balance) || 0,
    partyName: sanitizeString(fields.partyName, 120),
    partyEmail: sanitizeString(fields.partyEmail, 254),
    referenceCode: sanitizeString(fields.referenceCode, 80),
    dateIso: sanitizeString(fields.dateIso, 40) || new Date().toISOString().slice(0, 10),
    notes: sanitizeString(fields.notes, 2000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export interface CreateCampaignAudienceInput {
  segmentCode?: string;
  segmentName: string;
  segmentFilterType: AudienceSegmentFilterType;
  minLifetimeValue: number;
  ownerName: string;
  description: string;
  customSelectedCodes?: string[];
}

export async function createCampaignAudienceSegment(
  ctx: TenantSecurityContext,
  input: CreateCampaignAudienceInput,
  existingRecords: WorkspaceRecord[]
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanName = sanitizeString(input.segmentName, 160);
    if (!cleanName) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Audience segment name is required.');
    }

    const reachEval = evaluateAudienceSegmentReach(
      input.segmentFilterType,
      input.minLifetimeValue,
      existingRecords,
      input.customSelectedCodes
    );

    const recordId = generateSafeId('aud');
    const code =
      sanitizeString(input.segmentCode || '', 80) ||
      `AUD-${Date.now().toString().slice(-4)}`;

    const payload: CampaignAudienceStructuredPayload = {
      segmentFilterType: input.segmentFilterType,
      minLifetimeValue: Math.max(0, Number(input.minLifetimeValue) || 0),
      includedStatuses: ['Active', 'VIP Account', 'Qualified', 'Proposal Sent'],
      matchedCustomerCodes: reachEval.matchedCustomerCodes.slice(0, 25),
      matchedLeadCodes: reachEval.matchedLeadCodes.slice(0, 25),
      estimatedReach: Math.max(1, reachEval.estimatedReach),
      ownerName: sanitizeString(input.ownerName || ctx.actorName, 120),
      description: sanitizeString(input.description, 400),
    };

    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', recordId),
        buildRawRecordDoc(ctx, recordId, {
          module: 'campaign_audience',
          code,
          title: cleanName,
          subtitle: `${input.segmentFilterType} · ${reachEval.matchedCustomerCodes.length} Accounts · ${reachEval.matchedLeadCodes.length} Leads`,
          status: 'Active',
          category: input.segmentFilterType,
          priority: 'high',
          amount: reachEval.combinedValue,
          taxAmount: reachEval.matchedCustomerCodes.length,
          quantity: Math.max(1, reachEval.estimatedReach),
          minThreshold: Math.max(0, Number(input.minLifetimeValue) || 0),
          balance: reachEval.matchedLeadCodes.length,
          partyName: payload.ownerName,
          partyEmail: ctx.actorEmail,
          referenceCode: 'CRM-SEGMENT',
          dateIso: new Date().toISOString().slice(0, 10),
          notes: serializeCampaignAudiencePayload(payload),
        })
      );
      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'marketing.audience.created',
        targetType: 'campaign_audience',
        targetId: recordId,
        summary: `Created CRM audience segment "${cleanName}" [${code}] matching ${payload.estimatedReach} contacts.`,
        severity: 'info',
      });

      return recordId;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `workspaces/${ctx.workspaceId}/records/${recordId}`
      );
    }
  });
}

export interface CreateCampaignInput {
  campaignCode?: string;
  name: string;
  campaignType: CampaignType;
  objective: CampaignObjective;
  audienceSegmentRecord?: WorkspaceRecord;
  customAudienceLabel?: string;
  startDateIso: string;
  endDateIso: string;
  status: CampaignStatus;
  ownerName: string;
  ownerEmail: string;
  budgetAmount: number;
  actualSpend: number;
  targetLeads: number;
  leadsGenerated?: number;
  conversionsCount?: number;
  customersAcquired?: number;
  opportunitiesCount?: number;
  attributedRevenue?: number;
  keyMessage: string;
  notes: string;
  syncLaunchToCalendar?: boolean;
}

export async function createCampaign(
  ctx: TenantSecurityContext,
  input: CreateCampaignInput
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanName = sanitizeString(input.name, 160);
    if (!cleanName) {
      throw new NexvoraAppError('VALIDATION_ERROR', 'Campaign name is required.');
    }

    const recordId = generateSafeId('cmp');
    const code =
      sanitizeString(input.campaignCode || '', 80) ||
      `CMP-${Date.now().toString().slice(-4)}`;

    const budgetAmount = Math.max(0, Number(input.budgetAmount) || 0);
    const actualSpend = Math.max(0, Number(input.actualSpend) || 0);
    const targetLeads = Math.max(1, Number(input.targetLeads) || 20);
    const leadsGenerated = Math.max(0, Number(input.leadsGenerated) || 0);
    const conversionsCount = Math.max(0, Number(input.conversionsCount) || 0);
    const customersAcquired = Math.max(0, Number(input.customersAcquired) || 0);
    const opportunitiesCount = Math.max(0, Number(input.opportunitiesCount) || 0);
    const attributedRevenue = Math.max(0, Number(input.attributedRevenue) || 0);
    const roiPct = calculateRoiPct(attributedRevenue, actualSpend);

    const audCode = input.audienceSegmentRecord?.code || 'AUD-ALL';
    const audName =
      input.audienceSegmentRecord?.title ||
      sanitizeString(input.customAudienceLabel || 'All CRM Contacts', 120);

    const linkedCalendarCodes: string[] = [];
    const calCode = `ACT-${Date.now().toString().slice(-4)}`;
    if (input.syncLaunchToCalendar) {
      linkedCalendarCodes.push(calCode);
    }

    const payload: CampaignStructuredPayload = {
      campaignType: input.campaignType,
      objective: input.objective,
      audienceSegmentId: input.audienceSegmentRecord?.recordId || '',
      audienceSegmentCode: audCode,
      audienceSegmentName: audName,
      targetSegmentCriteria: input.audienceSegmentRecord?.subtitle || audName,
      startDateIso: input.startDateIso || new Date().toISOString().slice(0, 10),
      endDateIso: input.endDateIso || new Date().toISOString().slice(0, 10),
      ownerName: sanitizeString(input.ownerName || ctx.actorName, 120),
      ownerEmail: sanitizeString(input.ownerEmail || ctx.actorEmail, 254),
      budgetAmount,
      actualSpend,
      targetLeads,
      leadsGenerated,
      conversionsCount,
      customersAcquired,
      opportunitiesCount,
      attributedRevenue,
      roiPct,
      linkedLeadCodes: [],
      linkedCustomerCodes: [],
      linkedOpportunityCodes: [],
      linkedCalendarCodes,
      keyMessage: sanitizeString(input.keyMessage, 300),
      notes: sanitizeString(input.notes, 400),
    };

    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', recordId),
        buildRawRecordDoc(ctx, recordId, {
          module: 'campaign',
          code,
          title: cleanName,
          subtitle: `${input.campaignType} · ${audName} · ${input.objective}`,
          status: input.status || 'Active',
          category: input.campaignType,
          priority: budgetAmount >= 100000 ? 'high' : 'medium',
          amount: budgetAmount,
          taxAmount: actualSpend,
          quantity: leadsGenerated,
          minThreshold: targetLeads,
          balance: roiPct,
          partyName: payload.ownerName,
          partyEmail: payload.ownerEmail,
          referenceCode: audCode,
          dateIso: payload.startDateIso,
          notes: serializeCampaignPayload(payload),
        })
      );

      if (input.syncLaunchToCalendar) {
        const calId = generateSafeId('bact');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', calId),
          buildRawRecordDoc(ctx, calId, {
            module: 'business_activity',
            code: calCode,
            title: `Campaign Launch & Review: ${cleanName}`,
            subtitle: `Campaign ${code} · Segment: ${audName}`,
            status: 'Planned',
            category: 'Follow-Up',
            priority: 'high',
            amount: budgetAmount,
            taxAmount: 30,
            quantity: 30,
            minThreshold: 60,
            balance: 0,
            partyName: payload.ownerName,
            partyEmail: payload.ownerEmail,
            referenceCode: code,
            dateIso: payload.startDateIso,
            notes: serializeBusinessActivityPayload({
              activityType: 'Follow-Up',
              dueDateIso: payload.startDateIso,
              dueTime: '10:30',
              durationMinutes: 30,
              locationOrLink: `Marketing Hub · ${code}`,
              attendees: [payload.ownerName],
              assignedEmployeeName: payload.ownerName,
              assignedEmployeeEmail: payload.ownerEmail,
              customerCode: audCode,
              customerName: audName,
              contactEmail: payload.ownerEmail,
              projectCode: '',
              projectTitle: '',
              salesCode: '',
              ticketCode: '',
              linkedModule: 'marketing_campaigns',
              linkedRecordId: recordId,
              linkedRecordCode: code,
              linkedRecordTitle: cleanName,
              reminderMinutesBefore: 60,
              reminderNotified: false,
              notes: `Campaign launch review for ${cleanName} (${input.objective}).`,
              outcomeLog: '',
              completedAtIso: '',
            }),
          })
        );
      }

      if (input.status === 'Active') {
        const notifId = generateSafeId('ntf');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', notifId),
          buildRawRecordDoc(ctx, notifId, {
            module: 'notification',
            code: `NTF-${Date.now().toString().slice(-4)}`,
            title: `Campaign Active: ${cleanName} [${code}]`,
            subtitle: `Audience: ${audName} · Budget: ${budgetAmount.toLocaleString()}`,
            status: 'Unread',
            category: 'Marketing Alert',
            priority: 'medium',
            amount: budgetAmount,
            taxAmount: 0,
            quantity: 1,
            minThreshold: 0,
            balance: 0,
            partyName: payload.ownerName,
            partyEmail: payload.ownerEmail,
            referenceCode: code,
            dateIso: payload.startDateIso,
            notes: `Campaign "${cleanName}" is live targeting ${audName} (${input.objective}).`,
          })
        );
      }

      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'marketing.campaign.created',
        targetType: 'campaign',
        targetId: recordId,
        summary: `Created campaign "${cleanName}" [${code}] (${input.campaignType}, budget ${budgetAmount.toLocaleString()}, status ${input.status}).`,
        severity: 'info',
      });

      return recordId;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `workspaces/${ctx.workspaceId}/records/${recordId}`
      );
    }
  });
}

export async function updateCampaignStatusAndMetrics(
  ctx: TenantSecurityContext,
  campaignRecord: WorkspaceRecord,
  updates: {
    status?: CampaignStatus;
    actualSpend?: number;
    budgetAmount?: number;
    leadsGenerated?: number;
    conversionsCount?: number;
    customersAcquired?: number;
    opportunitiesCount?: number;
    attributedRevenue?: number;
  }
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const existing = parseCampaignPayload(campaignRecord);
    const nextStatus = updates.status ?? (campaignRecord.status as CampaignStatus);
    const nextBudget =
      updates.budgetAmount !== undefined ? Math.max(0, Number(updates.budgetAmount)) : existing.budgetAmount;
    const nextSpend =
      updates.actualSpend !== undefined ? Math.max(0, Number(updates.actualSpend)) : existing.actualSpend;
    const nextLeads =
      updates.leadsGenerated !== undefined
        ? Math.max(0, Number(updates.leadsGenerated))
        : existing.leadsGenerated;
    const nextConversions =
      updates.conversionsCount !== undefined
        ? Math.max(0, Number(updates.conversionsCount))
        : existing.conversionsCount;
    const nextCustomers =
      updates.customersAcquired !== undefined
        ? Math.max(0, Number(updates.customersAcquired))
        : existing.customersAcquired;
    const nextOpportunities =
      updates.opportunitiesCount !== undefined
        ? Math.max(0, Number(updates.opportunitiesCount))
        : existing.opportunitiesCount;
    const nextRevenue =
      updates.attributedRevenue !== undefined
        ? Math.max(0, Number(updates.attributedRevenue))
        : existing.attributedRevenue;
    const nextRoi = calculateRoiPct(nextRevenue, nextSpend);

    const updatedPayload: CampaignStructuredPayload = {
      ...existing,
      budgetAmount: nextBudget,
      actualSpend: nextSpend,
      leadsGenerated: nextLeads,
      conversionsCount: nextConversions,
      customersAcquired: nextCustomers,
      opportunitiesCount: nextOpportunities,
      attributedRevenue: nextRevenue,
      roiPct: nextRoi,
    };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', campaignRecord.recordId), {
        status: nextStatus,
        amount: nextBudget,
        taxAmount: nextSpend,
        quantity: nextLeads,
        balance: nextRoi,
        notes: serializeCampaignPayload(updatedPayload),
        updatedAt: serverTimestamp(),
      });

      if (updates.status && updates.status !== campaignRecord.status) {
        const notifId = generateSafeId('ntf');
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', notifId),
          buildRawRecordDoc(ctx, notifId, {
            module: 'notification',
            code: `NTF-${Date.now().toString().slice(-4)}`,
            title: `Campaign ${nextStatus}: ${campaignRecord.title}`,
            subtitle: `${campaignRecord.code} · ROI: ${nextRoi}% · Revenue: ${nextRevenue.toLocaleString()}`,
            status: 'Unread',
            category: 'Marketing Alert',
            priority: 'medium',
            amount: nextRevenue,
            taxAmount: nextSpend,
            quantity: nextLeads,
            minThreshold: 0,
            balance: nextRoi,
            partyName: existing.ownerName,
            partyEmail: existing.ownerEmail,
            referenceCode: campaignRecord.code,
            dateIso: new Date().toISOString().slice(0, 10),
            notes: `Campaign ${campaignRecord.code} transitioned from ${campaignRecord.status} to ${nextStatus}.`,
          })
        );
      }

      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'marketing.campaign.updated',
        targetType: 'campaign',
        targetId: campaignRecord.recordId,
        summary: `Updated campaign [${campaignRecord.code}] status=${nextStatus}, spend=${nextSpend.toLocaleString()}, revenue=${nextRevenue.toLocaleString()}, ROI=${nextRoi}%.`,
        severity: 'info',
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `workspaces/${ctx.workspaceId}/records/${campaignRecord.recordId}`
      );
    }
  });
}

export interface LogCampaignActivityInput {
  campaignRecord: WorkspaceRecord;
  channel: CampaignActivityChannel;
  status: CampaignActivityStatus;
  recipientType: 'Customer' | 'Lead' | 'Segment Batch';
  recipientRecord?: WorkspaceRecord;
  customRecipientName?: string;
  customRecipientEmail?: string;
  assignedOwner: string;
  scheduledDateIso: string;
  subjectOrHook: string;
  messageSummary: string;
  outcomeNotes: string;
  activitySpendCost?: number;
  syncToCalendar?: boolean;
}

export async function logCampaignActivityTouchpoint(
  ctx: TenantSecurityContext,
  input: LogCampaignActivityInput
): Promise<string> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanSubject = sanitizeString(input.subjectOrHook, 160);
    if (!cleanSubject) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Outreach subject or activity hook is required.'
      );
    }

    const campaignMeta = parseCampaignPayload(input.campaignRecord);
    const actId = generateSafeId('cact');
    const actCode = `CACT-${Date.now().toString().slice(-4)}`;
    const calCode = input.syncToCalendar ? `ACT-${Date.now().toString().slice(-4)}` : '';

    const recipientName =
      input.recipientRecord?.title ||
      input.recipientRecord?.partyName ||
      sanitizeString(input.customRecipientName || campaignMeta.audienceSegmentName, 120);
    const recipientEmail =
      input.recipientRecord?.partyEmail ||
      sanitizeString(input.customRecipientEmail || '', 254);
    const recipientCode =
      input.recipientRecord?.code || campaignMeta.audienceSegmentCode || 'AUD-ALL';

    const activityPayload: CampaignActivityStructuredPayload = {
      campaignRecordId: input.campaignRecord.recordId,
      campaignCode: input.campaignRecord.code,
      campaignName: input.campaignRecord.title,
      channel: input.channel,
      audienceSegmentCode: campaignMeta.audienceSegmentCode,
      recipientType: input.recipientType,
      recipientRecordId: input.recipientRecord?.recordId || '',
      recipientCode,
      recipientName,
      recipientEmail,
      assignedOwner: sanitizeString(input.assignedOwner || ctx.actorName, 120),
      scheduledDateIso: input.scheduledDateIso || new Date().toISOString().slice(0, 10),
      executedAtIso: new Date().toISOString().slice(0, 10),
      subjectOrHook: cleanSubject,
      messageSummary: sanitizeString(input.messageSummary, 400),
      outcomeNotes: sanitizeString(input.outcomeNotes, 300),
      generatedLeadCode: '',
      generatedOpportunityCode: '',
      syncedCalendarActivityCode: calCode,
    };

    const spendDelta = Math.max(0, Number(input.activitySpendCost) || 0);
    const nextSpend = campaignMeta.actualSpend + spendDelta;
    const nextConversions =
      input.status === 'Converted'
        ? campaignMeta.conversionsCount + 1
        : campaignMeta.conversionsCount;
    const nextRoi = calculateRoiPct(campaignMeta.attributedRevenue, nextSpend);

    const updatedCampaignPayload: CampaignStructuredPayload = {
      ...campaignMeta,
      actualSpend: nextSpend,
      conversionsCount: nextConversions,
      roiPct: nextRoi,
      linkedCalendarCodes: calCode
        ? Array.from(new Set([...campaignMeta.linkedCalendarCodes, calCode]))
        : campaignMeta.linkedCalendarCodes,
    };

    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', actId),
        buildRawRecordDoc(ctx, actId, {
          module: 'campaign_activity',
          code: actCode,
          title: cleanSubject,
          subtitle: `${input.channel} · ${input.campaignRecord.title} (${recipientName})`,
          status: input.status || 'Sent / Contacted',
          category: input.channel,
          priority: input.status === 'Converted' ? 'high' : 'medium',
          amount: spendDelta,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: recipientName,
          partyEmail: recipientEmail,
          referenceCode: input.campaignRecord.code,
          dateIso: activityPayload.scheduledDateIso,
          notes: serializeCampaignActivityPayload(activityPayload),
        })
      );

      // Update parent campaign metrics
      batch.update(
        doc(db, 'workspaces', ctx.workspaceId, 'records', input.campaignRecord.recordId),
        {
          taxAmount: nextSpend,
          balance: nextRoi,
          notes: serializeCampaignPayload(updatedCampaignPayload),
          updatedAt: serverTimestamp(),
        }
      );

      // Optionally sync to Calendar & Business Activities
      if (input.syncToCalendar && calCode) {
        const calId = generateSafeId('bact');
        const mappedType =
          input.channel === 'Outbound Call'
            ? 'Call'
            : input.channel === 'Event Invitation'
            ? 'Meeting'
            : 'Follow-Up';
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', calId),
          buildRawRecordDoc(ctx, calId, {
            module: 'business_activity',
            code: calCode,
            title: `Campaign ${mappedType}: ${cleanSubject}`,
            subtitle: `${input.campaignRecord.code} · ${recipientName}`,
            status: input.status === 'Converted' ? 'Completed' : 'Planned',
            category: mappedType,
            priority: 'high',
            amount: spendDelta,
            taxAmount: 30,
            quantity: 30,
            minThreshold: 30,
            balance: 0,
            partyName: activityPayload.assignedOwner,
            partyEmail: recipientEmail,
            referenceCode: input.campaignRecord.code,
            dateIso: activityPayload.scheduledDateIso,
            notes: serializeBusinessActivityPayload({
              activityType: mappedType,
              dueDateIso: activityPayload.scheduledDateIso,
              dueTime: '14:30',
              durationMinutes: 30,
              locationOrLink: `${input.channel} (${input.campaignRecord.code})`,
              attendees: [recipientName, activityPayload.assignedOwner],
              assignedEmployeeName: activityPayload.assignedOwner,
              assignedEmployeeEmail: ctx.actorEmail,
              customerCode: recipientCode,
              customerName: recipientName,
              contactEmail: recipientEmail,
              projectCode: '',
              projectTitle: '',
              salesCode: '',
              ticketCode: '',
              linkedModule: 'marketing_campaigns',
              linkedRecordId: input.campaignRecord.recordId,
              linkedRecordCode: input.campaignRecord.code,
              linkedRecordTitle: input.campaignRecord.title,
              reminderMinutesBefore: 30,
              reminderNotified: false,
              notes: activityPayload.messageSummary,
              outcomeLog: activityPayload.outcomeNotes,
              completedAtIso: '',
            }),
          })
        );
      }

      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'marketing.activity.logged',
        targetType: 'campaign_activity',
        targetId: actId,
        summary: `Logged ${input.channel} activity [${actCode}] for campaign [${input.campaignRecord.code}] to "${recipientName}" (${input.status}).`,
        severity: 'info',
      });

      return actId;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `workspaces/${ctx.workspaceId}/records/${actId}`
      );
    }
  });
}

export async function updateCampaignActivityStatus(
  ctx: TenantSecurityContext,
  activityRecord: WorkspaceRecord,
  newStatus: CampaignActivityStatus,
  outcomeNotes?: string
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const existing = parseCampaignActivityPayload(activityRecord);
    const updatedPayload: CampaignActivityStructuredPayload = {
      ...existing,
      outcomeNotes:
        outcomeNotes !== undefined
          ? sanitizeString(outcomeNotes, 300)
          : existing.outcomeNotes,
      executedAtIso: new Date().toISOString().slice(0, 10),
    };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', activityRecord.recordId), {
        status: newStatus,
        notes: serializeCampaignActivityPayload(updatedPayload),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'marketing.activity.status_updated',
        targetType: 'campaign_activity',
        targetId: activityRecord.recordId,
        summary: `Updated campaign outreach activity [${activityRecord.code}] status to "${newStatus}".`,
        severity: 'info',
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `workspaces/${ctx.workspaceId}/records/${activityRecord.recordId}`
      );
    }
  });
}

export interface GenerateCampaignAttributionInput {
  prospectOrAccountName: string;
  contactPersonName: string;
  contactEmail: string;
  dealTitle: string;
  estimatedDealValue: number;
  conversionStage: 'lead_only' | 'lead_and_opportunity' | 'acquired_customer_and_opportunity';
  scheduleFollowUpOnCalendar: boolean;
  followUpDateIso: string;
  notes: string;
}

/**
 * Connects a Campaign directly to CRM Leads, Customers, Sales Opportunities (Quotations),
 * and Calendar Activities in a single atomic transaction while updating attributed revenue & ROI.
 */
export async function generateCrmLeadOrOpportunityFromCampaign(
  ctx: TenantSecurityContext,
  campaignRecord: WorkspaceRecord,
  input: GenerateCampaignAttributionInput
): Promise<{
  leadCode: string;
  customerCode?: string;
  opportunityCode?: string;
  calendarCode?: string;
}> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cleanOrg = sanitizeString(input.prospectOrAccountName, 160);
    const cleanDeal = sanitizeString(input.dealTitle, 160);
    if (!cleanOrg || !cleanDeal) {
      throw new NexvoraAppError(
        'VALIDATION_ERROR',
        'Prospect organization and deal title are required.'
      );
    }

    const dealValue = Math.max(0, Number(input.estimatedDealValue) || 25000);
    const gstAmount = Math.round(dealValue * 0.18);
    const todayIso = new Date().toISOString().slice(0, 10);
    const suffix = Date.now().toString().slice(-4);

    const leadId = generateSafeId('lead');
    const leadCode = `LEAD-${suffix}`;

    let customerCode: string | undefined;
    let opportunityCode: string | undefined;
    let calendarCode: string | undefined;

    const meta = parseCampaignPayload(campaignRecord);

    try {
      const batch = writeBatch(db);

      // 1. Always create the CRM Lead attributed to the Campaign
      const leadStatus =
        input.conversionStage === 'acquired_customer_and_opportunity'
          ? 'Closed Won'
          : input.conversionStage === 'lead_and_opportunity'
          ? 'Proposal Sent'
          : 'Qualified';

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', leadId),
        buildRawRecordDoc(ctx, leadId, {
          module: 'lead',
          code: leadCode,
          title: cleanDeal,
          subtitle: `Campaign Attribution: ${campaignRecord.code} (${campaignRecord.title})`,
          status: leadStatus,
          category: meta.campaignType,
          priority: 'high',
          amount: dealValue,
          taxAmount: gstAmount,
          quantity: 1,
          minThreshold: 0,
          balance: dealValue + gstAmount,
          partyName: cleanOrg,
          partyEmail: sanitizeString(input.contactEmail, 254),
          referenceCode: campaignRecord.code,
          dateIso: todayIso,
          notes: sanitizeString(
            input.notes ||
              `Generated via campaign ${campaignRecord.code} (${campaignRecord.title}). Contact: ${input.contactPersonName}.`,
            600
          ),
        })
      );

      // 2. If stage includes Sales Opportunity, create commercial Quotation linked to Campaign
      if (
        input.conversionStage === 'lead_and_opportunity' ||
        input.conversionStage === 'acquired_customer_and_opportunity'
      ) {
        const quoteId = generateSafeId('qt');
        opportunityCode = `QT-${suffix}`;
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', quoteId),
          buildRawRecordDoc(ctx, quoteId, {
            module: 'quotation',
            code: opportunityCode,
            title: `${cleanDeal} — Commercial Proposal`,
            subtitle: `Campaign: ${campaignRecord.code} · Lead: ${leadCode}`,
            status:
              input.conversionStage === 'acquired_customer_and_opportunity'
                ? 'Accepted'
                : 'Sent',
            category: 'Campaign Opportunity',
            priority: 'high',
            amount: dealValue,
            taxAmount: gstAmount,
            quantity: 1,
            minThreshold: 0,
            balance: dealValue + gstAmount,
            partyName: cleanOrg,
            partyEmail: sanitizeString(input.contactEmail, 254),
            referenceCode: campaignRecord.code,
            dateIso: todayIso,
            notes: `Sales opportunity generated from campaign ${campaignRecord.code} (${campaignRecord.title}).`,
          })
        );
      }

      // 3. If stage is Acquired Customer, create active Customer record in CRM
      if (input.conversionStage === 'acquired_customer_and_opportunity') {
        const custId = generateSafeId('cust');
        customerCode = `CUST-${suffix}`;
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', custId),
          buildRawRecordDoc(ctx, custId, {
            module: 'customer',
            code: customerCode,
            title: cleanOrg,
            subtitle: `Acquired via Campaign ${campaignRecord.code} · Contact: ${input.contactPersonName || cleanOrg}`,
            status: 'Active',
            category: 'Campaign Acquired',
            priority: 'high',
            amount: dealValue + gstAmount,
            taxAmount: (dealValue + gstAmount) * 2,
            quantity: 1,
            minThreshold: 0,
            balance: 0,
            partyName: sanitizeString(input.contactPersonName || cleanOrg, 120),
            partyEmail: sanitizeString(input.contactEmail, 254),
            referenceCode: campaignRecord.code,
            dateIso: todayIso,
            notes: `Acquired customer converted from campaign ${campaignRecord.code} (${campaignRecord.title}).`,
          })
        );
      }

      // 4. If requested, schedule a follow-up Business Activity on the Calendar
      if (input.scheduleFollowUpOnCalendar) {
        const calId = generateSafeId('bact');
        calendarCode = `ACT-${suffix}`;
        const dueIso = input.followUpDateIso || todayIso;
        batch.set(
          doc(db, 'workspaces', ctx.workspaceId, 'records', calId),
          buildRawRecordDoc(ctx, calId, {
            module: 'business_activity',
            code: calendarCode,
            title: `Campaign Lead Follow-Up: ${cleanOrg} (${cleanDeal})`,
            subtitle: `Campaign ${campaignRecord.code} · Lead ${leadCode}`,
            status: 'Planned',
            category: 'Follow-Up',
            priority: 'high',
            amount: dealValue,
            taxAmount: 30,
            quantity: 30,
            minThreshold: 30,
            balance: 0,
            partyName: meta.ownerName || ctx.actorName,
            partyEmail: sanitizeString(input.contactEmail, 254),
            referenceCode: campaignRecord.code,
            dateIso: dueIso,
            notes: serializeBusinessActivityPayload({
              activityType: 'Follow-Up',
              dueDateIso: dueIso,
              dueTime: '11:30',
              durationMinutes: 30,
              locationOrLink: `CRM Pipeline · ${leadCode}`,
              attendees: [cleanOrg, meta.ownerName || ctx.actorName],
              assignedEmployeeName: meta.ownerName || ctx.actorName,
              assignedEmployeeEmail: meta.ownerEmail || ctx.actorEmail,
              customerCode: customerCode || leadCode,
              customerName: cleanOrg,
              contactEmail: sanitizeString(input.contactEmail, 254),
              projectCode: '',
              projectTitle: '',
              salesCode: opportunityCode || '',
              ticketCode: '',
              linkedModule: 'marketing_campaigns',
              linkedRecordId: campaignRecord.recordId,
              linkedRecordCode: campaignRecord.code,
              linkedRecordTitle: campaignRecord.title,
              reminderMinutesBefore: 30,
              reminderNotified: false,
              notes: `Follow up on campaign response for ${cleanDeal} (Est. ${dealValue.toLocaleString()}).`,
              outcomeLog: '',
              completedAtIso: '',
            }),
          })
        );
      }

      // 5. Update Campaign performance & attribution counters
      const nextLeads = meta.leadsGenerated + 1;
      const nextOpportunities =
        meta.opportunitiesCount + (opportunityCode ? 1 : 0);
      const nextCustomers =
        meta.customersAcquired + (customerCode ? 1 : 0);
      const nextConversions =
        meta.conversionsCount + (opportunityCode || customerCode ? 1 : 0);
      const revenueDelta =
        input.conversionStage === 'acquired_customer_and_opportunity'
          ? dealValue + gstAmount
          : input.conversionStage === 'lead_and_opportunity'
          ? dealValue
          : Math.round(dealValue * 0.25);
      const nextRevenue = meta.attributedRevenue + revenueDelta;
      const nextRoi = calculateRoiPct(nextRevenue, meta.actualSpend);

      const updatedCampaignPayload: CampaignStructuredPayload = {
        ...meta,
        leadsGenerated: nextLeads,
        conversionsCount: nextConversions,
        customersAcquired: nextCustomers,
        opportunitiesCount: nextOpportunities,
        attributedRevenue: nextRevenue,
        roiPct: nextRoi,
        linkedLeadCodes: Array.from(new Set([...meta.linkedLeadCodes, leadCode])),
        linkedCustomerCodes: customerCode
          ? Array.from(new Set([...meta.linkedCustomerCodes, customerCode]))
          : meta.linkedCustomerCodes,
        linkedOpportunityCodes: opportunityCode
          ? Array.from(new Set([...meta.linkedOpportunityCodes, opportunityCode]))
          : meta.linkedOpportunityCodes,
        linkedCalendarCodes: calendarCode
          ? Array.from(new Set([...meta.linkedCalendarCodes, calendarCode]))
          : meta.linkedCalendarCodes,
      };

      batch.update(doc(db, 'workspaces', ctx.workspaceId, 'records', campaignRecord.recordId), {
        quantity: nextLeads,
        balance: nextRoi,
        notes: serializeCampaignPayload(updatedCampaignPayload),
        updatedAt: serverTimestamp(),
      });

      // 6. Emit workspace notification
      const notifId = generateSafeId('ntf');
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', notifId),
        buildRawRecordDoc(ctx, notifId, {
          module: 'notification',
          code: `NTF-${suffix}`,
          title: `Campaign Attribution: ${cleanOrg} → ${campaignRecord.code}`,
          subtitle: `Lead ${leadCode}${opportunityCode ? ` · Quote ${opportunityCode}` : ''}${customerCode ? ` · Customer ${customerCode}` : ''}`,
          status: 'Unread',
          category: 'Marketing Conversion',
          priority: 'high',
          amount: revenueDelta,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: nextRoi,
          partyName: cleanOrg,
          partyEmail: sanitizeString(input.contactEmail, 254),
          referenceCode: campaignRecord.code,
          dateIso: todayIso,
          notes: `Attributed ${cleanDeal} (${revenueDelta.toLocaleString()}) to campaign ${campaignRecord.code}. Updated ROI: ${nextRoi}%.`,
        })
      );

      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'marketing.campaign.attributed_conversion',
        targetType: 'campaign',
        targetId: campaignRecord.recordId,
        summary: `Attributed ${cleanOrg} (${leadCode}${opportunityCode ? `, ${opportunityCode}` : ''}${customerCode ? `, ${customerCode}` : ''}) to campaign [${campaignRecord.code}].`,
        severity: 'info',
      });

      return {
        leadCode,
        customerCode,
        opportunityCode,
        calendarCode,
      };
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `workspaces/${ctx.workspaceId}/records/${campaignRecord.recordId}`
      );
    }
  });
}

export async function deleteMarketingRecord(
  ctx: TenantSecurityContext,
  record: WorkspaceRecord
): Promise<void> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'workspace:update', async () => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'workspaces', ctx.workspaceId, 'records', record.recordId));
      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: `marketing.${record.module}.deleted`,
        targetType: record.module,
        targetId: record.recordId,
        summary: `Deleted ${record.module} [${record.code}] "${record.title}".`,
        severity: 'warning',
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `workspaces/${ctx.workspaceId}/records/${record.recordId}`
      );
    }
  });
}

interface VerticalMarketingSeedTemplate {
  segment1Name: string;
  segment1Filter: AudienceSegmentFilterType;
  segment1MinLtv: number;
  segment2Name: string;
  segment2Filter: AudienceSegmentFilterType;
  segment2MinLtv: number;
  campaign1Name: string;
  campaign1Type: CampaignType;
  campaign1Objective: CampaignObjective;
  campaign1Budget: number;
  campaign1Spend: number;
  campaign1TargetLeads: number;
  campaign1Leads: number;
  campaign1Conversions: number;
  campaign1Customers: number;
  campaign1Opportunities: number;
  campaign1Revenue: number;
  campaign1Message: string;
  campaign2Name: string;
  campaign2Type: CampaignType;
  campaign2Objective: CampaignObjective;
  campaign2Budget: number;
  campaign2Spend: number;
  campaign2TargetLeads: number;
  campaign2Leads: number;
  campaign2Conversions: number;
  campaign2Customers: number;
  campaign2Opportunities: number;
  campaign2Revenue: number;
  campaign2Message: string;
  activity1Subject: string;
  activity1Channel: CampaignActivityChannel;
  activity1Recipient: string;
  activity2Subject: string;
  activity2Channel: CampaignActivityChannel;
  activity2Recipient: string;
  activity3Subject: string;
  activity3Channel: CampaignActivityChannel;
  activity3Recipient: string;
}

const VERTICAL_MARKETING_SEEDS: Partial<Record<BusinessType, VerticalMarketingSeedTemplate>> = {
  technology: {
    segment1Name: 'Enterprise Cloud & Kubernetes Accounts',
    segment1Filter: 'VIP & High-Value',
    segment1MinLtv: 200000,
    segment2Name: 'High-Intent SaaS Evaluation Pipeline',
    segment2Filter: 'Open CRM Leads',
    segment2MinLtv: 50000,
    campaign1Name: 'Q4 Enterprise AI Control Plane ABM Wave',
    campaign1Type: 'Outbound / Account-Based',
    campaign1Objective: 'Pipeline & Opportunity Acceleration',
    campaign1Budget: 180000,
    campaign1Spend: 115000,
    campaign1TargetLeads: 25,
    campaign1Leads: 19,
    campaign1Conversions: 8,
    campaign1Customers: 4,
    campaign1Opportunities: 7,
    campaign1Revenue: 640000,
    campaign1Message: 'Zero-trust multi-region Kubernetes control plane with 99.99% SLA.',
    campaign2Name: 'DevSecOps Executive Architecture Briefing',
    campaign2Type: 'Event / Webinar / Trunk Show',
    campaign2Objective: 'Lead Generation',
    campaign2Budget: 95000,
    campaign2Spend: 62000,
    campaign2TargetLeads: 40,
    campaign2Leads: 31,
    campaign2Conversions: 9,
    campaign2Customers: 3,
    campaign2Opportunities: 6,
    campaign2Revenue: 310000,
    campaign2Message: 'Live technical walkthrough of automated SOC2 & ISO compliance telemetry.',
    activity1Subject: 'Executive ABM Sequence: Multi-Region Cluster Migration',
    activity1Channel: 'Email Outreach',
    activity1Recipient: 'Aarav Mehta (VP Engineering)',
    activity2Subject: 'Architecture Briefing Confirmation & Sandbox Provisioning',
    activity2Channel: 'Outbound Call',
    activity2Recipient: 'Rohan Kulkarni (CTO)',
    activity3Subject: 'Post-Demo Annual Contract Proposal Follow-Up',
    activity3Channel: 'Follow-Up Touchpoint',
    activity3Recipient: 'Neha Sharma (Cloud Procurement)',
  },
  retail: {
    segment1Name: 'Gold Tier Loyalty Members & Repeat Buyers',
    segment1Filter: 'VIP & High-Value',
    segment1MinLtv: 25000,
    segment2Name: 'Seasonal Omnichannel Cart Prospects',
    segment2Filter: 'All CRM Contacts',
    segment2MinLtv: 5000,
    campaign1Name: 'Festive Omnichannel VIP Early-Access Sale',
    campaign1Type: 'Seasonal / Promotional Offer',
    campaign1Objective: 'Customer Retention & Upsell',
    campaign1Budget: 120000,
    campaign1Spend: 84000,
    campaign1TargetLeads: 60,
    campaign1Leads: 48,
    campaign1Conversions: 22,
    campaign1Customers: 16,
    campaign1Opportunities: 18,
    campaign1Revenue: 425000,
    campaign1Message: 'Flat 20% loyalty bonus + express branch pickup on festive gift bundles.',
    campaign2Name: 'Corporate Bulk Gifting & Hampers Drive',
    campaign2Type: 'Outbound / Account-Based',
    campaign2Objective: 'Customer Acquisition',
    campaign2Budget: 75000,
    campaign2Spend: 48000,
    campaign2TargetLeads: 30,
    campaign2Leads: 24,
    campaign2Conversions: 11,
    campaign2Customers: 7,
    campaign2Opportunities: 9,
    campaign2Revenue: 265000,
    campaign2Message: 'Custom branded festive hampers with GST invoicing and multi-city delivery.',
    activity1Subject: 'VIP Early-Access Voucher Dispatch (Store + Online)',
    activity1Channel: 'Direct Message / SMS Sim',
    activity1Recipient: 'Gold Tier Loyalty Segment',
    activity2Subject: 'Corporate Hamper Catalog & Volume Tier Call',
    activity2Channel: 'Outbound Call',
    activity2Recipient: 'Priya Nair (Admin & Facilities Head)',
    activity3Subject: 'Store Manager Follow-Up on Bulk Gift Quotation',
    activity3Channel: 'Follow-Up Touchpoint',
    activity3Recipient: 'Vikram Singhania',
  },
  restaurant: {
    segment1Name: 'Private Dining & Corporate Banquet Hosts',
    segment1Filter: 'VIP & High-Value',
    segment1MinLtv: 40000,
    segment2Name: 'Weekend Chef Tasting Table Guests',
    segment2Filter: 'Active Customers',
    segment2MinLtv: 8000,
    campaign1Name: 'Chef Seasonal 7-Course Tasting & Wine Pairing Launch',
    campaign1Type: 'Event / Webinar / Trunk Show',
    campaign1Objective: 'Event / Showroom Attendance',
    campaign1Budget: 85000,
    campaign1Spend: 54000,
    campaign1TargetLeads: 45,
    campaign1Leads: 38,
    campaign1Conversions: 19,
    campaign1Customers: 14,
    campaign1Opportunities: 15,
    campaign1Revenue: 340000,
    campaign1Message: 'Exclusive 7-course heirloom menu with sommelier pairing at flagship outlet.',
    campaign2Name: 'Corporate Banquet & Executive Offsite Package',
    campaign2Type: 'Outbound / Account-Based',
    campaign2Objective: 'Lead Generation',
    campaign2Budget: 65000,
    campaign2Spend: 41000,
    campaign2TargetLeads: 25,
    campaign2Leads: 21,
    campaign2Conversions: 8,
    campaign2Customers: 5,
    campaign2Opportunities: 8,
    campaign2Revenue: 290000,
    campaign2Message: 'Private dining salon with curated AV, bespoke menu, and corporate GST billing.',
    activity1Subject: 'Private Tasting Menu Table Invitation',
    activity1Channel: 'Event Invitation',
    activity1Recipient: 'Kabir Bedi (Hospitality Connoisseur)',
    activity2Subject: 'Corporate Year-End Banquet Menu Consultation Call',
    activity2Channel: 'Outbound Call',
    activity2Recipient: 'Meera Krishnan (EA to Managing Director)',
    activity3Subject: 'Tasting Menu Dietary & Sommelier Preference Follow-Up',
    activity3Channel: 'Follow-Up Touchpoint',
    activity3Recipient: 'Siddharth Malhotra',
  },
  fashion: {
    segment1Name: 'Couture Clientele & Luxury Trunk Show Buyers',
    segment1Filter: 'VIP & High-Value',
    segment1MinLtv: 150000,
    segment2Name: 'Multi-Brand Boutique Wholesale Buyers',
    segment2Filter: 'Open CRM Leads',
    segment2MinLtv: 75000,
    campaign1Name: 'Autumn/Winter Atelier Lookbook & Private Trunk Show',
    campaign1Type: 'Event / Webinar / Trunk Show',
    campaign1Objective: 'Event / Showroom Attendance',
    campaign1Budget: 160000,
    campaign1Spend: 112000,
    campaign1TargetLeads: 35,
    campaign1Leads: 29,
    campaign1Conversions: 14,
    campaign1Customers: 9,
    campaign1Opportunities: 12,
    campaign1Revenue: 580000,
    campaign1Message: 'By-appointment showroom preview of limited-edition handloom & resort silhouettes.',
    campaign2Name: 'B2B Resortwear Line-Sheet Wholesale Pre-Book',
    campaign2Type: 'Content / Product Launch',
    campaign2Objective: 'Pipeline & Opportunity Acceleration',
    campaign2Budget: 110000,
    campaign2Spend: 68000,
    campaign2TargetLeads: 25,
    campaign2Leads: 20,
    campaign2Conversions: 8,
    campaign2Customers: 6,
    campaign2Opportunities: 8,
    campaign2Revenue: 440000,
    campaign2Message: 'Digital line sheet + swatch book dispatch for international & domestic boutiques.',
    activity1Subject: 'Private Atelier Trunk Show R.S.V.P. & Lookbook Link',
    activity1Channel: 'Event Invitation',
    activity1Recipient: 'Tara Sutaria (Couture Patron)',
    activity2Subject: 'Wholesale Line-Sheet & Size Matrix Walkthrough Call',
    activity2Channel: 'Outbound Call',
    activity2Recipient: 'Zoya Akhtar (Luxury Boutique Buyer)',
    activity3Subject: 'Bespoke Fitting & Pre-Order Deposit Follow-Up',
    activity3Channel: 'Follow-Up Touchpoint',
    activity3Recipient: 'Nandini Goenka',
  },
  manufacturing: {
    segment1Name: 'Tier-1 Automotive & Industrial OEM Accounts',
    segment1Filter: 'VIP & High-Value',
    segment1MinLtv: 350000,
    segment2Name: 'Regional Industrial Distributors & RFQ Leads',
    segment2Filter: 'Open CRM Leads',
    segment2MinLtv: 100000,
    campaign1Name: 'ISO-9001 Precision CNC & Sub-Assembly RFQ Campaign',
    campaign1Type: 'Outbound / Account-Based',
    campaign1Objective: 'Pipeline & Opportunity Acceleration',
    campaign1Budget: 210000,
    campaign1Spend: 138000,
    campaign1TargetLeads: 20,
    campaign1Leads: 17,
    campaign1Conversions: 7,
    campaign1Customers: 4,
    campaign1Opportunities: 7,
    campaign1Revenue: 890000,
    campaign1Message: 'Zero-defect 5-axis CNC machined assemblies with full lot COA traceability.',
    campaign2Name: 'National Industrial Distributor Expansion Drive',
    campaign2Type: 'Partner / Co-Marketing',
    campaign2Objective: 'Customer Acquisition',
    campaign2Budget: 130000,
    campaign2Spend: 82000,
    campaign2TargetLeads: 30,
    campaign2Leads: 23,
    campaign2Conversions: 9,
    campaign2Customers: 5,
    campaign2Opportunities: 8,
    campaign2Revenue: 510000,
    campaign2Message: 'Authorized regional distributor onboarding with protected territory margins.',
    activity1Subject: 'Technical Capability Dossier & PPAP Sample Dispatch',
    activity1Channel: 'Email Outreach',
    activity1Recipient: 'Rajeshwari Iyer (VP Supply Chain)',
    activity2Subject: 'Plant Capacity & Annual Rate Contract Review Call',
    activity2Channel: 'Outbound Call',
    activity2Recipient: 'Suresh Menon (Chief Procurement Officer)',
    activity3Subject: 'RFQ Engineering Tolerance & Tooling Quote Follow-Up',
    activity3Channel: 'Follow-Up Touchpoint',
    activity3Recipient: 'Harish Verma (OEM Sourcing)',
  },
  professional_services: {
    segment1Name: 'Retained C-Suite & Board Advisory Clients',
    segment1Filter: 'VIP & High-Value',
    segment1MinLtv: 250000,
    segment2Name: 'Mid-Market Statutory & M&A Evaluation Leads',
    segment2Filter: 'Open CRM Leads',
    segment2MinLtv: 80000,
    campaign1Name: 'FY27 Cross-Border Tax, Transfer Pricing & Compliance Roundtable',
    campaign1Type: 'Event / Webinar / Trunk Show',
    campaign1Objective: 'Lead Generation',
    campaign1Budget: 140000,
    campaign1Spend: 92000,
    campaign1TargetLeads: 30,
    campaign1Leads: 26,
    campaign1Conversions: 10,
    campaign1Customers: 5,
    campaign1Opportunities: 9,
    campaign1Revenue: 620000,
    campaign1Message: 'Partner-led executive briefing on regulatory changes and audit readiness.',
    campaign2Name: 'CFO Digital Transformation & Risk Retainer Campaign',
    campaign2Type: 'Outbound / Account-Based',
    campaign2Objective: 'Customer Acquisition',
    campaign2Budget: 115000,
    campaign2Spend: 74000,
    campaign2TargetLeads: 22,
    campaign2Leads: 18,
    campaign2Conversions: 7,
    campaign2Customers: 4,
    campaign2Opportunities: 6,
    campaign2Revenue: 480000,
    campaign2Message: 'Structured 90-day internal controls diagnostic and ongoing advisory retainer.',
    activity1Subject: 'Partner Invitation: CFO Regulatory Roundtable & Dossier',
    activity1Channel: 'Event Invitation',
    activity1Recipient: 'Aditya Puri (Chief Financial Officer)',
    activity2Subject: '1-on-1 Partner Diagnostic Scoping Call',
    activity2Channel: 'Outbound Call',
    activity2Recipient: 'Kavita Rao (General Counsel)',
    activity3Subject: 'Multi-Quarter Advisory SOW Proposal Follow-Up',
    activity3Channel: 'Follow-Up Touchpoint',
    activity3Recipient: 'Sanjay Gupta (VP Finance)',
  },
};

export async function seedMarketingCampaignsSampleData(
  ctx: TenantSecurityContext,
  businessType: BusinessType,
  existingRecords: WorkspaceRecord[]
): Promise<number> {
  return withTenantWriteGuard(ctx, ctx.workspaceId, 'module:write', async () => {
    const cfg = getBusinessTypeConfig(businessType);
    const tpl = (VERTICAL_MARKETING_SEEDS[businessType] ?? VERTICAL_MARKETING_SEEDS.technology)!;
    const todayIso = new Date().toISOString().slice(0, 10);

    const reach1 = evaluateAudienceSegmentReach(
      tpl.segment1Filter,
      tpl.segment1MinLtv,
      existingRecords
    );
    const reach2 = evaluateAudienceSegmentReach(
      tpl.segment2Filter,
      tpl.segment2MinLtv,
      existingRecords
    );

    const aud1Id = generateSafeId('aud');
    const aud1Code = 'AUD-101';
    const aud2Id = generateSafeId('aud');
    const aud2Code = 'AUD-102';

    const cmp1Id = generateSafeId('cmp');
    const cmp1Code = 'CMP-201';
    const cmp2Id = generateSafeId('cmp');
    const cmp2Code = 'CMP-202';

    const act1Id = generateSafeId('cact');
    const act1Code = 'CACT-301';
    const act2Id = generateSafeId('cact');
    const act2Code = 'CACT-302';
    const act3Id = generateSafeId('cact');
    const act3Code = 'CACT-303';

    const existingLeads = existingRecords.filter((r) => r.module === 'lead');
    const existingCustomers = existingRecords.filter((r) => r.module === 'customer');
    const existingQuotes = existingRecords.filter((r) => r.module === 'quotation');

    const cmp1Roi = calculateRoiPct(tpl.campaign1Revenue, tpl.campaign1Spend);
    const cmp2Roi = calculateRoiPct(tpl.campaign2Revenue, tpl.campaign2Spend);

    try {
      const batch = writeBatch(db);

      // 1. Seed 2 CRM Audience Segments
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', aud1Id),
        buildRawRecordDoc(ctx, aud1Id, {
          module: 'campaign_audience',
          code: aud1Code,
          title: tpl.segment1Name,
          subtitle: `${tpl.segment1Filter} · Min Value: ${tpl.segment1MinLtv.toLocaleString()}`,
          status: 'Active',
          category: tpl.segment1Filter,
          priority: 'high',
          amount: Math.max(reach1.combinedValue, tpl.segment1MinLtv * 6),
          taxAmount: Math.max(reach1.matchedCustomerCodes.length, 8),
          quantity: Math.max(reach1.estimatedReach, 18),
          minThreshold: tpl.segment1MinLtv,
          balance: Math.max(reach1.matchedLeadCodes.length, 10),
          partyName: 'Ananya Deshmukh',
          partyEmail: ctx.actorEmail,
          referenceCode: 'CRM-SEGMENT',
          dateIso: todayIso,
          notes: serializeCampaignAudiencePayload({
            segmentFilterType: tpl.segment1Filter,
            minLifetimeValue: tpl.segment1MinLtv,
            includedStatuses: ['Active', 'VIP Account', 'Qualified'],
            matchedCustomerCodes:
              reach1.matchedCustomerCodes.length > 0
                ? reach1.matchedCustomerCodes
                : ['CUST-1001'],
            matchedLeadCodes:
              reach1.matchedLeadCodes.length > 0 ? reach1.matchedLeadCodes : ['LEAD-2001'],
            estimatedReach: Math.max(reach1.estimatedReach, 18),
            ownerName: 'Ananya Deshmukh',
            description: `Dynamic ${cfg.label} segment targeting ${tpl.segment1Name}.`,
          }),
        })
      );

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', aud2Id),
        buildRawRecordDoc(ctx, aud2Id, {
          module: 'campaign_audience',
          code: aud2Code,
          title: tpl.segment2Name,
          subtitle: `${tpl.segment2Filter} · Min Value: ${tpl.segment2MinLtv.toLocaleString()}`,
          status: 'Active',
          category: tpl.segment2Filter,
          priority: 'medium',
          amount: Math.max(reach2.combinedValue, tpl.segment2MinLtv * 10),
          taxAmount: Math.max(reach2.matchedCustomerCodes.length, 12),
          quantity: Math.max(reach2.estimatedReach, 34),
          minThreshold: tpl.segment2MinLtv,
          balance: Math.max(reach2.matchedLeadCodes.length, 22),
          partyName: 'Ananya Deshmukh',
          partyEmail: ctx.actorEmail,
          referenceCode: 'CRM-SEGMENT',
          dateIso: todayIso,
          notes: serializeCampaignAudiencePayload({
            segmentFilterType: tpl.segment2Filter,
            minLifetimeValue: tpl.segment2MinLtv,
            includedStatuses: ['New Inquiry', 'Qualified', 'Proposal Sent'],
            matchedCustomerCodes: reach2.matchedCustomerCodes,
            matchedLeadCodes:
              reach2.matchedLeadCodes.length > 0 ? reach2.matchedLeadCodes : ['LEAD-2001'],
            estimatedReach: Math.max(reach2.estimatedReach, 34),
            ownerName: 'Ananya Deshmukh',
            description: `Growth pipeline segment for ${cfg.label} outreach.`,
          }),
        })
      );

      // 2. Seed 2 Multi-Channel Campaigns
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', cmp1Id),
        buildRawRecordDoc(ctx, cmp1Id, {
          module: 'campaign',
          code: cmp1Code,
          title: tpl.campaign1Name,
          subtitle: `${tpl.campaign1Type} · ${tpl.segment1Name} · ${tpl.campaign1Objective}`,
          status: 'Active',
          category: tpl.campaign1Type,
          priority: 'high',
          amount: tpl.campaign1Budget,
          taxAmount: tpl.campaign1Spend,
          quantity: tpl.campaign1Leads,
          minThreshold: tpl.campaign1TargetLeads,
          balance: cmp1Roi,
          partyName: 'Ananya Deshmukh',
          partyEmail: ctx.actorEmail,
          referenceCode: aud1Code,
          dateIso: todayIso,
          notes: serializeCampaignPayload({
            campaignType: tpl.campaign1Type,
            objective: tpl.campaign1Objective,
            audienceSegmentId: aud1Id,
            audienceSegmentCode: aud1Code,
            audienceSegmentName: tpl.segment1Name,
            targetSegmentCriteria: tpl.segment1Filter,
            startDateIso: todayIso,
            endDateIso: todayIso,
            ownerName: 'Ananya Deshmukh',
            ownerEmail: ctx.actorEmail,
            budgetAmount: tpl.campaign1Budget,
            actualSpend: tpl.campaign1Spend,
            targetLeads: tpl.campaign1TargetLeads,
            leadsGenerated: tpl.campaign1Leads,
            conversionsCount: tpl.campaign1Conversions,
            customersAcquired: tpl.campaign1Customers,
            opportunitiesCount: tpl.campaign1Opportunities,
            attributedRevenue: tpl.campaign1Revenue,
            roiPct: cmp1Roi,
            linkedLeadCodes: existingLeads[0] ? [existingLeads[0].code] : ['LEAD-2001'],
            linkedCustomerCodes: existingCustomers[0]
              ? [existingCustomers[0].code]
              : ['CUST-1001'],
            linkedOpportunityCodes: existingQuotes[0]
              ? [existingQuotes[0].code]
              : ['QT-2026-101'],
            linkedCalendarCodes: ['ACT-2026-201'],
            keyMessage: tpl.campaign1Message,
            notes: `Primary ${cfg.label} revenue attribution campaign.`,
          }),
        })
      );

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', cmp2Id),
        buildRawRecordDoc(ctx, cmp2Id, {
          module: 'campaign',
          code: cmp2Code,
          title: tpl.campaign2Name,
          subtitle: `${tpl.campaign2Type} · ${tpl.segment2Name} · ${tpl.campaign2Objective}`,
          status: 'Active',
          category: tpl.campaign2Type,
          priority: 'medium',
          amount: tpl.campaign2Budget,
          taxAmount: tpl.campaign2Spend,
          quantity: tpl.campaign2Leads,
          minThreshold: tpl.campaign2TargetLeads,
          balance: cmp2Roi,
          partyName: 'Ananya Deshmukh',
          partyEmail: ctx.actorEmail,
          referenceCode: aud2Code,
          dateIso: todayIso,
          notes: serializeCampaignPayload({
            campaignType: tpl.campaign2Type,
            objective: tpl.campaign2Objective,
            audienceSegmentId: aud2Id,
            audienceSegmentCode: aud2Code,
            audienceSegmentName: tpl.segment2Name,
            targetSegmentCriteria: tpl.segment2Filter,
            startDateIso: todayIso,
            endDateIso: todayIso,
            ownerName: 'Ananya Deshmukh',
            ownerEmail: ctx.actorEmail,
            budgetAmount: tpl.campaign2Budget,
            actualSpend: tpl.campaign2Spend,
            targetLeads: tpl.campaign2TargetLeads,
            leadsGenerated: tpl.campaign2Leads,
            conversionsCount: tpl.campaign2Conversions,
            customersAcquired: tpl.campaign2Customers,
            opportunitiesCount: tpl.campaign2Opportunities,
            attributedRevenue: tpl.campaign2Revenue,
            roiPct: cmp2Roi,
            linkedLeadCodes: ['LEAD-2001'],
            linkedCustomerCodes: [],
            linkedOpportunityCodes: ['QT-2026-101'],
            linkedCalendarCodes: ['EVT-2026-101'],
            keyMessage: tpl.campaign2Message,
            notes: `Pipeline expansion campaign for ${cfg.label}.`,
          }),
        })
      );

      // 3. Seed 3 Campaign Outreach & Follow-Up Activities (Zero external credentials required)
      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', act1Id),
        buildRawRecordDoc(ctx, act1Id, {
          module: 'campaign_activity',
          code: act1Code,
          title: tpl.activity1Subject,
          subtitle: `${tpl.activity1Channel} · ${tpl.campaign1Name}`,
          status: 'Converted',
          category: tpl.activity1Channel,
          priority: 'high',
          amount: 12000,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: tpl.activity1Recipient,
          partyEmail: 'v.rao@alpha-enterprise.in',
          referenceCode: cmp1Code,
          dateIso: todayIso,
          notes: serializeCampaignActivityPayload({
            campaignRecordId: cmp1Id,
            campaignCode: cmp1Code,
            campaignName: tpl.campaign1Name,
            channel: tpl.activity1Channel,
            audienceSegmentCode: aud1Code,
            recipientType: 'Customer',
            recipientRecordId: existingCustomers[0]?.recordId || '',
            recipientCode: existingCustomers[0]?.code || 'CUST-1001',
            recipientName: tpl.activity1Recipient,
            recipientEmail: 'v.rao@alpha-enterprise.in',
            assignedOwner: 'Ananya Deshmukh',
            scheduledDateIso: todayIso,
            executedAtIso: todayIso,
            subjectOrHook: tpl.activity1Subject,
            messageSummary: tpl.campaign1Message,
            outcomeNotes: 'Prospect responded positively; scheduled commercial quote walkthrough.',
            generatedLeadCode: 'LEAD-2001',
            generatedOpportunityCode: 'QT-2026-101',
            syncedCalendarActivityCode: 'ACT-2026-201',
          }),
        })
      );

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', act2Id),
        buildRawRecordDoc(ctx, act2Id, {
          module: 'campaign_activity',
          code: act2Code,
          title: tpl.activity2Subject,
          subtitle: `${tpl.activity2Channel} · ${tpl.campaign2Name}`,
          status: 'Responded',
          category: tpl.activity2Channel,
          priority: 'high',
          amount: 8500,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: tpl.activity2Recipient,
          partyEmail: 'procurement@zenithglobal.in',
          referenceCode: cmp2Code,
          dateIso: todayIso,
          notes: serializeCampaignActivityPayload({
            campaignRecordId: cmp2Id,
            campaignCode: cmp2Code,
            campaignName: tpl.campaign2Name,
            channel: tpl.activity2Channel,
            audienceSegmentCode: aud2Code,
            recipientType: 'Lead',
            recipientRecordId: existingLeads[0]?.recordId || '',
            recipientCode: existingLeads[0]?.code || 'LEAD-2001',
            recipientName: tpl.activity2Recipient,
            recipientEmail: 'procurement@zenithglobal.in',
            assignedOwner: 'Ananya Deshmukh',
            scheduledDateIso: todayIso,
            executedAtIso: todayIso,
            subjectOrHook: tpl.activity2Subject,
            messageSummary: tpl.campaign2Message,
            outcomeNotes: 'Decision maker confirmed attendance and requested formal commercial proposal.',
            generatedLeadCode: 'LEAD-2001',
            generatedOpportunityCode: '',
            syncedCalendarActivityCode: 'EVT-2026-101',
          }),
        })
      );

      batch.set(
        doc(db, 'workspaces', ctx.workspaceId, 'records', act3Id),
        buildRawRecordDoc(ctx, act3Id, {
          module: 'campaign_activity',
          code: act3Code,
          title: tpl.activity3Subject,
          subtitle: `${tpl.activity3Channel} · ${tpl.campaign1Name}`,
          status: 'Opened / Engaged',
          category: tpl.activity3Channel,
          priority: 'medium',
          amount: 5000,
          taxAmount: 0,
          quantity: 1,
          minThreshold: 0,
          balance: 0,
          partyName: tpl.activity3Recipient,
          partyEmail: 'sourcing@partner-group.in',
          referenceCode: cmp1Code,
          dateIso: todayIso,
          notes: serializeCampaignActivityPayload({
            campaignRecordId: cmp1Id,
            campaignCode: cmp1Code,
            campaignName: tpl.campaign1Name,
            channel: tpl.activity3Channel,
            audienceSegmentCode: aud1Code,
            recipientType: 'Segment Batch',
            recipientRecordId: '',
            recipientCode: aud1Code,
            recipientName: tpl.activity3Recipient,
            recipientEmail: 'sourcing@partner-group.in',
            assignedOwner: 'Ananya Deshmukh',
            scheduledDateIso: todayIso,
            executedAtIso: todayIso,
            subjectOrHook: tpl.activity3Subject,
            messageSummary: 'Follow-up touchpoint with ROI case study and commercial rate card.',
            outcomeNotes: 'Opened dossier twice; follow-up call queued for tomorrow.',
            generatedLeadCode: '',
            generatedOpportunityCode: '',
            syncedCalendarActivityCode: '',
          }),
        })
      );

      await batch.commit();

      await writeAuditLog(ctx, {
        category: 'workspace',
        action: 'marketing.sample_data.seeded',
        targetType: 'workspace',
        targetId: ctx.workspaceId,
        summary: `Seeded 7 ${cfg.label} Marketing & Campaign records (2 Audience Segments, 2 Active Campaigns, 3 Outreach Activities).`,
        severity: 'info',
      });

      return 7;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `workspaces/${ctx.workspaceId}/records`
      );
    }
  });
}
