import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { TrendingUp, TrendingDown, Clock, Activity, RefreshCw } from 'lucide-react';

interface SparklinePoint {
  date: string;
  close: number;
  open?: number;
  high?: number;
  low?: number;
}

interface ChartPoint extends SparklinePoint {
  pctVsRef: number;
}

interface PostListingResponse {
  ok: boolean;
  listed: boolean;
  name: string;
  symbol?: string;
  displaySymbol?: string;
  exchange?: string;
  listingDate?: string;
  listingOpen?: number;
  currentPrice?: number;
  highSinceListing?: number;
  lowSinceListing?: number;
  issuePrice?: number | null;
  changeSinceListingPct?: number;
  changeSinceIssuePct?: number | null;
  points: SparklinePoint[];
  reason?: string;
}

export interface IpoPostListingSparklineProps {
  ipoName: string;
  status?: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  issuePrice?: number | null;
  listingDate?: string;
  embedded?: boolean;
}

const clientCache = new Map<string, PostListingResponse>();

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortDate(iso: string, withYear = false): string {
  if (!iso || iso === 'Listing Open') return iso;
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (m < 0 || m > 11 || !Number.isFinite(d)) return iso;
  return withYear && Number.isFinite(y) ? `${d} ${MONTHS[m]} ${y}` : `${d} ${MONTHS[m]}`;
}

function formatInr(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export const IpoPostListingSparkline: React.FC<IpoPostListingSparklineProps> = ({
  ipoName,
  status = 'Unknown',
  issuePrice = null,
  listingDate,
  embedded = false,
}) => {
  const cacheKey = `${ipoName.toLowerCase().trim()}|${issuePrice ?? 0}|${listingDate || ''}`;
  const defaultPreListing = status === 'Upcoming' || status === 'Open';

  const [manualCheck, setManualCheck] = useState(false);
  const [chartMode, setChartMode] = useState<'price' | 'return'>('price');
  const shouldSkipInitialFetch = defaultPreListing && !manualCheck;

  const [data, setData] = useState<PostListingResponse | null>(() =>
    shouldSkipInitialFetch ? null : clientCache.get(cacheKey) || null
  );
  const [loading, setLoading] = useState<boolean>(
    () => !shouldSkipInitialFetch && !clientCache.has(cacheKey)
  );

  const fetchHistory = useCallback(
    async (force = false) => {
      if (!ipoName.trim()) return;
      if (!force) {
        const cached = clientCache.get(cacheKey);
        if (cached) {
          setData(cached);
          setLoading(false);
          return;
        }
      }

      setLoading(true);
      const params = new URLSearchParams({ name: ipoName.trim() });
      if (issuePrice && issuePrice > 0) params.set('issuePrice', String(issuePrice));
      if (listingDate) params.set('listingDate', listingDate);
      if (force) params.set('force', '1');

      try {
        const r = await fetch(`/api/ipo/post-listing?${params.toString()}`);
        const payload: PostListingResponse = await r.json();
        clientCache.set(cacheKey, payload);
        setData(payload);
      } catch {
        setData({
          ok: false,
          listed: false,
          name: ipoName,
          points: [],
          reason: 'Could not reach live exchange feed',
        });
      } finally {
        setLoading(false);
      }
    },
    [cacheKey, ipoName, issuePrice, listingDate]
  );

  useEffect(() => {
    setManualCheck(false);
  }, [cacheKey]);

  useEffect(() => {
    if (shouldSkipInitialFetch) {
      setData(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      await fetchHistory(false);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [fetchHistory, shouldSkipInitialFetch]);

  const rawPoints = useMemo(() => {
    if (!data?.listed || !data.points?.length) return [];
    const pts = [...data.points];
    if (pts.length === 1 && data.listingOpen && data.listingOpen !== pts[0].close) {
      return [
        { date: 'Listing Open', close: data.listingOpen, open: data.listingOpen },
        pts[0],
      ];
    }
    return pts;
  }, [data]);

  const refPrice = useMemo(() => {
    if (issuePrice && issuePrice > 0) return issuePrice;
    if (data?.listingOpen && data.listingOpen > 0) return data.listingOpen;
    return rawPoints[0]?.close ?? 0;
  }, [data, issuePrice, rawPoints]);

  const chartSeries = useMemo<ChartPoint[]>(() => {
    return rawPoints.map((pt) => ({
      ...pt,
      pctVsRef: refPrice > 0 ? Number((((pt.close - refPrice) / refPrice) * 100).toFixed(2)) : 0,
    }));
  }, [rawPoints, refPrice]);

  const gradId = useMemo(
    () => `ipo-perf-${ipoName.replace(/[^a-z0-9]/gi, '').slice(0, 16) || 'chart'}-${embedded ? 'e' : 's'}`,
    [ipoName, embedded]
  );

  const containerCls = embedded
    ? 'pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3.5'
    : 'p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3.5';

  if (shouldSkipInitialFetch) {
    return (
      <div className={containerCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h5 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Post-Listing Price Performance (Listing Date to Today)
              </h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pre-listing ({status}) — live NSE/BSE price chart activates once exchange trading begins
                {listingDate ? ` · Scheduled ${listingDate}` : ''}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setManualCheck(true);
              void fetchHistory(true);
            }}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Check Exchange</span>
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={containerCls} aria-busy="true" aria-label="Loading post-listing price chart">
        <div className="flex flex-wrap items-center justify-between gap-2 animate-pulse">
          <div className="space-y-1.5">
            <div className="h-4 w-56 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3 w-36 rounded bg-slate-100 dark:bg-slate-800/80" />
          </div>
          <div className="h-7 w-32 rounded-lg bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 animate-pulse">
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <div className="h-[220px] w-full rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
      </div>
    );
  }

  if (!data?.listed || chartSeries.length === 0) {
    return (
      <div className={containerCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Activity className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h5 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Post-Listing Price Performance (Listing Date to Today)
              </h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {data?.reason || 'Awaiting exchange debut'}
                {listingDate ? ` · Expected listing: ${listingDate}` : ''}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchHistory(true)}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  const current = data.currentPrice ?? chartSeries[chartSeries.length - 1].close;
  const primaryPct =
    data.changeSinceIssuePct != null ? data.changeSinceIssuePct : (data.changeSinceListingPct ?? 0);
  const isUp = primaryPct >= 0;
  const strokeColor = isUp ? '#10b981' : '#f43f5e';
  const refLabel = issuePrice && issuePrice > 0 ? 'vs Issue' : 'since Debut';

  const dayOneGainPct =
    issuePrice && issuePrice > 0 && data.listingOpen != null
      ? Number((((data.listingOpen - issuePrice) / issuePrice) * 100).toFixed(1))
      : null;

  const firstDateLabel = data.listingDate
    ? formatShortDate(data.listingDate, true)
    : formatShortDate(chartSeries[0].date, true);
  const lastDateLabel = formatShortDate(chartSeries[chartSeries.length - 1].date, true);

  const yValues =
    chartMode === 'price'
      ? [...chartSeries.map((p) => p.close), refPrice, data.listingOpen ?? refPrice].filter((n) =>
          Number.isFinite(n) && n > 0
        )
      : [...chartSeries.map((p) => p.pctVsRef), 0];

  const minY = Math.min(...yValues);
  const maxY = Math.max(...yValues);
  const yPad =
    chartMode === 'price'
      ? Math.max((maxY - minY) * 0.14, current * 0.02, 1)
      : Math.max((maxY - minY) * 0.16, 2);

  const showSeparateDebutLine =
    chartMode === 'price' &&
    issuePrice != null &&
    issuePrice > 0 &&
    data.listingOpen != null &&
    Math.abs(data.listingOpen - issuePrice) / issuePrice > 0.015;

  return (
    <div className={containerCls}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            {isUp ? (
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <h5 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
              Post-Listing Price Performance
            </h5>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {data.displaySymbol && (
              <>
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                  {data.displaySymbol}
                </span>
                <span aria-hidden="true">·</span>
                <span>{data.exchange || 'NSE'}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="font-mono tabular-nums">
              {firstDateLabel} – {lastDateLabel} ({chartSeries.length} sessions)
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="text-right">
            <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatInr(current)}
            </span>
            <span
              className={`ml-2 text-xs font-mono tabular-nums font-bold ${
                isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {primaryPct >= 0 ? '+' : ''}
              {primaryPct.toFixed(1)}% {refLabel}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Chart value scale"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'price'}
              onClick={() => setChartMode('price')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'price'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Price (₹)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'return'}
              onClick={() => setChartMode('return')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'return'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              % Return
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchHistory(true)}
            aria-label="Refresh post-listing price history"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 block">
            Listing Date
          </span>
          <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {firstDateLabel}
          </span>
        </div>

        <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 block">
            Debut Open
          </span>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {data.listingOpen != null ? formatInr(data.listingOpen) : '—'}
            </span>
            {dayOneGainPct != null && (
              <span
                className={`text-[10px] font-mono tabular-nums font-semibold ${
                  dayOneGainPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                ({dayOneGainPct >= 0 ? '+' : ''}
                {dayOneGainPct}%)
              </span>
            )}
          </div>
        </div>

        <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 block">
            {issuePrice && issuePrice > 0 ? 'IPO Issue Price' : 'Since Debut Open'}
          </span>
          {issuePrice && issuePrice > 0 ? (
            <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatInr(issuePrice)}
            </span>
          ) : (
            <span
              className={`text-xs font-bold font-mono tabular-nums ${
                (data.changeSinceListingPct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {(data.changeSinceListingPct ?? 0) >= 0 ? '+' : ''}
              {(data.changeSinceListingPct ?? 0).toFixed(1)}%
            </span>
          )}
        </div>

        <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 block">
            Post-Listing Range (L – H)
          </span>
          <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {data.lowSinceListing != null && data.highSinceListing != null
              ? `${formatInr(data.lowSinceListing)} – ${formatInr(data.highSinceListing)}`
              : '—'}
          </span>
        </div>
      </div>

      <div className="h-[220px] sm:h-[245px] w-full rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/35 dark:bg-slate-950/40 pt-3 pr-2 pb-1 pl-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="rgba(148, 163, 184, 0.22)"
            />
            <XAxis
              dataKey="date"
              tickFormatter={(val: string) => formatShortDate(val)}
              tick={{ fontSize: 10, fill: '#64748b' }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(148, 163, 184, 0.25)' }}
              minTickGap={28}
            />
            <YAxis
              orientation="right"
              domain={[minY - yPad, maxY + yPad]}
              width={56}
              tick={{ fontSize: 10, fill: '#64748b', fontFamily: 'JetBrains Mono, monospace' }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) =>
                chartMode === 'price'
                  ? `₹${Math.round(v).toLocaleString('en-IN')}`
                  : `${v >= 0 ? '+' : ''}${Math.round(v)}%`
              }
            />
            <ReferenceLine
              y={chartMode === 'price' ? refPrice : 0}
              stroke="#64748b"
              strokeDasharray="4 4"
              strokeOpacity={0.75}
              label={{
                value:
                  chartMode === 'price'
                    ? issuePrice && issuePrice > 0
                      ? `Issue ₹${issuePrice}`
                      : `Debut ₹${Math.round(refPrice)}`
                    : '0% Base',
                position: 'insideTopLeft',
                fill: '#64748b',
                fontSize: 10,
              }}
            />
            {showSeparateDebutLine && data.listingOpen != null && (
              <ReferenceLine
                y={data.listingOpen}
                stroke="#3b82f6"
                strokeDasharray="2 3"
                strokeOpacity={0.6}
              />
            )}
            <Tooltip
              cursor={{ stroke: '#94a3b8', strokeWidth: 1, strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const pt = payload[0].payload as ChartPoint;
                const vsIssue =
                  issuePrice && issuePrice > 0 ? ((pt.close - issuePrice) / issuePrice) * 100 : null;
                const vsOpen =
                  data.listingOpen && data.listingOpen > 0
                    ? ((pt.close - data.listingOpen) / data.listingOpen) * 100
                    : null;
                return (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-2 shadow-md text-[11px] space-y-1">
                    <div className="font-semibold text-slate-500 dark:text-slate-400">
                      {formatShortDate(pt.date, true)}
                    </div>
                    <div className="font-mono tabular-nums font-extrabold text-sm text-slate-900 dark:text-white">
                      {formatInr(pt.close)}
                    </div>
                    {(pt.open != null || pt.high != null || pt.low != null) && (
                      <div className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                        {pt.open != null && <span>O: ₹{pt.open.toLocaleString('en-IN')}</span>}
                        {pt.high != null && <span>H: ₹{pt.high.toLocaleString('en-IN')}</span>}
                        {pt.low != null && <span>L: ₹{pt.low.toLocaleString('en-IN')}</span>}
                      </div>
                    )}
                    <div className="pt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums text-[10.5px]">
                      {vsIssue != null && (
                        <span
                          className={
                            vsIssue >= 0
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-rose-600 dark:text-rose-400 font-semibold'
                          }
                        >
                          {vsIssue >= 0 ? '+' : ''}
                          {vsIssue.toFixed(1)}% vs Issue
                        </span>
                      )}
                      {vsOpen != null && (
                        <span
                          className={
                            vsOpen >= 0
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-rose-600 dark:text-rose-400 font-semibold'
                          }
                        >
                          {vsOpen >= 0 ? '+' : ''}
                          {vsOpen.toFixed(1)}% vs Debut
                        </span>
                      )}
                    </div>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey={chartMode === 'price' ? 'close' : 'pctVsRef'}
              stroke={strokeColor}
              strokeWidth={2}
              fill={`url(#${gradId})`}
              isAnimationActive={true}
              animationDuration={400}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: '#ffffff', fill: strokeColor }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export const IpoPostListingChart = IpoPostListingSparkline;
