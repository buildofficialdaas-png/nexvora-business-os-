/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Banknote,
  BarChart3,
  Building2,
  CheckCircle2,
  DollarSign,
  Layers,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { formatIndianDate, formatInr } from '../lib/indiaBusiness';
import {
  calculateMultiUnitAffordability,
  consolidateOwnerFinancials,
  executeInterUnitInventoryTransfer,
  getMultiUnitOperationalComparison,
  type MultiUnitAffordabilityReport,
  type MultiUnitConsolidatedReport,
  type MultiUnitOperationalComparisonItem,
} from '../services/multiUnitService';
import { createWorkspaceRecord } from '../services/erpService';
import { createWorkspaceWithOnboarding } from '../services/workspaceService';
import type { Workspace, WorkspaceRecord } from '../types/domain';

interface MultiUnitConsoleModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabKey = 'comparison' | 'affordability' | 'transfer' | 'seed';

export const MultiUnitConsoleModal: React.FC<MultiUnitConsoleModalProps> = ({ isOpen, onClose }) => {
  const {
    activeWorkspace,
    workspaces,
    records,
    securityContext,
    effectiveRole,
    user,
    selectWorkspace,
    notify,
    notifyError,
  } = useTenant();

  const [activeTab, setActiveTab] = useState<TabKey>('comparison');
  const [submitting, setSubmitting] = useState(false);

  // --- Inter-Unit Transfer Form State ---
  const [sourceWsId, setSourceWsId] = useState<string>('');
  const [targetWsId, setTargetWsId] = useState<string>('');
  const [selectedProductCode, setSelectedProductCode] = useState<string>('');
  const [transferQty, setTransferQty] = useState<string>('10');
  const [transferCost, setTransferCost] = useState<string>('');
  const [transferNotes, setTransferNotes] = useState<string>('Kitchen emergency requisition for banquet catering');
  const [lastTransferResult, setLastTransferResult] = useState<{ sourceMovCode: string; targetMovCode: string } | null>(null);

  // Filter owned workspaces
  const ownedWorkspaces = useMemo(() => {
    if (!user) return workspaces;
    return workspaces.filter((w) => w && (w.ownerId === user.uid || w.workspaceId === activeWorkspace?.workspaceId));
  }, [workspaces, user, activeWorkspace]);

  // Set default source and target units
  React.useEffect(() => {
    if (ownedWorkspaces.length > 0) {
      if (!sourceWsId) {
        setSourceWsId(activeWorkspace?.workspaceId || ownedWorkspaces[0].workspaceId);
      }
      if (!targetWsId && ownedWorkspaces.length > 1) {
        const other = ownedWorkspaces.find((w) => w.workspaceId !== (activeWorkspace?.workspaceId || ownedWorkspaces[0].workspaceId));
        if (other) setTargetWsId(other.workspaceId);
      }
    }
  }, [ownedWorkspaces, sourceWsId, targetWsId, activeWorkspace]);

  // Multi-unit financial rollup
  const consolidatedReport = useMemo<MultiUnitConsolidatedReport | null>(() => {
    if (!user || ownedWorkspaces.length === 0) return null;
    try {
      return consolidateOwnerFinancials(ownedWorkspaces, records, user.uid);
    } catch {
      return null;
    }
  }, [ownedWorkspaces, records, user]);

  // Operational comparison items
  const comparisonItems = useMemo<MultiUnitOperationalComparisonItem[]>(() => {
    if (!user || ownedWorkspaces.length === 0) return [];
    try {
      return getMultiUnitOperationalComparison(ownedWorkspaces, records, user.uid);
    } catch {
      return [];
    }
  }, [ownedWorkspaces, records, user]);

  // Affordability report
  const affordabilityReport = useMemo<MultiUnitAffordabilityReport | null>(() => {
    if (!user || ownedWorkspaces.length === 0) return null;
    try {
      return calculateMultiUnitAffordability(ownedWorkspaces, records, user.uid);
    } catch {
      return null;
    }
  }, [ownedWorkspaces, records, user]);

  // Source unit products
  const sourceProducts = useMemo(() => {
    if (!sourceWsId) return [];
    return records.filter((r) => r.workspaceId === sourceWsId && r.module === 'product');
  }, [records, sourceWsId]);

  // Default product SKU for transfer
  React.useEffect(() => {
    if (sourceProducts.length > 0 && !selectedProductCode) {
      setSelectedProductCode(sourceProducts[0].code);
    }
  }, [sourceProducts, selectedProductCode]);

  const selectedSourceProduct = useMemo(() => {
    return sourceProducts.find(
      (p) => p.code.toLowerCase().trim() === selectedProductCode.toLowerCase().trim()
    );
  }, [sourceProducts, selectedProductCode]);

  if (!isOpen || !activeWorkspace || !securityContext || !user) return null;

  // --- Handlers ---
  const handleExecuteTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceWsId || !targetWsId) {
      notifyError(new Error('Please select both source and target business units.'));
      return;
    }
    if (sourceWsId === targetWsId) {
      notifyError(new Error('Source and target business units cannot be identical.'));
      return;
    }
    if (!selectedSourceProduct) {
      notifyError(new Error('Please select a valid inventory SKU to transfer.'));
      return;
    }
    const q = Number(transferQty);
    if (Number.isNaN(q) || q <= 0) {
      notifyError(new Error('Transfer quantity must be greater than zero.'));
      return;
    }
    if (q > selectedSourceProduct.quantity) {
      notifyError(
        new Error(
          `Cannot transfer ${q} units. Only ${selectedSourceProduct.quantity} units available at source unit.`
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const cost =
        Number(transferCost) ||
        selectedSourceProduct.taxAmount ||
        selectedSourceProduct.amount ||
        0;

      const result = await executeInterUnitInventoryTransfer(
        securityContext,
        sourceWsId,
        targetWsId,
        selectedSourceProduct.code,
        q,
        cost,
        ownedWorkspaces,
        records,
        transferNotes
      );

      setLastTransferResult(result);
      notify(
        'info',
        'Inter-Unit Stock Transfer Completed',
        `Dispatched ${q}u of ${selectedSourceProduct.title} via ${result.sourceMovCode} and received at destination via ${result.targetMovCode}. Clearing journals posted.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSeedThreeUnits = async () => {
    if (!user) return;
    setSubmitting(true);
    try {
      // 1. Create Ground Floor Counter
      await createWorkspaceWithOnboarding(user, {
        name: 'Ground Floor — Mithai & Chaat Counter',
        slug: `gf-counter-${Date.now().toString().slice(-4)}`,
        businessType: 'restaurant',
        tagline: 'High-velocity walk-in Mithai, snacks, and chaat counter',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      });

      // 2. Create Floor 1 Restaurant
      await createWorkspaceWithOnboarding(user, {
        name: '1st Floor — Spice Route Family Dine-In',
        slug: `f1-dinein-${Date.now().toString().slice(-4)}`,
        businessType: 'restaurant',
        tagline: 'Multi-cuisine family restaurant with table service and bar',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      });

      // 3. Create Floor 2 Banquet
      await createWorkspaceWithOnboarding(user, {
        name: '2nd Floor — Grand Celebrations Banquet Hall',
        slug: `f2-banquet-${Date.now().toString().slice(-4)}`,
        businessType: 'professional_services',
        tagline: 'Wedding receptions, corporate conferences, and catering hall',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      });

      notify(
        'info',
        '3-in-1 Building Outlets Created',
        'Successfully provisioned Ground Floor Counter, 1st Floor Restaurant, and 2nd Floor Banquet under your ownership!'
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-500/10 border border-indigo-500/30 rounded-lg text-indigo-400">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <span>Multi-Unit Operations Console (3 Businesses in 1 Building)</span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  Consolidated Owner View
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Manage separated ground-floor counter, 1st-floor dine-in, and banquet hall under a single consolidated P&L.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Consolidated KPI Summary */}
        {consolidatedReport && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-6 py-3 bg-slate-950/40 border-b border-slate-800 text-xs font-mono">
            <div>
              <span className="text-slate-500 block text-[10px] uppercase">CONSOLIDATED REVENUE</span>
              <span className="text-emerald-400 font-bold text-sm">
                {formatInr(consolidatedReport.consolidatedTotals.realizedRevenue)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase">TOTAL CASH OUTFLOW</span>
              <span className="text-rose-400 font-bold text-sm">
                {formatInr(consolidatedReport.consolidatedTotals.totalCashOutflow)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase">NET CASH RESERVES</span>
              <span className="text-sky-400 font-bold text-sm">
                {formatInr(consolidatedReport.consolidatedTotals.netCashFlow)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px] uppercase">PENDING PAYROLL DUE</span>
              <span className="text-amber-400 font-bold text-sm">
                {formatInr(consolidatedReport.consolidatedTotals.approvedPayrollDue)}
              </span>
            </div>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-slate-950/30 px-6 gap-2 text-xs overflow-x-auto">
          {[
            { id: 'comparison', label: 'Unit-by-Unit Comparison Matrix', icon: Layers },
            { id: 'affordability', label: 'Payroll Affordability & Cash Runway', icon: Banknote },
            { id: 'transfer', label: 'Inter-Unit Stock Transfer (Clearing)', icon: ArrowRightLeft },
            { id: 'seed', label: '3-in-1 Building Outlets Setup', icon: Sparkles },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as TabKey)}
                className={`py-3 px-3 font-medium border-b-2 flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-indigo-500 text-indigo-400 bg-indigo-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* TAB 1: COMPARISON MATRIX */}
          {activeTab === 'comparison' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">Multi-Unit Operational Performance</h3>
                  <p className="text-xs text-slate-400">
                    Compare performance across floors without mixing cash registers or inventory balances.
                  </p>
                </div>
                <div className="text-xs font-mono text-slate-400">
                  {comparisonItems.length} Business Unit(s) Connected
                </div>
              </div>

              <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/60">
                <table className="w-full text-left text-xs border-collapse table-fixed">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-900 text-slate-400 font-mono">
                      <th className="py-2.5 px-3 w-auto">Unit & Loc</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Sales</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">OPEX</th>
                      <th className="py-2.5 px-3 text-right w-[80px]">Margin</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Cash</th>
                      <th className="py-2.5 px-3 text-right w-[60px]">Staff</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Payroll</th>
                      <th className="py-2.5 px-3 text-right w-[120px]">Inventory</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300 font-mono">
                    {comparisonItems.map((item) => (
                      <tr key={item.workspaceId} className="hover:bg-slate-900/50">
                        <td className="py-3 px-3 font-sans truncate">
                          <div className="font-semibold text-white flex items-center gap-1.5 truncate">
                            <span className="truncate">{item.unitName}</span>
                            {item.workspaceId === activeWorkspace.workspaceId && (
                              <span className="text-[9px] px-1 py-0 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div className="text-[9px] text-slate-500 font-mono truncate">
                            {item.unitType} · {item.locationCode}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right text-emerald-400 font-bold truncate">
                          {formatInr(item.realizedRevenue)}
                        </td>
                        <td className="py-3 px-3 text-right text-rose-300 truncate">
                          {formatInr(item.operatingExpenses)}
                        </td>
                        <td className="py-3 px-3 text-right truncate">
                          <span
                            className={`truncate ${
                              item.operatingMarginPct >= 20
                                ? 'text-emerald-400 font-bold'
                                : item.operatingMarginPct >= 0
                                ? 'text-amber-400'
                                : 'text-rose-400 font-bold'
                            }`}
                          >
                            {item.operatingMarginPct}%
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right text-sky-300 truncate">
                          {formatInr(item.netCashFlow)}
                        </td>
                        <td className="py-3 px-3 text-right text-white truncate">
                          {item.activeStaffCount}
                        </td>
                        <td className="py-3 px-3 text-right text-amber-300 truncate">
                          {formatInr(item.pendingPayrollDue)}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-300 truncate">
                          {formatInr(item.inventoryValuation)}
                        </td>
                        <td className="py-3 px-3 text-right truncate">
                          {item.workspaceId !== activeWorkspace.workspaceId ? (
                            <button
                              type="button"
                              onClick={() => {
                                selectWorkspace(item.workspaceId);
                                notify('info', 'Workspace Switched', `Navigated to ${item.unitName}`);
                              }}
                              className="px-2 py-1 text-[10px] font-sans bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded cursor-pointer"
                            >
                              Switch
                            </button>
                          ) : (
                            <span className="text-[10px] text-emerald-400">Active</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: PAYROLL AFFORDABILITY & CASH RUNWAY */}
          {activeTab === 'affordability' && affordabilityReport && (
            <div className="space-y-6">
              {/* Summary Banner */}
              <div
                className={`p-5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  affordabilityReport.affordabilityStatus === 'Healthy'
                    ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-300'
                    : affordabilityReport.affordabilityStatus === 'Moderate'
                    ? 'bg-amber-950/20 border-amber-500/40 text-amber-300'
                    : 'bg-rose-950/20 border-rose-500/40 text-rose-300'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Banknote className="w-5 h-5" />
                    <span>Payroll Affordability Status: {affordabilityReport.affordabilityStatus.toUpperCase()}</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Liquid cash across all units totals <strong>{formatInr(affordabilityReport.totalLiquidCash)}</strong> against pending payroll commitments of <strong>{formatInr(affordabilityReport.totalPendingPayroll)}</strong>.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs font-mono">
                  <div className="text-right">
                    <span className="text-slate-400 block text-[10px]">COVERAGE RATIO</span>
                    <span className="text-lg font-bold text-white">{affordabilityReport.payrollCoverageRatio}x</span>
                  </div>
                  <div className="text-right border-l border-slate-700 pl-4">
                    <span className="text-slate-400 block text-[10px]">ESTIMATED RUNWAY</span>
                    <span className="text-lg font-bold text-sky-400">{affordabilityReport.runwayDaysEstimate} Days</span>
                  </div>
                </div>
              </div>

              {/* Per-Unit Payroll Distribution */}
              <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/60">
                <table className="w-full text-left text-xs border-collapse font-mono table-fixed">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-900 text-slate-400">
                      <th className="py-2.5 px-3 w-auto">Business Unit</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Staff</th>
                      <th className="py-2.5 px-3 text-right w-[110px]">Paid</th>
                      <th className="py-2.5 px-3 text-right w-[110px]">Pending</th>
                      <th className="py-2.5 px-3 text-right w-[110px]">Cash</th>
                      <th className="py-2.5 px-3 text-right w-[80px]">Cover</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {affordabilityReport.unitPayrollSummary.map((u) => {
                      const localRatio =
                        u.pendingPayroll > 0
                          ? Math.round((u.liquidCash / u.pendingPayroll) * 10) / 10
                          : u.liquidCash >= 0 ? 10 : 0;
                      return (
                        <tr key={u.workspaceId} className="hover:bg-slate-900/50">
                          <td className="py-2.5 px-3 font-sans font-semibold text-white truncate">
                            {u.unitName}
                          </td>
                          <td className="py-2.5 px-3 text-right truncate">{u.headcount}</td>
                          <td className="py-2.5 px-3 text-right text-emerald-400 truncate">{formatInr(u.paidPayroll)}</td>
                          <td className="py-2.5 px-3 text-right text-amber-400 truncate">{formatInr(u.pendingPayroll)}</td>
                          <td className="py-2.5 px-3 text-right text-sky-400 truncate">{formatInr(u.liquidCash)}</td>
                          <td className="py-2.5 px-3 text-right font-bold truncate">
                            <span
                              className={`truncate ${
                                localRatio >= 2
                                  ? 'text-emerald-400'
                                  : localRatio >= 1
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {localRatio}x
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: INTER-UNIT STOCK TRANSFER */}
          {activeTab === 'transfer' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Form */}
              <div className="lg:col-span-7 bg-slate-950/50 border border-slate-800 rounded-lg p-5 space-y-4">
                <div className="border-b border-slate-800 pb-3">
                  <h3 className="text-sm font-semibold text-white">Dispatch Inter-Unit Transfer</h3>
                  <p className="text-xs text-slate-400">
                    Transfers physical stock between outlets with dual clearing journals (Account 1900). Zero double-counting of external revenue.
                  </p>
                </div>

                <form onSubmit={handleExecuteTransfer} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Source Business Unit (From)</label>
                      <select
                        value={sourceWsId}
                        onChange={(e) => {
                          setSourceWsId(e.target.value);
                          setSelectedProductCode('');
                        }}
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        {ownedWorkspaces.map((w) => (
                          <option key={w.workspaceId} value={w.workspaceId}>
                            {w.name} ({w.locationCode || w.slug})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Target Business Unit (To)</label>
                      <select
                        value={targetWsId}
                        onChange={(e) => setTargetWsId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        {ownedWorkspaces.map((w) => (
                          <option key={w.workspaceId} value={w.workspaceId} disabled={w.workspaceId === sourceWsId}>
                            {w.name} {w.workspaceId === sourceWsId ? '(Source)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Catalog Item / SKU at Source</label>
                    <select
                      value={selectedProductCode}
                      onChange={(e) => setSelectedProductCode(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                    >
                      {sourceProducts.map((p) => (
                        <option key={p.recordId} value={p.code}>
                          {p.code} — {p.title} (Stock: {p.quantity} units · ₹{p.taxAmount || p.amount || 0}/unit)
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedSourceProduct && (
                    <div className="p-3 bg-slate-900/60 border border-slate-800 rounded text-xs font-mono flex items-center justify-between">
                      <span className="text-slate-400">Available Source Units:</span>
                      <span className="text-emerald-400 font-bold">{selectedSourceProduct.quantity} units</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Transfer Quantity *</label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={transferQty}
                        onChange={(e) => setTransferQty(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Unit Valuation Cost (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={transferCost}
                        onChange={(e) => setTransferCost(e.target.value)}
                        placeholder={
                          selectedSourceProduct
                            ? String(selectedSourceProduct.taxAmount || selectedSourceProduct.amount || 0)
                            : 'Cost'
                        }
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-800 rounded text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Transfer Purpose & Authorization Note</label>
                    <input
                      type="text"
                      value={transferNotes}
                      onChange={(e) => setTransferNotes(e.target.value)}
                      placeholder="e.g. Authorized by Floor Manager for banquet dinner service"
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={submitting || !selectedSourceProduct || Number(transferQty) > (selectedSourceProduct?.quantity || 0)}
                      className="px-5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded cursor-pointer disabled:opacity-50 transition-colors flex items-center gap-2"
                    >
                      <ArrowRightLeft className="w-4 h-4" />
                      <span>{submitting ? 'Transferring...' : 'Execute Inter-Unit Transfer'}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Explanatory Sidebar */}
              <div className="lg:col-span-5 space-y-4">
                {lastTransferResult && (
                  <div className="bg-emerald-950/20 border border-emerald-500/40 rounded-lg p-4 space-y-2">
                    <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Transfer Successfully Reconciled</span>
                    </div>
                    <div className="text-xs text-slate-300 font-mono space-y-1">
                      <div>Source Dispatch Code: <strong className="text-white">{lastTransferResult.sourceMovCode}</strong></div>
                      <div>Target Receipt Code: <strong className="text-white">{lastTransferResult.targetMovCode}</strong></div>
                      <div className="text-[10px] text-slate-400 pt-1">
                        Dual journal vouchers posted to Account 1900 Inter-Company Clearing.
                      </div>
                    </div>
                  </div>
                )}

                <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4 text-xs space-y-3">
                  <div className="flex items-center gap-2 text-indigo-400 font-semibold">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Elimination of Double-Counting</span>
                  </div>
                  <p className="text-slate-400 leading-relaxed text-[11px]">
                    When one business unit sends items (e.g. paneer, butter, beverages) to another within the same building, standard accounting rules dictate that no taxable sales or external expenses occur.
                  </p>
                  <div className="p-3 bg-slate-900 border border-slate-800 rounded text-[11px] font-mono text-slate-300 space-y-1">
                    <div className="text-emerald-400">Source: Cr 1300 Inventory / Dr 1900 Clearing</div>
                    <div className="text-sky-400">Target: Dr 1300 Inventory / Cr 1900 Clearing</div>
                    <div className="text-slate-500 text-[10px] pt-1">
                      Net financial statement impact: ₹0 (Perfect inter-unit balance)
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: 3-IN-1 BUILDING SEEDING */}
          {activeTab === 'seed' && (
            <div className="max-w-2xl mx-auto bg-slate-950/50 border border-slate-800 rounded-lg p-6 space-y-5">
              <div className="border-b border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-white">One Building, Three Outlets Blueprint</h3>
                <p className="text-xs text-slate-400">
                  Provision the standard multi-story hospitality architecture recommended for single-building operators.
                </p>
              </div>

              <div className="space-y-3 text-xs">
                <div className="p-3 bg-slate-900/80 border border-slate-800 rounded space-y-1">
                  <div className="font-semibold text-emerald-400 flex items-center gap-2">
                    <span>1. Ground Floor: Snacks & Mithai Counter</span>
                    <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400">HIGH VELOCITY</span>
                  </div>
                  <p className="text-slate-400 text-[11px]">
                    Fast express POS counter, daily cash register, walk-in UPI payments, perishable sweet shelf life.
                  </p>
                </div>

                <div className="p-3 bg-slate-900/80 border border-slate-800 rounded space-y-1">
                  <div className="font-semibold text-sky-400 flex items-center gap-2">
                    <span>2. 1st Floor: Family Dine-In Restaurant</span>
                    <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-sky-500/10 text-sky-400">TABLE SERVICE</span>
                  </div>
                  <p className="text-slate-400 text-[11px]">
                    Multi-table dine-in service, kitchen chef shift handovers, waiter attendance, food ingredient inventory.
                  </p>
                </div>

                <div className="p-3 bg-slate-900/80 border border-slate-800 rounded space-y-1">
                  <div className="font-semibold text-indigo-400 flex items-center gap-2">
                    <span>3. 2nd Floor: Celebrations Banquet Hall</span>
                    <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-400">BULK EVENTS</span>
                  </div>
                  <p className="text-slate-400 text-[11px]">
                    Advance party bookings, customer retainer deposits, large batch catering transfers from ground floor.
                  </p>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleSeedThreeUnits}
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded cursor-pointer disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{submitting ? 'Provisioning Workspaces...' : 'Provision 3-in-1 Building Workspaces Now'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800 bg-slate-950/60 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-400" />
            <span>Owner Account: {user.email}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded transition-colors"
          >
            Close Console
          </button>
        </div>
      </div>
    </div>
  );
};
