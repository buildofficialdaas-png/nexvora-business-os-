import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Briefcase,
  Check,
  Database,
  FileText,
  FolderKanban,
  Plus,
  Search,
  Shield,
  Trash2,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { hasPermission } from '../security/primitives';
import {
  ASSET_LIFECYCLE_STATUS_LIST,
  ASSET_MAINTENANCE_RECORD_STATUS_LIST,
  ASSET_MAINTENANCE_TYPE_LIST,
  assignOrReturnCompanyAsset,
  completeAssetMaintenanceRecord,
  createAssetMaintenanceRecord,
  createCompanyAssetRecord,
  DEPRECIATION_METHOD_LIST,
  emitAssetMaintenanceAndWarrantyReminders,
  evaluateAssetPortfolioKpis,
  parseAssetMaintenancePayload,
  parseCompanyAssetPayload,
  postAssetDepreciationJournal,
  seedAssetsAndEquipmentSampleData,
} from '../services/assetManagementService';
import { deleteWorkspaceRecord, updateWorkspaceRecord } from '../services/erpService';
import { SUBSCRIPTION_STATE_CATALOG } from '../services/subscriptionDomain';
import type {
  AssetMaintenanceRecordStatus,
  AssetMaintenanceType,
  CompanyAssetLifecycleStatus,
  DepreciationMethod,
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

interface AssetsEquipmentViewProps {
  onNavigate: (section: NavigationSectionId) => void;
}

type AssetsSubTab = 'assets' | 'maintenance' | 'valuation';

export const AssetsEquipmentView: React.FC<AssetsEquipmentViewProps> = ({
  onNavigate,
}) => {
  const {
    activeWorkspace,
    businessConfig,
    records,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [activeTab, setActiveTab] = useState<AssetsSubTab>('assets');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [seeding, setSeeding] = useState(false);
  const [emittingReminders, setEmittingReminders] = useState(false);

  // Register Company Asset Modal State
  const [showCreateAssetModal, setShowCreateAssetModal] = useState(false);
  const [assetTitle, setAssetTitle] = useState('');
  const [assetSerial, setAssetSerial] = useState('');
  const [assetCategory, setAssetCategory] = useState('');
  const [assetPurchaseDate, setAssetPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [assetPurchaseValue, setAssetPurchaseValue] = useState('450000');
  const [assetSalvageValue, setAssetSalvageValue] = useState('45000');
  const [assetUsefulLife, setAssetUsefulLife] = useState('5');
  const [assetDepMethod, setAssetDepMethod] =
    useState<DepreciationMethod>('Straight-Line (SLM)');
  const [assetLocation, setAssetLocation] = useState('Primary Facility · Bay 1');
  const [assetEmployeeId, setAssetEmployeeId] = useState('');
  const [assetEmployeeName, setAssetEmployeeName] = useState('Ananya Deshmukh');
  const [assetEmployeeEmail, setAssetEmployeeEmail] = useState(
    'ananya.d@workspace-team.in'
  );
  const [assetVendorId, setAssetVendorId] = useState('');
  const [assetVendorName, setAssetVendorName] = useState(
    'Bharat Cloud & Industrial Supplies'
  );
  const [assetPoCode, setAssetPoCode] = useState('PO-2026-001');
  const [assetWarrantyExpiry, setAssetWarrantyExpiry] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 365);
    return d.toISOString().slice(0, 10);
  });
  const [assetNextServiceDate, setAssetNextServiceDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 90);
    return d.toISOString().slice(0, 10);
  });
  const [assetLifecycleStatus, setAssetLifecycleStatus] =
    useState<CompanyAssetLifecycleStatus>('Assigned / In Use');
  const [assetCreateVaultDoc, setAssetCreateVaultDoc] = useState(true);
  const [assetSpecs, setAssetSpecs] = useState('');
  const [savingAsset, setSavingAsset] = useState(false);

  // Assign / Return Asset Modal State
  const [assignTargetAsset, setAssignTargetAsset] = useState<WorkspaceRecord | null>(
    null
  );
  const [assignAction, setAssignAction] = useState<
    'Assigned' | 'Returned' | 'Transferred'
  >('Assigned');
  const [assignEmployeeId, setAssignEmployeeId] = useState('');
  const [assignEmployeeName, setAssignEmployeeName] = useState('');
  const [assignEmployeeEmail, setAssignEmployeeEmail] = useState('');
  const [assignLocation, setAssignLocation] = useState('');
  const [assignConditionNote, setAssignConditionNote] = useState('');
  const [savingAssign, setSavingAssign] = useState(false);

  // Create Maintenance Modal State
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false);
  const [mntAssetRecordId, setMntAssetRecordId] = useState('');
  const [mntType, setMntType] = useState<AssetMaintenanceType>(
    'Preventive Maintenance'
  );
  const [mntScheduledDate, setMntScheduledDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [mntNextReminderDate, setMntNextReminderDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 90);
    return d.toISOString().slice(0, 10);
  });
  const [mntVendorTech, setMntVendorTech] = useState(
    'Bharat Cloud Field Engineering'
  );
  const [mntServiceCost, setMntServiceCost] = useState('12000');
  const [mntTaxAmount, setMntTaxAmount] = useState('2160');
  const [mntWarrantyCovered, setMntWarrantyCovered] = useState(false);
  const [mntStatus, setMntStatus] =
    useState<AssetMaintenanceRecordStatus>('Scheduled');
  const [mntNotes, setMntNotes] = useState('');
  const [savingMnt, setSavingMnt] = useState(false);

  // Inspect Asset Dossier & Custody History Modal
  const [inspectedAsset, setInspectedAsset] = useState<WorkspaceRecord | null>(null);
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<WorkspaceRecord | null>(null);

  const companyAssets = useMemo(
    () => records.filter((r) => r.module === 'company_asset'),
    [records]
  );
  const maintenanceRecords = useMemo(
    () => records.filter((r) => r.module === 'asset_maintenance'),
    [records]
  );
  const employeesList = useMemo(
    () => records.filter((r) => r.module === 'employee'),
    [records]
  );
  const vendorsList = useMemo(
    () => records.filter((r) => r.module === 'vendor'),
    [records]
  );
  const purchaseOrdersList = useMemo(
    () => records.filter((r) => r.module === 'purchase_order'),
    [records]
  );

  const kpis = useMemo(() => evaluateAssetPortfolioKpis(records), [records]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return companyAssets.filter((ast) => {
      const meta = parseCompanyAssetPayload(ast);
      if (statusFilter !== 'ALL' && ast.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ast.code.toLowerCase().includes(q) ||
        ast.title.toLowerCase().includes(q) ||
        meta.serialNumber.toLowerCase().includes(q) ||
        meta.assetCategory.toLowerCase().includes(q) ||
        meta.locationFacility.toLowerCase().includes(q) ||
        meta.assignedEmployeeName.toLowerCase().includes(q) ||
        meta.vendorName.toLowerCase().includes(q)
      );
    });
  }, [companyAssets, statusFilter, searchQuery]);

  const filteredMaintenance = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return maintenanceRecords.filter((mnt) => {
      const meta = parseAssetMaintenancePayload(mnt);
      if (statusFilter !== 'ALL' && mnt.status !== statusFilter) return false;
      if (!q) return true;
      return (
        mnt.code.toLowerCase().includes(q) ||
        mnt.title.toLowerCase().includes(q) ||
        meta.assetCode.toLowerCase().includes(q) ||
        meta.vendorOrTechnician.toLowerCase().includes(q) ||
        meta.maintenanceType.toLowerCase().includes(q)
      );
    });
  }, [maintenanceRecords, statusFilter, searchQuery]);

  if (!activeWorkspace || !securityContext) return null;

  const canWrite =
    hasPermission(effectiveRole, 'module:write') && !securityContext.isReadOnly;
  const subMeta = SUBSCRIPTION_STATE_CATALOG[activeWorkspace.subscriptionStatus];

  const handleSeedAssets = async () => {
    setSeeding(true);
    try {
      const count = await seedAssetsAndEquipmentSampleData(
        securityContext,
        activeWorkspace.businessType,
        records
      );
      if (count > 0) {
        notify(
          'info',
          'Assets & Maintenance Seeded',
          `Populated ${count} ${businessConfig.label} company assets and maintenance records.`
        );
      } else {
        notify(
          'info',
          'Assets Already Present',
          'Company assets and maintenance logs are already populated in this workspace.'
        );
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setSeeding(false);
    }
  };

  const handleEmitReminders = async () => {
    setEmittingReminders(true);
    try {
      const emitted = await emitAssetMaintenanceAndWarrantyReminders(
        securityContext,
        records
      );
      notify(
        'info',
        'Asset Reminders Processed',
        emitted > 0
          ? `Emitted ${emitted} warranty and maintenance reminder notifications.`
          : 'All upcoming warranty and maintenance reminders are already active.'
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setEmittingReminders(false);
    }
  };

  const openCreateAssetModal = () => {
    setAssetTitle('');
    setAssetSerial(`SN-${Date.now().toString(36).slice(-5).toUpperCase()}`);
    setAssetCategory(businessConfig.terminology.assetEntity);
    setAssetPurchaseValue('450000');
    setAssetSalvageValue('45000');
    setAssetUsefulLife('5');
    setAssetDepMethod('Straight-Line (SLM)');
    setAssetLocation(`${businessConfig.terminology.workspaceUnit} · Bay 1`);
    const firstEmp = employeesList[0];
    setAssetEmployeeId(firstEmp?.recordId || '');
    setAssetEmployeeName(firstEmp?.title || 'Ananya Deshmukh');
    setAssetEmployeeEmail(firstEmp?.partyEmail || 'ananya.d@workspace-team.in');
    const firstVnd = vendorsList[0];
    setAssetVendorId(firstVnd?.recordId || '');
    setAssetVendorName(firstVnd?.title || 'Bharat Cloud & Industrial Supplies');
    setAssetPoCode(purchaseOrdersList[0]?.code || 'PO-2026-001');
    setAssetLifecycleStatus('Assigned / In Use');
    setAssetCreateVaultDoc(true);
    setAssetSpecs('ISO calibrated, tagged with QR asset plate');
    setShowCreateAssetModal(true);
  };

  const handleCreateAssetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAsset(true);
    try {
      const code = await createCompanyAssetRecord(
        securityContext,
        {
          title: assetTitle,
          serialNumber: assetSerial,
          assetCategory,
          purchaseDateIso: assetPurchaseDate,
          purchaseValue: Number(assetPurchaseValue) || 0,
          salvageValue: Number(assetSalvageValue) || 0,
          usefulLifeYears: Number(assetUsefulLife) || 5,
          depreciationMethod: assetDepMethod,
          locationFacility: assetLocation,
          assignedEmployeeRecordId: assetEmployeeId,
          assignedEmployeeName: assetEmployeeName,
          assignedEmployeeEmail: assetEmployeeEmail,
          vendorRecordId: assetVendorId,
          vendorName: assetVendorName,
          purchaseOrderCode: assetPoCode,
          warrantyExpiryDateIso: assetWarrantyExpiry,
          nextMaintenanceDueIso: assetNextServiceDate,
          lifecycleStatus: assetLifecycleStatus,
          createVaultCertDocument: assetCreateVaultDoc,
          specifications: assetSpecs,
        },
        records
      );
      setShowCreateAssetModal(false);
      notify(
        'info',
        'Company Asset Registered',
        `Created ${code} with automatic depreciation schedule and Vault certificate linkage.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingAsset(false);
    }
  };

  const openAssignModal = (assetRec: WorkspaceRecord) => {
    const meta = parseCompanyAssetPayload(assetRec);
    setAssignTargetAsset(assetRec);
    setAssignAction(
      assetRec.status === 'Assigned / In Use' ? 'Returned' : 'Assigned'
    );
    const firstEmp = employeesList[0];
    setAssignEmployeeId(firstEmp?.recordId || '');
    setAssignEmployeeName(
      meta.assignedEmployeeName || firstEmp?.title || 'Ananya Deshmukh'
    );
    setAssignEmployeeEmail(
      meta.assignedEmployeeEmail ||
        firstEmp?.partyEmail ||
        'ananya.d@workspace-team.in'
    );
    setAssignLocation(meta.locationFacility);
    setAssignConditionNote('Verified operational condition during custody handover');
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTargetAsset) return;
    setSavingAssign(true);
    try {
      await assignOrReturnCompanyAsset(
        securityContext,
        assignTargetAsset,
        {
          action: assignAction,
          employeeRecordId: assignEmployeeId,
          employeeName: assignEmployeeName,
          employeeEmail: assignEmployeeEmail,
          locationFacility: assignLocation,
          conditionNote: assignConditionNote,
        },
        records
      );
      setAssignTargetAsset(null);
      notify(
        'info',
        `Asset ${assignAction}`,
        `Recorded ${assignAction.toLowerCase()} custody log for ${assignTargetAsset.code}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingAssign(false);
    }
  };

  const openCreateMaintenanceModal = (preselectedAsset?: WorkspaceRecord) => {
    const target = preselectedAsset || companyAssets[0];
    setMntAssetRecordId(target?.recordId || '');
    setMntType('Preventive Maintenance');
    setMntVendorTech('Authorized OEM Service Engineer');
    setMntServiceCost('12000');
    setMntTaxAmount('2160');
    setMntWarrantyCovered(false);
    setMntStatus('Scheduled');
    setMntNotes('Preventive inspection, safety check, and calibration verification.');
    setShowMaintenanceModal(true);
  };

  const handleCreateMaintenanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMnt(true);
    try {
      const code = await createAssetMaintenanceRecord(
        securityContext,
        {
          assetRecordId: mntAssetRecordId,
          maintenanceType: mntType,
          scheduledDateIso: mntScheduledDate,
          nextReminderDateIso: mntNextReminderDate,
          vendorOrTechnician: mntVendorTech,
          serviceCost: Number(mntServiceCost) || 0,
          taxAmount: Number(mntTaxAmount) || 0,
          coveredUnderWarranty: mntWarrantyCovered,
          status: mntStatus,
          workPerformedNotes: mntNotes,
        },
        records
      );
      setShowMaintenanceModal(false);
      setActiveTab('maintenance');
      notify(
        'info',
        'Maintenance Record Logged',
        `Created ${code} and synced asset maintenance status & accounting OPEX.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingMnt(false);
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
                Safe Read-Only Mode Active ({subMeta.label})
              </div>
              <p className="text-xs text-amber-300/80 mt-0.5">
                {subMeta.operationalImpact} Fixed-asset registers, custody history, and
                depreciation schedules remain preserved.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('subscription_billing')}
            className="px-3.5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md whitespace-nowrap cursor-pointer"
          >
            Manage Subscription State
          </button>
        </div>
      )}

      {/* Module Header */}
      <PageHeader
        badge={`${businessConfig.label} · ${businessConfig.terminology.assetEntity} · SLM & WDV`}
        title={businessConfig.terminology.assetsSectionLabel}
        description="Company asset register, employee custody assignment/return history, preventive maintenance & calibration logs, warranty reminders, and automated depreciation journals connected with Employees, Vendors, Purchasing, Accounting, and Document Vault."
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <>
            {companyAssets.length === 0 && maintenanceRecords.length === 0 && (
              <button
                type="button"
                disabled={seeding || !canWrite}
                onClick={() => void handleSeedAssets()}
                className="px-3.5 py-2 text-xs font-medium text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/10 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {seeding ? 'Seeding...' : `Seed ${businessConfig.label} Assets`}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={emittingReminders || !canWrite || companyAssets.length === 0}
              onClick={() => void handleEmitReminders()}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Bell className="w-3.5 h-3.5 text-amber-400" />
              <span>Emit Warranty/Service Reminders</span>
            </button>
            <button
              type="button"
              disabled={!canWrite || companyAssets.length === 0}
              onClick={() => openCreateMaintenanceModal()}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>+ Log Maintenance</span>
            </button>
            <button
              type="button"
              disabled={!canWrite}
              onClick={openCreateAssetModal}
              className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>+ Register Company Asset</span>
            </button>
          </>
        }
      />

      {/* 6-Card Asset & Equipment KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
        <KpiCard
          label="Active Asset Pool"
          value={`${kpis.totalAssetsCount} Assets`}
          sublabel={`${kpis.assignedInUseCount} Assigned (${kpis.utilizationRatePct}%) · ${kpis.availableCount} Spare`}
          tone="default"
        />
        <KpiCard
          label="Gross Purchase Cost"
          value={`${activeWorkspace.currency} ${kpis.grossPurchaseValue.toLocaleString()}`}
          sublabel="Capital Acquisition Basis"
          tone="default"
        />
        <KpiCard
          label="Accumulated Depreciation"
          value={`${activeWorkspace.currency} ${kpis.totalAccumulatedDepreciation.toLocaleString()}`}
          sublabel={`Annual: ${activeWorkspace.currency} ${kpis.annualDepreciationRunRate.toLocaleString()}/yr`}
          tone="amber"
        />
        <KpiCard
          label="Net Book Value (NBV)"
          value={`${activeWorkspace.currency} ${kpis.totalNetBookValue.toLocaleString()}`}
          sublabel="Current Carrying Value"
          tone="emerald"
        />
        <KpiCard
          label="Warranty & AMC Watch"
          value={`${kpis.warrantyExpiringOrExpiredCount} Alerts`}
          sublabel="Expiring (<60d) or Expired"
          tone={kpis.warrantyExpiringOrExpiredCount > 0 ? 'amber' : 'emerald'}
        />
        <KpiCard
          label="Maintenance & Service"
          value={`${kpis.totalMaintenanceRecordsCount} Logs · ${kpis.maintenanceDueOrOverdueCount} Due`}
          sublabel={`OPEX: ${activeWorkspace.currency} ${kpis.totalMaintenanceSpend.toLocaleString()}`}
          tone="sky"
        />
      </section>

      {/* Sub-Tabs & Filter Bar */}
      <div className="space-y-4">
        <SegmentedTabs
          activeTab={activeTab}
          onChange={(id) => {
            setActiveTab(id);
            setStatusFilter('ALL');
          }}
          activeTextClass={businessConfig.theme.activeTextClass}
          tabs={[
            {
              id: 'assets',
              label: 'Company Assets & Custody',
              count: companyAssets.length,
              icon: Shield,
            },
            {
              id: 'maintenance',
              label: 'Maintenance, Calibration & Reminders',
              count: maintenanceRecords.length,
              icon: Wrench,
            },
            {
              id: 'valuation',
              label: 'Depreciation Valuation & ERP Links',
              icon: FolderKanban,
            },
          ]}
        />

        {activeTab !== 'valuation' && (
          <FilterToolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search asset ID, serial, custodian, vendor..."
            resultCount={
              activeTab === 'assets' ? filteredAssets.length : filteredMaintenance.length
            }
            totalCount={
              activeTab === 'assets' ? companyAssets.length : maintenanceRecords.length
            }
            filters={
              activeTab === 'assets' ? (
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                >
                  <option value="ALL">All Asset Lifecycle States</option>
                  {ASSET_LIFECYCLE_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200"
                >
                  <option value="ALL">All Maintenance States</option>
                  {ASSET_MAINTENANCE_RECORD_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              )
            }
          />
        )}
      </div>

      {/* TAB 1: COMPANY ASSETS REGISTER */}
      {activeTab === 'assets' && (
        <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs font-medium text-white">
              Fixed-Asset Register · Employee Custody · Warranty & Depreciation Schedule
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400">
              <button
                type="button"
                onClick={() => onNavigate('hr_projects')}
                className="hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5" />
                <span>Employees ({employeesList.length})</span>
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('purchasing')}
                className="hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Vendors & POs</span>
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('accounting')}
                className="hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Depreciation Journals</span>
              </button>
            </div>
          </div>

          <div className="overflow-hidden border border-slate-800/80 rounded-md">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[140px]">Asset ID · Serial</th>
                  <th className="py-3 px-4">Asset & Location</th>
                  <th className="py-3 px-4 w-[180px]">Custodian · Vendor</th>
                  <th className="py-3 px-4 w-[180px]">Warranty · Maintenance</th>
                  <th className="py-3 px-4 w-[120px]">Lifecycle Status</th>
                  <th className="py-3 px-4 text-right w-[110px]">Purchase Cost</th>
                  <th className="py-3 px-4 text-right w-[110px]">Accum. Dep.</th>
                  <th className="py-3 px-4 text-right w-[110px]">Net Book Value</th>
                  <th className="py-3 px-4 text-right w-[150px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredAssets.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      No company assets found. Click "+ Register Company Asset" or "Seed{' '}
                      {businessConfig.label} Assets" to populate.
                    </td>
                  </tr>
                ) : (
                  filteredAssets.map((ast) => {
                    const meta = parseCompanyAssetPayload(ast);
                    return (
                      <tr key={ast.recordId} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono truncate">
                          <div className="text-white font-semibold">{ast.code}</div>
                          <div className="text-slate-400 truncate">{meta.serialNumber}</div>
                          <div className="text-slate-500 truncate">
                            Acq: {meta.purchaseDateIso}
                          </div>
                        </td>
                        <td className="py-3 px-4 truncate">
                          <div className="font-medium text-white truncate">{ast.title}</div>
                          <div className="text-slate-400 truncate">
                            {meta.assetCategory} · {meta.locationFacility}
                          </div>
                          <div className="text-slate-500 font-mono truncate">
                            PO: {meta.purchaseOrderCode} · Vault: {meta.documentVaultCode}
                          </div>
                        </td>
                        <td className="py-3 px-4 truncate">
                          <div className="text-slate-200 truncate">
                            {meta.assignedEmployeeName || 'Unassigned (Pool)'}
                          </div>
                          <div className="text-slate-400 font-mono truncate">
                            Vendor: {meta.vendorName}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono truncate">
                          <div
                            className={
                              meta.warrantyStatus === 'Expired'
                                ? 'text-rose-400'
                                : meta.warrantyStatus === 'Expiring Soon (<60d)'
                                ? 'text-amber-400'
                                : 'text-emerald-400'
                            }
                          >
                            {meta.warrantyStatus} ({meta.warrantyExpiryDateIso})
                          </div>
                          <div className="text-slate-400 mt-0.5 truncate">
                            {meta.maintenanceStatus} · Due: {meta.nextMaintenanceDueIso}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono truncate">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={ast.status} />
                            {canWrite && (
                              <select
                                value={ast.status}
                                onChange={(e) =>
                                  void updateWorkspaceRecord(securityContext, ast, {
                                    status: e.target.value,
                                  }).catch(notifyError)
                                }
                                className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-300 w-full"
                              >
                                {ASSET_LIFECYCLE_STATUS_LIST.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300 truncate">
                          {activeWorkspace.currency} {meta.purchaseValue.toLocaleString()}
                          <div className="text-slate-500 text-[10px]">
                            {meta.usefulLifeYears}yr · {meta.depreciationMethod.slice(0, 3)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-400 truncate">
                          -{activeWorkspace.currency}{' '}
                          {meta.accumulatedDepreciation.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-400 truncate">
                          {activeWorkspace.currency} {meta.netBookValue.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono truncate">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => openAssignModal(ast)}
                              className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              {ast.status === 'Assigned / In Use'
                                ? 'Return'
                                : 'Assign'}
                            </button>
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() =>
                                void postAssetDepreciationJournal(
                                  securityContext,
                                  ast
                                )
                                  .then((jrnCode) =>
                                    notify(
                                      'info',
                                      'Depreciation Journal Posted',
                                      `Posted ${jrnCode} in Double-Entry Accounting and updated Net Book Value for ${ast.code}.`
                                    )
                                  )
                                  .catch(notifyError)
                              }
                              className="text-sky-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                            >
                              Depr
                            </button>
                            <button
                              type="button"
                              onClick={() => setInspectedAsset(ast)}
                              className="text-slate-300 hover:text-white cursor-pointer text-[10px]"
                            >
                              Hist
                            </button>
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => setPendingDeleteRecord(ast)}
                              className="text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                              title="Delete Asset"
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

      {/* TAB 2: MAINTENANCE RECORDS, CALIBRATIONS & REMINDERS */}
      {activeTab === 'maintenance' && (
        <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs font-medium text-white">
              Preventive Maintenance, Repairs, ISO Calibrations & Service Reminders
            </div>
            <button
              type="button"
              onClick={() => onNavigate('calendar_activities')}
              className="text-xs font-mono text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>View Surfaced Maintenance Reminders on Calendar</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-hidden border border-slate-800/80 rounded-md">
            <table className="w-full text-left border-collapse text-xs table-fixed">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-mono">
                  <th className="py-3 px-4 w-[110px]">Log Code · Date</th>
                  <th className="py-3 px-4">Asset & Maintenance Scope</th>
                  <th className="py-3 px-4 w-[160px]">Vendor / Technician</th>
                  <th className="py-3 px-4 w-[110px]">Next Reminder</th>
                  <th className="py-3 px-4 w-[100px]">Status</th>
                  <th className="py-3 px-4 text-right w-[110px]">Service Cost</th>
                  <th className="py-3 px-4 text-right w-[110px]">Linked Expense</th>
                  <th className="py-3 px-4 text-right w-[120px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredMaintenance.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      No maintenance logs found. Click "+ Log Maintenance" to schedule or
                      record service.
                    </td>
                  </tr>
                ) : (
                  filteredMaintenance.map((mnt) => {
                    const meta = parseAssetMaintenancePayload(mnt);
                    return (
                      <tr key={mnt.recordId} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono truncate">
                          <div className="text-white font-semibold">{mnt.code}</div>
                          <div className="text-slate-500 truncate">{meta.scheduledDateIso}</div>
                        </td>
                        <td className="py-3 px-4 truncate">
                          <div className="font-medium text-white truncate">{mnt.title}</div>
                          <div className="text-slate-400 font-mono truncate">
                            Asset: {meta.assetCode} · {meta.maintenanceType}
                          </div>
                          {meta.workPerformedNotes && (
                            <div className="text-slate-500 mt-0.5 truncate text-[10px]">
                              {meta.workPerformedNotes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 truncate">
                          <div className="text-slate-200 truncate">{meta.vendorOrTechnician}</div>
                          <div className="text-slate-500 font-mono truncate">
                            Ref: {meta.vendorCode}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300 truncate">
                          {meta.nextReminderDateIso}
                        </td>
                        <td className="py-3 px-4 font-mono truncate">
                          <StatusBadge status={mnt.status} />
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-white truncate">
                          {meta.coveredUnderWarranty ? (
                            <span className="text-emerald-400 text-[10px]">Warranty</span>
                          ) : (
                            <span>
                              {activeWorkspace.currency}{' '}
                              {(meta.serviceCost + meta.taxAmount).toLocaleString()}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-400 truncate">
                          {meta.linkedExpenseCode || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono truncate">
                          <div className="inline-flex items-center gap-1.5">
                            {mnt.status !== 'Completed' && (
                              <button
                                type="button"
                                disabled={!canWrite}
                                onClick={() =>
                                  void completeAssetMaintenanceRecord(
                                    securityContext,
                                    mnt,
                                    records
                                  )
                                    .then(() =>
                                      notify(
                                        'info',
                                        'Maintenance Completed',
                                        `Completed ${mnt.code} and restored ${meta.assetCode} to operational health.`
                                      )
                                    )
                                    .catch(notifyError)
                                }
                                className="text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer text-[10px]"
                              >
                                Complete
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => setPendingDeleteRecord(mnt)}
                              className="text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                              title="Delete Maintenance Record"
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

      {/* TAB 3: FIXED-ASSET VALUATION & CROSS-MODULE ERP LINKS */}
      {activeTab === 'valuation' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Fixed-Asset Valuation by Category (Gross vs Net Book Value)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Computed using Straight-Line (SLM) and Written Down Value (WDV) schedules.
                </p>
              </div>
              <Shield className="w-4 h-4 text-emerald-400" />
            </div>

            {kpis.categoryValuationBreakdown.length === 0 ? (
              <EmptyStatePanel
                title="No Fixed Assets Registered"
                description="Register company assets or seed sample equipment data to inspect category valuation and depreciation schedules."
                actionLabel={`Seed ${businessConfig.label} Assets`}
                disabled={!canWrite || seeding}
                onAction={() => void handleSeedAssets()}
              />
            ) : (
              <div className="space-y-3">
                {kpis.categoryValuationBreakdown.map((item) => {
                  const retentionRatio =
                    item.grossValue > 0
                      ? Math.min(100, Math.max(8, Math.round((item.netBookValue / item.grossValue) * 100)))
                      : 0;
                  return (
                    <div
                      key={item.category}
                      className="p-3.5 bg-slate-950/70 border border-slate-800 rounded space-y-2 text-xs font-mono"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-white font-sans font-medium">
                            {item.category}
                          </div>
                          <div className="text-slate-400 mt-0.5">
                            {item.assetsCount} Assets · Gross: {activeWorkspace.currency}{' '}
                            {item.grossValue.toLocaleString()}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-emerald-400 font-semibold tabular-nums">
                            NBV: {activeWorkspace.currency}{' '}
                            {item.netBookValue.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {retentionRatio}% Carrying Basis
                          </div>
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500/80 rounded-full"
                          style={{ width: `${retentionRatio}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Connected ERP Modules (Employees, Purchasing, Accounting, Vault)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Direct integration with existing workspace records without parallel data
                  silos.
                </p>
              </div>
              <FolderKanban className="w-4 h-4 text-emerald-400" />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              <button
                type="button"
                onClick={() => onNavigate('hr_projects')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">Employees & Custodians</div>
                <div className="text-white font-semibold mt-1">
                  {kpis.assignedInUseCount} Assigned Assets
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open HR & Staff</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('purchasing')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">Vendors & Purchase Orders</div>
                <div className="text-white font-semibold mt-1">
                  {vendorsList.length} OEM Vendors
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open Purchasing</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('accounting')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">Depreciation & Maintenance OPEX</div>
                <div className="text-white font-semibold mt-1">
                  {activeWorkspace.currency}{' '}
                  {kpis.totalAccumulatedDepreciation.toLocaleString()} Dep.
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open Accounting</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('documents_helpdesk')}
                className="p-3.5 bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded text-left cursor-pointer"
              >
                <div className="text-slate-400">Document Vault & Warranties</div>
                <div className="text-white font-semibold mt-1">
                  {records.filter((r) => r.module === 'document').length} Vault Dossiers
                </div>
                <div className="text-emerald-400 mt-1 inline-flex items-center gap-1">
                  <span>Open Document Vault</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Register Company Asset Modal */}
      {showCreateAssetModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Register Company Asset & Depreciation Schedule
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Links directly to Employee Custodian, OEM Vendor, Purchase Order, and
                  Document Vault.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateAssetModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateAssetSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Asset Name / Equipment Title *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={assetTitle}
                    onChange={(e) => setAssetTitle(e.target.value)}
                    placeholder="e.g. 5-Axis CNC Machining Center / 8x GPU Compute Rack"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Serial Number / Tag</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={assetSerial}
                    onChange={(e) => setAssetSerial(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Asset Category</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={assetCategory}
                    onChange={(e) => setAssetCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Purchase Value ({activeWorkspace.currency}) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="100"
                    required
                    value={assetPurchaseValue}
                    onChange={(e) => setAssetPurchaseValue(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Salvage / Residual Value ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="100"
                    value={assetSalvageValue}
                    onChange={(e) => setAssetSalvageValue(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Useful Life (Years)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={assetUsefulLife}
                    onChange={(e) => setAssetUsefulLife(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Depreciation Method</label>
                  <select
                    value={assetDepMethod}
                    onChange={(e) =>
                      setAssetDepMethod(e.target.value as DepreciationMethod)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {DEPRECIATION_METHOD_LIST.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Purchase Date</label>
                  <input
                    type="date"
                    value={assetPurchaseDate}
                    onChange={(e) => setAssetPurchaseDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Facility / Floor Location
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={assetLocation}
                    onChange={(e) => setAssetLocation(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Assigned Employee (From HR Roster)
                  </label>
                  <select
                    value={assetEmployeeId}
                    onChange={(e) => {
                      const eid = e.target.value;
                      setAssetEmployeeId(eid);
                      const emp = employeesList.find((x) => x.recordId === eid);
                      if (emp) {
                        setAssetEmployeeName(emp.title);
                        setAssetEmployeeEmail(emp.partyEmail);
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="">-- Custom or Unassigned --</option>
                    {employeesList.map((emp) => (
                      <option key={emp.recordId} value={emp.recordId}>
                        {emp.code} — {emp.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Custodian Name</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={assetEmployeeName}
                    onChange={(e) => setAssetEmployeeName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Supplier / OEM Vendor</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={assetVendorName}
                    onChange={(e) => setAssetVendorName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Linked Purchase Order Code
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={assetPoCode}
                    onChange={(e) => setAssetPoCode(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Warranty Expiry Date</label>
                  <input
                    type="date"
                    value={assetWarrantyExpiry}
                    onChange={(e) => setAssetWarrantyExpiry(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Next Preventive Service Due
                  </label>
                  <input
                    type="date"
                    value={assetNextServiceDate}
                    onChange={(e) => setAssetNextServiceDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                  <input
                    id="create-vault-cert-checkbox"
                    type="checkbox"
                    checked={assetCreateVaultDoc}
                    onChange={(e) => setAssetCreateVaultDoc(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950"
                  />
                  <label
                    htmlFor="create-vault-cert-checkbox"
                    className="text-slate-300 cursor-pointer"
                  >
                    Automatically generate linked Warranty & Commissioning Certificate in
                    Document Vault
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateAssetModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAsset}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {savingAsset ? 'Registering...' : 'Register Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign / Return / Transfer Asset Modal */}
      {assignTargetAsset && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Asset Custody Assignment / Return ({assignTargetAsset.code})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {assignTargetAsset.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTargetAsset(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAssignSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Custody Action</label>
                <select
                  value={assignAction}
                  onChange={(e) =>
                    setAssignAction(
                      e.target.value as 'Assigned' | 'Returned' | 'Transferred'
                    )
                  }
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                >
                  <option value="Assigned">Assign to Employee Custodian</option>
                  <option value="Transferred">Transfer Employee / Facility Location</option>
                  <option value="Returned">
                    Return Asset to Available Equipment Pool
                  </option>
                </select>
              </div>

              {assignAction !== 'Returned' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-slate-300 mb-1">
                      Select HR Employee
                    </label>
                    <select
                      value={assignEmployeeId}
                      onChange={(e) => {
                        const eid = e.target.value;
                        setAssignEmployeeId(eid);
                        const emp = employeesList.find((x) => x.recordId === eid);
                        if (emp) {
                          setAssignEmployeeName(emp.title);
                          setAssignEmployeeEmail(emp.partyEmail);
                        }
                      }}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                    >
                      <option value="">-- Custom Custodian --</option>
                      {employeesList.map((emp) => (
                        <option key={emp.recordId} value={emp.recordId}>
                          {emp.code} — {emp.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1">Employee Name *</label>
                    <input
                      type="text"
                      required
                      value={assignEmployeeName}
                      onChange={(e) => setAssignEmployeeName(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1">Employee Email</label>
                    <input
                      type="text"
                      value={assignEmployeeEmail}
                      onChange={(e) => setAssignEmployeeEmail(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-slate-300 mb-1">
                  Updated Facility / Station Location
                </label>
                <input
                  type="text"
                  value={assignLocation}
                  onChange={(e) => setAssignLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1">
                  Handover / Condition Verification Note
                </label>
                <input
                  type="text"
                  value={assignConditionNote}
                  onChange={(e) => setAssignConditionNote(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAssignTargetAsset(null)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAssign}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {savingAssign ? 'Recording...' : `Confirm ${assignAction}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log Maintenance / Calibration Modal */}
      {showMaintenanceModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Log Asset Maintenance, Repair or Calibration
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Updates asset health status, sets next service reminder, and posts non-warranty
                  OPEX to Accounting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMaintenanceModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateMaintenanceSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Select Company Asset *
                  </label>
                  <select
                    required
                    value={mntAssetRecordId}
                    onChange={(e) => setMntAssetRecordId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {companyAssets.map((ast) => (
                      <option key={ast.recordId} value={ast.recordId}>
                        {ast.code} — {ast.title} ({ast.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Maintenance Type</label>
                  <select
                    value={mntType}
                    onChange={(e) =>
                      setMntType(e.target.value as AssetMaintenanceType)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {ASSET_MAINTENANCE_TYPE_LIST.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Execution Status</label>
                  <select
                    value={mntStatus}
                    onChange={(e) =>
                      setMntStatus(e.target.value as AssetMaintenanceRecordStatus)
                    }
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {ASSET_MAINTENANCE_RECORD_STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Scheduled Date</label>
                  <input
                    type="date"
                    value={mntScheduledDate}
                    onChange={(e) => setMntScheduledDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">Next Service Reminder</label>
                  <input
                    type="date"
                    value={mntNextReminderDate}
                    onChange={(e) => setMntNextReminderDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Service Vendor / Engineer
                  </label>
                  <input
                    type="text"
                    value={mntVendorTech}
                    onChange={(e) => setMntVendorTech(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Service Cost ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={mntWarrantyCovered}
                    value={mntWarrantyCovered ? '0' : mntServiceCost}
                    onChange={(e) => setMntServiceCost(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white disabled:opacity-50"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">
                    Input GST ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={mntWarrantyCovered}
                    value={mntWarrantyCovered ? '0' : mntTaxAmount}
                    onChange={(e) => setMntTaxAmount(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-950 border border-slate-800 rounded text-white disabled:opacity-50"
                  />
                </div>

                <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                  <input
                    id="warranty-covered-checkbox"
                    type="checkbox"
                    checked={mntWarrantyCovered}
                    onChange={(e) => setMntWarrantyCovered(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950"
                  />
                  <label
                    htmlFor="warranty-covered-checkbox"
                    className="text-slate-300 cursor-pointer"
                  >
                    Covered under OEM Warranty / AMC (₹0 additional service charge)
                  </label>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-300 mb-1">
                    Work Performed / Calibration Notes
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={mntNotes}
                    onChange={(e) => setMntNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowMaintenanceModal(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMnt}
                  className={`px-4 py-2 text-xs font-semibold rounded cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  {savingMnt ? 'Saving...' : 'Save Maintenance Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect Asset Custody History & Dossier Modal */}
      {inspectedAsset && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          {(() => {
            const meta = parseCompanyAssetPayload(inspectedAsset);
            return (
              <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between border-b border-slate-800 pb-3">
                  <div>
                    <div className="text-xs font-mono text-emerald-400">
                      ASSET DOSSIER, DEPRECIATION & CUSTODY LEDGER · {inspectedAsset.code}
                    </div>
                    <h2 className="text-base font-semibold text-white mt-0.5">
                      {inspectedAsset.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedAsset(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                  <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded space-y-1.5">
                    <div className="text-slate-400">Depreciation & Valuation</div>
                    <div className="text-white">
                      Method: {meta.depreciationMethod} ({meta.usefulLifeYears} yrs)
                    </div>
                    <div className="text-white">
                      Purchase Value: {activeWorkspace.currency}{' '}
                      {meta.purchaseValue.toLocaleString()}
                    </div>
                    <div className="text-amber-400">
                      Accumulated Dep: -{activeWorkspace.currency}{' '}
                      {meta.accumulatedDepreciation.toLocaleString()}
                    </div>
                    <div className="text-emerald-400 font-semibold">
                      Net Book Value: {activeWorkspace.currency}{' '}
                      {meta.netBookValue.toLocaleString()}
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded space-y-1.5">
                    <div className="text-slate-400">Cross-Module References</div>
                    <div className="text-white">
                      Custodian: {meta.assignedEmployeeName || 'Unassigned Pool'}
                    </div>
                    <div className="text-white">
                      Vendor: {meta.vendorName} ({meta.vendorCode})
                    </div>
                    <div className="text-white">
                      Purchase Order: {meta.purchaseOrderCode}
                    </div>
                    <div className="text-white">
                      Document Vault: {meta.documentVaultCode}
                    </div>
                  </div>
                </div>

                {/* Assignment / Return Custody History Timeline */}
                <div className="space-y-2.5 text-xs">
                  <div className="font-semibold text-white">
                    Assignment, Transfer & Return History ({meta.assignmentHistory.length})
                  </div>
                  {meta.assignmentHistory.length === 0 ? (
                    <div className="p-4 bg-slate-950/70 border border-slate-800 rounded text-slate-400">
                      No custody movements recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {meta.assignmentHistory.map((entry) => (
                        <div
                          key={entry.logId}
                          className="p-3 bg-slate-950/70 border border-slate-800 rounded flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="font-mono text-emerald-400">
                              {entry.action.toUpperCase()} · {entry.dateIso}
                            </div>
                            <div className="text-white font-medium mt-0.5">
                              {entry.employeeName} · {entry.location}
                            </div>
                            <div className="text-slate-400 mt-0.5">
                              {entry.conditionNote}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedAsset(null);
                        onNavigate('hr_projects');
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                    >
                      Open Employee Roster
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedAsset(null);
                        onNavigate('purchasing');
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                    >
                      Open PO & Vendor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedAsset(null);
                        onNavigate('documents_helpdesk');
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                    >
                      Open Vault Certificate
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedAsset(null)}
                    className="px-4 py-1.5 text-slate-400 hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      <ConfirmDestructiveModal
        open={Boolean(pendingDeleteRecord)}
        title="Confirm Asset / Maintenance Record Deletion"
        recordLabel={
          pendingDeleteRecord
            ? `${pendingDeleteRecord.code} · ${pendingDeleteRecord.title}`
            : undefined
        }
        description="This action permanently deletes this record from the active tenant workspace and logs an entry in the RBAC audit trail."
        confirmLabel="Delete Record"
        onCancel={() => setPendingDeleteRecord(null)}
        onConfirm={() => {
          if (!pendingDeleteRecord) return;
          const target = pendingDeleteRecord;
          setPendingDeleteRecord(null);
          void deleteWorkspaceRecord(securityContext, target).catch(notifyError);
        }}
      />
    </div>
  );
};

export default AssetsEquipmentView;
