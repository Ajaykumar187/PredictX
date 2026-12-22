import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  LineChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  X,
  RefreshCw,
  ArrowUpRight,
  ArrowDownRight,
  ExternalLink,
  BarChart3,
  Layers,
  Newspaper,
  Clock,
  Globe,
  GitCompareArrows,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import type { MarketType } from '../types';
import {
  fetchGlobalMarketDetail,
  type GlobalMarketDetailResponse,
  type GlobalMarketOverviewItem,
  type GlobalMarketRange,
} from '../utils/stockApi';
import { useVisiblePolling } from '../utils/livePolling';

interface GlobalMarketDetailModalProps {
  marketId: string;
  allMarkets: GlobalMarketOverviewItem[];
  onChangeMarket: (marketId: string) => void;
  onClose: () => void;
  onSelectStock: (symbol: string, market: MarketType) => void;
}

const RANGES: GlobalMarketRange[] = ['1D', '5D', '1M', '3M', '6M', '1Y', '5Y'];

type DetailTab = 'overview' | 'constituents' | 'news';

function getPriceDecimals(id: string, currency: string): number {
  if (id === 'eurusd' || id === 'usdinr') return 4;
  if (id === 'us10y' || currency === '%') return 3;
  return 2;
}

const PRICED_ASSET_IDS = new Set([
  'gold',
  'silver',
  'wti',
  'brent',
  'natgas',
  'copper',
  'usdinr',
  'eurusd',
]);

function fmtMarketPrice(val: number | null | undefined, id: string, currency: string, currencySymbol: string): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  const decimals = getPriceDecimals(id, currency);
  const formatted = val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (currency === '%') return `${formatted}%`;
  if (PRICED_ASSET_IDS.has(id) && currencySymbol) {
    return `${currencySymbol}${formatted}`;
  }
  return formatted;
}

function fmtPlainNum(val: number | null | undefined, id: string, currency: string): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val === 0) return '—';
  const decimals = getPriceDecimals(id, currency);
  return val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtVol(v: number): string {
  if (!v || v <= 0) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return String(v);
}

function fmtRelativeTime(iso: string): string {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diffMs) || diffMs < 0) return 'Just now';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return `${Math.max(1, mins)}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  } catch {
    return '';
  }
}

function formatAxisLabel(iso: string, range: GlobalMarketRange): string {
  try {
    const d = new Date(iso);
    if (range === '1D') {
      return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    if (range === '5D') {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    if (range === '5Y') {
      return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    }
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatTooltipDate(iso: string, range: GlobalMarketRange): string {
  try {
    const d = new Date(iso);
    if (range === '1D' || range === '5D') {
      return d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    }
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export const GlobalMarketDetailModal: React.FC<GlobalMarketDetailModalProps> = ({
  marketId,
  allMarkets,
  onChangeMarket,
  onClose,
  onSelectStock,
}) => {
  const [range, setRange] = useState<GlobalMarketRange>('1M');
  const [compareId, setCompareId] = useState<string>('');
  const [showSma20, setShowSma20] = useState<boolean>(true);
  const [showSma50, setShowSma50] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [detail, setDetail] = useState<GlobalMarketDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [lastSynced, setLastSynced] = useState<string>('');

  const detailRef = useRef<GlobalMarketDetailResponse | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const overviewFallback = useMemo(
    () => allMarkets.find((m) => m.id === marketId) || null,
    [allMarkets, marketId]
  );

  useEffect(() => {
    if (compareId === marketId) {
      setCompareId('');
    }
  }, [marketId, compareId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const loadDetail = useCallback(
    async (force = false, showSpinner = true) => {
      if (!showSpinner && inFlightRef.current) return;
      const mySeq = ++requestSeqRef.current;
      inFlightRef.current = true;
      if (showSpinner) setRefreshing(true);
      const current = detailRef.current;
      if (!current || current.market?.id !== marketId) {
        setLoading(true);
      }
      setError('');
      try {
        const res = await fetchGlobalMarketDetail(marketId, range, compareId || null, force);
        if (!mountedRef.current || requestSeqRef.current !== mySeq) return;
        if (res && res.success) {
          detailRef.current = res;
          setDetail(res);
          setLastSynced(
            new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        } else {
          setError(res?.error || 'Unable to load market details right now.');
        }
      } catch (e: any) {
        if (mountedRef.current && requestSeqRef.current === mySeq) {
          setError(e?.message || 'Unable to load market details right now.');
        }
      } finally {
        if (requestSeqRef.current === mySeq) {
          inFlightRef.current = false;
          if (mountedRef.current) {
            setLoading(false);
            if (showSpinner) setRefreshing(false);
          }
        }
      }
    },
    [marketId, range, compareId]
  );

  useEffect(() => {
    void loadDetail(false, true);
  }, [loadDetail]);

  useVisiblePolling(
    ({ reason }) => {
      if (reason !== 'initial') {
        return loadDetail(true, false);
      }
    },
    15_000
  );

  const activeMarket = detail?.market || (overviewFallback
    ? {
        id: overviewFallback.id,
        name: overviewFallback.name,
        shortName: overviewFallback.shortName,
        yahooSymbol: overviewFallback.yahooSymbol,
        region: overviewFallback.region,
        country: overviewFallback.country,
        exchange: overviewFallback.exchange,
        currency: overviewFallback.currency,
        currencySymbol: overviewFallback.currencySymbol,
        timezone: overviewFallback.timezone,
        tradingHoursLocal: overviewFallback.tradingHoursLocal,
        methodology: overviewFallback.methodology,
        description: '',
        selectSymbol: overviewFallback.selectSymbol,
        selectMarket: overviewFallback.selectMarket,
        defaultCompareId: overviewFallback.id === 'nifty50' ? 'sp500' : 'nifty50',
        constituentsTitle: 'Key Market Leaders',
        sessionStatus: overviewFallback.sessionStatus,
        localTime: overviewFallback.localTime,
      }
    : null);

  const quote = detail?.quote || (overviewFallback
    ? {
        price: overviewFallback.price,
        change: overviewFallback.change,
        changePct: overviewFallback.changePct,
        open: overviewFallback.open,
        high: overviewFallback.high,
        low: overviewFallback.low,
        prevClose: overviewFallback.prevClose,
        volume: overviewFallback.volume,
        high52: overviewFallback.high52,
        low52: overviewFallback.low52,
        distFrom52HighPct: null,
        distFrom52LowPct: null,
      }
    : null);

  const isPos = (quote?.changePct ?? 0) >= 0;
  const periodPos = (detail?.chart?.periodReturnPct ?? quote?.changePct ?? 0) >= 0;
  const isComparing = Boolean(compareId && detail?.chart?.compareMarket);

  const dayRangePct = useMemo(() => {
    if (!quote || !(quote.high > quote.low) || !(quote.price > 0)) return 50;
    return Math.max(0, Math.min(100, ((quote.price - quote.low) / (quote.high - quote.low)) * 100));
  }, [quote]);

  const week52RangePct = useMemo(() => {
    if (!quote || !(quote.high52 > quote.low52) || !(quote.price > 0)) return 50;
    return Math.max(
      0,
      Math.min(100, ((quote.price - quote.low52) / (quote.high52 - quote.low52)) * 100)
    );
  }, [quote]);

  const chartSeries = useMemo(() => {
    const raw = detail?.chart?.series || [];
    return raw.map((p) => ({
      ...p,
      axisLabel: formatAxisLabel(p.date, range),
      tooltipLabel: formatTooltipDate(p.date, range),
    }));
  }, [detail, range]);

  const constituentBreadth = useMemo(() => {
    const list = (detail?.constituents || []).filter((c) => c.available);
    const adv = list.filter((c) => c.changePct > 0).length;
    const dec = list.filter((c) => c.changePct < 0).length;
    return { total: list.length, adv, dec };
  }, [detail]);

  const handleOpenFullAnalysis = () => {
    if (!activeMarket) return;
    const sym = activeMarket.selectSymbol || activeMarket.yahooSymbol;
    const mkt: MarketType = activeMarket.selectMarket || 'US';
    onClose();
    onSelectStock(sym, mkt);
  };

  const handleOpenConstituent = (sym: string, mkt: MarketType) => {
    onClose();
    onSelectStock(sym, mkt);
  };

  const strokeColor = periodPos ? '#10b981' : '#f43f5e';
  const compareStrokeColor = '#3b82f6';

  const comparePeerDef = useMemo(() => {
    const defId = detail?.market?.defaultCompareId || (marketId === 'nifty50' ? 'sp500' : 'nifty50');
    return allMarkets.find((m) => m.id === defId) || null;
  }, [detail, allMarkets, marketId]);

  const rsiLabel = useMemo(() => {
    const r = detail?.technicals?.rsi14;
    if (r === null || r === undefined) return 'Unavailable';
    if (r >= 70) return 'Overbought';
    if (r <= 30) return 'Oversold';
    if (r >= 55) return 'Bullish Momentum';
    if (r <= 45) return 'Soft Momentum';
    return 'Neutral';
  }, [detail]);

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-4 lg:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-market-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[90dvh] sm:max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2
                id="global-market-detail-title"
                className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white truncate"
              >
                {activeMarket?.name || marketId}
              </h2>
              {activeMarket?.yahooSymbol && (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {activeMarket.yahooSymbol}
                </span>
              )}
            </div>
            {activeMarket && (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span>{activeMarket.exchange}</span>
                <span aria-hidden="true">·</span>
                <span>{activeMarket.country}</span>
                <span aria-hidden="true">·</span>
                <span>{activeMarket.currency}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    activeMarket.sessionStatus === 'Open' || activeMarket.sessionStatus === '24h Active'
                      ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }
                >
                  {activeMarket.sessionStatus}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {activeMarket.localTime} local
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="sr-only" htmlFor="market-quick-switch">
              Switch global market
            </label>
            <select
              id="market-quick-switch"
              value={marketId}
              onChange={(e) => onChangeMarket(e.target.value)}
              className="hidden md:block h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer max-w-[175px]"
            >
              {allMarkets.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.shortName} ({m.region})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleOpenFullAnalysis}
              className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <span>Full AI Analysis</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>

            {lastSynced && (
              <span className="hidden lg:inline font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Synced {lastSynced}
              </span>
            )}

            <button
              type="button"
              onClick={() => void loadDetail(true, true)}
              disabled={refreshing}
              aria-label="Refresh market details"
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close market details"
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div className="lg:col-span-5 space-y-1.5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Live Spot / Benchmark Price
              </div>
              <div className="flex items-baseline gap-3 flex-wrap">
                <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white">
                  {activeMarket && quote
                    ? fmtMarketPrice(quote.price, activeMarket.id, activeMarket.currency, activeMarket.currencySymbol)
                    : '—'}
                </span>
                {quote && quote.price > 0 && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-sm font-semibold font-mono tabular-nums ${
                      isPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isPos ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
                    {isPos ? '+' : ''}
                    {fmtPlainNum(quote.change, activeMarket?.id || marketId, activeMarket?.currency || 'USD')} (
                    {isPos ? '+' : ''}
                    {quote.changePct.toFixed(2)}%)
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Prev Close:{' '}
                <span className="text-slate-700 dark:text-slate-200">
                  {activeMarket && quote
                    ? fmtMarketPrice(quote.prevClose, activeMarket.id, activeMarket.currency, activeMarket.currencySymbol)
                    : '—'}
                </span>
                {' · '}
                Open:{' '}
                <span className="text-slate-700 dark:text-slate-200">
                  {activeMarket && quote
                    ? fmtMarketPrice(quote.open, activeMarket.id, activeMarket.currency, activeMarket.currencySymbol)
                    : '—'}
                </span>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Day Range</span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    {Math.round(dayRangePct)}% of range
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-visible">
                  <div
                    className={`h-full rounded-full ${isPos ? 'bg-emerald-500/70' : 'bg-rose-500/70'}`}
                    style={{ width: `${dayRangePct}%` }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-slate-900 dark:bg-white border-2 border-white dark:border-slate-900 shadow-sm"
                    style={{ left: `${dayRangePct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  <span>L: {fmtPlainNum(quote?.low, marketId, activeMarket?.currency || 'USD')}</span>
                  <span>H: {fmtPlainNum(quote?.high, marketId, activeMarket?.currency || 'USD')}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>52-Week Range</span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    {quote?.distFrom52HighPct !== null && quote?.distFrom52HighPct !== undefined
                      ? `${quote.distFrom52HighPct > 0 ? '+' : ''}${quote.distFrom52HighPct.toFixed(1)}% vs High`
                      : `${Math.round(week52RangePct)}% of range`}
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-visible">
                  <div
                    className="h-full rounded-full bg-blue-500/70"
                    style={{ width: `${week52RangePct}%` }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-slate-900 dark:bg-white border-2 border-white dark:border-slate-900 shadow-sm"
                    style={{ left: `${week52RangePct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  <span>52L: {fmtPlainNum(quote?.low52, marketId, activeMarket?.currency || 'USD')}</span>
                  <span>52H: {fmtPlainNum(quote?.high52, marketId, activeMarket?.currency || 'USD')}</span>
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => loadDetail(true)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
                {RANGES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRange(r)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      range === r
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!compareId && range !== '1D' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowSma20((v) => !v)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        showSma20
                          ? 'border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      SMA 20
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSma50((v) => !v)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        showSma50
                          ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      SMA 50
                    </button>
                  </>
                )}

                <div className="flex items-center gap-1.5">
                  <GitCompareArrows className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <select
                    aria-label="Compare against another global market"
                    value={compareId}
                    onChange={(e) => setCompareId(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                  >
                    <option value="">Compare vs...</option>
                    {allMarkets
                      .filter((m) => m.id !== marketId)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          vs {m.shortName} ({m.region})
                        </option>
                      ))}
                  </select>
                  {!compareId && comparePeerDef && (
                    <button
                      type="button"
                      onClick={() => setCompareId(comparePeerDef.id)}
                      className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      vs {comparePeerDef.shortName}
                    </button>
                  )}
                  {compareId && (
                    <button
                      type="button"
                      onClick={() => setCompareId('')}
                      className="px-2 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                <span>
                  {range} Return:{' '}
                  <strong
                    className={
                      periodPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {detail ? `${periodPos ? '+' : ''}${detail.chart.periodReturnPct.toFixed(2)}%` : '—'}
                  </strong>
                </span>
                {isComparing && detail?.chart.compareMarket && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {detail.chart.compareMarket.shortName}:{' '}
                      <strong className="text-blue-600 dark:text-blue-400">
                        {detail.chart.compareMarket.periodReturnPct !== null
                          ? `${detail.chart.compareMarket.periodReturnPct >= 0 ? '+' : ''}${detail.chart.compareMarket.periodReturnPct.toFixed(2)}%`
                          : '—'}
                      </strong>
                    </span>
                    {detail.chart.compareMarket.periodReturnPct !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Spread:{' '}
                          <strong className="text-slate-800 dark:text-slate-100">
                            {(() => {
                              const diff =
                                detail.chart.periodReturnPct -
                                (detail.chart.compareMarket.periodReturnPct ?? 0);
                              return `${diff >= 0 ? '+' : ''}${diff.toFixed(2)}%`;
                            })()}
                          </strong>
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>
              {detail && !isComparing && (
                <div className="font-mono tabular-nums">
                  Period Low {fmtPlainNum(detail.chart.periodLow, marketId, activeMarket?.currency || 'USD')} · High{' '}
                  {fmtPlainNum(detail.chart.periodHigh, marketId, activeMarket?.currency || 'USD')}
                </div>
              )}
            </div>

            <div className="h-[290px] w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3">
              {loading && chartSeries.length === 0 ? (
                <div className="h-full w-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <RefreshCw className="w-5 h-5 animate-spin text-blue-500" />
                  <span>Loading live {range} market series...</span>
                </div>
              ) : chartSeries.length === 0 ? (
                <div className="h-full w-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                  No historical price data available for this timeframe.
                </div>
              ) : isComparing ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                    <XAxis
                      dataKey="axisLabel"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={34}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                      tickFormatter={(v) => `${v > 0 ? '+' : ''}${Number(v).toFixed(1)}%`}
                    />
                    <ReferenceLine y={0} stroke="rgba(148,163,184,0.45)" strokeDasharray="4 4" />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const p = payload[0].payload;
                        return (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 shadow-lg text-xs space-y-1">
                            <div className="font-semibold text-slate-900 dark:text-white">{p.tooltipLabel}</div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-600 dark:text-slate-300">{activeMarket?.shortName}</span>
                              <span className={p.pctFromStart >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                                {p.pctFromStart >= 0 ? '+' : ''}{p.pctFromStart.toFixed(2)}%
                              </span>
                            </div>
                            {p.comparePct !== null && detail?.chart.compareMarket && (
                              <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                                <span className="text-blue-600 dark:text-blue-400">
                                  {detail.chart.compareMarket.shortName}
                                </span>
                                <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                  {p.comparePct >= 0 ? '+' : ''}{p.comparePct.toFixed(2)}%
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="pctFromStart"
                      name={activeMarket?.shortName || marketId}
                      stroke={strokeColor}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="comparePct"
                      name={detail?.chart.compareMarket?.shortName || compareId}
                      stroke={compareStrokeColor}
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="globalMarketAreaFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={strokeColor} stopOpacity={0.22} />
                        <stop offset="100%" stopColor={strokeColor} stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                    <XAxis
                      dataKey="axisLabel"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={34}
                    />
                    <YAxis
                      domain={['auto', 'auto']}
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                      width={64}
                      tickFormatter={(v) => {
                        const n = Number(v);
                        if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
                        return n.toFixed(getPriceDecimals(marketId, activeMarket?.currency || 'USD'));
                      }}
                    />
                    {detail?.chart?.baseClose && detail.chart.baseClose > 0 && (
                      <ReferenceLine
                        y={detail.chart.baseClose}
                        stroke="rgba(148,163,184,0.45)"
                        strokeDasharray="4 4"
                      />
                    )}
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const p = payload[0].payload;
                        const curr = activeMarket?.currency || 'USD';
                        const currSym = activeMarket?.currencySymbol || '';
                        return (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 shadow-lg text-xs space-y-1.5 min-w-[180px]">
                            <div className="font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
                              {p.tooltipLabel}
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono tabular-nums">
                              <span className="text-slate-500">Close</span>
                              <span className="text-right font-semibold text-slate-900 dark:text-white">
                                {fmtMarketPrice(p.close, marketId, curr, currSym)}
                              </span>
                              <span className="text-slate-500">Open</span>
                              <span className="text-right text-slate-700 dark:text-slate-300">
                                {fmtPlainNum(p.open, marketId, curr)}
                              </span>
                              <span className="text-slate-500">High / Low</span>
                              <span className="text-right text-slate-700 dark:text-slate-300">
                                {fmtPlainNum(p.high, marketId, curr)} / {fmtPlainNum(p.low, marketId, curr)}
                              </span>
                              <span className="text-slate-500">{range} Chg</span>
                              <span
                                className={`text-right font-semibold ${
                                  p.pctFromStart >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {p.pctFromStart >= 0 ? '+' : ''}
                                {p.pctFromStart.toFixed(2)}%
                              </span>
                              {p.volume > 0 && (
                                <>
                                  <span className="text-slate-500">Volume</span>
                                  <span className="text-right text-slate-700 dark:text-slate-300">
                                    {fmtVol(p.volume)}
                                  </span>
                                </>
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
                      fill="url(#globalMarketAreaFill)"
                      dot={false}
                      isAnimationActive={false}
                    />
                    {showSma20 && range !== '1D' && (
                      <Line
                        type="monotone"
                        dataKey="sma20"
                        stroke="#f59e0b"
                        strokeWidth={1.5}
                        strokeDasharray="4 3"
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    )}
                    {showSma50 && range !== '1D' && (
                      <Line
                        type="monotone"
                        dataKey="sma50"
                        stroke="#3b82f6"
                        strokeWidth={1.5}
                        strokeDasharray="4 3"
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {(['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y'] as const).map((horizon) => {
              const val = detail?.performance?.[horizon] ?? (horizon === '1D' ? quote?.changePct ?? null : null);
              const pos = (val ?? 0) >= 0;
              return (
                <div key={horizon} className="px-3 py-2.5 text-center bg-white dark:bg-slate-900">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{horizon}</div>
                  <div
                    className={`mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums ${
                      val === null
                        ? 'text-slate-400'
                        : pos
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {val === null ? '—' : `${pos ? '+' : ''}${val.toFixed(2)}%`}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-4">
            <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'overview'
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Overview &amp; Technicals</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('constituents')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'constituents'
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {activeMarket?.constituentsTitle || 'Key Leaders'}
                  {detail?.constituents?.length ? ` (${detail.constituents.length})` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('news')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'news'
                    ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Newspaper className="w-3.5 h-3.5" />
                <span>
                  Market News{detail?.news?.length ? ` (${detail.news.length})` : ''}
                </span>
              </button>
            </div>

            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Session &amp; Risk Statistics
                    </h3>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {[
                        ['Open Price', fmtMarketPrice(quote?.open, marketId, activeMarket?.currency || 'USD', activeMarket?.currencySymbol || '')],
                        ['Previous Close', fmtMarketPrice(quote?.prevClose, marketId, activeMarket?.currency || 'USD', activeMarket?.currencySymbol || '')],
                        ['Day High / Low', `${fmtPlainNum(quote?.high, marketId, activeMarket?.currency || 'USD')} / ${fmtPlainNum(quote?.low, marketId, activeMarket?.currency || 'USD')}`],
                        ['52-Week High / Low', `${fmtPlainNum(quote?.high52, marketId, activeMarket?.currency || 'USD')} / ${fmtPlainNum(quote?.low52, marketId, activeMarket?.currency || 'USD')}`],
                        ['Session Volume', fmtVol(quote?.volume || 0)],
                        [
                          '20D Annualized Volatility',
                          detail?.technicals?.volatility20d !== null && detail?.technicals?.volatility20d !== undefined
                            ? `${detail.technicals.volatility20d.toFixed(2)}%`
                            : '—',
                        ],
                      ].map(([label, val]) => (
                        <div key={label} className="flex items-center justify-between px-4 py-2.5">
                          <span className="text-slate-500 dark:text-slate-400">{label}</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {val}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Technical Posture &amp; Moving Averages
                      </h3>
                      {detail?.technicals && (
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            detail.technicals.trendPosture === 'Bullish'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : detail.technicals.trendPosture === 'Bearish'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {detail.technicals.trendPosture === 'Bullish' ? (
                            <TrendingUp className="w-3.5 h-3.5" />
                          ) : detail.technicals.trendPosture === 'Bearish' ? (
                            <TrendingDown className="w-3.5 h-3.5" />
                          ) : (
                            <Minus className="w-3.5 h-3.5" />
                          )}
                          {detail.technicals.trendPosture} ({detail.technicals.bullishSignals}/{detail.technicals.totalSignals})
                        </span>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      <div className="flex items-center justify-between px-4 py-2.5">
                        <span className="text-slate-500 dark:text-slate-400">RSI (14-Day)</span>
                        <div className="flex items-center gap-2 font-mono tabular-nums">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {detail?.technicals?.rsi14 !== null && detail?.technicals?.rsi14 !== undefined
                              ? detail.technicals.rsi14.toFixed(1)
                              : '—'}
                          </span>
                          <span className="font-sans text-slate-500 dark:text-slate-400">· {rsiLabel}</span>
                        </div>
                      </div>

                      {([
                        ['SMA 20 (Short-Term)', detail?.technicals?.sma20],
                        ['SMA 50 (Medium-Term)', detail?.technicals?.sma50],
                        ['SMA 200 (Long-Term)', detail?.technicals?.sma200],
                      ] as Array<[string, number | null | undefined]>).map(([label, smaVal]) => {
                        const diffPct =
                          smaVal && quote?.price
                            ? ((quote.price - smaVal) / smaVal) * 100
                            : null;
                        const above = (diffPct ?? 0) >= 0;
                        return (
                          <div key={label} className="flex items-center justify-between px-4 py-2.5">
                            <span className="text-slate-500 dark:text-slate-400">{label}</span>
                            <div className="flex items-center gap-2.5 font-mono tabular-nums">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {smaVal ? fmtPlainNum(smaVal, marketId, activeMarket?.currency || 'USD') : '—'}
                              </span>
                              {diffPct !== null && (
                                <span
                                  className={`text-[11px] font-semibold ${
                                    above ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {above ? 'Above' : 'Below'} ({above ? '+' : ''}{diffPct.toFixed(1)}%)
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {detail?.technicals?.pivots && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Classic Daily Pivot Levels
                      </h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Derived from prior completed session High / Low / Close
                      </span>
                    </div>
                    <div className="grid grid-cols-5 divide-x divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                      {[
                        { label: 'Support 2', val: detail.technicals.pivots.s2, tone: 'text-rose-600 dark:text-rose-400' },
                        { label: 'Support 1', val: detail.technicals.pivots.s1, tone: 'text-rose-600 dark:text-rose-400' },
                        { label: 'Pivot', val: detail.technicals.pivots.pivot, tone: 'text-slate-900 dark:text-white' },
                        { label: 'Resistance 1', val: detail.technicals.pivots.r1, tone: 'text-emerald-600 dark:text-emerald-400' },
                        { label: 'Resistance 2', val: detail.technicals.pivots.r2, tone: 'text-emerald-600 dark:text-emerald-400' },
                      ].map((lvl) => (
                        <div key={lvl.label} className="px-2 sm:px-3 py-2.5 text-center bg-white dark:bg-slate-900">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{lvl.label}</div>
                          <div className={`mt-0.5 text-xs sm:text-sm font-bold font-mono tabular-nums ${lvl.tone}`}>
                            {fmtPlainNum(lvl.val, marketId, activeMarket?.currency || 'USD')}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeMarket && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Globe className="w-4 h-4 text-slate-400" />
                      <span>Market Profile &amp; Trading Schedule</span>
                    </h3>
                    {activeMarket.description && (
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
                        {activeMarket.description}
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Trading Hours</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                          {activeMarket.tradingHoursLocal}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Methodology</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {activeMarket.methodology}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Exchange &amp; Timezone</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {activeMarket.exchange} · {activeMarket.timezone}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'constituents' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Tap any instrument below to launch full technical &amp; fundamental analysis.
                  </span>
                  {constituentBreadth.total > 0 && (
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        {constituentBreadth.adv} Advancing
                      </span>
                      {' · '}
                      <span className="text-rose-600 dark:text-rose-400 font-semibold">
                        {constituentBreadth.dec} Declining
                      </span>
                    </span>
                  )}
                </div>

                {loading && !detail ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Loading live constituent quotes...
                  </div>
                ) : (detail?.constituents?.length || 0) === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No constituent data available for this instrument.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-4 font-semibold">Instrument</th>
                          <th className="py-2.5 px-3 font-semibold hidden sm:table-cell">Sector</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Last Price</th>
                          <th className="py-2.5 px-3 font-semibold text-right">1D Change</th>
                          <th className="py-2.5 px-3 font-semibold text-right hidden md:table-cell">Volume</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {detail!.constituents.map((c) => {
                          const pos = c.changePct >= 0;
                          const targetSymbol = c.selectSymbol || c.symbol;
                          const targetMarket: MarketType = c.selectMarket || 'US';
                          return (
                            <tr
                              key={c.symbol}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-2.5 px-4">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {c.displaySymbol}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                                  {c.name}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                                {c.sector}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                                {c.available
                                  ? c.price.toLocaleString('en-US', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })
                                  : '—'}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                                  !c.available
                                    ? 'text-slate-400'
                                    : pos
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {c.available ? `${pos ? '+' : ''}${c.changePct.toFixed(2)}%` : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 hidden md:table-cell">
                                {fmtVol(c.volume)}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleOpenConstituent(targetSymbol, targetMarket)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  <span>Analyze</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'news' && (
              <div className="space-y-3">
                {loading && !detail ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Fetching live market headlines...
                  </div>
                ) : (detail?.news?.length || 0) === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No recent headlines available for {activeMarket?.name}.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80">
                    {detail!.news.map((item, idx) => (
                      <a
                        key={`${item.link}-${idx}`}
                        href={item.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start justify-between gap-4 px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors group"
                      >
                        <div className="space-y-1 min-w-0">
                          <h4 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors leading-snug">
                            {item.title}
                          </h4>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{item.publisher}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{fmtRelativeTime(item.publishedAt)}</span>
                          </div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-500 shrink-0 mt-1" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
};
