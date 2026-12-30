import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  RefreshCw,
  Search,
  Download,
  Sparkles,
  Target,
  TrendingUp,
  TrendingDown,
  BarChart3,
  Clock,
  ArrowUpRight,
} from 'lucide-react';
import {
  evaluateIpoAccuracy,
  buildTrainingSamplesFromAccuracy,
  type IPOAccuracyBasis,
  type IPOAccuracyInput,
  type IPOAccuracyRow,
} from '../utils/ipoAccuracy';
import type { IPOSample, ModelReport } from '../utils/ipoModel';

interface Props {
  records: IPOAccuracyInput[];
  fetchedAt?: string;
  totalListed: number;
  pendingCount: number;
  pendingNames: string[];
  loading: boolean;
  error: string | null;
  modelReport: ModelReport;
  calibratedCount: number;
  onRefresh: () => void;
  onAutoCalibrate: (samples: IPOSample[]) => number;
  onInspectIpo?: (input: IPOAccuracyInput) => void;
}

type CategoryFilter = 'All' | 'Mainboard' | 'SME';
type HitFilter = 'All' | 'Hit' | 'Miss' | 'InBand';

const fmtSigned = (v: number | null | undefined, suffix = '%', digits = 1): string => {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
};

const fmtPrice = (v: number | null | undefined): string => {
  if (v == null || !Number.isFinite(v)) return '—';
  return `₹${v.toLocaleString('en-IN', { minimumFractionDigits: v >= 100 ? 0 : 2, maximumFractionDigits: 2 })}`;
};

const shortLabel = (name: string): string => {
  const cleaned = name
    .replace(/\b(India|Industries|Holdings|Technologies|Limited|Ltd|Solutions|Ventures|Containers)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 13 ? `${cleaned.slice(0, 12)}…` : cleaned || name.slice(0, 12);
};

export const IpoPostListingAccuracyPanel: React.FC<Props> = ({
  records,
  fetchedAt,
  totalListed,
  pendingCount,
  pendingNames,
  loading,
  error,
  modelReport,
  calibratedCount,
  onRefresh,
  onAutoCalibrate,
  onInspectIpo,
}) => {
  const [basis, setBasis] = useState<IPOAccuracyBasis>('listing_open');
  const [useCalibrated, setUseCalibrated] = useState<boolean>(true);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [hitFilter, setHitFilter] = useState<HitFilter>('All');
  const [search, setSearch] = useState('');
  const [calibrateMsg, setCalibrateMsg] = useState<string | null>(null);

  const priorEval = useMemo(
    () => evaluateIpoAccuracy(records, undefined, basis),
    [records, basis]
  );
  const activeEval = useMemo(
    () => evaluateIpoAccuracy(records, useCalibrated && modelReport.trained ? modelReport : undefined, basis),
    [records, useCalibrated, modelReport, basis]
  );

  const { rows, summary } = activeEval;

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryFilter !== 'All' && r.input.category !== categoryFilter) return false;
      if (hitFilter === 'Hit' && !r.directionHit) return false;
      if (hitFilter === 'Miss' && r.directionHit) return false;
      if (hitFilter === 'InBand' && !r.withinBandHit) return false;
      if (q) {
        const hay = `${r.input.name} ${r.input.displaySymbol} ${r.input.sector || ''} ${r.recommendation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, categoryFilter, hitFilter, search]);

  const chartData = useMemo(() => {
    return filteredRows
      .slice(0, 14)
      .reverse()
      .map((r) => ({
        name: shortLabel(r.input.name),
        fullName: r.input.name,
        symbol: r.input.displaySymbol,
        predicted: r.predictedGainPct,
        actual: r.actualGainPct,
        errorPp: r.errorPp,
      }));
  }, [filteredRows]);

  const handleCalibrate = () => {
    const samples = buildTrainingSamplesFromAccuracy(priorEval.rows);
    const added = onAutoCalibrate(samples);
    if (added > 0) {
      setCalibrateMsg(`Added ${added} verified listed IPO outcome${added === 1 ? '' : 's'} to predictor calibration.`);
      setUseCalibrated(true);
    } else {
      setCalibrateMsg('All verified listed IPO outcomes are already synced to your predictor calibration.');
    }
    setTimeout(() => setCalibrateMsg(null), 5000);
  };

  const exportCsv = () => {
    const headers = [
      'Company',
      'Symbol',
      'Exchange',
      'Category',
      'Listing Date',
      'Issue Price',
      'Predicted Gain %',
      'Range Low %',
      'Range High %',
      'Actual Listing Open',
      'Actual Listing Gain %',
      'Current Price',
      'Current Gain %',
      'Post-Listing Drift %',
      'Error (pp)',
      'Direction Hit',
      'Within Band',
      'Verdict',
      'Verdict Outcome',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.join(',')];
    for (const r of filteredRows) {
      lines.push(
        [
          r.input.name,
          r.input.displaySymbol,
          r.input.exchange,
          r.input.category,
          r.input.listingDate,
          r.input.issuePrice,
          r.predictedGainPct,
          r.gainLowPct,
          r.gainHighPct,
          r.input.listingOpen,
          r.actualListingGainPct,
          r.input.currentPrice,
          r.actualCurrentGainPct,
          r.postListingDriftPct,
          r.errorPp,
          r.directionHit ? 'HIT' : 'MISS',
          r.withinBandHit ? 'YES' : 'NO',
          r.recommendation,
          r.verdictOutcome,
        ]
          .map(esc)
          .join(',')
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `predictx-ipo-post-listing-accuracy-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const ratingBadgeTone =
    summary.rating === 'High'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : summary.rating === 'Moderate'
        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700';

  if (loading && records.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3 shadow-sm">
        <RefreshCw className="w-6 h-6 text-blue-600 dark:text-blue-400 animate-spin mx-auto" />
        <p className="text-sm font-bold text-slate-900 dark:text-white">
          Auditing live NSE/BSE post-listing outcomes…
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Comparing IPO Predictor forecasts against actual listing-day opens and live prices.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Basis Controls */}
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Target className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span>Post-Listing Accuracy Scorecard</span>
              </h4>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${ratingBadgeTone}`}>
                {summary.rating === 'No Data' ? 'Awaiting Data' : `${summary.rating} Accuracy`}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Measures how accurately the IPO Predictor forecasted real NSE/BSE listings across{' '}
              <strong className="text-slate-700 dark:text-slate-200">{summary.count}</strong> verified listed IPOs
              {pendingCount > 0 ? ` (${pendingCount} awaiting first exchange trade)` : ''}.
              {fetchedAt ? ` Updated ${new Date(fetchedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setBasis('listing_open')}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  basis === 'listing_open'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Listing Open
              </button>
              <button
                type="button"
                onClick={() => setBasis('current')}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  basis === 'current'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Current Price
              </button>
            </div>

            {modelReport.trained && (
              <button
                type="button"
                onClick={() => setUseCalibrated((v) => !v)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  useCalibrated
                    ? 'border-blue-300 dark:border-blue-500/40 bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {useCalibrated ? `Calibrated (${modelReport.n})` : 'Base Prior'}
              </button>
            )}

            <button
              type="button"
              onClick={handleCalibrate}
              disabled={records.length === 0}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto-Calibrate</span>
            </button>

            <button
              type="button"
              onClick={exportCsv}
              disabled={filteredRows.length === 0}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {calibrateMsg && (
          <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{calibrateMsg}</span>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Direction Accuracy
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {summary.directionAccuracyPct != null ? `${summary.directionAccuracyPct.toFixed(1)}%` : '—'}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {summary.directionHits}/{summary.count} calls matched
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Range Hit Rate
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-black font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {summary.withinBandRatePct != null ? `${summary.withinBandRatePct.toFixed(1)}%` : '—'}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {summary.withinBandHits}/{summary.count} inside [low, high]
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Apply / Avoid Win Rate
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                {summary.verdictWinRatePct != null ? `${summary.verdictWinRatePct.toFixed(1)}%` : '—'}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {summary.verdictHits}/{summary.verdictEvaluated} actionable calls
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Avg Error (MAE)
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                {summary.maePp != null ? `±${summary.maePp.toFixed(1)}` : '—'}
              </span>
              <span className="text-[11px] font-bold text-slate-400">pp</span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Bias {fmtSigned(summary.biasPp, ' pp')} · RMSE {summary.rmsePp != null ? `${summary.rmsePp.toFixed(1)}` : '—'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 col-span-2 lg:col-span-1">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Debut vs Live Hold
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-lg font-black font-mono tabular-nums ${
                  (summary.avgActualListingGainPct ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {fmtSigned(summary.avgActualListingGainPct)}
              </span>
              <span className="text-[11px] text-slate-400">→</span>
              <span
                className={`text-sm font-bold font-mono tabular-nums ${
                  (summary.avgActualCurrentGainPct ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {fmtSigned(summary.avgActualCurrentGainPct)}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Post-listing drift {fmtSigned(summary.avgPostListingDriftPct)}
            </span>
          </div>
        </div>

        {modelReport.trained && useCalibrated && priorEval.summary.maePp != null && summary.maePp != null && (
          <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/50 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Calibration Impact:</strong> Base prior MAE{' '}
              <span className="font-mono tabular-nums font-bold">±{priorEval.summary.maePp.toFixed(1)} pp</span> vs
              Calibrated MAE{' '}
              <span className="font-mono tabular-nums font-bold">±{summary.maePp.toFixed(1)} pp</span> (
              {summary.maePp <= priorEval.summary.maePp ? 'improved by ' : 'delta '}
              <span className="font-mono tabular-nums font-bold">
                {Math.abs(priorEval.summary.maePp - summary.maePp).toFixed(1)} pp
              </span>
              )
            </span>
            <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {calibratedCount} outcomes stored locally
            </span>
          </div>
        )}
      </div>

      {/* Chart + Breakdown */}
      {rows.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>
                  Predicted vs Actual {basis === 'listing_open' ? 'Listing Open' : 'Current'} Gain (%)
                </span>
              </h5>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Latest {chartData.length} evaluated IPOs
              </span>
            </div>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    angle={-25}
                    textAnchor="end"
                    interval={0}
                    height={46}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <ReferenceLine y={0} stroke="#64748b" strokeWidth={1} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(15,23,42,0.95)',
                      border: '1px solid rgba(51,65,85,0.8)',
                      borderRadius: 10,
                      fontSize: 12,
                      color: '#f8fafc',
                    }}
                    labelFormatter={(_, payload) => {
                      const row = payload?.[0]?.payload;
                      return row ? `${row.fullName} (${row.symbol})` : '';
                    }}
                    formatter={(val: any, name: any) => [
                      `${Number(val) >= 0 ? '+' : ''}${Number(val).toFixed(2)}%`,
                      name === 'predicted' ? 'Predicted' : 'Actual',
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                  <Bar dataKey="predicted" name="Predicted Gain %" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={20} />
                  <Bar dataKey="actual" name="Actual Gain %" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h5 className="text-sm font-bold text-slate-900 dark:text-white">Accuracy Breakdown</h5>

            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                By Issue Segment
              </span>
              {summary.byCategory.map((b) => (
                <div
                  key={b.label}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {b.label}{' '}
                      <span className="text-slate-400 font-normal">({b.count})</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Pred {fmtSigned(b.avgPredictedGainPct)} · Act {fmtSigned(b.avgActualGainPct)}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">
                      {b.directionAccuracyPct != null ? `${b.directionAccuracyPct.toFixed(0)}% hit` : '—'}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {b.maePp != null ? `MAE ±${b.maePp.toFixed(1)} pp` : '—'}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                By Predictor Verdict
              </span>
              {summary.byVerdict.map((b) => (
                <div
                  key={b.label}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {b.label}{' '}
                      <span className="text-slate-400 font-normal">({b.count})</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Avg actual {fmtSigned(b.avgActualGainPct)}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-bold text-blue-600 dark:text-blue-400">
                      {b.directionAccuracyPct != null ? `${b.directionAccuracyPct.toFixed(0)}% dir` : '—'}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {b.maePp != null ? `±${b.maePp.toFixed(1)} pp` : '—'}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="w-3.5 h-3.5" /> {summary.positiveListings} positive
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                <TrendingDown className="w-3.5 h-3.5" /> {summary.negativeListings} discounted
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Filterable Comparison Table */}
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search listed IPO, symbol, or verdict…"
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['All', 'Mainboard', 'SME'] as CategoryFilter[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    categoryFilter === cat
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(
                [
                  { id: 'All', label: 'All' },
                  { id: 'Hit', label: 'Dir Hits' },
                  { id: 'Miss', label: 'Misses' },
                  { id: 'InBand', label: 'In Range' },
                ] as Array<{ id: HitFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setHitFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    hitFilter === f.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3 font-semibold">IPO / Ticker</th>
                <th className="py-2 px-2 font-semibold">Issue</th>
                <th className="py-2 px-2 font-semibold">Predicted (Range)</th>
                <th className="py-2 px-2 font-semibold">
                  Actual {basis === 'listing_open' ? 'Open' : 'Live'}
                </th>
                <th className="py-2 px-2 font-semibold hidden md:table-cell">Post-Listing</th>
                <th className="py-2 px-2 font-semibold">Error</th>
                <th className="py-2 px-2 font-semibold">Accuracy</th>
                <th className="py-2 pl-2 font-semibold hidden lg:table-cell">Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No evaluated listed IPOs match your current filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r: IPOAccuracyRow) => (
                  <tr
                    key={`${r.input.name}-${r.input.symbol}`}
                    onClick={() => onInspectIpo?.(r.input)}
                    className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                      onInspectIpo ? 'cursor-pointer' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-white">{r.input.name}</span>
                        {onInspectIpo && <ArrowUpRight className="w-3 h-3 text-slate-400 shrink-0" />}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {r.input.displaySymbol} · {r.input.exchange} · {r.input.category} · {r.input.listingDate}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {fmtPrice(r.input.issuePrice)}
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap">
                      <div
                        className={`font-bold ${
                          r.predictedGainPct >= 0
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtSigned(r.predictedGainPct, '%', 0)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        [{r.gainLowPct}%, {r.gainHighPct}%]
                      </div>
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap">
                      <div
                        className={`font-bold ${
                          r.actualGainPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtSigned(r.actualGainPct, '%', 1)}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {fmtPrice(r.actualPrice)}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 hidden md:table-cell font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-700 dark:text-slate-300">
                        Now {fmtPrice(r.input.currentPrice)}
                      </div>
                      <div
                        className={`text-[10px] font-semibold ${
                          r.postListingDriftPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtSigned(r.postListingDriftPct, '%', 1)} vs debut
                      </div>
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          r.absErrorPp <= 10
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : r.absErrorPp <= 20
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtSigned(r.errorPp, ' pp', 1)}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {r.directionHit ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        )}
                        <span
                          className={`font-bold text-[11px] ${
                            r.directionHit
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {r.directionHit ? 'Hit' : 'Miss'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {r.withinBandHit ? 'In band' : 'Outside'} · {r.rowAccuracyPct}%
                      </div>
                    </td>
                    <td className="py-2.5 pl-2 hidden lg:table-cell whitespace-nowrap">
                      <div className="font-semibold text-slate-700 dark:text-slate-200 text-[11px]">
                        {r.recommendation}
                      </div>
                      <div className="text-[10px] flex items-center gap-1">
                        {r.verdictOutcome === 'HIT' && (
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">Call Correct</span>
                        )}
                        {r.verdictOutcome === 'MISS' && (
                          <span className="text-rose-600 dark:text-rose-400 font-bold">Call Missed</span>
                        )}
                        {r.verdictOutcome === 'NEUTRAL' && (
                          <span className="text-slate-400 inline-flex items-center gap-0.5">
                            <MinusCircle className="w-3 h-3" /> Monitor
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {pendingCount > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <Clock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" />
            <span>
              <strong>{pendingCount}</strong> of {totalListed} marked-listed IPOs are awaiting their first NSE/BSE trade feed
              {pendingNames.length > 0 ? `: ${pendingNames.slice(0, 6).join(', ')}${pendingNames.length > 6 ? '…' : ''}.` : '.'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default IpoPostListingAccuracyPanel;
