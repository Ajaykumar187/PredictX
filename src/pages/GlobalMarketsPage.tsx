import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe,
  RefreshCw,
  Search,
  ChevronRight,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import type { MarketType } from '../types';
import {
  fetchBatchQuotes,
  fetchGlobalMarketsOverview,
  type BatchQuote,
  type GlobalMarketOverviewItem,
  type GlobalMarketRegion,
  type GlobalRegionalSummary,
} from '../utils/stockApi';
import { useVisiblePolling } from '../utils/livePolling';
import { GlobalMarketDetailModal } from '../components/GlobalMarketDetailModal';
import { NseSectorPerformanceChart } from '../components/NseSectorPerformanceChart';
import { NseSectorMarketCapDonut } from '../components/NseSectorMarketCapDonut';

interface GlobalMarketsPageProps {
  onSelectStock: (symbol: string, market: MarketType) => void;
}

interface MoverDef {
  symbol: string;
  name: string;
  market: MarketType;
}

const REGION_TABS: Array<'All' | GlobalMarketRegion> = [
  'All',
  'India',
  'Americas',
  'Europe',
  'Asia-Pacific',
  'Commodities',
  'Forex & Rates',
];

const TOP_MOVERS: MoverDef[] = [
  { symbol: 'NVDA', name: 'Nvidia Corp', market: 'US' },
  { symbol: 'TMPV', name: 'Tata Motors', market: 'NSE' },
  { symbol: 'RELIANCE', name: 'Reliance Ind', market: 'NSE' },
  { symbol: 'AAPL', name: 'Apple Inc', market: 'US' },
  { symbol: 'TCS', name: 'Tata Consultancy', market: 'NSE' },
  { symbol: 'MSFT', name: 'Microsoft', market: 'US' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', market: 'NSE' },
  { symbol: 'TSLA', name: 'Tesla Inc', market: 'US' },
  { symbol: 'INFY', name: 'Infosys Ltd', market: 'NSE' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', market: 'NSE' },
];

type SortOrder = 'default' | 'gainers' | 'losers' | 'alpha';

function fmtVol(v: number): string {
  if (!v || v <= 0) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return String(v);
}

function fmtMarketValue(m: GlobalMarketOverviewItem): string {
  if (!m.available || !(m.price > 0)) return 'Unavailable';
  const decimals = m.id === 'eurusd' || m.id === 'usdinr' ? 4 : m.id === 'us10y' ? 3 : 2;
  const num = m.price.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (m.currency === '%') return `${num}%`;
  const isPricedAsset = m.region === 'Commodities' || m.id === 'usdinr' || m.id === 'eurusd';
  if (isPricedAsset && m.currencySymbol) {
    return `${m.currencySymbol}${num}`;
  }
  return num;
}

function fmtMarketChange(m: GlobalMarketOverviewItem): string {
  const decimals = m.id === 'eurusd' || m.id === 'usdinr' ? 4 : m.id === 'us10y' ? 3 : 2;
  const sign = m.change >= 0 ? '+' : '-';
  const absVal = Math.abs(m.change).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${absVal}`;
}

const nowTime = () =>
  new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const Sparkline: React.FC<{ points: number[]; positive: boolean }> = ({ points, positive }) => {
  if (!points || points.length < 2) {
    return <div className="w-20 h-7 shrink-0" aria-hidden="true" />;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const width = 80;
  const height = 28;
  const pad = 2;

  const coords = points.map((v, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const stroke = positive ? '#10b981' : '#f43f5e';
  const polylinePoints = coords.join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylinePoints}
      />
    </svg>
  );
};

export const GlobalMarketsPage: React.FC<GlobalMarketsPageProps> = ({ onSelectStock }) => {
  const [markets, setMarkets] = useState<GlobalMarketOverviewItem[]>([]);
  const [regionalSummary, setRegionalSummary] = useState<GlobalRegionalSummary[]>([]);
  const [moverQuotes, setMoverQuotes] = useState<Record<string, BatchQuote>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [lastSynced, setLastSynced] = useState<string>('');

  const [activeRegion, setActiveRegion] = useState<'All' | GlobalMarketRegion>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('default');
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [tickFlash, setTickFlash] = useState<Record<string, 'up' | 'down'>>({});

  const prevPricesRef = useRef<Record<string, number>>({});
  const inFlightRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const loadAll = useCallback(async (force = false, showSpinner = true) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (showSpinner) setRefreshing(true);
    setError('');
    try {
      const [overviewRes, moversList] = await Promise.all([
        fetchGlobalMarketsOverview(force),
        fetchBatchQuotes(
          TOP_MOVERS.map((m) => ({ symbol: m.symbol, market: m.market })),
          force
        ),
      ]);

      if (!mountedRef.current) return;

      if (overviewRes.success && overviewRes.markets.length > 0) {
        const nextFlashes: Record<string, 'up' | 'down'> = {};
        for (const item of overviewRes.markets) {
          if (item.available && item.price > 0) {
            const prev = prevPricesRef.current[item.id];
            if (typeof prev === 'number' && prev > 0 && item.price !== prev) {
              nextFlashes[item.id] = item.price > prev ? 'up' : 'down';
            }
            prevPricesRef.current[item.id] = item.price;
          }
        }

        setMarkets(overviewRes.markets);
        setRegionalSummary(overviewRes.regionalSummary || []);
        setLastSynced(nowTime());

        if (Object.keys(nextFlashes).length > 0) {
          setTickFlash(nextFlashes);
          if (flashTimerRef.current !== null) {
            window.clearTimeout(flashTimerRef.current);
          }
          flashTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) setTickFlash({});
          }, 1100);
        }
      } else if (overviewRes.error) {
        setError(overviewRes.error);
      }

      if (moversList.length > 0) {
        const next: Record<string, BatchQuote> = {};
        for (const q of moversList) {
          next[`${q.symbol.toUpperCase()}|${q.market.toUpperCase()}`] = q;
        }
        setMoverQuotes((prev) => ({ ...prev, ...next }));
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
    ({ reason }) => loadAll(reason !== 'initial', reason === 'initial'),
    15_000
  );

  const breadth = useMemo(() => {
    const loaded = markets.filter((m) => m.available);
    const total = loaded.length;
    if (total === 0) {
      return {
        total: 0,
        adv: 0,
        dec: 0,
        advPct: 0,
        decPct: 0,
        mood: 'Syncing Global Session',
        topGainer: null as GlobalMarketOverviewItem | null,
        topLoser: null as GlobalMarketOverviewItem | null,
      };
    }
    const adv = loaded.filter((m) => m.changePct > 0).length;
    const dec = loaded.filter((m) => m.changePct < 0).length;
    const decided = Math.max(1, adv + dec);
    const advPct = Number(((adv / decided) * 100).toFixed(1));
    const decPct = Number(((dec / decided) * 100).toFixed(1));
    const sorted = [...loaded].sort((a, b) => b.changePct - a.changePct);
    const mood =
      advPct >= 60
        ? 'Risk-On Global Breadth'
        : advPct <= 40
          ? 'Risk-Off Defensive Breadth'
          : 'Mixed Cross-Asset Session';

    return {
      total,
      adv,
      dec,
      advPct,
      decPct,
      mood,
      topGainer: sorted[0] || null,
      topLoser: sorted[sorted.length - 1] || null,
    };
  }, [markets]);

  const filteredMarkets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = markets.filter((m) => {
      if (activeRegion !== 'All' && m.region !== activeRegion) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.shortName.toLowerCase().includes(q) ||
        m.country.toLowerCase().includes(q) ||
        m.exchange.toLowerCase().includes(q) ||
        m.region.toLowerCase().includes(q) ||
        m.yahooSymbol.toLowerCase().includes(q)
      );
    });

    if (sortOrder === 'gainers') {
      list = [...list].sort((a, b) => (b.available ? b.changePct : -999) - (a.available ? a.changePct : -999));
    } else if (sortOrder === 'losers') {
      list = [...list].sort((a, b) => (a.available ? a.changePct : 999) - (b.available ? b.changePct : 999));
    } else if (sortOrder === 'alpha') {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [markets, activeRegion, searchQuery, sortOrder]);

  const moversSorted = useMemo(() => {
    return TOP_MOVERS.map((m) => ({
      ...m,
      quote: moverQuotes[`${m.symbol.toUpperCase()}|${m.market.toUpperCase()}`],
    })).sort((a, b) => (b.quote?.changePct ?? -999) - (a.quote?.changePct ?? -999));
  }, [moverQuotes]);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <Globe className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <span>Global Markets Intelligence</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tap any global index, commodity, currency, or yield to open live charts, comparisons, technicals, constituents, and market news.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs shrink-0">
            {lastSynced && (
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Synced {lastSynced} · 15s live
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadAll(true, true)}
              disabled={refreshing}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1 border-t border-slate-100 dark:border-slate-800/80">
          <div className="lg:col-span-6 space-y-2 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 dark:text-white">{breadth.mood}</span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {breadth.total > 0
                  ? `${breadth.adv} Adv · ${breadth.dec} Dec · ${breadth.total} Live`
                  : 'Loading breadth...'}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              {breadth.total > 0 && (
                <>
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${breadth.advPct}%` }}
                  />
                  <div
                    className="h-full bg-rose-500 transition-all"
                    style={{ width: `${breadth.decPct}%` }}
                  />
                </>
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {breadth.total > 0 ? `${breadth.advPct}% Advancing` : '—'}
              </span>
              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                {breadth.total > 0 ? `${breadth.decPct}% Declining` : '—'}
              </span>
            </div>
          </div>

          <div className="lg:col-span-6 grid grid-cols-2 gap-3 pt-3">
            <button
              type="button"
              disabled={!breadth.topGainer}
              onClick={() => breadth.topGainer && setSelectedMarketId(breadth.topGainer.id)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-700 text-left transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Session Leader</div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {breadth.topGainer?.shortName || '—'}
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                  {breadth.topGainer
                    ? `${breadth.topGainer.changePct >= 0 ? '+' : ''}${breadth.topGainer.changePct.toFixed(2)}%`
                    : '—'}
                </span>
              </div>
            </button>

            <button
              type="button"
              disabled={!breadth.topLoser}
              onClick={() => breadth.topLoser && setSelectedMarketId(breadth.topLoser.id)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-rose-400 dark:hover:border-rose-700 text-left transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Session Laggard</div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {breadth.topLoser?.shortName || '—'}
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 shrink-0">
                  {breadth.topLoser
                    ? `${breadth.topLoser.changePct >= 0 ? '+' : ''}${breadth.topLoser.changePct.toFixed(2)}%`
                    : '—'}
                </span>
              </div>
            </button>
          </div>
        </div>

        {regionalSummary.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2">
            {regionalSummary.map((r) => {
              const isSelected = activeRegion === r.region;
              const isPos = r.avgChangePct >= 0;
              return (
                <button
                  key={r.region}
                  type="button"
                  onClick={() => setActiveRegion(isSelected ? 'All' : r.region)}
                  className={`px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {r.region}
                    </span>
                    <span
                      className={`text-xs font-bold font-mono tabular-nums shrink-0 ${
                        isPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isPos ? '+' : ''}
                      {r.avgChangePct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {r.advances}↑ · {r.declines}↓
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7 flex flex-col [&>section]:flex-1">
          <NseSectorPerformanceChart
            onOpenGlobalMarket={(id) => setSelectedMarketId(id)}
            onSelectStock={onSelectStock}
          />
        </div>
        <div className="xl:col-span-5 flex flex-col [&>section]:flex-1">
          <NseSectorMarketCapDonut onSelectStock={onSelectStock} />
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
            {REGION_TABS.map((tab) => {
              const count =
                tab === 'All' ? markets.length : markets.filter((m) => m.region === tab).length;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveRegion(tab)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeRegion === tab
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search market, country, ticker..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              />
            </div>

            <div className="relative flex items-center">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Sort global markets"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                className="h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
              >
                <option value="default">Default Order</option>
                <option value="gainers">Top Gainers</option>
                <option value="losers">Top Losers</option>
                <option value="alpha">A – Z</option>
              </select>
            </div>
          </div>
        </div>

        {error && markets.length === 0 && (
          <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadAll(true, true)}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading && markets.length === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="h-[132px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-4 animate-pulse space-y-3"
              >
                <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-700" />
                <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-700" />
                <div className="h-6 w-24 rounded bg-slate-200 dark:bg-slate-700" />
              </div>
            ))}
          </div>
        ) : filteredMarkets.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No markets match &ldquo;{searchQuery}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveRegion('All');
              }}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredMarkets.map((m) => {
              const isPos = m.changePct >= 0;
              const isOpen = m.sessionStatus === 'Open' || m.sessionStatus === '24h Active';
              const flashDir = tickFlash[m.id];
              const cardFlashClass =
                flashDir === 'up'
                  ? 'border-emerald-500/70 bg-emerald-50/50 dark:bg-emerald-950/20'
                  : flashDir === 'down'
                    ? 'border-rose-500/70 bg-rose-50/50 dark:bg-rose-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80';
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMarketId(m.id)}
                  className={`group p-4 rounded-xl border ${cardFlashClass} hover:border-blue-500/70 dark:hover:border-blue-500/70 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 text-left transition-colors duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 flex flex-col justify-between gap-2.5`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      {m.country} · {m.exchange}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums shrink-0">
                      <span
                        className={
                          isOpen
                            ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {m.sessionStatus === '24h Active' ? '24h' : m.sessionStatus}
                      </span>
                      <span aria-hidden="true">·</span>
                      <Clock className="w-2.5 h-2.5" />
                      <span>{m.localTime}</span>
                    </span>
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                          {m.name}
                        </h3>
                      </div>
                      <div
                        className={`mt-1 text-base font-bold font-mono tabular-nums transition-colors duration-300 ${
                          flashDir === 'up'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : flashDir === 'down'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {fmtMarketValue(m)}
                      </div>
                      <div
                        className={`mt-0.5 inline-flex items-center gap-0.5 text-xs font-semibold font-mono tabular-nums ${
                          !m.available
                            ? 'text-slate-400'
                            : isPos
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {m.available ? (
                          <>
                            {isPos ? (
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {fmtMarketChange(m)} ({isPos ? '+' : ''}
                              {m.changePct.toFixed(2)}%)
                            </span>
                          </>
                        ) : (
                          <span>—</span>
                        )}
                      </div>
                    </div>

                    <Sparkline points={m.sparkline} positive={isPos} />
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
                    <div className="flex-1 flex items-center gap-2 min-w-0">
                      <div className="relative h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
                        {m.dayRangePct !== null && (
                          <div
                            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rounded-full ${
                              isPos ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                            style={{ left: `${m.dayRangePct}%` }}
                          />
                        )}
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                        5D trend
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors shrink-0">
                      <span>Details</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Active Cross-Market Equity Leaders
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Live daily performance across major NSE &amp; US equities · Tap any stock for full analysis
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {moversSorted.map((m) => {
            const q = m.quote;
            const chg = q?.changePct ?? 0;
            const isPos = chg >= 0;
            const curr = m.market === 'US' ? '$' : '₹';
            return (
              <button
                key={`${m.symbol}-${m.market}`}
                type="button"
                onClick={() => onSelectStock(m.symbol, m.market)}
                className={`p-3.5 rounded-xl text-left transition-colors border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  !q
                    ? 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                    : isPos
                      ? 'bg-emerald-500/5 hover:bg-emerald-500/10 border-emerald-500/25'
                      : 'bg-rose-500/5 hover:bg-rose-500/10 border-rose-500/25'
                }`}
              >
                <div className="flex justify-between items-start gap-1">
                  <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {m.symbol}
                  </span>
                  <span
                    className={`text-xs font-bold font-mono tabular-nums shrink-0 ${
                      !q
                        ? 'text-slate-400'
                        : isPos
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {q ? `${isPos ? '+' : ''}${chg.toFixed(2)}%` : '—'}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5 truncate">
                  {m.name} · {m.market}
                </span>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums mt-2">
                  <span>
                    {q ? `${curr}${q.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}
                  </span>
                  <span>Vol {q ? fmtVol(q.volume) : '—'}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {selectedMarketId && (
        <GlobalMarketDetailModal
          marketId={selectedMarketId}
          allMarkets={markets}
          onChangeMarket={(nextId) => setSelectedMarketId(nextId)}
          onClose={() => setSelectedMarketId(null)}
          onSelectStock={onSelectStock}
        />
      )}
    </div>
  );
};
