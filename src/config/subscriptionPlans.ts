/**
 * NEXVORA Commercial Subscription Plans & Anchor Pricing Configuration
 *
 * Central source of truth for NEXVORA subscription tiers (Starter, Growth, Enterprise),
 * 1-Month, 6-Month, and 12-Month billing cycles, anchor savings tags, and 20-Day Enterprise Free Trial.
 */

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
  // Backward-compatible legacy aliases
  | 'yuktara_monthly_389'
  | 'yuktara_semi_annual_2289'
  | 'yuktara_annual_4489'
  | 'yuktara_monthly_289'
  | 'yuktara_semi_annual_1489'
  | 'yuktara_annual_2889'
  | 'yuktara_standard_289';

export type BillingPeriod = 'trial' | 'monthly' | 'semi_annual' | 'annual';
export type PaidBillingCycle = 'monthly' | 'semi_annual' | 'annual';
export type PlanTier = 'trial' | 'starter' | 'growth' | 'enterprise';

export interface SubscriptionPlanDefinition {
  id: SubscriptionPlanId;
  tier: PlanTier;
  name: string;
  targetAudience: string;
  badge?: string;
  highlightLabel?: string;
  billingPeriod: BillingPeriod;
  durationLabel: string;
  durationDays: number;
  durationMonths: number;
  totalPriceInr: number;
  compareAtPriceInr?: number;
  effectiveMonthlyInr: number;
  currency: 'INR';
  savingsBadge?: string;
  savingsLabel?: string;
  savingsInr: number;
  savingsPercent: number;
  popular?: boolean;
  maxBusinesses: number;
  maxUsersLabel: string;
  aiQueriesQuota: string;
  gstInvoicingIncluded: boolean;
  aiAgentLevel: 'none' | 'basic' | 'custom_autopilot';
  summary: string;
  features: string[];
  excludedFeatures?: string[];
  renewalDisclosure: string;
}

export const TRIAL_DURATION_DAYS = 20;
export const TRIAL_DURATION_MS = TRIAL_DURATION_DAYS * 86_400_000;
export const BASE_MONTHLY_PRICE_INR = 389;

export const V1_SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, SubscriptionPlanDefinition> = {
  trial_20: {
    id: 'trial_20',
    tier: 'trial',
    name: '20-Day Enterprise Free Trial',
    targetAudience: 'Full Enterprise Experience Unlocked',
    badge: 'Full Enterprise Access',
    highlightLabel: '20 Days Free · ₹0 Upfront',
    billingPeriod: 'trial',
    durationLabel: '20 Days Full Enterprise Trial',
    durationDays: 20,
    durationMonths: 0,
    totalPriceInr: 0,
    compareAtPriceInr: 1999,
    effectiveMonthlyInr: 0,
    currency: 'INR',
    savingsBadge: 'Enterprise Value (₹1,999/mo) Free for 20 Days',
    savingsInr: 1999,
    savingsPercent: 100,
    maxBusinesses: 10,
    maxUsersLabel: 'Unlimited Users & Roles',
    aiQueriesQuota: 'Unlimited AI Queries',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'custom_autopilot',
    summary:
      'Start with 20 days of unrestricted access to every NEXVORA Enterprise feature—zero credit card required.',
    features: [
      'Full Access to Enterprise Tier Features for 20 Days',
      'Unlimited Users & Roles (5-tier RBAC)',
      'Custom AI Agent & Autopilot Radar',
      'API & Webhook Access',
      'Dedicated Support Manager',
      'Unlimited AI Queries & GST Invoicing',
    ],
    renewalDisclosure:
      'No payment required to start. Full Enterprise access runs for 20 days before transitioning safely.',
  },

  // ===========================================================================
  // TIER 1: STARTER — Small shops, solo founders
  // ===========================================================================
  nexvora_starter_monthly: {
    id: 'nexvora_starter_monthly',
    tier: 'starter',
    name: 'NEXVORA Starter',
    targetAudience: 'Small shops, solo founders',
    billingPeriod: 'monthly',
    durationLabel: '1 Month',
    durationDays: 30,
    durationMonths: 1,
    totalPriceInr: 389,
    effectiveMonthlyInr: 389,
    currency: 'INR',
    savingsLabel: '1-Month Flexible Billing',
    savingsInr: 0,
    savingsPercent: 0,
    maxBusinesses: 1,
    maxUsersLabel: '1 User',
    aiQueriesQuota: '50 AI queries/month',
    gstInvoicingIncluded: false,
    aiAgentLevel: 'none',
    summary: 'Core billing and compact inventory ledger built for solo founders and small retail shops.',
    features: [
      'Basic Billing',
      'Inventory (max 500 items)',
      '1 User',
      'Basic Reports',
      '50 AI queries/month',
    ],
    excludedFeatures: ['No GST Invoicing', 'No AI Agent'],
    renewalDisclosure: 'Billed ₹389 every 1 month (30 days). Includes 20-day Enterprise Free Trial.',
  },

  nexvora_starter_semi_annual: {
    id: 'nexvora_starter_semi_annual',
    tier: 'starter',
    name: 'NEXVORA Starter',
    targetAudience: 'Small shops, solo founders',
    billingPeriod: 'semi_annual',
    durationLabel: '6 Months',
    durationDays: 180,
    durationMonths: 6,
    totalPriceInr: 1989,
    compareAtPriceInr: 2334,
    effectiveMonthlyInr: 331.5,
    currency: 'INR',
    savingsBadge: 'Save ₹345',
    savingsLabel: 'Save ₹345 vs 1-month billing',
    savingsInr: 345,
    savingsPercent: 15,
    maxBusinesses: 1,
    maxUsersLabel: '1 User',
    aiQueriesQuota: '50 AI queries/month',
    gstInvoicingIncluded: false,
    aiAgentLevel: 'none',
    summary: 'Core billing and compact inventory ledger with 6-month multi-cycle savings.',
    features: [
      'Basic Billing',
      'Inventory (max 500 items)',
      '1 User',
      'Basic Reports',
      '50 AI queries/month',
    ],
    excludedFeatures: ['No GST Invoicing', 'No AI Agent'],
    renewalDisclosure: 'Billed ₹1,989 every 6 months (Save ₹345). Effective ₹331.50/month.',
  },

  nexvora_starter_annual: {
    id: 'nexvora_starter_annual',
    tier: 'starter',
    name: 'NEXVORA Starter',
    targetAudience: 'Small shops, solo founders',
    billingPeriod: 'annual',
    durationLabel: '12 Months',
    durationDays: 365,
    durationMonths: 12,
    totalPriceInr: 3890,
    compareAtPriceInr: 4668,
    effectiveMonthlyInr: 324.17,
    currency: 'INR',
    savingsBadge: 'Save ₹778',
    savingsLabel: 'Save ₹778 vs 1-month billing',
    savingsInr: 778,
    savingsPercent: 17,
    maxBusinesses: 1,
    maxUsersLabel: '1 User',
    aiQueriesQuota: '50 AI queries/month',
    gstInvoicingIncluded: false,
    aiAgentLevel: 'none',
    summary: 'Annual Starter coverage for solo founders locking in predictable flat-rate billing.',
    features: [
      'Basic Billing',
      'Inventory (max 500 items)',
      '1 User',
      'Basic Reports',
      '50 AI queries/month',
    ],
    excludedFeatures: ['No GST Invoicing', 'No AI Agent'],
    renewalDisclosure: 'Billed ₹3,890 every 12 months (Save ₹778). Effective ₹324.17/month.',
  },

  // ===========================================================================
  // TIER 2: GROWTH — Medium businesses, distributors
  // ===========================================================================
  nexvora_growth_monthly: {
    id: 'nexvora_growth_monthly',
    tier: 'growth',
    name: 'NEXVORA Growth',
    targetAudience: 'Medium businesses, distributors',
    billingPeriod: 'monthly',
    durationLabel: '1 Month',
    durationDays: 30,
    durationMonths: 1,
    totalPriceInr: 899,
    effectiveMonthlyInr: 899,
    currency: 'INR',
    savingsLabel: '1-Month Flexible Billing',
    savingsInr: 0,
    savingsPercent: 0,
    maxBusinesses: 3,
    maxUsersLabel: '3 Users',
    aiQueriesQuota: '500 AI queries/month',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'basic',
    summary: 'GST-ready operational stack with unlimited inventory and guided Business Growth Advisor AI.',
    features: [
      'Unlimited Inventory',
      '3 Users',
      'Advanced Reports',
      'GST Invoicing',
      '500 AI queries/month',
      'Basic AI Agent (Business Growth Advisor)',
    ],
    renewalDisclosure: 'Billed ₹899 every 1 month (30 days). Includes 20-day Enterprise Free Trial.',
  },

  nexvora_growth_semi_annual: {
    id: 'nexvora_growth_semi_annual',
    tier: 'growth',
    name: 'NEXVORA Growth',
    targetAudience: 'Medium businesses, distributors',
    billingPeriod: 'semi_annual',
    durationLabel: '6 Months',
    durationDays: 180,
    durationMonths: 6,
    totalPriceInr: 4899,
    compareAtPriceInr: 5394,
    effectiveMonthlyInr: 816.5,
    currency: 'INR',
    savingsBadge: 'Save ₹495',
    savingsLabel: 'Save ₹495 vs 1-month billing',
    savingsInr: 495,
    savingsPercent: 9,
    maxBusinesses: 3,
    maxUsersLabel: '3 Users',
    aiQueriesQuota: '500 AI queries/month',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'basic',
    summary: 'GST invoicing, unlimited inventory, and Growth Advisor AI with 6-month multi-cycle savings.',
    features: [
      'Unlimited Inventory',
      '3 Users',
      'Advanced Reports',
      'GST Invoicing',
      '500 AI queries/month',
      'Basic AI Agent (Business Growth Advisor)',
    ],
    renewalDisclosure: 'Billed ₹4,899 every 6 months (Save ₹495). Effective ₹816.50/month.',
  },

  nexvora_growth_annual: {
    id: 'nexvora_growth_annual',
    tier: 'growth',
    name: 'NEXVORA Growth',
    targetAudience: 'Medium businesses, distributors',
    billingPeriod: 'annual',
    durationLabel: '12 Months',
    durationDays: 365,
    durationMonths: 12,
    totalPriceInr: 8990,
    compareAtPriceInr: 10788,
    effectiveMonthlyInr: 749.17,
    currency: 'INR',
    savingsBadge: 'Save ₹1,798',
    savingsLabel: 'Save ₹1,798 vs 1-month billing',
    savingsInr: 1798,
    savingsPercent: 17,
    maxBusinesses: 3,
    maxUsersLabel: '3 Users',
    aiQueriesQuota: '500 AI queries/month',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'basic',
    summary: 'Annual Growth deployment for distributors and multi-branch teams scaling operations.',
    features: [
      'Unlimited Inventory',
      '3 Users',
      'Advanced Reports',
      'GST Invoicing',
      '500 AI queries/month',
      'Basic AI Agent (Business Growth Advisor)',
    ],
    renewalDisclosure: 'Billed ₹8,990 every 12 months (Save ₹1,798). Effective ₹749.17/month.',
  },

  // ===========================================================================
  // TIER 3: ENTERPRISE — Large businesses, factories (MOST POPULAR / BEST VALUE ANCHOR)
  // ===========================================================================
  nexvora_enterprise_monthly: {
    id: 'nexvora_enterprise_monthly',
    tier: 'enterprise',
    name: 'NEXVORA Enterprise',
    targetAudience: 'Large businesses, factories',
    badge: 'Most Popular',
    highlightLabel: 'Most Popular · Best Value',
    popular: true,
    billingPeriod: 'monthly',
    durationLabel: '1 Month',
    durationDays: 30,
    durationMonths: 1,
    totalPriceInr: 1999,
    effectiveMonthlyInr: 1999,
    currency: 'INR',
    savingsLabel: '1-Month Enterprise Full Scale',
    savingsInr: 0,
    savingsPercent: 0,
    maxBusinesses: 10,
    maxUsersLabel: 'Unlimited Users & Roles',
    aiQueriesQuota: 'Unlimited AI Queries',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'custom_autopilot',
    summary:
      'Complete autonomous ERP command center with Custom AI Agent, Autopilot Radar, APIs, and dedicated support.',
    features: [
      'Unlimited Users & Roles',
      'Custom AI Agent & Autopilot Radar',
      'API & Webhook Access',
      'Dedicated Support Manager',
      'Unlimited AI Queries',
      'GST Invoicing & Unlimited Inventory Included',
    ],
    renewalDisclosure: 'Billed ₹1,999 every 1 month (30 days). Full Enterprise power unlocked.',
  },

  nexvora_enterprise_semi_annual: {
    id: 'nexvora_enterprise_semi_annual',
    tier: 'enterprise',
    name: 'NEXVORA Enterprise',
    targetAudience: 'Large businesses, factories',
    badge: 'Most Popular · Best Value',
    highlightLabel: 'Most Popular · Best Value',
    popular: true,
    billingPeriod: 'semi_annual',
    durationLabel: '6 Months',
    durationDays: 180,
    durationMonths: 6,
    totalPriceInr: 9989,
    compareAtPriceInr: 10994,
    effectiveMonthlyInr: 1664.83,
    currency: 'INR',
    savingsBadge: 'Save ₹1,005',
    savingsLabel: 'Save ₹1,005 on 6-month Enterprise plan',
    savingsInr: 1005,
    savingsPercent: 9,
    maxBusinesses: 10,
    maxUsersLabel: 'Unlimited Users & Roles',
    aiQueriesQuota: 'Unlimited AI Queries',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'custom_autopilot',
    summary:
      'High-value 6-month Enterprise lock-in with Autopilot Radar, APIs, unlimited team seats, and dedicated support.',
    features: [
      'Unlimited Users & Roles',
      'Custom AI Agent & Autopilot Radar',
      'API & Webhook Access',
      'Dedicated Support Manager',
      'Unlimited AI Queries',
      'GST Invoicing & Unlimited Inventory Included',
    ],
    renewalDisclosure: 'Billed ₹9,989 every 6 months (Save ₹1,005). Effective ₹1,664.83/month.',
  },

  nexvora_enterprise_annual: {
    id: 'nexvora_enterprise_annual',
    tier: 'enterprise',
    name: 'NEXVORA Enterprise',
    targetAudience: 'Large businesses, factories',
    badge: 'Best Value · Save ₹3,999',
    highlightLabel: 'Most Popular · Best Value',
    popular: true,
    billingPeriod: 'annual',
    durationLabel: '12 Months',
    durationDays: 365,
    durationMonths: 12,
    totalPriceInr: 19989,
    compareAtPriceInr: 23988,
    effectiveMonthlyInr: 1665.75,
    currency: 'INR',
    savingsBadge: 'Save ₹3,999',
    savingsLabel: 'Save ₹3,999 on 12-month Enterprise plan',
    savingsInr: 3999,
    savingsPercent: 17,
    maxBusinesses: 10,
    maxUsersLabel: 'Unlimited Users & Roles',
    aiQueriesQuota: 'Unlimited AI Queries',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'custom_autopilot',
    summary:
      'Maximum ROI annual flagship for factories and large enterprises—full Autopilot Radar, custom AI, and priority SLA.',
    features: [
      'Unlimited Users & Roles',
      'Custom AI Agent & Autopilot Radar',
      'API & Webhook Access',
      'Dedicated Support Manager',
      'Unlimited AI Queries',
      'GST Invoicing & Unlimited Inventory Included',
    ],
    renewalDisclosure: 'Billed ₹19,989 every 12 months (Save ₹3,999). Effective ₹1,665.75/month.',
  },

  // ===========================================================================
  // Backward-compatibility legacy plan aliases (preserve maxBusinesses limits)
  // ===========================================================================
  yuktara_monthly_389: {
    id: 'yuktara_monthly_389',
    tier: 'starter',
    name: 'NEXVORA Starter',
    targetAudience: 'Small shops, solo founders',
    billingPeriod: 'monthly',
    durationLabel: '1 Month',
    durationDays: 30,
    durationMonths: 1,
    totalPriceInr: 389,
    effectiveMonthlyInr: 389,
    currency: 'INR',
    savingsInr: 0,
    savingsPercent: 0,
    maxBusinesses: 1,
    maxUsersLabel: '1 User',
    aiQueriesQuota: '50 AI queries/month',
    gstInvoicingIncluded: false,
    aiAgentLevel: 'none',
    summary: 'Basic billing and inventory management (max 500 items).',
    features: ['Basic Billing', 'Inventory (max 500 items)', '1 User', 'Basic Reports', '50 AI queries/month'],
    excludedFeatures: ['No GST Invoicing', 'No AI Agent'],
    renewalDisclosure: 'Mapped to NEXVORA Starter ₹389/month.',
  },
  yuktara_semi_annual_2289: {
    id: 'yuktara_semi_annual_2289',
    tier: 'growth',
    name: 'NEXVORA Growth',
    targetAudience: 'Medium businesses, distributors',
    billingPeriod: 'semi_annual',
    durationLabel: '6 Months',
    durationDays: 180,
    durationMonths: 6,
    totalPriceInr: 4899,
    compareAtPriceInr: 5394,
    effectiveMonthlyInr: 816.5,
    currency: 'INR',
    savingsBadge: 'Save ₹495',
    savingsInr: 495,
    savingsPercent: 9,
    maxBusinesses: 3,
    maxUsersLabel: '3 Users',
    aiQueriesQuota: '500 AI queries/month',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'basic',
    summary: 'Medium business operating plan.',
    features: ['Unlimited Inventory', '3 Users', 'Advanced Reports', 'GST Invoicing', '500 AI queries/month', 'Basic AI Agent (Business Growth Advisor)'],
    renewalDisclosure: 'Mapped to NEXVORA Growth ₹4,899/6 months (Save ₹495).',
  },
  yuktara_annual_4489: {
    id: 'yuktara_annual_4489',
    tier: 'enterprise',
    name: 'NEXVORA Enterprise',
    targetAudience: 'Large businesses, factories',
    badge: 'Most Popular · Best Value',
    popular: true,
    billingPeriod: 'annual',
    durationLabel: '12 Months',
    durationDays: 365,
    durationMonths: 12,
    totalPriceInr: 19989,
    compareAtPriceInr: 23988,
    effectiveMonthlyInr: 1665.75,
    currency: 'INR',
    savingsBadge: 'Save ₹3,999',
    savingsInr: 3999,
    savingsPercent: 17,
    maxBusinesses: 10,
    maxUsersLabel: 'Unlimited Users & Roles',
    aiQueriesQuota: 'Unlimited AI Queries',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'custom_autopilot',
    summary: 'Large business enterprise plan.',
    features: ['Unlimited Users & Roles', 'Custom AI Agent & Autopilot Radar', 'API & Webhook Access', 'Dedicated Support Manager', 'Unlimited AI Queries'],
    renewalDisclosure: 'Mapped to NEXVORA Enterprise ₹19,989/12 months (Save ₹3,999).',
  },
  yuktara_monthly_289: {
    id: 'yuktara_monthly_289',
    tier: 'starter',
    name: 'NEXVORA Starter',
    targetAudience: 'Small shops, solo founders',
    billingPeriod: 'monthly',
    durationLabel: '1 Month',
    durationDays: 30,
    durationMonths: 1,
    totalPriceInr: 389,
    effectiveMonthlyInr: 389,
    currency: 'INR',
    savingsInr: 0,
    savingsPercent: 0,
    maxBusinesses: 1,
    maxUsersLabel: '1 User',
    aiQueriesQuota: '50 AI queries/month',
    gstInvoicingIncluded: false,
    aiAgentLevel: 'none',
    summary: 'Small business plan.',
    features: ['Basic Billing', 'Inventory (max 500 items)', '1 User', 'Basic Reports', '50 AI queries/month'],
    excludedFeatures: ['No GST Invoicing', 'No AI Agent'],
    renewalDisclosure: 'Mapped to NEXVORA Starter ₹389/month.',
  },
  yuktara_semi_annual_1489: {
    id: 'yuktara_semi_annual_1489',
    tier: 'growth',
    name: 'NEXVORA Growth',
    targetAudience: 'Medium businesses, distributors',
    billingPeriod: 'semi_annual',
    durationLabel: '6 Months',
    durationDays: 180,
    durationMonths: 6,
    totalPriceInr: 4899,
    compareAtPriceInr: 5394,
    effectiveMonthlyInr: 816.5,
    currency: 'INR',
    savingsBadge: 'Save ₹495',
    savingsInr: 495,
    savingsPercent: 9,
    maxBusinesses: 3,
    maxUsersLabel: '3 Users',
    aiQueriesQuota: '500 AI queries/month',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'basic',
    summary: 'Medium business plan.',
    features: ['Unlimited Inventory', '3 Users', 'Advanced Reports', 'GST Invoicing', '500 AI queries/month', 'Basic AI Agent (Business Growth Advisor)'],
    renewalDisclosure: 'Mapped to NEXVORA Growth ₹4,899/6 months (Save ₹495).',
  },
  yuktara_annual_2889: {
    id: 'yuktara_annual_2889',
    tier: 'enterprise',
    name: 'NEXVORA Enterprise',
    targetAudience: 'Large businesses, factories',
    badge: 'Most Popular · Best Value',
    popular: true,
    billingPeriod: 'annual',
    durationLabel: '12 Months',
    durationDays: 365,
    durationMonths: 12,
    totalPriceInr: 19989,
    compareAtPriceInr: 23988,
    effectiveMonthlyInr: 1665.75,
    currency: 'INR',
    savingsBadge: 'Save ₹3,999',
    savingsInr: 3999,
    savingsPercent: 17,
    maxBusinesses: 10,
    maxUsersLabel: 'Unlimited Users & Roles',
    aiQueriesQuota: 'Unlimited AI Queries',
    gstInvoicingIncluded: true,
    aiAgentLevel: 'custom_autopilot',
    summary: 'Enterprise annual plan.',
    features: ['Unlimited Users & Roles', 'Custom AI Agent & Autopilot Radar', 'API & Webhook Access', 'Dedicated Support Manager', 'Unlimited AI Queries'],
    renewalDisclosure: 'Mapped to NEXVORA Enterprise ₹19,989/12 months (Save ₹3,999).',
  },
  yuktara_standard_289: {
    id: 'yuktara_standard_289',
    tier: 'starter',
    name: 'NEXVORA Starter',
    targetAudience: 'Small shops, solo founders',
    billingPeriod: 'monthly',
    durationLabel: '1 Month',
    durationDays: 30,
    durationMonths: 1,
    totalPriceInr: 389,
    effectiveMonthlyInr: 389,
    currency: 'INR',
    savingsInr: 0,
    savingsPercent: 0,
    maxBusinesses: 1,
    maxUsersLabel: '1 User',
    aiQueriesQuota: '50 AI queries/month',
    gstInvoicingIncluded: false,
    aiAgentLevel: 'none',
    summary: 'Standard starter plan.',
    features: ['Basic Billing', 'Inventory (max 500 items)', '1 User', 'Basic Reports', '50 AI queries/month'],
    excludedFeatures: ['No GST Invoicing', 'No AI Agent'],
    renewalDisclosure: 'Mapped to NEXVORA Starter ₹389/month.',
  },
};

export const PAID_MONTHLY_PLANS_LIST: SubscriptionPlanDefinition[] = [
  V1_SUBSCRIPTION_PLANS.nexvora_starter_monthly,
  V1_SUBSCRIPTION_PLANS.nexvora_growth_monthly,
  V1_SUBSCRIPTION_PLANS.nexvora_enterprise_monthly,
];

export const PAID_SEMI_ANNUAL_PLANS_LIST: SubscriptionPlanDefinition[] = [
  V1_SUBSCRIPTION_PLANS.nexvora_starter_semi_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_growth_semi_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_enterprise_semi_annual,
];

export const PAID_ANNUAL_PLANS_LIST: SubscriptionPlanDefinition[] = [
  V1_SUBSCRIPTION_PLANS.nexvora_starter_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_growth_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_enterprise_annual,
];

export const PAID_PLANS_BY_CYCLE: Record<PaidBillingCycle, SubscriptionPlanDefinition[]> = {
  monthly: PAID_MONTHLY_PLANS_LIST,
  semi_annual: PAID_SEMI_ANNUAL_PLANS_LIST,
  annual: PAID_ANNUAL_PLANS_LIST,
};

export function getPlansForCycle(cycle: PaidBillingCycle): SubscriptionPlanDefinition[] {
  return PAID_PLANS_BY_CYCLE[cycle];
}

export const PAID_PLANS_LIST: SubscriptionPlanDefinition[] = PAID_MONTHLY_PLANS_LIST;

export const ALL_PLANS_LIST: SubscriptionPlanDefinition[] = [
  V1_SUBSCRIPTION_PLANS.trial_20,
  V1_SUBSCRIPTION_PLANS.nexvora_starter_monthly,
  V1_SUBSCRIPTION_PLANS.nexvora_starter_semi_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_starter_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_growth_monthly,
  V1_SUBSCRIPTION_PLANS.nexvora_growth_semi_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_growth_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_enterprise_monthly,
  V1_SUBSCRIPTION_PLANS.nexvora_enterprise_semi_annual,
  V1_SUBSCRIPTION_PLANS.nexvora_enterprise_annual,
];

export function getPlanDefinition(planId: string): SubscriptionPlanDefinition {
  if (planId in V1_SUBSCRIPTION_PLANS) {
    return V1_SUBSCRIPTION_PLANS[planId as SubscriptionPlanId];
  }
  return V1_SUBSCRIPTION_PLANS.nexvora_starter_monthly;
}

/**
 * Resolves the effective feature entitlement plan for a workspace.
 * During the 20-day free trial (`status === 'trial'`), users receive FULL ACCESS
 * to Enterprise tier features regardless of which plan they selected to preview.
 */
export function getEffectiveWorkspacePlan(
  planId: string,
  subscriptionStatus?: string
): SubscriptionPlanDefinition {
  if (subscriptionStatus === 'trial' || planId === 'trial_20') {
    return V1_SUBSCRIPTION_PLANS.trial_20;
  }
  return getPlanDefinition(planId);
}

export type PaidOrTrialTier = PlanTier;
export type AiAgentLevel = 'none' | 'basic' | 'custom_autopilot';

export interface PlanEntitlements {
  tier: PlanTier;
  effectivePlan: SubscriptionPlanDefinition;
  isTrialActive: boolean;
  isReadOnlyStatus: boolean;
  maxBusinesses: number;
  maxUsers: number;
  maxInventoryItems: number;
  gstInvoicingIncluded: boolean;
  advancedReportsIncluded: boolean;
  monthlyAiQueriesLimit: number;
  aiAgentLevel: AiAgentLevel;
  autopilotRadarIncluded: boolean;
  apiAndWebhookAccess: boolean;
  dedicatedSupport: boolean;
  supportTierLabel: string;
}

const TIER_RANK: Record<PlanTier, number> = {
  starter: 1,
  growth: 2,
  enterprise: 3,
  trial: 3, // 20-Day Enterprise Free Trial includes Full Enterprise access
};

export function meetsPlanTier(
  currentTier: PlanTier,
  requiredTier: 'starter' | 'growth' | 'enterprise'
): boolean {
  return TIER_RANK[currentTier] >= TIER_RANK[requiredTier];
}

/**
 * Computes deterministic hard entitlements per NEXVORA subscription tier:
 * - Trial / Enterprise: 10 businesses, Unlimited users, Unlimited inventory, GST Invoicing,
 *   Advanced Reports, Unlimited AI queries, Custom AI Agent & Autopilot Radar, API & Webhooks, Dedicated Support.
 * - Growth: 3 businesses, 3 users, Unlimited inventory, GST Invoicing, Advanced Reports,
 *   500 AI queries/mo, Basic AI Agent (Growth Advisor), Priority Email Support.
 * - Starter: 1 business, 1 user, max 500 inventory items, Basic Billing (no GST),
 *   Basic Reports only, 50 AI queries/mo, No AI Agent, Standard Support.
 */
export function getPlanEntitlements(
  planId: string,
  subscriptionStatus?: string
): PlanEntitlements {
  const effectivePlan = getEffectiveWorkspacePlan(planId, subscriptionStatus);
  const tier = effectivePlan.tier;
  const isTrialActive = subscriptionStatus === 'trial' || tier === 'trial';
  const isReadOnlyStatus = subscriptionStatus === 'expired' || subscriptionStatus === 'cancelled';

  if (tier === 'trial' || tier === 'enterprise') {
    return {
      tier,
      effectivePlan,
      isTrialActive,
      isReadOnlyStatus,
      maxBusinesses: effectivePlan.maxBusinesses || 10,
      maxUsers: Infinity,
      maxInventoryItems: Infinity,
      gstInvoicingIncluded: true,
      advancedReportsIncluded: true,
      monthlyAiQueriesLimit: Infinity,
      aiAgentLevel: 'custom_autopilot',
      autopilotRadarIncluded: true,
      apiAndWebhookAccess: true,
      dedicatedSupport: true,
      supportTierLabel: 'Dedicated Support Manager (SLA)',
    };
  }

  if (tier === 'growth') {
    return {
      tier: 'growth',
      effectivePlan,
      isTrialActive: false,
      isReadOnlyStatus,
      maxBusinesses: effectivePlan.maxBusinesses || 3,
      maxUsers: 3,
      maxInventoryItems: Infinity,
      gstInvoicingIncluded: true,
      advancedReportsIncluded: true,
      monthlyAiQueriesLimit: 500,
      aiAgentLevel: 'basic',
      autopilotRadarIncluded: false,
      apiAndWebhookAccess: false,
      dedicatedSupport: false,
      supportTierLabel: 'Priority Email Support',
    };
  }

  // Starter tier (Solo founders & small shops)
  return {
    tier: 'starter',
    effectivePlan,
    isTrialActive: false,
    isReadOnlyStatus,
    maxBusinesses: effectivePlan.maxBusinesses || 1,
    maxUsers: 1,
    maxInventoryItems: 500,
    gstInvoicingIncluded: false,
    advancedReportsIncluded: false,
    monthlyAiQueriesLimit: 50,
    aiAgentLevel: 'none',
    autopilotRadarIncluded: false,
    apiAndWebhookAccess: false,
    dedicatedSupport: false,
    supportTierLabel: 'Standard Self-Serve Support',
  };
}

export function formatInrCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}
