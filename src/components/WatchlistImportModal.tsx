import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Upload,
  X,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  ClipboardPaste,
} from 'lucide-react';
import type { MarketType } from '../types';
import {
  parseWatchlistInput,
  type ParsedWatchlistItem,
} from '../utils/watchlistImportExport';

interface WatchlistImportModalProps {
  isOpen: boolean;
  listName?: string;
  existingCount: number;
  onClose: () => void;
  onConfirmImport: (items: ParsedWatchlistItem[], mode: 'merge' | 'replace') => void;
}

const SAMPLE_WATCHLIST_PASTE = `RELIANCE, TCS, INFY, HDFCBANK
NASDAQ:NVDA
NASDAQ:AAPL
NIFTY
Tata Motors`;

const SAMPLE_WATCHLIST_CSV = `Symbol,Market
RELIANCE,NSE
TCS,NSE
HDFCBANK,NSE
INFY,NSE
NVDA,US
NIFTY,INDEX`;

export const WatchlistImportModal: React.FC<WatchlistImportModalProps> = ({
  isOpen,
  listName = 'My Watchlist',
  existingCount,
  onClose,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputTab, setInputTab] = useState<'paste' | 'csv'>('paste');
  const [pastedText, setPastedText] = useState('');
  const [clipboardNotice, setClipboardNotice] = useState('');
  const [fileName, setFileName] = useState('');
  const [items, setItems] = useState<ParsedWatchlistItem[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>(
    existingCount > 0 ? 'merge' : 'replace'
  );

  const runParse = (text: string, label?: string) => {
    if (label !== undefined) setFileName(label);
    if (!text.trim()) {
      setItems([]);
      setWarnings([]);
      return;
    }
    const res = parseWatchlistInput(text);
    setItems(res.items);
    setWarnings(res.warnings);
  };

  const handlePasteChange = (text: string) => {
    setPastedText(text);
    setClipboardNotice('');
    runParse(text);
  };

  const handleClipboardPaste = async () => {
    setClipboardNotice('');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          handlePasteChange(text);
          return;
        }
        setClipboardNotice('Clipboard is empty. Copy symbols first (Ctrl+C).');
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
      runParse(text, file.name);
    };
    reader.readAsText(file);
  };

  const updateItem = (id: string, patch: Partial<ParsedWatchlistItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch, needsReview: false } : it)));
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center p-4 pt-8 sm:pt-12 bg-slate-950/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[86vh] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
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
                Import Watchlist ({listName})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Paste symbols from Angel One, TradingView, Excel — or upload a Watchlist CSV/TXT file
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
                Copy-Paste Symbols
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
                Upload CSV / TXT
              </button>
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              {inputTab === 'paste' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handlePasteChange(SAMPLE_WATCHLIST_PASTE)}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Load Sample Paste
                  </button>
                  {pastedText && (
                    <button
                      type="button"
                      onClick={() => handlePasteChange('')}
                      className="font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => runParse(SAMPLE_WATCHLIST_CSV, 'watchlist_sample.csv')}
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
                  <b>Copy-Paste karein:</b> Koi bhi stock list paste karein — comma-separated (<code>RELIANCE, TCS, INFY</code>), line-by-line, ya Angel One / TradingView list.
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
                onChange={(e) => handlePasteChange(e.target.value)}
                rows={5}
                placeholder={`Yahan Ctrl+V karke paste karein...\n\nRELIANCE, TCS, INFY, HDFCBANK\nNASDAQ:NVDA\nTata Motors`}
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
                accept=".csv,.txt,text/csv,text/plain"
                onChange={handleFileChange}
                className="hidden"
              />
              <Upload className="w-6 h-6 text-blue-600 dark:text-blue-400 mx-auto mb-2" />
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {fileName ? `Loaded: ${fileName}` : 'Click to upload Watchlist CSV or TXT file'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Supports PredictX Watchlist CSV exports, TradingView exports, or plain ticker lists
              </p>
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

          {items.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span className="font-bold">Ready to import {items.length} symbol(s)</span>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto max-h-60">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-bold uppercase text-slate-500 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Symbol</th>
                      <th className="py-2 px-3">Market</th>
                      <th className="py-2 px-3">Source</th>
                      <th className="py-2 px-2 text-center">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-1.5 px-3">
                          <input
                            type="text"
                            value={it.symbol}
                            onChange={(e) =>
                              updateItem(it.id, { symbol: e.target.value.toUpperCase() })
                            }
                            className={`w-32 px-2 py-1 rounded border text-xs font-bold font-mono uppercase bg-white dark:bg-slate-900 ${
                              it.needsReview
                                ? 'border-amber-400 text-amber-700 dark:text-amber-300'
                                : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-3">
                          <select
                            value={it.market}
                            onChange={(e) =>
                              updateItem(it.id, { market: e.target.value as MarketType })
                            }
                            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                          >
                            <option value="NSE">NSE</option>
                            <option value="BSE">BSE</option>
                            <option value="US">US</option>
                            <option value="INDEX">INDEX</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400 max-w-[200px] truncate">
                          {it.rawName}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeItem(it.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remove symbol from import"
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
                      name="wlImportMode"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                      className="accent-blue-600"
                    />
                    <span>Merge with existing ({existingCount}) symbols (skips duplicates)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="wlImportMode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                      className="accent-blue-600"
                    />
                    <span>Replace current watchlist</span>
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
            disabled={items.length === 0}
            onClick={() => onConfirmImport(items, existingCount > 0 ? importMode : 'replace')}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            Import {items.length > 0 ? `${items.length} Symbol(s)` : 'Watchlist'}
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
