import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Upload,
  X,
} from 'lucide-react';
import { getPlanEntitlements } from '../config/subscriptionPlans';
import { useTenant } from '../context/TenantContext';
import {
  commitCsvImport,
  generateSampleCsvTemplate,
  validateCsvImport,
  type CsvImportAnalysis,
} from '../services/csvDataService';

interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  defaultModule?: 'customer' | 'product' | 'vendor';
  onSuccess?: () => void;
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  onClose,
  defaultModule = 'customer',
  onSuccess,
}) => {
  const { activeWorkspace, records, securityContext, notify, notifyError } = useTenant();

  const [selectedModule, setSelectedModule] = useState<'customer' | 'product' | 'vendor'>(defaultModule);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [analysis, setAnalysis] = useState<CsvImportAnalysis | null>(null);
  const [importing, setImporting] = useState(false);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open || !securityContext) return null;

  const entitlements = getPlanEntitlements(
    activeWorkspace?.planId || 'trial_20',
    activeWorkspace?.subscriptionStatus
  );
  const existingProductCount = records.filter((r) => r.module === 'product').length;
  const maxProducts = entitlements.maxInventoryItems;
  const hasFiniteSkuLimit = selectedModule === 'product' && Number.isFinite(maxProducts);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.csv') && file.type !== 'text/csv') {
      notifyError(new Error('Please select a valid CSV file (.csv format).'));
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      notifyError(new Error('File size exceeds the 2MB limit.'));
      return;
    }

    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = String(event.target?.result || '');
      setCsvText(content);
      try {
        const result = validateCsvImport(content, selectedModule, records);
        setAnalysis(result);
      } catch (err) {
        notifyError(err);
        setAnalysis(null);
      }
    };
    reader.readAsText(file);
  };

  const handleModuleChange = (mod: 'customer' | 'product' | 'vendor') => {
    setSelectedModule(mod);
    if (csvText) {
      try {
        const result = validateCsvImport(csvText, mod, records);
        setAnalysis(result);
      } catch {
        setAnalysis(null);
      }
    }
  };

  const handleDownloadSample = () => {
    const sample = generateSampleCsvTemplate(selectedModule);
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexvora_sample_${selectedModule}_import.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCommit = async () => {
    if (!analysis || analysis.validRows.length === 0) return;
    setImporting(true);
    try {
      const rows = includeDuplicates
        ? analysis.validRows
        : analysis.validRows.filter((r) => !r.isDuplicate);

      if (rows.length === 0) {
        throw new Error('All valid rows are duplicates and duplicate inclusion is unchecked.');
      }

      const res = await commitCsvImport(securityContext, selectedModule, rows);
      notify('info', 'CSV Import Completed', `Successfully imported ${res.importedCount} ${selectedModule} records.`);
      onClose();
      onSuccess?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setImporting(false);
    }
  };

  const rowsToImportCount = analysis
    ? includeDuplicates
      ? analysis.validRows.length
      : analysis.validRows.filter((r) => !r.isDuplicate).length
    : 0;
  const exceedsSkuLimit =
    hasFiniteSkuLimit && existingProductCount + rowsToImportCount > maxProducts;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="max-w-3xl w-full bg-[#0c1220] border border-slate-700 rounded-xl p-6 space-y-5 shadow-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-semibold text-white">Import Business Records via CSV</h3>
              <p className="text-xs text-slate-400">Validated against tenant isolation, field schemas, and formula injection.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto flex-1 pr-1">
          {/* Target Module Selector */}
          <div className="flex items-center justify-between gap-3 bg-slate-950 p-3 rounded-lg border border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 font-medium">Target Entity:</span>
              {(['customer', 'product', 'vendor'] as const).map((mod) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => handleModuleChange(mod)}
                  className={`px-3 py-1 text-xs rounded font-medium transition-colors cursor-pointer capitalize ${
                    selectedModule === mod
                      ? 'bg-emerald-500 text-slate-950 font-semibold'
                      : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {mod}s
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleDownloadSample}
              className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer font-mono"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Template</span>
            </button>
          </div>

          {/* File Upload Drop Zone */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-700 hover:border-emerald-500/60 bg-slate-950/40 rounded-lg p-5 text-center cursor-pointer transition-colors space-y-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <Upload className="w-6 h-6 text-emerald-400 mx-auto" />
            <div className="text-xs text-slate-200">
              {fileName ? (
                <span className="font-mono text-emerald-300">{fileName}</span>
              ) : (
                <span>Click to browse and upload <strong className="text-white">.csv</strong> file (max 2MB, 500 rows)</span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              Columns supported: Name/Title, Email, Phone/Description, Price/Amount, Stock/Quantity
            </div>
          </div>

          {/* Analysis & Validation Summary */}
          {analysis && (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-2 text-xs font-mono">
                <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                  <div className="text-slate-500">Total Rows</div>
                  <div className="text-base font-semibold text-white">{analysis.totalRows}</div>
                </div>
                <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                  <div className="text-slate-500">Valid</div>
                  <div className="text-base font-semibold text-emerald-400">{analysis.validRows.length}</div>
                </div>
                <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                  <div className="text-slate-500">Errors</div>
                  <div className="text-base font-semibold text-rose-400">{analysis.invalidRows.length}</div>
                </div>
                <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                  <div className="text-slate-500">Duplicates</div>
                  <div className="text-base font-semibold text-amber-400">{analysis.duplicateCount}</div>
                </div>
              </div>

              {analysis.duplicateCount > 0 && (
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer p-2 rounded bg-amber-950/20 border border-amber-500/30">
                  <input
                    type="checkbox"
                    checked={includeDuplicates}
                    onChange={(e) => setIncludeDuplicates(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>
                    Include duplicate records ({analysis.duplicateCount} rows already exist or repeated in CSV)
                  </span>
                </label>
              )}

              {/* Invalid Rows Errors Warning */}
              {analysis.invalidRows.length > 0 && (
                <div className="p-3 bg-rose-950/20 border border-rose-500/40 rounded-lg space-y-1 text-xs">
                  <div className="font-semibold text-rose-300 flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4" />
                    <span>{analysis.invalidRows.length} row(s) failed validation and will be skipped:</span>
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[11px] text-rose-200/90 pt-1">
                    {analysis.invalidRows.map((inv) => (
                      <div key={inv.rowNumber}>
                        Row {inv.rowNumber}: {inv.errors.join('; ')}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Preview Table of Valid Rows */}
              <div>
                <div className="text-xs font-semibold text-slate-300 mb-2">
                  Preview Valid Records ({analysis.validRows.length})
                </div>
                <div className="border border-slate-800 rounded-lg overflow-hidden max-h-48 text-xs">
                  <table className="w-full text-left border-collapse table-fixed">
                    <thead className="bg-slate-950 text-slate-400 font-mono sticky top-0 border-b border-slate-800">
                      <tr>
                        <th className="p-2 w-[50px]">Row</th>
                        <th className="p-2 w-auto">Title / Name</th>
                        <th className="p-2 w-[100px]">Category</th>
                        <th className="p-2 w-[90px]">Amount</th>
                        <th className="p-2 w-[60px]">Qty</th>
                        <th className="p-2 w-[80px]">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono">
                      {analysis.validRows.slice(0, 50).map((r) => (
                        <tr key={r.rowNumber} className="hover:bg-slate-900/40">
                          <td className="p-2 text-slate-500 truncate">{r.rowNumber}</td>
                          <td className="p-2 text-white font-medium truncate">{r.title}</td>
                          <td className="p-2 text-slate-300 truncate">{r.category}</td>
                          <td className="p-2 text-emerald-400 truncate">₹{r.amount}</td>
                          <td className="p-2 text-slate-300 truncate">{r.quantity}</td>
                          <td className="p-2 truncate">
                            {r.isDuplicate ? (
                              <span className="text-amber-400 text-[10px]">Dup</span>
                            ) : (
                              <span className="text-emerald-400 text-[10px]">Valid</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
          {hasFiniteSkuLimit && (
            <div className="p-2.5 rounded-lg border border-amber-500/35 bg-amber-950/20 text-[11px] text-amber-200 flex items-center justify-between gap-2">
              <span>
                Starter SKU Allowance: <strong>{existingProductCount} / {maxProducts}</strong> used ({Math.max(0, maxProducts - existingProductCount)} remaining).
              </span>
              {exceedsSkuLimit && (
                <span className="font-semibold text-rose-300">
                  Import exceeds Starter 500-item limit — upgrade to Growth for Unlimited SKUs.
                </span>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 pt-3 shrink-0">
          <span className="text-[11px] text-slate-400 font-mono">
            {analysis ? `${rowsToImportCount} record(s) ready to commit` : 'Awaiting CSV upload'}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || !analysis || rowsToImportCount === 0 || exceedsSkuLimit}
              onClick={handleCommit}
              className="px-4 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {importing ? 'Importing...' : `Commit Import (${rowsToImportCount})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
