import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PortfolioHolding, WatchlistItem, MarketType, JournalTrade, PaperAccount } from '../types';
import { storage } from '../utils/storage';
import { formatCurrencyValue } from '../utils/marketData';
import {
  fetchBatchStockQuotes,
  fetchStockInfo,
  fetchPortfolioNews,
  fetchPortfolioNewsSentiment,
  type PortfolioNewsItem,
  type PortfolioNewsHoldingInput,
  type PortfolioNewsAiSentimentItem,
} from '../utils/stockApi';
import {
  PortfolioDailyGainChart,
  PortfolioLiveQuote,
} from '../components/PortfolioDailyGainChart';
import { PortfolioValueTrendChart } from '../components/PortfolioValueTrendChart';
import { PortfolioOverviewCard } from '../components/PortfolioOverviewCard';
import {
  PortfolioSectorDonut,
  resolveHoldingSector,
} from '../components/PortfolioSectorDonut';
import {
  PortfolioNewsPanel,
  PortfolioNewsPreviewCard,
} from '../components/PortfolioNewsPanel';
import { PortfolioPerformanceBreakdown } from '../components/PortfolioPerformanceBreakdown';
import { downloadPortfolioCsv } from '../utils/portfolioExport';
import { BrokerCsvImportModal } from '../components/BrokerCsvImportModal';
import { WatchlistImportModal } from '../components/WatchlistImportModal';
import { mergeImportedHoldings, type ParsedBrokerHolding } from '../utils/brokerCsvImport';
import {
  downloadWatchlistCsv,
  mergeImportedWatchlist,
  type ParsedWatchlistItem,
} from '../utils/watchlistImportExport';
import {
  PlusCircle,
  Trash2,
  ShieldCheck,
  Star,
  RefreshCw,
  Download,
  Upload,
  Check,
} from 'lucide-react';

interface PortfolioPageProps {
  onSelectStock: (symbol: string, market: MarketType) => void;
  theme?: 'Light' | 'Dark';
}

export const PortfolioPage: React.FC<PortfolioPageProps> = ({ onSelectStock, theme }) => {
  const [holdings, setHoldings] = useState<PortfolioHolding[]>(() => storage.getPortfolio());
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>(() => storage.getWatchlist());
  const [journalTrades, setJournalTrades] = useState<JournalTrade[]>(() => storage.getJournalTrades());
  const [paperAccount, setPaperAccount] = useState<PaperAccount>(() => storage.getPaperAccount());
  const [activeTab, setActiveTab] = useState<'Holdings' | 'News' | 'Insights' | 'Watchlist'>('Holdings');

  const todayIso = new Date().toISOString().split('T')[0];
  const [hMarket, setHMarket] = useState<MarketType>('NSE');
  const [hSymbol, setHSymbol] = useState('');
  const [hQty, setHQty] = useState('');
  const [hPrice, setHPrice] = useState('');
  const [hDate, setHDate] = useState(todayIso);
  const symbolInputRef = useRef<HTMLInputElement | null>(null);

  const [wSymbol, setWSymbol] = useState('');
  const [wMarket, setWMarket] = useState<MarketType>('NSE');

  const [liveQuotes, setLiveQuotes] = useState<Record<string, PortfolioLiveQuote>>({});
  const [sectorMap, setSectorMap] = useState<Record<string, string>>({});
  const [companyNameMap, setCompanyNameMap] = useState<Record<string, string>>({});
  const [isLoadingSectors, setIsLoadingSectors] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [justExported, setJustExported] = useState(false);
  const [justExportedWatchlist, setJustExportedWatchlist] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isWatchlistImportOpen, setIsWatchlistImportOpen] = useState(false);
  const exportTimerRef = useRef<number | null>(null);
  const watchlistExportTimerRef = useRef<number | null>(null);
  const keyOf = (sym: string) => sym.toUpperCase().replace('.NS', '').replace('.BO', '').trim();

  const [includeWatchlistNews, setIncludeWatchlistNews] = useState<boolean>(
    () => storage.getPortfolio().length === 0 && storage.getWatchlist().length > 0
  );
  const [portfolioNews, setPortfolioNews] = useState<{
    loading: boolean;
    items: PortfolioNewsItem[];
    fetchedAt?: string;
    error?: string;
  }>({ loading: false, items: [] });
  const [aiSentiments, setAiSentiments] = useState<Record<string, PortfolioNewsAiSentimentItem>>({});
  const [aiSentimentLoading, setAiSentimentLoading] = useState(false);
  const [aiSentimentError, setAiSentimentError] = useState<string | undefined>(undefined);
  const aiSentimentAbortRef = useRef<AbortController | null>(null);
  const aiSentimentsRef = useRef<Record<string, PortfolioNewsAiSentimentItem>>({});
  aiSentimentsRef.current = aiSentiments;
  const portfolioNewsItemsRef = useRef<PortfolioNewsItem[]>([]);
  portfolioNewsItemsRef.current = portfolioNews.items;

  useEffect(() => {
    return () => {
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
      if (watchlistExportTimerRef.current !== null) {
        window.clearTimeout(watchlistExportTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const syncRecordedTrades = () => {
      setJournalTrades(storage.getJournalTrades());
      setPaperAccount(storage.getPaperAccount());
    };
    const syncWatchlist = () => {
      setWatchlist(storage.getWatchlist());
    };
    window.addEventListener('focus', syncRecordedTrades);
    window.addEventListener('storage', syncRecordedTrades);
    window.addEventListener('predictx_watchlist_updated', syncWatchlist);
    return () => {
      window.removeEventListener('focus', syncRecordedTrades);
      window.removeEventListener('storage', syncRecordedTrades);
      window.removeEventListener('predictx_watchlist_updated', syncWatchlist);
    };
  }, []);

  const refreshPrices = useCallback(async () => {
    const uniqueItems = new Map<string, { symbol: string; market: MarketType }>();
    const addCandidate = (symbol: string, market: MarketType = 'NSE') => {
      const k = keyOf(symbol);
      if (k && !uniqueItems.has(k)) {
        uniqueItems.set(k, { symbol: symbol.toUpperCase().trim(), market });
      }
    };

    for (const h of holdings) addCandidate(h.symbol, h.market);
    for (const w of watchlist) addCandidate(w.symbol, w.market);
    for (const jt of journalTrades) addCandidate(jt.symbol, jt.market);
    for (const pt of paperAccount.history || []) addCandidate(pt.symbol, pt.market || 'NSE');

    const items = Array.from(uniqueItems.values());
    if (items.length === 0) return;
    setIsRefreshing(true);
    try {
      const res = await fetchBatchStockQuotes(items);
      const next: Record<string, PortfolioLiveQuote> = {};
      for (const [k, v] of Object.entries(res)) {
        next[keyOf(k)] = {
          price: v.price,
          change: Number.isFinite(v.change) ? v.change : 0,
          changePct: Number.isFinite(v.changePct) ? v.changePct : 0,
          bars: Array.isArray(v.bars) ? v.bars : [],
        };
      }
      setLiveQuotes((prev) => ({ ...prev, ...next }));
    } finally {
      setIsRefreshing(false);
    }
  }, [holdings, watchlist, journalTrades, paperAccount]);

  useEffect(() => {
    refreshPrices();
    const t = setInterval(refreshPrices, 60000);
    return () => clearInterval(t);
  }, [refreshPrices]);

  useEffect(() => {
    const missing = holdings.filter((h) => !sectorMap[keyOf(h.symbol)]);
    if (missing.length === 0) return;

    let cancelled = false;
    setIsLoadingSectors(true);

    Promise.all(
      missing.map(async (h) => {
        const k = keyOf(h.symbol);
        try {
          const info = await fetchStockInfo(h.symbol, h.market);
          return [k, resolveHoldingSector(h.symbol, h.market, info?.sector), info?.longName || ''] as const;
        } catch {
          return [k, resolveHoldingSector(h.symbol, h.market), ''] as const;
        }
      })
    )
      .then((entries) => {
        if (cancelled) return;
        setSectorMap((prev) => {
          const next = { ...prev };
          for (const [k, sec] of entries) {
            next[k] = sec;
          }
          return next;
        });
        setCompanyNameMap((prev) => {
          const next = { ...prev };
          for (const [k, , longName] of entries) {
            if (longName) next[k] = longName;
          }
          return next;
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSectors(false);
      });

    return () => {
      cancelled = true;
    };
  }, [holdings]);

  const newsTargetKey = [
    ...holdings.map((h) => `H:${keyOf(h.symbol)}:${h.market}`),
    ...(includeWatchlistNews ? watchlist.map((w) => `W:${keyOf(w.symbol)}:${w.market}`) : []),
  ]
    .sort()
    .join('|');

  const loadPortfolioNews = useCallback(
    async (force = false) => {
      const inputs: PortfolioNewsHoldingInput[] = [];
      const seen = new Set<string>();
      for (const h of holdings) {
        const k = keyOf(h.symbol);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        inputs.push({
          symbol: k,
          market: h.market,
          companyName: companyNameMap[k] || undefined,
          sourceTag: 'holding',
        });
      }
      if (includeWatchlistNews) {
        for (const w of watchlist) {
          const k = keyOf(w.symbol);
          if (!k || seen.has(k)) continue;
          seen.add(k);
          inputs.push({
            symbol: k,
            market: w.market,
            companyName: companyNameMap[k] || undefined,
            sourceTag: 'watchlist',
          });
        }
      }

      if (inputs.length === 0) {
        setPortfolioNews({ loading: false, items: [] });
        return;
      }

      setPortfolioNews((prev) => ({ ...prev, loading: true, error: undefined }));
      const res = await fetchPortfolioNews(inputs, { limitPerStock: 8, force });
      if (res.success) {
        setPortfolioNews({
          loading: false,
          items: res.items || [],
          fetchedAt: res.fetchedAt,
        });
      } else {
        setPortfolioNews((prev) => ({
          ...prev,
          loading: false,
          error: res.error || 'Unable to load portfolio news right now.',
        }));
      }
    },
    [holdings, watchlist, includeWatchlistNews, companyNameMap]
  );

  useEffect(() => {
    loadPortfolioNews(false);
  }, [newsTargetKey]);

  const tickerHeadlineKey = portfolioNews.items
    .slice(0, 12)
    .map((item) => item.id)
    .join('|');

  const analyzeTickerSentiment = useCallback(async (forceAll = false) => {
    const tickerItems = portfolioNewsItemsRef.current.slice(0, 12);
    if (tickerItems.length === 0) {
      setAiSentimentLoading(false);
      setAiSentimentError(undefined);
      return;
    }

    const targets = forceAll
      ? tickerItems
      : tickerItems.filter((item) => !aiSentimentsRef.current[item.id]);

    if (targets.length === 0) return;

    aiSentimentAbortRef.current?.abort();
    const controller = new AbortController();
    aiSentimentAbortRef.current = controller;

    setAiSentimentLoading(true);
    setAiSentimentError(undefined);

    const payload = targets.map((item) => ({
      id: item.id,
      title: item.title,
      symbol: item.matchedSymbols[0]?.symbol || item.primarySymbol,
    }));

    const res = await fetchPortfolioNewsSentiment(payload, controller.signal);
    if (controller.signal.aborted || res.code === 'ABORTED') return;

    if (res.success) {
      setAiSentiments((prev) => ({ ...prev, ...res.sentiments }));
      setAiSentimentError(undefined);
    } else {
      setAiSentimentError(res.error || 'AI sentiment analysis is temporarily unavailable.');
    }

    if (aiSentimentAbortRef.current === controller) {
      setAiSentimentLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!tickerHeadlineKey) return;
    analyzeTickerSentiment(false);
    return () => {
      aiSentimentAbortRef.current?.abort();
    };
  }, [tickerHeadlineKey, analyzeTickerSentiment]);

  const getLiveQuote = (sym: string): PortfolioLiveQuote | null => liveQuotes[keyOf(sym)] ?? null;
  const getLivePrice = (sym: string): number | null => getLiveQuote(sym)?.price ?? null;

  const handleAddHolding = (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(hQty);
    const priceNum = Number(hPrice);
    if (!hSymbol.trim() || !Number.isFinite(qtyNum) || qtyNum <= 0 || !Number.isFinite(priceNum) || priceNum <= 0) {
      return;
    }
    const newHolding: PortfolioHolding = {
      id: Date.now().toString(),
      market: hMarket,
      symbol: hSymbol.toUpperCase().trim(),
      quantity: qtyNum,
      buyPrice: priceNum,
      dateAdded: hDate || new Date().toISOString().split('T')[0],
    };
    const updated = [...holdings, newHolding];
    setHoldings(updated);
    storage.savePortfolio(updated);
    setHSymbol('');
    setHQty('');
    setHPrice('');
    setHDate(new Date().toISOString().split('T')[0]);
  };

  const handleDeleteHolding = (id: string) => {
    const updated = holdings.filter((h) => h.id !== id);
    setHoldings(updated);
    storage.savePortfolio(updated);
  };

  const handleAddWatchlist = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = wSymbol.toUpperCase().trim();
    if (!sym) return;
    if (watchlist.some((w) => w.symbol.toUpperCase() === sym && w.market === wMarket)) {
      setWSymbol('');
      return;
    }
    const item: WatchlistItem = {
      symbol: sym,
      market: wMarket,
    };
    const updated = [...watchlist, item];
    setWatchlist(updated);
    storage.saveWatchlist(updated);
    window.dispatchEvent(new Event('predictx_watchlist_updated'));
    setWSymbol('');
  };

  const handleRemoveWatchlist = (symbol: string) => {
    const updated = watchlist.filter((w) => w.symbol !== symbol);
    setWatchlist(updated);
    storage.saveWatchlist(updated);
    window.dispatchEvent(new Event('predictx_watchlist_updated'));
  };

  const handleExportWatchlistCsv = () => {
    downloadWatchlistCsv({
      listName: 'My Watchlist',
      rows: watchlist.map((w) => {
        const q = getLiveQuote(w.symbol);
        return {
          symbol: w.symbol,
          market: w.market,
          price: q?.price ?? null,
          change: q?.change ?? null,
          changePct: q?.changePct ?? null,
        };
      }),
    });
    setJustExportedWatchlist(true);
    if (watchlistExportTimerRef.current !== null) {
      window.clearTimeout(watchlistExportTimerRef.current);
    }
    watchlistExportTimerRef.current = window.setTimeout(() => {
      setJustExportedWatchlist(false);
      watchlistExportTimerRef.current = null;
    }, 2200);
  };

  const handleConfirmWatchlistImport = (imported: ParsedWatchlistItem[], mode: 'merge' | 'replace') => {
    const nextWatchlist = mergeImportedWatchlist(watchlist, imported, mode);
    setWatchlist(nextWatchlist);
    storage.saveWatchlist(nextWatchlist);
    window.dispatchEvent(new Event('predictx_watchlist_updated'));
    setIsWatchlistImportOpen(false);
  };

  let totalInvested = 0;
  let totalCurrent = 0;
  let totalTodayGain = 0;
  let totalPrevValue = 0;
  let hasLiveDayData = false;

  const enriched = holdings.map((h) => {
    const quote = getLiveQuote(h.symbol);
    const livePrice = quote ? quote.price : null;
    const invested = h.quantity * h.buyPrice;
    const current = livePrice !== null ? h.quantity * livePrice : invested;
    const pnl = current - invested;
    const pnlPct = invested > 0 ? (pnl / invested) * 100 : 0;

    const todayGain = quote ? h.quantity * quote.change : null;
    const todayGainPct = quote ? quote.changePct : null;
    const prevClose = quote ? quote.price - quote.change : null;
    const prevValue = prevClose !== null && prevClose > 0 ? h.quantity * prevClose : current;

    totalInvested += invested;
    totalCurrent += current;
    if (todayGain !== null) {
      totalTodayGain += todayGain;
      totalPrevValue += prevValue;
      hasLiveDayData = true;
    }

    return {
      ...h,
      livePrice,
      invested,
      current,
      pnl,
      pnlPct,
      todayGain,
      todayGainPct,
    };
  });

  const totalPnL = totalCurrent - totalInvested;
  const totalPnLPct = totalInvested > 0 ? (totalPnL / totalInvested) * 100 : 0;
  const totalTodayGainPct = totalPrevValue > 0 ? (totalTodayGain / totalPrevValue) * 100 : 0;
  const profitableCount = enriched.filter((h) => h.pnl >= 0).length;

  const formatSignedMoney = (val: number) => {
    const abs = Math.abs(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${val >= 0 ? '+' : '-'}₹${abs}`;
  };

  const handleExportCsv = () => {
    const latestJournal = storage.getJournalTrades();
    const latestPaper = storage.getPaperAccount();

    downloadPortfolioCsv({
      summary: {
        holdingsCount: holdings.length,
        profitableCount,
        totalInvested,
        totalCurrent,
        totalPnL,
        totalPnLPct,
        totalTodayGain,
        totalTodayGainPct,
        hasLiveDayData,
      },
      holdings: enriched.map((h) => ({
        symbol: h.symbol,
        market: h.market,
        sector: sectorMap[keyOf(h.symbol)] || resolveHoldingSector(h.symbol, h.market),
        dateAdded: h.dateAdded,
        quantity: h.quantity,
        buyPrice: h.buyPrice,
        livePrice: h.livePrice,
        invested: h.invested,
        current: h.current,
        todayGain: h.todayGain,
        todayGainPct: h.todayGainPct,
        pnl: h.pnl,
        pnlPct: h.pnlPct,
      })),
      journalTrades: latestJournal,
      paperAccount: latestPaper,
    });

    setJustExported(true);
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = window.setTimeout(() => {
      setJustExported(false);
      exportTimerRef.current = null;
    }, 2500);
  };

  const handleConfirmBrokerImport = (rows: ParsedBrokerHolding[], mode: 'merge' | 'replace') => {
    const nextHoldings = mergeImportedHoldings(holdings, rows, mode);
    setHoldings(nextHoldings);
    storage.savePortfolio(nextHoldings);

    const seededQuotes: Record<string, PortfolioLiveQuote> = {};
    for (const r of rows) {
      if (r.ltp !== undefined && r.ltp > 0) {
        seededQuotes[keyOf(r.symbol)] = {
          price: r.ltp,
          change: 0,
          changePct: 0,
          bars: [],
        };
      }
    }
    if (Object.keys(seededQuotes).length > 0) {
      setLiveQuotes((prev) => ({ ...seededQuotes, ...prev }));
    }
    setIsImportModalOpen(false);
    setActiveTab('Holdings');
  };

  return (
    <div className="space-y-6">
      <PortfolioOverviewCard
        holdingsCount={holdings.length}
        profitableCount={profitableCount}
        totalInvested={totalInvested}
        totalCurrent={totalCurrent}
        totalPnL={totalPnL}
        totalPnLPct={totalPnLPct}
        totalTodayGain={totalTodayGain}
        totalTodayGainPct={totalTodayGainPct}
        hasLiveDayData={hasLiveDayData}
        isRefreshing={isRefreshing}
        onRefresh={refreshPrices}
      />

      <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2 flex-wrap">
          {(['Holdings', 'News', 'Insights', 'Watchlist'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab === 'Holdings' && 'Holdings & P/L'}
              {tab === 'News' && (
                <span>
                  Portfolio News
                  {portfolioNews.items.length > 0 && (
                    <span className="ml-1.5 font-mono tabular-nums opacity-80">
                      ({portfolioNews.items.length})
                    </span>
                  )}
                </span>
              )}
              {tab === 'Insights' && 'Health Score & Insights'}
              {tab === 'Watchlist' && 'Watchlist'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {holdings.length === 0 && watchlist.length > 0 && (
            <button
              type="button"
              onClick={refreshPrices}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Syncing...' : 'Refresh Prices'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            title="Import holdings via Copy-Paste or CSV from Angel One or any broker"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Holdings</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            title="Download portfolio summary, current holdings, and recorded trade history as a CSV file"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              justExported
                ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {justExported ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{justExported ? 'Exported CSV' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {activeTab === 'Holdings' && (
        <div className="space-y-6">
          <PortfolioPerformanceBreakdown
            holdings={enriched.map((h) => ({
              id: h.id,
              symbol: h.symbol,
              market: h.market,
              quantity: h.quantity,
              buyPrice: h.buyPrice,
              dateAdded: h.dateAdded,
              livePrice: h.livePrice,
              invested: h.invested,
              current: h.current,
              pnl: h.pnl,
              pnlPct: h.pnlPct,
              todayGain: h.todayGain,
              todayGainPct: h.todayGainPct,
              sector: sectorMap[keyOf(h.symbol)],
            }))}
            rawHoldings={holdings}
            liveQuotes={liveQuotes}
            isLoadingQuotes={isRefreshing}
            isLoadingSectors={isLoadingSectors}
            theme={theme}
            onSelectStock={onSelectStock}
            onFocusAddHolding={() => {
              symbolInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              symbolInputRef.current?.focus();
            }}
          />

          <PortfolioValueTrendChart
            holdings={holdings}
            journalTrades={journalTrades}
            paperAccount={paperAccount}
            liveQuotes={liveQuotes}
            isLoading={isRefreshing}
            theme={theme}
            onFocusAddHolding={() => {
              symbolInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              symbolInputRef.current?.focus();
            }}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            <div className="xl:col-span-7 min-w-0">
              <PortfolioDailyGainChart
                holdings={holdings}
                liveQuotes={liveQuotes}
                isLoading={isRefreshing}
                theme={theme}
              />
            </div>

            <div className="xl:col-span-5 min-w-0 flex flex-col">
              <PortfolioSectorDonut
                holdings={enriched.map((h) => ({
                  id: h.id,
                  symbol: h.symbol,
                  market: h.market,
                  currentValue: h.current,
                  investedValue: h.invested,
                  pnl: h.pnl,
                  sector: sectorMap[keyOf(h.symbol)],
                }))}
                isLoadingSectors={isLoadingSectors}
                theme={theme}
                onSelectStock={onSelectStock}
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
              <PlusCircle className="w-4 h-4 text-cyan-500" /> Add Holding to Portfolio
            </h3>
            <form onSubmit={handleAddHolding} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-500 block mb-1">Market</label>
                <select
                  value={hMarket}
                  onChange={(e) => setHMarket(e.target.value as MarketType)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold"
                >
                  <option value="NSE">NSE</option>
                  <option value="BSE">BSE</option>
                  <option value="US">US</option>
                  <option value="INDEX">INDEX</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-500 block mb-1">Symbol</label>
                <input
                  ref={symbolInputRef}
                  type="text"
                  value={hSymbol}
                  onChange={(e) => setHSymbol(e.target.value)}
                  placeholder="e.g. INFY"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-500 block mb-1">Quantity</label>
                <input
                  type="number"
                  min="1"
                  value={hQty}
                  onChange={(e) => setHQty(e.target.value)}
                  placeholder="Enter quantity"
                  required
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-500 block mb-1">Buy Price</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={hPrice}
                  onChange={(e) => setHPrice(e.target.value)}
                  placeholder="Enter buy price"
                  required
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-500 block mb-1">Trade Date</label>
                <input
                  type="date"
                  max={todayIso}
                  value={hDate}
                  onChange={(e) => setHDate(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg transition-colors cursor-pointer"
                >
                  Add Holding
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Holdings Breakdown</h3>
            {enriched.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                No holdings added yet. Add a stock above to track live value, today&apos;s gain, and overall P/L.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3">Symbol</th>
                    <th className="py-2.5 px-3">Market</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Buy Price</th>
                    <th className="py-2.5 px-3 text-right">Live Price</th>
                    <th className="py-2.5 px-3 text-right">Invested</th>
                    <th className="py-2.5 px-3 text-right">Current</th>
                    <th className="py-2.5 px-3 text-right">Today&apos;s Gain</th>
                    <th className="py-2.5 px-3 text-right">Overall P/L</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {enriched.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                        <button
                          type="button"
                          onClick={() => onSelectStock(h.symbol, h.market)}
                          className="hover:text-blue-600 dark:hover:text-blue-400 underline decoration-dotted cursor-pointer"
                        >
                          {h.symbol}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{h.market}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">{h.quantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">₹{h.buyPrice.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                        {h.livePrice !== null ? `₹${h.livePrice.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        ₹{h.invested.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                        ₹{h.current.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          h.todayGain === null
                            ? 'text-slate-400'
                            : h.todayGain >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {h.todayGain !== null && h.todayGainPct !== null ? (
                          <>
                            {formatSignedMoney(h.todayGain)}{' '}
                            <span className="font-semibold opacity-90">
                              ({h.todayGainPct >= 0 ? '+' : ''}
                              {h.todayGainPct.toFixed(2)}%)
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          h.pnl >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedMoney(h.pnl)} ({h.pnlPct >= 0 ? '+' : ''}
                        {h.pnlPct.toFixed(2)}%)
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteHolding(h.id)}
                          aria-label={`Remove ${h.symbol}`}
                          className="text-slate-400 hover:text-rose-600 p-1 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <PortfolioNewsPreviewCard
            items={portfolioNews.items}
            loading={portfolioNews.loading}
            holdingsCount={holdings.length}
            liveQuotes={liveQuotes}
            aiSentiments={aiSentiments}
            aiSentimentLoading={aiSentimentLoading}
            aiSentimentError={aiSentimentError}
            onRetryAiSentiment={() => analyzeTickerSentiment(true)}
            onOpenFullNews={() => setActiveTab('News')}
            onSelectStock={onSelectStock}
          />
        </div>
      )}

      {activeTab === 'News' && (
        <PortfolioNewsPanel
          holdings={enriched.map((h) => ({
            symbol: h.symbol,
            market: h.market,
            quantity: h.quantity,
            current: h.current,
            pnl: h.pnl,
            pnlPct: h.pnlPct,
            livePrice: h.livePrice,
            todayGainPct: h.todayGainPct,
          }))}
          rawHoldings={holdings}
          watchlist={watchlist}
          liveQuotes={liveQuotes}
          items={portfolioNews.items}
          loading={portfolioNews.loading}
          error={portfolioNews.error}
          fetchedAt={portfolioNews.fetchedAt}
          aiSentiments={aiSentiments}
          aiSentimentLoading={aiSentimentLoading}
          aiSentimentError={aiSentimentError}
          onRetryAiSentiment={() => analyzeTickerSentiment(true)}
          includeWatchlist={includeWatchlistNews}
          onToggleIncludeWatchlist={(next) => setIncludeWatchlistNews(next)}
          onRefresh={() => loadPortfolioNews(true)}
          onSelectStock={onSelectStock}
          onAddFirstHolding={() => {
            setActiveTab('Holdings');
            window.setTimeout(() => {
              symbolInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              symbolInputRef.current?.focus();
            }, 60);
          }}
        />
      )}

      {activeTab === 'Insights' && (() => {
        if (enriched.length === 0 || totalCurrent <= 0) {
          return (
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-sm text-slate-500">
              Your portfolio is empty. Add stocks in the Holdings tab to view your risk and diversification analysis here.
            </div>
          );
        }
        const weights = enriched
          .map((h) => ({ symbol: h.symbol, market: h.market, w: (h.current / totalCurrent) * 100 }))
          .sort((x, y) => y.w - x.w);
        const top = weights[0];
        const marketSplit = weights.reduce<Record<string, number>>((acc, x) => {
          acc[x.market] = (acc[x.market] || 0) + x.w;
          return acc;
        }, {});
        let score = 100;
        if (top.w > 25) score -= Math.min(45, (top.w - 25) * 1.2);
        if (weights.length < 5) score -= (5 - weights.length) * 7;
        score = Math.max(0, Math.round(score));
        const label = score >= 75 ? 'Well diversified' : score >= 50 ? 'Moderately concentrated' : 'Highly concentrated';
        const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5">
                <PortfolioSectorDonut
                  holdings={enriched.map((h) => ({
                    id: h.id,
                    symbol: h.symbol,
                    market: h.market,
                    currentValue: h.current,
                    investedValue: h.invested,
                    pnl: h.pnl,
                    sector: sectorMap[keyOf(h.symbol)],
                  }))}
                  isLoadingSectors={isLoadingSectors}
                  theme={theme}
                  onSelectStock={onSelectStock}
                />
              </div>

              <div className="lg:col-span-7 space-y-6">
                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-1">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Diversification Score</span>
                  <h3 className="text-2xl font-black text-slate-900 dark:text-white">
                    {score} / 100 <span className="text-xs font-semibold text-slate-500">({label})</span>
                  </h3>
                  <p className="text-xs text-slate-500 max-w-xl">
                    Scored on single-stock concentration (penalty above 25% in one holding) and total holding count (penalty below 5 stocks). Review the adjacent sector chart for industry balance.
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" /> Based on Your Portfolio
                  </h4>
              <ul className="text-xs space-y-2 text-slate-600 dark:text-slate-300">
                <li className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                  • Largest holding <strong>{top.symbol}</strong> accounts for <strong>{top.w.toFixed(1)}%</strong> of your portfolio.
                  {top.w > 25 ? ' Holding more than 25% in a single stock can increase concentration risk.' : ' This is within a healthy limit.'}
                </li>
                <li className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                  • Total of {weights.length} stock(s). Top 3 holdings make up {weights.slice(0, 3).reduce((a, x) => a + x.w, 0).toFixed(1)}%.
                </li>
                <li className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                  • Market allocation: {Object.entries(marketSplit).map(([m, w]) => `${m} ${w.toFixed(0)}%`).join(', ')}.
                </li>
              </ul>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">What if the market drops?</h4>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-1.5">Market Drop</th>
                    <th>Estimated Portfolio Loss</th>
                    <th>Remaining Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                  {[5, 10, 20].map((d) => (
                    <tr key={d}>
                      <td className="py-2">-{d}%</td>
                      <td className="text-rose-600 dark:text-rose-400 font-bold">-{fmt((totalCurrent * d) / 100)}</td>
                      <td>{fmt(totalCurrent * (1 - d / 100))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-slate-500">Assumes each stock moves 1:1 with the broader market (beta = 1). Actual moves may be sharper or milder.</p>
            </div>
          </div>
        );
      })()}

      {activeTab === 'Watchlist' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500" /> Add to Watchlist
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsWatchlistImportOpen(true)}
                  title="Import watchlist via Copy-Paste or CSV"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Watchlist</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportWatchlistCsv}
                  disabled={watchlist.length === 0}
                  title="Download current watchlist as a CSV file"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer ${
                    justExportedWatchlist
                      ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {justExportedWatchlist ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{justExportedWatchlist ? 'Exported CSV' : 'Export CSV'}</span>
                </button>
              </div>
            </div>
            <form onSubmit={handleAddWatchlist} className="flex gap-3">
              <select
                value={wMarket}
                onChange={(e) => setWMarket(e.target.value as MarketType)}
                className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold"
              >
                <option value="NSE">NSE</option>
                <option value="BSE">BSE</option>
                <option value="US">US</option>
                <option value="INDEX">INDEX</option>
              </select>
              <input
                type="text"
                value={wSymbol}
                onChange={(e) => setWSymbol(e.target.value)}
                placeholder="Ticker Symbol (e.g. SBIN)"
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg cursor-pointer"
              >
                Add Symbol
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {watchlist.map((w) => {
              const quote = getLiveQuote(w.symbol);
              const price = getLivePrice(w.symbol);
              return (
                <div
                  key={w.symbol}
                  className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                >
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 block">{w.market}</span>
                    <button
                      type="button"
                      onClick={() => onSelectStock(w.symbol, w.market)}
                      className="font-extrabold text-sm text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                    >
                      {w.symbol}
                    </button>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums mt-0.5">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        {price !== null ? `${w.market === 'US' ? '$' : '₹'}${price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}
                      </span>
                      {quote && (
                        <span
                          className={`text-[11px] font-bold ${
                            quote.changePct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {quote.changePct >= 0 ? '+' : ''}
                          {quote.changePct.toFixed(2)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveWatchlist(w.symbol)}
                    aria-label={`Remove ${w.symbol} from watchlist`}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <BrokerCsvImportModal
        isOpen={isImportModalOpen}
        existingCount={holdings.length}
        onClose={() => setIsImportModalOpen(false)}
        onConfirmImport={handleConfirmBrokerImport}
      />
      <WatchlistImportModal
        isOpen={isWatchlistImportOpen}
        listName="My Watchlist"
        existingCount={watchlist.length}
        onClose={() => setIsWatchlistImportOpen(false)}
        onConfirmImport={handleConfirmWatchlistImport}
      />
    </div>
  );
};
