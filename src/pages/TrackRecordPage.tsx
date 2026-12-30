import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Award, CheckCircle2, Database, Download, Loader2, RefreshCw, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { AnalysisResult, MarketType } from '../types';
import {
  LoggedPrediction,
  PREDICTIONS_UPDATED_EVENT,
  clearPredictionLog,
  getPredictionLog,
  liveStats,
  resolveDuePredictions,
  syncPredictionsFromServer,
  walkForwardBacktest,
} from '../utils/accuracy';
import { storage } from '../utils/storage';
import { fetchBatchQuotes, type BatchQuote } from '../utils/stockApi';
import {
  computeOptionPaperMetrics,
  deriveClosedEquityTrades,
  deriveClosedOptionTrades,
  deriveOpenEquityTimestamps,
  deriveOpenOptionTimestamps,
  getOrders,
  subscribeOrders,
} from '../utils/paperTrades';
import {
  buildTradesForAccuracy,
  evaluateTradeAccuracy,
  getTradeForecasts,
  subscribeTradeForecasts,
} from '../utils/tradeAccuracy';
import { TradeAccuracyPanel } from '../components/TradeAccuracyPanel';

interface TrackRecordPageProps {
  currentAnalysis?: AnalysisResult | null;
  theme?: 'Light' | 'Dark';
  onSelectStock?: (symbol: string, market: MarketType) => void;
}

const card = 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm';
const fmtPct = (v: number | null, d = 1) => (v === null ? '—' : `${v.toFixed(d)}%`);
const fmtSignedPct = (v: number | null, d = 2) =>
  v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(d)}%`;

const Stat: React.FC<{ label: string; value: string; note?: string; tone?: 'emerald' | 'rose' | 'neutral' }> = ({
  label,
  value,
  note,
  tone = 'neutral',
}) => {
  const valTone =
    tone === 'emerald'
      ? 'text-emerald-600 dark:text-emerald-400'
      : tone === 'rose'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-slate-900 dark:text-white';
  return (
    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800">
      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`text-2xl font-black mt-0.5 tabular-nums ${valTone}`}>{value}</div>
      {note && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{note}</div>}
    </div>
  );
};

export const TrackRecordPage: React.FC<TrackRecordPageProps> = ({ currentAnalysis, onSelectStock }) => {
  const [log, setLog] = useState<LoggedPrediction[]>(() => getPredictionLog());
  const [resolving, setResolving] = useState(false);
  const [dbMode, setDbMode] = useState<'supabase' | 'local-server' | 'local-only'>('local-only');
  const [paperAcc, setPaperAcc] = useState(() => storage.getPaperAccount());
  const [optOrders, setOptOrders] = useState(() => getOrders());
  const [tradeForecasts, setTradeForecasts] = useState(() => getTradeForecasts());
  const [openQuotes, setOpenQuotes] = useState<Record<string, BatchQuote>>({});

  useEffect(() => {
    const unsubOrders = subscribeOrders(() => setOptOrders(getOrders()));
    const unsubForecasts = subscribeTradeForecasts(() => setTradeForecasts(getTradeForecasts()));
    const onPreds = () => setLog(getPredictionLog());
    const onFocus = () => setPaperAcc(storage.getPaperAccount());
    window.addEventListener(PREDICTIONS_UPDATED_EVENT, onPreds);
    window.addEventListener('focus', onFocus);
    return () => {
      unsubOrders();
      unsubForecasts();
      window.removeEventListener(PREDICTIONS_UPDATED_EVENT, onPreds);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    const syms = Object.keys(paperAcc.positions);
    if (!syms.length) return;
    let alive = true;
    fetchBatchQuotes(syms.map((s) => ({ symbol: s, market: paperAcc.positions[s].market || 'NSE' })))
      .then((res) => {
        if (!alive) return;
        const m: Record<string, BatchQuote> = {};
        res.forEach((q) => {
          if (q.price > 0) m[q.symbol.toUpperCase()] = q;
        });
        setOpenQuotes(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [paperAcc.positions]);

  const refreshAndVerify = useCallback(async () => {
    setResolving(true);
    try {
      const synced = await syncPredictionsFromServer();
      setDbMode(synced.storageMode);
      setLog(synced.records);
      await resolveDuePredictions();
      setLog(getPredictionLog());
    } finally {
      setResolving(false);
    }
  }, []);

  useEffect(() => {
    void refreshAndVerify();
  }, [refreshAndVerify]);

  const tradeAccuracyRecords = useMemo(() => {
    const nowMs = Date.now();
    const eqTimestamps = deriveOpenEquityTimestamps(paperAcc.history);
    const optTimestamps = deriveOpenOptionTimestamps(optOrders);
    const optMetrics = computeOptionPaperMetrics(optOrders);

    const openEq = Object.keys(paperAcc.positions).map((sym) => {
      const p = paperAcc.positions[sym];
      const livePx =
        currentAnalysis && currentAnalysis.displaySymbol.toUpperCase() === sym.toUpperCase()
          ? currentAnalysis.latestPrice
          : openQuotes[sym.toUpperCase()]?.price ?? null;
      const pnl = livePx !== null ? (livePx - p.avgPrice) * p.quantity : 0;
      const pnlPct = livePx !== null && p.avgPrice > 0 ? ((livePx - p.avgPrice) / p.avgPrice) * 100 : 0;
      const openedAt = eqTimestamps[sym] || new Date(nowMs).toISOString();
      return {
        id: `eq-open-${sym}`,
        segment: 'Equity' as const,
        instrument: sym,
        symbol: sym,
        market: p.market,
        side: 'LONG' as const,
        qty: p.quantity,
        entryPrice: p.avgPrice,
        currentPrice: livePx,
        pnl,
        pnlPct,
        openedAt,
        durationMs: Math.max(0, nowMs - Date.parse(openedAt)),
        stopLoss: p.stopLoss,
        target: p.target,
      };
    });

    const openOpt = optMetrics.openPositions.map((p) => {
      const side: 'LONG' | 'SHORT' = p.qty > 0 ? 'LONG' : 'SHORT';
      const openedAt = optTimestamps[p.key] || new Date(nowMs).toISOString();
      return {
        id: `opt-open-${p.key}`,
        segment: 'Options' as const,
        instrument: `${p.underlying} ${p.strike.toLocaleString('en-IN')} ${p.type}`,
        symbol: p.underlying,
        side,
        qty: Math.abs(p.qty),
        entryPrice: p.avg,
        currentPrice: p.avg,
        pnl: 0,
        pnlPct: 0,
        openedAt,
        durationMs: Math.max(0, nowMs - Date.parse(openedAt)),
        stopLoss: p.stopLoss,
        target: p.target,
      };
    });

    const closed = [
      ...deriveClosedEquityTrades(paperAcc.history, paperAcc.positions),
      ...deriveClosedOptionTrades(optOrders),
    ].sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt));

    return evaluateTradeAccuracy(buildTradesForAccuracy([...openEq, ...openOpt], closed), tradeForecasts, log);
  }, [paperAcc, optOrders, tradeForecasts, openQuotes, currentAnalysis, log]);

  const stats = useMemo(() => liveStats(log), [log]);
  const bt = useMemo(() => (currentAnalysis ? walkForwardBacktest(currentAnalysis, 7) : null), [currentAnalysis]);

  const exportCsv = () => {
    const head = [
      'Symbol',
      'Market',
      'Date',
      'Signal',
      'Price',
      'Target7d',
      'Low',
      'High',
      'Actual',
      'DirectionCorrect',
      'ErrorPct',
      'InRange',
      'ModelReturnPct',
      'BuyHoldReturnPct',
      'BeatBuyHold',
    ];
    const rows = log.map((p) => [
      p.symbol,
      p.market,
      p.date,
      p.signal,
      p.price,
      p.target,
      p.lo,
      p.hi,
      p.result?.actual ?? '',
      p.result?.directionCorrect ?? '',
      p.result ? p.result.errorPct.toFixed(2) : '',
      p.result?.inBand ?? '',
      p.result?.modelReturnPct != null ? p.result.modelReturnPct.toFixed(2) : '',
      p.result?.buyHoldReturnPct != null ? p.result.buyHoldReturnPct.toFixed(2) : '',
      p.result?.beatBuyHold ?? '',
    ]);
    const csv = [head, ...rows].map((r) => r.join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'predictx-prediction-log.csv';
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className={`${card} p-5 flex flex-wrap items-start justify-between gap-4`}>
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Award className="w-5 h-5 text-blue-600" /> Track Record & Benchmark Proof
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Every stock prediction is persisted to the database and verified against the real market price 7 sessions later—comparing hit-rate, forecast error, and model return vs Buy &amp; Hold.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
              dbMode === 'supabase'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : dbMode === 'local-server'
                  ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            {dbMode === 'supabase' ? 'Database · Supabase' : dbMode === 'local-server' ? 'Database · Server Store' : 'Local Cache'}
          </span>
          <button
            onClick={() => void refreshAndVerify()}
            disabled={resolving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${resolving ? 'animate-spin' : ''}`} />
            {resolving ? 'Verifying...' : 'Verify Outcomes'}
          </button>
        </div>
      </div>

      {/* Live DB Prediction Verdict & Stats */}
      <div className={`${card} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              Database-Verified Predictions {resolving && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Automatically saved whenever you analyze a stock and scored against the actual closing price 7 trading days later.
            </p>
          </div>
          {log.length > 0 && (
            <div className="flex gap-2">
              <button
                onClick={exportCsv}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                onClick={() => {
                  if (confirm('Delete all saved predictions from your database log?')) {
                    clearPredictionLog();
                    setLog([]);
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-rose-600 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
          )}
        </div>

        {log.length === 0 ? (
          <p className="text-sm text-slate-500">
            No predictions logged yet. Analyze any stock on Home or Charts and it will be saved to the database automatically.
          </p>
        ) : (
          <>
            {stats.resolved > 0 && stats.alphaPct !== null && (
              <div
                className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                  stats.beatBuyHold
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/80'
                }`}
              >
                <div className="flex items-start gap-3">
                  {stats.beatBuyHold ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <TrendingDown className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {stats.beatBuyHold
                        ? `Beating Buy & Hold by ${fmtSignedPct(stats.alphaPct)} per 7d call`
                        : `Trailing Buy & Hold by ${fmtSignedPct(Math.abs(stats.alphaPct))} per 7d call`}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      Model avg 7d return: <strong>{fmtSignedPct(stats.modelAvgReturnPct)}</strong> vs Buy &amp; Hold avg: <strong>{fmtSignedPct(stats.buyHoldAvgReturnPct)}</strong> · Matched or beat Buy &amp; Hold on {stats.beatBuyHoldCount}/{stats.resolved} scored calls ({fmtPct(stats.beatBuyHoldPct, 0)})
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Stat
                label="Saved / Scored"
                value={`${stats.total} / ${stats.resolved}`}
                note={`${stats.pending} awaiting 7d outcome`}
              />
              <Stat
                label="Hit-Rate (Direction)"
                value={stats.directionalCalls >= 1 ? fmtPct(stats.directionalPct, 0) : '—'}
                note={
                  stats.directionalCalls >= 1
                    ? `${stats.directionalCorrect}/${stats.directionalCalls} BUY/SELL · Always-Up: ${fmtPct(stats.alwaysUpBaselinePct, 0)}`
                    : 'Waiting for first scored BUY/SELL call'
                }
                tone={
                  stats.directionalPct !== null && stats.directionalPct >= 55
                    ? 'emerald'
                    : stats.directionalPct !== null && stats.directionalPct < 45
                      ? 'rose'
                      : 'neutral'
                }
              />
              <Stat
                label="Target Error (MAPE)"
                value={fmtPct(stats.mapePct, 2)}
                note={
                  stats.naiveFlatMapePct !== null
                    ? `Naive flat error: ${fmtPct(stats.naiveFlatMapePct, 2)}${stats.maeAmount !== null ? ` · MAE ${stats.maeAmount.toFixed(1)}` : ''}`
                    : 'Avg % miss from 7d target'
                }
              />
              <Stat
                label="Model vs Buy & Hold"
                value={stats.alphaPct !== null ? fmtSignedPct(stats.alphaPct) : '—'}
                note={
                  stats.modelAvgReturnPct !== null
                    ? `Model ${fmtSignedPct(stats.modelAvgReturnPct)} vs B&H ${fmtSignedPct(stats.buyHoldAvgReturnPct)}`
                    : 'Calculated after 7 trading sessions'
                }
                tone={
                  stats.alphaPct !== null ? (stats.alphaPct >= 0 ? 'emerald' : 'rose') : 'neutral'
                }
              />
              <Stat
                label="Within 80% Band"
                value={fmtPct(stats.bandHitPct, 0)}
                note="Actual stayed inside forecast band"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-slate-400 text-left">
                    <th className="py-2 pr-3">Stock</th>
                    <th className="pr-3">Date</th>
                    <th className="pr-3">Signal</th>
                    <th className="pr-3">Entry</th>
                    <th className="pr-3">7d Target (Band)</th>
                    <th className="pr-3">Actual</th>
                    <th className="pr-3">Error</th>
                    <th className="pr-3">Model vs B&amp;H</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-800 dark:text-slate-100">
                  {log.slice(0, 100).map((p) => {
                    const modRet = p.result?.modelReturnPct;
                    const bhRet = p.result?.buyHoldReturnPct;
                    return (
                      <tr key={p.id}>
                        <td className="py-2 pr-3">
                          <button
                            onClick={() => onSelectStock?.(p.symbol, p.market)}
                            className="font-bold hover:underline"
                          >
                            {p.symbol}
                          </button>
                        </td>
                        <td className="pr-3 whitespace-nowrap">{p.date}</td>
                        <td className="pr-3 font-semibold">{p.signal}</td>
                        <td className="pr-3 tabular-nums">
                          {p.currencySymbol}
                          {p.price.toFixed(2)}
                        </td>
                        <td className="pr-3 tabular-nums whitespace-nowrap">
                          {p.currencySymbol}
                          {p.target.toFixed(2)}
                          <span className="text-xs text-slate-500">
                            {' '}
                            ({p.lo.toFixed(0)}–{p.hi.toFixed(0)})
                          </span>
                        </td>
                        <td className="pr-3 tabular-nums">
                          {p.result ? `${p.currencySymbol}${p.result.actual.toFixed(2)}` : '—'}
                        </td>
                        <td className="pr-3 tabular-nums text-xs">
                          {p.result ? `${p.result.errorPct.toFixed(1)}%` : '—'}
                        </td>
                        <td className="pr-3 tabular-nums text-xs whitespace-nowrap">
                          {p.result && modRet != null && bhRet != null ? (
                            <span className={p.result.beatBuyHold ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-500'}>
                              {fmtSignedPct(modRet, 1)} vs {fmtSignedPct(bhRet, 1)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {!p.result ? (
                            <span className="text-slate-400 text-xs">Pending</span>
                          ) : p.result.directionCorrect === null ? (
                            <span className="text-slate-500 text-xs">HOLD</span>
                          ) : p.result.directionCorrect ? (
                            <span className="text-emerald-600 font-bold text-xs">Correct</span>
                          ) : (
                            <span className="text-rose-600 font-bold text-xs">Missed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Historical Walk-Forward Backtest */}
      <div className={`${card} p-5 space-y-4`}>
        <div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            Walk-Forward Backtest{currentAnalysis ? `: ${currentAnalysis.displaySymbol}` : ''}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Runs the model strictly on historical data up to each past date and compares its 7-session forecast against the real price 7 sessions later—including strategy return vs Buy &amp; Hold.
          </p>
        </div>

        {!currentAnalysis && <p className="text-sm text-slate-500">Search for a stock first to run the walk-forward backtest.</p>}

        {bt && bt.samples.length < 8 && (
          <p className="text-sm text-slate-500">Not enough historical data on this stock to run a backtest.</p>
        )}

        {bt && bt.samples.length >= 8 && (
          <>
            {bt.alphaPct !== null && (
              <div
                className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                  bt.beatBuyHold
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/80'
                }`}
              >
                <div className="flex items-start gap-3">
                  {bt.beatBuyHold ? (
                    <TrendingUp className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <TrendingDown className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Backtest Verdict: {bt.beatBuyHold ? 'Outperformed Buy & Hold' : 'Underperformed Buy & Hold'} ({fmtSignedPct(bt.alphaPct)} alpha/window)
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      Strategy avg 7d return: <strong>{fmtSignedPct(bt.strategyAvgReturnPct)}</strong> vs Buy &amp; Hold avg: <strong>{fmtSignedPct(bt.buyHoldAvgReturnPct)}</strong> across {bt.samples.length} historical windows ({bt.samples[0].date} to {bt.samples[bt.samples.length - 1].date}).
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Stat
                label="Direction Hit-Rate"
                value={fmtPct(bt.directional.pct, 0)}
                note={`${bt.directional.correct} / ${bt.directional.calls} BUY/SELL (${bt.holdCount} HOLD)`}
                tone={bt.directional.pct !== null && bt.directional.pct >= 55 ? 'emerald' : 'neutral'}
              />
              <Stat
                label="Always-'Up' Baseline"
                value={fmtPct(bt.baselineUpPct, 0)}
                note="How often stock closed higher 7d later"
              />
              <Stat
                label="Avg Error (MAPE)"
                value={fmtPct(bt.mapePct, 2)}
                note={`Flat baseline ${fmtPct(bt.baselineMapePct, 2)}${bt.maeAmount !== null ? ` · MAE ${currentAnalysis?.currencySymbol || ''}${bt.maeAmount.toFixed(1)}` : ''}`}
              />
              <Stat
                label="Strategy vs Buy & Hold"
                value={fmtSignedPct(bt.alphaPct)}
                note={`${fmtSignedPct(bt.strategyAvgReturnPct)} vs ${fmtSignedPct(bt.buyHoldAvgReturnPct)}`}
                tone={bt.alphaPct !== null ? (bt.alphaPct >= 0 ? 'emerald' : 'rose') : 'neutral'}
              />
              <Stat
                label="Within 80% Band"
                value={fmtPct(bt.bandHitPct, 0)}
                note="Near 80% means well-calibrated"
              />
            </div>
          </>
        )}
      </div>

      <TradeAccuracyPanel records={tradeAccuracyRecords} onSelectStock={onSelectStock} />
    </div>
  );
};

export default TrackRecordPage;

