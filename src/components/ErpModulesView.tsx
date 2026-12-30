import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ClipboardCheck,
  Download,
  Edit2,
  Eye,
  History,
  Lock,
  Plus,
  Printer,
  Search,
  Send,
  ShoppingCart,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { WorkforceOpsModal } from './WorkforceOpsModal';
import { InventoryAuditModal } from './InventoryAuditModal';
import { GrowthInsightsDashboard } from './GrowthInsightsDashboard';
import { auth } from '../lib/firebase';
import { askAiAssistant, checkAiProviderStatus } from '../services/gemini';
import { useTenant } from '../context/TenantContext';
import { hasPermission } from '../security/primitives';
import { generateSafeCsvContent } from '../services/csvDataService';
import {
  formatInr,
  formatIndianDate,
  formatIndianDateTime,
  calculateGstBreakdown,
  COMMON_GST_RATES,
  detectSupplyTypeFromRecord,
  validateGstin,
  validateIndianInvoiceNumber,
  generateWhatsAppPaymentReminder,
  roundToTwoDecimals,
  type GstSupplyType,
} from '../lib/indiaBusiness';
import { CsvImportModal } from './CsvImportModal';
import { UpiPaymentQrModal } from './UpiPaymentQrModal';
import { GstReturnSummaryModal } from './GstReturnSummaryModal';
import { NexvoraLogo } from './ui/NexvoraLogo';
import {
  getModuleFormConfig,
  type AiActionProposalPayload,
  type AiCreationProposal,
  type ModuleFormConfig,
} from '../services/aiActionService';
import {
  convertLeadToCustomer,
  convertQuoteToOrderAndInvoice,
  createAttendanceRecord,
  createWorkspaceRecord,
  deleteWorkspaceRecord,
  executePosCheckout,
  executeWarehouseTransfer,
  receivePurchaseOrderWithGrnAndBill,
  runRecurringInvoiceCycle,
  settleInvoicePayment,
  settleVendorBillPayment,
  updateWorkspaceRecord,
} from '../services/erpService';
import { scheduleLeadFollowUp, updateLeadStage } from '../services/crmService';
import {
  CreateLeadModal,
  EditLeadModal,
  ScheduleFollowUpModal,
  CompleteFollowUpModal,
  LeadDetailDrawer,
} from './CrmLeadModals';
import { computeCampaignPortfolioAnalytics } from '../services/marketingCampaignService';
import { evaluateEcommerceAnalytics } from '../services/ecommerceOrderService';
import { evaluateAssetPortfolioKpis } from '../services/assetManagementService';
import { analyzeInventoryIntegrity, type InventoryAuditReport } from '../services/inventoryIntegrityService';
import {
  calculateEmployeePayrollSlip,
  approvePayrollSlip,
  disbursePayrollPayment,
  reviewTaskExecution,
} from '../services/payrollService';
import type {
  NavigationSectionId,
  RecordModuleType,
  WorkspaceRecord,
} from '../types/domain';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import {
  consumeMonthlyAiQueryQuota,
  getMonthlyAiQueryUsage,
} from '../services/aiMonthlyQuotaService';
import { SubscriptionUpgradeGate } from './ui/SubscriptionUpgradeGate';
import {
  ConfirmConsequentialModal,
  ConfirmDestructiveModal,
  EmptyStatePanel,
  type EmptyStateVariant,
  FilterToolbar,
  KpiCard,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
  TableSkeleton,
} from './ui/DesignSystem';

interface ErpModulesViewProps {
  section: NavigationSectionId;
  onSelectSection?: (section: NavigationSectionId) => void;
  quickCreateNonce?: number;
}

interface SectionConfig {
  title: string;
  subtitle: string;
  tabs: {
    module: RecordModuleType;
    label: string;
    codePrefix: string;
    defaultStatus: string;
    statusOptions: string[];
    amountLabel: string;
    taxLabel: string;
    qtyLabel: string;
    partyLabel: string;
  }[];
}

export const ErpModulesView: React.FC<ErpModulesViewProps> = ({
  section,
  onSelectSection,
  quickCreateNonce,
}) => {
  const {
    user,
    activeWorkspace,
    businessConfig,
    records,
    recordsLoading,
    members,
    auditLogs,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [inventoryAuditReport, setInventoryAuditReport] = useState<InventoryAuditReport | null>(null);

  const handleRunInventoryAudit = () => {
    const report = analyzeInventoryIntegrity(records);
    setInventoryAuditReport(report);
    if (report.totalDiscrepanciesFound > 0) {
      notify('warning', 'Inventory Audit', `Found ${report.totalDiscrepanciesFound} SKUs with unexplained discrepancies totaling ${activeWorkspace?.currency || ''} ${report.totalDiscrepancyValue.toLocaleString()}.`);
    } else {
      notify('info', 'Inventory Audit', 'No unexplained discrepancies found. Ledger matches product balances.');
    }
  };

  const entitlements = useMemo(
    () =>
      getPlanEntitlements(
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus
      ),
    [activeWorkspace?.planId, activeWorkspace?.subscriptionStatus]
  );

  const sectionConfig = useMemo<SectionConfig>(() => {
    const t = businessConfig.terminology;
    const gstIncluded = entitlements.gstInvoicingIncluded;
    switch (section) {
      case 'crm':
        return {
          title: `${t.customerEntity} & CRM Opportunity Pipeline`,
          subtitle: 'Manage customer accounts, deal stages, and 1-click lead-to-customer conversion.',
          tabs: [
            {
              module: 'customer',
              label: t.customerEntity,
              codePrefix: 'CUST',
              defaultStatus: 'Active',
              statusOptions: ['Active', 'Onboarding', 'VIP Account', 'Inactive'],
              amountLabel: 'Lifetime Value',
              taxLabel: 'Credit Limit',
              qtyLabel: 'Active Contracts',
              partyLabel: 'Primary Contact Person',
            },
            {
              module: 'lead',
              label: 'CRM Deals & Leads',
              codePrefix: 'LEAD',
              defaultStatus: 'Qualified',
              statusOptions: [
                'New Inquiry',
                'Qualified',
                'Proposal Sent',
                'Negotiation',
                'Closed Won',
                'Closed Lost',
              ],
              amountLabel: 'Estimated Deal Value',
              taxLabel: 'Expected GST',
              qtyLabel: 'Deal Units',
              partyLabel: 'Prospect Organization',
            },
          ],
        };
      case 'inventory':
        return {
          title: `${t.catalogEntity}, Multi-Warehouse & Batch Tracking`,
          subtitle: 'FEFO/FIFO batch tracking, warehouse bin stock levels, and immutable stock movement ledger.',
          tabs: [
            {
              module: 'product',
              label: t.catalogEntity,
              codePrefix: 'SKU',
              defaultStatus: 'Active',
              statusOptions: ['Active', 'Low Stock', 'Out of Stock', 'Quarantined'],
              amountLabel: 'Selling Price',
              taxLabel: 'Unit Cost',
              qtyLabel: 'Current Stock Qty',
              partyLabel: 'Primary Supplier',
            },
            {
              module: 'stock_movement',
              label: 'Warehouse Movement Ledger',
              codePrefix: 'MOV',
              defaultStatus: 'Stock In (+)',
              statusOptions: ['Stock In (+)', 'Stock Out (-)', 'Transfer (WH)', 'Cycle Count (=)'],
              amountLabel: 'Movement Valuation',
              taxLabel: 'Cost Basis',
              qtyLabel: 'Moved Qty',
              partyLabel: 'Operator / Counterparty',
            },
          ],
        };
      case 'sales_pos':
        return {
          title: `Quotations, ${t.orderEntity} & Point of Sale (POS)`,
          subtitle: 'Commercial proposals, fulfillment tracking, and instant POS counter checkout with stock deduction.',
          tabs: [
            {
              module: 'quotation',
              label: 'Commercial Quotations',
              codePrefix: 'QT',
              defaultStatus: 'Sent',
              statusOptions: ['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'],
              amountLabel: 'Net Subtotal',
              taxLabel: gstIncluded ? 'GST Amount (18%)' : 'Tax (Starter: Non-GST ₹0)',
              qtyLabel: 'Line Units',
              partyLabel: 'Customer Name',
            },
            {
              module: 'sales_order',
              label: t.orderEntity,
              codePrefix: 'SO',
              defaultStatus: 'Confirmed',
              statusOptions: ['Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled'],
              amountLabel: 'Order Subtotal',
              taxLabel: gstIncluded ? 'GST Amount' : 'Tax (Starter: Non-GST)',
              qtyLabel: 'Ordered Qty',
              partyLabel: 'Customer Name',
            },
            {
              module: 'pos_receipt',
              label: 'POS Register Receipts',
              codePrefix: 'POS',
              defaultStatus: 'Completed',
              statusOptions: ['Completed', 'Refunded'],
              amountLabel: 'Net Bill',
              taxLabel: gstIncluded ? 'GST Tax' : 'Tax (Starter: Non-GST)',
              qtyLabel: 'Items Count',
              partyLabel: 'Walk-In / Customer',
            },
          ],
        };
      case 'invoicing':
        return {
          title: gstIncluded
            ? 'GST Tax Invoicing, Settlements & Recurring Retainers'
            : 'Basic Billing, Invoices & Payment Receipts',
          subtitle: gstIncluded
            ? 'Commercial tax invoices, payment settlements, printable tax receipts, and recurring billing schedules.'
            : 'Basic customer bills and payment receipts (GST tax invoicing, e-GST split & GSTR returns unlock on Growth ₹899/mo).',
          tabs: [
            {
              module: 'invoice',
              label: gstIncluded ? 'GST Tax Invoices' : 'Basic Bills & Invoices',
              codePrefix: 'INV',
              defaultStatus: 'Sent',
              statusOptions: ['Draft', 'Sent', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled'],
              amountLabel: gstIncluded ? 'Taxable Subtotal' : 'Bill Subtotal',
              taxLabel: gstIncluded ? 'Output GST' : 'Tax (Starter: Non-GST ₹0)',
              qtyLabel: 'Billed Units',
              partyLabel: 'Billed Customer',
            },
            {
              module: 'recurring_schedule',
              label: 'Recurring Retainer Schedules',
              codePrefix: 'REC',
              defaultStatus: 'Active',
              statusOptions: ['Active', 'Paused', 'Completed', 'Cancelled'],
              amountLabel: 'Cycle Base Amount',
              taxLabel: gstIncluded ? 'Cycle GST' : 'Tax (Starter: Non-GST)',
              qtyLabel: 'Completed Cycles',
              partyLabel: 'Retained Client',
            },
          ],
        };
      case 'purchasing':
        return {
          title: 'Purchasing, Vendors, GRN & 3-Way Bill Matching',
          subtitle: 'Supplier directory, purchase orders, goods receipt notes (GRN), and automated PO-GRN-Bill matching.',
          tabs: [
            {
              module: 'purchase_order',
              label: 'Purchase Orders (PO)',
              codePrefix: 'PO',
              defaultStatus: 'Confirmed',
              statusOptions: ['Draft', 'Sent', 'Confirmed', 'Received', 'Cancelled'],
              amountLabel: 'PO Net Cost',
              taxLabel: 'Input GST',
              qtyLabel: 'Ordered Qty',
              partyLabel: 'Supplier / Vendor',
            },
            {
              module: 'grn',
              label: 'Goods Receipt Notes (GRN)',
              codePrefix: 'GRN',
              defaultStatus: 'Accepted',
              statusOptions: ['Accepted', 'Partial Reject', 'Quarantined'],
              amountLabel: 'Received Value',
              taxLabel: 'Input Tax',
              qtyLabel: 'Accepted Qty',
              partyLabel: 'Supplier / Vendor',
            },
            {
              module: 'vendor_bill',
              label: '3-Way Matched Vendor Bills',
              codePrefix: 'VB',
              defaultStatus: 'Approved (3-Way Matched)',
              statusOptions: ['Pending Review', 'Exception Hold', 'Approved (3-Way Matched)', 'Paid'],
              amountLabel: 'Billed Subtotal',
              taxLabel: 'Input GST Credit',
              qtyLabel: 'Billed Qty',
              partyLabel: 'Vendor Payee',
            },
            {
              module: 'vendor',
              label: 'Vendor Directory',
              codePrefix: 'VND',
              defaultStatus: 'Preferred Partner',
              statusOptions: ['Preferred Partner', 'Active', 'On Hold'],
              amountLabel: 'Total Purchased',
              taxLabel: 'Credit Terms (Days)',
              qtyLabel: 'Active POs',
              partyLabel: 'Account Rep',
            },
          ],
        };
      case 'accounting':
        return {
          title: 'Expenses, Double-Entry General Ledger & Financial Statements',
          subtitle: 'Strict balanced Debit/Credit journals, Trial Balance, Profit & Loss (P&L), and GST reconciliation.',
          tabs: [
            {
              module: 'journal_entry',
              label: 'Double-Entry Journal Register',
              codePrefix: 'JRN',
              defaultStatus: 'Posted',
              statusOptions: ['Posted', 'Reconciled'],
              amountLabel: 'Total Debit (Dr)',
              taxLabel: 'Total Credit (Cr)',
              qtyLabel: 'Journal Lines',
              partyLabel: 'Counterparty / Ref',
            },
            {
              module: 'expense',
              label: 'Operating Expense Vouchers',
              codePrefix: 'EXP',
              defaultStatus: 'Paid & Settled',
              statusOptions: ['Paid & Settled', 'Pending Approval', 'Reimbursable'],
              amountLabel: 'Net Expense',
              taxLabel: 'Input GST',
              qtyLabel: 'Voucher Count',
              partyLabel: 'Payee / Vendor',
            },
          ],
        };
      case 'hr_projects':
        return {
          title: `Workforce HR, ${t.operationsEntity} & Kanban Tasks`,
          subtitle: 'Employee payroll & attendance roster, client projects, and Kanban execution tasks.',
          tabs: [
            {
              module: 'employee',
              label: 'Employees & Payroll',
              codePrefix: 'EMP',
              defaultStatus: 'Active',
              statusOptions: ['Active', 'Probation', 'On Leave', 'Alumni'],
              amountLabel: 'Monthly Base Pay',
              taxLabel: 'Allowances',
              qtyLabel: 'Days Present',
              partyLabel: 'Reporting Manager',
            },
            {
              module: 'project',
              label: 'Projects Portfolio',
              codePrefix: 'PRJ',
              defaultStatus: 'Active',
              statusOptions: ['Planning', 'Active', 'On Hold', 'Completed'],
              amountLabel: 'Allocated Budget',
              taxLabel: 'Spent to Date',
              qtyLabel: 'Milestone Count',
              partyLabel: 'Project Lead',
            },
            {
              module: 'task',
              label: 'Execution Tasks',
              codePrefix: 'TSK',
              defaultStatus: 'In Progress',
              statusOptions: ['To Do', 'In Progress', 'In Review / QA', 'Done'],
              amountLabel: 'Estimated Hours',
              taxLabel: 'Logged Hours',
              qtyLabel: 'Sprint Points',
              partyLabel: 'Assignee',
            },
            {
              module: 'attendance',
              label: 'Attendance Roster',
              codePrefix: 'ATT',
              defaultStatus: 'Present',
              statusOptions: ['Present', 'Absent', 'Half Day', 'Late'],
              amountLabel: 'Worked Hours',
              taxLabel: 'Overtime',
              qtyLabel: 'Shift ID',
              partyLabel: 'Employee Name',
            },
            {
              module: 'payroll_slip',
              label: 'Payroll Slips',
              codePrefix: 'PAY',
              defaultStatus: 'Calculated',
              statusOptions: ['Calculated', 'Approved', 'Paid', 'Cancelled'],
              amountLabel: 'Net Payable',
              taxLabel: 'Deductions',
              qtyLabel: 'Days Present',
              partyLabel: 'Employee Name',
            },
          ],
        };
      case 'documents_helpdesk':
        return {
          title: 'Multi-Tenant Document Vault & Customer Helpdesk SLA',
          subtitle: 'RBAC-classified compliance files, version history, and priority P0–P3 SLA support tickets.',
          tabs: [
            {
              module: 'document',
              label: 'Document & File Vault',
              codePrefix: 'DOC',
              defaultStatus: 'Verified v1',
              statusOptions: ['Verified v1', 'Verified v2', 'Confidential Lock', 'Archived'],
              amountLabel: 'File Size (KB)',
              taxLabel: 'Version #',
              qtyLabel: 'Linked Records',
              partyLabel: 'Document Owner',
            },
            {
              module: 'support_ticket',
              label: 'Helpdesk SLA Tickets',
              codePrefix: 'TKT',
              defaultStatus: 'In Progress',
              statusOptions: ['Open / New', 'In Progress', 'Awaiting Customer', 'Resolved', 'Closed'],
              amountLabel: 'SLA Target (Hours)',
              taxLabel: 'Elapsed (Hours)',
              qtyLabel: 'Thread Replies',
              partyLabel: 'Customer Contact',
            },
            {
              module: 'automation_rule',
              label: 'Automation Workflows',
              codePrefix: 'AUTO',
              defaultStatus: 'Active',
              statusOptions: ['Active', 'Paused'],
              amountLabel: 'Trigger Threshold',
              taxLabel: 'Error Count',
              qtyLabel: 'Total Runs',
              partyLabel: 'Owner Module',
            },
          ],
        };
      default:
        return {
          title: 'Executive BI Reports, Campaign Attribution & Grounded AI Assistant',
          subtitle:
            'Cross-module revenue & marketing ROI analytics, CSV export, and server-routed grounded AI intelligence.',
          tabs: [
            {
              module: 'invoice',
              label: 'Receivables & Revenue BI',
              codePrefix: 'INV',
              defaultStatus: 'Paid',
              statusOptions: ['Paid', 'Sent', 'Overdue'],
              amountLabel: 'Net Revenue',
              taxLabel: 'Output GST',
              qtyLabel: 'Units',
              partyLabel: 'Customer',
            },
            {
              module: 'campaign',
              label: 'Marketing & Campaign ROI BI',
              codePrefix: 'CMP',
              defaultStatus: 'Active',
              statusOptions: ['Draft', 'Planned', 'Active', 'Paused', 'Completed', 'Archived'],
              amountLabel: 'Allocated Budget',
              taxLabel: 'Actual Spend',
              qtyLabel: 'Leads Generated',
              partyLabel: 'Campaign Owner',
            },
          ],
        };
    }
  }, [section, businessConfig, entitlements.gstInvoicingIncluded]);

  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const safeTabIdx = activeTabIdx < sectionConfig.tabs.length ? activeTabIdx : 0;
  const activeTab = sectionConfig.tabs[safeTabIdx];

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [timeFilter, setTimeFilter] = useState<'ALL' | '7D' | '30D' | '90D' | 'YEAR'>('ALL');
  const [valueFilter, setValueFilter] = useState<'ALL' | 'HAS_BALANCE' | 'HIGH_VALUE'>('ALL');
  const [sortOrder, setSortOrder] = useState<'NEWEST' | 'OLDEST' | 'AMOUNT_DESC' | 'TITLE_ASC'>('NEWEST');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [printRecord, setPrintRecord] = useState<WorkspaceRecord | null>(null);
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<WorkspaceRecord | null>(null);
  const [deletingRecord, setDeletingRecord] = useState(false);
  const [busyAttendanceId, setBusyAttendanceId] = useState<string | null>(null);
  const [consequentialAction, setConsequentialAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'emerald' | 'sky' | 'amber';
    record: WorkspaceRecord;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Create / Edit form state
  const [editingRecord, setEditingRecord] = useState<WorkspaceRecord | null>(null);
  const [createModalModuleOverride, setCreateModalModuleOverride] = useState<ModuleFormConfig | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('medium');
  const [dateIso, setDateIso] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('10000');
  const [taxAmount, setTaxAmount] = useState('1800');
  const [quantity, setQuantity] = useState('1');
  const [minThreshold, setMinThreshold] = useState('10');
  const [partyName, setPartyName] = useState('');
  const [partyEmail, setPartyEmail] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [gstSupplyType, setGstSupplyType] = useState<GstSupplyType>('intra_state');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Fast POS state
  const [posSkuId, setPosSkuId] = useState('');
  const [posQty, setPosQty] = useState(1);
  const [posCustomer, setPosCustomer] = useState('Walk-In Counter Customer');
  const [posMethod, setPosMethod] = useState('UPI / Instant QR');

  // Grounded AI Assistant state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiResponse, setAiResponse] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiProviderConfigured, setAiProviderConfigured] = useState<boolean | null>(null);
  const [aiActionProposal, setAiActionProposal] = useState<AiActionProposalPayload | null>(null);

  // Modal states: CSV, Instant UPI QR, and GST Returns
  const [showImportModal, setShowImportModal] = useState(false);
  const [showUpiModal, setShowUpiModal] = useState(false);
  const [selectedUpiRecord, setSelectedUpiRecord] = useState<WorkspaceRecord | null>(null);
  const [showGstReturnModal, setShowGstReturnModal] = useState(false);

  // CRM Lead & Follow-Up modals state
  const [showCreateLeadModal, setShowCreateLeadModal] = useState(false);
  const [selectedLeadForDetail, setSelectedLeadForDetail] = useState<WorkspaceRecord | null>(null);
  const [selectedLeadForEdit, setSelectedLeadForEdit] = useState<WorkspaceRecord | null>(null);
  const [selectedLeadForFollowUp, setSelectedLeadForFollowUp] = useState<WorkspaceRecord | null>(null);
  const [selectedFollowUpToComplete, setSelectedFollowUpToComplete] = useState<{
    lead: WorkspaceRecord;
    followUp: WorkspaceRecord;
  } | null>(null);
  const [crmLeadFilter, setCrmLeadFilter] = useState<'ALL' | 'DUE_TODAY' | 'OVERDUE' | 'HIGH_VALUE' | 'OPEN'>('ALL');
  const [showWorkforceOpsModal, setShowWorkforceOpsModal] = useState(false);
  const [showInventoryAuditModal, setShowInventoryAuditModal] = useState(false);

  // Auto-open primary creation form when triggered from Dashboard Quick Actions
  useEffect(() => {
    if (!quickCreateNonce || !activeWorkspace || !securityContext) return;
    if (!hasPermission(effectiveRole, 'module:write') || securityContext.isReadOnly) return;
    setActiveTabIdx(0);
    setEditingRecord(null);
    setCreateModalModuleOverride(null);
    setCodeInput('');
    setTitle('');
    setSubtitle('');
    setCategory(businessConfig.terminology.workspaceUnit);
    setStatus(sectionConfig.tabs[0].defaultStatus);
    setPriority('medium');
    setDateIso(new Date().toISOString().slice(0, 10));
    setAmount(sectionConfig.tabs[0].module === 'journal_entry' ? '15000' : '10000');
    setTaxAmount(sectionConfig.tabs[0].module === 'journal_entry' ? '15000' : '1800');
    setQuantity('1');
    setMinThreshold('10');
    setPartyName('');
    setPartyEmail('');
    setReferenceCode('');
    setGstSupplyType('intra_state');
    setNotes('');
    setShowCreateModal(true);
  }, [quickCreateNonce]);

  const getRecordTimestamp = (r: WorkspaceRecord): number => {
    if (r.dateIso) {
      const t = new Date(r.dateIso).getTime();
      if (!isNaN(t) && t > 0) return t;
    }
    if (
      r.createdAt &&
      typeof r.createdAt === 'object' &&
      'toMillis' in (r.createdAt as Record<string, unknown>)
    ) {
      return (r.createdAt as { toMillis: () => number }).toMillis();
    }
    return 0;
  };

  const moduleRecords = useMemo(() => {
    const list = records.filter((r) => r.module === activeTab.module);
    const now = Date.now();
    const todayIso = new Date().toISOString().slice(0, 10);
    const filtered = list.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;

      // Special CRM Lead Filter
      if (section === 'crm' && activeTab.module === 'lead') {
        if (crmLeadFilter === 'OPEN' && (r.status === 'Closed Won' || r.status === 'Closed Lost')) return false;
        if (crmLeadFilter === 'HIGH_VALUE' && (r.amount || 0) < 100000) return false;
        if (crmLeadFilter === 'DUE_TODAY') {
          const leadFollowUps = records.filter(
            (t) => t.module === 'task' && t.referenceCode === r.recordId && t.status === 'Pending'
          );
          const hasTaskToday = leadFollowUps.some((t) => t.dateIso === todayIso);
          const isLeadTargetToday = r.dateIso === todayIso;
          if (!hasTaskToday && !isLeadTargetToday) return false;
        }
        if (crmLeadFilter === 'OVERDUE') {
          if (r.status === 'Closed Won' || r.status === 'Closed Lost') return false;
          const leadFollowUps = records.filter(
            (t) => t.module === 'task' && t.referenceCode === r.recordId && t.status === 'Pending'
          );
          const hasOverdueTask = leadFollowUps.some((t) => t.dateIso < todayIso);
          const isOverdueLead = r.dateIso && r.dateIso < todayIso;
          if (!hasOverdueTask && !isOverdueLead) return false;
        }
      }

      // Time horizon filter
      if (timeFilter !== 'ALL') {
        const recordTime = getRecordTimestamp(r);
        if (recordTime > 0) {
          const diffDays = (now - recordTime) / (1000 * 60 * 60 * 24);
          if (timeFilter === '7D' && diffDays > 7) return false;
          if (timeFilter === '30D' && diffDays > 30) return false;
          if (timeFilter === '90D' && diffDays > 90) return false;
          if (timeFilter === 'YEAR' && diffDays > 365) return false;
        }
      }

      // Value filter
      if (valueFilter === 'HAS_BALANCE' && (r.balance || 0) <= 0) return false;
      if (valueFilter === 'HIGH_VALUE' && (r.amount || 0) < 10000) return false;

      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.partyName.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.notes && r.notes.toLowerCase().includes(q))
      );
    });

    // Sort order
    return [...filtered].sort((a, b) => {
      if (sortOrder === 'OLDEST') {
        return getRecordTimestamp(a) - getRecordTimestamp(b);
      }
      if (sortOrder === 'AMOUNT_DESC') {
        return (b.amount || 0) - (a.amount || 0);
      }
      if (sortOrder === 'TITLE_ASC') {
        return a.title.localeCompare(b.title);
      }
      // default: NEWEST
      return getRecordTimestamp(b) - getRecordTimestamp(a);
    });
  }, [records, activeTab.module, statusFilter, timeFilter, valueFilter, sortOrder, searchQuery, section, crmLeadFilter]);

  const productsList = useMemo(
    () => records.filter((r) => r.module === 'product'),
    [records]
  );

  const customersList = useMemo(
    () => records.filter((r) => r.module === 'customer'),
    [records]
  );

  const vendorsList = useMemo(
    () => records.filter((r) => r.module === 'vendor'),
    [records]
  );

  const accountingSummary = useMemo(() => {
    const journals = records.filter((r) => r.module === 'journal_entry');
    const totalDebits =
      Math.round(journals.reduce((acc, j) => acc + j.amount, 0) * 100) / 100;
    const totalCredits =
      Math.round(journals.reduce((acc, j) => acc + j.taxAmount, 0) * 100) / 100;
    const invoices = records.filter(
      (r) =>
        r.module === 'invoice' &&
        r.status !== 'Cancelled' &&
        r.status !== 'Void' &&
        r.status !== 'Draft'
    );
    const outputGst =
      Math.round(invoices.reduce((acc, i) => acc + i.taxAmount, 0) * 100) / 100;
    const expenses = records.filter(
      (r) =>
        (r.module === 'expense' || r.module === 'vendor_bill') &&
        r.status !== 'Cancelled' &&
        r.status !== 'Void'
    );
    const inputGst =
      Math.round(expenses.reduce((acc, e) => acc + e.taxAmount, 0) * 100) / 100;
    return {
      totalDebits,
      totalCredits,
      isBalanced: Math.abs(totalDebits - totalCredits) < 0.01,
      outputGst,
      inputGst,
      netGstPayable: Math.round((outputGst - inputGst) * 100) / 100,
    };
  }, [records]);

  const campaignAnalytics = useMemo(
    () => computeCampaignPortfolioAnalytics(records),
    [records]
  );

  const ecommerceAnalytics = useMemo(
    () => evaluateEcommerceAnalytics(records),
    [records]
  );

  const assetKpis = useMemo(
    () => evaluateAssetPortfolioKpis(records),
    [records]
  );

  if (!activeWorkspace || !securityContext) return null;

  const canWrite =
    hasPermission(effectiveRole, 'module:write') && !securityContext.isReadOnly;
  const canDelete =
    hasPermission(effectiveRole, 'workspace:update') && !securityContext.isReadOnly;

  const effectiveCreateConfig = createModalModuleOverride || activeTab;

  const isInventoryAtLimit =
    Number.isFinite(entitlements.maxInventoryItems) &&
    productsList.length >= entitlements.maxInventoryItems;

  const [aiQuotaVersion, setAiQuotaVersion] = useState(0);
  const aiMonthlyUsage = useMemo(
    () =>
      getMonthlyAiQueryUsage(
        activeWorkspace.workspaceId,
        activeWorkspace.planId,
        activeWorkspace.subscriptionStatus,
        records
      ),
    [
      activeWorkspace.workspaceId,
      activeWorkspace.planId,
      activeWorkspace.subscriptionStatus,
      records,
      aiQuotaVersion,
    ]
  );

  const handleOpenCreate = () => {
    if (section === 'crm' && activeTab.module === 'lead') {
      setShowCreateLeadModal(true);
      return;
    }
    if (activeTab.module === 'product' && isInventoryAtLimit) {
      notifyError(
        new Error(
          `Starter inventory limit reached (${productsList.length}/${entitlements.maxInventoryItems} items). Upgrade to NEXVORA Growth (₹899/mo) for Unlimited Inventory.`
        )
      );
      return;
    }
    setEditingRecord(null);
    setCreateModalModuleOverride(null);
    setCodeInput('');
    setTitle('');
    setSubtitle('');
    setCategory(businessConfig.terminology.workspaceUnit);
    setStatus(activeTab.defaultStatus);
    setPriority('medium');
    setDateIso(new Date().toISOString().slice(0, 10));
    setAmount(activeTab.module === 'journal_entry' ? '15000' : '10000');
    const isStarterNonGstModule =
      !entitlements.gstInvoicingIncluded &&
      (activeTab.module === 'invoice' ||
        activeTab.module === 'quotation' ||
        activeTab.module === 'sales_order' ||
        activeTab.module === 'recurring_schedule');
    setTaxAmount(
      activeTab.module === 'journal_entry'
        ? '15000'
        : isStarterNonGstModule
          ? '0'
          : '1800'
    );
    setQuantity('1');
    setMinThreshold('10');
    setPartyName('');
    setPartyEmail('');
    setReferenceCode('');
    setGstSupplyType('intra_state');
    setNotes('');
    setShowCreateModal(true);
  };

  const handleOpenEdit = (rec: WorkspaceRecord) => {
    const modConfig = getModuleFormConfig(rec.module, businessConfig.terminology);
    const detected = detectSupplyTypeFromRecord(rec, validateGstin(activeWorkspace.taxId || '').stateCode || '27');
    setEditingRecord(rec);
    setCreateModalModuleOverride(modConfig);
    setCodeInput(rec.code || '');
    setTitle(rec.title || '');
    setSubtitle(rec.subtitle || '');
    setCategory(rec.category || 'General');
    setStatus(rec.status || modConfig.defaultStatus);
    setPriority(rec.priority || 'medium');
    setDateIso((rec.dateIso || new Date().toISOString().slice(0, 10)).slice(0, 10));
    setAmount(String(rec.amount ?? 0));
    setTaxAmount(String(rec.taxAmount ?? 0));
    setQuantity(String(rec.quantity ?? 1));
    setMinThreshold(String(rec.minThreshold ?? 0));
    setPartyName(rec.partyName || '');
    setPartyEmail(rec.partyEmail || '');
    setReferenceCode(rec.referenceCode || '');
    setGstSupplyType(detected.supplyType);
    setNotes(rec.notes || '');
    setShowCreateModal(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const numAmt = Number(amount) || 0;
      const numTax = Number(taxAmount) || 0;
      const numQty = Number(quantity) || 1;
      const numThreshold = Number(minThreshold) || 0;
      const cleanDateIso = (dateIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const isTaxBearingModule = [
        'invoice',
        'quotation',
        'sales_order',
        'recurring_schedule',
        'vendor_bill',
        'purchase_order',
        'expense',
      ].includes(effectiveCreateConfig.module);

      let finalNotes = notes.replace(/\[GST:(CGST_SGST|CGST_UTGST|IGST)\]/gi, '').trim();
      if (isTaxBearingModule && entitlements.gstInvoicingIncluded && numTax > 0) {
        const tag =
          gstSupplyType === 'inter_state'
            ? '[GST:IGST]'
            : gstSupplyType === 'intra_ut'
            ? '[GST:CGST_UTGST]'
            : '[GST:CGST_SGST]';
        finalNotes = finalNotes ? `${tag} ${finalNotes}` : tag;
      }

      if (editingRecord) {
        const nextStatus = status || editingRecord.status;
        const nextBalance =
          editingRecord.module === 'invoice' || editingRecord.module === 'vendor_bill'
            ? nextStatus === 'Paid' || nextStatus === 'Cancelled' || nextStatus === 'Void'
              ? 0
              : Math.max(0, roundToTwoDecimals(numAmt + numTax))
            : editingRecord.module === 'product'
            ? numQty
            : editingRecord.balance;

        await updateWorkspaceRecord(securityContext, editingRecord, {
          code: codeInput.trim() || editingRecord.code,
          title,
          subtitle,
          status: nextStatus,
          category: category || 'General',
          priority: priority || 'medium',
          amount: numAmt,
          taxAmount: numTax,
          quantity: numQty,
          minThreshold: numThreshold,
          balance: nextBalance,
          partyName,
          partyEmail,
          referenceCode,
          dateIso: cleanDateIso,
          notes: finalNotes,
        });
        setEditingRecord(null);
        setCreateModalModuleOverride(null);
        setShowCreateModal(false);
        notify('info', 'Record Updated', `Updated ${effectiveCreateConfig.label} record [${codeInput.trim() || editingRecord.code}].`);
      } else {
        const code =
          codeInput.trim() || `${effectiveCreateConfig.codePrefix}-${Date.now().toString().slice(-4)}`;

        await createWorkspaceRecord(securityContext, {
          module: effectiveCreateConfig.module,
          code,
          title,
          subtitle,
          status: status || effectiveCreateConfig.defaultStatus,
          category: category || 'General',
          priority: priority || 'medium',
          amount: numAmt,
          taxAmount: numTax,
          quantity: numQty,
          minThreshold: numThreshold,
          balance:
            effectiveCreateConfig.module === 'invoice' ||
            effectiveCreateConfig.module === 'quotation' ||
            effectiveCreateConfig.module === 'vendor_bill'
              ? numAmt + numTax
              : effectiveCreateConfig.module === 'product'
              ? numQty
              : 0,
          partyName,
          partyEmail,
          referenceCode,
          dateIso: cleanDateIso,
          notes: finalNotes,
        });
        setCreateModalModuleOverride(null);
        setShowCreateModal(false);
        notify('info', 'Record Created', `Created ${effectiveCreateConfig.label} record [${code}].`);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    try {
      const csvContent = generateSafeCsvContent(moduleRecords, activeTab.module, effectiveRole);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeWorkspace.slug}_${activeTab.module}_export.csv`;
      a.click();
      URL.revokeObjectURL(url);
      notify(
        'info',
        'CSV Export Complete',
        `Exported ${moduleRecords.length} records with formula injection protection.`
      );
    } catch (err) {
      notifyError(err);
    }
  };

  const handlePosCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProduct =
      productsList.find((p) => p.recordId === posSkuId) ?? productsList[0];
    if (!targetProduct) {
      notifyError(new Error('Create or seed at least one Product SKU first.'));
      return;
    }
    try {
      await executePosCheckout(
        securityContext,
        targetProduct,
        posQty,
        posCustomer,
        posMethod,
        records,
        { gstEnabled: entitlements.gstInvoicingIncluded }
      );
      notify(
        'info',
        'POS Checkout Completed',
        `Issued ${entitlements.gstInvoicingIncluded ? 'GST receipt' : 'basic receipt'}, deducted ${posQty}u from ${targetProduct.code}, and posted balanced journal.`
      );
    } catch (err) {
      notifyError(err);
    }
  };

  useEffect(() => {
    checkAiProviderStatus().then((isConfigured) => {
      setAiProviderConfigured(isConfigured);
    });
  }, []);

  const handleAskGroundedAi = async (customQuestion?: string) => {
    const q = (customQuestion ?? aiPrompt).trim();
    if (!q) return;
    if (customQuestion) {
      setAiPrompt(customQuestion);
    }
    setAiLoading(true);
    setAiResponse(null);
    setAiActionProposal(null);
    try {
      consumeMonthlyAiQueryQuota(
        activeWorkspace.workspaceId,
        activeWorkspace.planId,
        activeWorkspace.subscriptionStatus,
        records
      );
      setAiQuotaVersion((v) => v + 1);

      const res = await askAiAssistant({
        prompt: q,
        workspaceId: activeWorkspace.workspaceId,
        actorRole: effectiveRole,
        businessType: activeWorkspace.businessType,
        records,
        user,
      });
      setAiResponse(res.answer);
      setAiProviderConfigured(res.configured);
      if (!res.ok) {
        notifyError(new Error(res.error?.message || res.answer));
      } else if (res.actionProposal && entitlements.aiAgentLevel !== 'none') {
        setAiActionProposal(res.actionProposal);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setAiLoading(false);
    }
  };

  const handleOpenPreFilledForm = (proposal: AiCreationProposal) => {
    if (!canWrite) {
      notifyError(
        new Error(
          'Write permission required to create records. Viewer and read-only roles cannot create records.'
        )
      );
      return;
    }
    if (entitlements.aiAgentLevel === 'none') {
      notifyError(
        new Error(
          'AI Agent creation pre-fill requires NEXVORA Growth (₹899/mo) or Enterprise.'
        )
      );
      return;
    }

    const overrideConfig = getModuleFormConfig(proposal.module, businessConfig.terminology);
    setCreateModalModuleOverride(overrideConfig);

    setEditingRecord(null);
    setCodeInput('');
    setTitle(proposal.title || '');
    setSubtitle('Created via AI Assistant suggestion — reviewed by operator');
    setCategory(businessConfig.terminology.workspaceUnit);
    setStatus(overrideConfig.defaultStatus);
    setPriority('medium');
    setDateIso(new Date().toISOString().slice(0, 10));
    setAmount(proposal.amount !== null && proposal.amount !== undefined ? String(proposal.amount) : '');
    const lockProposalTax =
      !entitlements.gstInvoicingIncluded &&
      (proposal.module === 'invoice' || proposal.module === 'quotation' || proposal.module === 'sales_order');
    setTaxAmount(
      lockProposalTax
        ? '0'
        : proposal.taxAmount !== null && proposal.taxAmount !== undefined
          ? String(proposal.taxAmount)
          : ''
    );
    setQuantity(proposal.quantity ? String(proposal.quantity) : '1');
    setMinThreshold('10');
    setPartyName(proposal.partyName || '');
    setPartyEmail('');
    setReferenceCode('');
    setGstSupplyType('intra_state');
    setNotes('Pre-filled via AI Assistant suggestion. Reviewed and submitted by operator.');

    setShowCreateModal(true);
    setAiActionProposal(null);
    notify(
      'info',
      'Creation Form Opened',
      `Pre-filled ${overrideConfig.label} form with your requested details. Please review, complete required fields, and save.`
    );
  };

  const selectedPosProduct =
    productsList.find((p) => p.recordId === posSkuId) ?? productsList[0];
  const posSubtotal = selectedPosProduct ? selectedPosProduct.amount * posQty : 0;
  const posGst = entitlements.gstInvoicingIncluded ? Math.round(posSubtotal * 0.18 * 100) / 100 : 0;
  const posGrandTotal = Math.round((posSubtotal + posGst) * 100) / 100;

  const handleConfirmDeleteRecord = async () => {
    if (!pendingDeleteRecord) return;
    setDeletingRecord(true);
    try {
      await deleteWorkspaceRecord(securityContext, pendingDeleteRecord);
      notify(
        'info',
        'Record Deleted',
        `Removed ${pendingDeleteRecord.code} (${pendingDeleteRecord.title}) from workspace.`
      );
      setPendingDeleteRecord(null);
    } catch (err) {
      notifyError(err);
    } finally {
      setDeletingRecord(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        badge={`${businessConfig.label} Vertical · ERP`}
        title={sectionConfig.title}
        description={sectionConfig.subtitle}
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>

            {(activeTab.module === 'customer' ||
              activeTab.module === 'product' ||
              activeTab.module === 'vendor') && (
              <button
                type="button"
                disabled={!canWrite}
                onClick={() => setShowImportModal(true)}
                className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                <span>Import CSV</span>
              </button>
            )}

            <button
              type="button"
              disabled={!canWrite}
              onClick={handleOpenCreate}
              className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors ${businessConfig.theme.primaryButtonClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>New {activeTab.label}</span>
            </button>
          </>
        }
      />

      {/* Contextual Section KPIs for CRM, Inventory, Invoicing, Purchasing, HR, Helpdesk */}
      {section === 'crm' && (() => {
        const todayIso = new Date().toISOString().slice(0, 10);
        const openLeads = records.filter((r) => r.module === 'lead' && r.status !== 'Closed Won' && r.status !== 'Closed Lost');
        const openPipelineValue = openLeads.reduce((acc, l) => acc + (l.amount || 0), 0);
        const crmTasks = records.filter((r) => r.module === 'task' && (r.category === 'Sales Follow-up' || r.category === 'Sales'));
        const overdueFollowUps = crmTasks.filter((t) => t.status === 'Pending' && t.dateIso && t.dateIso < todayIso).length;
        const dueTodayFollowUps = crmTasks.filter((t) => t.status === 'Pending' && t.dateIso === todayIso).length;

        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label={businessConfig.terminology.customerEntity}
              value={customersList.length}
              sublabel="Active customer accounts"
              tone="emerald"
            />
            <KpiCard
              label="Open CRM Pipeline Value"
              value={formatInr(openPipelineValue)}
              sublabel={`${openLeads.length} active deal opportunities`}
              tone="sky"
            />
            <KpiCard
              label="Pending Sales Follow-Ups"
              value={dueTodayFollowUps + overdueFollowUps}
              sublabel={
                overdueFollowUps > 0
                  ? `${overdueFollowUps} overdue · ${dueTodayFollowUps} due today`
                  : dueTodayFollowUps > 0
                  ? `${dueTodayFollowUps} due today · All caught up`
                  : 'All client follow-ups up to date'
              }
              tone={overdueFollowUps > 0 ? 'rose' : dueTodayFollowUps > 0 ? 'amber' : 'emerald'}
            />
            <KpiCard
              label="Total Customer Lifetime Value"
              value={formatInr(customersList.reduce((acc, c) => acc + c.amount, 0))}
              sublabel="Cumulative contracted revenue"
              tone="default"
            />
          </div>
        );
      })()}

      {section === 'inventory' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label={businessConfig.terminology.catalogEntity}
            value={
              Number.isFinite(entitlements.maxInventoryItems)
                ? `${productsList.length} / ${entitlements.maxInventoryItems}`
                : productsList.length
            }
            sublabel={
              Number.isFinite(entitlements.maxInventoryItems)
                ? `Starter cap (${Math.max(0, entitlements.maxInventoryItems - productsList.length)} SKUs left)`
                : 'Unlimited multi-warehouse SKUs'
            }
            tone={isInventoryAtLimit ? 'amber' : 'emerald'}
          />
          <KpiCard
            label="Total Units On Hand"
            value={productsList.reduce((acc, p) => acc + p.quantity, 0).toLocaleString()}
            sublabel="Across WH-MUM-01 & WH-BLR-02"
            tone="sky"
          />
          <KpiCard
            label="Low-Stock Alert SKUs"
            value={productsList.filter((p) => p.quantity <= p.minThreshold).length}
            sublabel="At or below reorder threshold"
            tone={
              productsList.filter((p) => p.quantity <= p.minThreshold).length > 0
                ? 'amber'
                : 'emerald'
            }
          />
          <KpiCard
            label="Stock Movement Logs"
            value={records.filter((r) => r.module === 'stock_movement').length}
            sublabel="Immutable warehouse ledger entries"
            tone="default"
          />
        </div>
      )}

      {section === 'inventory' && isInventoryAtLimit && (
        <SubscriptionUpgradeGate
          compact
          featureTitle={`Starter Inventory Cap Reached (${productsList.length}/${entitlements.maxInventoryItems} SKUs)`}
          featureDescription="You have reached the 500-item catalog allowance on Starter. Upgrade to NEXVORA Growth (₹899/mo) for unlimited inventory SKUs."
          requiredTier="growth"
          currentTier={entitlements.tier}
          onUpgradeClick={() => onSelectSection?.('subscription_billing')}
        />
      )}

      {section === 'inventory' && (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowInventoryAuditModal(true)}
              className="px-3 py-1.5 text-xs font-mono bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/40 rounded inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Physical Cycle Count & Discrepancy Control</span>
            </button>
            <button
              type="button"
              onClick={handleRunInventoryAudit}
              className="px-3 py-1.5 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-sky-400" />
              <span>Run Unexplained Discrepancy Audit</span>
            </button>
          </div>

          {inventoryAuditReport && inventoryAuditReport.totalDiscrepanciesFound > 0 && (
            <div className="bg-rose-950/20 border border-rose-500/30 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-rose-400 font-semibold text-xs">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Audit Results: {inventoryAuditReport.totalDiscrepanciesFound} Discrepancies Found</span>
                </div>
                <button
                  type="button"
                  onClick={() => setInventoryAuditReport(null)}
                  className="text-slate-500 hover:text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[10px] font-mono border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-500 uppercase tracking-wider">
                      <th className="py-2 px-1">SKU</th>
                      <th className="py-2 px-1">Product</th>
                      <th className="py-2 px-1 text-right">Theoretical</th>
                      <th className="py-2 px-1 text-right">Actual</th>
                      <th className="py-2 px-1 text-right">Diff</th>
                      <th className="py-2 px-1 text-right">Valuation</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-300 divide-y divide-slate-800/50">
                    {inventoryAuditReport.discrepancies.map((d) => (
                      <tr key={d.productId} className="hover:bg-rose-500/5">
                        <td className="py-2 px-1 text-white">{d.productCode}</td>
                        <td className="py-2 px-1 truncate max-w-[120px]">{d.productTitle}</td>
                        <td className="py-2 px-1 text-right text-slate-500">{d.theoreticalStock.toLocaleString()}</td>
                        <td className="py-2 px-1 text-right">{d.actualStock.toLocaleString()}</td>
                        <td className="py-2 px-1 text-right text-rose-400 font-bold">{d.discrepancyQty > 0 ? '+' : ''}{d.discrepancyQty.toLocaleString()}</td>
                        <td className="py-2 px-1 text-right text-rose-300">{activeWorkspace.currency} {d.discrepancyValuation.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="text-[10px] text-slate-500 italic">
                Theoretical stock is calculated from the full history of Stock In, Stock Out, and Cycle Count adjustment records.
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'invoicing' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label={entitlements.gstInvoicingIncluded ? 'Settled GST Invoices' : 'Settled Basic Bills'}
              value={`${activeWorkspace.currency} ${records
                .filter((r) => r.module === 'invoice' && r.status === 'Paid')
                .reduce((acc, i) => acc + i.amount + i.taxAmount, 0)
                .toLocaleString()}`}
              sublabel="Collected & reconciled in Bank/AR"
              tone="emerald"
            />
            <KpiCard
              label="Outstanding Receivables"
              value={`${activeWorkspace.currency} ${records
                .filter(
                  (r) =>
                    r.module === 'invoice' &&
                    r.status !== 'Paid' &&
                    r.status !== 'Cancelled'
                )
                .reduce((acc, i) => acc + i.balance, 0)
                .toLocaleString()}`}
              sublabel="Open & overdue customer balances"
              tone="amber"
            />
            <KpiCard
              label={entitlements.gstInvoicingIncluded ? 'Output GST Billed' : 'GST Tax Engine'}
              value={
                entitlements.gstInvoicingIncluded
                  ? `${activeWorkspace.currency} ${accountingSummary.outputGst.toLocaleString()}`
                  : 'Growth+ Only'
              }
              sublabel={
                entitlements.gstInvoicingIncluded
                  ? 'CGST + SGST / IGST liability'
                  : 'Basic billing mode active on Starter'
              }
              tone="sky"
            />
            <KpiCard
              label="Active Retainer Schedules"
              value={
                records.filter(
                  (r) => r.module === 'recurring_schedule' && r.status === 'Active'
                ).length
              }
              sublabel="Automated recurring billing contracts"
              tone="default"
            />
          </div>

          {!entitlements.gstInvoicingIncluded ? (
            <SubscriptionUpgradeGate
              compact
              featureTitle="Basic Billing Active · Statutory GST Invoicing Locked on Starter"
              featureDescription="Starter includes standard non-GST customer billing and receipts. Upgrade to NEXVORA Growth (₹899/mo) for CGST/SGST tax breakdowns, e-GST rates, and GSTR-1 / GSTR-3B return summaries."
              requiredTier="growth"
              currentTier={entitlements.tier}
              onUpgradeClick={() => onSelectSection?.('subscription_billing')}
            />
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowGstReturnModal(true)}
                className="px-3 py-1.5 text-xs font-mono bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/40 rounded inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Open GSTR-1 / GSTR-3B Return Summary</span>
              </button>
            </div>
          )}
        </div>
      )}

      {section === 'purchasing' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Purchase Orders (PO)"
            value={records.filter((r) => r.module === 'purchase_order').length}
            sublabel="Issued supplier commitments"
            tone="sky"
          />
          <KpiCard
            label="Goods Receipt Notes (GRN)"
            value={records.filter((r) => r.module === 'grn').length}
            sublabel="Verified warehouse stock intakes"
            tone="emerald"
          />
          <KpiCard
            label="Unpaid Vendor Bills (AP)"
            value={`${activeWorkspace.currency} ${records
              .filter(
                (r) =>
                  r.module === 'vendor_bill' &&
                  r.status !== 'Paid' &&
                  r.status !== 'Cancelled'
              )
              .reduce((acc, b) => acc + (b.balance > 0 ? b.balance : b.amount + b.taxAmount), 0)
              .toLocaleString()}`}
            sublabel="3-Way matched payables"
            tone="amber"
          />
          <KpiCard
            label="Registered Vendors"
            value={vendorsList.length}
            sublabel="Active supplier directory"
            tone="default"
          />
        </div>
      )}

      {/* Special Section Banner: Accounting Trial Balance & GST Equilibrium */}
      {section === 'accounting' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Total Ledger Debits (Dr)"
            value={formatInr(accountingSummary.totalDebits)}
            sublabel="Posted general ledger debits"
            tone="default"
          />
          <KpiCard
            label="Total Ledger Credits (Cr)"
            value={formatInr(accountingSummary.totalCredits)}
            sublabel="Posted general ledger credits"
            tone="default"
          />
          <KpiCard
            label="Trial Balance Equilibrium"
            value={accountingSummary.isBalanced ? 'BALANCED (Dr = Cr)' : 'VARIANCE DETECTED'}
            sublabel="Strict double-entry invariant"
            tone={accountingSummary.isBalanced ? 'emerald' : 'rose'}
          />
          <KpiCard
            label="Net GST Liability"
            value={formatInr(accountingSummary.netGstPayable)}
            sublabel={`Out: ${formatInr(accountingSummary.outputGst)} · In: ${formatInr(accountingSummary.inputGst)}`}
            tone="sky"
          />
        </div>
      )}

      {/* Workforce HR, Operations & Shift Retention Widget */}
      {section === 'hr_projects' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Active Staff Headcount"
              value={records.filter((r) => r.module === 'employee' && r.status === 'Active').length}
              sublabel="Active roster members"
              tone="emerald"
            />
            <KpiCard
              label="Today's Attendance Logs"
              value={records.filter((r) => r.module === 'attendance' && r.dateIso === new Date().toISOString().slice(0, 10)).length}
              sublabel="Recorded check-ins today"
              tone="sky"
            />
            <KpiCard
              label="Shift Handovers Logged"
              value={records.filter((r) => r.module === 'business_activity' && r.category === 'Workforce Handover').length}
              sublabel="Float & unresolved issues logged"
              tone="sky"
            />
            <KpiCard
              label="Work Quality Reviews"
              value={records.filter((r) => r.module === 'business_activity' && r.category === 'Work Quality Review').length}
              sublabel="Evidence-based evaluations"
              tone="default"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowWorkforceOpsModal(true)}
              className="px-3.5 py-2 text-xs font-mono bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-300 border border-indigo-500/40 rounded-md inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Users className="w-3.5 h-3.5 text-indigo-400" />
              <span>+ Workforce & Shift Ops Console (Magic Chilli Retention & Handovers)</span>
            </button>
          </div>
        </div>
      )}

      {/* Special Section Widget: Fast Point of Sale (POS) Checkout Bar */}
      {section === 'sales_pos' && (
        <form
          onSubmit={handlePosCheckoutSubmit}
          className="border border-slate-800/90 bg-slate-900/50 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">
                Express POS Register Checkout (Atomic Stock Deduction + Invoice + Journal)
              </h2>
            </div>
            {selectedPosProduct && (
              <div className="text-xs font-mono text-slate-300 tabular-nums">
                {entitlements.gstInvoicingIncluded ? (
                  <>
                    Net: {formatInr(posSubtotal)} + 18% GST ({formatInr(posGst)}) ={' '}
                  </>
                ) : (
                  <>Basic Bill Net (No GST on Starter): </>
                )}
                <strong className="text-emerald-400">
                  {formatInr(posGrandTotal)}
                </strong>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Select Catalog SKU</label>
              <select
                value={posSkuId}
                onChange={(e) => setPosSkuId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white"
              >
                {productsList.map((p) => (
                  <option key={p.recordId} value={p.recordId}>
                    {p.code} — {p.title} (Stock: {p.quantity} · ₹{p.amount})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Quantity</label>
              <input
                type="number"
                min={1}
                max={100}
                value={posQty}
                onChange={(e) => setPosQty(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-md text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Customer / Table</label>
              <input
                type="text"
                value={posCustomer}
                onChange={(e) => setPosCustomer(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Payment Tender</label>
              <select
                value={posMethod}
                onChange={(e) => setPosMethod(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white"
              >
                <option value="UPI / Instant QR">UPI / Instant QR</option>
                <option value="Cash Drawer">Cash Drawer</option>
                <option value="Corporate Card">Corporate Card</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={!canWrite || productsList.length === 0}
              className={`py-2 px-4 text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
            >
              Complete POS Sale
            </button>
          </div>
        </form>
      )}

      {section === 'business_growth' && (
        <GrowthInsightsDashboard
          onNavigateModule={(modKey) => {
            if (onSelectSection) {
              const sectionMap: Record<string, NavigationSectionId> = {
                invoices: 'invoicing',
                inventory: 'inventory',
                crm: 'crm',
                workforce: 'hr_projects',
                purchasing: 'purchasing',
                accounting: 'accounting',
              };
              onSelectSection(sectionMap[modKey] || 'invoicing');
            }
          }}
        />
      )}

      {/* Special Section Widget: Server-Grounded AI Assistant & Marketing Attribution BI */}
      {section === 'reports_ai' && (
        <div className="space-y-6">
          {entitlements.advancedReportsIncluded ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4">
                <div className="text-xs text-slate-400">
                  Active Campaigns & Audience Reach
                </div>
                <div className="text-lg font-bold text-white font-mono tabular-nums mt-1">
                  {campaignAnalytics.activeCampaigns} Active ·{' '}
                  {campaignAnalytics.totalEstimatedReach} Reach
                </div>
                <div className="text-xs text-slate-400 font-mono mt-0.5">
                  {campaignAnalytics.totalAudienceSegments} CRM Segments ·{' '}
                  {campaignAnalytics.totalActivitiesCount} Outreach Logs
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4">
                <div className="text-xs text-slate-400">
                  Campaign Leads & Customer Conversions
                </div>
                <div className="text-lg font-bold text-white font-mono tabular-nums mt-1">
                  {campaignAnalytics.totalLeadsGenerated} Leads →{' '}
                  {campaignAnalytics.totalCustomersAcquired} Clients
                </div>
                <div className="text-xs text-slate-400 font-mono mt-0.5">
                  {campaignAnalytics.totalConversions} Conversions (
                  {campaignAnalytics.blendedConversionRatePct}%)
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4">
                <div className="text-xs text-slate-400">
                  Campaign Spend vs Attributed Revenue
                </div>
                <div className="text-lg font-bold text-emerald-400 font-mono tabular-nums mt-1">
                  {formatInr(campaignAnalytics.totalAttributedRevenue)}
                </div>
                <div className="text-xs text-slate-400 font-mono mt-0.5">
                  Spend: {formatInr(campaignAnalytics.totalSpend)} ({campaignAnalytics.budgetUtilizationPct}% of budget)
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4">
                <div className="text-xs text-slate-400">Net Marketing Attribution ROI</div>
                <div className="text-lg font-bold text-emerald-400 font-mono tabular-nums mt-1">
                  {campaignAnalytics.blendedRoiPct >= 0 ? '+' : ''}
                  {campaignAnalytics.blendedRoiPct}% ROI
                </div>
                <div className="text-xs text-slate-400 font-mono mt-0.5">
                  CPL: {formatInr(campaignAnalytics.blendedCostPerLead)} · CPA:{' '}
                  {formatInr(campaignAnalytics.blendedCostPerAcquisition)}
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4">
                <div className="text-xs text-slate-400">
                  E-Commerce Storefront & Online GMV
                </div>
                <div className="text-lg font-bold text-emerald-400 font-mono tabular-nums mt-1">
                  {formatInr(ecommerceAnalytics.grossOnlineGmv)}
                </div>
                <div className="text-xs text-slate-400 font-mono mt-0.5">
                  {ecommerceAnalytics.totalOnlineOrders} Orders ·{' '}
                  {ecommerceAnalytics.deliveredOrdersCount} Delivered · AOV:{' '}
                  {formatInr(ecommerceAnalytics.averageOrderValue)}
                </div>
              </div>

              <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-4">
                <div className="text-xs text-slate-400">
                  Fixed Assets Net Book Value (NBV)
                </div>
                <div className="text-lg font-bold text-white font-mono tabular-nums mt-1">
                  {formatInr(assetKpis.totalNetBookValue)}
                </div>
                <div className="text-xs text-slate-400 font-mono mt-0.5">
                  {assetKpis.totalAssetsCount} Assets ({assetKpis.utilizationRatePct}% Utilized) ·
                  Dep: {formatInr(assetKpis.totalAccumulatedDepreciation)}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <KpiCard
                  label="Basic Paid Revenue"
                  value={formatInr(
                    records
                      .filter((r) => r.module === 'invoice' && r.status === 'Paid')
                      .reduce((sum, r) => sum + (r.amount || 0), 0)
                  )}
                  sublabel="Starter Basic Report"
                  tone="emerald"
                />
                <KpiCard
                  label="Recorded Expenses"
                  value={formatInr(
                    records
                      .filter((r) => r.module === 'expense' || r.module === 'vendor_bill')
                      .reduce((sum, r) => sum + (r.amount || 0), 0)
                  )}
                  sublabel="Direct expense summary"
                  tone="amber"
                />
                <KpiCard
                  label="Catalog & Invoices"
                  value={`${productsList.length} SKUs · ${records.filter((r) => r.module === 'invoice').length} Bills`}
                  sublabel="Basic CSV export available below"
                  tone="default"
                />
              </div>
              <SubscriptionUpgradeGate
                compact
                featureTitle="Advanced BI & Multi-Channel Analytics Locked on Starter"
                featureDescription="Campaign attribution ROI, E-Commerce GMV, Fixed Asset depreciation BI, and P&L Terminal analytics unlock on NEXVORA Growth (₹899/mo)."
                requiredTier="growth"
                currentTier={entitlements.tier}
                onUpgradeClick={() => onSelectSection?.('subscription_billing')}
              />
            </div>
          )}

          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 rounded-xl p-6 space-y-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    NEXVORA AI Business Assistant (/api/v1/ai/assist)
                  </h2>
                  {aiProviderConfigured === true && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-mono">
                      Nexvora AI Active
                    </span>
                  )}
                  {aiProviderConfigured === false && (
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-mono flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 text-amber-500" />
                      <span>AI service is not configured on the server yet.</span>
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                      aiMonthlyUsage.isExceeded
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30'
                        : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {aiMonthlyUsage.isUnlimited
                      ? `Unlimited AI Queries (${entitlements.effectivePlan.name})`
                      : `${aiMonthlyUsage.used} / ${aiMonthlyUsage.limit} AI Queries (${entitlements.effectivePlan.name})`}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Answers questions using your authorized tenant records without exposing API keys in the browser. Consequential actions require explicit human confirmation.
                </p>
                {entitlements.aiAgentLevel === 'none' && (
                  <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400 mt-1">
                    Starter includes 50 AI Q&A queries/month. Automated AI Agent action pre-fill &amp; Business Growth Advisor unlock on Growth (₹899/mo); Custom AI Autopilot unlocks on Enterprise.
                  </p>
                )}
              </div>
            </div>

            {/* Prompt Suggestion Chips */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Suggested Questions
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  {
                    label: 'What is my profit this month?',
                    prompt: 'What is my profit this month based on paid invoices and recorded expenses?',
                  },
                  {
                    label: 'Which product is selling the most?',
                    prompt: 'Which product is selling the most and which SKUs have low stock right now?',
                  },
                  {
                    label: 'How can I reduce my expenses?',
                    prompt: 'How can I reduce my expenses based on our recent vendor bills and expense records?',
                  },
                  {
                    label: 'Summarize Revenue & Stock',
                    prompt: 'Summarize our paid revenue, outstanding invoices, and any low-stock SKUs.',
                  },
                  {
                    label: 'Audit Campaign ROI',
                    prompt: 'Analyze our active marketing campaigns, leads generated, spend, and attributed ROI.',
                  },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void handleAskGroundedAi(chip.prompt)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800/80 dark:hover:bg-emerald-500/20 text-slate-700 hover:text-emerald-700 dark:text-slate-200 dark:hover:text-emerald-300 border border-slate-200 dark:border-slate-700/80 hover:border-emerald-500/40 rounded-full transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !aiLoading) {
                    e.preventDefault();
                    void handleAskGroundedAi();
                  }
                }}
                placeholder="Ask about profit, best-selling products, expense reduction, overdue invoices, or P&L..."
                className="w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void handleAskGroundedAi()}
                className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>{aiLoading ? 'Thinking...' : 'Ask Assistant'}</span>
              </button>
            </div>

            {/* Explicit AI Form Pre-fill Suggestion or Workflow Guidance Card */}
            {aiActionProposal && aiActionProposal.type === 'suggest_create_form' && (
              <div className="p-4 bg-amber-950/20 border border-amber-500/40 rounded-lg space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-amber-300">
                      Creation Form Pre-fill Suggestion — Requires Operator Review
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAiActionProposal(null)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-[11px] text-slate-300">
                  {aiActionProposal.summary ||
                    'Extracted details from your request. No database records have been created. Click below to review in the verified creation form and complete any missing fields before saving.'}
                </p>

                <div className="p-3 bg-slate-950/80 border border-slate-800 rounded grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                  <div>
                    <span className="text-slate-500 block text-[10px]">TARGET MODULE</span>
                    <span className="text-white font-semibold uppercase">{aiActionProposal.module}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">RECORD TITLE</span>
                    <span className="text-white font-semibold truncate block">
                      {aiActionProposal.title || '(Enter in form)'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">AMOUNT</span>
                    <span className="text-emerald-400 font-semibold">
                      {aiActionProposal.amount !== null
                        ? formatInr(aiActionProposal.amount)
                        : '(Not specified — enter in form)'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">PARTY / CLIENT</span>
                    <span className="text-slate-200">
                      {aiActionProposal.partyName || '(Not specified — enter in form)'}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setAiActionProposal(null)}
                    className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Dismiss Suggestion
                  </button>
                  <button
                    type="button"
                    disabled={securityContext?.isReadOnly}
                    onClick={() => handleOpenPreFilledForm(aiActionProposal)}
                    className="px-4 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Review & Complete in Form</span>
                  </button>
                </div>
              </div>
            )}

            {aiActionProposal && aiActionProposal.type === 'workflow_guidance' && (
              <div className="p-4 bg-sky-950/30 border border-sky-500/40 rounded-lg space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-sky-300">
                      {aiActionProposal.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAiActionProposal(null)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {aiActionProposal.summary}
                </p>
                <div className="p-2.5 bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-400 font-mono">
                  {aiActionProposal.guidance}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setAiActionProposal(null)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {aiLoading && (
              <div
                role="status"
                aria-live="polite"
                className="p-4 rounded-lg border border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/20 space-y-3"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-1">
                    <span
                      className="w-2 h-2 rounded-full bg-emerald-500 animate-thinking-dot"
                      style={{ animationDelay: '0ms' }}
                    />
                    <span
                      className="w-2 h-2 rounded-full bg-emerald-500 animate-thinking-dot"
                      style={{ animationDelay: '150ms' }}
                    />
                    <span
                      className="w-2 h-2 rounded-full bg-emerald-500 animate-thinking-dot"
                      style={{ animationDelay: '300ms' }}
                    />
                  </div>
                  <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    NEXVORA AI is thinking and analyzing your workspace records...
                  </span>
                </div>
                <div className="space-y-2">
                  <div className="h-3 w-4/5 rounded skeleton-shimmer" />
                  <div className="h-3 w-2/3 rounded skeleton-shimmer" />
                </div>
              </div>
            )}

            {!aiLoading && aiResponse && (
              <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed font-mono">
                {aiResponse}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Module Sub-Tabs & Search Bar */}
      <div className="space-y-4">
        <SegmentedTabs
          tabs={sectionConfig.tabs.map((tab, idx) => ({
            id: String(idx),
            label: tab.label,
            count: records.filter((r) => r.module === tab.module).length,
          }))}
          activeTab={String(safeTabIdx)}
          onChange={(val) => {
            setActiveTabIdx(Number(val));
            setStatusFilter('ALL');
          }}
          activeTextClass={businessConfig.theme.activeTextClass}
        />

        {section === 'crm' && activeTab.module === 'lead' && (
          <div className="flex flex-wrap items-center gap-1.5 p-2 bg-slate-900/60 border border-slate-800 rounded-lg text-xs">
            <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wide mr-1">Quick Filters:</span>
            {[
              { id: 'ALL', label: 'All Leads' },
              { id: 'OPEN', label: 'Open Pipeline' },
              { id: 'DUE_TODAY', label: 'Follow-Up Due Today' },
              { id: 'OVERDUE', label: 'Overdue Follow-Ups' },
              { id: 'HIGH_VALUE', label: 'High Value (≥ ₹1L)' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCrmLeadFilter(f.id as any)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  crmLeadFilter === f.id
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        <FilterToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={`Search ${activeTab.label} by code, title, party, or category...`}
          resultCount={moduleRecords.length}
          totalCount={records.filter((r) => r.module === activeTab.module).length}
          filters={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">All Statuses</option>
                {activeTab.statusOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              <select
                value={timeFilter}
                onChange={(e) => setTimeFilter(e.target.value as any)}
                aria-label="Filter by date range"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">All Dates</option>
                <option value="7D">Last 7 Days</option>
                <option value="30D">Last 30 Days</option>
                <option value="90D">Last 90 Days</option>
                <option value="YEAR">This Year (365d)</option>
              </select>

              <select
                value={valueFilter}
                onChange={(e) => setValueFilter(e.target.value as any)}
                aria-label="Filter by value"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">All Amounts</option>
                <option value="HAS_BALANCE">Due Balance &gt; 0</option>
                <option value="HIGH_VALUE">High Value (&gt; ₹10k)</option>
              </select>

              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as any)}
                aria-label="Sort order"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
              >
                <option value="NEWEST">Sort: Newest First</option>
                <option value="OLDEST">Sort: Oldest First</option>
                <option value="AMOUNT_DESC">Sort: Amount (High to Low)</option>
                <option value="TITLE_ASC">Sort: Title (A-Z)</option>
              </select>

              {(statusFilter !== 'ALL' || timeFilter !== 'ALL' || valueFilter !== 'ALL' || sortOrder !== 'NEWEST' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('ALL');
                    setTimeFilter('ALL');
                    setValueFilter('ALL');
                    setSortOrder('NEWEST');
                    setSearchQuery('');
                  }}
                  className="px-2 py-1 text-xs text-rose-700 dark:text-rose-300 hover:text-rose-800 dark:hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded cursor-pointer transition-colors"
                >
                  Clear Filters
                </button>
              )}
            </div>
          }
        />
      </div>

      {/* High-Density Data Table */}
      <div className="border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/40 rounded-lg overflow-hidden shadow-2xs">
        {recordsLoading ? (
          <div className="p-4">
            <TableSkeleton rows={6} />
          </div>
        ) : moduleRecords.length === 0 ? (
          <EmptyStatePanel
            variant={
              (activeTab.module === 'product'
                ? 'inventory'
                : activeTab.module === 'customer'
                ? 'customers'
                : activeTab.module === 'invoice'
                ? 'invoices'
                : activeTab.module === 'expense'
                ? 'expenses'
                : 'default') as EmptyStateVariant
            }
            title={
              searchQuery || statusFilter !== 'ALL'
                ? `No matching ${activeTab.label} records found`
                : `No ${activeTab.label} added yet`
            }
            description={
              searchQuery || statusFilter !== 'ALL'
                ? 'Try clearing your search query or switching the status filter to All Statuses.'
                : activeTab.module === 'product'
                ? 'Your product catalog is currently empty. Add your first SKU to track stock levels and GST pricing.'
                : activeTab.module === 'customer'
                ? 'Your customer directory is empty. Add your first client to start issuing GST invoices and tracking receivables.'
                : `Get started by creating your first ${activeTab.label.toLowerCase()} record in this workspace.`
            }
            actionLabel={canWrite ? `+ New ${activeTab.label}` : undefined}
            onAction={canWrite ? handleOpenCreate : undefined}
          />
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/80 rounded-md">
            <table className="w-full text-left border-collapse text-xs table-fixed min-w-[900px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-slate-600 dark:text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[110px]">Code · Date</th>
                  <th className="py-3 px-4">{activeTab.label}</th>
                  <th className="py-3 px-4 w-[160px]">{activeTab.partyLabel}</th>
                  <th className="py-3 px-4 w-[130px]">Status</th>
                  <th className="py-3 px-4 text-right w-[110px]">{activeTab.amountLabel}</th>
                  <th className="py-3 px-4 text-right w-[100px]">{activeTab.taxLabel}</th>
                  <th className="py-3 px-4 text-right w-[80px]">{activeTab.qtyLabel}</th>
                  <th className="py-3 px-4 text-right w-[200px] pr-4">Workflow Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/60">
                {moduleRecords.map((rec) => (
                  <tr key={rec.recordId} className="hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors">
                    <td className="py-3 px-4 font-mono truncate">
                      {rec.module === 'lead' ? (
                        <button
                          type="button"
                          onClick={() => setSelectedLeadForDetail(rec)}
                          className="text-left group cursor-pointer w-full"
                        >
                          <div className="text-slate-900 dark:text-white font-semibold group-hover:text-emerald-600 dark:group-hover:text-emerald-400 flex items-center gap-1 truncate">
                            <span>{rec.code}</span>
                            <Eye className="w-3 h-3 text-slate-400 dark:text-slate-500 group-hover:text-emerald-500 opacity-60 group-hover:opacity-100 transition-opacity" />
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {formatIndianDate(rec.dateIso, activeWorkspace.timezone)}
                          </div>
                        </button>
                      ) : (
                        <>
                          <div className="text-slate-900 dark:text-white font-semibold truncate">{rec.code}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {formatIndianDate(rec.dateIso, activeWorkspace.timezone)}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="py-3 px-4 truncate">
                      {rec.module === 'lead' ? (
                        <button
                          type="button"
                          onClick={() => setSelectedLeadForDetail(rec)}
                          className="text-left font-medium text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-300 cursor-pointer block w-full truncate"
                        >
                          <div className="truncate">{rec.title}</div>
                          <div className="text-slate-500 dark:text-slate-400 text-[11px] font-normal truncate">
                            {rec.subtitle || rec.category}
                          </div>
                        </button>
                      ) : (
                        <>
                          <div className="font-medium text-slate-900 dark:text-white truncate">{rec.title}</div>
                          <div className="text-slate-500 dark:text-slate-400 text-[11px] truncate">
                            {rec.subtitle || rec.category}
                            {rec.referenceCode ? ` · Ref: ${rec.referenceCode}` : ''}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="py-3 px-4 truncate">
                      <div className="text-slate-700 dark:text-slate-200 truncate">{rec.partyName || '—'}</div>
                      {rec.partyEmail && (
                        <div className="text-slate-500 font-mono text-[11px] truncate">{rec.partyEmail}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono truncate">
                      <div className="flex items-center gap-1.5 w-full">
                        <StatusBadge status={rec.status} />
                        {canWrite && (
                          <select
                            aria-label={`Change status for ${rec.code}`}
                            value={rec.status}
                            onChange={(e) => {
                              const newStatus = e.target.value;
                              if (rec.module === 'lead') {
                                void updateLeadStage(securityContext, rec.recordId, newStatus)
                                  .then(() =>
                                    notify(
                                      'info',
                                      'Lead Stage Updated',
                                      `Updated lead ${rec.code} stage to "${newStatus}".`
                                    )
                                  )
                                  .catch(notifyError);
                              } else {
                                void updateWorkspaceRecord(securityContext, rec, {
                                  status: newStatus,
                                }).catch(notifyError);
                              }
                            }}
                            className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-700 dark:text-slate-300 w-full"
                          >
                            {activeTab.statusOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white font-medium truncate">
                      {formatInr(rec.amount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate">
                      {formatInr(rec.taxAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate">
                      {rec.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono truncate pr-4">
                      <div className="inline-flex items-center gap-1.5 justify-end w-full">
                        {/* Employee -> Log Attendance */}
                        {rec.module === 'employee' && rec.status === 'Active' && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!canWrite || busyAttendanceId === rec.recordId}
                              onClick={() => {
                                setBusyAttendanceId(rec.recordId);
                                void createAttendanceRecord(securityContext, rec, 'Present', 8, records)
                                  .then(() => notify('info', 'Attendance Logged', `Marked ${rec.title} as Present today.`))
                                  .catch(notifyError)
                                  .finally(() => setBusyAttendanceId(null));
                              }}
                              className="px-2 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              {busyAttendanceId === rec.recordId ? 'Logging...' : 'Check In'}
                            </button>
                            <button
                              type="button"
                              disabled={!canWrite || busyAttendanceId === rec.recordId}
                              onClick={() => {
                                setBusyAttendanceId(rec.recordId);
                                void createAttendanceRecord(securityContext, rec, 'Absent', 0, records)
                                  .then(() => notify('warning', 'Attendance Logged', `Marked ${rec.title} as Absent today.`))
                                  .catch(notifyError)
                                  .finally(() => setBusyAttendanceId(null));
                              }}
                              className="px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              Mark Absent
                            </button>
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => {
                                const currentPeriod = new Date().toISOString().slice(0, 7);
                                void calculateEmployeePayrollSlip(securityContext, rec, currentPeriod, {}, records)
                                  .then(() => notify('info', 'Payroll Calculated', `Draft payroll slip generated for ${rec.title} (${currentPeriod}).`))
                                  .catch(notifyError);
                              }}
                              className="px-2 py-1 rounded bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-300 disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              Calc Payroll
                            </button>
                          </div>
                        )}

                        {/* Payroll Slip Lifecycle Actions */}
                        {rec.module === 'payroll_slip' && (
                          <div className="flex items-center gap-1">
                            {rec.status === 'Calculated' && (
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() => {
                                  void approvePayrollSlip(securityContext, rec)
                                    .then(() => notify('info', 'Payroll Approved', `Approved payroll ${rec.code}. Recorded due liability.`))
                                    .catch(notifyError);
                                }}
                                className="px-2 py-1 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 disabled:opacity-40 cursor-pointer text-[10px]"
                              >
                                Approve
                              </button>
                            )}
                            {rec.status === 'Approved' && (
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() => {
                                  setConsequentialAction({
                                    title: 'Disburse Payroll Salary',
                                    description: `Are you sure you want to disburse ${formatInr(rec.amount)} to ${rec.partyName}? This will mark the slip as Paid and post a salary expense journal entry.`,
                                    confirmLabel: 'Disburse Payment',
                                    tone: 'emerald',
                                    record: rec,
                                    onConfirm: async () => {
                                      const jrn = await disbursePayrollPayment(securityContext, rec, 'Bank NEFT Treasury', records);
                                      notify('info', 'Payment Disbursed', `Settled payroll ${rec.code} and posted journal ${jrn}.`);
                                    },
                                  });
                                }}
                                className="px-2 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer text-[10px]"
                              >
                                Pay Salary
                              </button>
                            )}
                          </div>
                        )}

                        {/* Task Execution Review */}
                        {rec.module === 'task' && rec.status !== 'Done' && (
                          <button
                            type="button"
                            disabled={!canWrite}
                            onClick={() => {
                              void reviewTaskExecution(securityContext, rec, 'Approved', 'Verified execution criteria met.')
                                .then(() => notify('info', 'Task Approved', `Approved task ${rec.code} and marked Done.`))
                                .catch(notifyError);
                            }}
                            className="px-2 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer text-[10px]"
                          >
                            Verify & Approve
                          </button>
                        )}

                        {/* CRM Lead Actions */}
                        {rec.module === 'lead' && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedLeadForDetail(rec)}
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                              title="View details & activity history"
                            >
                              <History className="w-3 h-3 text-sky-400" />
                              <span>Details</span>
                            </button>

                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => setSelectedLeadForEdit(rec)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                                title="Edit lead information"
                              >
                                <Edit2 className="w-3 h-3 text-slate-400" />
                                <span>Edit</span>
                              </button>
                            )}

                            {canWrite && rec.status !== 'Closed Won' && (
                              <button
                                type="button"
                                onClick={() => setSelectedLeadForFollowUp(rec)}
                                className="px-2 py-1 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-[10px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                                title="Schedule sales follow-up call/meeting"
                              >
                                <Calendar className="w-3 h-3" />
                                <span>Follow-Up</span>
                              </button>
                            )}

                            {/* Lead -> Customer conversion */}
                            {rec.status !== 'Closed Won' && (
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() =>
                                  void convertLeadToCustomer(securityContext, rec, records)
                                    .then(() =>
                                      notify(
                                        'info',
                                        'Lead Converted',
                                        `Converted ${rec.code} into an active Customer.`
                                      )
                                    )
                                    .catch(notifyError)
                                }
                                className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer transition-colors"
                              >
                                Convert → Customer
                              </button>
                            )}
                          </div>
                        )}

                        {/* Quotation -> Sales Order + Invoice + Journal */}
                        {rec.module === 'quotation' && rec.status !== 'Accepted' && (
                          <button
                            type="button"
                            disabled={!canWrite}
                            onClick={() => {
                              void convertQuoteToOrderAndInvoice(
                                securityContext,
                                rec,
                                records
                              )
                                .then(() =>
                                  notify(
                                    'info',
                                    'Order & Invoice Generated',
                                    `Converted ${rec.code} into Sales Order, GST Invoice, and AR Journal.`
                                  )
                                )
                                .catch(notifyError);
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer transition-colors"
                          >
                            Convert → Order & Invoice
                          </button>
                        )}

                        {/* Invoice -> Settle Payment & Print */}
                        {rec.module === 'invoice' && (
                          <>
                            {rec.status !== 'Paid' && rec.status !== 'Cancelled' && (
                              <>
                                <button
                                  type="button"
                                  disabled={!canWrite}
                                  onClick={() => {
                                    setConsequentialAction({
                                      title: 'Settle Invoice Payment',
                                      description: `Are you sure you want to record a full payment for ${rec.code}? This will transition the status to Paid and update the account balances.`,
                                      confirmLabel: 'Record Payment',
                                      tone: 'emerald',
                                      record: rec,
                                      onConfirm: async () => {
                                        await settleInvoicePayment(securityContext, rec, 'UPI / Bank NEFT', records);
                                        notify('info', 'Invoice Settled', `Settled ${rec.code} and posted Bank/AR journal.`);
                                      },
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer transition-colors"
                                >
                                  Record Payment
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const reminder = generateWhatsAppPaymentReminder({
                                      customerName: rec.partyName || 'Customer',
                                      customerPhone: rec.partyEmail || '',
                                      invoiceCode: rec.code,
                                      amountDue: rec.balance || rec.amount || 0,
                                      dueDateIso: rec.dateIso || new Date().toISOString().slice(0, 10),
                                      businessName: activeWorkspace.name,
                                      upiId: activeWorkspace.taxId ? `${activeWorkspace.slug}@upi` : undefined,
                                    });
                                    window.open(reminder.whatsappUrl, '_blank');
                                    notify('info', 'WhatsApp Follow-up Generated', `Opened WhatsApp payment collection link for ${rec.code}.`);
                                  }}
                                  className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 inline-flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Send className="w-3 h-3 text-emerald-400" />
                                  <span>WhatsApp Follow-up</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setPrintRecord(rec)}
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print</span>
                            </button>
                          </>
                        )}

                        {/* Recurring Schedule -> Generate Tax Invoice + AR Journal */}
                        {rec.module === 'recurring_schedule' && rec.status === 'Active' && (
                          <button
                            type="button"
                            disabled={!canWrite}
                            onClick={() => {
                              void runRecurringInvoiceCycle(
                                securityContext,
                                rec,
                                records
                              )
                                .then((invCode) =>
                                  notify(
                                    'info',
                                    'Recurring Cycle Executed',
                                    `Generated GST Invoice ${invCode} and posted balanced AR journal.`
                                  )
                                )
                                .catch(notifyError);
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer transition-colors"
                          >
                            Run Cycle → Invoice
                          </button>
                        )}

                        {/* Purchase Order -> GRN + 3-Way Matched Vendor Bill */}
                        {rec.module === 'purchase_order' && rec.status !== 'Received' && (
                          <button
                            type="button"
                            disabled={!canWrite}
                            onClick={() => {
                              const linkedProd = productsList.find(
                                (p) => p.code === rec.referenceCode
                              );
                              void receivePurchaseOrderWithGrnAndBill(
                                securityContext,
                                rec,
                                linkedProd,
                                records
                              )
                                .then(() =>
                                  notify(
                                    'info',
                                    'GRN & 3-Way Match Complete',
                                    `Received ${rec.code}, updated stock, and posted 3-way matched Vendor Bill.`
                                  )
                                )
                                .catch(notifyError);
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer transition-colors"
                          >
                            Receive GRN & 3-Way Match
                          </button>
                        )}

                        {/* Vendor Bill -> Settle AP Payment */}
                        {rec.module === 'vendor_bill' &&
                          rec.status !== 'Paid' &&
                          rec.status !== 'Cancelled' && (
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => {
                                void settleVendorBillPayment(
                                  securityContext,
                                  rec,
                                  records
                                )
                                  .then(() =>
                                    notify(
                                      'info',
                                      'Vendor Bill Paid',
                                      `Settled ${rec.code} and posted balanced AP/Bank journal.`
                                    )
                                  )
                                  .catch(notifyError);
                              }}
                              className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 disabled:opacity-40 cursor-pointer transition-colors"
                            >
                              Pay Vendor Bill
                            </button>
                          )}

                        {/* Product -> Quick Inter-Warehouse Transfer */}
                        {rec.module === 'product' && rec.quantity >= 2 && (
                          <button
                            type="button"
                            disabled={!canWrite}
                            onClick={() => {
                              const destWarehouse =
                                rec.category === 'WH-MUM-01'
                                  ? 'WH-BLR-02'
                                  : 'WH-MUM-01';
                              void executeWarehouseTransfer(
                                securityContext,
                                rec,
                                Math.min(2, rec.quantity),
                                destWarehouse,
                                records
                              )
                                .then(() =>
                                  notify(
                                    'info',
                                    'Warehouse Transfer Logged',
                                    `Transferred stock of ${rec.code} to ${destWarehouse}.`
                                  )
                                )
                                .catch(notifyError);
                            }}
                            className="px-2.5 py-1 rounded bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 disabled:opacity-40 cursor-pointer transition-colors"
                          >
                            Transfer WH
                          </button>
                        )}

                        {canWrite && rec.module !== 'lead' && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(rec)}
                            className="p-1.5 rounded text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer transition-colors"
                            title="Edit Record"
                            aria-label={`Edit ${rec.code}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!canDelete}
                          onClick={() => setPendingDeleteRecord(rec)}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-30 cursor-pointer transition-colors"
                          title="Delete Record (Owner/Admin)"
                          aria-label={`Delete ${rec.code}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Destructive Delete Confirmation Modal */}
      <ConfirmDestructiveModal
        open={Boolean(pendingDeleteRecord)}
        title={`Delete ${activeTab.label} Record?`}
        recordLabel={
          pendingDeleteRecord
            ? `${pendingDeleteRecord.code} — ${pendingDeleteRecord.title}`
            : undefined
        }
        description="This action permanently removes the record from your tenant subcollection and writes an immutable entry to the Workspace Audit Log."
        confirmLabel="Delete Record"
        busy={deletingRecord}
        onConfirm={() => void handleConfirmDeleteRecord()}
        onCancel={() => setPendingDeleteRecord(null)}
      />

      {/* Create / Edit Record Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-white">
                {editingRecord
                  ? `Edit ${effectiveCreateConfig.label} Record (${editingRecord.code})`
                  : `Create ${effectiveCreateConfig.label} Record`}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingRecord(null);
                  setCreateModalModuleOverride(null);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">Primary Title / Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={`Enter ${effectiveCreateConfig.label} title...`}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Subtitle / Description</label>
                  <input
                    type="text"
                    maxLength={160}
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="Optional line details..."
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Document / Record Code (Auto if blank)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder={`${effectiveCreateConfig.codePrefix}-0001`}
                    className="w-full px-3 py-2 font-mono uppercase bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Date (Supports Old Historical &amp; New Dates)
                  </label>
                  <input
                    type="date"
                    value={dateIso}
                    onChange={(e) => setDateIso(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {(
                      ('statusOptions' in effectiveCreateConfig &&
                      Array.isArray(effectiveCreateConfig.statusOptions)
                        ? effectiveCreateConfig.statusOptions
                        : activeTab.statusOptions) || [effectiveCreateConfig.defaultStatus]
                    ).map((opt: string) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">{effectiveCreateConfig.partyLabel}</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={partyName}
                    onChange={(e) => setPartyName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Email / Phone Contact</label>
                  <input
                    type="text"
                    maxLength={254}
                    value={partyEmail}
                    onChange={(e) => setPartyEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Party GSTIN / HSN / Reference Code
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={referenceCode}
                    onChange={(e) => setReferenceCode(e.target.value.toUpperCase())}
                    placeholder="e.g. 27AABCU9603R1ZM or HSN/SKU"
                    className="w-full px-3 py-2 font-mono uppercase bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Priority Level</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">{effectiveCreateConfig.amountLabel}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      if (effectiveCreateConfig.module === 'journal_entry') {
                        setTaxAmount(e.target.value);
                      }
                    }}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">{effectiveCreateConfig.taxLabel}</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={
                      !entitlements.gstInvoicingIncluded &&
                      (effectiveCreateConfig.module === 'invoice' ||
                        effectiveCreateConfig.module === 'quotation' ||
                        effectiveCreateConfig.module === 'sales_order' ||
                        effectiveCreateConfig.module === 'recurring_schedule')
                    }
                    value={taxAmount}
                    onChange={(e) => setTaxAmount(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white disabled:opacity-50"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">{effectiveCreateConfig.qtyLabel}</label>
                  <input
                    type="number"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    {effectiveCreateConfig.module === 'product'
                      ? 'Low-Stock Alert Threshold'
                      : 'Min Threshold / Reorder Point'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={minThreshold}
                    onChange={(e) => setMinThreshold(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">Category / Warehouse / Unit</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                {(effectiveCreateConfig.module === 'invoice' ||
                  effectiveCreateConfig.module === 'quotation' ||
                  effectiveCreateConfig.module === 'sales_order' ||
                  effectiveCreateConfig.module === 'recurring_schedule' ||
                  effectiveCreateConfig.module === 'vendor_bill' ||
                  effectiveCreateConfig.module === 'purchase_order' ||
                  effectiveCreateConfig.module === 'expense') && (
                  <div className="sm:col-span-2 p-3 bg-slate-950/80 border border-slate-800 rounded-md space-y-2.5">
                    {entitlements.gstInvoicingIncluded ||
                    effectiveCreateConfig.module === 'vendor_bill' ||
                    effectiveCreateConfig.module === 'purchase_order' ||
                    effectiveCreateConfig.module === 'expense' ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-400">Tax Supply Mode &amp; Statutory GST Rate:</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              value={gstSupplyType}
                              onChange={(e) => setGstSupplyType(e.target.value as GstSupplyType)}
                              aria-label="GST Supply Type"
                              className="px-2 py-0.5 text-[11px] font-mono rounded bg-slate-900 border border-slate-700 text-emerald-300"
                            >
                              <option value="intra_state">CGST + SGST</option>
                              <option value="intra_ut">CGST + UTGST</option>
                              <option value="inter_state">IGST (Inter-State)</option>
                            </select>
                            {COMMON_GST_RATES.map((rate) => (
                              <button
                                key={rate}
                                type="button"
                                onClick={() => {
                                  const base = Number(amount) || 0;
                                  const calculated = roundToTwoDecimals((base * rate) / 100);
                                  setTaxAmount(String(calculated));
                                }}
                                className="px-2 py-0.5 text-[11px] font-mono rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                              >
                                {rate}% GST
                              </button>
                            ))}
                          </div>
                        </div>
                        {Number(amount) > 0 && (
                          <div className="text-[11px] font-mono text-emerald-400/90 pt-1.5 border-t border-slate-900 flex flex-wrap justify-between gap-2">
                            <span>
                              Taxable: {formatInr(Number(amount) || 0)} + GST: {formatInr(Number(taxAmount) || 0)} (
                              {gstSupplyType === 'inter_state'
                                ? `IGST ${formatInr(Number(taxAmount) || 0)}`
                                : gstSupplyType === 'intra_ut'
                                ? `CGST ${formatInr((Number(taxAmount) || 0) / 2)} + UTGST ${formatInr((Number(taxAmount) || 0) / 2)}`
                                : `CGST ${formatInr((Number(taxAmount) || 0) / 2)} + SGST ${formatInr((Number(taxAmount) || 0) / 2)}`}
                              )
                            </span>
                            <span className="font-semibold text-white">
                              Total: {formatInr((Number(amount) || 0) + (Number(taxAmount) || 0))}
                            </span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-amber-300">
                          Basic Billing active (Starter). Statutory GST tax rates, CGST/SGST splits &amp; e-Invoicing unlock on NEXVORA Growth (₹899/mo).
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowCreateModal(false);
                            onSelectSection?.('subscription_billing');
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold shrink-0 cursor-pointer"
                        >
                          Upgrade
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">Notes / Specifications</label>
                  <input
                    type="text"
                    maxLength={600}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    setEditingRecord(null);
                    setCreateModalModuleOverride(null);
                  }}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submitting
                    ? 'Saving...'
                    : editingRecord
                    ? 'Save Changes'
                    : 'Create Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Commercial Tax Invoice Modal */}
      {printRecord && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-lg p-8 space-y-6">
            <div className="flex items-start justify-between border-b border-slate-800 pb-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <NexvoraLogo size="sm" variant="full" />
                  <span className="text-xs font-mono text-emerald-400">
                    {entitlements.gstInvoicingIncluded ? 'COMMERCIAL TAX INVOICE' : 'BILL OF SUPPLY / BASIC RECEIPT'} · {activeWorkspace.name}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-white font-mono mt-1 font-display tracking-tight">
                  {printRecord.code}
                </h2>
                <div className="text-xs text-slate-400 mt-0.5 font-mono">
                  {entitlements.gstInvoicingIncluded
                    ? `GSTIN: ${activeWorkspace.taxId || 'Registered Workspace'} · `
                    : 'Non-GST Basic Billing · '}
                  Date: {printRecord.dateIso}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrintRecord(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs border-b border-slate-800 pb-4">
              <div>
                <div className="text-slate-400">Billed To:</div>
                <div className="text-white font-semibold mt-0.5">
                  {printRecord.partyName || printRecord.title}
                </div>
                <div className="text-slate-400 font-mono">{printRecord.partyEmail}</div>
              </div>
              <div className="text-right font-mono">
                <div className="text-slate-400">Status: {printRecord.status.toUpperCase()}</div>
                <div className="text-slate-300 mt-0.5">
                  Reference: {printRecord.referenceCode || 'Direct'}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs font-mono">
              {entitlements.gstInvoicingIncluded && activeWorkspace.taxId && (
                <div className="flex justify-between py-1 border-b border-slate-800/60 text-slate-400">
                  <span>Supplier GSTIN</span>
                  <span className="text-emerald-400 font-semibold">{activeWorkspace.taxId}</span>
                </div>
              )}
              <div className="flex justify-between py-1.5 border-b border-slate-800/60">
                <span className="text-slate-400">Item / Description</span>
                <span className="text-white">{printRecord.title}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800/60">
                <span className="text-slate-400">
                  {entitlements.gstInvoicingIncluded ? 'Taxable Subtotal' : 'Bill Subtotal'}
                </span>
                <span className="text-white tabular-nums">
                  {formatInr(printRecord.amount)}
                </span>
              </div>
              {entitlements.gstInvoicingIncluded && printRecord.taxAmount > 0 && (() => {
                const wsState = validateGstin(activeWorkspace.taxId || '').stateCode || '27';
                const { supplyType } = detectSupplyTypeFromRecord(printRecord, wsState);
                if (supplyType === 'inter_state') {
                  return (
                    <div className="flex justify-between py-1 border-b border-slate-800/60 text-slate-300">
                      <span className="text-slate-400">IGST (Integrated Tax)</span>
                      <span className="tabular-nums">{formatInr(roundToTwoDecimals(printRecord.taxAmount))}</span>
                    </div>
                  );
                }
                const half = roundToTwoDecimals(printRecord.taxAmount / 2);
                const rem = roundToTwoDecimals(printRecord.taxAmount - half);
                return (
                  <>
                    <div className="flex justify-between py-1 border-b border-slate-800/60 text-slate-300">
                      <span className="text-slate-400">CGST (Central Tax)</span>
                      <span className="tabular-nums">{formatInr(half)}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-800/60 text-slate-300">
                      <span className="text-slate-400">
                        {supplyType === 'intra_ut' ? 'UTGST (Union Territory Tax)' : 'SGST (State Tax)'}
                      </span>
                      <span className="tabular-nums">{formatInr(rem)}</span>
                    </div>
                  </>
                );
              })()}
              <div className="flex justify-between py-2 text-sm font-bold text-emerald-400">
                <span>Grand Total (INR)</span>
                <span className="tabular-nums">
                  {formatInr(roundToTwoDecimals(printRecord.amount + printRecord.taxAmount))}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className={`px-4 py-2 text-xs font-semibold rounded inline-flex items-center gap-1.5 cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
              >
                <Printer className="w-4 h-4" />
                <span>Print / Save PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      <CsvImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        defaultModule={
          activeTab.module === 'product'
            ? 'product'
            : activeTab.module === 'vendor'
            ? 'vendor'
            : 'customer'
        }
      />

      {/* Instant NPCI UPI QR Payment Modal */}
      <UpiPaymentQrModal
        open={showUpiModal}
        onClose={() => {
          setShowUpiModal(false);
          setSelectedUpiRecord(null);
        }}
        record={selectedUpiRecord}
        upiVpa={activeWorkspace.taxId ? `${activeWorkspace.slug}@upi` : 'merchant@upi'}
        payeeName={activeWorkspace.name}
        onPaymentSettled={(rec) => {
          void settleInvoicePayment(securityContext, rec, 'UPI / Instant QR', records)
            .then(() => notify('info', 'Payment Recorded via UPI', `Invoice ${rec.code} settled.`))
            .catch(notifyError);
        }}
      />

      {/* Statutory GSTR-1 & GSTR-3B Tax Return Summary Modal */}
      <GstReturnSummaryModal
        open={showGstReturnModal}
        onClose={() => setShowGstReturnModal(false)}
        records={records}
        workspaceName={activeWorkspace.name}
        gstin={activeWorkspace.taxId || '27AABCU9603R1ZM'}
      />

      {/* CRM Dedicated Modals & Lead Detail Drawer */}
      <CreateLeadModal
        isOpen={showCreateLeadModal}
        onClose={() => setShowCreateLeadModal(false)}
        onSuccess={(leadId) => {
          setShowCreateLeadModal(false);
          const liveLead = records.find((r) => r.recordId === leadId);
          if (liveLead) setSelectedLeadForDetail(liveLead);
        }}
        members={members}
        securityContext={securityContext}
        notify={notify}
        notifyError={notifyError}
      />

      {selectedLeadForEdit && (
        <EditLeadModal
          isOpen={Boolean(selectedLeadForEdit)}
          onClose={() => setSelectedLeadForEdit(null)}
          onSuccess={() => setSelectedLeadForEdit(null)}
          lead={selectedLeadForEdit}
          members={members}
          securityContext={securityContext}
          notify={notify}
          notifyError={notifyError}
        />
      )}

      {selectedLeadForFollowUp && (
        <ScheduleFollowUpModal
          isOpen={Boolean(selectedLeadForFollowUp)}
          onClose={() => setSelectedLeadForFollowUp(null)}
          onSuccess={() => setSelectedLeadForFollowUp(null)}
          lead={selectedLeadForFollowUp}
          members={members}
          securityContext={securityContext}
          notify={notify}
          notifyError={notifyError}
        />
      )}

      {selectedFollowUpToComplete && (
        <CompleteFollowUpModal
          isOpen={Boolean(selectedFollowUpToComplete)}
          onClose={() => setSelectedFollowUpToComplete(null)}
          onSuccess={() => setSelectedFollowUpToComplete(null)}
          lead={selectedFollowUpToComplete.lead}
          followUp={selectedFollowUpToComplete.followUp}
          securityContext={securityContext}
          notify={notify}
          notifyError={notifyError}
        />
      )}

      {selectedLeadForDetail && (
        <LeadDetailDrawer
          isOpen={Boolean(selectedLeadForDetail)}
          onClose={() => setSelectedLeadForDetail(null)}
          lead={records.find((r) => r.recordId === selectedLeadForDetail.recordId) || selectedLeadForDetail}
          records={records}
          auditLogs={auditLogs}
          members={members}
          securityContext={securityContext}
          canWrite={canWrite}
          onEditLead={() => {
            const current = records.find((r) => r.recordId === selectedLeadForDetail.recordId) || selectedLeadForDetail;
            setSelectedLeadForEdit(current);
          }}
          onScheduleFollowUp={() => {
            const current = records.find((r) => r.recordId === selectedLeadForDetail.recordId) || selectedLeadForDetail;
            setSelectedLeadForFollowUp(current);
          }}
          onCompleteFollowUp={(followUp) => {
            const current = records.find((r) => r.recordId === selectedLeadForDetail.recordId) || selectedLeadForDetail;
            setSelectedFollowUpToComplete({ lead: current, followUp });
          }}
          onConvertToCustomer={(lead) => {
            void convertLeadToCustomer(securityContext, lead, records)
              .then(() =>
                notify('info', 'Lead Converted', `Converted ${lead.code} into an active Customer.`)
              )
              .catch(notifyError);
          }}
          onUpdateStage={async (newStage) => {
            await updateLeadStage(securityContext, selectedLeadForDetail.recordId, newStage);
            notify('info', 'Stage Updated', `Updated ${selectedLeadForDetail.code} stage to "${newStage}".`);
          }}
        />
      )}

      {showWorkforceOpsModal && (
        <WorkforceOpsModal
          isOpen={showWorkforceOpsModal}
          onClose={() => setShowWorkforceOpsModal(false)}
          records={records}
          members={members}
          securityContext={securityContext}
          canWrite={canWrite}
          notify={notify}
          notifyError={notifyError}
        />
      )}

      {showInventoryAuditModal && (
        <InventoryAuditModal
          isOpen={showInventoryAuditModal}
          onClose={() => setShowInventoryAuditModal(false)}
        />
      )}

      {/* Consequential Action Confirmation Modal */}
      {consequentialAction && (
        <ConfirmConsequentialModal
          open={true}
          title={consequentialAction.title}
          description={consequentialAction.description}
          recordLabel={`${consequentialAction.record.code}: ${consequentialAction.record.title}`}
          confirmLabel={consequentialAction.confirmLabel}
          tone={consequentialAction.tone}
          busy={submitting}
          onCancel={() => setConsequentialAction(null)}
          onConfirm={async () => {
            setSubmitting(true);
            try {
              await consequentialAction.onConfirm();
              setConsequentialAction(null);
            } catch (err) {
              notifyError(err);
            } finally {
              setSubmitting(false);
            }
          }}
        />
      )}
    </div>
  );
};

export default ErpModulesView;
