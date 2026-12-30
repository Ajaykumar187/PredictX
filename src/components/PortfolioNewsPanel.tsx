import React, { useEffect, useMemo, useState } from 'react';
import {
  Newspaper,
  RefreshCw,
  ExternalLink,
  Search,
  X,
  ArrowUpRight,
  ArrowDownRight,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ListChecks,
  Loader2,
  PlusCircle,
  AlertCircle,
  Pause,
  Play,
  Minus,
  Sparkles,
} from 'lucide-react';
import type { MarketType, PortfolioHolding, WatchlistItem } from '../types';
import type { PortfolioNewsItem, PortfolioNewsAiSentimentItem } from '../utils/stockApi';
import type { PortfolioLiveQuote } from './PortfolioDailyGainChart';
import { analyzeHeadline, type Mood, type NewsCategory } from '../utils/sentiment';
import { summarizeNewsArticle, type NewsSummaryData } from '../utils/newsSummaryApi';

export interface EnrichedHoldingContext {
  symbol: string;
  market: MarketType;
  quantity: number;
  current: number;
  pnl: number;
  pnlPct: number;
  livePrice: number | null;
  todayGainPct: number | null;
}

interface SummarySlot {
  loading: boolean;
  expanded: boolean;
  summary?: NewsSummaryData;
  error?: string;
}

const cleanKey = (sym: string) => sym.toUpperCase().replace(/\.(NS|BO)$/i, '').trim();

function formatRelativeTime(ts: number | null): string {
  if (!ts || !Number.isFinite(ts)) return 'Recent';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMin <= 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.round(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function fmtPrice(val: number, market: MarketType): string {
  const prefix = market === 'US' ? '$' : '₹';
  return `${prefix}${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtCompactInr(val: number, market: MarketType): string {
  const prefix = market === 'US' ? '$' : '₹';
  const abs = Math.abs(val);
  if (abs >= 1e7) return `${prefix}${(val / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${prefix}${(val / 1e5).toFixed(2)}L`;
  return `${prefix}${Math.round(val).toLocaleString('en-IN')}`;
}

function moodLabel(mood: Mood): string {
  if (mood === 'positive') return 'Positive';
  if (mood === 'negative') return 'Negative';
  return 'Neutral';
}

function moodTextClass(mood: Mood): string {
  if (mood === 'positive') return 'text-emerald-600 dark:text-emerald-400';
  if (mood === 'negative') return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-500 dark:text-slate-400';
}

const HIGH_IMPACT_CATEGORIES = new Set<NewsCategory>([
  'Earnings',
  'Corporate',
  'Orders & Deals',
  'Regulatory',
]);

const AiSentimentBadge: React.FC<{
  item?: PortfolioNewsAiSentimentItem;
  loading?: boolean;
}> = ({ item, loading }) => {
  if (item) {
    const isBullish = item.sentiment === 'Bullish';
    const isBearish = item.sentiment === 'Bearish';
    const toneClass = isBullish
      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
      : isBearish
        ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
        : 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-400/25';

    return (
      <span
        title={`AI Sentiment (${item.sentiment}): ${item.reason}`}
        aria-label={`AI sentiment: ${item.sentiment}. ${item.reason}`}
        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-bold leading-none whitespace-nowrap shrink-0 select-none ${toneClass}`}
      >
        {isBullish ? (
          <ArrowUpRight className="w-2.5 h-2.5 shrink-0" />
        ) : isBearish ? (
          <ArrowDownRight className="w-2.5 h-2.5 shrink-0" />
        ) : (
          <Minus className="w-2.5 h-2.5 shrink-0" />
        )}
        <span>{item.sentiment}</span>
      </span>
    );
  }

  if (loading) {
    return (
      <span
        aria-label="Analyzing headline sentiment"
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700/80 bg-slate-100/80 dark:bg-slate-800/70 text-[10px] font-medium text-slate-400 dark:text-slate-500 leading-none whitespace-nowrap shrink-0"
      >
        <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
        <span>AI</span>
      </span>
    );
  }

  return null;
};

interface PortfolioNewsTickerProps {
  items: PortfolioNewsItem[];
  liveQuotes: Record<string, PortfolioLiveQuote>;
  onSelectStock: (symbol: string, market: MarketType) => void;
  defaultMode?: 'marquee' | 'fade';
  aiSentiments?: Record<string, PortfolioNewsAiSentimentItem>;
  aiSentimentLoading?: boolean;
  aiSentimentError?: string;
  onRetryAiSentiment?: () => void;
}

export const PortfolioNewsTicker: React.FC<PortfolioNewsTickerProps> = ({
  items,
  liveQuotes,
  onSelectStock,
  defaultMode = 'marquee',
  aiSentiments,
  aiSentimentLoading = false,
  aiSentimentError,
  onRetryAiSentiment,
}) => {
  const [mode, setMode] = useState<'marquee' | 'fade'>(defaultMode);
  const [paused, setPaused] = useState(false);
  const [fadeIdx, setFadeIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const tickerEntries = useMemo(() => {
    return items.slice(0, 12).map((item) => {
      const lead = item.matchedSymbols[0];
      const sym = cleanKey(lead?.symbol || item.primarySymbol);
      const market = lead?.market || item.primaryMarket;
      const quote = liveQuotes[sym];
      return {
        id: item.id,
        title: item.title,
        link: item.link,
        publisher: item.publisher,
        timeLabel: formatRelativeTime(item.time),
        symbol: sym,
        market,
        changePct: quote ? quote.changePct : null,
        aiSentiment: aiSentiments?.[item.id],
      };
    });
  }, [items, liveQuotes, aiSentiments]);

  const count = tickerEntries.length;
  const safeIdx = count > 0 ? fadeIdx % count : 0;

  useEffect(() => {
    if (mode !== 'fade' || paused || isHovered || count <= 1) return;
    const timer = window.setInterval(() => {
      setFadeIdx((prev) => (prev + 1) % count);
    }, 4800);
    return () => window.clearInterval(timer);
  }, [mode, paused, isHovered, count]);

  if (count === 0) return null;

  const durationSec = Math.max(30, Math.min(105, count * 8.2));
  const currentEntry = tickerEntries[safeIdx];
  const hasAnyAiBadge = tickerEntries.some((entry) => Boolean(entry.aiSentiment));

  const renderEntry = (entry: (typeof tickerEntries)[number], keyPrefix: string) => {
    const isUp = (entry.changePct ?? 0) >= 0;
    return (
      <div
        key={`${keyPrefix}_${entry.id}`}
        className="inline-flex items-center gap-2 pr-7 mr-7 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap shrink-0"
      >
        <button
          type="button"
          onClick={() => onSelectStock(entry.symbol, entry.market)}
          className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
        >
          <span>{entry.symbol}</span>
          {entry.changePct !== null && (
            <span
              className={
                isUp
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {isUp ? '+' : ''}
              {entry.changePct.toFixed(2)}%
            </span>
          )}
        </button>

        <AiSentimentBadge item={entry.aiSentiment} loading={aiSentimentLoading} />

        <a
          href={entry.link}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors max-w-[360px] truncate"
          title={entry.title}
        >
          {entry.title}
        </a>

        <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
          {entry.timeLabel}
        </span>
      </div>
    );
  };

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200/80 dark:border-slate-800 px-4 py-2 flex items-center gap-3 overflow-hidden"
    >
      <div className="flex items-center gap-1.5 shrink-0 pr-3 border-r border-slate-200 dark:border-slate-800">
        <span className="text-[11px] font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          Live Wire
        </span>
        {(hasAnyAiBadge || aiSentimentLoading) && (
          <span
            title="AI-powered Bullish, Bearish & Neutral sentiment analysis"
            className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap"
          >
            <Sparkles className="w-2.5 h-2.5" />
            <span>AI</span>
          </span>
        )}
        <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap">
          {count}
        </span>
      </div>

      {mode === 'marquee' ? (
        <div
          className="portfolio-ticker-viewport relative flex-1 min-w-0 overflow-hidden"
          role="region"
          aria-label="Scrolling portfolio news headlines"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-6 z-10 bg-gradient-to-r from-slate-50 dark:from-slate-950 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 z-10 bg-gradient-to-l from-slate-50 dark:from-slate-950 to-transparent"
          />

          <div
            className={`portfolio-ticker-track items-center ${paused ? 'is-paused' : ''}`}
            style={{ '--ticker-duration': `${durationSec}s` } as React.CSSProperties}
          >
            <div className="flex items-center">
              {tickerEntries.map((entry) => renderEntry(entry, 'a'))}
            </div>
            <div className="flex items-center" aria-hidden="true">
              {tickerEntries.map((entry) => renderEntry(entry, 'b'))}
            </div>
          </div>
        </div>
      ) : (
        <div
          className="flex-1 min-w-0 overflow-hidden"
          role="region"
          aria-live="polite"
          aria-label="Rotating portfolio news headline"
        >
          <div
            key={`${currentEntry.id}_${safeIdx}`}
            className="portfolio-news-fade-in flex items-center gap-2 min-w-0"
          >
            <button
              type="button"
              onClick={() => onSelectStock(currentEntry.symbol, currentEntry.market)}
              className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{currentEntry.symbol}</span>
              {currentEntry.changePct !== null && (
                <span
                  className={
                    currentEntry.changePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  {currentEntry.changePct >= 0 ? '+' : ''}
                  {currentEntry.changePct.toFixed(2)}%
                </span>
              )}
            </button>

            <AiSentimentBadge item={currentEntry.aiSentiment} loading={aiSentimentLoading} />

            <a
              href={currentEntry.link}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors truncate min-w-0"
              title={currentEntry.title}
            >
              {currentEntry.title}
            </a>

            <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
              {currentEntry.publisher} · {currentEntry.timeLabel}
            </span>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1 shrink-0 pl-2 border-l border-slate-200 dark:border-slate-800">
        {aiSentimentError && !aiSentimentLoading && !hasAnyAiBadge && onRetryAiSentiment && (
          <button
            type="button"
            onClick={onRetryAiSentiment}
            title={aiSentimentError}
            className="inline-flex items-center gap-1 px-2 py-0.5 mr-1 rounded border border-amber-300/70 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-[10px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <AlertCircle className="w-2.5 h-2.5 shrink-0" />
            <span>Retry AI</span>
          </button>
        )}

        {mode === 'fade' && count > 1 && (
          <div className="hidden sm:flex items-center gap-0.5 mr-1">
            <button
              type="button"
              onClick={() => setFadeIdx((prev) => (prev - 1 + count) % count)}
              aria-label="Previous headline"
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 px-0.5">
              {safeIdx + 1}/{count}
            </span>
            <button
              type="button"
              onClick={() => setFadeIdx((prev) => (prev + 1) % count)}
              aria-label="Next headline"
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="hidden md:inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setMode('marquee')}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'marquee'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Marquee
          </button>
          <button
            type="button"
            onClick={() => setMode('fade')}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'fade'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Fade
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? 'Resume ticker' : 'Pause ticker'}
          title={paused ? 'Resume ticker' : 'Pause ticker'}
          className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
        </button>
      </div>
    </div>
  );
};

export interface PortfolioNewsPanelProps {
  holdings: EnrichedHoldingContext[];
  rawHoldings: PortfolioHolding[];
  watchlist: WatchlistItem[];
  liveQuotes: Record<string, PortfolioLiveQuote>;
  items: PortfolioNewsItem[];
  loading: boolean;
  error?: string;
  fetchedAt?: string;
  aiSentiments?: Record<string, PortfolioNewsAiSentimentItem>;
  aiSentimentLoading?: boolean;
  aiSentimentError?: string;
  onRetryAiSentiment?: () => void;
  includeWatchlist: boolean;
  onToggleIncludeWatchlist: (next: boolean) => void;
  onRefresh: () => void;
  onSelectStock: (symbol: string, market: MarketType) => void;
  onAddFirstHolding: () => void;
}

export const PortfolioNewsPanel: React.FC<PortfolioNewsPanelProps> = ({
  holdings,
  rawHoldings,
  watchlist,
  liveQuotes,
  items,
  loading,
  error,
  fetchedAt,
  aiSentiments,
  aiSentimentLoading,
  aiSentimentError,
  onRetryAiSentiment,
  includeWatchlist,
  onToggleIncludeWatchlist,
  onRefresh,
  onSelectStock,
  onAddFirstHolding,
}) => {
  const [selectedSymbol, setSelectedSymbol] = useState<string>('ALL');
  const [moodFilter, setMoodFilter] = useState<'all' | Mood>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | NewsCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [summaries, setSummaries] = useState<Record<string, SummarySlot>>({});

  const holdingExposureMap = useMemo(() => {
    const map = new Map<
      string,
      {
        symbol: string;
        market: MarketType;
        quantity: number;
        current: number;
        pnl: number;
        livePrice: number | null;
        changePct: number | null;
      }
    >();
    for (const h of holdings) {
      const k = cleanKey(h.symbol);
      const prev = map.get(k);
      if (prev) {
        prev.quantity += h.quantity;
        prev.current += h.current;
        prev.pnl += h.pnl;
      } else {
        map.set(k, {
          symbol: k,
          market: h.market,
          quantity: h.quantity,
          current: h.current,
          pnl: h.pnl,
          livePrice: h.livePrice,
          changePct: h.todayGainPct,
        });
      }
    }
    return map;
  }, [holdings]);

  const scoredItems = useMemo(() => {
    return items.map((item) => {
      const analysis = analyzeHeadline(item.title);
      return {
        ...item,
        mood: analysis.mood,
        score: analysis.score,
        category: analysis.category,
        signals: analysis.signals,
      };
    });
  }, [items]);

  const trackedStocks = useMemo(() => {
    const counts = new Map<string, number>();
    for (const story of scoredItems) {
      for (const m of story.matchedSymbols) {
        const k = cleanKey(m.symbol);
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }

    const list: Array<{
      symbol: string;
      market: MarketType;
      sourceTag: 'holding' | 'watchlist';
      newsCount: number;
      changePct: number | null;
      currentValue: number;
    }> = [];
    const seen = new Set<string>();

    for (const h of holdingExposureMap.values()) {
      seen.add(h.symbol);
      const q = liveQuotes[h.symbol];
      list.push({
        symbol: h.symbol,
        market: h.market,
        sourceTag: 'holding',
        newsCount: counts.get(h.symbol) || 0,
        changePct: q ? q.changePct : h.changePct,
        currentValue: h.current,
      });
    }

    if (includeWatchlist) {
      for (const w of watchlist) {
        const k = cleanKey(w.symbol);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        const q = liveQuotes[k];
        list.push({
          symbol: k,
          market: w.market,
          sourceTag: 'watchlist',
          newsCount: counts.get(k) || 0,
          changePct: q ? q.changePct : null,
          currentValue: 0,
        });
      }
    }

    return list.sort((a, b) => {
      if (b.newsCount !== a.newsCount) return b.newsCount - a.newsCount;
      return b.currentValue - a.currentValue;
    });
  }, [scoredItems, holdingExposureMap, includeWatchlist, watchlist, liveQuotes]);

  const activeSymbol =
    selectedSymbol === 'ALL' || trackedStocks.some((s) => s.symbol === selectedSymbol)
      ? selectedSymbol
      : 'ALL';

  const availableCategories = useMemo(() => {
    const set = new Set<NewsCategory>();
    for (const item of scoredItems) set.add(item.category);
    return Array.from(set);
  }, [scoredItems]);

  const filteredItems = useMemo(() => {
    const qTerms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return scoredItems.filter((item) => {
      if (
        activeSymbol !== 'ALL' &&
        !item.matchedSymbols.some((m) => cleanKey(m.symbol) === activeSymbol)
      ) {
        return false;
      }
      if (moodFilter !== 'all' && item.mood !== moodFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (qTerms.length > 0) {
        const hay = [
          item.title,
          item.publisher,
          item.category,
          item.matchedSymbols.map((m) => m.symbol).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!qTerms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [scoredItems, activeSymbol, moodFilter, categoryFilter, searchQuery]);

  const stats = useMemo(() => {
    const total = scoredItems.length;
    const pos = scoredItems.filter((i) => i.mood === 'positive').length;
    const neg = scoredItems.filter((i) => i.mood === 'negative').length;
    const neu = total - pos - neg;
    const highImpact = scoredItems.filter((i) => HIGH_IMPACT_CATEGORIES.has(i.category)).length;
    const coveredCount = trackedStocks.filter((s) => s.newsCount > 0).length;
    const topStock = trackedStocks.find((s) => s.newsCount > 0) || null;
    return {
      total,
      pos,
      neg,
      neu,
      posPct: total ? Math.round((pos / total) * 100) : 0,
      negPct: total ? Math.round((neg / total) * 100) : 0,
      neuPct: total ? Math.max(0, 100 - Math.round((pos / total) * 100) - Math.round((neg / total) * 100)) : 0,
      highImpact,
      coveredCount,
      topStock,
    };
  }, [scoredItems, trackedStocks]);

  const handleSummarize = async (item: PortfolioNewsItem, forceRetry = false) => {
    const slotKey = item.id;
    const existing = summaries[slotKey];
    if (!forceRetry && existing?.summary) {
      setSummaries((prev) => ({
        ...prev,
        [slotKey]: { ...existing, expanded: !existing.expanded },
      }));
      return;
    }
    if (existing?.loading) return;

    setSummaries((prev) => ({
      ...prev,
      [slotKey]: { loading: true, expanded: true },
    }));

    const res = await summarizeNewsArticle({
      title: item.title,
      url: item.link,
      publisher: item.publisher,
      symbol: item.primarySymbol,
    });

    setSummaries((prev) => ({
      ...prev,
      [slotKey]: res.ok
        ? { loading: false, expanded: true, summary: res.summary }
        : { loading: false, expanded: true, error: res.error || 'Unable to condense this article.' },
    }));
  };

  const hasAnySymbols = rawHoldings.length > 0 || (includeWatchlist && watchlist.length > 0);
  const syncedLabel = fetchedAt
    ? new Date(fetchedAt).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  if (!hasAnySymbols) {
    return (
      <section className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center space-y-4">
        <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-900/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
          <Newspaper className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-md mx-auto">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Portfolio News Feed
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Add stocks to your portfolio to track breaking news, quarterly results, brokerage calls, and corporate actions tailored to every stock you own.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3 flex-wrap pt-1">
          <button
            type="button"
            onClick={onAddFirstHolding}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Add First Holding</span>
          </button>
          {watchlist.length > 0 && !includeWatchlist && (
            <button
              type="button"
              onClick={() => onToggleIncludeWatchlist(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Show Watchlist News ({watchlist.length})</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Portfolio News</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live news &amp; corporate updates tagged to your holdings
              {syncedLabel ? ` · Updated ${syncedLabel}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {watchlist.length > 0 && (
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => onToggleIncludeWatchlist(false)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    !includeWatchlist
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Holdings ({holdingExposureMap.size})
                </button>
                <button
                  type="button"
                  onClick={() => onToggleIncludeWatchlist(true)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    includeWatchlist
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  + Watchlist ({watchlist.length})
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-500' : ''}`} />
              <span>{loading ? 'Updating...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-100 dark:divide-slate-800">
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Stories Tracked
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                {loading && stats.total === 0 ? '—' : stats.total}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                across {stats.coveredCount}/{trackedStocks.length} stocks
              </span>
            </div>
          </div>

          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Headline Sentiment
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs font-mono tabular-nums font-bold">
              <span className="text-emerald-600 dark:text-emerald-400">{stats.pos} Pos</span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-500 dark:text-slate-400">{stats.neu} Neu</span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-rose-600 dark:text-rose-400">{stats.neg} Neg</span>
            </div>
            {stats.total > 0 && (
              <div className="mt-2 h-1.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                {stats.posPct > 0 && (
                  <div className="bg-emerald-500 h-full" style={{ width: `${stats.posPct}%` }} />
                )}
                {stats.neuPct > 0 && (
                  <div className="bg-slate-300 dark:bg-slate-600 h-full" style={{ width: `${stats.neuPct}%` }} />
                )}
                {stats.negPct > 0 && (
                  <div className="bg-rose-500 h-full" style={{ width: `${stats.negPct}%` }} />
                )}
              </div>
            )}
          </div>

          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Most In News
            </div>
            {stats.topStock ? (
              <div className="mt-1 flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedSymbol(stats.topStock!.symbol)}
                  className="text-sm font-extrabold font-mono text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 truncate cursor-pointer"
                >
                  {stats.topStock.symbol}
                </button>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {stats.topStock.newsCount} stories
                </span>
                {stats.topStock.changePct !== null && (
                  <span
                    className={`text-[11px] font-mono tabular-nums font-bold shrink-0 ${
                      stats.topStock.changePct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {stats.topStock.changePct >= 0 ? '+' : ''}
                    {stats.topStock.changePct.toFixed(2)}%
                  </span>
                )}
              </div>
            ) : (
              <div className="mt-1 text-sm font-bold text-slate-400">—</div>
            )}
          </div>

          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Earnings &amp; Catalysts
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                {loading && stats.total === 0 ? '—' : stats.highImpact}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                results, orders, corporate
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {scoredItems.length > 0 && (
          <PortfolioNewsTicker
            items={items}
            liveQuotes={liveQuotes}
            onSelectStock={onSelectStock}
            defaultMode="marquee"
            aiSentiments={aiSentiments}
            aiSentimentLoading={aiSentimentLoading}
            aiSentimentError={aiSentimentError}
            onRetryAiSentiment={onRetryAiSentiment}
          />
        )}

        <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
            <button
              type="button"
              onClick={() => setSelectedSymbol('ALL')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSymbol === 'ALL'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <span>All Stocks</span>
              <span className="font-mono tabular-nums opacity-75">({scoredItems.length})</span>
            </button>

            {trackedStocks.map((st) => {
              const isSelected = activeSymbol === st.symbol;
              const pos = (st.changePct ?? 0) >= 0;
              return (
                <button
                  key={st.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(isSelected ? 'ALL' : st.symbol)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                    isSelected
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="font-mono">{st.symbol}</span>
                  {st.changePct !== null && (
                    <span
                      className={`font-mono tabular-nums text-[11px] font-bold ${
                        isSelected
                          ? 'text-blue-100'
                          : pos
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {pos ? '+' : ''}
                      {st.changePct.toFixed(1)}%
                    </span>
                  )}
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      isSelected ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {st.newsCount}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && searchQuery) setSearchQuery('');
                }}
                placeholder="Search holdings, earnings, dividend, order..."
                aria-label="Search portfolio news"
                className="w-full pl-8 pr-8 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(['all', 'positive', 'negative', 'neutral'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMoodFilter(m)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      moodFilter === m
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {m === 'all' ? 'All Moods' : moodLabel(m)}
                  </button>
                ))}
              </div>

              {availableCategories.length > 1 && (
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'all' | NewsCategory)}
                  aria-label="Filter by news category"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  <option value="all">All Topics</option>
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>

        {error && !loading && (
          <div className="px-5 py-3 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{error}</span>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading && scoredItems.length === 0 ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800" aria-busy="true">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="px-5 py-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-24 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  <div className="h-3 w-14 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                </div>
                <div className="h-4 w-5/6 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                <div className="h-6 w-48 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2.5">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No matching portfolio news found
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {scoredItems.length > 0
                ? 'Try clearing your stock, sentiment, or search filters.'
                : 'No recent headlines were returned for your current holdings right now.'}
            </p>
            {(activeSymbol !== 'ALL' || moodFilter !== 'all' || categoryFilter !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSymbol('ALL');
                  setMoodFilter('all');
                  setCategoryFilter('all');
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div
            key={`${activeSymbol}_${moodFilter}_${categoryFilter}_${searchQuery.trim()}`}
            className="divide-y divide-slate-100 dark:divide-slate-800"
          >
            {filteredItems.map((story, idx) => {
              const slot = summaries[story.id];
              return (
                <article
                  key={story.id}
                  style={{ animationDelay: `${Math.min(idx, 6) * 28}ms` }}
                  className="portfolio-news-fade-in px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {story.publisher}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatRelativeTime(story.time)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{story.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold inline-flex items-center gap-0.5 ${moodTextClass(story.mood)}`}>
                        {story.mood === 'positive' && <ArrowUpRight className="w-3 h-3" />}
                        {story.mood === 'negative' && <ArrowDownRight className="w-3 h-3" />}
                        <span>{moodLabel(story.mood)}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSummarize(story)}
                        disabled={slot?.loading}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {slot?.loading ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : slot?.summary && slot.expanded ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ListChecks className="w-3 h-3" />
                        )}
                        <span>
                          {slot?.loading
                            ? 'Summarizing...'
                            : slot?.summary
                              ? slot.expanded
                                ? 'Hide Summary'
                                : 'Show Summary'
                              : 'Key Takeaways'}
                        </span>
                      </button>

                      <a
                        href={story.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                      >
                        <span>Read</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                    <a
                      href={story.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                    >
                      {story.title}
                    </a>
                  </h4>

                  <div className="flex items-center gap-2 flex-wrap pt-0.5">
                    {story.matchedSymbols.map((m) => {
                      const symKey = cleanKey(m.symbol);
                      const exp = holdingExposureMap.get(symKey);
                      const quote = liveQuotes[symKey];
                      const price = quote?.price ?? exp?.livePrice ?? null;
                      const pct = quote?.changePct ?? exp?.changePct ?? null;
                      const isUp = (pct ?? 0) >= 0;

                      return (
                        <button
                          key={`${story.id}_${symKey}`}
                          type="button"
                          onClick={() => onSelectStock(symKey, m.market)}
                          title={`Inspect ${symKey} chart & analysis`}
                          className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/90 bg-slate-50/80 dark:bg-slate-800/60 hover:border-blue-400 dark:hover:border-blue-500/70 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors text-xs cursor-pointer"
                        >
                          <span className="font-bold font-mono text-slate-900 dark:text-white">
                            {symKey}
                          </span>
                          {price !== null && (
                            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {fmtPrice(price, m.market)}
                            </span>
                          )}
                          {pct !== null && (
                            <span
                              className={`font-mono tabular-nums font-bold ${
                                isUp
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {isUp ? '+' : ''}
                              {pct.toFixed(2)}%
                            </span>
                          )}
                          {exp ? (
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 border-l border-slate-200 dark:border-slate-700 pl-2">
                              {exp.quantity} qty · {fmtCompactInr(exp.current, exp.market)}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500 border-l border-slate-200 dark:border-slate-700 pl-2">
                              Watchlist
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {slot?.expanded && (
                    <div className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs space-y-2">
                      {slot.loading && (
                        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                          <span>Extracting key takeaways for {story.primarySymbol}...</span>
                        </div>
                      )}
                      {slot.error && !slot.loading && (
                        <div className="flex items-center justify-between gap-2 text-rose-600 dark:text-rose-400">
                          <span>{slot.error}</span>
                          <button
                            type="button"
                            onClick={() => handleSummarize(story, true)}
                            className="font-semibold underline cursor-pointer"
                          >
                            Retry
                          </button>
                        </div>
                      )}
                      {slot.summary && !slot.loading && (
                        <div className="space-y-2 bg-slate-50/90 dark:bg-slate-800/40 rounded-xl p-3.5">
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-bold text-slate-900 dark:text-white">
                              Key Takeaways
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-semibold ${
                                slot.summary.sentiment === 'Bullish'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : slot.summary.sentiment === 'Bearish'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {slot.summary.sentiment} tone
                            </span>
                          </div>
                          <ul className="space-y-1 text-slate-700 dark:text-slate-200 list-disc pl-4 marker:text-blue-500 leading-relaxed">
                            {slot.summary.bullets.map((b, i) => (
                              <li key={i}>{b}</li>
                            ))}
                          </ul>
                          {slot.summary.investorImpact && (
                            <p className="text-slate-600 dark:text-slate-300 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                Investor Angle:{' '}
                              </span>
                              {slot.summary.investorImpact}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export interface PortfolioNewsPreviewCardProps {
  items: PortfolioNewsItem[];
  loading: boolean;
  holdingsCount: number;
  liveQuotes: Record<string, PortfolioLiveQuote>;
  aiSentiments?: Record<string, PortfolioNewsAiSentimentItem>;
  aiSentimentLoading?: boolean;
  aiSentimentError?: string;
  onRetryAiSentiment?: () => void;
  onOpenFullNews: () => void;
  onSelectStock: (symbol: string, market: MarketType) => void;
}

export const PortfolioNewsPreviewCard: React.FC<PortfolioNewsPreviewCardProps> = ({
  items,
  loading,
  holdingsCount,
  liveQuotes,
  aiSentiments,
  aiSentimentLoading,
  aiSentimentError,
  onRetryAiSentiment,
  onOpenFullNews,
  onSelectStock,
}) => {
  const preview = useMemo(() => {
    return items.slice(0, 4).map((item) => ({
      ...item,
      analysis: analyzeHeadline(item.title),
    }));
  }, [items]);

  if (holdingsCount === 0 && preview.length === 0) return null;

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Newspaper className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Latest Portfolio News</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Recent headlines &amp; corporate updates affecting your holdings
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenFullNews}
          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>View All ({items.length})</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {items.length > 0 && (
        <PortfolioNewsTicker
          items={items}
          liveQuotes={liveQuotes}
          onSelectStock={onSelectStock}
          defaultMode="marquee"
          aiSentiments={aiSentiments}
          aiSentimentLoading={aiSentimentLoading}
          aiSentimentError={aiSentimentError}
          onRetryAiSentiment={onRetryAiSentiment}
        />
      )}

      {loading && preview.length === 0 ? (
        <div className="divide-y divide-slate-100 dark:divide-slate-800" aria-busy="true">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="px-5 py-3.5 space-y-2">
              <div className="h-3 w-36 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-4 w-4/5 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ))}
        </div>
      ) : preview.length === 0 ? (
        <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          No recent news headlines found for your current holdings.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {preview.map((story, idx) => {
            const lead = story.matchedSymbols[0];
            const symKey = lead ? cleanKey(lead.symbol) : cleanKey(story.primarySymbol);
            const quote = liveQuotes[symKey];
            const isUp = (quote?.changePct ?? 0) >= 0;

            return (
              <div
                key={story.id}
                style={{ animationDelay: `${idx * 35}ms` }}
                className="portfolio-news-fade-in px-5 py-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {story.publisher}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatRelativeTime(story.time)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{story.analysis.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${moodTextClass(story.analysis.mood)}`}>
                      {moodLabel(story.analysis.mood)}
                    </span>
                  </div>
                  <a
                    href={story.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 leading-snug line-clamp-2"
                  >
                    {story.title}
                  </a>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectStock(symKey, lead?.market || story.primaryMarket)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-blue-400 text-xs font-mono tabular-nums cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <span className="font-bold text-slate-900 dark:text-white">{symKey}</span>
                    {quote && (
                      <span
                        className={`font-bold ${
                          isUp
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isUp ? '+' : ''}
                        {quote.changePct.toFixed(2)}%
                      </span>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
