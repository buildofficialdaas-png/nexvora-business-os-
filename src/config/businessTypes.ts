import type { BusinessType } from '../types/domain';

export interface AdaptiveTerminology {
  workspaceUnit: string;
  customerEntity: string;
  catalogEntity: string;
  orderEntity: string;
  operationsEntity: string;
  revenueMetricLabel: string;
  unitIdentifierLabel: string;
  taxLabel: string;
  manufacturingSectionLabel: string;
  bomEntity: string;
  productionOrderEntity: string;
  workOrderEntity: string;
  workCenterEntity: string;
  rawMaterialEntity: string;
  finishedGoodEntity: string;
  defaultWorkCenters: string[];
  calendarSectionLabel: string;
  eventEntity: string;
  activityEntity: string;
  marketingSectionLabel: string;
  campaignEntity: string;
  audienceEntity: string;
  campaignActivityEntity: string;
  ecommerceSectionLabel: string;
  storefrontCatalogEntity: string;
  onlineOrderEntity: string;
  assetsSectionLabel: string;
  assetEntity: string;
  maintenanceEntity: string;
}

export interface AdaptiveThemeTokens {
  accentHex: string;
  accentLabel: string;
  activeBorderClass: string;
  activeTextClass: string;
  activeBgClass: string;
  primaryButtonClass: string;
  focusRingClass: string;
}

export interface PlannedModuleSpec {
  code: string;
  title: string;
  domainScope: string;
  requiredPermission: string;
}

export interface IndustryPreset {
  id: string;
  name: string;
  tagline: string;
  focus: string;
}

export interface SharedBusinessCapability {
  id: string;
  name: string;
  description: string;
  isUniversal: boolean;
}

export const SHARED_BUSINESS_CAPABILITIES: SharedBusinessCapability[] = [
  {
    id: 'double_entry_accounting',
    name: 'Double-Entry Accounting & P&L',
    description: 'General ledger, balanced debits/credits, trial balance, and real-time P&L reporting.',
    isUniversal: true,
  },
  {
    id: 'gst_invoicing',
    name: 'GST Tax Invoicing & Retainers',
    description: 'Commercial tax invoices, automated CGST/SGST/IGST, payment settlements, and printable receipts.',
    isUniversal: true,
  },
  {
    id: 'inventory_tracking',
    name: 'Inventory & Stock Reorders',
    description: 'Real-time SKU quantities, minimum stock threshold alerts, and warehouse movements.',
    isUniversal: true,
  },
  {
    id: 'customer_crm',
    name: 'Customer Roster & Quotations',
    description: 'Counterparty directory, CRM pipeline deals, and 1-click quotation conversion.',
    isUniversal: true,
  },
  {
    id: 'purchasing_3way',
    name: 'Purchasing & 3-Way Match',
    description: 'Supplier orders, goods receipts (GRN), and automated 3-way bill matching.',
    isUniversal: true,
  },
  {
    id: 'rbac_governance',
    name: 'RBAC Access & Audit Trail',
    description: 'Five strict authority tiers, owner billing isolation, and immutable audit logs.',
    isUniversal: true,
  },
  {
    id: 'business_autopilot',
    name: 'Autopilot Opportunity Radar',
    description: 'Deterministic scanning for cashflow risks, stockouts, overdue receivables, and SLA breaches.',
    isUniversal: true,
  },
];

export interface BusinessTypeConfig {
  id: BusinessType;
  label: string;
  code: string;
  shortDescription: string;
  defaultTagline: string;
  industryPresets?: IndustryPreset[];
  primaryWorkflows?: string[];
  terminology: AdaptiveTerminology;
  theme: AdaptiveThemeTokens;
  plannedModules: PlannedModuleSpec[];
}

export const BUSINESS_TYPE_CATALOG: Record<string, BusinessTypeConfig> = {
  technology: {
    id: 'technology',
    label: 'Technology',
    code: 'TECH',
    shortDescription: 'SaaS platforms, cloud engineering organizations, and software product teams.',
    defaultTagline: 'Cloud Infrastructure & Recurring Software Operations',
    industryPresets: [
      { id: 'saas_cloud', name: 'SaaS Platforms & Cloud Apps', tagline: 'B2B Software, APIs & Subscription Services', focus: 'Contract ARR, SLA pipelines, usage metering' },
      { id: 'ai_startups', name: 'AI Startups & Research Labs', tagline: 'Model Inference, GPU Workloads & API Billing', focus: 'Token usage, cluster deployment, compute assets' },
      { id: 'digital_services', name: 'Digital Product & IT Agencies', tagline: 'Software Delivery, Retainers & SLA Support', focus: 'Sprint milestones, client deliverables, bug SLAs' },
    ],
    primaryWorkflows: [
      'Contract & Entitlement Ledger',
      'Sprint Release & Incident Governance',
      'Hardware Appliance BOM & Provisioning',
      'Self-Serve Cloud Orders & Subscriptions',
    ],
    terminology: {
      workspaceUnit: 'Engineering Pod',
      customerEntity: 'Enterprise Accounts',
      catalogEntity: 'Product Tiers & SKUs',
      orderEntity: 'Annual Contracts',
      operationsEntity: 'Release & SLA Pipelines',
      revenueMetricLabel: 'Committed Monthly Run-Rate',
      unitIdentifierLabel: 'Deployment Cluster ID',
      taxLabel: 'GSTIN / Tax Registration',
      manufacturingSectionLabel: 'Hardware Assembly & Release BOMs',
      bomEntity: 'Hardware / Appliance BOMs',
      productionOrderEntity: 'Appliance Build Orders',
      workOrderEntity: 'Assembly & Burn-In Work Orders',
      workCenterEntity: 'Integration & Burn-In Rack',
      rawMaterialEntity: 'Server Boards & Component Modules',
      finishedGoodEntity: 'Provisioned Appliances & Kits',
      defaultWorkCenters: [
        'WC-SMT-RACK-01 (Board Integration)',
        'WC-BURNIN-02 (QA Burn-In & Firmware)',
        'WC-PACK-03 (Enclosure Serialization)',
      ],
      calendarSectionLabel: 'Calendar, Sprints & Account Activities',
      eventEntity: 'Sprint Syncs, Demos & Executive Briefings',
      activityEntity: 'CRM Follow-Ups, Renewal Calls & SLA Tasks',
      marketingSectionLabel: 'Marketing, ABM & Growth Campaigns',
      campaignEntity: 'ABM & Product Launch Campaigns',
      audienceEntity: 'Enterprise Account & Trial Segments',
      campaignActivityEntity: 'Outreach Sequences & Demo Follow-Ups',
      ecommerceSectionLabel: 'Self-Serve Storefront & Cloud Orders',
      storefrontCatalogEntity: 'Self-Serve SaaS Tiers & Hardware Packs',
      onlineOrderEntity: 'Online Portal & Self-Serve Orders',
      assetsSectionLabel: 'IT Infrastructure, Servers & Fleet Assets',
      assetEntity: 'Compute Racks, Laptops & Lab Equipment',
      maintenanceEntity: 'Hardware Maintenance & Calibration Logs',
    },
    theme: {
      accentHex: '#10B981',
      accentLabel: 'Emerald Precision',
      activeBorderClass: 'border-emerald-500/50',
      activeTextClass: 'text-emerald-400',
      activeBgClass: 'bg-emerald-500/10',
      primaryButtonClass: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-emerald-500/50',
    },
    plannedModules: [
      {
        code: 'MOD-SUB-LEDGER',
        title: 'Contract & Entitlement Ledger',
        domainScope: 'Tenant provisioning, seat metering, and SLA renewal tracking.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-REL-OPS',
        title: 'Release & Incident Governance',
        domainScope: 'Change advisory approvals, deployment windows, and postmortem logs.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-REV-REC',
        title: 'Deferred Revenue Schedule',
        domainScope: 'Multi-period contract recognition and usage billing exports.',
        requiredPermission: 'workspace:update',
      },
    ],
  },
  retail: {
    id: 'retail',
    label: 'Retail',
    code: 'RETAIL',
    shortDescription: 'Multi-store retail chains, supermarkets, and omnichannel commerce.',
    defaultTagline: 'Multi-Branch Storefront & Inventory Replenishment',
    industryPresets: [
      { id: 'toy_hobby', name: 'Toy & Hobby Shops', tagline: 'Educational Toys, Board Games & Kids Boutiques', focus: 'SKU velocity, barcode POS, seasonal gift kitting' },
      { id: 'wholesale_dist', name: 'Wholesale & Distribution', tagline: 'Bulk Merchant, B2B Trade & Regional Depot', focus: 'Warehouse transfers, pallet lots, credit terms' },
      { id: 'supermarket_omni', name: 'Supermarkets & Retail Stores', tagline: 'Multi-Store POS, Daily GMV & Fast Replenishment', focus: 'Shift drawer balance, barcode scanning, reorder points' },
    ],
    primaryWorkflows: [
      'POS Counter Checkout & Settlement',
      'Stockout Alert & Replenishment Reorder',
      'Gift & Retail Bundle Assembly',
      'Omnichannel Storefront & Hyperlocal Delivery',
    ],
    terminology: {
      workspaceUnit: 'Store Branch',
      customerEntity: 'Loyalty Members',
      catalogEntity: 'Merchandise SKUs',
      orderEntity: 'POS Receipts',
      operationsEntity: 'Stock & Shelf Replenishment',
      revenueMetricLabel: 'Daily Storefront GMV',
      unitIdentifierLabel: 'Store Counter Register ID',
      taxLabel: 'GSTIN / Retail Trade Tax ID',
      manufacturingSectionLabel: 'Bundling, Kitting & Private Label',
      bomEntity: 'Bundle & Multipack BOMs',
      productionOrderEntity: 'Merchandise Kitting Orders',
      workOrderEntity: 'Packaging & Labeling Work Orders',
      workCenterEntity: 'Fulfillment Kitting Line',
      rawMaterialEntity: 'Bulk Units & Packaging Inputs',
      finishedGoodEntity: 'Retail Bundles & Gift Packs',
      defaultWorkCenters: [
        'WC-KIT-LINE-1 (Sorting & Bundling)',
        'WC-SHRINK-LINE-2 (Shrinkwrap & Barcode)',
        'WC-QC-BAY-3 (Retail Shelf Readiness)',
      ],
      calendarSectionLabel: 'Store Calendar, Shifts & Vendor Activities',
      eventEntity: 'Store Promotions, Audits & Supplier Meetings',
      activityEntity: 'VIP Buyer Follow-Ups, Restock Calls & Store Tasks',
      marketingSectionLabel: 'Store Promotions & Loyalty Campaigns',
      campaignEntity: 'Seasonal & Omnichannel Promotions',
      audienceEntity: 'Loyalty Tier & Shopper Segments',
      campaignActivityEntity: 'SMS/Email Blasts & VIP Follow-Ups',
      ecommerceSectionLabel: 'Omnichannel E-Commerce & Online Orders',
      storefrontCatalogEntity: 'Online Storefront & Promo Catalog',
      onlineOrderEntity: 'Web Store & Hyperlocal Delivery Orders',
      assetsSectionLabel: 'Store Fixtures, POS Terminals & Cold-Chain Assets',
      assetEntity: 'POS Terminals, Chillers & Store Equipment',
      maintenanceEntity: 'Equipment AMC & Fixture Maintenance',
    },
    theme: {
      accentHex: '#14B8A6',
      accentLabel: 'Teal Commerce',
      activeBorderClass: 'border-teal-500/50',
      activeTextClass: 'text-teal-400',
      activeBgClass: 'bg-teal-500/10',
      primaryButtonClass: 'bg-teal-500 hover:bg-teal-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-teal-500/50',
    },
    plannedModules: [
      {
        code: 'MOD-POS-SYNC',
        title: 'Omnichannel Register Settlement',
        domainScope: 'Shift cash drawer reconciliation and barcode SKU velocity.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-INV-REPL',
        title: 'Warehouse & Branch Transfers',
        domainScope: 'Reorder point thresholds, vendor POs, and shrinkage audits.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-LOY-CRM',
        title: 'Shopper Retention Ledger',
        domainScope: 'Tiered store credit balances and return authorization controls.',
        requiredPermission: 'module:read',
      },
    ],
  },
  restaurant: {
    id: 'restaurant',
    label: 'Restaurant',
    code: 'HOSPITALITY',
    shortDescription: 'Fine dining, cloud kitchens, hospitality groups, and QSR outlets.',
    defaultTagline: 'Kitchen Prep, Table Service & Commissary Control',
    industryPresets: [
      { id: 'dine_in', name: 'Fine Dining & Table Service', tagline: 'Full-Service Dining, Table Turns & Guest Covers', focus: 'Table checks, course firing, banquet bookings' },
      { id: 'cloud_kitchen', name: 'Cloud Kitchens & Delivery Commissary', tagline: 'Central Prep, Takeaway & Delivery Aggregation', focus: 'Batch prep BOMs, blast chill, packaging line' },
      { id: 'bakery_cafe', name: 'Bakeries, Cafes & Patisseries', tagline: 'Artisan Bakery, Espresso Bar & Retail Treats', focus: 'Morning bake batches, par levels, pastry display' },
    ],
    primaryWorkflows: [
      'Kitchen Order Ticket (KOT) Routing',
      'Master Recipe Costing & Commissary Yield',
      'Shift Roster & Section Assignments',
      'Digital Delivery Menu & Online Orders',
    ],
    terminology: {
      workspaceUnit: 'Outlet & Kitchen',
      customerEntity: 'Dining Guests & Covers',
      catalogEntity: 'Menu Items & Recipes',
      orderEntity: 'KOT & Table Checks',
      operationsEntity: 'Mise en Place & Shift Prep',
      revenueMetricLabel: 'Daily Table Turn & RevPASH',
      unitIdentifierLabel: 'FSSAI / Kitchen Station ID',
      taxLabel: 'GSTIN & FSSAI Registration',
      manufacturingSectionLabel: 'Recipes, Commissary & Prep Batches',
      bomEntity: 'Master Recipes & Portion BOMs',
      productionOrderEntity: 'Commissary Prep Batch Orders',
      workOrderEntity: 'Kitchen Station Prep Work Orders',
      workCenterEntity: 'Kitchen Station / Commissary Line',
      rawMaterialEntity: 'Raw Ingredients & Dry Goods',
      finishedGoodEntity: 'Prepared Batches & Menu Portions',
      defaultWorkCenters: [
        'WC-PREP-COLD-1 (Butchery & Mise en Place)',
        'WC-HOT-LINE-2 (Simmer, Sauce & Reduction)',
        'WC-PASTRY-3 (Bakehouse & Portion Blast-Chill)',
      ],
      calendarSectionLabel: 'Reservations, Banquets & Kitchen Calendar',
      eventEntity: 'Private Dining, Tastings & Commissary Briefings',
      activityEntity: 'Guest Follow-Ups, Supplier Calls & Prep Checks',
      marketingSectionLabel: 'Guest Marketing & Banquet Promotions',
      campaignEntity: 'Tasting Menus & Festive Campaigns',
      audienceEntity: 'Diner & Corporate Cover Segments',
      campaignActivityEntity: 'Guest Invites, Table Follow-Ups & Calls',
      ecommerceSectionLabel: 'Direct Online Ordering & Delivery Menu',
      storefrontCatalogEntity: 'Digital Delivery Menu & Meal Combos',
      onlineOrderEntity: 'Direct Delivery & Takeaway Orders',
      assetsSectionLabel: 'Kitchen Appliances, Ovens & Commissary Assets',
      assetEntity: 'Combi-Ovens, Blast Chillers & Kitchen Assets',
      maintenanceEntity: 'Kitchen Equipment Service & Hygiene Checks',
    },
    theme: {
      accentHex: '#F59E0B',
      accentLabel: 'Amber Hospitality',
      activeBorderClass: 'border-amber-500/50',
      activeTextClass: 'text-amber-400',
      activeBgClass: 'bg-amber-500/10',
      primaryButtonClass: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-amber-500/50',
    },
    plannedModules: [
      {
        code: 'MOD-KOT-FLOW',
        title: 'Kitchen Order Ticket Routing',
        domainScope: 'Course firing cadence, station prep timers, and Void/Comp approvals.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-RECIPE-BOM',
        title: 'Portion Costing & Commissary Yield',
        domainScope: 'Ingredient wastage logs, batch par levels, and supplier dockets.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-SHIFT-ROSTER',
        title: 'FOH / BOH Shift Governance',
        domainScope: 'Section assignments, cover forecasts, and tip pool auditing.',
        requiredPermission: 'module:read',
      },
    ],
  },
  fashion: {
    id: 'fashion',
    label: 'Fashion',
    code: 'FASHION',
    shortDescription: 'Apparel labels, luxury ateliers, footwear brands, and seasonal showrooms.',
    defaultTagline: 'Seasonal Collections, Size Matrices & Atelier Retail',
    industryPresets: [
      { id: 'apparel_brand', name: 'Apparel & Clothing Labels', tagline: 'Seasonal Drops, Size Matrices & Lookbook Sales', focus: 'Style/Color/Size grid, roll allocations, line sheets' },
      { id: 'luxury_atelier', name: 'Luxury Ateliers & Bespoke Tailoring', tagline: 'Custom Fitting, Bridal & Pattern Grading', focus: 'Bespoke measurements, fitting calendar, craft QA' },
      { id: 'shoes_accessories', name: 'Footwear, Leather & Jewelry', tagline: 'Colorway Grids, Hardware Trims & Craft Finishing', focus: 'Component BOMs, packaging boxes, D2C flagship' },
    ],
    primaryWorkflows: [
      'Style / Colorway / Size Matrix Grid',
      'Wholesale Line Sheet Pre-Orders',
      'Tech Pack Cut-Make-Trim BOMs',
      'D2C Digital Flagship Online Orders',
    ],
    terminology: {
      workspaceUnit: 'Atelier / Flagship',
      customerEntity: 'Clientele & Wholesale Buyers',
      catalogEntity: 'Seasonal Lines & Size Matrix',
      orderEntity: 'Lookbook & Line Sheet Orders',
      operationsEntity: 'Sample & Dye Lot Tracking',
      revenueMetricLabel: 'Full-Price Collection Sell-Through',
      unitIdentifierLabel: 'Season & Collection Code',
      taxLabel: 'GSTIN / Apparel Export IEC',
      manufacturingSectionLabel: 'Atelier Production & Tech Pack BOMs',
      bomEntity: 'Tech Pack & Cut-Make-Trim BOMs',
      productionOrderEntity: 'Garment Cut & Sew Orders',
      workOrderEntity: 'Atelier Craft & Finishing Work Orders',
      workCenterEntity: 'Atelier Cutting & Sewing Bench',
      rawMaterialEntity: 'Fabrics, Trims & Dye Lots',
      finishedGoodEntity: 'Finished Seasonal Garments',
      defaultWorkCenters: [
        'WC-CUT-TABLE-1 (Pattern Grading & Fabric Cutting)',
        'WC-SEW-ATELIER-2 (Stitching & Embroidery)',
        'WC-FINISH-QC-3 (Steam Press, Tagging & QC)',
      ],
      calendarSectionLabel: 'Showroom Calendar & Atelier Activities',
      eventEntity: 'Buyer Appointments, Fittings & Trunk Shows',
      activityEntity: 'Clientele Follow-Ups, Dye-Lot Calls & Sample Tasks',
      marketingSectionLabel: 'Lookbook Campaigns & Trunk Shows',
      campaignEntity: 'Collection Drops & Atelier Previews',
      audienceEntity: 'Clientele & Wholesale Buyer Segments',
      campaignActivityEntity: 'Lookbook Dispatches & Stylist Follow-Ups',
      ecommerceSectionLabel: 'Digital Flagship & D2C Online Orders',
      storefrontCatalogEntity: 'D2C Capsule & Lookbook Storefront',
      onlineOrderEntity: 'D2C Online & Bespoke Dispatch Orders',
      assetsSectionLabel: 'Atelier Looms, Industrial Machines & Showroom Assets',
      assetEntity: 'Sewing Looms, Steam Presses & Showroom Fixtures',
      maintenanceEntity: 'Atelier Machine Servicing & Calibration',
    },
    theme: {
      accentHex: '#F43F5E',
      accentLabel: 'Atelier Rose',
      activeBorderClass: 'border-rose-500/50',
      activeTextClass: 'text-rose-400',
      activeBgClass: 'bg-rose-500/10',
      primaryButtonClass: 'bg-rose-500 hover:bg-rose-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-rose-500/50',
    },
    plannedModules: [
      {
        code: 'MOD-STYLE-MATRIX',
        title: 'Style / Colorway / Size Grid',
        domainScope: 'Tech pack versioning, fabric roll allocation, and grading specs.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-SHOWROOM-B2B',
        title: 'Wholesale Line Sheet Allocations',
        domainScope: 'Pre-season buyer commitments, deposit schedules, and drop dates.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-ATELIER-QC',
        title: 'Garment Finishing & Alterations',
        domainScope: 'Bespoke client measurements, fitting appointments, and defect holds.',
        requiredPermission: 'module:read',
      },
    ],
  },
  manufacturing: {
    id: 'manufacturing',
    label: 'Manufacturing',
    code: 'MFG',
    shortDescription: 'Industrial fabrication, discrete assembly plants, and precision engineering.',
    defaultTagline: 'Multi-Stage BOM, Shop Floor Routing & Quality Assurance',
    industryPresets: [
      { id: 'discrete_machining', name: 'Industrial Fabrication & Machining', tagline: '5-Axis CNC, Sheet Metal & Robotic Welding Cells', focus: 'Multi-level BOMs, machine run sheets, heat numbers' },
      { id: 'packaging_kitting', name: 'Packaging & Kitting Assembly', tagline: 'High-Speed Assembly, Shrinkwrap & Serialization', focus: 'Fulfillment lines, barcode labeling, scrap par' },
      { id: 'electronics_oem', name: 'Electronics & Sub-Assembly OEM', tagline: 'PCB Surface Mount, QA Burn-In & Box Build', focus: 'Component bins, ESD workcenters, ISO certs' },
    ],
    primaryWorkflows: [
      'Multi-Level Bill of Materials (BOM)',
      'MRP Production Work Orders',
      'Plant Machine Cell Dispatch & Maintenance',
      'Distributor Spare Parts Portal & Orders',
    ],
    terminology: {
      workspaceUnit: 'Production Plant',
      customerEntity: 'OEMs & Industrial Distributors',
      catalogEntity: 'Assemblies & Multi-Level BOMs',
      orderEntity: 'Production Work Orders',
      operationsEntity: 'Shop Floor & Lot QC Runs',
      revenueMetricLabel: 'Plant OEE & Dispatch Value',
      unitIdentifierLabel: 'Plant / Workcenter Code',
      taxLabel: 'GSTIN / Factory Excise Code',
      manufacturingSectionLabel: 'Manufacturing, BOMs & Shop Floor',
      bomEntity: 'Multi-Level Bills of Materials (BOM)',
      productionOrderEntity: 'Production Orders (MRP)',
      workOrderEntity: 'Shop Floor Work Orders',
      workCenterEntity: 'Plant Work Center / Machine Cell',
      rawMaterialEntity: 'Raw Materials & Sub-Assemblies',
      finishedGoodEntity: 'Finished Industrial Assemblies',
      defaultWorkCenters: [
        'WC-CNC-CELL-01 (5-Axis CNC Machining)',
        'WC-WELD-FAB-02 (Robotic Fabrication & Sub-Assy)',
        'WC-ASSY-QA-03 (Final Assembly & ISO Calibration)',
      ],
      calendarSectionLabel: 'Plant Calendar, Dispatch & Floor Activities',
      eventEntity: 'Plant Shift Briefings, ISO Audits & OEM Reviews',
      activityEntity: 'Distributor Follow-Ups, Procurement Calls & QA Tasks',
      marketingSectionLabel: 'Industrial Trade & OEM Campaigns',
      campaignEntity: 'Distributor & Trade Show Campaigns',
      audienceEntity: 'OEM & Procurement Buyer Segments',
      campaignActivityEntity: 'Technical Spec Outreach & RFQ Follow-Ups',
      ecommerceSectionLabel: 'B2B Distributor Portal & Online Orders',
      storefrontCatalogEntity: 'B2B Spare Parts & Assembly Catalog',
      onlineOrderEntity: 'Distributor Portal & Freight Orders',
      assetsSectionLabel: 'Plant Machinery, CNC Cells & Tooling Assets',
      assetEntity: 'CNC Machines, Robotic Cells & Plant Equipment',
      maintenanceEntity: 'Preventive Maintenance & ISO Calibration',
    },
    theme: {
      accentHex: '#0EA5E9',
      accentLabel: 'Industrial Sky',
      activeBorderClass: 'border-sky-500/50',
      activeTextClass: 'text-sky-400',
      activeBgClass: 'bg-sky-500/10',
      primaryButtonClass: 'bg-sky-500 hover:bg-sky-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-sky-500/50',
    },
    plannedModules: [
      {
        code: 'MOD-BOM-MRP',
        title: 'Bill of Materials & Material Requirements',
        domainScope: 'Sub-assembly explosion, raw material heat numbers, and scrap tolerances.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-WORKCENTER',
        title: 'Shop Floor Routing & Machine Dispatch',
        domainScope: 'Shift run sheets, preventive maintenance locks, and cycle time telemetry.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-LOT-TRACE',
        title: 'ISO Batch & Certificate of Analysis',
        domainScope: 'Inbound inspection quarantine and serialized dispatch traceability.',
        requiredPermission: 'module:read',
      },
    ],
  },
  professional_services: {
    id: 'professional_services',
    label: 'Professional Services',
    code: 'SERVICES',
    shortDescription: 'Management consultancies, chartered accounting firms, legal practices, and agencies.',
    defaultTagline: 'Client Retainers, Engagement Milestones & Practice Utilization',
    industryPresets: [
      { id: 'consulting_accounting_law', name: 'Chartered Accounting, Legal & Consulting', tagline: 'Engagement Milestones, Retainers & WIP Valuation', focus: 'Timesheet audits, matter conflict checks, retainers' },
      { id: 'schools_coaching', name: 'Schools, Academies & Coaching Centres', tagline: 'Student Batches, Fee Receipts & Course Milestones', focus: 'Course packages, batch calendar, fee invoicing' },
      { id: 'field_services_mep', name: 'Field Services, HVAC & Maintenance', tagline: 'Job Estimates, Site Dispatch & AMC Service Calls', focus: 'Work orders, equipment calibration, service logs' },
    ],
    primaryWorkflows: [
      'SOW & Retainer Drawdown Invoicing',
      'Consultant Capacity & Timesheet Review',
      'Client Matter & Compliance Vault',
      'Fixed-Scope Published Service Packages',
    ],
    terminology: {
      workspaceUnit: 'Practice Group',
      customerEntity: 'Retained Clients',
      catalogEntity: 'Practice Areas & Rate Cards',
      orderEntity: 'Statements of Work (SOW)',
      operationsEntity: 'Billable Utilization & Deliverables',
      revenueMetricLabel: 'Realized Billable Utilization',
      unitIdentifierLabel: 'Practice Partner Code',
      taxLabel: 'GSTIN / Professional PAN',
      manufacturingSectionLabel: 'Service Packaging & Deliverable Assembly',
      bomEntity: 'Deliverable Blueprints & Resource BOMs',
      productionOrderEntity: 'Deliverable Assembly Orders',
      workOrderEntity: 'Practice Cell Work Orders',
      workCenterEntity: 'Practice Delivery Cell',
      rawMaterialEntity: 'Research Data, Licenses & Templates',
      finishedGoodEntity: 'Audited Client Deliverable Packs',
      defaultWorkCenters: [
        'WC-RESEARCH-01 (Data Modeling & Benchmarking)',
        'WC-DRAFTING-02 (Dossier Compilation & Legal Review)',
        'WC-PARTNER-QA-03 (Partner Sign-Off & Certification)',
      ],
      calendarSectionLabel: 'Engagement Calendar, Hearings & Client Activities',
      eventEntity: 'Partner Consultations, SOW Reviews & Filings',
      activityEntity: 'Retainer Follow-Ups, Advisory Calls & Matter Tasks',
      marketingSectionLabel: 'Practice Briefings & Client Campaigns',
      campaignEntity: 'Executive Roundtables & Advisory Campaigns',
      audienceEntity: 'Retained Client & C-Suite Segments',
      campaignActivityEntity: 'Briefing Invites & Partner Follow-Ups',
      ecommerceSectionLabel: 'Client Portal & Fixed-Scope Service Orders',
      storefrontCatalogEntity: 'Published Advisory Packages & Retainer Tiers',
      onlineOrderEntity: 'Client Portal Service & Audit Orders',
      assetsSectionLabel: 'Practice IT, Office & Secure Vault Assets',
      assetEntity: 'Workstations, Secure Servers & Office Assets',
      maintenanceEntity: 'IT Hardware AMC & Security Audits',
    },
    theme: {
      accentHex: '#818CF8',
      accentLabel: 'Advisory Indigo',
      activeBorderClass: 'border-indigo-400/50',
      activeTextClass: 'text-indigo-400',
      activeBgClass: 'bg-indigo-500/10',
      primaryButtonClass: 'bg-indigo-500 hover:bg-indigo-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-indigo-400/50',
    },
    plannedModules: [
      {
        code: 'MOD-SOW-LEDGER',
        title: 'Engagement & Retainer Drawdowns',
        domainScope: 'Milestone sign-offs, WIP valuation, and cap-ex disbursement tracking.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-TIME-ALLOC',
        title: 'Consultant Capacity & Timesheet Audit',
        domainScope: 'Partner review queues, realization ratios, and non-billable benchmarks.',
        requiredPermission: 'module:read · module:write',
      },
      {
        code: 'MOD-COMPLIANCE-VAULT',
        title: 'Matter & Engagement Independence',
        domainScope: 'Conflict checks, engagement letters, and statutory filing calendars.',
        requiredPermission: 'module:read',
      },
    ],
  },
  healthcare_pharma: {
    id: 'healthcare_pharma',
    label: 'Healthcare, Pharma & Clinics',
    code: 'HEALTH',
    shortDescription: 'Pharmacies, diagnostic centers, polyclinics, and medical equipment distributors.',
    defaultTagline: 'Patient Roster, Batch Expiry (FEFO) & OPD/IPD Invoicing',
    industryPresets: [
      { id: 'retail_pharmacy', name: 'Retail Chemist & Pharma Counter', tagline: 'Batch Expiry Tracking, Schedule-H Compliance & Quick Billing', focus: 'Drug batch expiry alerts, GST invoices, customer history' },
      { id: 'polyclinic_lab', name: 'Polyclinic & Diagnostic Pathology Lab', tagline: 'Patient Appointments, Lab Test Invoices & Doctor Commission', focus: 'Test billing, OPD queue, sample tracking' },
    ],
    primaryWorkflows: [
      'Batch FEFO Expiry & Quarantine Ledger',
      'OPD Consultation & Diagnostic Test Billing',
      'Doctor Referral & Prescribed Medicine Tracking',
      'GST Tax Invoice & Schedule-H Drug Record',
    ],
    terminology: {
      workspaceUnit: 'Clinic / Pharmacy Branch',
      customerEntity: 'Patients & Buyers',
      catalogEntity: 'Medicine & Test Directory',
      orderEntity: 'Prescription Orders',
      operationsEntity: 'OPD Queue & Consultations',
      revenueMetricLabel: 'Realized Health Invoicing',
      unitIdentifierLabel: 'Drug License Number',
      taxLabel: 'GSTIN / DL Number',
      manufacturingSectionLabel: 'Pharma Compounding & Test Kits',
      bomEntity: 'Medicine Formulations',
      productionOrderEntity: 'Compounding Batch Orders',
      workOrderEntity: 'Dispensing Work Orders',
      workCenterEntity: 'Pharmacy Dispensing Bay',
      rawMaterialEntity: 'Active Salts & Raw Chemical SKUs',
      finishedGoodEntity: 'Packaged Drug & Test Reports',
      defaultWorkCenters: ['WC-DISPENSE-01', 'WC-LAB-ANALYSIS-02'],
      calendarSectionLabel: 'OPD Appointments & Doctor Schedules',
      eventEntity: 'Patient Consultations & Lab Appointments',
      activityEntity: 'Sample Processing & Follow-up Calls',
      marketingSectionLabel: 'Health Checkup Campaigns',
      campaignEntity: 'Preventive Health Outreach',
      audienceEntity: 'Patient Segments & Chronic Care',
      campaignActivityEntity: 'WhatsApp Health Reminders',
      ecommerceSectionLabel: 'Online Pharmacy & Lab Booking',
      storefrontCatalogEntity: 'Published Medicines & Health Tests',
      onlineOrderEntity: 'Home Delivery & Lab Sample Orders',
      assetsSectionLabel: 'Medical Equipment & Cold Storage',
      assetEntity: 'Ultrasound, X-Ray & Cold Chain Freezers',
      maintenanceEntity: 'Biomedical Calibration & AMC',
    },
    theme: {
      accentHex: '#06B6D4',
      accentLabel: 'Clinical Cyan',
      activeBorderClass: 'border-cyan-400/50',
      activeTextClass: 'text-cyan-400',
      activeBgClass: 'bg-cyan-500/10',
      primaryButtonClass: 'bg-cyan-500 hover:bg-cyan-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-cyan-400/50',
    },
    plannedModules: [],
  },
  realestate_construction: {
    id: 'realestate_construction',
    label: 'Real Estate & Construction',
    code: 'BUILD',
    shortDescription: 'Residential/commercial builders, MEP contractors, and infrastructure developers.',
    defaultTagline: 'Project Sites, RA Bills, Material Consumption & Flat Bookings',
    industryPresets: [
      { id: 'site_contractor', name: 'Civil & EPC Project Contractor', tagline: 'RA Billing, Cement/Steel Consumption & Subcontractor Payables', focus: 'Site material GRN, BOQ items, contractor bills' },
      { id: 'real_estate_builder', name: 'Property Builder & Land Developer', tagline: 'Flat Bookings, Payment Milestone Schedule & Buyer Ledger', focus: 'Booking agreement, payment demand letters, RERA GST' },
    ],
    primaryWorkflows: [
      'Site Material GRN & Consumption Ledger',
      'Running Account (RA) Billing & Subcontractor Bills',
      'Flat / Unit Booking & Payment Demand Schedules',
      'Project Milestone Cash Flow & Working Capital Radar',
    ],
    terminology: {
      workspaceUnit: 'Construction Site / Project',
      customerEntity: 'Property Buyers & Clients',
      catalogEntity: 'BOQ & Construction Materials',
      orderEntity: 'Booking / Work Orders',
      operationsEntity: 'Site Milestones & RA Bills',
      revenueMetricLabel: 'Realized Milestone Billing',
      unitIdentifierLabel: 'RERA Registration Number',
      taxLabel: 'GSTIN / Site TAN',
      manufacturingSectionLabel: 'Site Batching & Precast Fabrication',
      bomEntity: 'BOQ Material Estimator',
      productionOrderEntity: 'Batching Concrete Orders',
      workOrderEntity: 'Subcontractor Work Orders',
      workCenterEntity: 'Batching Plant / Tower Crane',
      rawMaterialEntity: 'Cement, TMT Steel, Sand & Aggregate',
      finishedGoodEntity: 'Completed Structure / Slab Units',
      defaultWorkCenters: ['WC-BATCHING-01', 'WC-FABRICATION-02'],
      calendarSectionLabel: 'Site Milestones & Inspection Calendar',
      eventEntity: 'Slab Pouring & Architect Site Visits',
      activityEntity: 'Contractor Follow-Ups & Demand Letters',
      marketingSectionLabel: 'Project Launch Campaigns',
      campaignEntity: 'Site Visit & Open House Outreach',
      audienceEntity: 'Property Investors & Homebuyers',
      campaignActivityEntity: 'WhatsApp Property Brochures',
      ecommerceSectionLabel: 'Online Booking Portal',
      storefrontCatalogEntity: 'Available Flats, Plots & Commercial Units',
      onlineOrderEntity: 'Token Booking & Downpayment Receipts',
      assetsSectionLabel: 'Heavy Construction Machinery & Fleet',
      assetEntity: 'JCBs, Cranes, Mixers & Generators',
      maintenanceEntity: 'Equipment Servicing & Fuel Audits',
    },
    theme: {
      accentHex: '#F59E0B',
      accentLabel: 'Builder Amber',
      activeBorderClass: 'border-amber-400/50',
      activeTextClass: 'text-amber-400',
      activeBgClass: 'bg-amber-500/10',
      primaryButtonClass: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-amber-400/50',
    },
    plannedModules: [],
  },
  education_coaching: {
    id: 'education_coaching',
    label: 'Education & Coaching Academies',
    code: 'EDU',
    shortDescription: 'Schools, colleges, competitive exam coaching institutes, and skill academies.',
    defaultTagline: 'Student Roster, Batch Timetables, Fee Receipts & Faculty Payroll',
    industryPresets: [
      { id: 'coaching_academy', name: 'IIT/NEET & Competitive Exam Academy', tagline: 'Batch Timetables, Installment Fee Receipts & Test Scores', focus: 'Student admission, installment alerts, batch schedule' },
      { id: 'private_school', name: 'K-12 School & Vocational College', tagline: 'Term Fees, Bus Route Logistics & Faculty Attendance', focus: 'Term fee invoices, salary slips, library assets' },
    ],
    primaryWorkflows: [
      'Student Admission & Enrolment',
      'Term & Monthly Fee Receipt Generation',
      'Batch Schedule & Class Attendance Tracking',
      'Faculty & Staff Payroll with Attendance Proration',
    ],
    terminology: {
      workspaceUnit: 'School / Academy Branch',
      customerEntity: 'Students & Parents',
      catalogEntity: 'Courses & Fee Packages',
      orderEntity: 'Enrolment Applications',
      operationsEntity: 'Batch Schedule & Attendance',
      revenueMetricLabel: 'Realized Fee Collections',
      unitIdentifierLabel: 'Academy Affiliation Code',
      taxLabel: 'GSTIN / Exempt Code',
      manufacturingSectionLabel: 'Course Material & Study Kit Production',
      bomEntity: 'Course Material Kit Assembly',
      productionOrderEntity: 'Study Material Printing Orders',
      workOrderEntity: 'Kit Dispatch Work Orders',
      workCenterEntity: 'Academy Printing & Binding Cell',
      rawMaterialEntity: 'Paper, Binders & Digital Storage',
      finishedGoodEntity: 'Printed Study Modules & Mock Tests',
      defaultWorkCenters: ['WC-PRINT-01', 'WC-DISPATCH-02'],
      calendarSectionLabel: 'Batch Schedule & Exam Calendar',
      eventEntity: 'Class Lectures, Mock Tests & Parent Meetings',
      activityEntity: 'Fee Payment Reminders & Student Follow-Ups',
      marketingSectionLabel: 'Admission & Webinar Campaigns',
      campaignEntity: 'Scholarship Test Outreach',
      audienceEntity: 'Prospective Students & Parents',
      campaignActivityEntity: 'WhatsApp Admission Notifications',
      ecommerceSectionLabel: 'Online Fee Payment Portal',
      storefrontCatalogEntity: 'Published Courses & Test Series',
      onlineOrderEntity: 'Online Course & Test Series Enrolments',
      assetsSectionLabel: 'Campus IT & Classroom Assets',
      assetEntity: 'Smart Boards, Projectors & Lab Laptops',
      maintenanceEntity: 'IT Maintenance & Campus AMC',
    },
    theme: {
      accentHex: '#10B981',
      accentLabel: 'Academy Emerald',
      activeBorderClass: 'border-emerald-400/50',
      activeTextClass: 'text-emerald-400',
      activeBgClass: 'bg-emerald-500/10',
      primaryButtonClass: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-emerald-400/50',
    },
    plannedModules: [],
  },
  logistics_transport: {
    id: 'logistics_transport',
    label: 'Logistics, Fleet & Transport',
    code: 'LOGISTICS',
    shortDescription: 'Goods transporters, 3PL warehouses, courier dispatchers, and fleet operators.',
    defaultTagline: 'Fleet Roster, LR / Waybill Invoices, Fuel Receipts & Driver Allowances',
    industryPresets: [
      { id: 'fleet_goods_transport', name: 'Goods Transport & Heavy Fleet Operator', tagline: 'Lorry Receipts (LR), Trip Sheets, Toll/Fuel Expenses & POD', focus: 'LR billing, trip profitability, driver advances' },
      { id: 'courier_3pl', name: 'Courier Express & 3PL Fulfillment', tagline: 'Consignment Tracking, Manifest Invoicing & COD Settlements', focus: 'Awb manifest, parcel dispatch, COD reconciliation' },
    ],
    primaryWorkflows: [
      'Lorry Receipt (LR) & Freight Invoicing',
      'Driver Advances, Toll & Fuel Expense Ledger',
      'Proof of Delivery (POD) & Customer Settlement',
      'Vehicle Maintenance & Fitness Certificate Audit',
    ],
    terminology: {
      workspaceUnit: 'Transport Hub / Depot',
      customerEntity: 'Shippers & Consignees',
      catalogEntity: 'Freight Routes & Weight Tariffs',
      orderEntity: 'Consignment / Lorry Receipts (LR)',
      operationsEntity: 'Trip Manifest & POD Tracking',
      revenueMetricLabel: 'Realized Freight Invoicing',
      unitIdentifierLabel: 'Motor Transport Reg Number',
      taxLabel: 'GSTIN / Transport License',
      manufacturingSectionLabel: 'Fleet Servicing & Body Fabrication',
      bomEntity: 'Vehicle Maintenance Kits',
      productionOrderEntity: 'Fleet Overhaul Orders',
      workOrderEntity: 'Garage Repair Work Orders',
      workCenterEntity: 'Fleet Garage & Workshop',
      rawMaterialEntity: 'Engine Oil, Tyres & Spare Parts',
      finishedGoodEntity: 'Serviced Vehicles & Certified Fleet',
      defaultWorkCenters: ['WC-GARAGE-01', 'WC-TYRE-02'],
      calendarSectionLabel: 'Trip Dispatch & Route Schedule',
      eventEntity: 'Fleet Departures & Delivery Milestones',
      activityEntity: 'Driver Call Follow-Ups & POD Verification',
      marketingSectionLabel: 'Corporate Shipper Campaigns',
      campaignEntity: 'Freight Rate Outreach & Contract Bids',
      audienceEntity: 'Corporate Manufacturers & Traders',
      campaignActivityEntity: 'WhatsApp Rate Card Shares',
      ecommerceSectionLabel: 'Shipper Booking Portal',
      storefrontCatalogEntity: 'Standard Freight Routes & Truck Loads',
      onlineOrderEntity: 'Online Freight & Truck Booking Orders',
      assetsSectionLabel: 'Fleet Trucks, Trailers & Vans',
      assetEntity: 'Trucks, Trailers, Containers & Forklifts',
      maintenanceEntity: 'Vehicle Fitness, Pollution & Insurance AMC',
    },
    theme: {
      accentHex: '#EC4899',
      accentLabel: 'Transport Pink',
      activeBorderClass: 'border-pink-400/50',
      activeTextClass: 'text-pink-400',
      activeBgClass: 'bg-pink-500/10',
      primaryButtonClass: 'bg-pink-500 hover:bg-pink-400 text-slate-950',
      focusRingClass: 'focus-visible:ring-pink-400/50',
    },
    plannedModules: [],
  },
};

export const registerBusinessType = (type: string, config: BusinessTypeConfig) => {
  BUSINESS_TYPE_CATALOG[type] = config;
};

export const BUSINESS_TYPE_LIST: BusinessTypeConfig[] = Object.values(BUSINESS_TYPE_CATALOG);

export function getBusinessTypeConfig(type: BusinessType): BusinessTypeConfig {
  return BUSINESS_TYPE_CATALOG[type] ?? BUSINESS_TYPE_CATALOG.technology;
}
