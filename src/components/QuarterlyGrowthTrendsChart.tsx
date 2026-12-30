import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  ComposedChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Activity,
  BarChart3,
  Layers,
  Percent,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import type { QuarterlyFinancialRow } from '../utils/stockApi';

export interface QuarterlyGrowthTrendsChartProps {
  symbol: string;
  companyName?: string;
  quarters: QuarterlyFinancialRow[];
  currency: string;
  currencySymbol: string;
  compact?: boolean;
}

type VizMode = 'growth' | 'composed' | 'indexed';
type GrowthBasis = 'yoy' | 'qoq';
type SeriesFilter = 'both' | 'revenue' | 'profit';

interface ChartDatum {
  period: string;
  asOfDate: string;
  revenueRaw: number | null;
  netProfitRaw: number | null;
  revenueScaled: number | null;
  netProfitScaled: number | null;
  revenueYoYPct: number | null;
  netProfitYoYPct: number | null;
  revenueQoQPct: number | null;
  netProfitQoQPct: number | null;
  revenueGrowthActive: number | null;
  netProfitGrowthActive: number | null;
  netMarginPct: number | null;
  operatingMarginPct: number | null;
  epsActual: number | null;
  revenueIndexed: number | null;
  netProfitIndexed: number | null;
}

function toChartUnit(val: number | null, currency: string): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  return currency === 'INR'
    ? Number((val / 1e7).toFixed(2))
    : Number((val / 1e6).toFixed(2));
}

function formatMoneyCompact(val: number | null | undefined, currency: string, currSym: string): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (currency === 'INR') {
    const cr = abs / 1e7;
    if (cr >= 1) return `${sign}${currSym}${cr.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr`;
    const lk = abs / 1e5;
    return `${sign}${currSym}${lk.toLocaleString('en-IN', { maximumFractionDigits: 1 })} L`;
  }
  if (abs >= 1e9) return `${sign}${currSym}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${currSym}${(abs / 1e6).toFixed(1)}M`;
  return `${sign}${currSym}${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function formatSignedPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

function meanOf(nums: Array<number | null>): number | null {
  const valid = nums.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return Number((valid.reduce((s, v) => s + v, 0) / valid.length).toFixed(1));
}

export const QuarterlyGrowthTrendsChart: React.FC<QuarterlyGrowthTrendsChartProps> = ({
  symbol,
  companyName,
  quarters,
  currency,
  currencySymbol,
  compact = false,
}) => {
  const [vizMode, setVizMode] = useState<VizMode>('growth');
  const [growthBasis, setGrowthBasis] = useState<GrowthBasis>('yoy');
  const [seriesFilter, setSeriesFilter] = useState<SeriesFilter>('both');
  const [showMarginOverlay, setShowMarginOverlay] = useState<boolean>(false);
  const [pinnedPeriod, setPinnedPeriod] = useState<string | null>(null);

  const showRevenue = seriesFilter === 'both' || seriesFilter === 'revenue';
  const showProfit = seriesFilter === 'both' || seriesFilter === 'profit';

  const unitLabel = currency === 'INR' ? '₹ Cr' : '$M';

  const last8Quarters = useMemo(() => {
    const chronological = [...quarters].reverse();
    return chronological.slice(-8);
  }, [quarters]);

  const hasAnyYoY = useMemo(
    () => last8Quarters.some((q) => q.revenueYoYPct !== null || q.netProfitYoYPct !== null),
    [last8Quarters]
  );

  const effectiveBasis: GrowthBasis = growthBasis === 'yoy' && !hasAnyYoY ? 'qoq' : growthBasis;

  const chartData = useMemo<ChartDatum[]>(() => {
    const baseRev = last8Quarters.find((q) => q.revenue !== null && q.revenue > 0)?.revenue ?? null;
    const baseProfit =
      last8Quarters.find((q) => q.netProfit !== null && q.netProfit > 0)?.netProfit ?? null;

    return last8Quarters.map((q) => {
      const revenueGrowthActive = effectiveBasis === 'yoy' ? q.revenueYoYPct : q.revenueQoQPct;
      const netProfitGrowthActive =
        effectiveBasis === 'yoy' ? q.netProfitYoYPct : q.netProfitQoQPct;

      return {
        period: q.period,
        asOfDate: q.asOfDate,
        revenueRaw: q.revenue,
        netProfitRaw: q.netProfit,
        revenueScaled: toChartUnit(q.revenue, currency),
        netProfitScaled: toChartUnit(q.netProfit, currency),
        revenueYoYPct: q.revenueYoYPct,
        netProfitYoYPct: q.netProfitYoYPct,
        revenueQoQPct: q.revenueQoQPct,
        netProfitQoQPct: q.netProfitQoQPct,
        revenueGrowthActive,
        netProfitGrowthActive,
        netMarginPct: q.netMarginPct,
        operatingMarginPct: q.operatingMarginPct,
        epsActual: q.epsActual,
        revenueIndexed:
          baseRev && q.revenue !== null
            ? Number(((q.revenue / baseRev) * 100).toFixed(1))
            : null,
        netProfitIndexed:
          baseProfit && q.netProfit !== null
            ? Number(((q.netProfit / baseProfit) * 100).toFixed(1))
            : null,
      };
    });
  }, [last8Quarters, currency, effectiveBasis]);

  const trendStats = useMemo(() => {
    const first = chartData[0] || null;
    const latest = chartData[chartData.length - 1] || null;

    const revSpanGrowthPct =
      first?.revenueRaw && latest?.revenueRaw && first.revenueRaw > 0
        ? Number((((latest.revenueRaw - first.revenueRaw) / first.revenueRaw) * 100).toFixed(1))
        : null;

    const profitSpanGrowthPct =
      first?.netProfitRaw !== null &&
      first?.netProfitRaw !== undefined &&
      latest?.netProfitRaw !== null &&
      latest?.netProfitRaw !== undefined &&
      Math.abs(first.netProfitRaw) > 1e-6
        ? Number(
            (
              ((latest.netProfitRaw - first.netProfitRaw) / Math.abs(first.netProfitRaw)) *
              100
            ).toFixed(1)
          )
        : null;

    const avgRevGrowth = meanOf(chartData.map((d) => d.revenueGrowthActive));
    const avgProfitGrowth = meanOf(chartData.map((d) => d.netProfitGrowthActive));

    const positiveRevQuarters = chartData.filter(
      (d) => d.revenueGrowthActive !== null && d.revenueGrowthActive > 0
    ).length;
    const trackedRevQuarters = chartData.filter((d) => d.revenueGrowthActive !== null).length;

    const marginDeltaBps =
      first?.netMarginPct !== null &&
      first?.netMarginPct !== undefined &&
      latest?.netMarginPct !== null &&
      latest?.netMarginPct !== undefined
        ? Math.round((latest.netMarginPct - first.netMarginPct) * 100)
        : null;

    return {
      first,
      latest,
      revSpanGrowthPct,
      profitSpanGrowthPct,
      avgRevGrowth,
      avgProfitGrowth,
      positiveRevQuarters,
      trackedRevQuarters,
      marginDeltaBps,
    };
  }, [chartData]);

  const activeSnapshot = useMemo(() => {
    if (chartData.length === 0) return null;
    if (pinnedPeriod) {
      const hit = chartData.find((d) => d.period === pinnedPeriod);
      if (hit) return hit;
    }
    return chartData[chartData.length - 1];
  }, [chartData, pinnedPeriod]);

  if (chartData.length === 0) return null;

  const basisLabel = effectiveBasis === 'yoy' ? 'YoY' : 'QoQ';
  const spanLabel = `${chartData[0].period} → ${chartData[chartData.length - 1].period}`;

  const handleChartClick = (state: any) => {
    const clicked = state?.activePayload?.[0]?.payload as ChartDatum | undefined;
    if (clicked?.period) {
      setPinnedPeriod(clicked.period);
    }
  };

  const renderTooltip = ({ active, payload }: { active?: boolean; payload?: any[] }) => {
    if (!active || !payload || payload.length === 0) return null;
    const item = payload[0].payload as ChartDatum;
    return (
      <div className="bg-slate-900/95 text-white p-3.5 rounded-xl border border-slate-700/80 shadow-2xl text-xs space-y-2 backdrop-blur-md min-w-[235px]">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
          <span className="font-extrabold text-cyan-400 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            {item.period}
          </span>
          <span className="text-[10px] font-mono text-slate-400">{symbol}</span>
        </div>

        <div className="space-y-1.5 font-mono tabular-nums">
          {showRevenue && (
            <>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-400 font-sans">Revenue</span>
                <span className="font-bold text-white">
                  {formatMoneyCompact(item.revenueRaw, currency, currencySymbol)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 text-[11px]">
                <span className="text-blue-300 font-sans">Revenue Growth ({basisLabel})</span>
                <span
                  className={
                    (item.revenueGrowthActive ?? 0) >= 0
                      ? 'text-emerald-400 font-bold'
                      : 'text-rose-400 font-bold'
                  }
                >
                  {formatSignedPct(item.revenueGrowthActive)}
                </span>
              </div>
            </>
          )}

          {showProfit && (
            <>
              <div
                className={`${
                  showRevenue ? 'pt-1 border-t border-slate-800/80 ' : ''
                }flex items-center justify-between gap-4`}
              >
                <span className="text-slate-400 font-sans">Net Profit</span>
                <span className="font-bold text-white">
                  {formatMoneyCompact(item.netProfitRaw, currency, currencySymbol)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 text-[11px]">
                <span className="text-emerald-300 font-sans">Net Profit Growth ({basisLabel})</span>
                <span
                  className={
                    (item.netProfitGrowthActive ?? 0) >= 0
                      ? 'text-emerald-400 font-bold'
                      : 'text-rose-400 font-bold'
                  }
                >
                  {formatSignedPct(item.netProfitGrowthActive)}
                </span>
              </div>
            </>
          )}

          <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between gap-4 text-[11px]">
            <span className="text-slate-400 font-sans">Net Margin / EPS</span>
            <span className="text-amber-300 font-semibold">
              {item.netMarginPct !== null ? `${item.netMarginPct.toFixed(1)}%` : '—'}
              {item.epsActual !== null ? ` · ${currencySymbol}${item.epsActual.toFixed(2)}` : ''}
            </span>
          </div>

          {vizMode === 'indexed' && (
            <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between gap-4 text-[11px]">
              <span className="text-slate-400 font-sans">Indexed (Base = 100)</span>
              <span className="text-slate-200 font-semibold">
                {showRevenue ? `Rev ${item.revenueIndexed ?? '—'}` : ''}
                {showRevenue && showProfit ? ' · ' : ''}
                {showProfit ? `Profit ${item.netProfitIndexed ?? '—'}` : ''}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <section
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 sm:p-5 space-y-4"
      aria-label={`${symbol} 8-quarter revenue and net profit growth visualization`}
    >
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {symbol} — Revenue &amp; Net Profit Growth Trends
            </h4>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-600/12 text-blue-700 dark:text-blue-300 border border-blue-500/20">
              Last {chartData.length} Quarters ({spanLabel})
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {companyName ? `${companyName} · ` : ''}
            Compare quarterly top-line Revenue momentum against bottom-line Net Profit growth ({basisLabel}) and margin progression.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-xs">
            <button
              type="button"
              onClick={() => setVizMode('growth')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                vizMode === 'growth'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              Growth %
            </button>
            <button
              type="button"
              onClick={() => setVizMode('composed')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                vizMode === 'composed'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Bars + Growth
            </button>
            <button
              type="button"
              onClick={() => setVizMode('indexed')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                vizMode === 'indexed'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Indexed (100)
            </button>
          </div>

          {vizMode !== 'indexed' && (
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-xs">
              <button
                type="button"
                disabled={!hasAnyYoY}
                onClick={() => setGrowthBasis('yoy')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  effectiveBasis === 'yoy'
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Year-over-Year growth vs same quarter last year"
              >
                YoY %
              </button>
              <button
                type="button"
                onClick={() => setGrowthBasis('qoq')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                  effectiveBasis === 'qoq'
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Quarter-over-Quarter sequential growth"
              >
                QoQ %
              </button>
            </div>
          )}

          {vizMode === 'growth' && (
            <button
              type="button"
              onClick={() => setShowMarginOverlay((v) => !v)}
              aria-pressed={showMarginOverlay}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                showMarginOverlay
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400'
              }`}
            >
              <Percent className="w-3 h-3" />
              Net Margin
            </button>
          )}
        </div>
      </div>

      {!compact && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => setSeriesFilter((prev) => (prev === 'revenue' ? 'both' : 'revenue'))}
            className={`text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border space-y-1 transition-all cursor-pointer ${
              seriesFilter === 'revenue'
                ? 'border-blue-500 ring-1 ring-blue-500/30'
                : 'border-slate-200/80 dark:border-slate-800 hover:border-blue-400/60'
            }`}
            title="Click to isolate Revenue growth trend"
          >
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              {chartData.length}Q Revenue Expansion
            </span>
            <div
              className={`text-lg font-black font-mono tabular-nums flex items-center gap-1 ${
                (trendStats.revSpanGrowthPct ?? 0) >= 0
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {(trendStats.revSpanGrowthPct ?? 0) >= 0 ? (
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              ) : (
                <ArrowDownRight className="w-4 h-4 shrink-0" />
              )}
              <span>{formatSignedPct(trendStats.revSpanGrowthPct)}</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Latest {basisLabel}:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {formatSignedPct(trendStats.latest?.revenueGrowthActive)}
              </strong>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSeriesFilter((prev) => (prev === 'profit' ? 'both' : 'profit'))}
            className={`text-left p-3.5 rounded-xl bg-white dark:bg-slate-900 border space-y-1 transition-all cursor-pointer ${
              seriesFilter === 'profit'
                ? 'border-emerald-500 ring-1 ring-emerald-500/30'
                : 'border-slate-200/80 dark:border-slate-800 hover:border-emerald-400/60'
            }`}
            title="Click to isolate Net Profit growth trend"
          >
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              {chartData.length}Q Net Profit Expansion
            </span>
            <div
              className={`text-lg font-black font-mono tabular-nums flex items-center gap-1 ${
                (trendStats.profitSpanGrowthPct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {(trendStats.profitSpanGrowthPct ?? 0) >= 0 ? (
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              ) : (
                <ArrowDownRight className="w-4 h-4 shrink-0" />
              )}
              <span>{formatSignedPct(trendStats.profitSpanGrowthPct)}</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Latest {basisLabel}:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {formatSignedPct(trendStats.latest?.netProfitGrowthActive)}
              </strong>
            </div>
          </button>

          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Avg {basisLabel} Growth ({chartData.length}Q)
            </span>
            <div className="text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white flex flex-wrap items-baseline gap-2 pt-0.5">
              <span className="text-blue-600 dark:text-blue-400">
                Rev {formatSignedPct(trendStats.avgRevGrowth)}
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span className="text-emerald-600 dark:text-emerald-400">
                PAT {formatSignedPct(trendStats.avgProfitGrowth)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {trendStats.trackedRevQuarters > 0
                ? `${trendStats.positiveRevQuarters}/${trendStats.trackedRevQuarters} quarters positive Rev growth`
                : 'Growth consistency across window'}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Net Profit Margin Trend
            </span>
            <div className="text-lg font-black font-mono tabular-nums text-slate-900 dark:text-white flex items-baseline gap-2">
              <span>
                {trendStats.latest?.netMarginPct !== null &&
                trendStats.latest?.netMarginPct !== undefined
                  ? `${trendStats.latest.netMarginPct.toFixed(1)}%`
                  : 'N/A'}
              </span>
              {trendStats.marginDeltaBps !== null && (
                <span
                  className={`text-xs font-bold ${
                    trendStats.marginDeltaBps >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {trendStats.marginDeltaBps >= 0 ? '+' : ''}
                  {trendStats.marginDeltaBps} bps
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              From{' '}
              {trendStats.first?.netMarginPct !== null &&
              trendStats.first?.netMarginPct !== undefined
                ? `${trendStats.first.netMarginPct.toFixed(1)}%`
                : '—'}{' '}
              ({trendStats.first?.period})
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 sm:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="space-y-0.5">
            <span className="font-bold text-slate-800 dark:text-slate-200 block">
              {vizMode === 'growth' &&
                (seriesFilter === 'both'
                  ? `Quarterly Revenue vs Net Profit ${basisLabel} Growth Trend (%)`
                  : seriesFilter === 'revenue'
                  ? `Quarterly Revenue ${basisLabel} Growth Trend (%)`
                  : `Quarterly Net Profit ${basisLabel} Growth Trend (%)`)}
              {vizMode === 'composed' &&
                (seriesFilter === 'both'
                  ? `Quarterly Revenue & Net Profit (${unitLabel}) with ${basisLabel} Growth Overlay (%)`
                  : seriesFilter === 'revenue'
                  ? `Quarterly Revenue (${unitLabel}) with ${basisLabel} Growth Overlay (%)`
                  : `Quarterly Net Profit (${unitLabel}) with ${basisLabel} Growth Overlay (%)`)}
              {vizMode === 'indexed' &&
                (seriesFilter === 'both'
                  ? `Indexed Revenue & Net Profit Trajectory (${chartData[0].period} = 100 Base)`
                  : seriesFilter === 'revenue'
                  ? `Indexed Revenue Trajectory (${chartData[0].period} = 100 Base)`
                  : `Indexed Net Profit Trajectory (${chartData[0].period} = 100 Base)`)}
            </span>
            <span className="text-[11px] block">Click any quarter point to inspect snapshot below</span>
          </div>

          <div
            role="group"
            aria-label="Toggle revenue and net profit growth series"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-xs self-start sm:self-auto shrink-0"
          >
            <button
              type="button"
              onClick={() => setSeriesFilter('both')}
              aria-pressed={seriesFilter === 'both'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                seriesFilter === 'both'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span className="inline-flex items-center -space-x-0.5" aria-hidden="true">
                <span className="w-2 h-2 rounded-full bg-blue-600 ring-1 ring-white dark:ring-slate-900" />
                <span className="w-2 h-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-slate-900" />
              </span>
              Both
            </button>
            <button
              type="button"
              onClick={() => setSeriesFilter('revenue')}
              aria-pressed={seriesFilter === 'revenue'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                seriesFilter === 'revenue'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  seriesFilter === 'revenue' ? 'bg-white' : 'bg-blue-600'
                }`}
                aria-hidden="true"
              />
              Revenue Only
            </button>
            <button
              type="button"
              onClick={() => setSeriesFilter('profit')}
              aria-pressed={seriesFilter === 'profit'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                seriesFilter === 'profit'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  seriesFilter === 'profit' ? 'bg-white' : 'bg-emerald-500'
                }`}
                aria-hidden="true"
              />
              Profit Only
            </button>
          </div>
        </div>

        <div className={compact ? 'h-60 w-full' : 'h-80 w-full'}>
          <ResponsiveContainer width="100%" height="100%">
            {vizMode === 'growth' ? (
              <LineChart
                key={`growth-${seriesFilter}-${effectiveBasis}`}
                data={chartData}
                margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                onClick={handleChartClick}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" vertical={false} />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 600 }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  width={54}
                  tickFormatter={(v) => `${v}%`}
                />
                <ReferenceLine y={0} stroke="#64748b" strokeDasharray="4 4" strokeWidth={1.25} />
                <Tooltip content={renderTooltip} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                {showRevenue && (
                  <Line
                    type="monotone"
                    dataKey="revenueGrowthActive"
                    name={`Revenue ${basisLabel} Growth (%)`}
                    stroke="#2563eb"
                    strokeWidth={2.8}
                    connectNulls
                    dot={{ r: 4, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 6, fill: '#2563eb' }}
                  />
                )}
                {showProfit && (
                  <Line
                    type="monotone"
                    dataKey="netProfitGrowthActive"
                    name={`Net Profit ${basisLabel} Growth (%)`}
                    stroke="#10b981"
                    strokeWidth={2.8}
                    connectNulls
                    dot={{ r: 4, fill: '#10b981', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 6, fill: '#10b981' }}
                  />
                )}
                {showMarginOverlay && (
                  <Line
                    type="monotone"
                    dataKey="netMarginPct"
                    name="Net Profit Margin (%)"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    connectNulls
                    dot={{ r: 3, fill: '#f59e0b' }}
                  />
                )}
              </LineChart>
            ) : vizMode === 'composed' ? (
              <ComposedChart
                key={`composed-${seriesFilter}-${effectiveBasis}`}
                data={chartData}
                margin={{ top: 12, right: 12, left: 0, bottom: 4 }}
                onClick={handleChartClick}
              >
                <defs>
                  <linearGradient id="qRevBarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.92} />
                    <stop offset="100%" stopColor="#1d4ed8" stopOpacity={0.72} />
                  </linearGradient>
                  <linearGradient id="qProfitBarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.92} />
                    <stop offset="100%" stopColor="#047857" stopOpacity={0.72} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" vertical={false} />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 600 }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="amount"
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  width={62}
                  tickFormatter={(v) =>
                    Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
                  }
                />
                <YAxis
                  yAxisId="pct"
                  orientation="right"
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  width={50}
                  tickFormatter={(v) => `${v}%`}
                />
                <ReferenceLine yAxisId="pct" y={0} stroke="#64748b" strokeDasharray="4 4" />
                <Tooltip content={renderTooltip} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                {showRevenue && (
                  <Bar
                    yAxisId="amount"
                    dataKey="revenueScaled"
                    name={`Revenue (${unitLabel})`}
                    fill="url(#qRevBarGrad)"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={seriesFilter === 'revenue' ? 38 : 28}
                  />
                )}
                {showProfit && (
                  <Bar
                    yAxisId="amount"
                    dataKey="netProfitScaled"
                    name={`Net Profit (${unitLabel})`}
                    fill="url(#qProfitBarGrad)"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={seriesFilter === 'profit' ? 38 : 28}
                  />
                )}
                {showRevenue && (
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="revenueGrowthActive"
                    name={`Rev ${basisLabel} (%)`}
                    stroke="#38bdf8"
                    strokeWidth={2.4}
                    connectNulls
                    dot={{ r: 3.5, fill: '#38bdf8' }}
                  />
                )}
                {showProfit && (
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="netProfitGrowthActive"
                    name={`Profit ${basisLabel} (%)`}
                    stroke="#f59e0b"
                    strokeWidth={2.4}
                    connectNulls
                    dot={{ r: 3.5, fill: '#f59e0b' }}
                  />
                )}
              </ComposedChart>
            ) : (
              <AreaChart
                key={`indexed-${seriesFilter}`}
                data={chartData}
                margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                onClick={handleChartClick}
              >
                <defs>
                  <linearGradient id="idxRevFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="idxProfitFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" vertical={false} />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 600 }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  width={54}
                  domain={['auto', 'auto']}
                />
                <ReferenceLine
                  y={100}
                  stroke="#64748b"
                  strokeDasharray="4 4"
                  label={{
                    value: 'Base 100',
                    position: 'insideTopRight',
                    fill: '#94a3b8',
                    fontSize: 10,
                  }}
                />
                <Tooltip content={renderTooltip} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                {showRevenue && (
                  <Area
                    type="monotone"
                    dataKey="revenueIndexed"
                    name="Revenue Index (Q1 = 100)"
                    stroke="#2563eb"
                    strokeWidth={2.6}
                    fill="url(#idxRevFill)"
                    connectNulls
                    dot={{ r: 3.5, fill: '#2563eb' }}
                  />
                )}
                {showProfit && (
                  <Area
                    type="monotone"
                    dataKey="netProfitIndexed"
                    name="Net Profit Index (Q1 = 100)"
                    stroke="#10b981"
                    strokeWidth={2.6}
                    fill="url(#idxProfitFill)"
                    connectNulls
                    dot={{ r: 3.5, fill: '#10b981' }}
                  />
                )}
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>

        {activeSnapshot && !compact && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-600/12 text-blue-700 dark:text-blue-300 font-extrabold">
                {activeSnapshot.period}
              </span>
              <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {showRevenue && (
                  <>
                    Rev:{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {formatMoneyCompact(activeSnapshot.revenueRaw, currency, currencySymbol)}
                    </strong>
                  </>
                )}
                {showRevenue && showProfit ? ' · ' : ''}
                {showProfit && (
                  <>
                    Profit:{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {formatMoneyCompact(activeSnapshot.netProfitRaw, currency, currencySymbol)}
                    </strong>
                  </>
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
              {showRevenue && (
                <span className="inline-flex items-center gap-1">
                  {(activeSnapshot.revenueGrowthActive ?? 0) >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
                  )}
                  <span className="text-slate-500 dark:text-slate-400">Rev {basisLabel}:</span>
                  <strong
                    className={
                      (activeSnapshot.revenueGrowthActive ?? 0) >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {formatSignedPct(activeSnapshot.revenueGrowthActive)}
                  </strong>
                </span>
              )}
              {showProfit && (
                <span className="inline-flex items-center gap-1">
                  {(activeSnapshot.netProfitGrowthActive ?? 0) >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
                  )}
                  <span className="text-slate-500 dark:text-slate-400">Profit {basisLabel}:</span>
                  <strong
                    className={
                      (activeSnapshot.netProfitGrowthActive ?? 0) >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {formatSignedPct(activeSnapshot.netProfitGrowthActive)}
                  </strong>
                </span>
              )}
              {activeSnapshot.netMarginPct !== null && (
                <span className="text-slate-500 dark:text-slate-400">
                  Net Margin:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {activeSnapshot.netMarginPct.toFixed(1)}%
                  </strong>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

export default QuarterlyGrowthTrendsChart;
