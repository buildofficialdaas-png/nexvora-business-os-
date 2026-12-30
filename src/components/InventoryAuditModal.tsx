/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  History,
  Layers,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingDown,
  X,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { formatIndianDate, formatInr } from '../lib/indiaBusiness';
import {
  calculateReorderRecommendations,
  executeInventoryAdjustment,
  executePhysicalCycleCount,
  recordDiscrepancyInvestigation,
  type CycleCountResult,
  type DiscrepancyRootCause,
  type InvestigationFindingType,
  type ReorderRecommendation,
  type StockAdjustmentReason,
} from '../services/inventoryControlService';
import type { WorkspaceRecord } from '../types/domain';

interface InventoryAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type AuditTab = 'cycle_count' | 'adjustment' | 'investigation' | 'reorder' | 'movements';

export const InventoryAuditModal: React.FC<InventoryAuditModalProps> = ({ isOpen, onClose }) => {
  const {
    activeWorkspace,
    records,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [activeTab, setActiveTab] = useState<AuditTab>('cycle_count');
  const [submitting, setSubmitting] = useState(false);

  // --- Cycle Count Form State ---
  const [selectedSkuForCount, setSelectedSkuForCount] = useState<string>('');
  const [physicalCountInput, setPhysicalCountInput] = useState<string>('');
  const [countedByInput, setCountedByInput] = useState<string>('Inventory Auditor');
  const [cycleCountNotes, setCycleCountNotes] = useState<string>('Bi-weekly scheduled cycle verification');
  const [lastCycleResult, setLastCycleResult] = useState<CycleCountResult | null>(null);

  // --- Adjustment Form State ---
  const [selectedSkuForAdj, setSelectedSkuForAdj] = useState<string>('');
  const [adjustmentType, setAdjustmentType] = useState<StockAdjustmentReason>('Wastage / Spoilage');
  const [discrepantQtyInput, setDiscrepantQtyInput] = useState<string>('5');
  const [adjUnitCostInput, setAdjUnitCostInput] = useState<string>('');
  const [adjNotesInput, setAdjNotesInput] = useState<string>('Perishable items damaged in cold-room transit');

  // --- Discrepancy Investigation Form State ---
  const [investigationSku, setInvestigationSku] = useState<string>('');
  const [findingType, setFindingType] = useState<InvestigationFindingType>('confirmed_fact');
  const [rootCause, setRootCause] = useState<DiscrepancyRootCause>('supplier_shortage');
  const [explanation, setExplanation] = useState<string>('');
  const [investigatorName, setInvestigatorName] = useState<string>('Store Operations Lead');
  const [correctiveAction, setCorrectiveAction] = useState<string>('');

  // --- Movements Filter ---
  const [movementSearch, setMovementSearch] = useState('');

  // Products
  const products = useMemo(() => {
    return records.filter((r) => r.module === 'product');
  }, [records]);

  // Set default SKUs once loaded
  React.useEffect(() => {
    if (products.length > 0) {
      if (!selectedSkuForCount) setSelectedSkuForCount(products[0].code);
      if (!selectedSkuForAdj) setSelectedSkuForAdj(products[0].code);
      if (!investigationSku) setInvestigationSku(products[0].code);
    }
  }, [products, selectedSkuForCount, selectedSkuForAdj, investigationSku]);

  // Targeted Product for Cycle Count
  const currentCountProduct = useMemo(() => {
    return products.find(
      (p) => p.code.toLowerCase().trim() === selectedSkuForCount.toLowerCase().trim()
    );
  }, [products, selectedSkuForCount]);

  // Real-time Variance for Cycle Count
  const countVariance = useMemo(() => {
    if (!currentCountProduct) return { qty: 0, val: 0 };
    const pCount = Number(physicalCountInput);
    if (Number.isNaN(pCount)) return { qty: 0, val: 0 };
    const diff = pCount - currentCountProduct.quantity;
    const cost = currentCountProduct.taxAmount || currentCountProduct.amount || 0;
    return {
      qty: Math.round(diff * 100) / 100,
      val: Math.round(Math.abs(diff) * cost * 100) / 100,
    };
  }, [currentCountProduct, physicalCountInput]);

  // Targeted Product for Adjustment
  const currentAdjProduct = useMemo(() => {
    return products.find(
      (p) => p.code.toLowerCase().trim() === selectedSkuForAdj.toLowerCase().trim()
    );
  }, [products, selectedSkuForAdj]);

  // Reorder Recommendations
  const reorderRecs = useMemo<ReorderRecommendation[]>(() => {
    if (!activeWorkspace) return [];
    return calculateReorderRecommendations(records, activeWorkspace.workspaceId);
  }, [records, activeWorkspace]);

  // Investigations history
  const pastInvestigations = useMemo(() => {
    return records.filter(
      (r) => r.module === 'business_activity' && r.category === 'Inventory Investigation'
    );
  }, [records]);

  // Stock movements ledger
  const stockMovements = useMemo(() => {
    return records
      .filter((r) => r.module === 'stock_movement')
      .sort((a, b) => (b.dateIso || '').localeCompare(a.dateIso || ''));
  }, [records]);

  const filteredMovements = useMemo(() => {
    if (!movementSearch.trim()) return stockMovements;
    const q = movementSearch.toLowerCase();
    return stockMovements.filter(
      (m) =>
        m.code.toLowerCase().includes(q) ||
        m.title.toLowerCase().includes(q) ||
        (m.referenceCode && m.referenceCode.toLowerCase().includes(q)) ||
        (m.category && m.category.toLowerCase().includes(q))
    );
  }, [stockMovements, movementSearch]);

  if (!isOpen || !activeWorkspace || !securityContext) return null;

  // --- Handlers ---
  const handleExecuteCycleCount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCountProduct) {
      notifyError(new Error('Please select a valid product SKU.'));
      return;
    }
    const pCount = Number(physicalCountInput);
    if (Number.isNaN(pCount) || pCount < 0) {
      notifyError(new Error('Physical count must be a non-negative number.'));
      return;
    }

    setSubmitting(true);
    try {
      const result = await executePhysicalCycleCount(
        securityContext,
        {
          productCode: currentCountProduct.code,
          physicalCount: pCount,
          countedBy: countedByInput,
          notes: cycleCountNotes,
        },
        records
      );
      setLastCycleResult(result);
      notify(
        'info',
        'Physical Cycle Count Recorded',
        `Reconciled ${result.productTitle}. Theoretical: ${result.theoreticalStock}, Actual Count: ${result.physicalCount} (${result.status}).`
      );
      setPhysicalCountInput('');
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExecuteAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAdjProduct) {
      notifyError(new Error('Please select a valid product SKU.'));
      return;
    }
    const q = Number(discrepantQtyInput);
    if (Number.isNaN(q) || q <= 0) {
      notifyError(new Error('Adjustment quantity must be greater than zero.'));
      return;
    }

    setSubmitting(true);
    try {
      const cost =
        Number(adjUnitCostInput) ||
        currentAdjProduct.taxAmount ||
        currentAdjProduct.amount ||
        0;

      const movId = await executeInventoryAdjustment(
        securityContext,
        {
          productCode: currentAdjProduct.code,
          adjustmentType,
          discrepantQty: q,
          unitCost: cost,
          reasonNotes: adjNotesInput,
        },
        records
      );

      notify(
        'info',
        'Stock Adjustment Executed',
        `Adjusted ${currentAdjProduct.title} by -${q} units (${adjustmentType}). Reference: ${movId.slice(0, 8)}.`
      );
      setDiscrepantQtyInput('');
    } catch (err) {
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExecuteInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!investigationSku) {
      notifyError(new Error('Please select a valid product SKU for investigation.'));
      return;
    }
    if (!explanation.trim()) {
      notifyError(new Error('Please provide an evidence-based factual explanation.'));
      return;
    }

    setSubmitting(true);
    try {
      const actId = await recordDiscrepancyInvestigation(
        securityContext,
        {
          productCode: investigationSku,
          findingType,
          rootCauseCategory: rootCause,
          explanation,
          investigatedBy: investigatorName,
          recommendedCorrectiveAction: correctiveAction,
        },
        records
      );

      notify(
        'info',
        'Investigation Record Saved',
        `Recorded ${findingType.replace('_', ' ')} investigation for SKU ${investigationSku}. ID: ${actId.slice(0, 8)}.`
      );
      setExplanation('');
      setCorrectiveAction('');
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
            <div className="p-2 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-emerald-400">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <span>Inventory Audit & Discrepancy Control Console</span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Traceable Ledger & Zero Negative Stock
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Physical cycle counts, evidence-based variance investigations, auditable adjustments & velocity reorder alerts.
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

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-slate-950/30 px-6 gap-2 text-xs overflow-x-auto">
          {[
            { id: 'cycle_count', label: 'Physical Cycle Count', icon: ClipboardCheck },
            { id: 'adjustment', label: 'Audited Stock Adjustment', icon: ShieldCheck },
            { id: 'investigation', label: 'Discrepancy Investigation', icon: FileSearch },
            { id: 'reorder', label: 'Reorder Velocity & Uncertainty', icon: TrendingDown },
            { id: 'movements', label: 'Traceable Movement Ledger', icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as AuditTab)}
                className={`py-3 px-3 font-medium border-b-2 flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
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
          {/* TAB 1: PHYSICAL CYCLE COUNT */}
          {activeTab === 'cycle_count' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Form */}
              <div className="lg:col-span-7 bg-slate-950/50 border border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Record Physical Stock Count</h3>
                    <p className="text-xs text-slate-400">
                      Compare actual counted shelf units against book inventory.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                    Auto-Adjusts Balance
                  </span>
                </div>

                <form onSubmit={handleExecuteCycleCount} className="space-y-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Target Product SKU</label>
                    <select
                      value={selectedSkuForCount}
                      onChange={(e) => setSelectedSkuForCount(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                    >
                      {products.map((p) => (
                        <option key={p.recordId} value={p.code}>
                          {p.code} — {p.title} (Theoretical Stock: {p.quantity} units · ₹{p.taxAmount || p.amount || 0}/unit)
                        </option>
                      ))}
                    </select>
                  </div>

                  {currentCountProduct && (
                    <div className="grid grid-cols-3 gap-2 p-3 bg-slate-900/60 border border-slate-800 rounded text-xs font-mono">
                      <div>
                        <span className="text-slate-500 text-[10px] block">THEORETICAL STOCK</span>
                        <span className="text-white font-bold">{currentCountProduct.quantity} units</span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] block">UNIT COST</span>
                        <span className="text-slate-300">
                          {formatInr(currentCountProduct.taxAmount || currentCountProduct.amount || 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] block">REORDER LEVEL</span>
                        <span className="text-amber-400">{currentCountProduct.minThreshold} units</span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Physical Counted Units *</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={physicalCountInput}
                        onChange={(e) => setPhysicalCountInput(e.target.value)}
                        placeholder="e.g. 45"
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Counted By (Staff / Auditor) *</label>
                      <input
                        type="text"
                        required
                        value={countedByInput}
                        onChange={(e) => setCountedByInput(e.target.value)}
                        placeholder="e.g. Ramesh K. (Store Supervisor)"
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {physicalCountInput !== '' && (
                    <div
                      className={`p-3 rounded border text-xs font-mono ${
                        countVariance.qty === 0
                          ? 'bg-emerald-950/20 border-emerald-500/30 text-emerald-300'
                          : countVariance.qty < 0
                          ? 'bg-rose-950/20 border-rose-500/30 text-rose-300'
                          : 'bg-amber-950/20 border-amber-500/30 text-amber-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          {countVariance.qty === 0
                            ? '✓ Perfect Match (No Variance)'
                            : countVariance.qty < 0
                            ? `⚠ Shortage Variance: ${countVariance.qty} units`
                            : `↑ Surplus Variance: +${countVariance.qty} units`}
                        </span>
                        <span>Variance Valuation: {formatInr(countVariance.val)}</span>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Audit Notes / Shelf Location</label>
                    <input
                      type="text"
                      value={cycleCountNotes}
                      onChange={(e) => setCycleCountNotes(e.target.value)}
                      placeholder="e.g. Shelf B4 - Full physical carton count completed"
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={submitting || !physicalCountInput}
                      className="px-5 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded cursor-pointer disabled:opacity-50 transition-colors flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{submitting ? 'Reconciling...' : 'Confirm & Reconcile Count'}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Information & Last Result Card */}
              <div className="lg:col-span-5 space-y-4">
                {lastCycleResult && (
                  <div className="bg-emerald-950/20 border border-emerald-500/40 rounded-lg p-4 space-y-2">
                    <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Last Cycle Count Reconciled Successfully</span>
                    </div>
                    <div className="text-xs text-slate-300 font-mono space-y-1">
                      <div>Product: <strong className="text-white">{lastCycleResult.productTitle}</strong> ({lastCycleResult.productCode})</div>
                      <div>Theoretical Stock: {lastCycleResult.theoreticalStock}</div>
                      <div>Counted Stock: {lastCycleResult.physicalCount}</div>
                      <div>Variance: <span className={lastCycleResult.varianceQty < 0 ? 'text-rose-400 font-bold' : 'text-emerald-400'}>{lastCycleResult.varianceQty} units</span></div>
                      <div>Valuation Impact: {formatInr(lastCycleResult.varianceValuation)}</div>
                      <div className="text-[10px] text-slate-500 pt-1">Movement ID: {lastCycleResult.movementId}</div>
                    </div>
                  </div>
                )}

                <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4 text-xs space-y-3">
                  <div className="flex items-center gap-2 text-sky-400 font-semibold">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Objective Discrepancy Principle</span>
                  </div>
                  <p className="text-slate-400 leading-relaxed text-[11px]">
                    Inventory variances are operational facts, not accusations. Missing stock often stems from unrecorded kitchen prep, vendor under-deliveries, data entry typos, or weighing inaccuracies. Never penalize staff without a factual root cause investigation.
                  </p>
                  <div className="p-3 bg-slate-900 border border-slate-800 rounded text-[11px] font-mono text-slate-300">
                    <span className="text-slate-500 block text-[9px] uppercase">Audit Rule</span>
                    Every cycle count creates an immutable <code>Cycle Count (=)</code> movement log. Negative balances are strictly rejected at the database level.
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: AUDITED STOCK ADJUSTMENT */}
          {activeTab === 'adjustment' && (
            <div className="max-w-2xl mx-auto bg-slate-950/50 border border-slate-800 rounded-lg p-6 space-y-5">
              <div className="border-b border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-white">Execute Audited Stock Adjustment</h3>
                <p className="text-xs text-slate-400">
                  Record write-downs, spoilage, or damaged shipments with strict negative-inventory prevention.
                </p>
              </div>

              <form onSubmit={handleExecuteAdjustment} className="space-y-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Product SKU</label>
                  <select
                    value={selectedSkuForAdj}
                    onChange={(e) => setSelectedSkuForAdj(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                  >
                    {products.map((p) => (
                      <option key={p.recordId} value={p.code}>
                        {p.code} — {p.title} (Available: {p.quantity} units)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Adjustment Reason Category *</label>
                  <select
                    value={adjustmentType}
                    onChange={(e) => setAdjustmentType(e.target.value as StockAdjustmentReason)}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Wastage / Spoilage">Wastage / Spoilage (Perishable degradation)</option>
                    <option value="Damaged Goods Return">Damaged Goods Return (Transit / handling crush)</option>
                    <option value="Supplier Short-Shipment">Supplier Short-Shipment (GRN count discrepancy)</option>
                    <option value="Kitchen Prep Sampling">Kitchen Prep Sampling / Testing</option>
                    <option value="Data Entry Correction">Data Entry Correction (Correction of prior miscount)</option>
                    <option value="Physical Cycle Count Variance">Physical Cycle Count Variance</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Deduction Quantity *</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={discrepantQtyInput}
                      onChange={(e) => setDiscrepantQtyInput(e.target.value)}
                      placeholder="e.g. 5"
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Unit Valuation Cost (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={adjUnitCostInput}
                      onChange={(e) => setAdjUnitCostInput(e.target.value)}
                      placeholder={
                        currentAdjProduct
                          ? String(currentAdjProduct.taxAmount || currentAdjProduct.amount || 0)
                          : 'Cost'
                      }
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {currentAdjProduct && (
                  <div className="p-3 bg-slate-900/80 border border-slate-800 rounded text-xs font-mono flex items-center justify-between">
                    <span className="text-slate-400">Projected Ending Stock Balance:</span>
                    <span
                      className={`font-bold ${
                        currentAdjProduct.quantity - (Number(discrepantQtyInput) || 0) < 0
                          ? 'text-rose-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {currentAdjProduct.quantity} - {Number(discrepantQtyInput) || 0} ={' '}
                      {Math.round((currentAdjProduct.quantity - (Number(discrepantQtyInput) || 0)) * 100) / 100} units
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Reason & Supporting Context *</label>
                  <textarea
                    rows={3}
                    required
                    value={adjNotesInput}
                    onChange={(e) => setAdjNotesInput(e.target.value)}
                    placeholder="e.g. Inspected on delivery from supplier, 4 crates thawed and unfit for service. Credit note requested from vendor."
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      !currentAdjProduct ||
                      currentAdjProduct.quantity - (Number(discrepantQtyInput) || 0) < 0
                    }
                    className="px-5 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    {submitting ? 'Applying Adjustment...' : 'Post Audited Adjustment'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 3: DISCREPANCY INVESTIGATION */}
          {activeTab === 'investigation' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Log Form */}
              <div className="lg:col-span-6 bg-slate-950/50 border border-slate-800 rounded-lg p-5 space-y-4">
                <div className="border-b border-slate-800 pb-3">
                  <h3 className="text-sm font-semibold text-white">Log Factual Investigation</h3>
                  <p className="text-xs text-slate-400">
                    Distinguish confirmed facts from working hypotheses to prevent false accusations.
                  </p>
                </div>

                <form onSubmit={handleExecuteInvestigation} className="space-y-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Product SKU Under Review</label>
                    <select
                      value={investigationSku}
                      onChange={(e) => setInvestigationSku(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                    >
                      {products.map((p) => (
                        <option key={p.recordId} value={p.code}>
                          {p.code} — {p.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Finding Status *</label>
                      <select
                        value={findingType}
                        onChange={(e) => setFindingType(e.target.value as InvestigationFindingType)}
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="confirmed_fact">Confirmed Fact (Evidenced)</option>
                        <option value="working_hypothesis">Working Hypothesis (Pending Proof)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Root Cause Category *</label>
                      <select
                        value={rootCause}
                        onChange={(e) => setRootCause(e.target.value as DiscrepancyRootCause)}
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                      >
                        <option value="supplier_shortage">Supplier Short-Shipment</option>
                        <option value="kitchen_spoilage_unrecorded">Unrecorded Kitchen Spoilage</option>
                        <option value="weighing_scale_calibration">Scale Calibration / Tare Error</option>
                        <option value="unrecorded_transfer">Unrecorded Inter-Unit Transfer</option>
                        <option value="data_entry_error">Data Entry / Typo Error</option>
                        <option value="pending_physical_recheck">Pending Physical Recheck</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Investigated By</label>
                    <input
                      type="text"
                      value={investigatorName}
                      onChange={(e) => setInvestigatorName(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Observable Evidence & Facts *</label>
                    <textarea
                      rows={3}
                      required
                      value={explanation}
                      onChange={(e) => setExplanation(e.target.value)}
                      placeholder="e.g. Delivery Challan #DC-482 shows 20 bags billed, but receiver signed receipt for only 17 bags due to supplier truck shortage. Vendor notified."
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Corrective Action Taken / Proposed</label>
                    <input
                      type="text"
                      value={correctiveAction}
                      onChange={(e) => setCorrectiveAction(e.target.value)}
                      placeholder="e.g. Issued debit note to vendor for 3 bags (₹1,500); tightened receiving weigh-in step."
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded text-white"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={submitting || !explanation.trim()}
                      className="px-5 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white rounded cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? 'Recording...' : 'File Investigation Record'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Past Investigations List */}
              <div className="lg:col-span-6 bg-slate-950/40 border border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h3 className="text-sm font-semibold text-white">Investigation Audit Trail</h3>
                  <span className="text-xs font-mono text-slate-400">
                    {pastInvestigations.length} Logged Case(s)
                  </span>
                </div>

                {pastInvestigations.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-500">
                    No discrepancy investigations logged yet. Log your first case when physical counts differ from ledger records.
                  </div>
                ) : (
                  <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                    {pastInvestigations.map((inv) => (
                      <div
                        key={inv.recordId}
                        className="p-3 bg-slate-900 border border-slate-800 rounded text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">{inv.title}</span>
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                              inv.status === 'Confirmed Fact'
                                ? 'bg-emerald-950 text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-950 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </div>
                        <p className="text-slate-300 text-[11px] leading-relaxed">{inv.notes}</p>
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 border-t border-slate-800/80 pt-1.5">
                          <span>By: {inv.partyName || 'Auditor'}</span>
                          <span>{inv.dateIso ? formatIndianDate(inv.dateIso) : 'Recent'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: REORDER VELOCITY & UNCERTAINTY */}
          {activeTab === 'reorder' && (
            <div className="space-y-4">
              <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">14-Day Velocity Reorder Recommendations</h3>
                  <p className="text-xs text-slate-400">
                    Calculated from actual stock movements and sales outflows with statistical uncertainty indicators.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="px-2 py-1 rounded bg-rose-950 text-rose-300 border border-rose-500/30">
                    CRITICAL: 0 Units
                  </span>
                  <span className="px-2 py-1 rounded bg-amber-950 text-amber-300 border border-amber-500/30">
                    URGENT: &lt; 3 Days
                  </span>
                  <span className="px-2 py-1 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/30">
                    HEALTHY: &gt; 7 Days
                  </span>
                </div>
              </div>

              <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/60">
                <table className="w-full text-left text-xs border-collapse table-fixed">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-900 text-slate-400 font-mono">
                      <th className="py-2.5 px-3 w-auto">SKU & Item</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Stock</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Min</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Velocity</th>
                      <th className="py-2.5 px-3 text-right w-[80px]">Days</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">PO</th>
                      <th className="py-2.5 px-3 w-[120px]">Risk</th>
                      <th className="py-2.5 px-3 w-[180px]">Reliability</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {reorderRecs.map((r) => (
                      <tr key={r.productRecordId} className="hover:bg-slate-900/50">
                        <td className="py-2.5 px-3 truncate">
                          <div className="font-semibold text-white truncate">{r.productTitle}</div>
                          <div className="text-[9px] text-slate-500 font-mono truncate">{r.productCode}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-white truncate">{r.currentStock}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400 truncate">{r.minThreshold}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-sky-400 truncate">{r.dailyVelocity}/d</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold truncate">
                          {r.daysOfInventoryLeft === 0 ? (
                            <span className="text-rose-400">0d</span>
                          ) : r.daysOfInventoryLeft < 999 ? (
                            `${r.daysOfInventoryLeft}d`
                          ) : (
                            '∞'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-400 font-bold truncate">
                          {r.recommendedOrderQty > 0 ? `+${r.recommendedOrderQty}` : '—'}
                        </td>
                        <td className="py-2.5 px-3 truncate">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                              r.stockoutRisk === 'CRITICAL_OUT'
                                ? 'bg-rose-950 text-rose-300 border-rose-500/40'
                                : r.stockoutRisk === 'URGENT_REORDER'
                                ? 'bg-amber-950 text-amber-300 border-amber-500/40'
                                : r.stockoutRisk === 'UPCOMING'
                                ? 'bg-sky-950 text-sky-300 border-sky-500/40'
                                : 'bg-emerald-950 text-emerald-300 border-emerald-500/40'
                            }`}
                          >
                            {r.stockoutRisk.split('_')[0]}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[10px] text-slate-400 truncate">
                          {r.dataReliabilityNote}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: TRACEABLE MOVEMENTS LEDGER */}
          {activeTab === 'movements' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Immutable Stock Movements Ledger</h3>
                  <p className="text-xs text-slate-400">
                    Every Stock In, Stock Out, Cycle Count adjustment, and wastage entry.
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={movementSearch}
                    onChange={(e) => setMovementSearch(e.target.value)}
                    placeholder="Search movement ref, SKU..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded text-white"
                  />
                </div>
              </div>

              <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/60">
                <table className="w-full text-left text-xs border-collapse table-fixed">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-900 text-slate-400 font-mono">
                      <th className="py-2.5 px-3 w-[140px]">Date · Code</th>
                      <th className="py-2.5 px-3 w-[130px]">Category</th>
                      <th className="py-2.5 px-3 w-auto">Product</th>
                      <th className="py-2.5 px-3 text-right w-[100px]">Delta</th>
                      <th className="py-2.5 px-3 text-right w-[110px]">Valuation</th>
                      <th className="py-2.5 px-3 w-[120px]">Reference</th>
                      <th className="py-2.5 px-3 w-[150px]">Reason</th>
                    </tr>
                  </thead>
                   <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {filteredMovements.map((m) => (
                      <tr key={m.recordId} className="hover:bg-slate-900/50">
                        <td className="py-2.5 px-3 font-mono truncate">
                          <span className="font-bold text-white block truncate">{m.code}</span>
                          <span className="text-[9px] text-slate-500 truncate">
                            {m.dateIso ? formatIndianDate(m.dateIso) : '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 truncate">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono border truncate ${
                              m.category?.includes('Cycle Count')
                                ? 'bg-sky-950 text-sky-300 border-sky-500/40'
                                : m.category?.includes('Wastage') || m.category?.includes('Adjust')
                                ? 'bg-rose-950 text-rose-300 border-rose-500/40'
                                : 'bg-emerald-950 text-emerald-300 border-emerald-500/40'
                            }`}
                          >
                            {m.category?.split(' ')[0] || m.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-medium text-white truncate">{m.title}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold truncate">
                          {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-300 truncate">
                          {formatInr(m.amount)}
                        </td>
                        <td className="py-2.5 px-3 text-[10px] text-slate-400 font-mono truncate">
                          {m.referenceCode || m.partyName || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[10px] text-slate-400 truncate">
                          {m.notes || '—'}
                        </td>
                      </tr>
                    ))}
                    {filteredMovements.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500 text-xs">
                          No stock movement ledger records match your filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800 bg-slate-950/60 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>Workspace: {activeWorkspace.name} ({activeWorkspace.currency})</span>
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
