import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { MarketType } from '../types';

interface IndexTickerQuote {
  symbol: string;
  label: string;
  price: number;
  change: number;
  changePct: number;
  prevClose: number;
  high: number;
  low: number;
}

interface LiveIndexTickerProps {
  activeStock?: string;
  onSelectIndex?: (symbol: string, market: MarketType) => void;
}

const PRIMARY_SPECS: Array<{ symbol: string; label: string; aliases: string[] }> = [
  { symbol: 'NIFTY 50', label: 'NIFTY', aliases: ['NIFTY 50', 'NIFTY', 'NIFTY50', '^NSEI'] },
  { symbol: 'SENSEX', label: 'SENSEX', aliases: ['SENSEX', 'BSE SENSEX', '^BSESN'] },
  { symbol: 'BANK NIFTY', label: 'BANKNIFTY', aliases: ['BANK NIFTY', 'BANKNIFTY', 'NIFTY BANK', '^NSEBANK'] },
];

const EXTRA_SPECS: Array<{ symbol: string; label: string; aliases: string[] }> = [
  { symbol: 'FIN NIFTY', label: 'FINNIFTY', aliases: ['FIN NIFTY', 'FINNIFTY', 'NIFTY_FIN_SERVICE'] },
  { symbol: 'MIDCAP NIFTY', label: 'MIDCPNIFTY', aliases: ['MIDCAP NIFTY', 'MIDCPNIFTY', '^NSEMDCP50'] },
  { symbol: 'NIFTY IT', label: 'NIFTY IT', aliases: ['NIFTY IT', '^CNXIT'] },
  { symbol: 'INDIA VIX', label: 'INDIA VIX', aliases: ['INDIA VIX', 'INDIAVIX', '^INDIAVIX'] },
];

const ALL_SPECS = [...PRIMARY_SPECS, ...EXTRA_SPECS];
const PRIMARY_QUERY = 'NIFTY%2050:INDEX,SENSEX:INDEX,BANK%20NIFTY:INDEX';
const ALL_QUERY =
  'NIFTY%2050:INDEX,SENSEX:INDEX,BANK%20NIFTY:INDEX,FIN%20NIFTY:INDEX,MIDCAP%20NIFTY:INDEX,NIFTY%20IT:INDEX,INDIA%20VIX:INDEX';

const SESSION_CACHE_KEY = 'predictx_nav_live_indices_v2';
const POLL_INTERVAL_MS = 15_000;

function readCachedSnapshot(): { quotes: IndexTickerQuote[]; updatedAt: string | null } {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return { quotes: [], updatedAt: null };
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.quotes) && parsed.quotes.length > 0) {
      return {
        quotes: parsed.quotes,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      };
    }
  } catch {
  }
  return { quotes: [], updatedAt: null };
}

function writeCachedSnapshot(quotes: IndexTickerQuote[], updatedAt: string) {
  try {
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ quotes, updatedAt }));
  } catch {
  }
}

function isIndiaMarketLiveNow(): boolean {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const day = parts.find((p) => p.type === 'weekday')?.value || '';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    if (day === 'Sat' || day === 'Sun') return false;
    const mins = hour * 60 + minute;
    return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
  } catch {
    return false;
  }
}

function fmtPoints(val: number): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtSignedPoints(val: number): string {
  const sign = val >= 0 ? '+' : '-';
  return `${sign}${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtSignedPct(change: number, changePct: number): string {
  const absPct = Math.abs(changePct).toFixed(2);
  if (absPct === '0.00') return '(0.00%)';
  const sign = change >= 0 ? '+' : '-';
  return `(${sign}${absPct}%)`;
}

function fmtIstTime(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

const DirectionTriangle: React.FC<{ positive: boolean; className?: string }> = ({
  positive,
  className = '',
}) => (
  <svg
    viewBox="0 0 10 8"
    className={`w-2.5 h-2 shrink-0 ${className}`}
    fill="currentColor"
    aria-hidden="true"
  >
    {positive ? <polygon points="5,0.5 9.5,7.5 0.5,7.5" /> : <polygon points="5,7.5 9.5,0.5 0.5,0.5" />}
  </svg>
);

export const LiveIndexTicker: React.FC<LiveIndexTickerProps> = ({
  activeStock = '',
  onSelectIndex,
}) => {
  const initial = useRef(readCachedSnapshot());
  const [quotes, setQuotes] = useState<IndexTickerQuote[]>(initial.current.quotes);
  const [updatedAt, setUpdatedAt] = useState<string | null>(initial.current.updatedAt);
  const [isLoading, setIsLoading] = useState<boolean>(initial.current.quotes.length === 0);
  const [hasError, setHasError] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [marketOpen, setMarketOpen] = useState<boolean>(() => isIndiaMarketLiveNow());
  const [flashMap, setFlashMap] = useState<Record<string, { dir: 'up' | 'down'; seq: number }>>({});
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const [mobileIdx, setMobileIdx] = useState<number>(0);

  const prevPriceRef = useRef<Record<string, number>>({});
  const seqRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const loadedExtrasRef = useRef<boolean>(false);

  useEffect(() => {
    if (initial.current.quotes.length > 0) {
      for (const q of initial.current.quotes) {
        prevPriceRef.current[q.symbol] = q.price;
      }
    }
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchIndices = useCallback(async (force = false, includeExtras = false) => {
    try {
      if (force) setIsRefreshing(true);
      const query = includeExtras || loadedExtrasRef.current ? ALL_QUERY : PRIMARY_QUERY;
      const url = `/api/stock/batch?symbols=${query}${force ? '&force=1' : ''}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const rawQuotes: any[] = Array.isArray(json?.quotes) ? json.quotes : [];
      if (!mountedRef.current) return;

      if (includeExtras) loadedExtrasRef.current = true;

      const bySym = new Map<string, any>();
      for (const rq of rawQuotes) {
        if (rq?.symbol && Number(rq.price) > 0) {
          bySym.set(String(rq.symbol).toUpperCase().trim(), rq);
        }
      }

      const next: IndexTickerQuote[] = [];
      const nextFlashes: Record<string, { dir: 'up' | 'down'; seq: number }> = {};

      for (const spec of ALL_SPECS) {
        const hit = bySym.get(spec.symbol);
        if (!hit) continue;
        const price = Number(hit.price);
        const change = Number(hit.change) || 0;
        const changePct = Number(hit.changePct) || 0;
        const prevClose = Number(hit.prevClose) || 0;
        const high = Number(hit.high) || price;
        const low = Number(hit.low) || price;

        const prev = prevPriceRef.current[spec.symbol];
        if (typeof prev === 'number' && prev > 0 && Math.abs(price - prev) >= 0.01) {
          seqRef.current += 1;
          nextFlashes[spec.symbol] = {
            dir: price > prev ? 'up' : 'down',
            seq: seqRef.current,
          };
        }
        prevPriceRef.current[spec.symbol] = price;

        next.push({
          symbol: spec.symbol,
          label: spec.label,
          price,
          change,
          changePct,
          prevClose,
          high,
          low,
        });
      }

      if (next.length > 0) {
        const ts = typeof json?.fetchedAt === 'string' ? json.fetchedAt : new Date().toISOString();
        setQuotes(next);
        setUpdatedAt(ts);
        setHasError(false);
        writeCachedSnapshot(next, ts);
        if (Object.keys(nextFlashes).length > 0) {
          setFlashMap((prev) => ({ ...prev, ...nextFlashes }));
        }
      } else if (Object.keys(prevPriceRef.current).length === 0) {
        setHasError(true);
      }
      setMarketOpen(isIndiaMarketLiveNow());
    } catch {
      if (mountedRef.current && Object.keys(prevPriceRef.current).length === 0) {
        setHasError(true);
      }
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchIndices(false, false);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchIndices(true, loadedExtrasRef.current);
      }
    }, POLL_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setMarketOpen(isIndiaMarketLiveNow());
        void fetchIndices(true, loadedExtrasRef.current);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetchIndices]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [dropdownOpen]);

  const primaryQuotes = PRIMARY_SPECS.map((s) => quotes.find((q) => q.symbol === s.symbol)).filter(
    (q): q is IndexTickerQuote => Boolean(q)
  );
  const extraQuotes = EXTRA_SPECS.map((s) => quotes.find((q) => q.symbol === s.symbol)).filter(
    (q): q is IndexTickerQuote => Boolean(q)
  );

  useEffect(() => {
    if (primaryQuotes.length <= 1) return;
    const id = window.setInterval(() => {
      setMobileIdx((prev) => (prev + 1) % primaryQuotes.length);
    }, 3600);
    return () => window.clearInterval(id);
  }, [primaryQuotes.length]);

  const normalizedActive = activeStock.trim().toUpperCase();
  const isItemActive = (sym: string) => {
    const spec = ALL_SPECS.find((s) => s.symbol === sym);
    return !!spec && spec.aliases.includes(normalizedActive);
  };

  const handleToggleDropdown = () => {
    const willOpen = !dropdownOpen;
    setDropdownOpen(willOpen);
    if (willOpen && !loadedExtrasRef.current) {
      void fetchIndices(false, true);
    }
  };

  const renderStackedIndex = (q: IndexTickerQuote, animateReveal = false) => {
    const isPos = q.change >= 0;
    const active = isItemActive(q.symbol);
    const flash = flashMap[q.symbol];
    const updatedLabel = fmtIstTime(updatedAt);
    const tooltip = `${q.label}: ${fmtPoints(q.price)} (${fmtSignedPoints(q.change)} ${fmtSignedPct(q.change, q.changePct)}) · Prev Close ${fmtPoints(q.prevClose)}${updatedLabel ? ` · Updated ${updatedLabel} IST` : ''}`;

    return (
      <button
        key={q.symbol}
        type="button"
        onClick={() => onSelectIndex?.(q.symbol, 'INDEX')}
        title={tooltip}
        className={`relative overflow-hidden flex flex-col justify-center text-left px-1.5 xl:px-2 py-1 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          active
            ? 'bg-slate-100/90 dark:bg-slate-800/90'
            : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
        } ${animateReveal ? 'nav-ticker-item-reveal' : ''}`}
      >
        {flash && (
          <span
            key={`${q.symbol}-flash-${flash.seq}`}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 rounded-lg nav-tick-flash ${
              flash.dir === 'up'
                ? 'bg-emerald-400/35 dark:bg-emerald-400/25'
                : 'bg-rose-400/35 dark:bg-rose-400/25'
            }`}
          />
        )}

        <span className="relative text-[10px] xl:text-[11px] font-semibold tracking-wide leading-tight text-slate-800 dark:text-slate-200">
          {q.label}
        </span>

        <span className="relative mt-0.5 inline-flex items-center gap-1 leading-tight font-mono tabular-nums">
          <span
            className={`text-[11px] xl:text-xs font-bold ${
              isPos
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {fmtPoints(q.price)}
          </span>
          <DirectionTriangle
            positive={isPos}
            className={
              isPos
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }
          />
          <span className="text-[10px] xl:text-[11px] font-medium text-slate-700 dark:text-slate-300">
            <span className="hidden 2xl:inline">{fmtSignedPoints(q.change)} </span>
            {fmtSignedPct(q.change, q.changePct)}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div
      ref={dropdownRef}
      className="relative flex-1 min-w-0 flex items-center"
      aria-label="Live Indian market indices"
    >
      {isLoading ? (
        <div className="flex items-center gap-4 px-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <React.Fragment key={i}>
              {i > 0 && (
                <span
                  className="hidden lg:block w-px h-7 bg-slate-200 dark:bg-slate-800 shrink-0"
                  aria-hidden="true"
                />
              )}
              <div className={`${i > 0 ? 'hidden lg:flex' : 'flex'} flex-col gap-1.5`}>
                <div className="w-14 h-2.5 rounded bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
                <div className="w-32 h-3 rounded bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
              </div>
            </React.Fragment>
          ))}
        </div>
      ) : hasError && primaryQuotes.length === 0 ? (
        <button
          type="button"
          onClick={() => void fetchIndices(true, false)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Load live indices</span>
        </button>
      ) : (
        <div className="flex items-center min-w-0 max-w-full">
          <div className="hidden lg:flex items-center min-w-0 overflow-hidden">
            {/* Subtle pulsing live dot */}
            <span
              className="relative flex h-2 w-2 mr-1.5 shrink-0"
              title={
                marketOpen
                  ? `NSE/BSE Live · Auto-updating every 15s${updatedAt ? ` · ${fmtIstTime(updatedAt)} IST` : ''}`
                  : `Live index feed · Auto-updating every 15s${updatedAt ? ` · ${fmtIstTime(updatedAt)} IST` : ''}`
              }
            >
              <span
                className={`nav-live-beacon-ring absolute inline-flex h-full w-full rounded-full ${
                  marketOpen ? 'bg-emerald-400' : 'bg-emerald-400/80'
                }`}
              />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>

            {primaryQuotes.map((q, idx) => (
              <React.Fragment key={q.symbol}>
                {idx > 0 && (
                  <span
                    className="w-px h-6 mx-0.5 xl:mx-1 bg-slate-200 dark:bg-slate-800 shrink-0"
                    aria-hidden="true"
                  />
                )}
                {renderStackedIndex(q)}
              </React.Fragment>
            ))}
          </div>

          <div className="hidden sm:flex lg:hidden items-center min-w-0 overflow-hidden">
            <span className="relative flex h-2 w-2 mr-1.5 shrink-0" aria-hidden="true">
              <span className="nav-live-beacon-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            {primaryQuotes.slice(0, 2).map((q, idx) => (
              <React.Fragment key={q.symbol}>
                {idx > 0 && (
                  <span
                    className="w-px h-6 mx-0.5 bg-slate-200 dark:bg-slate-800 shrink-0"
                    aria-hidden="true"
                  />
                )}
                {renderStackedIndex(q)}
              </React.Fragment>
            ))}
          </div>

          <div className="flex sm:hidden items-center min-w-0 overflow-hidden">
            <span className="relative flex h-2 w-2 mr-1 shrink-0" aria-hidden="true">
              <span className="nav-live-beacon-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            {primaryQuotes[mobileIdx % primaryQuotes.length] &&
              renderStackedIndex(primaryQuotes[mobileIdx % primaryQuotes.length], true)}
          </div>

          <button
            type="button"
            onClick={handleToggleDropdown}
            aria-expanded={dropdownOpen}
            aria-label="View all Indian market indices"
            title="All Indian indices & live refresh"
            className={`ml-1.5 w-7 h-7 rounded-md border flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              dropdownOpen
                ? 'border-blue-400 dark:border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      )}

      {dropdownOpen && (
        <div className="absolute left-0 top-full mt-2 z-50 w-[320px] sm:w-[360px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                <span className="nav-live-beacon-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Indian Market Indices
              </span>
              {updatedAt && (
                <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  · {fmtIstTime(updatedAt)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void fetchIndices(true, true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Refresh quotes now"
            >
              <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[340px] overflow-y-auto">
            {[...primaryQuotes, ...extraQuotes].map((q) => {
              const isPos = q.change >= 0;
              return (
                <button
                  key={`dd-${q.symbol}`}
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    onSelectIndex?.(q.symbol, 'INDEX');
                  }}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{q.label}</div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      Prev {fmtPoints(q.prevClose)}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={`text-xs font-bold inline-flex items-center gap-1 ${
                        isPos
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      <span>{fmtPoints(q.price)}</span>
                      <DirectionTriangle positive={isPos} />
                    </div>
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {fmtSignedPoints(q.change)} {fmtSignedPct(q.change, q.changePct)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default LiveIndexTicker;
