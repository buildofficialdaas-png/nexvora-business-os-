import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Lock, Save, Building2, ArrowRightLeft, Layers, ShieldCheck, Plus } from 'lucide-react';
import { BUSINESS_TYPE_LIST, getBusinessTypeConfig } from '../config/businessTypes';
import { useTenant } from '../context/TenantContext';
import { hasPermission } from '../security/primitives';
import { updateWorkspaceProfile } from '../services/workspaceService';
import { consolidateOwnerFinancials, executeInterUnitInventoryTransfer } from '../services/multiUnitService';
import { validateGstin } from '../lib/indiaBusiness';
import type { BusinessType, SupportedCurrency } from '../types/domain';
import { PageHeader } from './ui/DesignSystem';
import { NexvoraLogo } from './ui/NexvoraLogo';

export const WorkspaceProfileView: React.FC = () => {
  const {
    user,
    workspaces,
    records,
    activeWorkspace,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('technology');
  const [tagline, setTagline] = useState('');
  const [currency, setCurrency] = useState<SupportedCurrency>('INR');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [taxId, setTaxId] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);

  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferSrcWsId, setTransferSrcWsId] = useState(activeWorkspace?.workspaceId || '');
  const [transferTgtWsId, setTransferTgtWsId] = useState('');
  const [transferProductCode, setTransferProductCode] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferUnitCost, setTransferUnitCost] = useState('100');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferring, setTransferring] = useState(false);

  const consolidatedReport = useMemo(() => {
    if (!user) return null;
    try {
      return consolidateOwnerFinancials(workspaces, records, user.uid);
    } catch {
      return null;
    }
  }, [workspaces, records, user]);

  const handleExecuteTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTgtWsId || transferTgtWsId === transferSrcWsId) {
      notify('warning', 'Invalid Transfer Target', 'Please select a different destination unit.');
      return;
    }
    const qNum = Number(transferQty) || 1;
    const costNum = Number(transferUnitCost) || 0;
    setTransferring(true);
    if (!securityContext) return;
    try {
      await executeInterUnitInventoryTransfer(
        securityContext,
        transferSrcWsId,
        transferTgtWsId,
        transferProductCode,
        qNum,
        costNum,
        workspaces,
        records,
        transferNotes
      );
      notify('info', 'Inter-Unit Transfer Complete', `Transferred ${qNum}u of ${transferProductCode} successfully.`);
      setShowTransferModal(false);
      setTransferProductCode('');
      setTransferNotes('');
    } catch (err) {
      notifyError(err);
    } finally {
      setTransferring(false);
    }
  };

  useEffect(() => {
    if (activeWorkspace) {
      setName(activeWorkspace.name);
      setSlug(activeWorkspace.slug);
      setBusinessType(activeWorkspace.businessType);
      setTagline(activeWorkspace.tagline);
      setCurrency(activeWorkspace.currency);
      setTimezone(activeWorkspace.timezone);
      setTaxId(activeWorkspace.taxId);
      setContactEmail(activeWorkspace.contactEmail);
      setContactPhone(activeWorkspace.contactPhone);
      setAddress(activeWorkspace.address);
    }
  }, [activeWorkspace]);

  if (!activeWorkspace || !securityContext) return null;

  const canUpdateWorkspace = hasPermission(effectiveRole, 'workspace:update');
  const isLocked = !canUpdateWorkspace || securityContext.isReadOnly;
  const previewConfig = getBusinessTypeConfig(businessType);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateWorkspaceProfile(securityContext, {
        name,
        slug,
        businessType,
        tagline,
        currency,
        timezone,
        taxId,
        contactEmail,
        contactPhone,
        address,
      });
      notify(
        'info',
        'Workspace Profile Updated',
        `Saved company identity and ${previewConfig.label} vertical configuration.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader
        badge={`Workspace Identity · ${previewConfig.code} Industry Pack · Guarded by workspace:update`}
        title="Company Profile & Business Type Configuration"
        description="Manage legal business metadata and switch your active industry vertical to adapt domain terminology across all workspace modules."
        businessConfig={previewConfig}
        isReadOnly={isLocked}
        effectiveRole={effectiveRole}
      />

      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 space-y-8">
          {/* Adaptive Business Type Selector */}
          <section className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                01. Adaptive Business Classification
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Switching business type dynamically updates terminology and theme accents across the
                entire workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {BUSINESS_TYPE_LIST.map((vertical) => {
                const selected = vertical.id === businessType;
                return (
                  <button
                    key={vertical.id}
                    type="button"
                    disabled={isLocked}
                    onClick={() => {
                      setBusinessType(vertical.id);
                      if (!tagline || tagline === getBusinessTypeConfig(businessType).defaultTagline) {
                        setTagline(vertical.defaultTagline);
                      }
                    }}
                    className={`text-left p-4 rounded-lg border transition-colors ${
                      selected
                        ? `${vertical.theme.activeBorderClass} bg-slate-900`
                        : 'border-slate-800/80 bg-slate-950/40 hover:border-slate-700'
                    } ${isLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-white">{vertical.label}</span>
                      <span
                        className={`text-xs font-mono ${
                          selected ? vertical.theme.activeTextClass : 'text-slate-500'
                        }`}
                      >
                        {vertical.code}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{vertical.shortDescription}</p>
                    <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs font-mono text-slate-400">
                      <span>Unit: {vertical.terminology.workspaceUnit}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Industry Specific Sub-Presets */}
            {previewConfig.industryPresets && previewConfig.industryPresets.length > 0 && (
              <div className="pt-4 border-t border-slate-800/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
                    Active Industry Sub-Presets ({previewConfig.label})
                  </span>
                  <span className="text-[11px] text-emerald-400 font-mono">
                    {previewConfig.industryPresets.length} Trade Profiles Available
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {previewConfig.industryPresets.map((preset) => (
                    <div
                      key={preset.id}
                      className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-md space-y-1"
                    >
                      <div className="text-xs font-semibold text-white flex items-center justify-between">
                        <span>{preset.name}</span>
                        <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/60 px-1.5 py-0.5 rounded">
                          {preset.focus}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">{preset.tagline}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Company Identity Form */}
          <section className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">02. Company Profile Details</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Validated against <span className="font-mono">firebase-blueprint.json</span> and
                Firestore security rules.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Business Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  disabled={isLocked}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Workspace Handle (Slug) *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  disabled={isLocked}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Division Descriptor / Tagline
                </label>
                <input
                  type="text"
                  maxLength={160}
                  disabled={isLocked}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Accounting Currency
                </label>
                <select
                  disabled={isLocked}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Timezone
                </label>
                <select
                  disabled={isLocked}
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                  <option value="UTC">UTC</option>
                  <option value="America/New_York">America/New_York</option>
                  <option value="Europe/London">Europe/London</option>
                  <option value="Asia/Singapore">Asia/Singapore</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>{previewConfig.terminology.taxLabel}</span>
                  <span className="text-[10px] text-slate-500 font-mono">e.g. 27AABCU9603R1ZM</span>
                </label>
                <input
                  type="text"
                  maxLength={40}
                  disabled={isLocked}
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value.toUpperCase())}
                  placeholder="2-digit State + 10-char PAN + Entity + Z + Check"
                  className="w-full px-3.5 py-2 text-sm font-mono uppercase bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60 focus:outline-none focus:border-emerald-500"
                />

                {/* Live GSTIN Verification Feedback */}
                {taxId.trim().length > 0 && (() => {
                  const gstinCheck = validateGstin(taxId);
                  if (gstinCheck.isValid) {
                    return (
                      <div className="mt-1.5 p-2 rounded bg-emerald-950/30 border border-emerald-500/40 text-[11px] font-mono text-emerald-300 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Valid GSTIN Format ({gstinCheck.stateName} · State Code: {gstinCheck.stateCode})</span>
                        </span>
                        <span className="text-slate-400">PAN: {gstinCheck.pan}</span>
                      </div>
                    );
                  }
                  if (taxId.trim().length >= 10) {
                    return (
                      <div className="mt-1.5 p-2 rounded bg-amber-950/20 border border-amber-500/30 text-[11px] font-mono text-amber-300 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>{gstinCheck.error || 'Statutory GSTIN must be 15 characters (State Code + PAN + Entity + Z + Check).'}</span>
                      </div>
                    );
                  }
                  return null;
                })()}
                <p className="text-[10px] text-slate-500 mt-1">
                  Tax registration details are stored for invoicing and intra/inter-state GST determination. No automated statutory tax filing compliance is claimed.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Operations Contact Email *
                </label>
                <input
                  type="email"
                  required
                  maxLength={254}
                  disabled={isLocked}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Contact Phone
                </label>
                <input
                  type="tel"
                  maxLength={30}
                  disabled={isLocked}
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Registered Address
                </label>
                <input
                  type="text"
                  maxLength={240}
                  disabled={isLocked}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-md text-white disabled:opacity-60"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-400 font-mono">
                Immortal Fields: workspaceId · ownerId · planId · createdAt
              </div>
              <button
                type="submit"
                disabled={saving || isLocked}
                className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 ${previewConfig.theme.primaryButtonClass}`}
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving Profile...' : 'Save Workspace Profile'}</span>
              </button>
            </div>
          </section>
        </div>

        {/* Right Side: Live Terminology Preview */}
        <div className="lg:col-span-4 space-y-6">
          <div className="border border-slate-800/80 bg-slate-900/40 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="text-xs font-mono text-slate-400">
                  Active Preview · {previewConfig.code}
                </div>
                <h3 className="text-base font-semibold text-white mt-0.5">
                  {previewConfig.label} Vocabulary
                </h3>
              </div>
              <NexvoraLogo size="sm" variant="seal" />
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="text-slate-400">Tenant Identity Verification</div>
                <div className="mt-1">
                  <span className="highlight-designed-emerald">
                    NEXVORA Certified Tenant Sovereign Unit
                  </span>
                </div>
              </div>
              <div>
                <div className="text-slate-400">Workspace Unit</div>
                <div className={`font-mono font-medium mt-0.5 ${previewConfig.theme.activeTextClass}`}>
                  {previewConfig.terminology.workspaceUnit}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Customers & Counterparties</div>
                <div className="font-mono text-white font-medium mt-0.5">
                  {previewConfig.terminology.customerEntity}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Catalog & Offerings</div>
                <div className="font-mono text-white font-medium mt-0.5">
                  {previewConfig.terminology.catalogEntity}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Orders & Commitments</div>
                <div className="font-mono text-white font-medium mt-0.5">
                  {previewConfig.terminology.orderEntity}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Operations Workflow</div>
                <div className="font-mono text-white font-medium mt-0.5">
                  {previewConfig.terminology.operationsEntity}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Primary Revenue Metric</div>
                <div className="font-mono text-white font-medium mt-0.5">
                  {previewConfig.terminology.revenueMetricLabel}
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Multi-Unit Operations & Inter-Unit Transfers */}
      <div className="mt-8 border border-slate-800 bg-slate-900/60 rounded-xl p-6 space-y-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-400">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Multi-Unit Headquarters & Inter-Unit Stock Transfers
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Manage multiple business outlets (e.g. Counter, Restaurant, Banquet) with consolidated financials & audited stock transfers.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowTransferModal(true)}
            className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Transfer Inventory Between Units</span>
          </button>
        </div>

        {consolidatedReport && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 overflow-hidden">
              <span className="text-[11px] font-mono text-slate-400 uppercase truncate block">Total Owned Units</span>
              <div className="text-2xl font-black text-white font-display mt-1 truncate">
                {consolidatedReport.totalUnitsCount} Units
              </div>
              <span className="text-[10px] text-emerald-400 mt-1 block truncate">Centralized View</span>
            </div>
            <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 overflow-hidden">
              <span className="text-[11px] font-mono text-slate-400 uppercase truncate block">Consolidated Revenue</span>
              <div className="text-xl font-black text-emerald-400 font-display mt-1 truncate">
                {activeWorkspace.currency} {consolidatedReport.consolidatedTotals.realizedRevenue.toLocaleString()}
              </div>
              <span className="text-[10px] text-slate-400 mt-1 block truncate">All active branches</span>
            </div>
            <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 overflow-hidden">
              <span className="text-[11px] font-mono text-slate-400 uppercase truncate block">Consolidated Profit</span>
              <div className="text-xl font-black text-white font-display mt-1 truncate">
                {activeWorkspace.currency} {consolidatedReport.consolidatedTotals.netRealizedOperatingProfit.toLocaleString()}
              </div>
              <span className="text-[10px] text-slate-400 mt-1 block truncate">Realized profit</span>
            </div>
            <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 overflow-hidden">
              <span className="text-[11px] font-mono text-slate-400 uppercase truncate block">Current Liabilities</span>
              <div className="text-xl font-black text-amber-400 font-display mt-1 truncate">
                {activeWorkspace.currency} {consolidatedReport.consolidatedTotals.totalCurrentLiabilities.toLocaleString()}
              </div>
              <span className="text-[10px] text-slate-400 mt-1 block truncate">Unpaid obligations</span>
            </div>
          </div>
        )}

        {/* Unit Breakdown Table */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Linked Business Units & Outlets</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 font-mono text-[10px] uppercase border-b border-slate-800">
                <tr>
                  <th className="p-3">Unit Name</th>
                  <th className="p-3">Location / Slug</th>
                  <th className="p-3">Realized Revenue</th>
                  <th className="p-3">Open Receivables</th>
                  <th className="p-3">Net Profit</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {workspaces.map((ws) => {
                  const unitStmt = consolidatedReport?.unitBreakdown.find((u) => u.workspaceId === ws.workspaceId)?.statement;
                  return (
                    <tr key={ws.workspaceId} className="hover:bg-slate-800/30">
                      <td className="p-3 font-medium text-white flex items-center gap-2">
                        <Layers className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{ws.name}</span>
                        {ws.workspaceId === activeWorkspace.workspaceId && (
                          <span className="px-1.5 py-0.5 text-[9px] bg-emerald-500/20 text-emerald-300 rounded">Active</span>
                        )}
                      </td>
                      <td className="p-3 text-slate-400">{ws.locationCode || ws.slug}</td>
                      <td className="p-3 text-emerald-400">
                        {ws.currency} {unitStmt ? unitStmt.revenue.realizedRevenue.toLocaleString() : '0'}
                      </td>
                      <td className="p-3 text-slate-300">
                        {ws.currency} {unitStmt ? unitStmt.revenue.accruedReceivables.toLocaleString() : '0'}
                      </td>
                      <td className="p-3 text-white">
                        {ws.currency} {unitStmt ? unitStmt.profitability.netRealizedOperatingProfit.toLocaleString() : '0'}
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 text-[10px] bg-emerald-500/10 text-emerald-300 rounded border border-emerald-500/30">
                          Operational
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Inter-Unit Transfer Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Inter-Unit Inventory Transfer</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer text-sm font-mono"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleExecuteTransfer} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Source Business Unit</label>
                <select
                  value={transferSrcWsId}
                  onChange={(e) => setTransferSrcWsId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white font-mono"
                >
                  {workspaces.map((w) => (
                    <option key={w.workspaceId} value={w.workspaceId}>{w.name} ({w.slug})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Destination Business Unit</label>
                <select
                  value={transferTgtWsId}
                  onChange={(e) => setTransferTgtWsId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white font-mono"
                  required
                >
                  <option value="">Select Target Outlet...</option>
                  {workspaces.filter((w) => w.workspaceId !== transferSrcWsId).map((w) => (
                    <option key={w.workspaceId} value={w.workspaceId}>{w.name} ({w.slug})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Product SKU Code</label>
                  <input
                    type="text"
                    required
                    value={transferProductCode}
                    onChange={(e) => setTransferProductCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SKU-101"
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Transfer Quantity</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={transferQty}
                    onChange={(e) => setTransferQty(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Unit Valuation Cost (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={transferUnitCost}
                    onChange={(e) => setTransferUnitCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Reference / Vehicle ID</label>
                  <input
                    type="text"
                    value={transferNotes}
                    onChange={(e) => setTransferNotes(e.target.value)}
                    placeholder="e.g. Dispatch Van #2"
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-md text-white"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-400 italic">
                Note: Atomically reduces stock in source unit, increases stock in destination unit, posts inter-company clearing journals (`Dr 1900 / Cr 1300`), and logs auditable transfer history.
              </p>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTransferModal(false)}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={transferring}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md cursor-pointer disabled:opacity-50"
                >
                  {transferring ? 'Executing Transfer...' : 'Confirm Stock Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkspaceProfileView;
