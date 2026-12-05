import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  YAxis,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { TrendingUp, TrendingDown, Clock, Activity } from 'lucide-react';

interface SparklinePoint {
  date: string;
  close: number;
  open?: number;
  high?: number;
  low?: number;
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

interface IpoPostListingSparklineProps {
  ipoName: string;
  status: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  issuePrice: number | null;
  listingDate?: string;
}

const clientCache = new Map<string, PostListingResponse>();

function formatShortDate(iso: string): string {
  if (!iso || iso === 'Listing Open') return iso;
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (m < 0 || m > 11 || !Number.isFinite(d)) return iso;
  return `${d} ${months[m]}`;
}

export const IpoPostListingSparkline: React.FC<IpoPostListingSparklineProps> = ({
  ipoName,
  status,
  issuePrice,
  listingDate,
}) => {
  const cacheKey = `${ipoName.toLowerCase().trim()}|${issuePrice ?? 0}`;
  const isPreListing = status === 'Upcoming' || status === 'Open';

  const [data, setData] = useState<PostListingResponse | null>(() =>
    isPreListing ? null : clientCache.get(cacheKey) || null
  );
  const [loading, setLoading] = useState<boolean>(() => !isPreListing && !clientCache.has(cacheKey));

  useEffect(() => {
    if (isPreListing) {
      setLoading(false);
      return;
    }
    const cached = clientCache.get(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ name: ipoName });
    if (issuePrice && issuePrice > 0) params.set('issuePrice', String(issuePrice));
    if (listingDate) params.set('listingDate', listingDate);

    fetch(`/api/ipo/post-listing?${params.toString()}`)
      .then((r) => r.json())
      .then((payload: PostListingResponse) => {
        if (cancelled) return;
        clientCache.set(cacheKey, payload);
        setData(payload);
      })
      .catch(() => {
        if (cancelled) return;
        setData({
          ok: false,
          listed: false,
          name: ipoName,
          points: [],
          reason: 'Could not reach live market feed',
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, ipoName, isPreListing, issuePrice, listingDate]);

  const chartSeries = useMemo(() => {
    if (!data?.listed || !data.points?.length) return [];
    const pts = [...data.points];
    if (pts.length === 1 && data.listingOpen && data.listingOpen !== pts[0].close) {
      return [
        { date: 'Listing Open', close: data.listingOpen },
        { date: pts[0].date, close: pts[0].close },
      ];
    }
    return pts;
  }, [data]);

  const gradId = useMemo(
    () => `ipo-spark-${ipoName.replace(/[^a-z0-9]/gi, '').slice(0, 16) || 'chart'}`,
    [ipoName]
  );

  if (isPreListing) {
    return (
      <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Clock className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
              Post-Listing Price Movement
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pre-listing ({status}) — live NSE/BSE sparkline activates automatically once exchange trading begins
              {listingDate ? ` (scheduled ${listingDate})` : ''}.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-2 animate-pulse">
        <div className="flex items-center justify-between">
          <div className="h-3.5 w-44 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-700" />
        </div>
        <div className="h-[78px] w-full rounded-lg bg-slate-200/70 dark:bg-slate-700/50" />
      </div>
    );
  }

  if (!data?.listed || chartSeries.length === 0) {
    return (
      <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-slate-200/70 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <Activity className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
              Post-Listing Price Movement
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {data?.reason || 'Awaiting exchange debut'}
              {listingDate ? ` · Expected listing: ${listingDate}` : ''}.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const refPrice = issuePrice && issuePrice > 0 ? issuePrice : (data.listingOpen ?? chartSeries[0].close);
  const current = data.currentPrice ?? chartSeries[chartSeries.length - 1].close;
  const primaryPct = data.changeSinceIssuePct != null ? data.changeSinceIssuePct : (data.changeSinceListingPct ?? 0);
  const isUp = primaryPct >= 0;
  const strokeColor = isUp ? '#10b981' : '#f43f5e';

  const allVals = [...chartSeries.map((p) => p.close), refPrice].filter((n) => Number.isFinite(n));
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const pad = Math.max((maxVal - minVal) * 0.12, current * 0.015, 1);

  return (
    <div className="p-3 rounded-lg border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-800/40 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            {isUp ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            )}
            <span>Post-Listing Performance</span>
          </span>
          {data.displaySymbol && (
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
              {data.displaySymbol} · {data.exchange || 'NSE'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="text-right">
            <span className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              ₹{current.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </span>
            <span
              className={`ml-1.5 text-[11px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded ${
                isUp
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
              }`}
            >
              {primaryPct >= 0 ? '+' : ''}
              {primaryPct.toFixed(1)}% {data.changeSinceIssuePct != null ? 'vs Issue' : 'since Open'}
            </span>
          </div>
        </div>
      </div>

      <div className="h-[86px] w-full rounded-md bg-white/80 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 px-1.5 pt-1.5 pb-0.5">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartSeries} margin={{ top: 4, right: 6, left: 6, bottom: 2 }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={strokeColor} stopOpacity={0.32} />
                <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <YAxis hide domain={[minVal - pad, maxVal + pad]} />
            <ReferenceLine
              y={refPrice}
              stroke="#94a3b8"
              strokeDasharray="3 3"
              strokeOpacity={0.65}
            />
            <Tooltip
              cursor={{ stroke: '#94a3b8', strokeWidth: 1, strokeDasharray: '2 2' }}
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const pt = payload[0].payload as SparklinePoint;
                const vsRef = refPrice > 0 ? ((pt.close - refPrice) / refPrice) * 100 : null;
                return (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-2.5 py-1.5 shadow-md text-[11px]">
                    <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {formatShortDate(pt.date)}
                    </div>
                    <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                      ₹{pt.close.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      {vsRef != null && (
                        <span
                          className={`ml-1.5 font-semibold ${
                            vsRef >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          ({vsRef >= 0 ? '+' : ''}
                          {vsRef.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="close"
              stroke={strokeColor}
              strokeWidth={2}
              fill={`url(#${gradId})`}
              isAnimationActive={true}
              animationDuration={450}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 1.5, stroke: '#ffffff', fill: strokeColor }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          {data.listingDate && (
            <span>
              Listed: <strong className="text-slate-700 dark:text-slate-200">{formatShortDate(data.listingDate)}</strong>
            </span>
          )}
          {data.listingOpen != null && (
            <span>
              Debut Open: <strong className="text-slate-700 dark:text-slate-200">₹{data.listingOpen.toLocaleString('en-IN')}</strong>
            </span>
          )}
          {issuePrice != null && issuePrice > 0 && (
            <span>
              Issue Price (dashed): <strong className="text-slate-700 dark:text-slate-200">₹{issuePrice.toLocaleString('en-IN')}</strong>
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {data.lowSinceListing != null && (
            <span>
              L: <strong className="text-slate-700 dark:text-slate-200">₹{data.lowSinceListing.toLocaleString('en-IN')}</strong>
            </span>
          )}
          {data.highSinceListing != null && (
            <span>
              H: <strong className="text-slate-700 dark:text-slate-200">₹{data.highSinceListing.toLocaleString('en-IN')}</strong>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
