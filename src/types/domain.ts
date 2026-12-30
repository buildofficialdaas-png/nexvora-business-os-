/**
 * Nexvora — Core Multi-Tenant Domain Types
 */

export type BusinessType =
  | 'technology'
  | 'retail'
  | 'restaurant'
  | 'fashion'
  | 'manufacturing'
  | 'professional_services'
  | 'healthcare_pharma'
  | 'realestate_construction'
  | 'education_coaching'
  | 'logistics_transport';

export type WorkspaceRole = 'owner' | 'admin' | 'manager' | 'staff' | 'viewer';

export type MemberStatus = 'active' | 'invited' | 'suspended' | 'revoked';

export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'cancelled' | 'expired';

export type SupportedCurrency = 'INR' | 'USD' | 'EUR' | 'GBP';

export type AuditCategory =
  | 'auth'
  | 'workspace'
  | 'subscription'
  | 'rbac'
  | 'security'
  | 'settings';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export type PermissionKey =
  | 'workspace:read'
  | 'workspace:update'
  | 'rbac:read'
  | 'rbac:manage'
  | 'billing:owner_access'
  | 'audit:read'
  | 'audit:write'
  | 'module:read'
  | 'module:write';

export type RecordModuleType =
  | 'customer'
  | 'lead'
  | 'product'
  | 'stock_movement'
  | 'quotation'
  | 'sales_order'
  | 'invoice'
  | 'recurring_schedule'
  | 'pos_receipt'
  | 'vendor'
  | 'purchase_order'
  | 'grn'
  | 'vendor_bill'
  | 'expense'
  | 'journal_entry'
  | 'employee'
  | 'attendance'
  | 'leave_request'
  | 'payroll_slip'
  | 'project'
  | 'task'
  | 'document'
  | 'support_ticket'
  | 'notification'
  | 'automation_rule'
  | 'bom'
  | 'production_order'
  | 'work_order'
  | 'calendar_event'
  | 'business_activity'
  | 'campaign'
  | 'campaign_audience'
  | 'campaign_activity'
  | 'storefront_listing'
  | 'online_order'
  | 'company_asset'
  | 'asset_maintenance';

export type NavigationSectionId =
  | 'dashboard'
  | 'business_health'
  | 'business_growth'
  | 'calendar_activities'
  | 'marketing_campaigns'
  | 'ecommerce_orders'
  | 'crm'
  | 'inventory'
  | 'manufacturing'
  | 'assets_equipment'
  | 'sales_pos'
  | 'invoicing'
  | 'purchasing'
  | 'accounting'
  | 'taxation_gst'
  | 'hr_projects'
  | 'documents_helpdesk'
  | 'reports_ai'
  | 'workspace_profile'
  | 'rbac_security'
  | 'subscription_billing'
  | 'audit_log'
  | 'compliance_center'
  | 'system_settings';

export type StorefrontListingStatus =
  | 'Published'
  | 'Featured'
  | 'Promo Active'
  | 'Low Stock'
  | 'Out of Stock'
  | 'Hidden / Draft';

export type OnlineOrderStatus =
  | 'Pending Confirmation'
  | 'Confirmed'
  | 'Packed'
  | 'Shipped / Dispatched'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled / Returned';

export type OnlinePaymentMethodSim =
  | 'Invoice Net-15 (B2B)'
  | 'Bank Transfer / NEFT Sim'
  | 'Pay on Delivery (COD)'
  | 'Corporate Account Credit';

export type OnlinePaymentSettlementStatus =
  | 'Pending Settlement'
  | 'Settled & Reconciled'
  | 'Refunded / Voided';

export type ShippingDeliveryMode =
  | 'Standard Courier (3-5 Days)'
  | 'Express Air / Priority (24-48h)'
  | 'Hyperlocal / Same-Day Dispatch'
  | 'Store / Plant Pickup'
  | 'Digital / Cloud Provisioning';

export interface StorefrontListingStructuredPayload {
  linkedProductRecordId: string;
  linkedProductCode: string;
  linkedProductTitle: string;
  storefrontCategory: string;
  basePrice: number;
  discountPct: number;
  discountCode: string;
  finalStorefrontPrice: number;
  taxRatePct: number;
  availableStock: number;
  minOrderQty: number;
  shippingMode: ShippingDeliveryMode;
  estimatedDeliveryDays: number;
  isFeatured: boolean;
  shortHighlight: string;
  merchandisingNotes: string;
}

export interface OnlineOrderLineItem {
  productRecordId: string;
  productCode: string;
  productTitle: string;
  category: string;
  qty: number;
  unitPrice: number;
  discountPct: number;
  lineSubtotal: number;
}

export interface OnlineOrderStructuredPayload {
  customerRecordId: string;
  customerCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCityPin: string;
  deliveryMode: ShippingDeliveryMode;
  carrierName: string;
  trackingNumber: string;
  estimatedDeliveryDateIso: string;
  deliveredAtIso: string;
  paymentMethodSim: OnlinePaymentMethodSim;
  paymentSettlementStatus: OnlinePaymentSettlementStatus;
  promoCodeApplied: string;
  subtotalBeforeDiscount: number;
  discountAmount: number;
  shippingFee: number;
  taxableAmount: number;
  taxAmount: number;
  grandTotal: number;
  items: OnlineOrderLineItem[];
  linkedSalesOrderCode: string;
  linkedInvoiceCode: string;
  linkedJournalCode: string;
  stockReservedOrDeducted: boolean;
  orderNotes: string;
}

export type CompanyAssetLifecycleStatus =
  | 'Available'
  | 'Assigned / In Use'
  | 'Under Maintenance'
  | 'Standby / Spare'
  | 'Retired / Disposed';

export type AssetWarrantyStatus =
  | 'Active Warranty'
  | 'Expiring Soon (<60d)'
  | 'Expired'
  | 'AMC Covered';

export type AssetMaintenanceStatus =
  | 'Operational / Healthy'
  | 'Inspection Due'
  | 'In Repair / Service'
  | 'Calibration Verified';

export type DepreciationMethod = 'Straight-Line (SLM)' | 'Written Down Value (WDV)';

export interface AssetAssignmentLogEntry {
  logId: string;
  action: 'Assigned' | 'Returned' | 'Transferred';
  employeeName: string;
  employeeEmail: string;
  location: string;
  dateIso: string;
  conditionNote: string;
}

export interface CompanyAssetStructuredPayload {
  assetTagCode: string;
  serialNumber: string;
  assetCategory: string;
  purchaseDateIso: string;
  purchaseValue: number;
  salvageValue: number;
  usefulLifeYears: number;
  depreciationMethod: DepreciationMethod;
  annualDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  locationFacility: string;
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  assignedEmployeeEmail: string;
  assignedDateIso: string;
  vendorName: string;
  vendorCode: string;
  purchaseOrderCode: string;
  warrantyExpiryDateIso: string;
  warrantyStatus: AssetWarrantyStatus;
  maintenanceStatus: AssetMaintenanceStatus;
  lastMaintenanceDateIso: string;
  nextMaintenanceDueIso: string;
  documentVaultCode: string;
  depreciationJournalCode: string;
  assignmentHistory: AssetAssignmentLogEntry[];
  specifications: string;
}

export type AssetMaintenanceType =
  | 'Preventive Maintenance'
  | 'Breakdown / Repair'
  | 'Warranty Claim Service'
  | 'ISO Calibration / Safety Audit'
  | 'Upgrade / Overhaul';

export type AssetMaintenanceRecordStatus =
  | 'Scheduled'
  | 'In Progress'
  | 'Completed'
  | 'Overdue'
  | 'Cancelled';

export interface AssetMaintenanceStructuredPayload {
  assetRecordId: string;
  assetCode: string;
  assetTitle: string;
  assetCategory: string;
  maintenanceType: AssetMaintenanceType;
  scheduledDateIso: string;
  completedDateIso: string;
  nextReminderDateIso: string;
  vendorOrTechnician: string;
  vendorCode: string;
  assignedOwnerName: string;
  serviceCost: number;
  taxAmount: number;
  coveredUnderWarranty: boolean;
  linkedExpenseCode: string;
  linkedDocumentCode: string;
  workPerformedNotes: string;
}

export type CampaignType =
  | 'Email & Newsletter'
  | 'Outbound / Account-Based'
  | 'Event / Webinar / Trunk Show'
  | 'Seasonal / Promotional Offer'
  | 'Referral & Loyalty'
  | 'Content / Product Launch'
  | 'Partner / Co-Marketing';

export type CampaignObjective =
  | 'Lead Generation'
  | 'Pipeline & Opportunity Acceleration'
  | 'Customer Acquisition'
  | 'Customer Retention & Upsell'
  | 'Event / Showroom Attendance'
  | 'Brand & Product Launch';

export type CampaignStatus =
  | 'Draft'
  | 'Planned'
  | 'Active'
  | 'Paused'
  | 'Completed'
  | 'Archived';

export type CampaignActivityChannel =
  | 'Email Outreach'
  | 'Direct Message / SMS Sim'
  | 'Outbound Call'
  | 'Follow-Up Touchpoint'
  | 'Event Invitation';

export type CampaignActivityStatus =
  | 'Queued'
  | 'Sent / Contacted'
  | 'Opened / Engaged'
  | 'Responded'
  | 'Converted'
  | 'Skipped';

export type AudienceSegmentFilterType =
  | 'All CRM Contacts'
  | 'Active Customers'
  | 'VIP & High-Value'
  | 'Open CRM Leads'
  | 'Industry / Vertical Match'
  | 'Custom CRM Selection';

export interface CampaignStructuredPayload {
  campaignType: CampaignType;
  objective: CampaignObjective;
  audienceSegmentId: string;
  audienceSegmentCode: string;
  audienceSegmentName: string;
  targetSegmentCriteria: string;
  startDateIso: string;
  endDateIso: string;
  ownerName: string;
  ownerEmail: string;
  budgetAmount: number;
  actualSpend: number;
  targetLeads: number;
  leadsGenerated: number;
  conversionsCount: number;
  customersAcquired: number;
  opportunitiesCount: number;
  attributedRevenue: number;
  roiPct: number;
  linkedLeadCodes: string[];
  linkedCustomerCodes: string[];
  linkedOpportunityCodes: string[];
  linkedCalendarCodes: string[];
  keyMessage: string;
  notes: string;
}

export interface CampaignAudienceStructuredPayload {
  segmentFilterType: AudienceSegmentFilterType;
  minLifetimeValue: number;
  includedStatuses: string[];
  matchedCustomerCodes: string[];
  matchedLeadCodes: string[];
  estimatedReach: number;
  ownerName: string;
  description: string;
}

export interface CampaignActivityStructuredPayload {
  campaignRecordId: string;
  campaignCode: string;
  campaignName: string;
  channel: CampaignActivityChannel;
  audienceSegmentCode: string;
  recipientType: 'Customer' | 'Lead' | 'Segment Batch';
  recipientRecordId: string;
  recipientCode: string;
  recipientName: string;
  recipientEmail: string;
  assignedOwner: string;
  scheduledDateIso: string;
  executedAtIso: string;
  subjectOrHook: string;
  messageSummary: string;
  outcomeNotes: string;
  generatedLeadCode: string;
  generatedOpportunityCode: string;
  syncedCalendarActivityCode: string;
}

export type CalendarEventType =
  | 'Meeting'
  | 'Call'
  | 'Demo / Presentation'
  | 'Site Visit / Inspection'
  | 'Internal Sync'
  | 'Milestone Review'
  | 'Deadline'
  | 'Reminder';

export type BusinessActivityType =
  | 'Call'
  | 'Meeting'
  | 'Follow-Up'
  | 'Task'
  | 'Reminder'
  | 'Site / Floor Check'
  | 'SLA Check-In';

export type ActivityLinkedModule =
  | 'crm'
  | 'marketing_campaigns'
  | 'ecommerce_orders'
  | 'sales_pos'
  | 'hr_projects'
  | 'documents_helpdesk'
  | 'inventory'
  | 'manufacturing'
  | 'assets_equipment'
  | 'general';

export type CalendarEventStatus =
  | 'Scheduled'
  | 'In Progress'
  | 'Completed'
  | 'Rescheduled'
  | 'Cancelled';

export type BusinessActivityStatus =
  | 'Planned'
  | 'In Progress'
  | 'Completed'
  | 'Overdue'
  | 'Deferred'
  | 'Cancelled';

export type CalendarViewMode = 'day' | 'week' | 'month';

export type CalendarScopeMode = 'team' | 'personal';

export interface CalendarEventStructuredPayload {
  eventType: CalendarEventType;
  dateIso: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  locationOrLink: string;
  attendees: string[];
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  assignedEmployeeEmail: string;
  customerRecordId: string;
  customerCode: string;
  customerName: string;
  contactEmail: string;
  projectRecordId: string;
  projectCode: string;
  projectTitle: string;
  linkedModule: ActivityLinkedModule;
  linkedRecordId: string;
  linkedRecordCode: string;
  reminderMinutesBefore: number;
  reminderNotified: boolean;
  notes: string;
  outcomeSummary: string;
}

export interface BusinessActivityStructuredPayload {
  activityType: BusinessActivityType;
  dueDateIso: string;
  dueTime: string;
  durationMinutes: number;
  locationOrLink: string;
  attendees: string[];
  assignedEmployeeName: string;
  assignedEmployeeEmail: string;
  customerCode: string;
  customerName: string;
  contactEmail: string;
  projectCode: string;
  projectTitle: string;
  salesCode: string;
  ticketCode: string;
  linkedModule: ActivityLinkedModule;
  linkedRecordId: string;
  linkedRecordCode: string;
  linkedRecordTitle: string;
  reminderMinutesBefore: number;
  reminderNotified: boolean;
  notes: string;
  outcomeLog: string;
  completedAtIso: string;
}

export type ProductionOrderStatus =
  | 'Draft'
  | 'Planned'
  | 'In Progress'
  | 'Quality Check'
  | 'Completed'
  | 'Cancelled';

export type WorkOrderStatus =
  | 'Queued'
  | 'In Progress'
  | 'Quality Check'
  | 'Completed'
  | 'On Hold'
  | 'Cancelled';

export interface BomRawMaterialLine {
  materialRecordId: string;
  materialCode: string;
  materialTitle: string;
  qtyPerUnit: number;
  unit: string;
  wastagePct: number;
  unitCost: number;
}

export interface BomStructuredPayload {
  finishedProductId: string;
  finishedProductCode: string;
  finishedProductTitle: string;
  outputUnit: string;
  baseOutputQty: number;
  laborCostPerUnit: number;
  overheadCostPerUnit: number;
  defaultWorkCenter: string;
  routingSummary: string;
  materials: BomRawMaterialLine[];
}

export interface ConsumedMaterialLedgerItem {
  materialRecordId: string;
  materialCode: string;
  materialTitle: string;
  unit: string;
  plannedQtyWithWastage: number;
  consumedQty: number;
  unitCost: number;
  totalCost: number;
}

export interface ProductionOrderStructuredPayload {
  bomRecordId: string;
  bomCode: string;
  bomTitle: string;
  finishedProductId: string;
  finishedProductCode: string;
  finishedProductTitle: string;
  outputUnit: string;
  plannedQty: number;
  consumedQty: number;
  outputQty: number;
  scrapQty: number;
  workCenter: string;
  assignedOperator: string;
  assignedOperatorEmail: string;
  plannedStartDate: string;
  targetEndDate: string;
  completedDate: string;
  standardMaterialCost: number;
  standardLaborOverheadCost: number;
  standardTotalCost: number;
  actualMaterialCost: number;
  actualLaborOverheadCost: number;
  actualTotalCost: number;
  costVariance: number;
  materialsReservedOrConsumed: boolean;
  finishedGoodsCredited: boolean;
  consumedManifest: ConsumedMaterialLedgerItem[];
  remarks: string;
}

export interface WorkOrderStructuredPayload {
  productionOrderId: string;
  productionOrderCode: string;
  bomCode: string;
  finishedProductCode: string;
  operationStep: string;
  sequenceNumber: number;
  workCenter: string;
  assignedOperator: string;
  plannedQty: number;
  consumedQty: number;
  outputQty: number;
  plannedHours: number;
  actualHours: number;
  scheduledDate: string;
  completedDate: string;
  instructions: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  activeWorkspaceId: string;
  firstTrialStartsAtMs?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SubscriptionPlanId =
  | 'trial_20'
  | 'nexvora_starter_monthly'
  | 'nexvora_starter_semi_annual'
  | 'nexvora_starter_annual'
  | 'nexvora_growth_monthly'
  | 'nexvora_growth_semi_annual'
  | 'nexvora_growth_annual'
  | 'nexvora_enterprise_monthly'
  | 'nexvora_enterprise_semi_annual'
  | 'nexvora_enterprise_annual'
  | 'yuktara_monthly_389'
  | 'yuktara_semi_annual_2289'
  | 'yuktara_annual_4489'
  | 'yuktara_monthly_289'
  | 'yuktara_semi_annual_1489'
  | 'yuktara_annual_2889'
  | 'yuktara_standard_289';

export type BillingPeriod = 'trial' | 'monthly' | 'semi_annual' | 'annual';

export interface Workspace {
  workspaceId: string;
  ownerId: string;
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
  subscriptionStatus: SubscriptionStatus;
  planId: SubscriptionPlanId;
  monthlyPriceInr: number;
  totalPriceInr?: number;
  billingPeriod?: BillingPeriod;
  trialDays: number;
  trialStartsAtMs: number;
  trialEndsAtMs: number;
  currentPeriodEndsAtMs: number;
  readOnlyMode: boolean;
  parentWorkspaceId?: string;
  unitType?: 'headquarters' | 'branch' | 'outlet' | 'warehouse' | 'department';
  locationCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkspaceMember {
  memberId: string;
  workspaceId: string;
  ownerId: string;
  userId: string;
  displayName: string;
  email: string;
  role: WorkspaceRole;
  department: string;
  status: MemberStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionLedger {
  billingId: string;
  workspaceId: string;
  ownerId: string;
  planId: SubscriptionPlanId;
  planName: string;
  monthlyPriceInr: number;
  totalPriceInr?: number;
  billingPeriod?: BillingPeriod;
  currency: 'INR';
  trialDays: number;
  status: SubscriptionStatus;
  trialStartsAtMs: number;
  trialEndsAtMs: number;
  currentPeriodStartsAtMs: number;
  currentPeriodEndsAtMs: number;
  readOnlyEnforced: boolean;
  billingEmail: string;
  gstNumber: string;
  lastStateChangeNote: string;
  lastPaymentReference?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  logId: string;
  workspaceId: string;
  ownerId: string;
  actorId: string;
  actorName: string;
  actorRole: WorkspaceRole;
  category: AuditCategory;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  severity: AuditSeverity;
  createdAt?: unknown;
}

export interface WorkspaceRecord {
  recordId: string;
  workspaceId: string;
  ownerId: string;
  module: RecordModuleType;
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TenantSecurityContext {
  workspaceId: string;
  ownerId: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: WorkspaceRole;
  subscriptionStatus: SubscriptionStatus;
  isReadOnly: boolean;
}

export interface ServerBoundaryStatus {
  environment: string;
  secretIsolation: string;
  clientExposedPrivateKeys: number;
  integrations: {
    firebaseAuthAndFirestore: string;
    geminiServerAi?: string;
    billingMode: string;
  };
  aiProvider?: {
    provider: string;
    sdk: string;
    model: string;
    configured: boolean;
    keyStatus: string;
    secretIsolation: string;
    clientExposedPrivateKeys: number;
    proxyEndpoint: string;
  };
  subscriptionModel: {
    planId: string;
    planName: string;
    monthlyPriceInr: number;
    currency: string;
    trialDays: number;
    supportedStates: SubscriptionStatus[];
    billingAccessPolicy: string;
    expiredBehavior: string;
  };
}

// ============================================================================
// Phase 5: Autopilot Action Execution & Governance
// ============================================================================

export type AutopilotActionType =
  | 'read_only_analysis' // Pure analysis, no side effects
  | 'reversible_internal' // Internal data changes (e.g., re-categorization, notes)
  | 'sensitive_external'; // External side effects or critical data changes (e.g., payments, deletions)

export type AutopilotActionStatus =
  | 'Pending'
  | 'Needs Approval'
  | 'Approved'
  | 'Rejected'
  | 'Running'
  | 'Completed'
  | 'Failed'
  | 'Cancelled';

export interface AutopilotAction {
  actionId: string;
  workspaceId: string;
  proposalId: string; // Linked improvement proposal
  type: AutopilotActionType;
  status: AutopilotActionStatus;
  targetModule: RecordModuleType;
  targetRecordId?: string;
  actionKey: string; // e.g. 'settle_invoice', 'reorder_stock'
  payload: Record<string, any>;
  evidence: string; // Why this action is being taken
  verificationCriteria: {
    module: RecordModuleType;
    recordId: string;
    field: string;
    expectedValue: any;
  };
  retryCount: number;
  maxRetries: number;
  errorMessage?: string;
  approvedBy?: string; // UID of the owner/admin who approved
  approvedAt?: string;
  executedAt?: string;
  completedAt?: string;
  auditTrail: ActionExecutionRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ActionExecutionRecord {
  timestamp: string;
  status: AutopilotActionStatus;
  message: string;
  actor: 'system' | 'owner' | 'admin';
  evidenceSnapshot?: any;
}
// ============================================================================
// Phase 6: Agentic Business Intelligence (BI)
// ============================================================================

export type InsightSeverity = 'low' | 'medium' | 'high' | 'critical';

export type InsightCategory =
  | 'revenue'
  | 'expense'
  | 'inventory'
  | 'cashflow'
  | 'efficiency'
  | 'risk';

export interface TrendMetric {
  label: string;
  currentValue: number;
  previousValue: number;
  changePct: number;
  trend: 'up' | 'down' | 'neutral';
  isPositive: boolean;
  unit: string;
}

export interface BusinessIntelligenceInsight {
  insightId: string;
  workspaceId: string;
  category: InsightCategory;
  severity: InsightSeverity;
  title: string;
  summary: string;
  evidence: string;
  impactScore: number; // 0-100
  confidenceScore: number; // 0-100
  recommendedActionKey?: string; // Links to AutopilotAction if relevant
  linkedProposalId?: string;
  dataPoints: {
    label: string;
    value: number;
    dateIso: string;
  }[];
  detectedAt: string;
  dismissedAt?: string;
  convertedToActionAt?: string;
}
// ============================================================================
// Phase 7: Business Forecasting & Scenario Analysis
// ============================================================================

export type ForecastScenario = 'downside' | 'expected' | 'upside';

export interface ScenarioAssumption {
  label: string;
  impactPct: number;
  reason: string;
}

export interface BusinessForecast {
  workspaceId: string;
  periodLabel: string;
  scenario: ForecastScenario;
  forecastedRevenue: number;
  forecastedExpenses: number;
  forecastedCashFlow: number;
  confidenceScore: number;
  assumptions: ScenarioAssumption[];
  calculationBasis: string;
  historicalPeriodMonths: number;
  dataQuality: 'high' | 'medium' | 'low' | 'insufficient';
  limitations: string[];
}

export interface ExpensePatternAlert {
  category: string;
  amount: number;
  deviationPct: number;
  message: string;
}

export interface CashFlowRisk {
  riskId: string;
  workspaceId: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  reason: string;
  estimatedShortfall: number;
  projectedDateIso: string;
  missingDataFlags: string[];
}

export interface InventoryDepletionForecast {
  workspaceId: string;
  productRecordId: string;
  productCode: string;
  productTitle: string;
  currentStock: number;
  avgDailySales: number;
  estimatedDaysRemaining: number;
  projectedStockoutDateIso: string;
  recommendedReorderDateIso: string;
  confidence: number;
}

export type PayrollStatus = 'Calculated' | 'Approved' | 'Paid' | 'Cancelled';

export interface PayrollAuditEntry {
  action: 'calculated' | 'approved' | 'paid' | 'cancelled' | 'adjusted';
  actorName: string;
  actorEmail: string;
  timestampIso: string;
  notes?: string;
}

export interface PayrollSlipStructuredPayload {
  employeeRecordId: string;
  employeeCode: string;
  employeeTitle: string;
  department: string;
  payPeriod: string; // YYYY-MM
  workingDaysInPeriod: number;
  daysPresent: number;
  overtimeHours: number;
  baseSalary: number;
  proratedBaseSalary: number;
  allowances: number;
  overtimePay: number;
  statutoryDeductions: number;
  otherDeductions: number;
  grossEarnedSalary: number;
  netPayableSalary: number;
  amountPaid: number;
  amountOutstanding: number;
  status: PayrollStatus;
  approvedBy?: string;
  approvedAtIso?: string;
  paymentDateIso?: string;
  paymentMethod?: string;
  linkedJournalCode?: string;
  isAttendanceLinked: boolean;
  salaryProtectedNotice?: string;
  auditTrail: PayrollAuditEntry[];
}

export type TaskReviewStatus = 'Pending Review' | 'Approved' | 'Changes Requested';

export interface TaskExecutionDetails {
  assigneeName: string;
  assigneeEmail: string;
  assignedBy: string;
  dueDateIso: string;
  completionEvidence?: string;
  completedAtIso?: string;
  reviewStatus?: TaskReviewStatus;
  reviewedBy?: string;
  reviewedAtIso?: string;
  reviewNotes?: string;
}

export type { AiCreationProposal } from '../services/aiActionService.ts';



