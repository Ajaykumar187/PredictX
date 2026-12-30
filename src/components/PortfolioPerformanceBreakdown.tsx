import React, { useId, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  PieChart,
  Pie,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  BarChart3,
  PieChart as PieChartIcon,
  X,
  PlusCircle,
} from 'lucide-react';
import type { MarketType, PortfolioHolding } from '../types';
import {
  buildPortfolioValueTrend,
  formatTrendDateFull,
  type HistoricalQuoteLike,
  type PortfolioTrendRange,
} from '../utils/portfolioHistory';
import { resolveHoldingSector } from './PortfolioSectorDonut';

export interface PerformanceHoldingInput {
  id: string;
  symbol: string;
  market: MarketType;
  quantity: number;
  buyPrice: number;
  dateAdded: string;
  livePrice: number | null;
  invested: number;
  current: number;
  pnl: number;
  pnlPct: number;
  todayGain: number | null;
  todayGainPct: number | null;
  sector?: string;
}

interface PortfolioPerformanceBreakdownProps {
  holdings: PerformanceHoldingInput[];
  rawHoldings: PortfolioHolding[];
  liveQuotes: Record<string, HistoricalQuoteLike>;
  isLoadingQuotes?: boolean;
  isLoadingSectors?: boolean;
  theme?: 'Light' | 'Dark';
  onSelectStock: (symbol: string, market: MarketType) => void;
  onFocusAddHolding?: () => void;
}

type AllocationDimension = 'sector' | 'holding' | 'market';
type ReturnDisplayMode = 'cumulative' | 'daily';
type ReturnMetricMode = 'percent' | 'currency';

interface AllocationBucket {
  key: string;
  label: string;
  sublabel: string;
  value: number;
  invested: number;
  pnl: number;
  returnPct: number;
  weight: number;
  count: number;
  color: string;
  holdingIds: string[];
  primarySymbol?: string;
  primaryMarket?: MarketType;
}

interface ReturnChartPoint {
  date: string;
  label: string;
  totalValue: number;
  investedValue: number;
  netPnL: number;
  costReturnPct: number;
  cumulativeReturnPct: number;
  dailyReturnPct: number;
  dailyPnLDelta: number;
}

const ALLOCATION_PALETTE = [
  '#2563eb', // Blue
  '#0d9488', // Teal
  '#f59e0b', // Amber
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#ec4899', // Pink
  '#f97316', // Orange
  '#10b981', // Emerald
  '#6366f1', // Indigo
  '#64748b', // Slate
];

const MARKET_LABELS: Record<MarketType, string> = {
  NSE: 'NSE Equities',
  BSE: 'BSE Equities',
  US: 'US Equities',
  INDEX: 'Indices & ETFs',
};

const cleanSymbol = (sym: string): string =>
  sym.toUpperCase().replace(/\.(NS|BO)$/i, '').trim();

const formatCompactRupees = (val: number): string => {
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}k`;
  return `${sign}₹${abs.toFixed(0)}`;
};

const formatRupees = (val: number): string =>
  `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatSignedRupees = (val: number): string => {
  const abs = Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${val >= 0 ? '+' : '-'}₹${abs}`;
};

const formatSignedPct = (val: number, digits = 2): string =>
  `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;

export const PortfolioPerformanceBreakdown: React.FC<PortfolioPerformanceBreakdownProps> = ({
  holdings,
  rawHoldings,
  liveQuotes,
  isLoadingQuotes = false,
  isLoadingSectors = false,
  theme,
  onSelectStock,
  onFocusAddHolding,
}) => {
  const gradUid = useId().replace(/:/g, '');
  const [range, setRange] = useState<PortfolioTrendRange>('1M');
  const [displayMode, setDisplayMode] = useState<ReturnDisplayMode>('cumulative');
  const [metricMode, setMetricMode] = useState<ReturnMetricMode>('percent');
  const [dimension, setDimension] = useState<AllocationDimension>('sector');
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [hoveredBucketKey, setHoveredBucketKey] = useState<string | null>(null);

  const isDark =
    theme === 'Dark' ||
    (theme === undefined &&
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark'));

  const { buckets, totalPortfolioValue } = useMemo(() => {
    if (holdings.length === 0) {
      return { buckets: [] as AllocationBucket[], totalPortfolioValue: 0 };
    }

    const total = holdings.reduce(
      (acc, h) => acc + (Number.isFinite(h.current) && h.current > 0 ? h.current : 0),
      0
    );

    const grouped = new Map<
      string,
      {
        label: string;
        value: number;
        invested: number;
        pnl: number;
        holdingIds: string[];
        symbols: Set<string>;
        primarySymbol?: string;
        primaryMarket?: MarketType;
      }
    >();

    for (const h of holdings) {
      const sym = cleanSymbol(h.symbol);
      const val = Number.isFinite(h.current) && h.current > 0 ? h.current : 0;
      const inv = Number.isFinite(h.invested) && h.invested > 0 ? h.invested : 0;

      let key: string;
      let label: string;

      if (dimension === 'sector') {
        const sec = resolveHoldingSector(h.symbol, h.market, h.sector);
        key = `sector:${sec}`;
        label = sec;
      } else if (dimension === 'holding') {
        key = `holding:${sym}`;
        label = sym;
      } else {
        key = `market:${h.market}`;
        label = MARKET_LABELS[h.market] || h.market;
      }

      const existing = grouped.get(key);
      if (existing) {
        existing.value += val;
        existing.invested += inv;
        existing.pnl += h.pnl;
        existing.holdingIds.push(h.id);
        existing.symbols.add(sym);
      } else {
        grouped.set(key, {
          label,
          value: val,
          invested: inv,
          pnl: h.pnl,
          holdingIds: [h.id],
          symbols: new Set([sym]),
          primarySymbol: sym,
          primaryMarket: h.market,
        });
      }
    }

    const sorted: AllocationBucket[] = Array.from(grouped.entries())
      .map(([key, g]) => {
        const returnPct = g.invested > 0 ? (g.pnl / g.invested) * 100 : 0;
        const symbolCount = g.symbols.size;
        const sublabel =
          dimension === 'holding'
            ? resolveHoldingSector(g.primarySymbol || g.label, g.primaryMarket || 'NSE', holdings.find((h) => cleanSymbol(h.symbol) === g.primarySymbol)?.sector)
            : `${symbolCount} ${symbolCount === 1 ? 'stock' : 'stocks'}`;

        return {
          key,
          label: g.label,
          sublabel,
          value: Number(g.value.toFixed(2)),
          invested: Number(g.invested.toFixed(2)),
          pnl: Number(g.pnl.toFixed(2)),
          returnPct: Number(returnPct.toFixed(2)),
          weight: total > 0 ? (g.value / total) * 100 : 0,
          count: symbolCount,
          color: '#64748b',
          holdingIds: g.holdingIds,
          primarySymbol: g.primarySymbol,
          primaryMarket: g.primaryMarket,
        };
      })
      .sort((a, b) => b.value - a.value);

    sorted.forEach((b, idx) => {
      b.color =
        b.label === 'Other'
          ? '#64748b'
          : ALLOCATION_PALETTE[idx % (ALLOCATION_PALETTE.length - 1)];
    });

    return { buckets: sorted, totalPortfolioValue: total };
  }, [holdings, dimension]);

  const activeBucket = useMemo(
    () => (selectedBucketKey ? buckets.find((b) => b.key === selectedBucketKey) ?? null : null),
    [selectedBucketKey, buckets]
  );

  const focusedBucket = useMemo(() => {
    if (hoveredBucketKey) {
      return buckets.find((b) => b.key === hoveredBucketKey) ?? activeBucket;
    }
    return activeBucket;
  }, [hoveredBucketKey, buckets, activeBucket]);

  const filteredRawHoldings = useMemo(() => {
    if (!activeBucket) return rawHoldings;
    const idSet = new Set(activeBucket.holdingIds);
    return rawHoldings.filter((h) => idSet.has(h.id));
  }, [rawHoldings, activeBucket]);

  const returnAnalysis = useMemo(() => {
    const emptyPaper = { cash: 0, initialCash: 0, positions: {}, history: [] };
    const trend = buildPortfolioValueTrend({
      holdings: filteredRawHoldings,
      journalTrades: [],
      paperAccount: emptyPaper,
      liveQuotes,
      scope: 'holdings',
      range,
    });

    const pts = trend.points;
    if (pts.length === 0) {
      return {
        series: [] as ReturnChartPoint[],
        periodReturnPct: 0,
        periodPnLDelta: 0,
        totalReturnPct: 0,
        totalPnL: 0,
        winRatePct: 0,
        positiveDays: 0,
        trackedDays: 0,
        bestDayPct: 0,
        worstDayPct: 0,
        maxDrawdownPct: 0,
        reconstructedFromMarketBars: false,
      };
    }

    const baseReturnFactor = 1 + pts[0].returnPct / 100;
    const useRelativeWindow = range !== 'ALL' && baseReturnFactor > 0.05;

    let positiveDays = 0;
    let trackedDays = 0;
    let bestDayPct = -Infinity;
    let worstDayPct = Infinity;

    const series: ReturnChartPoint[] = pts.map((pt, idx) => {
      const prev = idx > 0 ? pts[idx - 1] : null;
      const cumulativeReturnPct = useRelativeWindow
        ? ((1 + pt.returnPct / 100) / baseReturnFactor - 1) * 100
        : pt.returnPct;

      let dailyReturnPct = 0;
      let dailyPnLDelta = 0;
      if (prev) {
        dailyPnLDelta = pt.netPnL - prev.netPnL;
        const prevFactor = 1 + prev.returnPct / 100;
        if (prevFactor > 0.05) {
          dailyReturnPct = ((1 + pt.returnPct / 100) / prevFactor - 1) * 100;
        } else if (prev.totalValue > 0) {
          dailyReturnPct = ((pt.totalValue - prev.totalValue) / prev.totalValue) * 100;
        }
        trackedDays++;
        if (dailyReturnPct >= 0) positiveDays++;
        if (dailyReturnPct > bestDayPct) bestDayPct = dailyReturnPct;
        if (dailyReturnPct < worstDayPct) worstDayPct = dailyReturnPct;
      }

      return {
        date: pt.date,
        label: pt.label,
        totalValue: pt.totalValue,
        investedValue: pt.investedValue,
        netPnL: pt.netPnL,
        costReturnPct: pt.returnPct,
        cumulativeReturnPct: Number(cumulativeReturnPct.toFixed(2)),
        dailyReturnPct: Number(dailyReturnPct.toFixed(2)),
        dailyPnLDelta: Number(dailyPnLDelta.toFixed(2)),
      };
    });

    const first = series[0];
    const latest = series[series.length - 1];
    const periodPnLDelta = latest.netPnL - first.netPnL;
    const periodReturnPct = useRelativeWindow
      ? latest.cumulativeReturnPct
      : latest.costReturnPct;

    return {
      series,
      periodReturnPct: Number(periodReturnPct.toFixed(2)),
      periodPnLDelta: Number(periodPnLDelta.toFixed(2)),
      totalReturnPct: Number(trend.latestReturnPct.toFixed(2)),
      totalPnL: Number(trend.latestPnL.toFixed(2)),
      winRatePct: trackedDays > 0 ? Math.round((positiveDays / trackedDays) * 100) : 0,
      positiveDays,
      trackedDays,
      bestDayPct: Number.isFinite(bestDayPct) ? Number(bestDayPct.toFixed(2)) : 0,
      worstDayPct: Number.isFinite(worstDayPct) ? Number(worstDayPct.toFixed(2)) : 0,
      maxDrawdownPct: trend.maxDrawdownPct,
      reconstructedFromMarketBars: trend.reconstructedFromMarketBars,
    };
  }, [filteredRawHoldings, liveQuotes, range]);

  const contributors = useMemo(() => {
    if (holdings.length < 2) return null;
    const bySym = new Map<
      string,
      { symbol: string; market: MarketType; invested: number; current: number; pnl: number }
    >();
    for (const h of holdings) {
      const sym = cleanSymbol(h.symbol);
      const prev = bySym.get(sym);
      if (prev) {
        prev.invested += h.invested;
        prev.current += h.current;
        prev.pnl += h.pnl;
      } else {
        bySym.set(sym, {
          symbol: sym,
          market: h.market,
          invested: h.invested,
          current: h.current,
          pnl: h.pnl,
        });
      }
    }
    const list = Array.from(bySym.values())
      .map((s) => ({
        ...s,
        returnPct: s.invested > 0 ? (s.pnl / s.invested) * 100 : 0,
        weight: totalPortfolioValue > 0 ? (s.current / totalPortfolioValue) * 100 : 0,
      }))
      .sort((a, b) => b.returnPct - a.returnPct);

    if (list.length < 2) return null;
    return {
      best: list[0],
      worst: list[list.length - 1],
    };
  }, [holdings, totalPortfolioValue]);

  // Active series field & dynamic zero-split gradient offset
  const activeDataKey: keyof ReturnChartPoint =
    displayMode === 'cumulative'
      ? metricMode === 'percent'
        ? 'cumulativeReturnPct'
        : 'netPnL'
      : metricMode === 'percent'
        ? 'dailyReturnPct'
        : 'dailyPnLDelta';

  const { zeroSplitOffset, yDomain } = useMemo(() => {
    const vals = returnAnalysis.series.map((p) => Number(p[activeDataKey]) || 0);
    if (vals.length === 0) {
      return { zeroSplitOffset: 0.5, yDomain: [-1, 1] as [number, number] };
    }
    const minVal = Math.min(...vals, 0);
    const maxVal = Math.max(...vals, 0);
    if (minVal === maxVal) {
      return { zeroSplitOffset: 0.5, yDomain: [-1, 1] as [number, number] };
    }
    const span = maxVal - minVal;
    const pad = span * 0.14;
    const lo = minVal - pad;
    const hi = maxVal + pad;

    let offset = 0.5;
    if (maxVal <= 0) offset = 0;
    else if (minVal >= 0) offset = 1;
    else offset = maxVal / (maxVal - minVal);

    return {
      zeroSplitOffset: Math.max(0, Math.min(1, offset)),
      yDomain: [Number(lo.toFixed(2)), Number(hi.toFixed(2))] as [number, number],
    };
  }, [returnAnalysis.series, activeDataKey]);

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const cursorStroke = isDark ? '#475569' : '#94a3b8';
  const zeroLineStroke = isDark ? '#475569' : '#cbd5e1';

  const headlineMetricValue =
    metricMode === 'percent'
      ? formatSignedPct(returnAnalysis.periodReturnPct)
      : formatSignedRupees(range === 'ALL' ? returnAnalysis.totalPnL : returnAnalysis.periodPnLDelta);

  const headlineIsPositive =
    metricMode === 'percent'
      ? returnAnalysis.periodReturnPct >= 0
      : (range === 'ALL' ? returnAnalysis.totalPnL : returnAnalysis.periodPnLDelta) >= 0;

  const handleSwitchDimension = (next: AllocationDimension) => {
    setDimension(next);
    setSelectedBucketKey(null);
    setHoveredBucketKey(null);
  };

  const handleToggleBucket = (key: string) => {
    setSelectedBucketKey((prev) => (prev === key ? null : key));
  };

  if (holdings.length === 0) {
    return (
      <section
        aria-label="Portfolio Performance Breakdown"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 text-center space-y-3"
      >
        <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 mx-auto flex items-center justify-center">
          <BarChart3 className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-md mx-auto">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Performance &amp; Asset Allocation Breakdown
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Add your holdings to explore interactive historical returns across 1W, 1M, 3M, and All-Time ranges alongside clickable sector, stock, and market allocation weights.
          </p>
        </div>
        {onFocusAddHolding && (
          <div className="pt-1">
            <button
              type="button"
              onClick={onFocusAddHolding}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Add First Holding</span>
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Portfolio Performance Breakdown"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Performance Breakdown
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              <span aria-hidden="true">· </span>
              Historical returns &amp; asset allocation
              {isLoadingQuotes ? ' · Syncing quotes...' : ''}
            </span>
          </div>

          {activeBucket && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Filtered to</span>
              <span className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: activeBucket.color }}
                />
                {activeBucket.label}
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                ({activeBucket.weight.toFixed(1)}% weight)
              </span>
              <button
                type="button"
                onClick={() => setSelectedBucketKey(null)}
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div
            role="group"
            aria-label="Chart view style"
            className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200/80 dark:border-slate-700/80"
          >
            {(
              [
                { id: 'cumulative', label: 'Cumulative' },
                { id: 'daily', label: 'Daily Bars' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDisplayMode(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  displayMode === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Return unit"
            className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200/80 dark:border-slate-700/80"
          >
            {(
              [
                { id: 'percent', label: 'Return %' },
                { id: 'currency', label: 'P/L ₹' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetricMode(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  metricMode === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Historical return range"
            className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200/80 dark:border-slate-700/80"
          >
            {(['1W', '1M', '3M', 'ALL'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  range === r
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-100 dark:divide-slate-800">
        <div className="xl:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-5 min-w-0">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {activeBucket ? `${activeBucket.label} · ` : 'Portfolio · '}
                {range === 'ALL' ? 'Overall Return vs Cost Basis' : `${range} Historical Return`}
              </div>
              <div className="flex items-baseline gap-3 flex-wrap">
                <span
                  className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight ${
                    headlineIsPositive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {headlineMetricValue}
                </span>

                <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                  {headlineIsPositive ? (
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  )}
                  <span>
                    {metricMode === 'percent'
                      ? formatSignedRupees(
                          range === 'ALL' ? returnAnalysis.totalPnL : returnAnalysis.periodPnLDelta
                        )
                      : formatSignedPct(returnAnalysis.periodReturnPct)}
                  </span>
                </span>
              </div>
            </div>

            {returnAnalysis.series.length > 1 && (
              <div className="text-right text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <div>
                  {formatTrendDateFull(returnAnalysis.series[0].date)} –{' '}
                  {formatTrendDateFull(returnAnalysis.series[returnAnalysis.series.length - 1].date)}
                </div>
                <div className="mt-0.5">
                  {returnAnalysis.series.length} sessions ·{' '}
                  {displayMode === 'cumulative' ? 'Zero-indexed curve' : 'Session-by-session'}
                </div>
              </div>
            )}
          </div>

          <div className="h-[268px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={returnAnalysis.series}
                margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
              >
                <defs>
                  <linearGradient id={`retStroke_${gradUid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset={zeroSplitOffset} stopColor="#10b981" stopOpacity={1} />
                    <stop offset={zeroSplitOffset} stopColor="#f43f5e" stopOpacity={1} />
                  </linearGradient>
                  <linearGradient id={`retFill_${gradUid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={isDark ? 0.28 : 0.2} />
                    <stop offset={zeroSplitOffset} stopColor="#10b981" stopOpacity={0.02} />
                    <stop offset={zeroSplitOffset} stopColor="#f43f5e" stopOpacity={0.02} />
                    <stop offset="100%" stopColor="#f43f5e" stopOpacity={isDark ? 0.28 : 0.2} />
                  </linearGradient>
                </defs>

                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />

                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: axisTickColor }}
                  tickLine={false}
                  axisLine={{ stroke: gridStroke }}
                  minTickGap={26}
                />

                <YAxis
                  domain={yDomain}
                  tick={{ fontSize: 11, fill: axisTickColor }}
                  tickLine={false}
                  axisLine={false}
                  width={68}
                  tickFormatter={(v: number) =>
                    metricMode === 'percent'
                      ? `${v > 0 ? '+' : ''}${v.toFixed(1)}%`
                      : formatCompactRupees(v)
                  }
                />

                <ReferenceLine y={0} stroke={zeroLineStroke} strokeWidth={1.25} strokeDasharray="4 4" />

                <Tooltip
                  cursor={{
                    stroke: cursorStroke,
                    strokeDasharray: '3 3',
                    strokeWidth: 1,
                    fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)',
                  }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as ReturnChartPoint;
                    const cumPos = pt.cumulativeReturnPct >= 0;
                    const dayPos = pt.dailyReturnPct >= 0;
                    const pnlPos = pt.netPnL >= 0;

                    return (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm p-3.5 shadow-lg text-xs space-y-2 min-w-[235px]">
                        <div className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1.5 flex items-center justify-between gap-3">
                          <span>{formatTrendDateFull(pt.date)}</span>
                          <span className="text-[10px] font-medium text-slate-400">
                            {activeBucket ? activeBucket.label : 'All Holdings'}
                          </span>
                        </div>

                        <div className="space-y-1 font-mono tabular-nums">
                          <div className="flex items-center justify-between gap-4">
                            <span className="font-sans text-slate-500 dark:text-slate-400">
                              {range === 'ALL' ? 'Cumulative Return' : `${range} Return`}
                            </span>
                            <span
                              className={`font-bold ${
                                cumPos
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {formatSignedPct(pt.cumulativeReturnPct)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-4">
                            <span className="font-sans text-slate-500 dark:text-slate-400">
                              Session Change
                            </span>
                            <span
                              className={`font-semibold ${
                                dayPos
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {formatSignedPct(pt.dailyReturnPct)} ({formatSignedRupees(pt.dailyPnLDelta)})
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
                            <span className="font-sans text-slate-500 dark:text-slate-400">
                              Portfolio Value
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {formatRupees(pt.totalValue)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-4">
                            <span className="font-sans text-slate-500 dark:text-slate-400">
                              Net P/L vs Cost
                            </span>
                            <span
                              className={`font-semibold ${
                                pnlPos
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {formatSignedRupees(pt.netPnL)} ({formatSignedPct(pt.costReturnPct)})
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />

                {displayMode === 'cumulative' ? (
                  <Area
                    type="monotone"
                    dataKey={activeDataKey}
                    stroke={`url(#retStroke_${gradUid})`}
                    strokeWidth={2.4}
                    fill={`url(#retFill_${gradUid})`}
                    dot={false}
                    activeDot={{
                      r: 4.5,
                      stroke: headlineIsPositive ? '#10b981' : '#f43f5e',
                      strokeWidth: 2,
                      fill: isDark ? '#0f172a' : '#ffffff',
                    }}
                    isAnimationActive={false}
                  />
                ) : (
                  <Bar dataKey={activeDataKey} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false}>
                    {returnAnalysis.series.map((pt) => {
                      const val = Number(pt[activeDataKey]) || 0;
                      return (
                        <Cell
                          key={pt.date}
                          fill={val >= 0 ? '#10b981' : '#f43f5e'}
                          fillOpacity={0.85}
                        />
                      );
                    })}
                  </Bar>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Overall Return
              </div>
              <div
                className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${
                  returnAnalysis.totalReturnPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatSignedPct(returnAnalysis.totalReturnPct)}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Positive Sessions
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {returnAnalysis.trackedDays > 0
                  ? `${returnAnalysis.winRatePct}% (${returnAnalysis.positiveDays}/${returnAnalysis.trackedDays})`
                  : '—'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Best / Worst Day
              </div>
              <div className="text-sm font-bold font-mono tabular-nums mt-0.5 flex items-center gap-1.5">
                {returnAnalysis.trackedDays > 0 ? (
                  <>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {formatSignedPct(returnAnalysis.bestDayPct, 1)}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">/</span>
                    <span className="text-rose-600 dark:text-rose-400">
                      {formatSignedPct(returnAnalysis.worstDayPct, 1)}
                    </span>
                  </>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Max Drawdown
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {returnAnalysis.maxDrawdownPct > 0
                  ? `-${returnAnalysis.maxDrawdownPct.toFixed(2)}%`
                  : '0.00%'}
              </div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-4 min-w-0">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <PieChartIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Asset Allocation</span>
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {isLoadingSectors && dimension === 'sector'
                  ? 'Resolving live sectors...'
                  : 'Click any slice to isolate its historical return'}
              </p>
            </div>

            <div
              role="group"
              aria-label="Allocation breakdown dimension"
              className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200/80 dark:border-slate-700/80"
            >
              {(
                [
                  { id: 'sector', label: 'Sector' },
                  { id: 'holding', label: 'Holding' },
                  { id: 'market', label: 'Market' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSwitchDimension(opt.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dimension === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative h-[196px] w-full flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={buckets}
                  dataKey="value"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius="62%"
                  outerRadius="88%"
                  paddingAngle={buckets.length > 1 ? 2.5 : 0}
                  cornerRadius={4}
                  stroke={isDark ? '#0f172a' : '#ffffff'}
                  strokeWidth={1.5}
                  isAnimationActive={false}
                  onMouseEnter={(_, idx) => {
                    if (buckets[idx]) setHoveredBucketKey(buckets[idx].key);
                  }}
                  onMouseLeave={() => setHoveredBucketKey(null)}
                  onClick={(_, idx) => {
                    if (buckets[idx]) handleToggleBucket(buckets[idx].key);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {buckets.map((entry) => {
                    const isActive = selectedBucketKey === entry.key;
                    const isHovered = hoveredBucketKey === entry.key;
                    const dimmed =
                      (selectedBucketKey && !isActive && !isHovered) ||
                      (!selectedBucketKey && hoveredBucketKey && !isHovered);
                    return (
                      <Cell
                        key={entry.key}
                        fill={entry.color}
                        fillOpacity={dimmed ? 0.3 : 1}
                        style={{ transition: 'fill-opacity 150ms ease' }}
                      />
                    );
                  })}
                </Pie>

                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0].payload as AllocationBucket;
                    const isPos = item.pnl >= 0;
                    return (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm p-3 shadow-lg text-xs space-y-1.5 min-w-[195px]">
                        <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate">{item.label}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3 font-mono tabular-nums">
                          <span className="font-sans text-slate-500 dark:text-slate-400">Weight</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {item.weight.toFixed(1)}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3 font-mono tabular-nums">
                          <span className="font-sans text-slate-500 dark:text-slate-400">Value</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {formatRupees(item.value)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3 font-mono tabular-nums">
                          <span className="font-sans text-slate-500 dark:text-slate-400">Return</span>
                          <span
                            className={`font-semibold ${
                              isPos
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatSignedPct(item.returnPct)} ({formatSignedRupees(item.pnl)})
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                          Click slice to {selectedBucketKey === item.key ? 'show all' : 'filter returns'}
                        </div>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              {focusedBucket ? (
                <>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 max-w-[115px] truncate">
                    {focusedBucket.label}
                  </span>
                  <span className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white leading-tight">
                    {focusedBucket.weight.toFixed(1)}%
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-semibold ${
                      focusedBucket.returnPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatSignedPct(focusedBucket.returnPct, 1)}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Total Value
                  </span>
                  <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white leading-tight">
                    {formatCompactRupees(totalPortfolioValue)}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {buckets.length} {buckets.length === 1 ? 'group' : 'groups'}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[188px] overflow-y-auto pr-1 custom-scrollbar">
            {buckets.map((bucket) => {
              const isSelected = selectedBucketKey === bucket.key;
              const isPos = bucket.returnPct >= 0;
              return (
                <div
                  key={bucket.key}
                  onMouseEnter={() => setHoveredBucketKey(bucket.key)}
                  onMouseLeave={() => setHoveredBucketKey(null)}
                  className={`py-2 px-2 rounded-lg transition-colors flex items-center justify-between gap-2.5 ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleBucket(bucket.key)}
                    className="flex-1 min-w-0 text-left flex items-center gap-2.5 cursor-pointer"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: bucket.color }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {bucket.label}
                        </span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                          · {bucket.sublabel}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-opacity"
                          style={{
                            width: `${Math.max(2, Math.min(100, bucket.weight))}%`,
                            backgroundColor: bucket.color,
                          }}
                        />
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {bucket.weight.toFixed(1)}%
                      </div>
                      <div
                        className={`text-[11px] font-semibold ${
                          isPos
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedPct(bucket.returnPct, 1)}
                      </div>
                    </div>

                    {dimension === 'holding' && bucket.primarySymbol && bucket.primaryMarket && (
                      <button
                        type="button"
                        onClick={() => onSelectStock(bucket.primarySymbol!, bucket.primaryMarket!)}
                        title={`Open ${bucket.primarySymbol} chart`}
                        aria-label={`Open ${bucket.primarySymbol} chart`}
                        className="p-1 rounded text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {contributors && (
        <div className="px-5 sm:px-6 py-3 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4 flex-wrap">
            <button
              type="button"
              onClick={() => onSelectStock(contributors.best.symbol, contributors.best.market)}
              className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              <span className="text-slate-400 dark:text-slate-500">Top Contributor:</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {contributors.best.symbol}
              </span>
              <span className="font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                {formatSignedPct(contributors.best.returnPct)}
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                ({contributors.best.weight.toFixed(1)}% weight)
              </span>
            </button>

            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 hidden sm:inline">
              ·
            </span>

            <button
              type="button"
              onClick={() => onSelectStock(contributors.worst.symbol, contributors.worst.market)}
              className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              <span className="text-slate-400 dark:text-slate-500">Lagging:</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {contributors.worst.symbol}
              </span>
              <span
                className={`font-mono tabular-nums font-bold ${
                  contributors.worst.returnPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatSignedPct(contributors.worst.returnPct)}
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                ({contributors.worst.weight.toFixed(1)}% weight)
              </span>
            </button>
          </div>

          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            {returnAnalysis.reconstructedFromMarketBars
              ? 'Historical returns reconstructed from daily market closes'
              : 'Historical returns calculated from holding dates & daily closes'}
          </span>
        </div>
      )}
    </section>
  );
};

export default PortfolioPerformanceBreakdown;
