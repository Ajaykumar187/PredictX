import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
  LabelList,
  Rectangle,
} from 'recharts';
import { BarChart3, RefreshCw, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import type { MarketType } from '../types';
import {
  fetchNseSectorsPerformance,
  type NseSectorPerformanceItem,
} from '../utils/stockApi';
import { useVisiblePolling } from '../utils/livePolling';

interface NseSectorPerformanceChartProps {
  onOpenGlobalMarket?: (marketId: string) => void;
  onSelectStock: (symbol: string, market: MarketType) => void;
}

type HorizonKey = '1D' | '5D' | '1M';
type SortMode = 'ranked' | 'alpha';

interface ChartRow extends NseSectorPerformanceItem {
  value: number;
  label: string;
  rank: number;
  totalSectors: number;
  spreadVsAvg: number;
  dayRangePct: number | null;
}

function fmtIndexLevel(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '—';
  return v.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtSignedPts(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${v >= 0 ? '+' : '-'}${abs}`;
}

function fmtSignedPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

const nowTime = () =>
  new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

interface SectorTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartRow }>;
  horizon: HorizonKey;
}

const SectorPerformanceTooltip: React.FC<SectorTooltipProps> = ({
  active,
  payload,
  horizon,
}) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const pos = d.value >= 0;
  const spreadPos = d.spreadVsAvg >= 0;

  const horizons: Array<{ key: HorizonKey; val: number | null }> = [
    { key: '1D', val: d.changePct },
    { key: '5D', val: d.changePct5D },
    { key: '1M', val: d.changePct1M },
  ];

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 py-3 shadow-2xl text-xs space-y-2.5 min-w-[260px] max-w-[300px]">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-900 dark:text-white truncate">
              {d.indexName}
            </span>
            <span className="text-[10px] font-mono tabular-nums font-semibold text-slate-500 dark:text-slate-400 shrink-0">
              #{d.rank}/{d.totalSectors}
            </span>
          </div>
          <div className="mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
            {d.yahooSymbol} · NSE Sector
          </div>
        </div>
        <div className="text-right shrink-0">
          <div
            className={`inline-flex items-center gap-0.5 text-sm font-bold font-mono tabular-nums ${
              pos
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {pos ? (
              <ArrowUpRight className="w-3.5 h-3.5" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5" />
            )}
            <span>{d.label}</span>
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {horizon} Return
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono tabular-nums">
        <span className="text-slate-500 dark:text-slate-400 font-sans">Live Level</span>
        <span className="text-right font-semibold text-slate-900 dark:text-white">
          {fmtIndexLevel(d.price)}
        </span>

        <span className="text-slate-500 dark:text-slate-400 font-sans">Session Chg</span>
        <span
          className={`text-right font-semibold ${
            d.change >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {fmtSignedPts(d.change)} pts
        </span>

        <span className="text-slate-500 dark:text-slate-400 font-sans">Open / Prev</span>
        <span className="text-right text-slate-700 dark:text-slate-300">
          {fmtIndexLevel(d.open)} / {fmtIndexLevel(d.prevClose)}
        </span>

        <span className="text-slate-500 dark:text-slate-400 font-sans">vs Sector Avg</span>
        <span
          className={`text-right font-semibold ${
            spreadPos
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {fmtSignedPct(d.spreadVsAvg)}
        </span>

        {typeof d.pe === 'number' && Number.isFinite(d.pe) && d.pe > 0 && (
          <>
            <span className="text-slate-500 dark:text-slate-400 font-sans">NSE P/E · P/B</span>
            <span className="text-right text-slate-700 dark:text-slate-300">
              {d.pe.toFixed(1)}x{typeof d.pb === 'number' && d.pb > 0 ? ` · ${d.pb.toFixed(1)}x` : ''}
            </span>
          </>
        )}
      </div>

      {d.dayRangePct !== null && (
        <div className="space-y-1 pt-0.5">
          <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
            <span>Intraday Range</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {Math.round(d.dayRangePct)}%
            </span>
          </div>
          <div className="relative h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full ${pos ? 'bg-emerald-500/80' : 'bg-rose-500/80'}`}
              style={{ width: `${d.dayRangePct}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-slate-900 dark:bg-white border-2 border-white dark:border-slate-900 shadow-sm"
              style={{ left: `${d.dayRangePct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>L {fmtIndexLevel(d.low)}</span>
            <span>H {fmtIndexLevel(d.high)}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
        {horizons.map((h) => {
          const isCurrent = h.key === horizon;
          const isUp = (h.val ?? 0) >= 0;
          return (
            <div
              key={h.key}
              className={`rounded-lg px-2 py-1.5 text-center border ${
                isCurrent
                  ? 'border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/40'
                  : 'border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
              }`}
            >
              <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {h.key}
              </div>
              <div
                className={`text-[11px] font-bold font-mono tabular-nums ${
                  h.val === null
                    ? 'text-slate-400'
                    : isUp
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {fmtSignedPct(h.val)}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-[10px]">
        <span className="text-slate-500 dark:text-slate-400">
          Flagship:{' '}
          <strong className="font-mono text-blue-600 dark:text-blue-400">
            {d.leaderSymbol}
          </strong>
        </span>
        <span className="text-slate-400">
          Click to {d.globalMarketId ? 'open details' : 'analyze'}
        </span>
      </div>
    </div>
  );
};

export const NseSectorPerformanceChart: React.FC<NseSectorPerformanceChartProps> = ({
  onOpenGlobalMarket,
  onSelectStock,
}) => {
  const [sectors, setSectors] = useState<NseSectorPerformanceItem[]>([]);
  const [horizon, setHorizon] = useState<HorizonKey>('1D');
  const [sortMode, setSortMode] = useState<SortMode>('ranked');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [lastSynced, setLastSynced] = useState<string>('');
  const [asOfDate, setAsOfDate] = useState<string>('');

  const inFlightRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadSectors = useCallback(async (force = false, showSpinner = true) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (showSpinner) setRefreshing(true);
    setError('');
    try {
      const res = await fetchNseSectorsPerformance(force);
      if (!mountedRef.current) return;
      if (res.success && res.sectors.length > 0) {
        setSectors(res.sectors);
        if (res.asOfDate) setAsOfDate(res.asOfDate);
        setLastSynced(nowTime());
      } else if (res.error) {
        setError(res.error);
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        if (showSpinner) setRefreshing(false);
      }
    }
  }, []);

  useVisiblePolling(
    ({ reason }) => loadSectors(reason !== 'initial', reason === 'initial'),
    15_000
  );

  const chartData = useMemo<ChartRow[]>(() => {
    const rawList = sectors
      .filter((s) => s.available)
      .map((s) => {
        const raw =
          horizon === '1D'
            ? s.changePct
            : horizon === '5D'
              ? s.changePct5D
              : s.changePct1M;
        if (raw === null || raw === undefined || !Number.isFinite(raw)) return null;
        const val = Number(raw.toFixed(2));
        const dayRangePct =
          s.price > 0 && s.high > s.low
            ? Math.max(0, Math.min(100, ((s.price - s.low) / (s.high - s.low)) * 100))
            : null;
        return {
          ...s,
          value: val,
          label: `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`,
          dayRangePct,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (rawList.length === 0) return [];

    const avg = rawList.reduce((sum, item) => sum + item.value, 0) / rawList.length;
    const rankOrder = [...rawList].sort((a, b) => b.value - a.value);
    const rankById = new Map<string, number>();
    rankOrder.forEach((item, idx) => rankById.set(item.id, idx + 1));

    const enriched: ChartRow[] = rawList.map((item) => ({
      ...item,
      rank: rankById.get(item.id) ?? 1,
      totalSectors: rawList.length,
      spreadVsAvg: Number((item.value - avg).toFixed(2)),
    }));

    if (sortMode === 'ranked') {
      return [...enriched].sort((a, b) => b.value - a.value);
    }
    return [...enriched].sort((a, b) => a.sector.localeCompare(b.sector));
  }, [sectors, horizon, sortMode]);

  const summary = useMemo(() => {
    if (chartData.length === 0) {
      return {
        adv: 0,
        dec: 0,
        leader: null as ChartRow | null,
        laggard: null as ChartRow | null,
        yDomain: [-2, 2] as [number, number],
        yTicks: [-2, -1, 0, 1, 2],
      };
    }
    const sorted = [...chartData].sort((a, b) => b.value - a.value);
    const adv = chartData.filter((d) => d.value > 0).length;
    const dec = chartData.filter((d) => d.value < 0).length;
    const maxVal = Math.max(0.4, ...chartData.map((d) => d.value));
    const minVal = Math.min(-0.4, ...chartData.map((d) => d.value));
    const span = maxVal - minVal;

    // Pick a clean uniform step so Y-axis ticks are always evenly spaced and include 0%
    const candidateSteps = [0.5, 1, 2, 2.5, 5, 10];
    const step = candidateSteps.find((st) => Math.ceil((span * 1.25) / st) <= 6) ?? 10;

    const topBound = Number((Math.ceil((maxVal + step * 0.35) / step) * step).toFixed(2));
    const bottomBound = Number((Math.floor((minVal - step * 0.35) / step) * step).toFixed(2));
    const yTicks: number[] = [];
    for (let t = bottomBound; t <= topBound + 1e-6; t += step) {
      yTicks.push(Number(t.toFixed(2)));
    }

    return {
      adv,
      dec,
      leader: sorted[0] || null,
      laggard: sorted[sorted.length - 1] || null,
      yDomain: [bottomBound, topBound] as [number, number],
      yTicks,
    };
  }, [chartData]);

  const handleBarClick = (entry: ChartRow | null | undefined) => {
    if (!entry) return;
    if (entry.globalMarketId && onOpenGlobalMarket) {
      onOpenGlobalMarket(entry.globalMarketId);
      return;
    }
    onSelectStock(entry.yahooSymbol, 'NSE');
  };

  return (
    <section className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>NSE Sectoral Performance</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Official NSE sectoral indices (free-float weighted{asOfDate ? ` · Session ${asOfDate}` : ''}) · Hover for breakdown or click to inspect
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {(['1D', '5D', '1M'] as HorizonKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setHoveredId(null);
                  setHorizon(key);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold font-mono tabular-nums transition-colors cursor-pointer ${
                  horizon === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => {
                setHoveredId(null);
                setSortMode('ranked');
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                sortMode === 'ranked'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Ranked
            </button>
            <button
              type="button"
              onClick={() => {
                setHoveredId(null);
                setSortMode('alpha');
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                sortMode === 'alpha'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              A–Z
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadSectors(true)}
            disabled={refreshing}
            aria-label="Refresh NSE sectoral performance"
            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {lastSynced ? (
              <span className="font-mono tabular-nums hidden sm:inline">{lastSynced}</span>
            ) : (
              <span>Refresh</span>
            )}
          </button>
        </div>
      </div>

      {chartData.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Top Sector ({horizon})</div>
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {summary.leader?.indexName || '—'}
              </div>
            </div>
            {summary.leader && (
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-bold font-mono tabular-nums shrink-0 ${
                  summary.leader.value >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {summary.leader.value >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                {summary.leader.label}
              </span>
            )}
          </div>

          <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Weakest Sector ({horizon})</div>
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {summary.laggard?.indexName || '—'}
              </div>
            </div>
            {summary.laggard && (
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-bold font-mono tabular-nums shrink-0 ${
                  summary.laggard.value >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {summary.laggard.value >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                {summary.laggard.label}
              </span>
            )}
          </div>

          <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Sector Breadth ({horizon})</div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                {chartData.length} NSE Indices
              </div>
            </div>
            <div className="text-xs font-bold font-mono tabular-nums shrink-0">
              <span className="text-emerald-600 dark:text-emerald-400">{summary.adv}↑</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span className="text-rose-600 dark:text-rose-400">{summary.dec}↓</span>
            </div>
          </div>
        </div>
      )}

      {error && chartData.length === 0 && (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadSectors(true)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="h-[330px] sm:h-[350px] w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 pt-4 pr-3 pb-2 pl-1">
        {loading && chartData.length === 0 ? (
          <div className="h-full w-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-500" />
            <span>Loading live NSE sectoral indices...</span>
          </div>
        ) : chartData.length === 0 ? (
          <div className="h-full w-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            NSE sectoral index quotes are temporarily unavailable.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 24, right: 12, left: 0, bottom: 26 }}
              barCategoryGap="22%"
              onMouseMove={(state) => {
                const payload = (
                  state as { activePayload?: Array<{ payload?: ChartRow }> }
                )?.activePayload?.[0]?.payload;
                if (payload?.id) {
                  setHoveredId(payload.id);
                }
              }}
              onMouseLeave={() => setHoveredId(null)}
            >
              <defs>
                <linearGradient id="nseBarPos" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34d399" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#059669" stopOpacity={0.88} />
                </linearGradient>
                <linearGradient id="nseBarPosActive" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6ee7b7" stopOpacity={1} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={1} />
                </linearGradient>
                <linearGradient id="nseBarNeg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fb7185" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#e11d48" stopOpacity={0.88} />
                </linearGradient>
                <linearGradient id="nseBarNegActive" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fda4af" stopOpacity={1} />
                  <stop offset="100%" stopColor="#f43f5e" stopOpacity={1} />
                </linearGradient>
                <filter id="nseBarGlowPos" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="2" stdDeviation="3.5" floodColor="#10b981" floodOpacity="0.45" />
                </filter>
                <filter id="nseBarGlowNeg" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="2" stdDeviation="3.5" floodColor="#f43f5e" floodOpacity="0.45" />
                </filter>
              </defs>

              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(148,163,184,0.18)"
                vertical={false}
              />
              <XAxis
                dataKey="sector"
                tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
                interval={0}
                angle={-24}
                textAnchor="end"
                height={48}
              />
              <YAxis
                domain={summary.yDomain}
                ticks={summary.yTicks}
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                width={52}
                tickFormatter={(v) => `${Number(v) > 0 ? '+' : ''}${Number(v).toFixed(1)}%`}
              />
              <ReferenceLine y={0} stroke="rgba(148,163,184,0.55)" strokeWidth={1.25} />
              <Tooltip
                cursor={{
                  fill: 'rgba(59, 130, 246, 0.08)',
                  radius: 8,
                }}
                animationDuration={180}
                animationEasing="ease-out"
                content={<SectorPerformanceTooltip horizon={horizon} />}
              />
              <Bar
                key={`${horizon}-${sortMode}`}
                dataKey="value"
                radius={[6, 6, 6, 6]}
                maxBarSize={42}
                isAnimationActive={true}
                animationBegin={60}
                animationDuration={720}
                animationEasing="ease-out"
                activeBar={(props: unknown) => {
                  const p = props as {
                    x?: number;
                    y?: number;
                    width?: number;
                    height?: number;
                    payload?: ChartRow;
                  };
                  const isPos = (p.payload?.value ?? 0) >= 0;
                  return (
                    <Rectangle
                      x={p.x}
                      y={p.y}
                      width={p.width}
                      height={p.height}
                      radius={[6, 6, 6, 6]}
                      fill={isPos ? 'url(#nseBarPosActive)' : 'url(#nseBarNegActive)'}
                      stroke={isPos ? '#10b981' : '#f43f5e'}
                      strokeWidth={1.5}
                      filter={isPos ? 'url(#nseBarGlowPos)' : 'url(#nseBarGlowNeg)'}
                    />
                  );
                }}
                onMouseEnter={(barData) => {
                  const id = (barData as { payload?: ChartRow })?.payload?.id;
                  if (id) setHoveredId(id);
                }}
                onMouseLeave={() => setHoveredId(null)}
                onClick={(barData) => handleBarClick((barData as { payload?: ChartRow })?.payload)}
                className="cursor-pointer"
              >
                {chartData.map((entry) => {
                  const isPos = entry.value >= 0;
                  const isHovered = hoveredId === entry.id;
                  const isDimmed = hoveredId !== null && !isHovered;
                  return (
                    <Cell
                      key={entry.id}
                      fill={
                        isPos
                          ? isHovered
                            ? 'url(#nseBarPosActive)'
                            : 'url(#nseBarPos)'
                          : isHovered
                            ? 'url(#nseBarNegActive)'
                            : 'url(#nseBarNeg)'
                      }
                      fillOpacity={isDimmed ? 0.34 : 0.96}
                      style={{
                        transition: 'fill-opacity 180ms ease, filter 180ms ease',
                      }}
                    />
                  );
                })}
                <LabelList
                  dataKey="label"
                  position="top"
                  content={(props) => {
                    const x = Number(props.x ?? 0);
                    const y = Number(props.y ?? 0);
                    const width = Number(props.width ?? 0);
                    const height = Number(props.height ?? 0);
                    const idx = typeof props.index === 'number' ? props.index : -1;
                    const row = idx >= 0 ? chartData[idx] : null;
                    const val = typeof props.value === 'string' ? props.value : '';
                    const isNeg = val.startsWith('-');
                    const topEdge = Math.min(y, y + height);
                    const bottomEdge = Math.max(y, y + height);
                    const textY = isNeg ? bottomEdge + 13 : topEdge - 6;
                    const isHovered = row ? hoveredId === row.id : false;
                    const isDimmed = hoveredId !== null && !isHovered;
                    return (
                      <text
                        x={x + width / 2}
                        y={textY}
                        textAnchor="middle"
                        fontSize={isHovered ? 11 : 10}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                        fill={isNeg ? '#f43f5e' : '#10b981'}
                        opacity={isDimmed ? 0.42 : 1}
                        style={{
                          transition: 'opacity 180ms ease, font-size 180ms ease',
                        }}
                      >
                        {val}
                      </text>
                    );
                  }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
};
