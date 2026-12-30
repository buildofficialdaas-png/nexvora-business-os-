import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  Check,
  Database,
  DollarSign,
  Download,
  ExternalLink,
  Filter,
  Layers,
  Mail,
  Megaphone,
  MessageSquare,
  Phone,
  Plus,
  Search,
  ShoppingCart,
  Target,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { hasPermission } from '../security/primitives';
import {
  computeCampaignPortfolioAnalytics,
  createCampaign,
  createCampaignAudienceSegment,
  deleteMarketingRecord,
  evaluateAudienceSegmentReach,
  generateCrmLeadOrOpportunityFromCampaign,
  logCampaignActivityTouchpoint,
  parseCampaignActivityPayload,
  parseCampaignAudiencePayload,
  seedMarketingCampaignsSampleData,
  updateCampaignActivityStatus,
  updateCampaignStatusAndMetrics,
  type EnrichedCampaignPerformance,
} from '../services/marketingCampaignService';
import type {
  AudienceSegmentFilterType,
  CampaignActivityChannel,
  CampaignActivityStatus,
  CampaignObjective,
  CampaignStatus,
  CampaignType,
  NavigationSectionId,
  WorkspaceRecord,
} from '../types/domain';
import {
  ConfirmDestructiveModal,
  EmptyStatePanel,
  FilterToolbar,
  KpiCard,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
} from './ui/DesignSystem';

interface MarketingCampaignsViewProps {
  onNavigate: (section: NavigationSectionId) => void;
}

const CAMPAIGN_TYPES: CampaignType[] = [
  'Outbound / Account-Based',
  'Email & Newsletter',
  'Event / Webinar / Trunk Show',
  'Seasonal / Promotional Offer',
  'Referral & Loyalty',
  'Content / Product Launch',
  'Partner / Co-Marketing',
];

const CAMPAIGN_OBJECTIVES: CampaignObjective[] = [
  'Lead Generation',
  'Pipeline & Opportunity Acceleration',
  'Customer Acquisition',
  'Customer Retention & Upsell',
  'Event / Showroom Attendance',
  'Brand & Product Launch',
];

const CAMPAIGN_STATUSES: CampaignStatus[] = [
  'Draft',
  'Planned',
  'Active',
  'Paused',
  'Completed',
  'Archived',
];

const AUDIENCE_FILTER_TYPES: AudienceSegmentFilterType[] = [
  'All CRM Contacts',
  'Active Customers',
  'VIP & High-Value',
  'Open CRM Leads',
  'Industry / Vertical Match',
  'Custom CRM Selection',
];

const ACTIVITY_CHANNELS: CampaignActivityChannel[] = [
  'Email Outreach',
  'Direct Message / SMS Sim',
  'Outbound Call',
  'Follow-Up Touchpoint',
  'Event Invitation',
];

const ACTIVITY_STATUSES: CampaignActivityStatus[] = [
  'Queued',
  'Sent / Contacted',
  'Opened / Engaged',
  'Responded',
  'Converted',
  'Skipped',
];

export const MarketingCampaignsView: React.FC<MarketingCampaignsViewProps> = ({
  onNavigate,
}) => {
  const {
    activeWorkspace,
    businessConfig,
    members,
    records,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [activeSubView, setActiveSubView] = useState<
    'campaigns' | 'audiences' | 'activities' | 'analytics'
  >('campaigns');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeOrChannelFilter, setTypeOrChannelFilter] = useState<string>('ALL');
  const [seeding, setSeeding] = useState(false);

  // Selected campaign for cross-module attribution inspection
  const [inspectedCampaignId, setInspectedCampaignId] = useState<string | null>(null);

  // Modals state
  const [showCreateCampaignModal, setShowCreateCampaignModal] = useState(false);
  const [showCreateAudienceModal, setShowCreateAudienceModal] = useState(false);
  const [showLogActivityModal, setShowLogActivityModal] = useState(false);
  const [attributionTargetCampaign, setAttributionTargetCampaign] =
    useState<WorkspaceRecord | null>(null);
  const [metricsEditCampaign, setMetricsEditCampaign] =
    useState<EnrichedCampaignPerformance | null>(null);
  const [pendingDeleteRecord, setPendingDeleteRecord] =
    useState<WorkspaceRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create Campaign form state
  const [cmpName, setCmpName] = useState('');
  const [cmpType, setCmpType] = useState<CampaignType>('Outbound / Account-Based');
  const [cmpObjective, setCmpObjective] = useState<CampaignObjective>('Lead Generation');
  const [cmpAudienceId, setCmpAudienceId] = useState('');
  const [cmpCustomAudience, setCmpCustomAudience] = useState('All CRM Contacts');
  const [cmpStartDate, setCmpStartDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [cmpEndDate, setCmpEndDate] = useState(() =>
    new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  );
  const [cmpStatus, setCmpStatus] = useState<CampaignStatus>('Active');
  const [cmpOwnerName, setCmpOwnerName] = useState('Ananya Deshmukh');
  const [cmpOwnerEmail, setCmpOwnerEmail] = useState('');
  const [cmpBudget, setCmpBudget] = useState('120000');
  const [cmpSpend, setCmpSpend] = useState('35000');
  const [cmpTargetLeads, setCmpTargetLeads] = useState('25');
  const [cmpKeyMessage, setCmpKeyMessage] = useState('');
  const [cmpNotes, setCmpNotes] = useState('');
  const [cmpSyncCalendar, setCmpSyncCalendar] = useState(true);

  // Create Audience Segment form state
  const [audName, setAudName] = useState('');
  const [audFilterType, setAudFilterType] =
    useState<AudienceSegmentFilterType>('VIP & High-Value');
  const [audMinValue, setAudMinValue] = useState('50000');
  const [audOwnerName, setAudOwnerName] = useState('Ananya Deshmukh');
  const [audDescription, setAudDescription] = useState('');

  // Log Outreach Activity form state
  const [actCampaignId, setActCampaignId] = useState('');
  const [actChannel, setActChannel] = useState<CampaignActivityChannel>('Email Outreach');
  const [actStatus, setActStatus] = useState<CampaignActivityStatus>('Sent / Contacted');
  const [actRecipientType, setActRecipientType] = useState<
    'Customer' | 'Lead' | 'Segment Batch'
  >('Customer');
  const [actRecipientRecordId, setActRecipientRecordId] = useState('');
  const [actCustomRecipientName, setActCustomRecipientName] = useState('');
  const [actCustomRecipientEmail, setActCustomRecipientEmail] = useState('');
  const [actOwner, setActOwner] = useState('Ananya Deshmukh');
  const [actDateIso, setActDateIso] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [actSubject, setActSubject] = useState('');
  const [actMessageSummary, setActMessageSummary] = useState('');
  const [actOutcomeNotes, setActOutcomeNotes] = useState('');
  const [actSpendCost, setActSpendCost] = useState('2500');
  const [actSyncCalendar, setActSyncCalendar] = useState(true);

  // Generate Attributed CRM Lead / Opportunity / Customer form state
  const [attrOrgName, setAttrOrgName] = useState('');
  const [attrContactName, setAttrContactName] = useState('');
  const [attrContactEmail, setAttrContactEmail] = useState('');
  const [attrDealTitle, setAttrDealTitle] = useState('');
  const [attrDealValue, setAttrDealValue] = useState('85000');
  const [attrStage, setAttrStage] = useState<
    'lead_only' | 'lead_and_opportunity' | 'acquired_customer_and_opportunity'
  >('lead_and_opportunity');
  const [attrScheduleFollowUp, setAttrScheduleFollowUp] = useState(true);
  const [attrFollowUpDate, setAttrFollowUpDate] = useState(() =>
    new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
  );
  const [attrNotes, setAttrNotes] = useState('');

  // Edit Campaign Metrics modal form state
  const [editBudget, setEditBudget] = useState('0');
  const [editSpend, setEditSpend] = useState('0');
  const [editLeads, setEditLeads] = useState('0');
  const [editConversions, setEditConversions] = useState('0');
  const [editCustomers, setEditCustomers] = useState('0');
  const [editOpportunities, setEditOpportunities] = useState('0');
  const [editRevenue, setEditRevenue] = useState('0');

  const portfolio = useMemo(
    () => computeCampaignPortfolioAnalytics(records),
    [records]
  );

  const audienceRecords = useMemo(
    () => records.filter((r) => r.module === 'campaign_audience'),
    [records]
  );

  const activityRecords = useMemo(
    () => records.filter((r) => r.module === 'campaign_activity'),
    [records]
  );

  const crmCustomers = useMemo(
    () => records.filter((r) => r.module === 'customer'),
    [records]
  );

  const crmLeads = useMemo(
    () => records.filter((r) => r.module === 'lead'),
    [records]
  );

  const employeeOptions = useMemo(() => {
    const empRecords = records.filter((r) => r.module === 'employee');
    const names = new Set<string>();
    names.add('Ananya Deshmukh');
    for (const m of members) {
      if (m.displayName) names.add(m.displayName);
    }
    for (const e of empRecords) {
      if (e.title) names.add(e.title);
    }
    return Array.from(names);
  }, [records, members]);

  const liveAudiencePreview = useMemo(
    () =>
      evaluateAudienceSegmentReach(
        audFilterType,
        Number(audMinValue) || 0,
        records
      ),
    [audFilterType, audMinValue, records]
  );

  const filteredCampaigns = useMemo(() => {
    return portfolio.enrichedCampaigns.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (typeOrChannelFilter !== 'ALL' && c.campaignType !== typeOrChannelFilter) {
        return false;
      }
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.campaignType.toLowerCase().includes(q) ||
        c.objective.toLowerCase().includes(q) ||
        c.audienceSegmentName.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q)
      );
    });
  }, [portfolio.enrichedCampaigns, statusFilter, typeOrChannelFilter, searchQuery]);

  const filteredAudiences = useMemo(() => {
    return audienceRecords.filter((aud) => {
      const meta = parseCampaignAudiencePayload(aud);
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        aud.code.toLowerCase().includes(q) ||
        aud.title.toLowerCase().includes(q) ||
        meta.segmentFilterType.toLowerCase().includes(q) ||
        meta.description.toLowerCase().includes(q)
      );
    });
  }, [audienceRecords, searchQuery]);

  const filteredActivities = useMemo(() => {
    return activityRecords.filter((act) => {
      const meta = parseCampaignActivityPayload(act);
      if (statusFilter !== 'ALL' && act.status !== statusFilter) return false;
      if (typeOrChannelFilter !== 'ALL' && meta.channel !== typeOrChannelFilter) {
        return false;
      }
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        act.code.toLowerCase().includes(q) ||
        act.title.toLowerCase().includes(q) ||
        meta.campaignCode.toLowerCase().includes(q) ||
        meta.campaignName.toLowerCase().includes(q) ||
        meta.recipientName.toLowerCase().includes(q) ||
        meta.channel.toLowerCase().includes(q)
      );
    });
  }, [activityRecords, statusFilter, typeOrChannelFilter, searchQuery]);

  const inspectedCampaign = useMemo(() => {
    if (!inspectedCampaignId) return portfolio.enrichedCampaigns[0] ?? null;
    return (
      portfolio.enrichedCampaigns.find(
        (c) => c.record.recordId === inspectedCampaignId
      ) ??
      portfolio.enrichedCampaigns[0] ??
      null
    );
  }, [inspectedCampaignId, portfolio.enrichedCampaigns]);

  if (!activeWorkspace || !securityContext) return null;

  const canWrite =
    hasPermission(effectiveRole, 'module:write') && !securityContext.isReadOnly;
  const canDelete =
    hasPermission(effectiveRole, 'workspace:update') && !securityContext.isReadOnly;
  const t = businessConfig.terminology;

  const handleSeedSampleCampaigns = async () => {
    setSeeding(true);
    try {
      const count = await seedMarketingCampaignsSampleData(
        securityContext,
        activeWorkspace.businessType,
        records
      );
      notify(
        'info',
        'Marketing & Campaigns Seeded',
        `Populated ${count} ${businessConfig.label} campaign records, CRM audience segments, and outreach activities.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSeeding(false);
    }
  };

  const handleExportCampaignCsv = () => {
    const headers = [
      'CampaignCode',
      'Name',
      'Status',
      'Type',
      'Objective',
      'AudienceSegment',
      'Owner',
      'StartDate',
      'EndDate',
      'Budget',
      'ActualSpend',
      'TargetLeads',
      'LeadsGenerated',
      'Conversions',
      'CustomersAcquired',
      'Opportunities',
      'AttributedRevenue',
      'NetROIPct',
    ];
    const rows = portfolio.enrichedCampaigns.map((c) => [
      c.code,
      `"${c.name.replace(/"/g, '""')}"`,
      c.status,
      `"${c.campaignType}"`,
      `"${c.objective}"`,
      `"${c.audienceSegmentName.replace(/"/g, '""')}"`,
      `"${c.ownerName.replace(/"/g, '""')}"`,
      c.startDateIso,
      c.endDateIso,
      c.budgetAmount,
      c.actualSpend,
      c.targetLeads,
      c.leadsGenerated,
      c.conversionsCount,
      c.customersAcquired,
      c.opportunitiesCount,
      c.attributedRevenue,
      c.netRoiPct,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeWorkspace.slug}_marketing_campaigns_roi.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenCreateCampaign = (preselectedAudience?: WorkspaceRecord) => {
    setCmpName('');
    setCmpType('Outbound / Account-Based');
    setCmpObjective('Lead Generation');
    setCmpAudienceId(
      preselectedAudience?.recordId || audienceRecords[0]?.recordId || ''
    );
    setCmpCustomAudience(
      preselectedAudience?.title || audienceRecords[0]?.title || 'All CRM Contacts'
    );
    setCmpStartDate(new Date().toISOString().slice(0, 10));
    setCmpEndDate(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
    setCmpStatus('Active');
    setCmpOwnerName(securityContext.actorName || 'Ananya Deshmukh');
    setCmpOwnerEmail(securityContext.actorEmail || '');
    setCmpBudget('120000');
    setCmpSpend('25000');
    setCmpTargetLeads('25');
    setCmpKeyMessage('');
    setCmpNotes('');
    setCmpSyncCalendar(true);
    setShowCreateCampaignModal(true);
  };

  const handleCreateCampaignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const selectedAud = audienceRecords.find((a) => a.recordId === cmpAudienceId);
      await createCampaign(securityContext, {
        name: cmpName,
        campaignType: cmpType,
        objective: cmpObjective,
        audienceSegmentRecord: selectedAud,
        customAudienceLabel: cmpCustomAudience,
        startDateIso: cmpStartDate,
        endDateIso: cmpEndDate,
        status: cmpStatus,
        ownerName: cmpOwnerName,
        ownerEmail: cmpOwnerEmail,
        budgetAmount: Number(cmpBudget) || 0,
        actualSpend: Number(cmpSpend) || 0,
        targetLeads: Number(cmpTargetLeads) || 20,
        keyMessage: cmpKeyMessage,
        notes: cmpNotes,
        syncLaunchToCalendar: cmpSyncCalendar,
      });
      setShowCreateCampaignModal(false);
      notify(
        'info',
        'Campaign Created',
        `Launched "${cmpName}" (${cmpType}) targeting ${selectedAud?.title || cmpCustomAudience}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAudienceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createCampaignAudienceSegment(
        securityContext,
        {
          segmentName: audName,
          segmentFilterType: audFilterType,
          minLifetimeValue: Number(audMinValue) || 0,
          ownerName: audOwnerName,
          description: audDescription,
        },
        records
      );
      setShowCreateAudienceModal(false);
      setAudName('');
      setAudDescription('');
      notify(
        'info',
        'CRM Audience Segment Created',
        `Created segment "${audName}" matching ${liveAudiencePreview.estimatedReach} CRM contacts.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenLogActivity = (preselectedCampaign?: WorkspaceRecord) => {
    const defaultCmp =
      preselectedCampaign || portfolio.enrichedCampaigns[0]?.record || null;
    setActCampaignId(defaultCmp?.recordId || '');
    setActChannel('Email Outreach');
    setActStatus('Sent / Contacted');
    setActRecipientType('Customer');
    setActRecipientRecordId(crmCustomers[0]?.recordId || '');
    setActCustomRecipientName('');
    setActCustomRecipientEmail('');
    setActOwner(securityContext.actorName || 'Ananya Deshmukh');
    setActDateIso(new Date().toISOString().slice(0, 10));
    setActSubject('');
    setActMessageSummary('');
    setActOutcomeNotes('');
    setActSpendCost('2500');
    setActSyncCalendar(true);
    setShowLogActivityModal(true);
  };

  const handleLogActivitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCmp =
      portfolio.enrichedCampaigns.find((c) => c.record.recordId === actCampaignId)
        ?.record || portfolio.enrichedCampaigns[0]?.record;
    if (!targetCmp) {
      notifyError(new Error('Create or seed at least one Campaign first.'));
      return;
    }
    setSubmitting(true);
    try {
      const recipientPool = actRecipientType === 'Lead' ? crmLeads : crmCustomers;
      const selectedRecipient =
        actRecipientType === 'Segment Batch'
          ? undefined
          : recipientPool.find((r) => r.recordId === actRecipientRecordId);

      await logCampaignActivityTouchpoint(securityContext, {
        campaignRecord: targetCmp,
        channel: actChannel,
        status: actStatus,
        recipientType: actRecipientType,
        recipientRecord: selectedRecipient,
        customRecipientName: actCustomRecipientName,
        customRecipientEmail: actCustomRecipientEmail,
        assignedOwner: actOwner,
        scheduledDateIso: actDateIso,
        subjectOrHook: actSubject,
        messageSummary: actMessageSummary,
        outcomeNotes: actOutcomeNotes,
        activitySpendCost: Number(actSpendCost) || 0,
        syncToCalendar: actSyncCalendar,
      });
      setShowLogActivityModal(false);
      notify(
        'info',
        'Campaign Activity Logged',
        `Recorded ${actChannel} touchpoint for ${targetCmp.code}${actSyncCalendar ? ' and synced to Calendar.' : '.'}`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenAttributionModal = (campaignRec: WorkspaceRecord) => {
    setAttributionTargetCampaign(campaignRec);
    setAttrOrgName('');
    setAttrContactName('');
    setAttrContactEmail('');
    setAttrDealTitle(`${campaignRec.title} — Commercial Deal`);
    setAttrDealValue('95000');
    setAttrStage('lead_and_opportunity');
    setAttrScheduleFollowUp(true);
    setAttrFollowUpDate(
      new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
    );
    setAttrNotes('');
  };

  const handleAttributionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attributionTargetCampaign) return;
    setSubmitting(true);
    try {
      const result = await generateCrmLeadOrOpportunityFromCampaign(
        securityContext,
        attributionTargetCampaign,
        {
          prospectOrAccountName: attrOrgName,
          contactPersonName: attrContactName,
          contactEmail: attrContactEmail,
          dealTitle: attrDealTitle,
          estimatedDealValue: Number(attrDealValue) || 50000,
          conversionStage: attrStage,
          scheduleFollowUpOnCalendar: attrScheduleFollowUp,
          followUpDateIso: attrFollowUpDate,
          notes: attrNotes,
        }
      );
      setAttributionTargetCampaign(null);
      notify(
        'info',
        'Campaign Conversion Attributed',
        `Created CRM Lead [${result.leadCode}]${result.opportunityCode ? `, Quote [${result.opportunityCode}]` : ''}${result.customerCode ? `, Customer [${result.customerCode}]` : ''} and updated ${attributionTargetCampaign.code} ROI.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenMetricsModal = (item: EnrichedCampaignPerformance) => {
    setMetricsEditCampaign(item);
    setEditBudget(String(item.budgetAmount));
    setEditSpend(String(item.actualSpend));
    setEditLeads(String(item.leadsGenerated));
    setEditConversions(String(item.conversionsCount));
    setEditCustomers(String(item.customersAcquired));
    setEditOpportunities(String(item.opportunitiesCount));
    setEditRevenue(String(item.attributedRevenue));
  };

  const handleMetricsUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metricsEditCampaign) return;
    setSubmitting(true);
    try {
      await updateCampaignStatusAndMetrics(
        securityContext,
        metricsEditCampaign.record,
        {
          budgetAmount: Number(editBudget) || 0,
          actualSpend: Number(editSpend) || 0,
          leadsGenerated: Number(editLeads) || 0,
          conversionsCount: Number(editConversions) || 0,
          customersAcquired: Number(editCustomers) || 0,
          opportunitiesCount: Number(editOpportunities) || 0,
          attributedRevenue: Number(editRevenue) || 0,
        }
      );
      setMetricsEditCampaign(null);
      notify(
        'info',
        'Campaign Metrics Updated',
        `Updated spend, funnel conversions, and attributed revenue for ${metricsEditCampaign.code}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Safe Read-Only Expiration Banner */}
      {securityContext.isReadOnly && (
        <div className="border border-amber-500/40 bg-amber-950/20 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-amber-200">
                Workspace in Safe Read-Only Mode ({activeWorkspace.subscriptionStatus.toUpperCase()})
              </div>
              <p className="text-xs text-amber-300/80 mt-0.5">
                All existing campaigns, CRM segments, outreach logs, and ROI attribution analytics
                remain readable and exportable. Creating or modifying records is paused until
                subscription renewal.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('subscription_billing')}
            className="px-3.5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md whitespace-nowrap cursor-pointer"
          >
            Manage Subscription
          </button>
        </div>
      )}

      {/* Executive Module Header */}
      <PageHeader
        badge={`${businessConfig.label} Vertical · ${t.campaignEntity}`}
        title={t.marketingSectionLabel}
        description={`Full-funnel campaign orchestration, dynamic ${t.customerEntity} segmentation, internal email/message/call outreach tracking, and closed-loop CRM & revenue attribution.`}
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <>
            {portfolio.totalCampaigns === 0 && (
              <button
                type="button"
                disabled={!canWrite || seeding}
                onClick={() => void handleSeedSampleCampaigns()}
                className="px-3.5 py-2 text-xs font-medium text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/10 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {seeding ? 'Seeding Campaigns...' : `Seed ${businessConfig.label} Campaigns`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCampaignCsv}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-600 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export ROI CSV</span>
            </button>

            <button
              type="button"
              disabled={!canWrite}
              onClick={() => setShowCreateAudienceModal(true)}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Users className="w-3.5 h-3.5" />
              <span>+ CRM Segment</span>
            </button>

            <button
              type="button"
              disabled={!canWrite}
              onClick={() => handleOpenLogActivity()}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>+ Log Outreach</span>
            </button>

            <button
              type="button"
              disabled={!canWrite}
              onClick={() => handleOpenCreateCampaign()}
              className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>New Campaign</span>
            </button>
          </>
        }
      />

      {/* 6-Card Campaign Performance & Attribution KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
        <KpiCard
          label="Leads Generated"
          value={`${portfolio.totalLeadsGenerated.toLocaleString()} / ${portfolio.totalTargetLeads}`}
          sublabel={`CPL: ${activeWorkspace.currency} ${portfolio.blendedCostPerLead.toLocaleString()}`}
          tone="default"
        />
        <KpiCard
          label="Conversions & Funnel"
          value={`${portfolio.totalConversions.toLocaleString()} (${portfolio.blendedConversionRatePct}%)`}
          sublabel={`${portfolio.totalOpportunities} Sales Opportunities`}
          tone="emerald"
        />
        <KpiCard
          label="Customers Acquired"
          value={portfolio.totalCustomersAcquired.toLocaleString()}
          sublabel={`CPA: ${activeWorkspace.currency} ${portfolio.blendedCostPerAcquisition.toLocaleString()}`}
          tone="sky"
        />
        <KpiCard
          label="Revenue Attributed"
          value={`${activeWorkspace.currency} ${portfolio.totalAttributedRevenue.toLocaleString()}`}
          sublabel={`Net Lift: ${activeWorkspace.currency} ${portfolio.netProfitContribution.toLocaleString()}`}
          tone="emerald"
        />
        <KpiCard
          label="Spend vs Budget"
          value={`${activeWorkspace.currency} ${portfolio.totalSpend.toLocaleString()}`}
          sublabel={`Budget: ${activeWorkspace.currency} ${portfolio.totalBudget.toLocaleString()} (${portfolio.budgetUtilizationPct}%)`}
          tone="amber"
        />
        <KpiCard
          label="Blended Campaign ROI"
          value={`${portfolio.blendedRoiPct >= 0 ? '+' : ''}${portfolio.blendedRoiPct}%`}
          sublabel={`${portfolio.activeCampaigns} Active · ${portfolio.totalActivitiesCount} Touchpoints`}
          tone={portfolio.blendedRoiPct >= 0 ? 'emerald' : 'rose'}
        />
      </section>

      {/* Sub-Navigation Tabs & Search/Filter Controls */}
      <div className="space-y-4">
        <SegmentedTabs
          tabs={[
            {
              id: 'campaigns' as const,
              label: '01. Campaigns & ROI',
              count: portfolio.totalCampaigns,
              icon: Megaphone,
            },
            {
              id: 'audiences' as const,
              label: '02. CRM Audience Segments',
              count: portfolio.totalAudienceSegments,
              icon: Users,
            },
            {
              id: 'activities' as const,
              label: '03. Outreach & Activities',
              count: portfolio.totalActivitiesCount,
              icon: Mail,
            },
            {
              id: 'analytics' as const,
              label: '04. Attribution & Funnel Analytics',
              icon: BarChart3,
            },
          ]}
          activeTab={activeSubView}
          onChange={(tab) => {
            setActiveSubView(tab);
            setStatusFilter('ALL');
            setTypeOrChannelFilter('ALL');
          }}
          activeTextClass={businessConfig.theme.activeTextClass}
        />

        <FilterToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search campaigns, segments, outreach, or owner..."
          filters={
            <>
              {activeSubView === 'campaigns' && (
                <>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label="Filter Campaigns by Status"
                    className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                  >
                    <option value="ALL">All Statuses</option>
                    {CAMPAIGN_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  <select
                    value={typeOrChannelFilter}
                    onChange={(e) => setTypeOrChannelFilter(e.target.value)}
                    aria-label="Filter Campaigns by Type"
                    className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                  >
                    <option value="ALL">All Campaign Types</option>
                    {CAMPAIGN_TYPES.map((tp) => (
                      <option key={tp} value={tp}>
                        {tp}
                      </option>
                    ))}
                  </select>
                </>
              )}

              {activeSubView === 'activities' && (
                <>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label="Filter Outreach by Status"
                    className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                  >
                    <option value="ALL">All Activity Statuses</option>
                    {ACTIVITY_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  <select
                    value={typeOrChannelFilter}
                    onChange={(e) => setTypeOrChannelFilter(e.target.value)}
                    aria-label="Filter Outreach by Channel"
                    className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                  >
                    <option value="ALL">All Outreach Channels</option>
                    {ACTIVITY_CHANNELS.map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </>
          }
        />
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: CAMPAIGNS & ROI MATRIX                                         */}
      {/* ===================================================================== */}
      {activeSubView === 'campaigns' && (
        <div className="space-y-6">
          <div className="overflow-hidden border border-slate-800/80 rounded-md">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[120px]">Code · Dates</th>
                  <th className="py-3 px-4">Campaign · Type · Objective</th>
                  <th className="py-3 px-4 w-[180px]">Audience · Owner</th>
                  <th className="py-3 px-4 w-[110px]">Status</th>
                  <th className="py-3 px-4 text-right w-[140px]">Budget · Spend</th>
                  <th className="py-3 px-4 text-right w-[160px]">Funnel (Leads → Conv)</th>
                  <th className="py-3 px-4 text-right w-[140px]">Revenue · ROI %</th>
                  <th className="py-3 px-4 text-right w-[180px] pr-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredCampaigns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400 space-y-3">
                      <div>
                        No marketing campaigns found matching current filters. Click "New
                        Campaign" or seed vertical sample campaigns.
                      </div>
                      {canWrite && (
                        <button
                          type="button"
                          disabled={seeding}
                          onClick={() => void handleSeedSampleCampaigns()}
                          className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500 text-slate-950 rounded cursor-pointer"
                        >
                          {seeding
                            ? 'Seeding...'
                            : `Seed ${businessConfig.label} Sample Campaigns`}
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredCampaigns.map((item) => {
                    const isInspected =
                      inspectedCampaign?.record.recordId === item.record.recordId;
                    return (
                      <tr
                        key={item.record.recordId}
                        className={`hover:bg-slate-800/30 transition-colors ${
                          isInspected ? 'bg-slate-800/40' : ''
                        }`}
                      >
                        <td className="py-3.5 px-4 font-mono truncate">
                          <div className="text-white font-semibold">{item.code}</div>
                          <div className="text-slate-500 truncate">
                            {item.startDateIso} → {item.endDateIso}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 truncate">
                          <div className="font-semibold text-white truncate">{item.name}</div>
                          <div className="text-slate-400 mt-0.5 truncate text-[10px]">
                            {item.campaignType} · {item.objective}
                          </div>
                          {item.meta.keyMessage && (
                            <div className="text-slate-500 truncate max-w-xs mt-0.5 text-[10px]">
                              {item.meta.keyMessage}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 truncate">
                          <div className="text-slate-200 font-medium truncate">
                            {item.audienceSegmentName}
                          </div>
                          <div className="text-slate-400 font-mono text-[10px] truncate">
                            {item.audienceSegmentCode} · Owner: {item.ownerName}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono truncate">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={item.status} />
                            {canWrite && (
                              <select
                                value={item.status}
                                onChange={(e) =>
                                  void updateCampaignStatusAndMetrics(
                                    securityContext,
                                    item.record,
                                    { status: e.target.value as CampaignStatus }
                                  ).catch(notifyError)
                                }
                                aria-label={`Status for ${item.name}`}
                                className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 text-[11px] text-slate-300 w-full"
                              >
                                {CAMPAIGN_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono tabular-nums truncate">
                          <div className="text-white">
                            {activeWorkspace.currency}{' '}
                            {item.actualSpend.toLocaleString()}
                          </div>
                          <div className="text-slate-500 text-[10px] truncate">
                            Bud: {item.budgetAmount.toLocaleString()} ({item.budgetUtilizationPct}%)
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono tabular-nums truncate">
                          <div className="text-white">
                            {item.leadsGenerated} L ·{' '}
                            {item.conversionsCount} C
                          </div>
                          <div className="text-slate-500 text-[10px] truncate">
                            {item.customersAcquired} Cust · {item.conversionRatePct}%
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono tabular-nums truncate">
                          <div className="text-emerald-400 font-semibold">
                            {activeWorkspace.currency}{' '}
                            {item.attributedRevenue.toLocaleString()}
                          </div>
                          <div
                            className={`text-[10px] truncate ${
                              item.netRoiPct >= 0 ? 'text-slate-300' : 'text-rose-400'
                            }`}
                          >
                            ROI: {item.netRoiPct >= 0 ? '+' : ''}
                            {item.netRoiPct}%
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono truncate pr-4">
                          <div className="inline-flex items-center gap-1.5 justify-end w-full">
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => handleOpenAttributionModal(item.record)}
                              className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              +Deal
                            </button>

                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => handleOpenLogActivity(item.record)}
                              className="text-sky-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              +Log
                            </button>

                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => handleOpenMetricsModal(item)}
                              className="text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              Metr
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setInspectedCampaignId(item.record.recordId)
                              }
                              className="text-amber-300 hover:underline cursor-pointer text-[10px]"
                            >
                              Attr
                            </button>

                            <button
                              type="button"
                              disabled={!canDelete}
                              onClick={() => setPendingDeleteRecord(item.record)}
                              className="text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Selected Campaign Cross-Module Attribution Inspector */}
          {inspectedCampaign && (
            <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <div className="text-xs font-mono text-slate-400">
                    Closed-Loop Cross-Module Attribution · {inspectedCampaign.code} ·{' '}
                    {inspectedCampaign.campaignType}
                  </div>
                  <h2 className="text-base font-semibold text-white mt-0.5">
                    {inspectedCampaign.name} — Linked CRM, Sales, Calendar & BI Records
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('crm')}
                    className="px-3 py-1.5 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 rounded inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Open CRM Pipeline</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('sales_pos')}
                    className="px-3 py-1.5 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 rounded inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Open Sales & Quotes</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('calendar_activities')}
                    className="px-3 py-1.5 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 rounded inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Open Calendar</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('reports_ai')}
                    className="px-3 py-1.5 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 rounded inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Open BI Reports</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
                <div className="border border-slate-800/80 bg-slate-950/50 rounded p-4 space-y-2">
                  <div className="font-semibold text-white flex items-center justify-between">
                    <span>Attributed CRM Leads</span>
                    <span className="font-mono text-emerald-400">
                      {inspectedCampaign.leadsGenerated}
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono">
                    Codes:{' '}
                    {inspectedCampaign.meta.linkedLeadCodes.length > 0
                      ? inspectedCampaign.meta.linkedLeadCodes.join(', ')
                      : inspectedCampaign.linkedLeads.map((l) => l.code).join(', ') ||
                        'Click "+ Lead / Deal" to generate'}
                  </div>
                </div>

                <div className="border border-slate-800/80 bg-slate-950/50 rounded p-4 space-y-2">
                  <div className="font-semibold text-white flex items-center justify-between">
                    <span>Acquired Customers</span>
                    <span className="font-mono text-emerald-400">
                      {inspectedCampaign.customersAcquired}
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono">
                    Codes:{' '}
                    {inspectedCampaign.meta.linkedCustomerCodes.length > 0
                      ? inspectedCampaign.meta.linkedCustomerCodes.join(', ')
                      : inspectedCampaign.linkedCustomers.map((c) => c.code).join(', ') ||
                        'CUST-1001'}
                  </div>
                </div>

                <div className="border border-slate-800/80 bg-slate-950/50 rounded p-4 space-y-2">
                  <div className="font-semibold text-white flex items-center justify-between">
                    <span>Sales Opportunities</span>
                    <span className="font-mono text-emerald-400">
                      {inspectedCampaign.opportunitiesCount}
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono">
                    Proposals:{' '}
                    {inspectedCampaign.meta.linkedOpportunityCodes.length > 0
                      ? inspectedCampaign.meta.linkedOpportunityCodes.join(', ')
                      : inspectedCampaign.linkedOpportunities.map((o) => o.code).join(', ') ||
                        'QT-2026-101'}
                  </div>
                </div>

                <div className="border border-slate-800/80 bg-slate-950/50 rounded p-4 space-y-2">
                  <div className="font-semibold text-white flex items-center justify-between">
                    <span>Calendar & Outreach Sync</span>
                    <span className="font-mono text-emerald-400">
                      {inspectedCampaign.activitiesCount} Touchpoints
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono">
                    Calendar:{' '}
                    {inspectedCampaign.meta.linkedCalendarCodes.length > 0
                      ? inspectedCampaign.meta.linkedCalendarCodes.join(', ')
                      : 'Auto-Surfaced on Calendar'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CRM AUDIENCE SEGMENTS                                          */}
      {/* ===================================================================== */}
      {activeSubView === 'audiences' && (
        <div className="space-y-6">
          <div className="overflow-hidden border border-slate-800/80 rounded-md">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[110px]">Segment Code</th>
                  <th className="py-3 px-4">{t.audienceEntity}</th>
                  <th className="py-3 px-4 w-[180px]">CRM Filter Criteria</th>
                  <th className="py-3 px-4 text-right w-[130px]">Min Account Value</th>
                  <th className="py-3 px-4 text-right w-[140px]">Live Matched Reach</th>
                  <th className="py-3 px-4 w-[160px]">Matched CRM Records</th>
                  <th className="py-3 px-4 text-right w-[150px] pr-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredAudiences.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      No CRM audience segments found. Click "+ CRM Segment" to build a segment
                      from your Customers & CRM records.
                    </td>
                  </tr>
                ) : (
                  filteredAudiences.map((aud) => {
                    const meta = parseCampaignAudiencePayload(aud);
                    const liveEval = evaluateAudienceSegmentReach(
                      meta.segmentFilterType,
                      meta.minLifetimeValue,
                      records
                    );
                    const reachCount = Math.max(
                      meta.estimatedReach,
                      liveEval.estimatedReach
                    );
                    const sampleCodes = Array.from(
                      new Set([
                        ...liveEval.matchedCustomerCodes,
                        ...liveEval.matchedLeadCodes,
                        ...meta.matchedCustomerCodes,
                        ...meta.matchedLeadCodes,
                      ])
                    ).slice(0, 5);

                    return (
                      <tr key={aud.recordId} className="hover:bg-slate-800/30">
                        <td className="py-3.5 px-4 font-mono truncate">
                          <div className="text-white font-semibold">{aud.code}</div>
                          <div className="text-slate-500 truncate text-[10px]">{aud.dateIso}</div>
                        </td>
                        <td className="py-3.5 px-4 truncate">
                          <div className="font-semibold text-white truncate">{aud.title}</div>
                          <div className="text-slate-400 truncate text-[10px]">{meta.description}</div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-200 truncate">
                          <div className="truncate">{meta.segmentFilterType}</div>
                          <div className="text-slate-500 text-[10px] truncate">Owner: {meta.ownerName}</div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-200 truncate">
                          {activeWorkspace.currency} {meta.minLifetimeValue.toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums truncate">
                          <div className="text-emerald-400 font-semibold truncate">
                            {reachCount} Contacts
                          </div>
                          <div className="text-slate-500 text-[10px] truncate">
                            {liveEval.matchedCustomerCodes.length} C · {liveEval.matchedLeadCodes.length} L
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-300 truncate">
                          {sampleCodes.length > 0
                            ? sampleCodes.join(', ')
                            : 'Dynamic CRM Match'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono truncate pr-4">
                          <div className="inline-flex items-center gap-2 justify-end w-full">
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => handleOpenCreateCampaign(aud)}
                              className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              Launch
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigate('crm')}
                              className="text-slate-300 hover:text-white cursor-pointer text-[10px]"
                            >
                              CRM
                            </button>
                            <button
                              type="button"
                              disabled={!canDelete}
                              onClick={() => setPendingDeleteRecord(aud)}
                              className="text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: OUTREACH & CAMPAIGN ACTIVITIES                                 */}
      {/* ===================================================================== */}
      {activeSubView === 'activities' && (
        <div className="space-y-6">
          <div className="overflow-hidden border border-slate-800/80 rounded-md">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[120px]">Activity Code · Date</th>
                  <th className="py-3 px-4">Channel · Subject / Hook</th>
                  <th className="py-3 px-4 w-[160px]">Campaign · Segment</th>
                  <th className="py-3 px-4 w-[150px]">Recipient · Owner</th>
                  <th className="py-3 px-4 w-[110px]">Tracking Status</th>
                  <th className="py-3 px-4 w-[180px]">Outcome & Calendar</th>
                  <th className="py-3 px-4 text-right w-[160px] pr-4">Quick Progression</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredActivities.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      No campaign outreach activities found. Click "+ Log Outreach" to record an
                      email, message, call, or follow-up touchpoint.
                    </td>
                  </tr>
                ) : (
                  filteredActivities.map((act) => {
                    const meta = parseCampaignActivityPayload(act);
                    return (
                      <tr key={act.recordId} className="hover:bg-slate-800/30">
                        <td className="py-3.5 px-4 font-mono truncate">
                          <div className="text-white font-semibold truncate">{act.code}</div>
                          <div className="text-slate-500 truncate text-[10px]">{meta.scheduledDateIso}</div>
                        </td>

                        <td className="py-3.5 px-4 truncate">
                          <div className="font-semibold text-white truncate">{meta.subjectOrHook}</div>
                          <div className="text-slate-400 font-mono text-[10px] truncate">
                            {meta.channel} · {activeWorkspace.currency}{' '}
                            {act.amount.toLocaleString()}
                          </div>
                          {meta.messageSummary && (
                            <div className="text-slate-500 truncate max-w-xs mt-0.5 text-[10px]">
                              {meta.messageSummary}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 truncate">
                          <div className="text-slate-200 font-medium truncate">
                            {meta.campaignName || act.referenceCode}
                          </div>
                          <div className="text-slate-400 font-mono text-[10px] truncate">
                            {meta.campaignCode} · {meta.audienceSegmentCode || 'ALL'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 truncate">
                          <div className="text-white truncate">{meta.recipientName}</div>
                          <div className="text-slate-400 font-mono text-[10px] truncate">
                            {meta.recipientType} · {meta.assignedOwner}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono truncate">
                          {!canWrite ? (
                            <span className="text-slate-300 truncate">{act.status}</span>
                          ) : (
                            <select
                              value={act.status}
                              onChange={(e) =>
                                void updateCampaignActivityStatus(
                                  securityContext,
                                  act,
                                  e.target.value as CampaignActivityStatus
                                ).catch(notifyError)
                              }
                              aria-label={`Status for ${act.code}`}
                              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-white w-full"
                            >
                              {ACTIVITY_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>

                        <td className="py-3.5 px-4 truncate">
                          <div className="text-slate-300 truncate text-[10px]">
                            {meta.outcomeNotes || 'Active touchpoint'}
                          </div>
                          {meta.syncedCalendarActivityCode && (
                            <button
                              type="button"
                              onClick={() => onNavigate('calendar_activities')}
                              className="text-emerald-400 hover:underline font-mono mt-0.5 inline-flex items-center gap-1 cursor-pointer text-[10px] truncate"
                            >
                              <span>Cal: {meta.syncedCalendarActivityCode}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono truncate pr-4">
                          <div className="inline-flex items-center gap-1.5 justify-end w-full">
                            {act.status !== 'Responded' && act.status !== 'Converted' && (
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() =>
                                  void updateCampaignActivityStatus(
                                    securityContext,
                                    act,
                                    'Responded',
                                    'Prospect replied positively to campaign outreach.'
                                  ).catch(notifyError)
                                }
                                className="text-sky-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                              >
                                Resp
                              </button>
                            )}

                            {act.status !== 'Converted' && (
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() =>
                                  void updateCampaignActivityStatus(
                                    securityContext,
                                    act,
                                    'Converted',
                                    'Converted outreach touchpoint into active CRM deal.'
                                  ).catch(notifyError)
                                }
                                className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                              >
                                Conv
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={!canDelete}
                              onClick={() =>
                                void deleteMarketingRecord(securityContext, act).catch(
                                  notifyError
                                )
                              }
                              className="text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: ATTRIBUTION & FUNNEL ANALYTICS                                 */}
      {/* ===================================================================== */}
      {activeSubView === 'analytics' && (
        <div className="space-y-6">
          {/* Full-Funnel Velocity Strip */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Full-Funnel Marketing Attribution Pipeline ({businessConfig.label})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  End-to-end conversion from segmented CRM audiences to closed customer revenue.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports_ai')}
                className="px-3.5 py-1.5 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-white rounded inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Open Executive BI Reports</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
              <div className="border border-slate-800/80 bg-slate-950/60 rounded p-4 space-y-1">
                <div className="text-slate-400 font-mono">01 · Segment Reach</div>
                <div className="text-xl font-bold text-white font-mono tabular-nums">
                  {portfolio.totalEstimatedReach.toLocaleString()}
                </div>
                <div className="text-slate-500">
                  Across {portfolio.totalAudienceSegments} CRM Segments
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-950/60 rounded p-4 space-y-1">
                <div className="text-slate-400 font-mono">02 · Leads Generated</div>
                <div className="text-xl font-bold text-white font-mono tabular-nums">
                  {portfolio.totalLeadsGenerated.toLocaleString()}
                </div>
                <div className="text-slate-500">
                  CPL: {activeWorkspace.currency} {portfolio.blendedCostPerLead.toLocaleString()}
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-950/60 rounded p-4 space-y-1">
                <div className="text-slate-400 font-mono">03 · Sales Opportunities</div>
                <div className="text-xl font-bold text-white font-mono tabular-nums">
                  {portfolio.totalOpportunities.toLocaleString()}
                </div>
                <div className="text-slate-500">Linked Commercial Quotes</div>
              </div>

              <div className="border border-slate-800/80 bg-slate-950/60 rounded p-4 space-y-1">
                <div className="text-slate-400 font-mono">04 · Customers Acquired</div>
                <div className="text-xl font-bold text-emerald-400 font-mono tabular-nums">
                  {portfolio.totalCustomersAcquired.toLocaleString()}
                </div>
                <div className="text-slate-500">
                  CPA: {activeWorkspace.currency}{' '}
                  {portfolio.blendedCostPerAcquisition.toLocaleString()}
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-950/60 rounded p-4 space-y-1">
                <div className="text-slate-400 font-mono">05 · Attributed Revenue</div>
                <div className="text-xl font-bold text-emerald-400 font-mono tabular-nums">
                  {activeWorkspace.currency}{' '}
                  {portfolio.totalAttributedRevenue.toLocaleString()}
                </div>
                <div className="text-slate-500">
                  Blended ROI: +{portfolio.blendedRoiPct}%
                </div>
              </div>
            </div>
          </div>

          {/* Channel Effectiveness Breakdown */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <h2 className="text-base font-semibold text-white">
              Outreach Channel Effectiveness (Credential-Free Internal Tracking)
            </h2>
          <div className="overflow-hidden border border-slate-800/80 rounded-md">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-mono">
                  <th className="py-2.5 px-3 pl-4">Outreach Channel</th>
                  <th className="py-2.5 px-3 text-right w-[140px]">Logged Touchpoints</th>
                  <th className="py-2.5 px-3 text-right w-[140px]">Engaged / Responded</th>
                  <th className="py-2.5 px-3 text-right w-[140px]">Converted to Deal</th>
                  <th className="py-2.5 px-3 text-right w-[130px] pr-4">Engagement Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {portfolio.channelBreakdown.map((ch) => {
                  const rate =
                    ch.total > 0 ? Math.round((ch.engagedOrResponded / ch.total) * 100) : 0;
                  return (
                    <tr key={ch.channel}>
                      <td className="py-2.5 px-3 pl-4 text-white font-sans font-medium truncate">
                        {ch.channel}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-200 truncate">
                        {ch.total}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-sky-400 truncate">
                        {ch.engagedOrResponded}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-emerald-400 truncate">
                        {ch.converted}
                      </td>
                      <td className="py-2.5 px-3 pr-4 text-right tabular-nums text-white truncate">
                        {rate}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: CREATE CAMPAIGN                                              */}
      {/* ===================================================================== */}
      {showCreateCampaignModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Create {t.campaignEntity}
                </h2>
                <p className="text-xs text-slate-400">
                  Configure campaign objective, CRM audience segment, budget, dates, and owner.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateCampaignModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCampaignSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">Campaign Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={cmpName}
                    onChange={(e) => setCmpName(e.target.value)}
                    placeholder={`e.g., Q4 ${businessConfig.label} Growth & Retention Wave`}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Campaign Type</label>
                  <select
                    value={cmpType}
                    onChange={(e) => setCmpType(e.target.value as CampaignType)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {CAMPAIGN_TYPES.map((tp) => (
                      <option key={tp} value={tp}>
                        {tp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Primary Objective</label>
                  <select
                    value={cmpObjective}
                    onChange={(e) => setCmpObjective(e.target.value as CampaignObjective)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {CAMPAIGN_OBJECTIVES.map((obj) => (
                      <option key={obj} value={obj}>
                        {obj}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Target CRM Audience Segment
                  </label>
                  <select
                    value={cmpAudienceId}
                    onChange={(e) => setCmpAudienceId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">All CRM Contacts (Default)</option>
                    {audienceRecords.map((aud) => (
                      <option key={aud.recordId} value={aud.recordId}>
                        {aud.code} — {aud.title} ({aud.quantity} contacts)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Campaign Status</label>
                  <select
                    value={cmpStatus}
                    onChange={(e) => setCmpStatus(e.target.value as CampaignStatus)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {CAMPAIGN_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={cmpStartDate}
                    onChange={(e) => setCmpStartDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">End Date</label>
                  <input
                    type="date"
                    value={cmpEndDate}
                    onChange={(e) => setCmpEndDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Allocated Budget ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="500"
                    value={cmpBudget}
                    onChange={(e) => setCmpBudget(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Initial Spend Committed ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="500"
                    value={cmpSpend}
                    onChange={(e) => setCmpSpend(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Target Leads Goal</label>
                  <input
                    type="number"
                    min={1}
                    value={cmpTargetLeads}
                    onChange={(e) => setCmpTargetLeads(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Campaign Owner</label>
                  <select
                    value={cmpOwnerName}
                    onChange={(e) => setCmpOwnerName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {employeeOptions.map((emp) => (
                      <option key={emp} value={emp}>
                        {emp}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Key Value Proposition / Campaign Hook
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={cmpKeyMessage}
                    onChange={(e) => setCmpKeyMessage(e.target.value)}
                    placeholder="Core offer, call-to-action, or executive briefing hook..."
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cmpSyncCalendar}
                      onChange={(e) => setCmpSyncCalendar(e.target.checked)}
                    />
                    <span>
                      Automatically add Campaign Launch & Review milestone to Calendar & Business
                      Activities
                    </span>
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateCampaignModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submitting ? 'Creating Campaign...' : 'Create Campaign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: CREATE CRM AUDIENCE SEGMENT                                  */}
      {/* ===================================================================== */}
      {showCreateAudienceModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Build CRM Audience Segment
                </h2>
                <p className="text-xs text-slate-400">
                  Segment your live Customers & CRM pipeline for targeted campaigns.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateAudienceModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateAudienceSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Segment Name *</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={audName}
                  onChange={(e) => setAudName(e.target.value)}
                  placeholder={`e.g., High-Value ${t.customerEntity} Segment`}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">CRM Segment Rule</label>
                  <select
                    value={audFilterType}
                    onChange={(e) =>
                      setAudFilterType(e.target.value as AudienceSegmentFilterType)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {AUDIENCE_FILTER_TYPES.map((ft) => (
                      <option key={ft} value={ft}>
                        {ft}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Min Account / Deal Value ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="5000"
                    value={audMinValue}
                    onChange={(e) => setAudMinValue(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="p-3.5 bg-slate-950 border border-slate-800 rounded space-y-1 font-mono">
                <div className="text-emerald-400 font-semibold">
                  Live CRM Segment Preview: {liveAudiencePreview.estimatedReach} Contacts
                  Matched
                </div>
                <div className="text-slate-400">
                  Matched Customers: {liveAudiencePreview.matchedCustomerCodes.length} · Matched
                  Leads: {liveAudiencePreview.matchedLeadCodes.length} · Combined Value:{' '}
                  {activeWorkspace.currency}{' '}
                  {liveAudiencePreview.combinedValue.toLocaleString()}
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">Segment Notes / Criteria</label>
                <input
                  type="text"
                  maxLength={240}
                  value={audDescription}
                  onChange={(e) => setAudDescription(e.target.value)}
                  placeholder="Describe audience targeting notes..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateAudienceModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submitting ? 'Saving Segment...' : 'Save CRM Segment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: LOG CAMPAIGN OUTREACH ACTIVITY                               */}
      {/* ===================================================================== */}
      {showLogActivityModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Log Campaign Outreach / Follow-Up Activity
                </h2>
                <p className="text-xs text-slate-400">
                  Track email, message, call, or event invite touchpoints without external API
                  credentials.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLogActivityModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleLogActivitySubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">Select Campaign *</label>
                  <select
                    value={actCampaignId}
                    onChange={(e) => setActCampaignId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {portfolio.enrichedCampaigns.map((c) => (
                      <option key={c.record.recordId} value={c.record.recordId}>
                        {c.code} — {c.name} ({c.audienceSegmentName})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Outreach Channel</label>
                  <select
                    value={actChannel}
                    onChange={(e) =>
                      setActChannel(e.target.value as CampaignActivityChannel)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {ACTIVITY_CHANNELS.map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Tracking Status</label>
                  <select
                    value={actStatus}
                    onChange={(e) =>
                      setActStatus(e.target.value as CampaignActivityStatus)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {ACTIVITY_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Recipient Source</label>
                  <select
                    value={actRecipientType}
                    onChange={(e) =>
                      setActRecipientType(
                        e.target.value as 'Customer' | 'Lead' | 'Segment Batch'
                      )
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="Customer">CRM Customer Account</option>
                    <option value="Lead">CRM Lead / Prospect</option>
                    <option value="Segment Batch">Entire Audience Segment Batch</option>
                  </select>
                </div>

                {actRecipientType !== 'Segment Batch' ? (
                  <div>
                    <label className="block text-slate-300 mb-1">
                      Select {actRecipientType}
                    </label>
                    <select
                      value={actRecipientRecordId}
                      onChange={(e) => setActRecipientRecordId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                    >
                      {(actRecipientType === 'Lead' ? crmLeads : crmCustomers).map(
                        (r) => (
                          <option key={r.recordId} value={r.recordId}>
                            {r.code} — {r.title} ({r.partyName || r.status})
                          </option>
                        )
                      )}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-slate-300 mb-1">
                      Batch Recipient Label
                    </label>
                    <input
                      type="text"
                      value={actCustomRecipientName}
                      onChange={(e) => setActCustomRecipientName(e.target.value)}
                      placeholder="e.g., VIP Segment Batch"
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Subject Line / Outreach Call Hook *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={actSubject}
                    onChange={(e) => setActSubject(e.target.value)}
                    placeholder="e.g., Executive Product Demo & Commercial Proposal Follow-Up"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Activity Date</label>
                  <input
                    type="date"
                    value={actDateIso}
                    onChange={(e) => setActDateIso(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Incremental Spend ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="500"
                    value={actSpendCost}
                    onChange={(e) => setActSpendCost(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Message Summary & Outcome Notes
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={actOutcomeNotes}
                    onChange={(e) => setActOutcomeNotes(e.target.value)}
                    placeholder="Record prospect response, call notes, or next follow-up step..."
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={actSyncCalendar}
                      onChange={(e) => setActSyncCalendar(e.target.checked)}
                    />
                    <span>
                      Sync this outreach touchpoint as a scheduled activity on Calendar & Business
                      Activities
                    </span>
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLogActivityModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submitting ? 'Logging Activity...' : 'Log Outreach Activity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: GENERATE ATTRIBUTED CRM LEAD / OPPORTUNITY / CUSTOMER        */}
      {/* ===================================================================== */}
      {attributionTargetCampaign && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Attribute CRM Lead, Customer & Opportunity → {attributionTargetCampaign.code}
                </h2>
                <p className="text-xs text-slate-400">
                  Atomically creates linked CRM, Sales Quotation, and Calendar records and updates
                  campaign ROI.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttributionTargetCampaign(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAttributionSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">
                    Prospect / Account Organization *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={attrOrgName}
                    onChange={(e) => setAttrOrgName(e.target.value)}
                    placeholder="e.g., Horizon Precision Systems Ltd"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Primary Contact Person</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={attrContactName}
                    onChange={(e) => setAttrContactName(e.target.value)}
                    placeholder="e.g., Devika Krishnan"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Contact Email</label>
                  <input
                    type="email"
                    maxLength={254}
                    value={attrContactEmail}
                    onChange={(e) => setAttrContactEmail(e.target.value)}
                    placeholder="contact@organization.in"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Estimated Deal / Revenue Value ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={1000}
                    step="1000"
                    value={attrDealValue}
                    onChange={(e) => setAttrDealValue(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Opportunity / Deal Title *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={attrDealTitle}
                    onChange={(e) => setAttrDealTitle(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Cross-Module Conversion Depth
                  </label>
                  <select
                    value={attrStage}
                    onChange={(e) =>
                      setAttrStage(
                        e.target.value as
                          | 'lead_only'
                          | 'lead_and_opportunity'
                          | 'acquired_customer_and_opportunity'
                      )
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="lead_only">
                      1. Create Qualified CRM Lead (linked to Campaign)
                    </option>
                    <option value="lead_and_opportunity">
                      2. Create CRM Lead + Commercial Sales Opportunity Quote (QT)
                    </option>
                    <option value="acquired_customer_and_opportunity">
                      3. Full Conversion: Acquired CRM Customer + Accepted Quote + Revenue Attribution
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Calendar Follow-Up Date
                  </label>
                  <input
                    type="date"
                    value={attrFollowUpDate}
                    onChange={(e) => setAttrFollowUpDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={attrScheduleFollowUp}
                      onChange={(e) => setAttrScheduleFollowUp(e.target.checked)}
                    />
                    <span>Schedule Follow-Up on Calendar</span>
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAttributionTargetCampaign(null)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submitting ? 'Attributing...' : 'Generate & Attribute Records'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 5: EDIT CAMPAIGN SPEND & PERFORMANCE METRICS                    */}
      {/* ===================================================================== */}
      {metricsEditCampaign && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Update Metrics — {metricsEditCampaign.code}
                </h2>
                <p className="text-xs text-slate-400">{metricsEditCampaign.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setMetricsEditCampaign(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleMetricsUpdateSubmit} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">
                    Budget ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    value={editBudget}
                    onChange={(e) => setEditBudget(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">
                    Actual Spend ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    value={editSpend}
                    onChange={(e) => setEditSpend(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Leads Generated</label>
                  <input
                    type="number"
                    value={editLeads}
                    onChange={(e) => setEditLeads(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Conversions</label>
                  <input
                    type="number"
                    value={editConversions}
                    onChange={(e) => setEditConversions(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Customers Acquired</label>
                  <input
                    type="number"
                    value={editCustomers}
                    onChange={(e) => setEditCustomers(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Sales Opportunities</label>
                  <input
                    type="number"
                    value={editOpportunities}
                    onChange={(e) => setEditOpportunities(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Attributed Revenue ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    value={editRevenue}
                    onChange={(e) => setEditRevenue(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMetricsEditCampaign(null)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submitting ? 'Saving...' : 'Update Campaign Metrics'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDestructiveModal
        open={Boolean(pendingDeleteRecord)}
        title="Delete Marketing Record"
        recordLabel={
          pendingDeleteRecord
            ? `${pendingDeleteRecord.code} — ${pendingDeleteRecord.title}`
            : undefined
        }
        description="This marketing record will be permanently removed from your tenant workspace and recorded in the immutable audit trail."
        confirmLabel="Delete Record"
        onCancel={() => setPendingDeleteRecord(null)}
        onConfirm={() => {
          if (!pendingDeleteRecord) return;
          const target = pendingDeleteRecord;
          setPendingDeleteRecord(null);
          void deleteMarketingRecord(securityContext, target).catch(notifyError);
        }}
      />
    </div>
  );
};

export default MarketingCampaignsView;
