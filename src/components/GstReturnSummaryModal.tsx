/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Receipt, ShieldCheck, X } from 'lucide-react';
import {
  computeWorkspaceGstSummary,
  formatInr,
  validateGstin,
  type WorkspaceGstSummary,
} from '../lib/indiaBusiness';
import type { WorkspaceRecord } from '../types/domain';

interface GstReturnSummaryModalProps {
  open: boolean;
  onClose: () => void;
  records: WorkspaceRecord[];
  workspaceName: string;
  gstin: string;
  startDateIso?: string;
  endDateIso?: string;
  openingItc?: { cgst?: number; sgst?: number; igst?: number; utgst?: number };
  onConfirmFileReturn?: (summary: WorkspaceGstSummary) => Promise<void> | void;
}

export const GstReturnSummaryModal: React.FC<GstReturnSummaryModalProps> = ({
  open,
  onClose,
  records,
  workspaceName,
  gstin,
  startDateIso,
  endDateIso,
  openingItc,
  onConfirmFileReturn,
}) => {
  const [filingBusy, setFilingBusy] = useState(false);

  const cleanGstin = (gstin || '').trim().toUpperCase();
  const gstinMeta = validateGstin(cleanGstin);

  // Compute GSTR-1 & GSTR-3B Summaries (always called unconditionally to obey Rules of Hooks)
  const gstSummary = useMemo(
    () =>
      computeWorkspaceGstSummary(records, cleanGstin || '27', {
        startDateIso,
        endDateIso,
        openingItc,
      }),
    [records, cleanGstin, startDateIso, endDateIso, openingItc]
  );

  if (!open) return null;

  const handleExportGstr1Csv = () => {
    const headers = [
      'Direction',
      'DocumentNumber',
      'Date',
      'PartyName',
      'PartyGSTIN',
      'SupplyType',
      'TaxableValue',
      'CGST',
      'SGST',
      'IGST',
      'UTGST',
      'TotalGST',
      'Status',
    ];

    const allLines = [
      ...gstSummary.outputLedger.map((item) => ({ dir: 'OUTPUT_SALES', ...item })),
      ...gstSummary.inputLedger.map((item) => ({ dir: 'INPUT_PURCHASE_ITC', ...item })),
    ];

    const rows = allLines.map((r) =>
      [
        `"${r.dir}"`,
        `"${String(r.code || '').replace(/"/g, '""')}"`,
        `"${String(r.dateIso || '').replace(/"/g, '""')}"`,
        `"${String(r.partyName || '').replace(/"/g, '""')}"`,
        `"${String(r.partyGstin || 'Unregistered / B2C').replace(/"/g, '""')}"`,
        `"${r.supplyType}"`,
        r.taxableAmount,
        r.cgstAmount,
        r.sgstAmount,
        r.igstAmount,
        r.utgstAmount,
        r.totalTax,
        `"${String(r.status || '').replace(/"/g, '""')}"`,
      ].join(',')
    );

    const csvText = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `GSTR_Summary_${cleanGstin || 'WORKSPACE'}_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleConfirmFiling = async () => {
    if (!onConfirmFileReturn) return;
    setFilingBusy(true);
    try {
      await onConfirmFileReturn(gstSummary);
      onClose();
    } finally {
      setFilingBusy(false);
    }
  };

  const totalEffectiveInput = gstSummary.inputTax.totalTax + gstSummary.openingItc.total;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-2xl relative text-white max-h-[90vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close GST Return Summary"
          className="absolute top-4 right-4 p-1 rounded-lg text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
            <Receipt className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white uppercase tracking-wider flex items-center gap-2 flex-wrap">
              <span>GSTR-1 &amp; GSTR-3B Return Summary</span>
              <span className="px-2 py-0.5 text-[10px] font-mono bg-emerald-500/20 text-emerald-300 rounded border border-emerald-500/40">
                Indian Statutory Format
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 font-mono">
              {workspaceName} · GSTIN:{' '}
              <span className="text-emerald-400 font-bold">
                {cleanGstin || 'Unregistered / Not Set'}
              </span>{' '}
              ({gstinMeta.stateName || gstSummary.supplierStateName})
            </p>
          </div>
        </div>

        {/* GSTR-1 Outward Supplies Overview */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>1. GSTR-1 Output Tax (Sales Breakdown)</span>
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
            <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1 overflow-hidden">
              <span className="text-[10px] text-slate-400 uppercase block truncate">
                B2B Registered Supplies ({gstSummary.b2bCount})
              </span>
              <span className="text-emerald-400 font-bold text-base block truncate">
                {formatInr(gstSummary.b2bTaxable)}
              </span>
              <span className="text-[11px] text-slate-300 block truncate">
                Output GST: {formatInr(gstSummary.b2bTax)}
              </span>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1 overflow-hidden">
              <span className="text-[10px] text-slate-400 uppercase block truncate">
                B2C / POS Retail Supplies ({gstSummary.b2cCount})
              </span>
              <span className="text-emerald-400 font-bold text-base block truncate">
                {formatInr(gstSummary.b2cTaxable)}
              </span>
              <span className="text-[11px] text-slate-300 block truncate">
                Output GST: {formatInr(gstSummary.b2cTax)}
              </span>
            </div>
          </div>
        </div>

        {/* Tax-Head Matrix */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>2. GSTR-3B Head-Wise Input ITC vs Output Liability</span>
          </h4>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-900 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Tax Head</th>
                  <th className="p-2.5 text-right">Output Tax</th>
                  <th className="p-2.5 text-right">Input ITC</th>
                  <th className="p-2.5 text-right">Net Position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 tabular-nums">
                <tr>
                  <td className="p-2.5 text-slate-200 font-semibold">CGST</td>
                  <td className="p-2.5 text-right text-amber-300">{formatInr(gstSummary.outputTax.cgst)}</td>
                  <td className="p-2.5 text-right text-emerald-300">
                    {formatInr(gstSummary.inputTax.cgst + gstSummary.openingItc.cgst)}
                  </td>
                  <td className={`p-2.5 text-right font-semibold ${gstSummary.netByHead.cgst > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {formatInr(Math.abs(gstSummary.netByHead.cgst))} {gstSummary.netByHead.cgst > 0 ? 'Payable' : gstSummary.netByHead.cgst < 0 ? 'Credit' : ''}
                  </td>
                </tr>
                <tr>
                  <td className="p-2.5 text-slate-200 font-semibold">SGST</td>
                  <td className="p-2.5 text-right text-amber-300">{formatInr(gstSummary.outputTax.sgst)}</td>
                  <td className="p-2.5 text-right text-emerald-300">
                    {formatInr(gstSummary.inputTax.sgst + gstSummary.openingItc.sgst)}
                  </td>
                  <td className={`p-2.5 text-right font-semibold ${gstSummary.netByHead.sgst > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {formatInr(Math.abs(gstSummary.netByHead.sgst))} {gstSummary.netByHead.sgst > 0 ? 'Payable' : gstSummary.netByHead.sgst < 0 ? 'Credit' : ''}
                  </td>
                </tr>
                <tr>
                  <td className="p-2.5 text-slate-200 font-semibold">IGST</td>
                  <td className="p-2.5 text-right text-amber-300">{formatInr(gstSummary.outputTax.igst)}</td>
                  <td className="p-2.5 text-right text-emerald-300">
                    {formatInr(gstSummary.inputTax.igst + gstSummary.openingItc.igst)}
                  </td>
                  <td className={`p-2.5 text-right font-semibold ${gstSummary.netByHead.igst > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {formatInr(Math.abs(gstSummary.netByHead.igst))} {gstSummary.netByHead.igst > 0 ? 'Payable' : gstSummary.netByHead.igst < 0 ? 'Credit' : ''}
                  </td>
                </tr>
                <tr>
                  <td className="p-2.5 text-slate-200 font-semibold">UTGST</td>
                  <td className="p-2.5 text-right text-amber-300">{formatInr(gstSummary.outputTax.utgst)}</td>
                  <td className="p-2.5 text-right text-emerald-300">
                    {formatInr(gstSummary.inputTax.utgst + gstSummary.openingItc.utgst)}
                  </td>
                  <td className={`p-2.5 text-right font-semibold ${gstSummary.netByHead.utgst > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {formatInr(Math.abs(gstSummary.netByHead.utgst))} {gstSummary.netByHead.utgst > 0 ? 'Payable' : gstSummary.netByHead.utgst < 0 ? 'Credit' : ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs text-center">
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
              <span className="text-[10px] text-slate-400 uppercase block mb-0.5 truncate">Total Output Tax</span>
              <span className="text-amber-400 font-bold text-sm truncate block">
                {formatInr(gstSummary.outputTax.totalTax)}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
              <span className="text-[10px] text-slate-400 uppercase block mb-0.5 truncate">Total Input ITC</span>
              <span className="text-emerald-400 font-bold text-sm truncate block">
                {formatInr(totalEffectiveInput)}
              </span>
            </div>
            <div className={`p-3 rounded-lg bg-slate-950 border overflow-hidden ${
              gstSummary.position === 'PAYABLE'
                ? 'border-rose-500/40'
                : 'border-emerald-500/40'
            }`}>
              <span className="text-[10px] text-slate-400 uppercase block mb-0.5 truncate">
                {gstSummary.position === 'REFUNDABLE' ? 'Net ITC Refundable' : 'Net Cash Payable'}
              </span>
              <span
                className={`font-bold text-sm truncate block ${
                  gstSummary.position === 'PAYABLE' ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {gstSummary.position === 'REFUNDABLE'
                  ? formatInr(gstSummary.netTaxRefundable)
                  : formatInr(gstSummary.netTaxPayable)}
              </span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800">
          <span className="text-[11px] text-slate-400 font-mono">
            {gstSummary.outputTax.recordCount} Sales · {gstSummary.inputTax.recordCount} Purchase Bills
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportGstr1Csv}
              className="px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Export GSTR CSV</span>
            </button>
            {onConfirmFileReturn && (
              <button
                type="button"
                disabled={filingBusy}
                onClick={() => void handleConfirmFiling()}
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{filingBusy ? 'Recording Filing...' : 'Save Return Filing Log'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
