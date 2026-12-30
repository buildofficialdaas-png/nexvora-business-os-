import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardList,
  Cpu,
  Database,
  Factory,
  Layers,
  Lock,
  PackageCheck,
  PackagePlus,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { hasPermission } from '../security/primitives';
import {
  calculateBomUnitCosts,
  completeProductionOrder,
  createBillOfMaterials,
  createProductionOrderWithWorkOrders,
  evaluateMaterialAvailability,
  parseBomPayload,
  parseProductionOrderPayload,
  parseWorkOrderPayload,
  quickRestockRawMaterial,
  rollbackAndCancelProductionOrder,
  seedManufacturingSampleData,
  startProductionOrder,
  updateProductionOrderExecution,
  updateShopFloorWorkOrder,
} from '../services/manufacturingService';
import type {
  BomRawMaterialLine,
  NavigationSectionId,
  ProductionOrderStatus,
  WorkOrderStatus,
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

interface ManufacturingViewProps {
  onNavigate?: (section: NavigationSectionId) => void;
}

type ManufacturingTabId = 'production_orders' | 'boms' | 'work_orders' | 'mrp_costing';

export const ManufacturingView: React.FC<ManufacturingViewProps> = ({ onNavigate }) => {
  const {
    activeWorkspace,
    businessConfig,
    records,
    members,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [activeTab, setActiveTab] = useState<ManufacturingTabId>('production_orders');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Modals / Drawers state
  const [showCreateOrderModal, setShowCreateOrderModal] = useState(false);
  const [showCreateBomModal, setShowCreateBomModal] = useState(false);
  const [completingOrder, setCompletingOrder] = useState<WorkspaceRecord | null>(null);
  const [editingOrder, setEditingOrder] = useState<WorkspaceRecord | null>(null);
  const [pendingRollbackOrder, setPendingRollbackOrder] = useState<WorkspaceRecord | null>(null);

  // Create Production Order Form State
  const [selectedBomId, setSelectedBomId] = useState<string>('');
  const [orderPlannedQty, setOrderPlannedQty] = useState<string>('10');
  const [orderWorkCenter, setOrderWorkCenter] = useState<string>('');
  const [orderOperator, setOrderOperator] = useState<string>('');
  const [orderPriority, setOrderPriority] = useState<string>('high');
  const [orderStartDate, setOrderStartDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [orderEndDate, setOrderEndDate] = useState<string>(
    new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
  );
  const [orderRemarks, setOrderRemarks] = useState<string>('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Complete Production Order Form State
  const [completeOutputQty, setCompleteOutputQty] = useState<string>('10');
  const [completeScrapQty, setCompleteScrapQty] = useState<string>('0');
  const [completeLaborCost, setCompleteLaborCost] = useState<string>('0');
  const [completeExtraVarianceCost, setCompleteExtraVarianceCost] = useState<string>('0');

  // Edit / Reassign Production Order State
  const [editStatus, setEditStatus] = useState<ProductionOrderStatus>('In Progress');
  const [editWorkCenter, setEditWorkCenter] = useState<string>('');
  const [editOperator, setEditOperator] = useState<string>('');
  const [editExtraMatCost, setEditExtraMatCost] = useState<string>('0');
  const [editRemarks, setEditRemarks] = useState<string>('');

  // Create BOM Form State
  const [bomCode, setBomCode] = useState<string>(`BOM-${new Date().getFullYear()}-03`);
  const [bomTitle, setBomTitle] = useState<string>('');
  const [bomFgCode, setBomFgCode] = useState<string>('FG-5201');
  const [bomFgTitle, setBomFgTitle] = useState<string>('');
  const [bomFgSellingPrice, setBomFgSellingPrice] = useState<string>('14500');
  const [bomOutputUnit, setBomOutputUnit] = useState<string>('units');
  const [bomBaseOutputQty, setBomBaseOutputQty] = useState<string>('1');
  const [bomLaborCost, setBomLaborCost] = useState<string>('800');
  const [bomOverheadCost, setBomOverheadCost] = useState<string>('450');
  const [bomWorkCenter, setBomWorkCenter] = useState<string>('');
  const [bomRouting, setBomRouting] = useState<string>(
    'Stage 10 Material Kitting -> Stage 20 Core Fabrication -> Stage 30 Final QA'
  );
  const [bomMaterials, setBomMaterials] = useState<BomRawMaterialLine[]>([
    {
      materialRecordId: '',
      materialCode: 'RM-4101',
      materialTitle: 'Primary Raw Input A',
      qtyPerUnit: 2,
      unit: 'units',
      wastagePct: 5,
      unitCost: 850,
    },
  ]);
  const [submittingBom, setSubmittingBom] = useState(false);

  const products = useMemo(
    () => records.filter((r) => r.module === 'product'),
    [records]
  );
  const boms = useMemo(() => records.filter((r) => r.module === 'bom'), [records]);
  const productionOrders = useMemo(
    () => records.filter((r) => r.module === 'production_order'),
    [records]
  );
  const workOrders = useMemo(
    () => records.filter((r) => r.module === 'work_order'),
    [records]
  );
  const employees = useMemo(
    () => records.filter((r) => r.module === 'employee'),
    [records]
  );

  // Available operators from Employees + Workspace RBAC Members
  const operatorOptions = useMemo(() => {
    const names = new Set<string>();
    for (const emp of employees) {
      if (emp.title) names.add(emp.title);
    }
    for (const mem of members) {
      if (mem.displayName) names.add(mem.displayName);
    }
    if (names.size === 0) {
      names.add('Ananya Deshmukh');
      names.add('Rohan Kulkarni');
      names.add('Vikramaditya Sethi');
    }
    return Array.from(names);
  }, [employees, members]);

  // Comprehensive Manufacturing KPIs & MRP Aggregations
  const dashboardKpis = useMemo(() => {
    let plannedOrdersCount = 0;
    let plannedUnitsTotal = 0;
    let inProgressOrdersCount = 0;
    let inProgressUnitsTotal = 0;
    let completedOrdersCount = 0;
    let completedOutputUnits = 0;
    let totalStandardCost = 0;
    let totalActualCost = 0;
    let totalCostVariance = 0;

    // Track gross material demand across Planned/Draft orders
    const demandByMaterialCode = new Map<
      string,
      {
        materialCode: string;
        materialTitle: string;
        unit: string;
        unitCost: number;
        totalGrossRequired: number;
        linkedOrders: string[];
      }
    >();

    for (const prd of productionOrders) {
      const meta = parseProductionOrderPayload(prd);
      if (prd.status === 'Planned' || prd.status === 'Draft') {
        plannedOrdersCount += 1;
        plannedUnitsTotal += meta.plannedQty;
        totalStandardCost += meta.standardTotalCost;

        const linkedBom = boms.find(
          (b) =>
            (meta.bomRecordId && b.recordId === meta.bomRecordId) ||
            b.code.toLowerCase() === meta.bomCode.toLowerCase()
        );
        if (linkedBom) {
          const bomParsed = parseBomPayload(linkedBom);
          const avail = evaluateMaterialAvailability(bomParsed, meta.plannedQty, records);
          for (const line of avail.lines) {
            const key = line.materialCode.toUpperCase();
            const prev = demandByMaterialCode.get(key);
            if (prev) {
              prev.totalGrossRequired =
                Math.round((prev.totalGrossRequired + line.grossRequiredQty) * 100) / 100;
              prev.linkedOrders.push(prd.code);
            } else {
              demandByMaterialCode.set(key, {
                materialCode: line.materialCode,
                materialTitle: line.materialTitle,
                unit: line.unit,
                unitCost: line.unitCost,
                totalGrossRequired: line.grossRequiredQty,
                linkedOrders: [prd.code],
              });
            }
          }
        }
      } else if (prd.status === 'In Progress' || prd.status === 'Quality Check') {
        inProgressOrdersCount += 1;
        inProgressUnitsTotal += meta.plannedQty;
        totalStandardCost += meta.standardTotalCost;
        totalActualCost += meta.actualTotalCost;
        totalCostVariance += meta.costVariance;
      } else if (prd.status === 'Completed') {
        completedOrdersCount += 1;
        completedOutputUnits += meta.outputQty;
        totalStandardCost += meta.standardTotalCost;
        totalActualCost += meta.actualTotalCost;
        totalCostVariance += meta.costVariance;
      }
    }

    // Also include all BOM raw materials in MRP table even if no active planned order
    for (const bomRec of boms) {
      const bomParsed = parseBomPayload(bomRec);
      for (const m of bomParsed.materials) {
        const key = m.materialCode.toUpperCase();
        if (!demandByMaterialCode.has(key)) {
          demandByMaterialCode.set(key, {
            materialCode: m.materialCode,
            materialTitle: m.materialTitle,
            unit: m.unit,
            unitCost: m.unitCost,
            totalGrossRequired: 0,
            linkedOrders: [],
          });
        }
      }
    }

    const mrpRows = Array.from(demandByMaterialCode.values()).map((row) => {
      const prod = products.find(
        (p) => p.code.toUpperCase() === row.materialCode.toUpperCase()
      );
      const onHandStock = prod ? prod.quantity : 0;
      const reorderPoint = prod ? prod.minThreshold : 10;
      const shortageQty = Math.max(
        0,
        Math.round((row.totalGrossRequired - onHandStock) * 100) / 100
      );
      const isLowStock = onHandStock <= reorderPoint;
      const hasShortage = shortageQty > 0 || isLowStock;

      return {
        ...row,
        productRecord: prod,
        onHandStock,
        reorderPoint,
        shortageQty,
        isLowStock,
        hasShortage,
      };
    });

    const materialShortageCount = mrpRows.filter((r) => r.hasShortage).length;

    return {
      plannedOrdersCount,
      plannedUnitsTotal,
      inProgressOrdersCount,
      inProgressUnitsTotal,
      completedOrdersCount,
      completedOutputUnits,
      materialShortageCount,
      totalStandardCost: Math.round(totalStandardCost * 100) / 100,
      totalActualCost: Math.round(totalActualCost * 100) / 100,
      totalCostVariance: Math.round(totalCostVariance * 100) / 100,
      mrpRows,
    };
  }, [productionOrders, boms, products, records]);

  const t = businessConfig?.terminology || {
    manufacturingSectionLabel: 'Manufacturing & MRP Operations',
    productionOrderEntity: 'Production Orders',
    catalogEntity: 'Products',
  };
  const canWrite =
    effectiveRole && securityContext
      ? hasPermission(effectiveRole, 'module:write') && !securityContext.isReadOnly
      : false;

  const activeBomForModal =
    boms.find((b) => b.recordId === selectedBomId) || boms[0] || null;

  const modalAvailabilityPreview = useMemo(() => {
    if (!activeBomForModal) return null;
    const parsedBom = parseBomPayload(activeBomForModal);
    return evaluateMaterialAvailability(
      parsedBom,
      Math.max(1, Number(orderPlannedQty) || 1),
      records
    );
  }, [activeBomForModal, orderPlannedQty, records]);

  const bomBuilderCostPreview = useMemo(() => {
    return calculateBomUnitCosts({
      finishedProductId: '',
      finishedProductCode: bomFgCode,
      finishedProductTitle: bomFgTitle || bomTitle,
      outputUnit: bomOutputUnit,
      baseOutputQty: Math.max(1, Number(bomBaseOutputQty) || 1),
      laborCostPerUnit: Math.max(0, Number(bomLaborCost) || 0),
      overheadCostPerUnit: Math.max(0, Number(bomOverheadCost) || 0),
      defaultWorkCenter: bomWorkCenter,
      routingSummary: bomRouting,
      materials: bomMaterials,
    });
  }, [
    bomFgCode,
    bomFgTitle,
    bomTitle,
    bomOutputUnit,
    bomBaseOutputQty,
    bomLaborCost,
    bomOverheadCost,
    bomWorkCenter,
    bomRouting,
    bomMaterials,
  ]);

  const handleSeedManufacturing = async () => {
    if (!securityContext || !activeWorkspace) return;
    setSeeding(true);
    try {
      const count = await seedManufacturingSampleData(
        securityContext,
        activeWorkspace.businessType,
        records
      );
      notify(
        'info',
        'Manufacturing & BOM Data Seeded',
        `Populated ${count} ${businessConfig.label} records (Raw Materials, Finished Goods, BOMs, Production Orders & Work Orders).`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateProductionOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!securityContext || !activeWorkspace) return;
    if (!activeBomForModal) {
      notifyError(new Error('Please create or select a Bill of Materials (BOM) first.'));
      return;
    }
    setSubmittingOrder(true);
    try {
      await createProductionOrderWithWorkOrders(
        securityContext,
        {
          bomRecord: activeBomForModal,
          plannedQty: Math.max(1, Number(orderPlannedQty) || 1),
          workCenter:
            orderWorkCenter ||
            t.defaultWorkCenters[0] ||
            activeBomForModal.category ||
            'WC-MAIN-01',
          assignedOperator: orderOperator || operatorOptions[0] || 'Ananya Deshmukh',
          priority: orderPriority,
          plannedStartDate: orderStartDate,
          targetEndDate: orderEndDate,
          remarks: orderRemarks,
        },
        records
      );
      setShowCreateOrderModal(false);
      setOrderRemarks('');
      notify(
        'info',
        'Production Order Scheduled',
        `Created ${t.productionOrderEntity} and generated shop-floor Work Orders.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleStartOrder = async (prd: WorkspaceRecord) => {
    if (!securityContext || !activeWorkspace) return;
    setBusyId(prd.recordId);
    try {
      await startProductionOrder(securityContext, prd, records);
      notify(
        'info',
        `Production Started (${prd.code})`,
        'Raw materials (including wastage) have been deducted from Inventory with Stock Out movements.'
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenCompleteModal = (prd: WorkspaceRecord) => {
    const meta = parseProductionOrderPayload(prd);
    setCompletingOrder(prd);
    setCompleteOutputQty(String(meta.plannedQty));
    setCompleteScrapQty('0');
    setCompleteLaborCost(String(meta.standardLaborOverheadCost));
    setCompleteExtraVarianceCost('0');
  };

  const handleConfirmCompleteOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingOrder || !securityContext || !activeWorkspace) return;
    setBusyId(completingOrder.recordId);
    try {
      await completeProductionOrder(
        securityContext,
        completingOrder,
        {
          actualOutputQty: Math.max(1, Number(completeOutputQty) || 1),
          scrapQty: Math.max(0, Number(completeScrapQty) || 0),
          actualLaborOverheadCost: Math.max(0, Number(completeLaborCost) || 0),
          extraMaterialVarianceCost: Number(completeExtraVarianceCost) || 0,
        },
        records
      );
      setCompletingOrder(null);
      notify(
        'info',
        `Production Completed (${completingOrder.code})`,
        `Finished goods added to Inventory, Stock In movement logged, and WIP capitalization journal posted.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleRollbackOrder = async (prd: WorkspaceRecord) => {
    if (!securityContext || !activeWorkspace) return;
    setBusyId(prd.recordId);
    try {
      await rollbackAndCancelProductionOrder(
        securityContext,
        prd,
        'Operator initiated production rollback & stock restoration',
        records
      );
      notify(
        'warning',
        `Production Rolled Back (${prd.code})`,
        'Consumed raw materials have been safely restored to Inventory and linked Work Orders cancelled.'
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenEditOrder = (prd: WorkspaceRecord) => {
    const meta = parseProductionOrderPayload(prd);
    setEditingOrder(prd);
    setEditStatus(prd.status as ProductionOrderStatus);
    setEditWorkCenter(meta.workCenter);
    setEditOperator(meta.assignedOperator);
    setEditExtraMatCost('0');
    setEditRemarks(meta.remarks);
  };

  const handleSaveEditOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder || !securityContext || !activeWorkspace) return;
    setBusyId(editingOrder.recordId);
    try {
      await updateProductionOrderExecution(securityContext, editingOrder, {
        status: editStatus,
        workCenter: editWorkCenter,
        assignedOperator: editOperator,
        additionalMaterialOrScrapCost: Number(editExtraMatCost) || 0,
        remarks: editRemarks,
      });
      setEditingOrder(null);
      notify(
        'info',
        `Updated ${editingOrder.code}`,
        'Work center, operator assignment, and production status updated.'
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateBom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!securityContext || !activeWorkspace) return;
    setSubmittingBom(true);
    try {
      await createBillOfMaterials(
        securityContext,
        {
          code: bomCode.trim() || `BOM-${Date.now().toString().slice(-4)}`,
          title: bomTitle.trim() || `${bomFgTitle} — Master BOM`,
          finishedProductCode: bomFgCode.trim(),
          finishedProductTitle: bomFgTitle.trim() || bomTitle.trim(),
          finishedProductSellingPrice: Number(bomFgSellingPrice) || 12000,
          createFinishedProductInInventoryIfMissing: true,
          outputUnit: bomOutputUnit,
          baseOutputQty: Math.max(1, Number(bomBaseOutputQty) || 1),
          laborCostPerUnit: Math.max(0, Number(bomLaborCost) || 0),
          overheadCostPerUnit: Math.max(0, Number(bomOverheadCost) || 0),
          defaultWorkCenter: bomWorkCenter || t.defaultWorkCenters[0] || 'WC-MAIN-01',
          routingSummary: bomRouting,
          materials: bomMaterials,
        },
        products
      );
      setShowCreateBomModal(false);
      setBomTitle('');
      setBomFgTitle('');
      notify(
        'info',
        'Bill of Materials Created',
        `Created ${bomCode} and linked finished product ${bomFgCode} in Inventory.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmittingBom(false);
    }
  };

  const handleWorkOrderStep = async (
    wo: WorkspaceRecord,
    nextStatus: WorkOrderStatus
  ) => {
    if (!securityContext || !activeWorkspace) return;
    setBusyId(wo.recordId);
    try {
      const woMeta = parseWorkOrderPayload(wo);
      await updateShopFloorWorkOrder(securityContext, wo, {
        status: nextStatus,
        outputQty: nextStatus === 'Completed' ? woMeta.plannedQty : woMeta.outputQty,
        actualHours:
          nextStatus === 'Completed' && woMeta.actualHours === 0
            ? woMeta.plannedHours
            : woMeta.actualHours,
      });
      notify(
        'info',
        `Work Order ${wo.code} -> ${nextStatus}`,
        `Shop-floor operation status updated to ${nextStatus}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickRestock = async (
    materialCode: string,
    materialTitle: string,
    addQty: number,
    unitCost: number
  ) => {
    if (!securityContext || !activeWorkspace) return;
    setBusyId(materialCode);
    try {
      await quickRestockRawMaterial(
        securityContext,
        materialCode,
        materialTitle,
        addQty,
        unitCost,
        products
      );
      notify(
        'info',
        `Restocked ${materialCode} (+${addQty})`,
        `Added +${addQty} units of ${materialTitle} to Inventory and logged Stock In movement.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyId(null);
    }
  };

  const filteredProductionOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return productionOrders.filter((prd) => {
      if (statusFilter !== 'ALL' && prd.status !== statusFilter) return false;
      if (!q) return true;
      return (
        prd.code.toLowerCase().includes(q) ||
        prd.title.toLowerCase().includes(q) ||
        prd.category.toLowerCase().includes(q) ||
        prd.partyName.toLowerCase().includes(q) ||
        prd.referenceCode.toLowerCase().includes(q)
      );
    });
  }, [productionOrders, statusFilter, searchQuery]);

  const filteredWorkOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workOrders.filter((wo) => {
      if (statusFilter !== 'ALL' && wo.status !== statusFilter) return false;
      if (!q) return true;
      return (
        wo.code.toLowerCase().includes(q) ||
        wo.title.toLowerCase().includes(q) ||
        wo.category.toLowerCase().includes(q) ||
        wo.partyName.toLowerCase().includes(q) ||
        wo.referenceCode.toLowerCase().includes(q)
      );
    });
  }, [workOrders, statusFilter, searchQuery]);

  if (!activeWorkspace || !securityContext) return null;

  return (
    <div className="space-y-8">
      {/* Safe Read-Only Banner */}
      {securityContext.isReadOnly && (
        <div className="border border-amber-500/40 bg-amber-950/20 rounded-lg p-4 flex items-center justify-between gap-4 text-xs text-amber-200">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Safe Read-Only Mode Active ({activeWorkspace.subscriptionStatus.toUpperCase()}): All
              BOMs, Production Orders, and Cost Variances are viewable, while stock mutations are
              safely locked.
            </span>
          </div>
        </div>
      )}

      {/* Top Module Header */}
      <PageHeader
        badge={`${businessConfig.label} · ${t.manufacturingSectionLabel} · Stock Sync`}
        title={t.manufacturingSectionLabel}
        description={`Manage ${t.bomEntity}, ${t.productionOrderEntity}, and ${t.workOrderEntity} with live ${t.rawMaterialEntity} availability checks, wastage accounting, ${t.workCenterEntity} assignment, and atomic ${t.finishedGoodEntity} inventory movements.`}
        businessConfig={businessConfig}
        isReadOnly={securityContext.isReadOnly}
        effectiveRole={effectiveRole}
        actions={
          <>
            {boms.length === 0 && (
              <button
                type="button"
                disabled={!canWrite || seeding}
                onClick={() => void handleSeedManufacturing()}
                className="px-3.5 py-2 text-xs font-medium text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/10 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {seeding ? 'Seeding BOMs & Orders...' : `Seed ${businessConfig.label} BOMs & Orders`}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={!canWrite}
              onClick={() => {
                setBomWorkCenter(t.defaultWorkCenters[0] || 'WC-MAIN-01');
                setShowCreateBomModal(true);
              }}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>New {t.bomEntity.split(' ')[0]} / BOM</span>
            </button>

            <button
              type="button"
              disabled={!canWrite}
              onClick={() => {
                if (boms[0]) setSelectedBomId(boms[0].recordId);
                setOrderWorkCenter(t.defaultWorkCenters[0] || 'WC-MAIN-01');
                setOrderOperator(operatorOptions[0] || 'Ananya Deshmukh');
                setShowCreateOrderModal(true);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>New Production Order</span>
            </button>
          </>
        }
      />

      {/* 5-Column Manufacturing Dashboard KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <KpiCard
          label="Planned Production"
          value={`${dashboardKpis.plannedOrdersCount} Orders`}
          sublabel={`${dashboardKpis.plannedUnitsTotal} Planned Units · ${boms.length} Active BOMs`}
          tone="default"
        />
        <KpiCard
          label="In-Progress Orders"
          value={`${dashboardKpis.inProgressOrdersCount} Active Runs`}
          sublabel={`${dashboardKpis.inProgressUnitsTotal} WIP Units · ${workOrders.filter((w) => w.status === 'In Progress').length} Work Orders`}
          tone="sky"
        />
        <KpiCard
          label="Completed & Output"
          value={`${dashboardKpis.completedOutputUnits} Units Built`}
          sublabel={`${dashboardKpis.completedOrdersCount} Completed Orders Credited`}
          tone="emerald"
        />
        <KpiCard
          label="Material Shortages"
          value={`${dashboardKpis.materialShortageCount} Shortages`}
          sublabel={
            dashboardKpis.materialShortageCount > 0
              ? 'Inspect MRP tab to restock inputs'
              : 'All BOM inputs available'
          }
          tone={dashboardKpis.materialShortageCount > 0 ? 'amber' : 'emerald'}
        />
        <KpiCard
          label="Production Cost & Variance"
          value={`${activeWorkspace.currency} ${dashboardKpis.totalActualCost.toLocaleString()}`}
          sublabel={`Std: ${activeWorkspace.currency} ${dashboardKpis.totalStandardCost.toLocaleString()} · Var: ${dashboardKpis.totalCostVariance > 0 ? '+' : ''}${dashboardKpis.totalCostVariance.toLocaleString()}`}
          tone={
            dashboardKpis.totalCostVariance > 0
              ? 'rose'
              : dashboardKpis.totalCostVariance < 0
              ? 'emerald'
              : 'default'
          }
        />
      </section>

      {/* Sub-Navigation Tabs */}
      <SegmentedTabs
        activeTab={activeTab}
        onChange={(id) => {
          setActiveTab(id);
          setStatusFilter('ALL');
        }}
        activeTextClass={businessConfig.theme.activeTextClass}
        tabs={[
          {
            id: 'production_orders',
            label: t.productionOrderEntity,
            count: productionOrders.length,
            icon: Factory,
          },
          {
            id: 'boms',
            label: 'Products & BOMs',
            count: boms.length,
            icon: Layers,
          },
          {
            id: 'work_orders',
            label: t.workOrderEntity,
            count: workOrders.length,
            icon: Wrench,
          },
          {
            id: 'mrp_costing',
            label: 'Material Availability & Cost Variance',
            count: `${dashboardKpis.materialShortageCount} Alerts`,
            icon: ClipboardList,
          },
        ]}
      />

      {/* ===================================================================== */}
      {/* TAB 1: PRODUCTION ORDERS & INVENTORY SYNC                             */}
      {/* ===================================================================== */}
      {activeTab === 'production_orders' && (
        <section className="space-y-5">
          {/* Status Filter Strip */}
          <FilterToolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Filter by code, SKU, work center, operator..."
            resultCount={filteredProductionOrders.length}
            totalCount={productionOrders.length}
            filters={
              <div className="flex flex-wrap items-center gap-1.5">
                {['ALL', 'Planned', 'In Progress', 'Quality Check', 'Completed', 'Cancelled'].map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer ${
                        statusFilter === st
                          ? 'bg-slate-800 text-white border border-slate-700'
                          : 'bg-slate-950/60 text-slate-400 hover:text-white border border-slate-800/80'
                      }`}
                    >
                      {st}
                    </button>
                  )
                )}
              </div>
            }
            rightActions={
              onNavigate ? (
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-mono text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Inspect Live Inventory & Stock Movements</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : undefined
            }
          />

          {filteredProductionOrders.length === 0 ? (
            <EmptyStatePanel
              title={`No ${t.productionOrderEntity} Found`}
              description={`Seed sample BOMs, Raw Materials, and Production Orders for the ${businessConfig.label} vertical or schedule a new production run.`}
              actionLabel={
                seeding
                  ? 'Seeding Manufacturing Data...'
                  : `Seed ${businessConfig.label} Manufacturing Data`
              }
              disabled={!canWrite || seeding}
              onAction={() => void handleSeedManufacturing()}
            />
          ) : (
            <div className="space-y-4">
              {filteredProductionOrders.map((prd) => {
                const meta = parseProductionOrderPayload(prd);
                const linkedBom = boms.find(
                  (b) =>
                    (meta.bomRecordId && b.recordId === meta.bomRecordId) ||
                    b.code.toLowerCase() === meta.bomCode.toLowerCase()
                );
                const parsedBom = linkedBom ? parseBomPayload(linkedBom) : null;
                const liveAvailability =
                  parsedBom && (prd.status === 'Planned' || prd.status === 'Draft')
                    ? evaluateMaterialAvailability(parsedBom, meta.plannedQty, records)
                    : null;
                const isBusy = busyId === prd.recordId;

                return (
                  <div
                    key={prd.recordId}
                    className="border border-slate-800/90 bg-slate-900/40 rounded-lg p-5 space-y-4"
                  >
                    {/* Top Row: Identity, Status & Actions */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                          <span className="font-bold text-white">{prd.code}</span>
                          <span className="text-slate-600">·</span>
                          <StatusBadge status={prd.status} />
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-300">
                            Finished SKU: <strong className="text-white">{meta.finishedProductCode}</strong>
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400">BOM: {meta.bomCode}</span>
                        </div>
                        <h3 className="text-base font-semibold text-white">{prd.title}</h3>
                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 font-mono">
                          <span>
                            {t.workCenterEntity}: <strong className="text-slate-200">{meta.workCenter}</strong>
                          </span>
                          <span>
                            Assigned Operator:{' '}
                            <strong className="text-slate-200">{meta.assignedOperator}</strong>
                          </span>
                          <span>
                            Dates: {meta.plannedStartDate} → {meta.targetEndDate}
                            {meta.completedDate ? ` (Completed: ${meta.completedDate})` : ''}
                          </span>
                        </div>
                      </div>

                      {/* Lifecycle Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        {(prd.status === 'Planned' || prd.status === 'Draft') && (
                          <button
                            type="button"
                            disabled={!canWrite || isBusy}
                            onClick={() => void handleStartOrder(prd)}
                            className="px-3.5 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>
                              {isBusy ? 'Starting...' : 'Start Production (Consume Materials)'}
                            </span>
                          </button>
                        )}

                        {prd.status === 'In Progress' && (
                          <button
                            type="button"
                            disabled={!canWrite || isBusy}
                            onClick={() =>
                              void updateProductionOrderExecution(securityContext, prd, {
                                status: 'Quality Check',
                              }).then(() =>
                                notify(
                                  'info',
                                  `${prd.code} in Quality Check`,
                                  'Batch moved to Quality Check station before final stock-in.'
                                )
                              )
                            }
                            className="px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                            <span>Move to Quality Check</span>
                          </button>
                        )}

                        {(prd.status === 'In Progress' ||
                          prd.status === 'Quality Check' ||
                          prd.status === 'Planned') && (
                          <button
                            type="button"
                            disabled={!canWrite || isBusy}
                            onClick={() => handleOpenCompleteModal(prd)}
                            className="px-3.5 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            <span>Complete & Add Finished Goods</span>
                          </button>
                        )}

                        {prd.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={!canWrite || isBusy}
                            onClick={() => handleOpenEditOrder(prd)}
                            className="px-2.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded-md inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title="Reassign Work Center / Operator / Cost Adjustments"
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                            <span>Assign / Costing</span>
                          </button>
                        )}

                        {prd.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={!canWrite || isBusy}
                            onClick={() => setPendingRollbackOrder(prd)}
                            className="px-3 py-2 text-xs font-medium text-rose-300 hover:text-white bg-rose-950/30 hover:bg-rose-900/50 border border-rose-500/30 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>
                              {meta.materialsReservedOrConsumed
                                ? 'Rollback Stock & Cancel'
                                : 'Cancel'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Middle Row: Quantities & Production Costing / Variance Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono">
                      <div className="p-3 rounded bg-slate-950/70 border border-slate-800/80">
                        <div className="text-slate-500">Planned Qty</div>
                        <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
                          {meta.plannedQty} {meta.outputUnit}
                        </div>
                      </div>

                      <div className="p-3 rounded bg-slate-950/70 border border-slate-800/80">
                        <div className="text-slate-500">Consumed Material Qty</div>
                        <div className="text-sm font-bold text-sky-400 mt-0.5 tabular-nums">
                          {meta.consumedQty} inputs
                        </div>
                      </div>

                      <div className="p-3 rounded bg-slate-950/70 border border-slate-800/80">
                        <div className="text-slate-500">Finished Output Qty</div>
                        <div className="text-sm font-bold text-emerald-400 mt-0.5 tabular-nums">
                          {meta.outputQty} {meta.outputUnit}
                          {meta.scrapQty > 0 ? ` (${meta.scrapQty} scrap)` : ''}
                        </div>
                      </div>

                      <div className="p-3 rounded bg-slate-950/70 border border-slate-800/80">
                        <div className="text-slate-500">Standard Cost (BOM)</div>
                        <div className="text-sm font-bold text-slate-200 mt-0.5 tabular-nums">
                          {activeWorkspace.currency} {meta.standardTotalCost.toLocaleString()}
                        </div>
                      </div>

                      <div className="p-3 rounded bg-slate-950/70 border border-slate-800/80">
                        <div className="text-slate-500">Actual Production Cost</div>
                        <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
                          {activeWorkspace.currency} {meta.actualTotalCost.toLocaleString()}
                        </div>
                      </div>

                      <div className="p-3 rounded bg-slate-950/70 border border-slate-800/80">
                        <div className="text-slate-500">Cost Variance</div>
                        <div
                          className={`text-sm font-bold mt-0.5 tabular-nums ${
                            meta.costVariance > 0
                              ? 'text-rose-400'
                              : meta.costVariance < 0
                              ? 'text-emerald-400'
                              : 'text-slate-300'
                          }`}
                        >
                          {meta.costVariance > 0 ? '+' : ''}
                          {activeWorkspace.currency} {meta.costVariance.toLocaleString()}{' '}
                          {meta.costVariance < 0
                            ? '(Fav)'
                            : meta.costVariance > 0
                            ? '(Overrun)'
                            : '(On Target)'}
                        </div>
                      </div>
                    </div>

                    {/* Material Availability Check (for Planned orders) OR Consumed Manifest (for Active/Completed) */}
                    {liveAvailability && (
                      <div
                        className={`p-3.5 rounded-md border text-xs ${
                          liveAvailability.isFullyAvailable
                            ? 'border-emerald-500/30 bg-emerald-950/15'
                            : 'border-amber-500/40 bg-amber-950/20'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                          <div className="font-semibold flex items-center gap-2">
                            {liveAvailability.isFullyAvailable ? (
                              <>
                                <Check className="w-4 h-4 text-emerald-400" />
                                <span className="text-emerald-300">
                                  Material Availability Check Passed: All {liveAvailability.lines.length}{' '}
                                  raw materials in stock
                                </span>
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="w-4 h-4 text-amber-400" />
                                <span className="text-amber-300">
                                  Material Shortage Detected ({liveAvailability.shortageCount} SKU
                                  insufficient to start production)
                                </span>
                              </>
                            )}
                          </div>
                          {!liveAvailability.isFullyAvailable && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('mrp_costing')}
                              className="text-xs font-mono text-amber-300 underline cursor-pointer"
                            >
                              Restock Short Materials in 1 Click →
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono">
                          {liveAvailability.lines.map((line) => (
                            <div
                              key={line.materialCode}
                              className="px-3 py-2 rounded bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2"
                            >
                              <div>
                                <span className="text-white font-semibold">{line.materialCode}</span>{' '}
                                <span className="text-slate-400">{line.materialTitle}</span>
                                <div className="text-slate-500 mt-0.5">
                                  Need {line.grossRequiredQty} {line.unit} (incl. {line.wastagePct}%
                                  wastage) · In Stock: {line.availableStock} {line.unit}
                                </div>
                              </div>
                              {line.isAvailable ? (
                                <span className="text-emerald-400 shrink-0">READY</span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={!canWrite || busyId === line.materialCode}
                                  onClick={() =>
                                    void handleQuickRestock(
                                      line.materialCode,
                                      line.materialTitle,
                                      Math.ceil(line.shortageQty + 15),
                                      line.unitCost
                                    )
                                  }
                                  className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold rounded shrink-0 cursor-pointer"
                                >
                                  +Restock {Math.ceil(line.shortageQty + 15)} {line.unit}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {meta.consumedManifest.length > 0 && (
                      <div className="p-3.5 rounded-md border border-slate-800 bg-slate-950/60 text-xs space-y-2">
                        <div className="font-mono text-slate-300 flex items-center justify-between">
                          <span>
                            Inventory Consumption Ledger (Reserved & Deducted from Warehouse Stock)
                          </span>
                          <span className="text-emerald-400">
                            {meta.finishedGoodsCredited
                              ? `Finished Goods Credited (+${meta.outputQty} ${meta.finishedProductCode})`
                              : 'Rollback-Protected WIP'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono">
                          {meta.consumedManifest.map((c) => (
                            <div
                              key={c.materialCode}
                              className="px-3 py-1.5 rounded bg-slate-900 border border-slate-800/80 flex items-center justify-between"
                            >
                              <span className="text-slate-300">
                                {c.materialCode} · {c.materialTitle}
                              </span>
                              <span className="text-sky-400 tabular-nums">
                                -{c.consumedQty} {c.unit} ({activeWorkspace.currency}{' '}
                                {c.totalCost.toLocaleString()})
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: PRODUCTS & BILLS OF MATERIALS (BOMS)                           */}
      {/* ===================================================================== */}
      {activeTab === 'boms' && (
        <section className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                {t.bomEntity} & Finished-Product Specifications
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Define raw material quantities, units of measure, scrap/wastage tolerances, and
                standard unit production costs.
              </p>
            </div>
            <button
              type="button"
              disabled={!canWrite}
              onClick={() => {
                setBomWorkCenter(t.defaultWorkCenters[0] || 'WC-MAIN-01');
                setShowCreateBomModal(true);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>Create New BOM & Finished Product</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5">
            {boms.map((bomRec) => {
              const bom = parseBomPayload(bomRec);
              const costs = calculateBomUnitCosts(bom);
              const availability = evaluateMaterialAvailability(
                bom,
                bom.baseOutputQty,
                records
              );
              const fgProduct = products.find(
                (p) =>
                  (bom.finishedProductId && p.recordId === bom.finishedProductId) ||
                  p.code.toLowerCase() === bom.finishedProductCode.toLowerCase()
              );

              return (
                <div
                  key={bomRec.recordId}
                  className="border border-slate-800/90 bg-slate-900/40 rounded-lg p-6 space-y-5"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="font-bold text-white">{bomRec.code}</span>
                        <span className="text-slate-600">·</span>
                        <span className={businessConfig.theme.activeTextClass}>
                          Finished Good: {bom.finishedProductCode} ({bom.finishedProductTitle})
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400">
                          Current Finished Stock: {fgProduct ? fgProduct.quantity : 0}{' '}
                          {bom.outputUnit}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-white">{bomRec.title}</h3>
                      <p className="text-xs text-slate-400 font-mono">
                        Default {t.workCenterEntity}: {bom.defaultWorkCenter} · Routing:{' '}
                        {bom.routingSummary}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-right font-mono">
                        <div className="text-xs text-slate-400">Standard Unit Cost</div>
                        <div className="text-base font-bold text-white tabular-nums">
                          {activeWorkspace.currency} {costs.standardUnitCost.toLocaleString()} /{' '}
                          {bom.outputUnit}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canWrite}
                        onClick={() => {
                          setSelectedBomId(bomRec.recordId);
                          setOrderWorkCenter(bom.defaultWorkCenter);
                          setOrderOperator(operatorOptions[0] || 'Ananya Deshmukh');
                          setShowCreateOrderModal(true);
                        }}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Schedule Production Order</span>
                      </button>
                    </div>
                  </div>

                  {/* BOM Raw Materials Explosion Table */}
                  <div className="overflow-hidden border border-slate-800/80 rounded-md">
                    <table className="w-full text-left border-collapse text-xs table-fixed">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400 font-mono">
                          <th className="py-2 pr-4 w-[120px] pl-4">Raw Material SKU</th>
                          <th className="py-2 px-4">Component Name</th>
                          <th className="py-2 px-4 text-right w-[80px]">Base Qty</th>
                          <th className="py-2 px-4 text-right w-[80px]">Wastage %</th>
                          <th className="py-2 px-4 text-right w-[90px]">Effective Qty</th>
                          <th className="py-2 px-4 text-right w-[90px]">Unit Cost</th>
                          <th className="py-2 px-4 text-right w-[100px]">Line Cost</th>
                          <th className="py-2 pl-4 text-right w-[120px] pr-4">Live Warehouse Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-mono">
                        {availability.lines.map((line) => (
                          <tr key={line.materialCode} className="hover:bg-slate-900/50">
                            <td className="py-2.5 pr-4 pl-4 font-semibold text-white truncate">
                              {line.materialCode}
                            </td>
                            <td className="py-2.5 px-4 text-slate-200 font-sans truncate">
                              {line.materialTitle}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-slate-300 truncate">
                              {line.qtyPerUnit} {line.unit}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-amber-400 truncate">
                              {line.wastagePct}%
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-white font-semibold truncate">
                              {line.grossRequiredQty} {line.unit}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-slate-300 truncate">
                              {activeWorkspace.currency} {line.unitCost.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-white truncate">
                              {activeWorkspace.currency} {line.estimatedLineCost.toLocaleString()}
                            </td>
                            <td className="py-2.5 pl-4 pr-4 text-right tabular-nums truncate">
                              <span
                                className={
                                  line.isAvailable ? 'text-emerald-400' : 'text-rose-400 font-bold'
                                }
                              >
                                {line.availableStock} {line.unit}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Cost Summary Footer */}
                  <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-slate-400">
                    <div>
                      Base Output Yield: {bom.baseOutputQty} {bom.outputUnit} · Raw Materials Cost:{' '}
                      {activeWorkspace.currency} {costs.materialCostPerUnit.toLocaleString()} ·
                      Labor & Overhead: {activeWorkspace.currency}{' '}
                      {costs.laborOverheadPerUnit.toLocaleString()}
                    </div>
                    <div className="text-slate-200">
                      Total Standard Cost: {activeWorkspace.currency}{' '}
                      {costs.standardUnitCost.toLocaleString()} per {bom.outputUnit}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: SHOP-FLOOR WORK ORDERS & WORK-CENTER / EMPLOYEE ASSIGNMENT     */}
      {/* ===================================================================== */}
      {activeTab === 'work_orders' && (
        <section className="space-y-5">
          <FilterToolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Filter work orders by code, SKU, work center, operator..."
            resultCount={filteredWorkOrders.length}
            totalCount={workOrders.length}
            filters={
              <div className="flex flex-wrap items-center gap-1.5">
                {['ALL', 'Queued', 'In Progress', 'Quality Check', 'Completed', 'Cancelled'].map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer ${
                        statusFilter === st
                          ? 'bg-slate-800 text-white border border-slate-700'
                          : 'bg-slate-950/60 text-slate-400 hover:text-white border border-slate-800/80'
                      }`}
                    >
                      {st}
                    </button>
                  )
                )}
              </div>
            }
          />

          {filteredWorkOrders.length === 0 ? (
            <EmptyStatePanel
              title="No Shop-Floor Work Orders Found"
              description="No shop-floor Work Orders match the current filter. Schedule a Production Order or seed Manufacturing sample data to generate routing Work Orders."
              actionLabel={
                seeding
                  ? 'Seeding Manufacturing Data...'
                  : `Seed ${businessConfig.label} Manufacturing Data`
              }
              disabled={!canWrite || seeding}
              onAction={() => void handleSeedManufacturing()}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredWorkOrders.map((wo) => {
                const woMeta = parseWorkOrderPayload(wo);
                const isBusy = busyId === wo.recordId;
                return (
                  <div
                    key={wo.recordId}
                    className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="font-bold text-white">{wo.code}</span>
                        <span className="text-slate-600">·</span>
                        <StatusBadge status={wo.status} />
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-300">
                          Parent Order: <strong className="text-white">{woMeta.productionOrderCode}</strong>
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400">SKU: {woMeta.finishedProductCode}</span>
                      </div>

                      <h3 className="text-sm font-semibold text-white">{wo.title}</h3>
                      <p className="text-xs text-slate-400">{woMeta.instructions}</p>

                      <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-mono text-slate-400">
                        <span>
                          Work Center: <strong className="text-slate-200">{woMeta.workCenter}</strong>
                        </span>
                        <span>
                          Assigned Employee:{' '}
                          <strong className="text-slate-200">{woMeta.assignedOperator}</strong>
                        </span>
                        <span>
                          Planned: {woMeta.plannedQty} · Consumed: {woMeta.consumedQty} · Output:{' '}
                          {woMeta.outputQty}
                        </span>
                        <span>
                          Hours: {woMeta.actualHours}h / {woMeta.plannedHours}h
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {wo.status === 'Queued' && (
                        <button
                          type="button"
                          disabled={!canWrite || isBusy}
                          onClick={() => void handleWorkOrderStep(wo, 'In Progress')}
                          className="px-3 py-1.5 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded cursor-pointer disabled:opacity-50"
                        >
                          Start Work Order
                        </button>
                      )}
                      {wo.status === 'In Progress' && (
                        <button
                          type="button"
                          disabled={!canWrite || isBusy}
                          onClick={() => void handleWorkOrderStep(wo, 'Quality Check')}
                          className="px-3 py-1.5 text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded cursor-pointer disabled:opacity-50"
                        >
                          Send to QC
                        </button>
                      )}
                      {(wo.status === 'In Progress' || wo.status === 'Quality Check') && (
                        <button
                          type="button"
                          disabled={!canWrite || isBusy}
                          onClick={() => void handleWorkOrderStep(wo, 'Completed')}
                          className="px-3 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded cursor-pointer disabled:opacity-50"
                        >
                          Complete Operation
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: MATERIAL AVAILABILITY (MRP), COSTING & VARIANCE TRACKING       */}
      {/* ===================================================================== */}
      {activeTab === 'mrp_costing' && (
        <section className="space-y-8">
          {/* Section A: Material Availability & Shortage Matrix */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-semibold text-white">
                  01. Material Availability & Shortage Matrix (Live MRP)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Compares live Inventory stock against gross BOM requirements (including wastage)
                  for all planned production runs.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-400">
                1-Click Raw Material Replenishment Enabled
              </span>
            </div>

            {dashboardKpis.mrpRows.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                No BOM raw materials defined yet. Seed Manufacturing data or create a BOM to inspect
                live material availability.
              </div>
            ) : (
              <div className="overflow-hidden border border-slate-800/80 rounded-md">
                <table className="w-full text-left border-collapse text-xs table-fixed">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 font-mono">
                      <th className="py-2.5 pr-4 pl-4 w-[120px]">Material SKU</th>
                      <th className="py-2.5 px-4"> {t.rawMaterialEntity}</th>
                      <th className="py-2.5 px-4 text-right w-[110px]">On-Hand Stock</th>
                      <th className="py-2.5 px-4 text-right w-[140px]">Planned Gross Demand</th>
                      <th className="py-2.5 px-4 text-right w-[130px]">Shortage / Deficit</th>
                      <th className="py-2.5 px-4 w-[140px]">Availability Status</th>
                      <th className="py-2.5 pl-4 text-right w-[160px] pr-4">Inventory Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {dashboardKpis.mrpRows.map((row) => (
                      <tr key={row.materialCode} className="hover:bg-slate-900/50">
                        <td className="py-3 pr-4 pl-4 font-bold text-white truncate">{row.materialCode}</td>
                        <td className="py-3 px-4 font-sans text-slate-200 truncate">
                          <div>{row.materialTitle}</div>
                          {row.linkedOrders.length > 0 && (
                            <div className="text-[10px] text-slate-500 font-mono truncate">
                              Req by: {row.linkedOrders.join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-white truncate">
                          {row.onHandStock} {row.unit}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-slate-300 truncate">
                          {row.totalGrossRequired} {row.unit}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums truncate">
                          {row.shortageQty > 0 ? (
                            <span className="text-rose-400 font-bold">
                              -{row.shortageQty} {row.unit}
                            </span>
                          ) : (
                            <span className="text-emerald-400">0 {row.unit}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 truncate">
                          {row.shortageQty > 0 ? (
                            <span className="px-2 py-0.5 rounded border border-rose-500/40 bg-rose-500/10 text-rose-300 text-[10px]">
                              SHORTAGE
                            </span>
                          ) : row.isLowStock ? (
                            <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px]">
                              LOW STOCK
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-[10px]">
                              AVAILABLE
                            </span>
                          )}
                        </td>
                        <td className="py-3 pl-4 pr-4 text-right">
                          <button
                            type="button"
                            disabled={!canWrite || busyId === row.materialCode}
                            onClick={() =>
                              void handleQuickRestock(
                                row.materialCode,
                                row.materialTitle,
                                Math.max(25, Math.ceil(row.shortageQty + 20)),
                                row.unitCost
                              )
                            }
                            className="px-2 py-1 text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 rounded inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <PackagePlus className="w-3 h-3" />
                            <span>
                              Restock
                            </span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section B: Production Costing & Variance Ledger */}
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="border-b border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-white">
                  02. Production Costing & Variance Analysis Ledger
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tracks Standard BOM Cost vs Actual Material, Labor & Overhead Cost across all
                  production orders.
                </p>
              </div>
              <div className="text-xs font-mono text-slate-300">
                Net Variance: {activeWorkspace.currency}{' '}
                {dashboardKpis.totalCostVariance.toLocaleString()}
              </div>
            </div>

            <div className="overflow-hidden border border-slate-800/80 rounded-md">
              <table className="w-full text-left border-collapse text-xs table-fixed">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-mono">
                    <th className="py-2.5 pr-4 pl-4 w-[110px]">Order Code</th>
                    <th className="py-2.5 px-4">Finished Product</th>
                    <th className="py-2.5 px-4 w-[120px]">Status</th>
                    <th className="py-2.5 px-4 text-right w-[140px]">Planned / Output</th>
                    <th className="py-2.5 px-4 text-right w-[130px]">Standard Cost</th>
                    <th className="py-2.5 px-4 text-right w-[130px]">Actual Cost</th>
                    <th className="py-2.5 pl-4 text-right w-[140px] pr-4">Cost Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {productionOrders.map((prd) => {
                    const m = parseProductionOrderPayload(prd);
                    return (
                      <tr key={prd.recordId} className="hover:bg-slate-900/50">
                        <td className="py-2.5 pr-4 pl-4 font-bold text-white truncate">{prd.code}</td>
                        <td className="py-2.5 px-4 font-sans text-slate-200 truncate">
                          {m.finishedProductCode} — {m.finishedProductTitle}
                        </td>
                        <td className="py-2.5 px-4 text-slate-300 truncate">{prd.status}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-300 truncate">
                          {m.plannedQty} / {m.outputQty} {m.outputUnit}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-300 truncate">
                          {activeWorkspace.currency} {m.standardTotalCost.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-white font-semibold truncate">
                          {activeWorkspace.currency} {m.actualTotalCost.toLocaleString()}
                        </td>
                        <td
                          className={`py-2.5 pl-4 pr-4 text-right tabular-nums font-semibold truncate ${
                            m.costVariance > 0
                              ? 'text-rose-400'
                              : m.costVariance < 0
                              ? 'text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {m.costVariance > 0 ? '+' : ''}
                          {activeWorkspace.currency} {m.costVariance.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: CREATE PRODUCTION ORDER                                      */}
      {/* ===================================================================== */}
      {showCreateOrderModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Schedule New {t.productionOrderEntity}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Select a Bill of Materials, verify live raw material availability, and assign a
                  work center and operator.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateOrderModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProductionOrder} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Select Bill of Materials (BOM) *
                  </label>
                  <select
                    value={activeBomForModal?.recordId || ''}
                    onChange={(e) => setSelectedBomId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    {boms.map((b) => (
                      <option key={b.recordId} value={b.recordId}>
                        {b.code} — {b.title} (Output: {b.partyEmail})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Planned Production Quantity *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    required
                    value={orderPlannedQty}
                    onChange={(e) => setOrderPlannedQty(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Priority Level
                  </label>
                  <select
                    value={orderPriority}
                    onChange={(e) => setOrderPriority(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="critical">Critical — Rush Dispatch</option>
                    <option value="high">High — Standard Schedule</option>
                    <option value="medium">Medium — Stock Replenishment</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {t.workCenterEntity} *
                  </label>
                  <input
                    type="text"
                    required
                    list="workcenter-options"
                    value={orderWorkCenter}
                    onChange={(e) => setOrderWorkCenter(e.target.value)}
                    placeholder={t.defaultWorkCenters[0]}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                  <datalist id="workcenter-options">
                    {t.defaultWorkCenters.map((wc) => (
                      <option key={wc} value={wc} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Assigned Employee / Lead *
                  </label>
                  <input
                    type="text"
                    required
                    list="operator-options"
                    value={orderOperator}
                    onChange={(e) => setOrderOperator(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                  <datalist id="operator-options">
                    {operatorOptions.map((op) => (
                      <option key={op} value={op} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Planned Start Date
                  </label>
                  <input
                    type="date"
                    value={orderStartDate}
                    onChange={(e) => setOrderStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Target Completion Date
                  </label>
                  <input
                    type="date"
                    value={orderEndDate}
                    onChange={(e) => setOrderEndDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              {/* Live Pre-Flight Material Availability & Standard Cost Preview */}
              {modalAvailabilityPreview && (
                <div className="p-3.5 rounded border border-slate-800 bg-slate-950 space-y-2 text-xs font-mono">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300 font-semibold">
                      Pre-Flight Material Availability & Standard Cost Estimate
                    </span>
                    <span
                      className={
                        modalAvailabilityPreview.isFullyAvailable
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }
                    >
                      {modalAvailabilityPreview.isFullyAvailable
                        ? 'ALL MATERIALS AVAILABLE'
                        : `${modalAvailabilityPreview.shortageCount} MATERIAL SHORTAGE(S)`}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-800/70">
                    {modalAvailabilityPreview.lines.map((l) => (
                      <div
                        key={l.materialCode}
                        className="py-1.5 flex items-center justify-between"
                      >
                        <span className="text-slate-300">
                          {l.materialCode} ({l.materialTitle})
                        </span>
                        <span className={l.isAvailable ? 'text-emerald-400' : 'text-rose-400'}>
                          Req: {l.grossRequiredQty} {l.unit} (incl. {l.wastagePct}% wastage) | Avail:{' '}
                          {l.availableStock} {l.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-slate-200">
                    <span>
                      Material Cost: {activeWorkspace.currency}{' '}
                      {modalAvailabilityPreview.standardMaterialCost.toLocaleString()} + Labor/OH:{' '}
                      {activeWorkspace.currency}{' '}
                      {modalAvailabilityPreview.standardLaborOverheadCost.toLocaleString()}
                    </span>
                    <span className="font-bold text-white">
                      Total Std Cost: {activeWorkspace.currency}{' '}
                      {modalAvailabilityPreview.standardTotalCost.toLocaleString()}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateOrderModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOrder || !activeBomForModal}
                  className={`px-5 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submittingOrder
                    ? 'Scheduling Order...'
                    : 'Create Production Order & Work Orders'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: COMPLETE PRODUCTION ORDER & ADD FINISHED GOODS               */}
      {/* ===================================================================== */}
      {completingOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Complete Production Order ({completingOrder.code})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Credits finished output to Inventory, logs Stock In movement, and records final
                  cost variance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompletingOrder(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCompleteOrder} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Actual Finished Output Qty *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    required
                    value={completeOutputQty}
                    onChange={(e) => setCompleteOutputQty(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Rejected / Scrap Qty
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={completeScrapQty}
                    onChange={(e) => setCompleteScrapQty(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Actual Labor & Overhead Cost ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={completeLaborCost}
                    onChange={(e) => setCompleteLaborCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Extra Material Variance (+/- {activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={completeExtraVarianceCost}
                    onChange={(e) => setCompleteExtraVarianceCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCompletingOrder(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === completingOrder.recordId}
                  className="px-5 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md cursor-pointer disabled:opacity-50"
                >
                  {busyId === completingOrder.recordId
                    ? 'Completing & Posting Stock...'
                    : 'Confirm Completion & Add Finished Goods'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: EDIT / REASSIGN WORK CENTER, OPERATOR & COSTING              */}
      {/* ===================================================================== */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Update Assignment & Costing ({editingOrder.code})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Reassign {t.workCenterEntity}, operator, status, or record floor cost variance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditOrder} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Production Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ProductionOrderStatus)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  >
                    <option value="Planned">Planned</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Quality Check">Quality Check</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Additional Material / Scrap Cost ({activeWorkspace.currency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={editExtraMatCost}
                    onChange={(e) => setEditExtraMatCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {t.workCenterEntity}
                  </label>
                  <input
                    type="text"
                    value={editWorkCenter}
                    onChange={(e) => setEditWorkCenter(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Assigned Employee / Operator
                  </label>
                  <input
                    type="text"
                    value={editOperator}
                    onChange={(e) => setEditOperator(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Operational Notes
                  </label>
                  <input
                    type="text"
                    value={editRemarks}
                    onChange={(e) => setEditRemarks(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2 text-xs font-semibold rounded-md cursor-pointer ${businessConfig.theme.primaryButtonClass}`}
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: CREATE BILL OF MATERIALS (BOM) & FINISHED PRODUCT            */}
      {/* ===================================================================== */}
      {showCreateBomModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Create New {t.bomEntity} & Finished-Product Definition
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Define finished output SKU, raw material components, units, wastage %, and labor /
                  overhead costs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateBomModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateBom} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    BOM Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={bomCode}
                    onChange={(e) => setBomCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    BOM Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={bomTitle}
                    onChange={(e) => setBomTitle(e.target.value)}
                    placeholder={`e.g., ${businessConfig.label} Precision Assembly v1`}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Finished Product SKU *
                  </label>
                  <input
                    type="text"
                    required
                    value={bomFgCode}
                    onChange={(e) => setBomFgCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Finished Product Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={bomFgTitle}
                    onChange={(e) => setBomFgTitle(e.target.value)}
                    placeholder="Finished Good Title"
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Output Qty & Unit
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={1}
                      value={bomBaseOutputQty}
                      onChange={(e) => setBomBaseOutputQty(e.target.value)}
                      className="w-20 px-2.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                    />
                    <input
                      type="text"
                      value={bomOutputUnit}
                      onChange={(e) => setBomOutputUnit(e.target.value)}
                      placeholder="units"
                      className="w-full px-2.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Direct Labor Cost / Unit
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={bomLaborCost}
                    onChange={(e) => setBomLaborCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Work-Center Overhead / Unit
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={bomOverheadCost}
                    onChange={(e) => setBomOverheadCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Default {t.workCenterEntity}
                  </label>
                  <input
                    type="text"
                    value={bomWorkCenter}
                    onChange={(e) => setBomWorkCenter(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              {/* Raw Material Lines */}
              <div className="space-y-2.5 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Raw Material Components (with Quantities, Units & Wastage %)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setBomMaterials((prev) => [
                        ...prev,
                        {
                          materialRecordId: '',
                          materialCode: `RM-410${prev.length + 1}`,
                          materialTitle: `Raw Input Component ${prev.length + 1}`,
                          qtyPerUnit: 1,
                          unit: 'units',
                          wastagePct: 5,
                          unitCost: 500,
                        },
                      ])
                    }
                    className="px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-emerald-300 rounded inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Raw Material Line</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {bomMaterials.map((mat, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center bg-slate-950 p-2.5 rounded border border-slate-800 text-xs"
                    >
                      <div className="col-span-3">
                        <input
                          type="text"
                          value={mat.materialCode}
                          onChange={(e) => {
                            const val = e.target.value;
                            const matched = products.find(
                              (p) => p.code.toLowerCase() === val.toLowerCase()
                            );
                            setBomMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      materialCode: val,
                                      materialRecordId: matched?.recordId || item.materialRecordId,
                                      materialTitle: matched?.title || item.materialTitle,
                                      unitCost:
                                        matched && matched.taxAmount > 0
                                          ? matched.taxAmount
                                          : item.unitCost,
                                    }
                                  : item
                              )
                            );
                          }}
                          placeholder="SKU (e.g. RM-4101)"
                          className="w-full px-2 py-1.5 font-mono bg-slate-900 border border-slate-800 rounded text-white"
                        />
                      </div>
                      <div className="col-span-3">
                        <input
                          type="text"
                          value={mat.materialTitle}
                          onChange={(e) =>
                            setBomMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, materialTitle: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Material Name"
                          className="w-full px-2 py-1.5 bg-slate-900 border border-slate-800 rounded text-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={mat.qtyPerUnit}
                          onChange={(e) =>
                            setBomMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, qtyPerUnit: Number(e.target.value) || 1 }
                                  : item
                              )
                            )
                          }
                          placeholder="Qty"
                          title="Quantity per batch"
                          className="w-full px-2 py-1.5 font-mono bg-slate-900 border border-slate-800 rounded text-white"
                        />
                      </div>
                      <div className="col-span-1">
                        <input
                          type="text"
                          value={mat.unit}
                          onChange={(e) =>
                            setBomMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, unit: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Unit"
                          className="w-full px-1.5 py-1.5 font-mono bg-slate-900 border border-slate-800 rounded text-white"
                        />
                      </div>
                      <div className="col-span-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={mat.wastagePct}
                          onChange={(e) =>
                            setBomMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, wastagePct: Number(e.target.value) || 0 }
                                  : item
                              )
                            )
                          }
                          placeholder="Waste%"
                          title="Wastage %"
                          className="w-full px-1.5 py-1.5 font-mono bg-slate-900 border border-slate-800 rounded text-amber-300"
                        />
                      </div>
                      <div className="col-span-2 flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          value={mat.unitCost}
                          onChange={(e) =>
                            setBomMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, unitCost: Number(e.target.value) || 0 }
                                  : item
                              )
                            )
                          }
                          placeholder="Cost"
                          title="Unit Cost"
                          className="w-full px-2 py-1.5 font-mono bg-slate-900 border border-slate-800 rounded text-white"
                        />
                        {bomMaterials.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setBomMaterials((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded bg-slate-950 border border-slate-800 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">
                  Calculated Standard Unit Cost (Material + Wastage + Labor + Overhead):
                </span>
                <span className="text-white font-bold">
                  {activeWorkspace.currency}{' '}
                  {bomBuilderCostPreview.standardUnitCost.toLocaleString()} / {bomOutputUnit}
                </span>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateBomModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingBom}
                  className={`px-5 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50 ${businessConfig.theme.primaryButtonClass}`}
                >
                  {submittingBom ? 'Saving BOM...' : 'Save BOM & Register Finished Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDestructiveModal
        open={Boolean(pendingRollbackOrder)}
        title="Confirm Production Rollback & Cancellation"
        recordLabel={
          pendingRollbackOrder
            ? `${pendingRollbackOrder.code} · ${pendingRollbackOrder.title}`
            : undefined
        }
        description="Consumed raw materials will be restored to warehouse stock, finished goods will be reversed if previously credited, and linked shop-floor Work Orders will be marked Cancelled."
        confirmLabel="Rollback & Cancel Order"
        busy={Boolean(pendingRollbackOrder && busyId === pendingRollbackOrder.recordId)}
        onCancel={() => setPendingRollbackOrder(null)}
        onConfirm={() => {
          if (!pendingRollbackOrder) return;
          const target = pendingRollbackOrder;
          void handleRollbackOrder(target).finally(() => setPendingRollbackOrder(null));
        }}
      />
    </div>
  );
};

export default ManufacturingView;
