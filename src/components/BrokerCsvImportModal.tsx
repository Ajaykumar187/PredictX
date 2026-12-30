import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Upload,
  X,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  SlidersHorizontal,
  ClipboardPaste,
} from 'lucide-react';
import {
  parseBrokerHoldingsCsv,
  parseBrokerPastedHoldings,
  type CsvColumnMapping,
  type ParsedBrokerHolding,
} from '../utils/brokerCsvImport';
import type { MarketType } from '../types';

interface BrokerCsvImportModalProps {
  isOpen: boolean;
  existingCount: number;
  onClose: () => void;
  onConfirmImport: (rows: ParsedBrokerHolding[], mode: 'merge' | 'replace') => void;
}

const SAMPLE_BROKER_CSV = `Symbol,Exchange,Quantity,Avg Buy Price,LTP,Unrealised P&L
RELIANCE,NSE,25,2450.00,2895.50,11137.50
TCS,NSE,12,3480.25,3890.00,4917.00
HDFCBANK,NSE,40,1520.00,1685.00,6600.00
Infosys Ltd,NSE,30,1450.00,1625.00,5250.00`;

const SAMPLE_BROKER_PASTE = `RELIANCE
10 Qty • Avg ₹2,450.00
₹2,895.50
+₹4,455.00 (+18.18%)

TCS
12 Qty • Avg ₹3,480.25
₹3,890.00
+₹4,917.00 (+11.77%)

HDFCBANK 40 1520 1685`;

export const BrokerCsvImportModal: React.FC<BrokerCsvImportModalProps> = ({
  isOpen,
  existingCount,
  onClose,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputTab, setInputTab] = useState<'paste' | 'csv'>('paste');
  const [pastedText, setPastedText] = useState<string>('');
  const [clipboardNotice, setClipboardNotice] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping | null>(null);
  const [showMapper, setShowMapper] = useState(false);
  const [rows, setRows] = useState<ParsedBrokerHolding[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [skippedRows, setSkippedRows] = useState<number>(0);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>(
    existingCount > 0 ? 'merge' : 'replace'
  );
  const [rawCsvText, setRawCsvText] = useState<string>('');

  const applyParsedResult = (parsed: ReturnType<typeof parseBrokerHoldingsCsv>) => {
    setHeaders(parsed.headers);
    setMapping(parsed.mapping);
    setRows(parsed.holdings);
    setWarnings(parsed.warnings);
    setSkippedRows(parsed.skippedRows);
    if (
      parsed.headers.length > 0 &&
      (parsed.mapping.symbolCol === -1 || parsed.mapping.qtyCol === -1 || parsed.mapping.avgCol === -1)
    ) {
      setShowMapper(true);
    }
  };

  const handleParse = (
    text: string,
    label?: string,
    overrideMapping?: Partial<CsvColumnMapping>
  ) => {
    setRawCsvText(text);
    if (label) setFileName(label);
    const parsed = parseBrokerHoldingsCsv(text, overrideMapping);
    applyParsedResult(parsed);
  };

  const handlePasteTextChange = (text: string, overrideMapping?: Partial<CsvColumnMapping>) => {
    setPastedText(text);
    setClipboardNotice('');
    if (!text.trim()) {
      setRows([]);
      setHeaders([]);
      setWarnings([]);
      setSkippedRows(0);
      setShowMapper(false);
      return;
    }
    const parsed = parseBrokerPastedHoldings(text, overrideMapping);
    applyParsedResult(parsed);
  };

  const handleClipboardPaste = async () => {
    setClipboardNotice('');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          handlePasteTextChange(text);
          return;
        }
        setClipboardNotice('Clipboard is empty. Copy holdings from your broker first (Ctrl+C).');
        return;
      }
      setClipboardNotice('Click inside the box below and press Ctrl+V to paste.');
    } catch {
      setClipboardNotice('Browser blocked clipboard access — click inside the box below and press Ctrl+V.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      handleParse(text, file.name);
    };
    reader.readAsText(file);
  };

  const handleMappingChange = (field: keyof CsvColumnMapping, colIdx: number) => {
    if (!mapping) return;
    const updated: CsvColumnMapping = { ...mapping, [field]: colIdx };
    if (inputTab === 'paste' && pastedText.trim()) {
      handlePasteTextChange(pastedText, updated);
    } else if (rawCsvText) {
      handleParse(rawCsvText, undefined, updated);
    }
  };

  const updateRow = (id: string, patch: Partial<ParsedBrokerHolding>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch, needsReview: false } : r)));
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const summary = useMemo(() => {
    let invested = 0;
    let current = 0;
    let hasPnl = false;
    for (const r of rows) {
      const inv = r.quantity * r.buyPrice;
      invested += inv;
      if (r.ltp !== undefined) {
        current += r.quantity * r.ltp;
        hasPnl = true;
      } else if (r.brokerPnl !== undefined) {
        current += inv + r.brokerPnl;
        hasPnl = true;
      } else {
        current += inv;
      }
    }
    return {
      invested,
      current,
      pnl: current - invested,
      hasPnl,
    };
  }, [rows]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center p-4 pt-8 sm:pt-12 bg-slate-950/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[86vh] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 dark:text-blue-400">
              {inputTab === 'paste' ? (
                <ClipboardPaste className="w-4 h-4" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Import Broker Holdings (Copy-Paste or CSV)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Copy-paste directly from Angel One, Zerodha, Groww — or upload any broker CSV export
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setInputTab('paste')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  inputTab === 'paste'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                Copy-Paste Holdings
              </button>
              <button
                type="button"
                onClick={() => setInputTab('csv')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  inputTab === 'csv'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Upload CSV File
              </button>
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              {headers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMapper((s) => !s)}
                  className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {showMapper ? 'Hide Column Mapping' : 'Column Mapping'}
                </button>
              )}
              {inputTab === 'paste' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handlePasteTextChange(SAMPLE_BROKER_PASTE)}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Load Sample Paste
                  </button>
                  {pastedText && (
                    <button
                      type="button"
                      onClick={() => handlePasteTextChange('')}
                      className="font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleParse(SAMPLE_BROKER_CSV, 'holdings_sample.csv')}
                  className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Load Sample CSV
                </button>
              )}
            </div>
          </div>

          {inputTab === 'paste' ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 dark:border-blue-800/60 bg-blue-50/60 dark:bg-blue-950/20 px-3.5 py-2.5 text-xs">
                <span className="text-slate-700 dark:text-slate-300">
                  <b>Angel One / Broker se copy karein:</b> Holdings select karke <b>Ctrl+C</b> dabaye aur neeche <b>Ctrl+V</b> paste karein (ya har line me <code>SYMBOL QTY AVG_PRICE</code> likhein).
                </span>
                <button
                  type="button"
                  onClick={handleClipboardPaste}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Paste from Clipboard
                </button>
              </div>

              {clipboardNotice && (
                <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                  {clipboardNotice}
                </p>
              )}

              <textarea
                value={pastedText}
                onChange={(e) => handlePasteTextChange(e.target.value)}
                rows={6}
                placeholder={`Yahan Ctrl+V karke paste karein...\n\nExample 1 (Angel One web copy):\nRELIANCE\n10 Qty • Avg ₹2,450.00\n₹2,895.50\n\nExample 2 (Quick format):\nRELIANCE 10 2450\nTCS 12 3480.25`}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
            </div>
          ) : (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-2xl p-6 text-center cursor-pointer bg-slate-50/70 dark:bg-slate-800/30 transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <Upload className="w-6 h-6 text-blue-600 dark:text-blue-400 mx-auto mb-2" />
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {fileName ? `Loaded: ${fileName}` : 'Click to upload holdings CSV from any broker'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Supports CSV exports from any broker — auto-detects Symbol / Stock Name, Qty, Avg Buy Price, LTP &amp; P&amp;L
              </p>
            </div>
          )}

          {showMapper && headers.length > 0 && mapping && (
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 space-y-2.5">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                CSV Column Mapping (adjust if your broker uses custom headers)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                {(
                  [
                    ['symbolCol', 'Symbol / Stock *'],
                    ['qtyCol', 'Quantity *'],
                    ['avgCol', 'Avg Buy Price *'],
                    ['exchangeCol', 'Exchange / Market'],
                    ['ltpCol', 'LTP / Close Price'],
                    ['pnlCol', 'Unrealised P&L'],
                  ] as Array<[keyof CsvColumnMapping, string]>
                ).map(([field, label]) => (
                  <label key={field} className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {label}
                    </span>
                    <select
                      value={mapping[field]}
                      onChange={(e) => handleMappingChange(field, Number(e.target.value))}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                    >
                      <option value={-1}>— Not mapped —</option>
                      {headers.map((h, idx) => (
                        <option key={`${h}-${idx}`} value={idx}>
                          {h || `Column ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 space-y-1">
              {warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  <span className="font-bold">Parsed {rows.length} holding(s)</span>
                  {skippedRows > 0 && (
                    <span className="text-slate-400">({skippedRows} skipped)</span>
                  )}
                </div>

                <div className="flex items-center gap-4 font-mono tabular-nums">
                  <span>
                    Invested: <b>₹{Math.round(summary.invested).toLocaleString('en-IN')}</b>
                  </span>
                  {summary.hasPnl && (
                    <span
                      className={
                        summary.pnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                          : 'text-rose-600 dark:text-rose-400 font-bold'
                      }
                    >
                      Imported P&amp;L: {summary.pnl >= 0 ? '+' : '-'}₹
                      {Math.abs(Math.round(summary.pnl)).toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto max-h-64">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-bold uppercase text-slate-500 sticky top-0">
                    <tr>
                      <th className="py-2 px-2.5">Symbol</th>
                      <th className="py-2 px-2.5">Market</th>
                      <th className="py-2 px-2.5">Raw Name</th>
                      <th className="py-2 px-2.5 text-right">Qty</th>
                      <th className="py-2 px-2.5 text-right">Avg Buy ₹</th>
                      <th className="py-2 px-2.5 text-right">LTP / P&amp;L</th>
                      <th className="py-2 px-2 text-center">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            value={r.symbol}
                            onChange={(e) => updateRow(r.id, { symbol: e.target.value.toUpperCase() })}
                            className={`w-28 px-2 py-1 rounded border text-xs font-bold font-mono uppercase bg-white dark:bg-slate-900 ${
                              r.needsReview
                                ? 'border-amber-400 text-amber-700 dark:text-amber-300'
                                : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <select
                            value={r.market}
                            onChange={(e) => updateRow(r.id, { market: e.target.value as MarketType })}
                            className="px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                          >
                            <option value="NSE">NSE</option>
                            <option value="BSE">BSE</option>
                            <option value="US">US</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400 max-w-[160px] truncate">
                          {r.rawName}
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            min="0.0001"
                            step="any"
                            value={r.quantity}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val) && val > 0) updateRow(r.id, { quantity: val });
                            }}
                            className="w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-mono tabular-nums font-bold text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={r.buyPrice}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val) && val > 0) updateRow(r.id, { buyPrice: val });
                            }}
                            className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-mono tabular-nums text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                          {r.ltp !== undefined ? `₹${r.ltp.toLocaleString('en-IN')}` : 'Live Sync'}
                          {r.brokerPnl !== undefined && (
                            <span
                              className={`block text-[10px] font-bold ${
                                r.brokerPnl >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {r.brokerPnl >= 0 ? '+' : ''}₹{r.brokerPnl.toLocaleString('en-IN')}
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(r.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remove holding from import"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {existingCount > 0 && (
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Import mode:</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                      className="accent-blue-600"
                    />
                    <span>Merge with existing ({existingCount}) holdings (averages duplicates)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                      className="accent-blue-600"
                    />
                    <span>Replace current portfolio</span>
                  </label>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/70 dark:bg-slate-900/70">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() => onConfirmImport(rows, existingCount > 0 ? importMode : 'replace')}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            Import {rows.length > 0 ? `${rows.length} Holdings` : 'Holdings'}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
