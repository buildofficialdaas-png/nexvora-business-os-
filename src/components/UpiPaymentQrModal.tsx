/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Check, Copy, QrCode, X } from 'lucide-react';
import { formatInr } from '../lib/indiaBusiness';
import type { WorkspaceRecord } from '../types/domain';

interface UpiPaymentQrModalProps {
  open: boolean;
  onClose: () => void;
  record: WorkspaceRecord | null;
  upiVpa: string;
  payeeName: string;
  onPaymentSettled?: (record: WorkspaceRecord) => void;
}

export const UpiPaymentQrModal: React.FC<UpiPaymentQrModalProps> = ({
  open,
  onClose,
  record,
  upiVpa,
  payeeName,
  onPaymentSettled,
}) => {
  const [copied, setCopied] = useState(false);

  if (!open || !record) return null;

  const cleanVpa = (upiVpa || 'merchant@upi').trim();
  const cleanName = (payeeName || 'Business Owner').trim();
  const amount = record.balance || record.amount || 0;
  const note = `Payment for ${record.code}`;

  // Standard NPCI UPI Intent URI format
  const upiUri = `upi://pay?pa=${encodeURIComponent(cleanVpa)}&pn=${encodeURIComponent(cleanName)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;

  // Quick QR Code Image API (using public QR rendering service)
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(upiUri)}`;

  const handleCopyUri = () => {
    navigator.clipboard.writeText(upiUri);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full p-6 space-y-6 shadow-2xl relative text-white">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1 rounded-lg text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center space-y-1">
          <div className="inline-flex p-3 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 mb-1">
            <QrCode className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold">Instant UPI QR Payment</h3>
          <p className="text-xs text-slate-400 font-mono">
            Scan with Google Pay, PhonePe, Paytm or BHIM
          </p>
        </div>

        {/* QR Code Container */}
        <div className="flex flex-col items-center justify-center p-4 bg-white rounded-xl border-2 border-emerald-500/50 shadow-inner space-y-2">
          <img
            src={qrImageUrl}
            alt="UPI Payment QR Code"
            className="w-48 h-48 object-contain"
          />
          <div className="text-center">
            <span className="text-xs font-bold text-slate-900 font-mono block">
              {formatInr(amount)}
            </span>
            <span className="text-[10px] text-slate-600 block">
              Payee: {cleanName} ({cleanVpa})
            </span>
          </div>
        </div>

        {/* Details & Copy Link */}
        <div className="space-y-2 text-xs font-mono bg-slate-950 p-3 rounded-lg border border-slate-800">
          <div className="flex justify-between">
            <span className="text-slate-400">Invoice Ref:</span>
            <span className="text-white font-bold">{record.code}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Customer:</span>
            <span className="text-white">{record.partyName || 'Walk-In Customer'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">UPI VPA:</span>
            <span className="text-emerald-400 font-bold">{cleanVpa}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCopyUri}
            className="flex-1 py-2.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied UPI Link' : 'Copy UPI Link'}</span>
          </button>

          {onPaymentSettled && (
            <button
              type="button"
              onClick={() => {
                onPaymentSettled(record);
                onClose();
              }}
              className="flex-1 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-sm"
            >
              <Check className="w-4 h-4" />
              <span>Mark Settled</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
