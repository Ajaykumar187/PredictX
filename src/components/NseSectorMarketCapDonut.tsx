import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Sector,
} from 'recharts';
import {
  PieChart as PieChartIcon,
  RefreshCw,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import type { MarketType } from '../types';
import {
  fetchNse500Heatmap,
  type HeatmapSectorSummary,
  type HeatmapStockItem,
} from '../utils/stockApi';
import { useVisiblePolling } from '../utils/livePolling';

interface NseSectorMarketCapDonutProps {
  onSelectStock: (symbol: string, market: MarketType) => void;
}

interface SectorCapSlice {
  id: string;
  sector: string;
  shortName: string;
  totalMarketCap: number;
  sharePct: number;
  weightedChangePct: number;
  count: number;
  advances: number;
  declines: number;
  rank: number;
  totalSlices: number;
  topStocks: Array<{ symbol: string; marketCap: number; changePct: number }>;
  color: string;
  activeColor: string;
  isPositive: boolean;
}

const POSITIVE_SHADES = [
  { base: '#10b981', active: '#34d399' },
  { base: '#059669', active: '#10b981' },
  { base: '#34d399', active: '#6ee7b7' },
  { base: '#047857', active: '#10b981' },
  { base: '#14b8a6', active: '#2dd4bf' },
];

const NEGATIVE_SHADES = [
  { base: '#f43f5e', active: '#fb7185' },
  { base: '#e11d48', active: '#f43f5e' },
  { base: '#fb7185', active: '#fda4af' },
  { base: '#be123c', active: '#f43f5e' },
  { base: '#ec4899', active: '#f472b6' },
];

const SHORT_SECTOR_NAMES: Record<string, string> = {
  'Financial Services': 'Financials',
  'Information Technology': 'IT',
  'Fast Moving Consumer Goods': 'FMCG',
  'Automobile and Auto Components': 'Auto',
  'Oil Gas & Consumable Fuels': 'Oil & Gas',
  'Metals & Mining': 'Metals',
  'Construction Materials': 'Cement & Mat.',
  'Consumer Durables': 'Durables',
  'Consumer Services': 'Consumer Svc',
  'Telecommunication': 'Telecom',
  'Capital Goods': 'Capital Goods',
  'Healthcare': 'Healthcare',
  'Power': 'Power',
  'Construction': 'Infra',
  'Chemicals': 'Chemicals',
  'Realty': 'Realty',
  'Services': 'Services',
};

function shortenSector(name: string): string {
  return SHORT_SECTOR_NAMES[name] || name;
}

function fmtMarketCapINR(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e12) return `₹${(val / 1e12).toFixed(2)}L Cr`;
  if (val >= 1e10) return `₹${(val / 1e10).toFixed(1)}K Cr`;
  if (val >= 1e7) return `₹${(val / 1e7).toFixed(0)} Cr`;
  return `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function fmtSignedPct(v: number): string {
  if (!Number.isFinite(v)) return '0.00%';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

const nowTime = () =>
  new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

interface ActiveDonutShapeProps {
  cx?: number;
  cy?: number;
  innerRadius?: number;
  outerRadius?: number;
  startAngle?: number;
  endAngle?: number;
  payload?: SectorCapSlice;
}

const renderActiveSlice = (props: unknown) => {
  const {
    cx = 0,
    cy = 0,
    innerRadius = 0,
    outerRadius = 0,
    startAngle = 0,
    endAngle = 0,
    payload,
  } = props as ActiveDonutShapeProps;

  const isPos = payload?.isPositive ?? true;
  const fill = payload?.activeColor || (isPos ? '#34d399' : '#fb7185');

  return (
    <g>
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={innerRadius - 1}
        outerRadius={outerRadius + 6}
        startAngle={startAngle}
        endAngle={endAngle}
        cornerRadius={6}
        fill={fill}
        filter={isPos ? 'url(#nseDonutGlowPos)' : 'url(#nseDonutGlowNeg)'}
      />
    </g>
  );
};

interface DonutTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: SectorCapSlice }>;
}

const MarketCapTooltip: React.FC<DonutTooltipProps> = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const pos = d.isPositive;

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3.5 py-2.5 shadow-2xl text-xs space-y-2 min-w-[235px] max-w-[280px]">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: d.color }}
            />
            <span className="font-bold text-slate-900 dark:text-white truncate">
              {d.sector}
            </span>
          </div>
          <div className="mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
            Cap Rank #{d.rank}/{d.totalSlices} · {d.count} stocks
          </div>
        </div>
        <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white shrink-0">
          {d.sharePct.toFixed(1)}%
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums">
        <span className="text-slate-500 dark:text-slate-400 font-sans">Total Cap</span>
        <span className="text-right font-semibold text-slate-900 dark:text-white">
          {fmtMarketCapINR(d.totalMarketCap)}
        </span>

        <span className="text-slate-500 dark:text-slate-400 font-sans">Cap-Wtd 1D</span>
        <span
          className={`text-right font-semibold inline-flex items-center justify-end gap-0.5 ${
            pos
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {pos ? (
            <ArrowUpRight className="w-3 h-3" />
          ) : (
            <ArrowDownRight className="w-3 h-3" />
          )}
          {fmtSignedPct(d.weightedChangePct)}
        </span>

        <span className="text-slate-500 dark:text-slate-400 font-sans">Breadth</span>
        <span className="text-right">
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            {d.advances}↑
          </span>
          <span className="text-slate-400 mx-1">·</span>
          <span className="text-rose-600 dark:text-rose-400 font-semibold">
            {d.declines}↓
          </span>
        </span>
      </div>

      {d.topStocks.length > 0 && (
        <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            Largest Constituents
          </div>
          <div className="flex flex-wrap gap-1.5">
            {d.topStocks.slice(0, 3).map((st) => (
              <span
                key={st.symbol}
                className="text-[10px] font-mono font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded"
              >
                {st.symbol}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const NseSectorMarketCapDonut: React.FC<NseSectorMarketCapDonutProps> = ({
  onSelectStock,
}) => {
  const [rawSectors, setRawSectors] = useState<HeatmapSectorSummary[]>([]);
  const [rawStocks, setRawStocks] = useState<HeatmapStockItem[]>([]);
  const [loadedStocks, setLoadedStocks] = useState<number>(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [lastSynced, setLastSynced] = useState<string>('');

  const isDark =
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('dark');

  const inFlightRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadMarketCap = useCallback(async (force = false, showSpinner = true) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (showSpinner) setRefreshing(true);
    setError('');
    try {
      const res = await fetchNse500Heatmap(force);
      if (!mountedRef.current) return;
      if (res.success && res.sectors.length > 0) {
        setRawSectors(res.sectors);
        setRawStocks(res.stocks || []);
        setLoadedStocks(res.loadedStocks || res.stocks?.length || 0);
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
    ({ reason }) => loadMarketCap(reason !== 'initial', reason === 'initial'),
    45_000
  );

  const { slices, totalCap } = useMemo(() => {
    const valid = rawSectors.filter((s) => s.totalMarketCap > 0);
    if (valid.length === 0) {
      return { slices: [] as SectorCapSlice[], totalCap: 0 };
    }

    const sorted = [...valid].sort((a, b) => b.totalMarketCap - a.totalMarketCap);
    const total = sorted.reduce((sum, s) => sum + s.totalMarketCap, 0);

    const stocksBySector = new Map<string, HeatmapStockItem[]>();
    for (const st of rawStocks) {
      const list = stocksBySector.get(st.sector) || [];
      list.push(st);
      stocksBySector.set(st.sector, list);
    }

    const TOP_N = 9;
    const primary = sorted.slice(0, TOP_N);
    const rest = sorted.slice(TOP_N);

    const combined: Array<{
      id: string;
      sector: string;
      shortName: string;
      totalMarketCap: number;
      weightedChangePct: number;
      count: number;
      advances: number;
      declines: number;
      topStocks: Array<{ symbol: string; marketCap: number; changePct: number }>;
    }> = primary.map((s) => {
      const secStocks = (stocksBySector.get(s.sector) || [])
        .slice()
        .sort((a, b) => b.marketCap - a.marketCap)
        .slice(0, 3)
        .map((st) => ({
          symbol: st.symbol,
          marketCap: st.marketCap,
          changePct: st.changePct,
        }));
      return {
        id: s.sector,
        sector: s.sector,
        shortName: shortenSector(s.sector),
        totalMarketCap: s.totalMarketCap,
        weightedChangePct: s.weightedChangePct,
        count: s.count,
        advances: s.advances,
        declines: s.declines,
        topStocks: secStocks,
      };
    });

    if (rest.length > 0) {
      const restCap = rest.reduce((sum, s) => sum + s.totalMarketCap, 0);
      const restWeightedNum = rest.reduce(
        (sum, s) => sum + s.weightedChangePct * s.totalMarketCap,
        0
      );
      const restCount = rest.reduce((sum, s) => sum + s.count, 0);
      const restAdv = rest.reduce((sum, s) => sum + s.advances, 0);
      const restDec = rest.reduce((sum, s) => sum + s.declines, 0);
      const restSectorNames = new Set(rest.map((r) => r.sector));
      const restTopStocks = rawStocks
        .filter((st) => restSectorNames.has(st.sector))
        .sort((a, b) => b.marketCap - a.marketCap)
        .slice(0, 3)
        .map((st) => ({
          symbol: st.symbol,
          marketCap: st.marketCap,
          changePct: st.changePct,
        }));

      combined.push({
        id: '__others__',
        sector: `Other Sectors (${rest.length})`,
        shortName: 'Others',
        totalMarketCap: restCap,
        weightedChangePct: restCap > 0 ? Number((restWeightedNum / restCap).toFixed(2)) : 0,
        count: restCount,
        advances: restAdv,
        declines: restDec,
        topStocks: restTopStocks,
      });
    }

    let posIdx = 0;
    let negIdx = 0;

    const built: SectorCapSlice[] = combined.map((item, idx) => {
      const isPositive = item.weightedChangePct >= 0;
      const shade = isPositive
        ? POSITIVE_SHADES[posIdx++ % POSITIVE_SHADES.length]
        : NEGATIVE_SHADES[negIdx++ % NEGATIVE_SHADES.length];
      return {
        ...item,
        sharePct: total > 0 ? Number(((item.totalMarketCap / total) * 100).toFixed(2)) : 0,
        rank: idx + 1,
        totalSlices: combined.length,
        color: shade.base,
        activeColor: shade.active,
        isPositive,
      };
    });

    return { slices: built, totalCap: total };
  }, [rawSectors, rawStocks]);

  const activeIndex = useMemo(
    () => (hoveredId ? slices.findIndex((s) => s.id === hoveredId) : -1),
    [hoveredId, slices]
  );

  const activeSlice = activeIndex >= 0 ? slices[activeIndex] : null;

  return (
    <section className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <PieChartIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate">NSE Sector Market Cap</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            NSE 500 full market-cap share by industry · colored by cap-weighted 1D trend
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadMarketCap(true)}
          disabled={refreshing}
          aria-label="Refresh NSE sector market cap distribution"
          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {lastSynced ? (
            <span className="font-mono tabular-nums hidden sm:inline">{lastSynced}</span>
          ) : (
            <span>Sync</span>
          )}
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span>Advancing</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
            <span>Declining</span>
          </span>
        </div>
        {loadedStocks > 0 && (
          <span className="font-mono tabular-nums">
            {loadedStocks} NSE stocks
          </span>
        )}
      </div>

      {error && slices.length === 0 && (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadMarketCap(true)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="relative h-[230px] w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex items-center justify-center">
        {loading && slices.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-500" />
            <span>Aggregating live NSE market cap...</span>
          </div>
        ) : slices.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Market capitalization data temporarily unavailable.
          </div>
        ) : (
          <>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <defs>
                  <filter id="nseDonutGlowPos" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="2" stdDeviation="4" floodColor="#10b981" floodOpacity="0.45" />
                  </filter>
                  <filter id="nseDonutGlowNeg" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="2" stdDeviation="4" floodColor="#f43f5e" floodOpacity="0.45" />
                  </filter>
                </defs>
                <Pie
                  data={slices}
                  dataKey="totalMarketCap"
                  nameKey="shortName"
                  cx="50%"
                  cy="50%"
                  innerRadius="62%"
                  outerRadius="84%"
                  paddingAngle={2}
                  cornerRadius={5}
                  stroke={isDark ? '#0f172a' : '#ffffff'}
                  strokeWidth={1.75}
                  isAnimationActive={true}
                  animationBegin={80}
                  animationDuration={750}
                  animationEasing="ease-out"
                  activeIndex={activeIndex >= 0 ? activeIndex : undefined}
                  activeShape={renderActiveSlice}
                  onMouseEnter={(_, idx) => {
                    if (slices[idx]) setHoveredId(slices[idx].id);
                  }}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={(_, idx) => {
                    const top = slices[idx]?.topStocks?.[0];
                    if (top) onSelectStock(top.symbol, 'NSE');
                  }}
                  className="cursor-pointer outline-none"
                >
                  {slices.map((entry) => {
                    const isHovered = hoveredId === entry.id;
                    const isDimmed = hoveredId !== null && !isHovered;
                    return (
                      <Cell
                        key={entry.id}
                        fill={isHovered ? entry.activeColor : entry.color}
                        fillOpacity={isDimmed ? 0.3 : 0.94}
                        style={{
                          transition: 'fill-opacity 180ms ease, filter 180ms ease',
                        }}
                      />
                    );
                  })}
                </Pie>
                <Tooltip
                  animationDuration={180}
                  animationEasing="ease-out"
                  content={<MarketCapTooltip />}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-8">
              {activeSlice ? (
                <>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 max-w-[125px] truncate">
                    {activeSlice.shortName}
                  </span>
                  <span className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white leading-tight">
                    {activeSlice.sharePct.toFixed(1)}%
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {fmtMarketCapINR(activeSlice.totalMarketCap)}
                  </span>
                  <span
                    className={`mt-0.5 text-[10px] font-bold font-mono tabular-nums ${
                      activeSlice.isPositive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtSignedPct(activeSlice.weightedChangePct)}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    NSE 500 Cap
                  </span>
                  <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
                    {fmtMarketCapINR(totalCap)}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {slices[0] ? `${slices[0].shortName} ${slices[0].sharePct.toFixed(0)}%` : '—'}
                  </span>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {slices.length > 0 && (
        <div className="space-y-1 max-h-[168px] overflow-y-auto pr-1 custom-scrollbar">
          {slices.map((slice) => {
            const isHovered = hoveredId === slice.id;
            const leadStock = slice.topStocks[0];
            return (
              <div
                key={slice.id}
                onMouseEnter={() => setHoveredId(slice.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => leadStock && onSelectStock(leadStock.symbol, 'NSE')}
                className={`px-2.5 py-1.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                  isHovered
                    ? 'bg-slate-50 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700'
                    : 'bg-transparent border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {slice.shortName}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    ({slice.count})
                  </span>
                </div>

                <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums text-[11px]">
                  <span
                    className={`font-semibold whitespace-nowrap ${
                      slice.isPositive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtSignedPct(slice.weightedChangePct)}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap min-w-[78px] text-right">
                    {fmtMarketCapINR(slice.totalMarketCap)}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white whitespace-nowrap w-[42px] text-right">
                    {slice.sharePct.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
