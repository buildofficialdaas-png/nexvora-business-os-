/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  FileCheck2,
  FileSpreadsheet,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { useTenant } from '../context/TenantContext';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import { hasPermission } from '../security/primitives';
import {
  COMMON_GST_RATES,
  computeWorkspaceGstSummary,
  formatIndianDate,
  formatInr,
  roundToTwoDecimals,
  type GstSupplyType,
  type WorkspaceGstSummary,
} from '../lib/indiaBusiness';
import { createWorkspaceRecord } from '../services/erpService';
import type { NavigationSectionId } from '../types/domain';
import { GstReturnSummaryModal } from './GstReturnSummaryModal';
import { PageHeader, StatusBadge } from './ui/DesignSystem';
import { SubscriptionUpgradeGate } from './ui/SubscriptionUpgradeGate';

interface TaxationGstViewProps {
  onNavigate: (section: NavigationSectionId, options?: { openCreate?: boolean }) => void;
}

type DatePreset = 'ALL' | 'THIS_MONTH' | 'LAST_MONTH' | 'CURRENT_FY' | 'CUSTOM';

export const TaxationGstView: React.FC<TaxationGstViewProps> = ({ onNavigate }) => {
  const {
    activeWorkspace,
    businessConfig,
    records,
    securityContext,
    effectiveRole,
    notify,
    notifyError,
  } = useTenant();

  const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
  const [customStartIso, setCustomStartIso] = useState('');
  const [customEndIso, setCustomEndIso] = useState('');
  const [activeLedgerTab, setActiveLedgerTab] = useState<'output' | 'input' | 'filings'>('output');
  const [showReturnModal, setShowReturnModal] = useState(false);

  // Opening / Carry-forward Old Input Tax Credit (ITC) persisted per workspace
  const storageKey = `nexvora_opening_itc_${activeWorkspace?.workspaceId || 'default'}`;
  const [openingItc, setOpeningItc] = useState<{
    cgst: number;
    sgst: number;
    igst: number;
    utgst: number;
  }>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          cgst: Number(parsed?.cgst) || 0,
          sgst: Number(parsed?.sgst) || 0,
          igst: Number(parsed?.igst) || 0,
          utgst: Number(parsed?.utgst) || 0,
        };
      }
    } catch {
      // Ignore invalid localStorage JSON
    }
    return { cgst: 0, sgst: 0, igst: 0, utgst: 0 };
  });

  const [showOpeningEditor, setShowOpeningEditor] = useState(false);
  const [openCgstInput, setOpenCgstInput] = useState(String(openingItc.cgst));
  const [openSgstInput, setOpenSgstInput] = useState(String(openingItc.sgst));
  const [openIgstInput, setOpenIgstInput] = useState(String(openingItc.igst));
  const [openUtgstInput, setOpenUtgstInput] = useState(String(openingItc.utgst));

  // Quick Entry (Old & New GST Sales/Purchase bills)
  const [showQuickTaxEntry, setShowQuickTaxEntry] = useState(false);
  const [entryDirection, setEntryDirection] = useState<'output' | 'input'>('output');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryParty, setEntryParty] = useState('');
  const [entryGstin, setEntryGstin] = useState('');
  const [entryDateIso, setEntryDateIso] = useState(() => new Date().toISOString().slice(0, 10));
  const [entryTaxable, setEntryTaxable] = useState('');
  const [entryRatePct, setEntryRatePct] = useState<number>(18);
  const [entrySupplyType, setEntrySupplyType] = useState<GstSupplyType>('intra_state');
  const [entryStatus, setEntryStatus] = useState('Issued');
  const [entrySaving, setEntrySaving] = useState(false);

  const entitlements = useMemo(
    () =>
      getPlanEntitlements(
        activeWorkspace?.planId || 'trial_20',
        activeWorkspace?.subscriptionStatus
      ),
    [activeWorkspace?.planId, activeWorkspace?.subscriptionStatus]
  );
  const gstEnabled = entitlements.gstInvoicingIncluded;

  const canWrite =
    Boolean(securityContext) &&
    hasPermission(effectiveRole, 'module:write') &&
    !securityContext?.isReadOnly;

  const { startDateIso, endDateIso } = useMemo(() => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = now.getMonth();

    if (datePreset === 'THIS_MONTH') {
      const start = new Date(Date.UTC(yyyy, mm, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(yyyy, mm + 1, 0)).toISOString().slice(0, 10);
      return { startDateIso: start, endDateIso: end };
    }
    if (datePreset === 'LAST_MONTH') {
      const start = new Date(Date.UTC(yyyy, mm - 1, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(yyyy, mm, 0)).toISOString().slice(0, 10);
      return { startDateIso: start, endDateIso: end };
    }
    if (datePreset === 'CURRENT_FY') {
      const fyStartYear = mm >= 3 ? yyyy : yyyy - 1;
      return {
        startDateIso: `${fyStartYear}-04-01`,
        endDateIso: `${fyStartYear + 1}-03-31`,
      };
    }
    if (datePreset === 'CUSTOM') {
      return { startDateIso: customStartIso, endDateIso: customEndIso };
    }
    return { startDateIso: '', endDateIso: '' };
  }, [datePreset, customStartIso, customEndIso]);

  const gstSummary = useMemo(
    () =>
      computeWorkspaceGstSummary(records, activeWorkspace?.taxId || '27', {
        startDateIso,
        endDateIso,
        openingItc,
      }),
    [records, activeWorkspace?.taxId, startDateIso, endDateIso, openingItc]
  );

  const filedReturns = useMemo(
    () =>
      records.filter(
        (r) =>
          r.module === 'document' &&
          (r.category === 'GST Filing Return' || r.code.startsWith('GSTR-'))
      ),
    [records]
  );

  if (!activeWorkspace || !securityContext) return null;

  const handleSaveOpeningItc = (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      cgst: Math.max(0, roundToTwoDecimals(Number(openCgstInput) || 0)),
      sgst: Math.max(0, roundToTwoDecimals(Number(openSgstInput) || 0)),
      igst: Math.max(0, roundToTwoDecimals(Number(openIgstInput) || 0)),
      utgst: Math.max(0, roundToTwoDecimals(Number(openUtgstInput) || 0)),
    };
    setOpeningItc(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
    setShowOpeningEditor(false);
    notify('info', 'Opening ITC Saved', 'Historical carry-forward ITC balance applied to net tax calculation.');
  };

  const effectiveEntryRatePct = gstEnabled ? entryRatePct : 0;
  const calculatedQuickTax = roundToTwoDecimals(((Number(entryTaxable) || 0) * effectiveEntryRatePct) / 100);

  const handleQuickTaxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const taxableNum = roundToTwoDecimals(Math.max(0, Number(entryTaxable) || 0));
    if (!entryTitle.trim() || taxableNum <= 0) {
      notifyError(new Error('Please enter a valid item description and taxable value greater than ₹0.'));
      return;
    }

    setEntrySaving(true);
    try {
      const supplyTag =
        entrySupplyType === 'inter_state'
          ? '[GST:IGST]'
          : entrySupplyType === 'intra_ut'
          ? '[GST:CGST_UTGST]'
          : '[GST:CGST_SGST]';

      const moduleType = entryDirection === 'output' ? 'invoice' : 'vendor_bill';
      const prefix = entryDirection === 'output' ? 'INV' : 'VBILL';
      const code = `${prefix}-${Date.now().toString().slice(-4)}`;
      const isSettled = entryStatus === 'Paid';

      await createWorkspaceRecord(securityContext, {
        module: moduleType,
        code,
        title: entryTitle.trim(),
        subtitle: `${entryRatePct}% GST (${entrySupplyType.replace('_', ' ').toUpperCase()})`,
        status: entryStatus,
        category: entryDirection === 'output' ? 'Sales Tax Invoice' : 'Purchase Input ITC',
        priority: 'medium',
        amount: taxableNum,
        taxAmount: calculatedQuickTax,
        quantity: 1,
        minThreshold: 0,
        balance: isSettled ? 0 : roundToTwoDecimals(taxableNum + calculatedQuickTax),
        partyName: entryParty.trim() || (entryDirection === 'output' ? 'Customer' : 'Supplier'),
        partyEmail: '',
        referenceCode: entryGstin.trim().toUpperCase(),
        dateIso: entryDateIso || new Date().toISOString().slice(0, 10),
        notes: `${supplyTag} Rate:${entryRatePct}% · Recorded via Taxation & GST Console.`,
      });

      setEntryTitle('');
      setEntryParty('');
      setEntryGstin('');
      setEntryTaxable('');
      setShowQuickTaxEntry(false);
      setActiveLedgerTab(entryDirection);
      notify(
        'info',
        entryDirection === 'output' ? 'Output Tax Invoice Saved' : 'Purchase Input Bill Saved',
        `Logged ${code} for ${formatIndianDate(entryDateIso)} with ${formatInr(calculatedQuickTax)} GST.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setEntrySaving(false);
    }
  };

  const handleConfirmFileReturn = async (summary: WorkspaceGstSummary) => {
    if (!canWrite) {
      notifyError(new Error('Write access is required to record a GST Return filing.'));
      return;
    }
    const periodLabel =
      startDateIso && endDateIso
        ? `${startDateIso} to ${endDateIso}`
        : new Date().toISOString().slice(0, 7);
    const code = `GSTR-${new Date().toISOString().slice(0, 7).replace('-', '')}-${Date.now().toString().slice(-3)}`;

    await createWorkspaceRecord(securityContext, {
      module: 'document',
      code,
      title: `GSTR-1 & GSTR-3B Return Summary (${periodLabel})`,
      subtitle: `Net ${summary.position === 'REFUNDABLE' ? 'ITC Refundable' : 'Payable'}: ${formatInr(
        summary.position === 'REFUNDABLE' ? summary.netTaxRefundable : summary.netTaxPayable
      )}`,
      status: 'Filed',
      category: 'GST Filing Return',
      priority: 'high',
      amount: summary.outputTax.taxableValue,
      taxAmount:
        summary.position === 'REFUNDABLE' ? summary.netTaxRefundable : summary.netTaxPayable,
      quantity: summary.outputTax.recordCount + summary.inputTax.recordCount,
      minThreshold: 0,
      balance: 0,
      partyName: activeWorkspace.name,
      partyEmail: activeWorkspace.contactEmail,
      referenceCode: activeWorkspace.taxId || 'UNREGISTERED',
      dateIso: new Date().toISOString().slice(0, 10),
      notes: `Output GST: ${formatInr(summary.outputTax.totalTax)} (CGST ${formatInr(summary.outputTax.cgst)}, SGST ${formatInr(summary.outputTax.sgst)}, IGST ${formatInr(summary.outputTax.igst)}, UTGST ${formatInr(summary.outputTax.utgst)}) | Input ITC: ${formatInr(summary.inputTax.totalTax + summary.openingItc.total)}`,
    });

    setActiveLedgerTab('filings');
    notify(
      'info',
      'GST Return Summary Recorded',
      `Saved statutory GSTR summary ${code} in your filing history and Document Vault.`
    );
  };

  const totalEffectiveInputCgst = roundToTwoDecimals(gstSummary.inputTax.cgst + gstSummary.openingItc.cgst);
  const totalEffectiveInputSgst = roundToTwoDecimals(gstSummary.inputTax.sgst + gstSummary.openingItc.sgst);
  const totalEffectiveInputIgst = roundToTwoDecimals(gstSummary.inputTax.igst + gstSummary.openingItc.igst);
  const totalEffectiveInputUtgst = roundToTwoDecimals(gstSummary.inputTax.utgst + gstSummary.openingItc.utgst);
  const totalEffectiveInputTax = roundToTwoDecimals(gstSummary.inputTax.totalTax + gstSummary.openingItc.total);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <PageHeader
        badge={
          gstEnabled
            ? `Indian GST Compliance · ${gstSummary.supplierStateName} (${gstSummary.supplierStateCode})`
            : `Starter Plan · Basic Bill of Supply (Non-GST)`
        }
        title={gstEnabled ? 'Taxation & GST' : 'Basic Bill of Supply'}
        description={
          gstEnabled
            ? 'Real-time Input Tax Credit (Purchases), Output Tax Liability (Sales), CGST/SGST/IGST/UTGST split, and Net Tax Payable or Refundable calculated strictly from your live ledger.'
            : 'Starter tier provides non-GST Basic Bills of Supply & purchase totals. Upgrade to NEXVORA Growth (₹899/mo) or Enterprise for CGST/SGST/IGST/UTGST Input Tax Credit and GSTR Return filing.'
        }
        businessConfig={businessConfig}
        effectiveRole={effectiveRole}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQuickTaxEntry((v) => !v)}
              className="px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{gstEnabled ? 'Add Old / New GST Entry' : 'Add Basic Bill of Supply'}</span>
            </button>
            {gstEnabled ? (
              <button
                type="button"
                onClick={() => setShowReturnModal(true)}
                className={`px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors ${businessConfig.theme.primaryButtonClass}`}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>File GST Return</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('subscription_billing')}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Upgrade for Full GST &amp; GSTR Filing</span>
              </button>
            )}
          </div>
        }
      />

      {!gstEnabled && (
        <SubscriptionUpgradeGate
          compact
          featureTitle="Starter Plan: Basic Bill of Supply Active (Full GST Locked)"
          featureDescription="Starter accounts support non-GST Bills of Supply (0% tax). Upgrade to NEXVORA Growth (₹899/mo) or Enterprise to unlock Input/Output CGST, SGST, IGST & UTGST ITC ledgers and GSTR-1/GSTR-3B return filing."
          requiredTier="growth"
          currentTier={entitlements.tier}
          onUpgradeClick={() => onNavigate('subscription_billing')}
        />
      )}

      {/* Period Filter & Opening ITC Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Calendar className="w-4 h-4 text-emerald-500" />
          <span className="font-mono text-slate-500 dark:text-slate-400">Tax Period:</span>
          {(
            [
              { id: 'ALL', label: 'All Time' },
              { id: 'THIS_MONTH', label: 'This Month' },
              { id: 'LAST_MONTH', label: 'Last Month' },
              { id: 'CURRENT_FY', label: 'Current FY' },
              { id: 'CUSTOM', label: 'Custom Dates' },
            ] as { id: DatePreset; label: string }[]
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDatePreset(p.id)}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                datePreset === p.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {p.label}
            </button>
          ))}

          {datePreset === 'CUSTOM' && (
            <div className="flex items-center gap-1.5 ml-1">
              <input
                type="date"
                value={customStartIso}
                onChange={(e) => setCustomStartIso(e.target.value)}
                aria-label="Filter start date"
                className="px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customEndIso}
                onChange={(e) => setCustomEndIso(e.target.value)}
                aria-label="Filter end date"
                className="px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="font-mono text-slate-500 dark:text-slate-400">
            GSTIN:{' '}
            <strong className="text-slate-900 dark:text-white">
              {activeWorkspace.taxId || 'Not Configured'}
            </strong>
          </span>
          {gstEnabled && (
            <button
              type="button"
              onClick={() => setShowOpeningEditor((v) => !v)}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/40 cursor-pointer text-[11px] font-mono"
            >
              {showOpeningEditor ? 'Close Opening ITC' : 'Edit Old / Opening ITC'}
            </button>
          )}
        </div>
      </div>

      {/* Optional Opening / Old ITC Balance Carry-Forward Editor */}
      {showOpeningEditor && (
        <form
          onSubmit={handleSaveOpeningItc}
          className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/10 dark:bg-emerald-950/20 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">
                Old / Opening Input Tax Credit (Electronic Credit Ledger Balance)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Enter carried-forward Input CGST, SGST, IGST, or UTGST from previous periods before using NEXVORA.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Opening CGST (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={openCgstInput}
                onChange={(e) => setOpenCgstInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Opening SGST (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={openSgstInput}
                onChange={(e) => setOpenSgstInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Opening IGST (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={openIgstInput}
                onChange={(e) => setOpenIgstInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Opening UTGST (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={openUtgstInput}
                onChange={(e) => setOpenUtgstInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Opening ITC</span>
            </button>
          </div>
        </form>
      )}

      {/* Quick Old & New GST Transaction Entry Form */}
      {showQuickTaxEntry && (
        <form
          onSubmit={(e) => void handleQuickTaxSubmit(e)}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 space-y-4 text-xs shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Record Old or New GST Invoice / Purchase Bill
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Enter historical (old) or current transactions with GSTIN, supply type, and GST slab. Updates dashboard &amp; GST ledgers immediately.
              </p>
            </div>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setEntryDirection('output');
                  setEntryStatus('Issued');
                }}
                className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                  entryDirection === 'output'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Output Tax (Sales Invoice)
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryDirection('input');
                  setEntryStatus('Paid');
                }}
                className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                  entryDirection === 'input'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Input Tax (Purchase Bill)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-slate-600 dark:text-slate-300 mb-1">
                Item / Invoice Description *
              </label>
              <input
                type="text"
                required
                value={entryTitle}
                onChange={(e) => setEntryTitle(e.target.value)}
                placeholder={
                  entryDirection === 'output'
                    ? 'e.g. Wholesale Electronics Supply Batch #12'
                    : 'e.g. Raw Material Purchase — Supplier Bill'
                }
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1">
                {entryDirection === 'output' ? 'Customer / Buyer Name' : 'Supplier / Vendor Name'}
              </label>
              <input
                type="text"
                value={entryParty}
                onChange={(e) => setEntryParty(e.target.value)}
                placeholder="Party legal name"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1">
                Party GSTIN (Optional, 15-char B2B)
              </label>
              <input
                type="text"
                maxLength={15}
                value={entryGstin}
                onChange={(e) => setEntryGstin(e.target.value.toUpperCase())}
                placeholder="e.g. 27AABCU9603R1ZM"
                className="w-full px-3 py-2 font-mono uppercase bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1">
                Transaction Date (Old or New) *
              </label>
              <input
                type="date"
                required
                value={entryDateIso}
                onChange={(e) => setEntryDateIso(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1">
                Taxable Amount (₹, excl. GST) *
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={entryTaxable}
                onChange={(e) => setEntryTaxable(e.target.value)}
                placeholder="10000"
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1">
                {gstEnabled ? 'GST Slab (%)' : 'Tax Mode (Starter Basic)'}
              </label>
              <select
                value={effectiveEntryRatePct}
                disabled={!gstEnabled}
                onChange={(e) => setEntryRatePct(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded text-slate-900 dark:text-white disabled:opacity-60"
              >
                {gstEnabled ? (
                  COMMON_GST_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}% GST
                    </option>
                  ))
                ) : (
                  <option value={0}>0% (Basic Bill of Supply)</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1">Tax Supply Type</label>
              <select
                value={entrySupplyType}
                onChange={(e) => setEntrySupplyType(e.target.value as GstSupplyType)}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded text-slate-900 dark:text-white"
              >
                <option value="intra_state">Intra-State (CGST + SGST)</option>
                <option value="intra_ut">Union Territory (CGST + UTGST)</option>
                <option value="inter_state">Inter-State (IGST)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="font-mono text-xs text-slate-600 dark:text-slate-300">
              Tax Preview: <strong className="text-emerald-500">{formatInr(calculatedQuickTax)}</strong> · Grand Total:{' '}
              <strong className="text-slate-900 dark:text-white">
                {formatInr(roundToTwoDecimals((Number(entryTaxable) || 0) + calculatedQuickTax))}
              </strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowQuickTaxEntry(false)}
                className="px-3 py-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canWrite || entrySaving}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-md cursor-pointer disabled:opacity-50"
              >
                {entrySaving ? 'Saving...' : 'Save GST Transaction'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 3 Core Taxation Columns: Input Tax (Purchase), Output Tax (Sales), Net Tax Payable/Refundable */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. INPUT TAX (PURCHASE) */}
        <section className="p-5 rounded-xl border border-emerald-500/30 bg-white dark:bg-slate-900/90 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <ArrowDownLeft className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Input Tax (Purchase)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Eligible Input Tax Credit (ITC) · {gstSummary.inputTax.recordCount} bills
                </p>
              </div>
            </div>
            <StatusBadge status="ITC CREDIT" tone="success" />
          </div>

          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatInr(totalEffectiveInputTax)}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Input CGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(totalEffectiveInputCgst)}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Input SGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(totalEffectiveInputSgst)}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Input IGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(totalEffectiveInputIgst)}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Input UTGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(totalEffectiveInputUtgst)}
              </span>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800 flex justify-between">
            <span>Taxable Purchases:</span>
            <span className="text-slate-800 dark:text-slate-200 font-semibold">
              {formatInr(gstSummary.inputTax.taxableValue)}
            </span>
          </div>
        </section>

        {/* 2. OUTPUT TAX (SALES) */}
        <section className="p-5 rounded-xl border border-amber-500/30 bg-white dark:bg-slate-900/90 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <ArrowUpRight className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Output Tax (Sales)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  GST collected on sales · {gstSummary.outputTax.recordCount} invoices
                </p>
              </div>
            </div>
            <StatusBadge status="LIABILITY" tone="warning" />
          </div>

          <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {formatInr(gstSummary.outputTax.totalTax)}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Output CGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(gstSummary.outputTax.cgst)}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Output SGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(gstSummary.outputTax.sgst)}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Output IGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(gstSummary.outputTax.igst)}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Output UTGST</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInr(gstSummary.outputTax.utgst)}
              </span>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800 flex justify-between">
            <span>Taxable Sales:</span>
            <span className="text-slate-800 dark:text-slate-200 font-semibold">
              {formatInr(gstSummary.outputTax.taxableValue)}
            </span>
          </div>
        </section>

        {/* 3. NET TAX PAYABLE / REFUNDABLE */}
        <section
          className={`p-5 rounded-xl border space-y-4 shadow-2xs bg-white dark:bg-slate-900/90 ${
            gstSummary.position === 'PAYABLE'
              ? 'border-rose-500/40'
              : 'border-sky-500/40'
          }`}
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <div
                className={`p-2 rounded-lg ${
                  gstSummary.position === 'PAYABLE'
                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                    : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                }`}
              >
                <Scale className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Net Tax {gstSummary.position === 'REFUNDABLE' ? 'Refundable' : 'Payable'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Auto-computed (Output − Input ITC)
                </p>
              </div>
            </div>
            <StatusBadge
              status={
                gstSummary.position === 'PAYABLE'
                  ? 'PAYABLE'
                  : gstSummary.position === 'REFUNDABLE'
                  ? 'REFUNDABLE'
                  : 'BALANCED'
              }
              tone={
                gstSummary.position === 'PAYABLE'
                  ? 'danger'
                  : gstSummary.position === 'REFUNDABLE'
                  ? 'success'
                  : 'neutral'
              }
            />
          </div>

          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              gstSummary.position === 'PAYABLE'
                ? 'text-rose-600 dark:text-rose-400'
                : gstSummary.position === 'REFUNDABLE'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {gstSummary.position === 'REFUNDABLE'
              ? formatInr(gstSummary.netTaxRefundable)
              : formatInr(gstSummary.netTaxPayable)}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
            {(
              [
                { label: 'Net CGST', val: gstSummary.netByHead.cgst },
                { label: 'Net SGST', val: gstSummary.netByHead.sgst },
                { label: 'Net IGST', val: gstSummary.netByHead.igst },
                { label: 'Net UTGST', val: gstSummary.netByHead.utgst },
              ] as const
            ).map((h) => (
              <div
                key={h.label}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              >
                <span className="text-[10px] text-slate-500 uppercase block">{h.label}</span>
                <span
                  className={`font-bold tabular-nums ${
                    h.val > 0
                      ? 'text-rose-500'
                      : h.val < 0
                      ? 'text-emerald-500'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {h.val < 0 ? `(${formatInr(Math.abs(h.val))})` : formatInr(h.val)}
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowReturnModal(true)}
            className="w-full py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Generate &amp; File GST Return</span>
          </button>
        </section>
      </div>

      {/* Detailed GST Ledgers Section */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setActiveLedgerTab('output')}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                activeLedgerTab === 'output'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Output Tax Ledger ({gstSummary.outputLedger.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveLedgerTab('input')}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                activeLedgerTab === 'input'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Input Tax ITC Ledger ({gstSummary.inputLedger.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveLedgerTab('filings')}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                activeLedgerTab === 'filings'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Filed Returns ({filedReturns.length})
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('invoicing', { openCreate: true })}
              className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:border-emerald-500/40 text-slate-700 dark:text-slate-200 cursor-pointer inline-flex items-center gap-1"
            >
              <Receipt className="w-3.5 h-3.5 text-emerald-500" />
              <span>Go to Invoicing</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('purchasing', { openCreate: true })}
              className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:border-emerald-500/40 text-slate-700 dark:text-slate-200 cursor-pointer inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5 text-sky-500" />
              <span>Go to Purchasing</span>
            </button>
          </div>
        </div>

        {activeLedgerTab === 'filings' ? (
          filedReturns.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                No GST Returns Filed Yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Click &quot;File GST Return&quot; above to generate a GSTR-1 &amp; GSTR-3B reconciliation summary and archive it in your filing ledger.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filedReturns.map((ret) => (
                <div key={ret.recordId} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-mono">
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">{ret.code}</span>
                      <StatusBadge status={ret.status} tone="success" />
                      <span className="text-slate-400">{formatIndianDate(ret.dateIso)}</span>
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white">{ret.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">{ret.notes}</div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-slate-500 text-[10px] uppercase">Summary Net</div>
                    <div className="font-bold text-slate-900 dark:text-white">{ret.subtitle}</div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          (() => {
            const activeRows =
              activeLedgerTab === 'output' ? gstSummary.outputLedger : gstSummary.inputLedger;
            if (activeRows.length === 0) {
              return (
                <div className="p-10 text-center space-y-3">
                  <ShieldCheck className="w-9 h-9 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {activeLedgerTab === 'output'
                      ? 'No Sales Tax Records Yet — Output Tax is ₹0.00'
                      : 'No Purchase Tax Records Yet — Input Tax (ITC) is ₹0.00'}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {activeLedgerTab === 'output'
                      ? 'Invoices, POS sales, and online orders automatically populate Output CGST, SGST, IGST, and UTGST here.'
                      : 'Vendor bills, operating expenses, and purchase orders automatically populate your eligible Input Tax Credit (ITC) here.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryDirection(activeLedgerTab);
                      setShowQuickTaxEntry(true);
                    }}
                    className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {activeLedgerTab === 'output'
                        ? 'Create First GST Invoice'
                        : 'Record First Purchase Bill'}
                    </span>
                  </button>
                </div>
              );
            }

            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 text-[10px] uppercase border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-3">Date / Doc</th>
                      <th className="p-3">Party &amp; GSTIN</th>
                      <th className="p-3">Supply Type</th>
                      <th className="p-3 text-right">Taxable</th>
                      <th className="p-3 text-right">CGST</th>
                      <th className="p-3 text-right">SGST</th>
                      <th className="p-3 text-right">IGST</th>
                      <th className="p-3 text-right">UTGST</th>
                      <th className="p-3 text-right">Total GST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {activeRows.map((row) => (
                      <tr key={row.recordId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3">
                          <div className="font-bold text-slate-900 dark:text-white">{row.code}</div>
                          <div className="text-[10px] text-slate-500">
                            {formatIndianDate(row.dateIso)} · {row.module}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="text-slate-800 dark:text-slate-200 font-sans font-medium">
                            {row.partyName}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {row.partyGstin || (row.isB2b ? 'B2B' : 'Unregistered / B2C')}
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {row.supplyType === 'inter_state'
                              ? 'IGST'
                              : row.supplyType === 'intra_ut'
                              ? 'CGST+UTGST'
                              : 'CGST+SGST'}
                          </span>
                        </td>
                        <td className="p-3 text-right text-slate-900 dark:text-white">
                          {formatInr(row.taxableAmount)}
                        </td>
                        <td className="p-3 text-right text-slate-600 dark:text-slate-300">
                          {formatInr(row.cgstAmount)}
                        </td>
                        <td className="p-3 text-right text-slate-600 dark:text-slate-300">
                          {formatInr(row.sgstAmount)}
                        </td>
                        <td className="p-3 text-right text-slate-600 dark:text-slate-300">
                          {formatInr(row.igstAmount)}
                        </td>
                        <td className="p-3 text-right text-slate-600 dark:text-slate-300">
                          {formatInr(row.utgstAmount)}
                        </td>
                        <td className="p-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                          {formatInr(row.totalTax)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()
        )}
      </section>

      <GstReturnSummaryModal
        open={showReturnModal}
        onClose={() => setShowReturnModal(false)}
        records={records}
        workspaceName={activeWorkspace.name}
        gstin={activeWorkspace.taxId || ''}
        startDateIso={startDateIso}
        endDateIso={endDateIso}
        openingItc={openingItc}
        onConfirmFileReturn={handleConfirmFileReturn}
      />
    </div>
  );
};

export default TaxationGstView;
