import { AnalysisResult, DividendResponse, MarketType, PriceBar, StockInfo } from '../types';
import { runFullAnalysis } from './aiEngine';
import { formatCurrencyValue, getStockInfo, StockSearchResult } from './marketData';
import type { OptionChainRow } from './greeks';

export interface LiveQuoteResponse {
  success: boolean;
  symbol: string;
  displaySymbol: string;
  name: string;
  currency: string;
  currencySymbol: string;
  market: MarketType;
  latestPrice: number;
  change: number;
  changePct: number;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  regularMarketDayHigh: number;
  regularMarketDayLow: number;
  regularMarketVolume: number;
  bars: PriceBar[];
  info?: StockInfo;
  source?: string;
  sourceLabel?: string;
  environment?: string;
  isFallback?: boolean;
  isStale?: boolean;
  cached?: boolean;
  fetchedAt?: string;
}

export async function searchStocksApi(query: string): Promise<StockSearchResult[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  console.log(`[PredictX Client][Search] Searching stocks with query="${cleanQ}"`);
  try {
    const res = await fetch(`/api/stock/search?q=${encodeURIComponent(cleanQ)}`);
    console.log(`[PredictX Client][Search] /api/stock/search status=${res.status}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.results) && data.results.length > 0) {
        console.log(`[PredictX Client][Search] Got ${data.results.length} results from API`);
        return data.results.map((item: any) => {
          const isUS = item.market === 'US';
          return {
            symbol: item.symbol,
            displaySymbol: item.displaySymbol,
            longName: item.name,
            market: (item.market as MarketType) || 'NSE',
            sector: item.exchange || (isUS ? 'US Equities' : 'Indian Equities'),
            price: 0,
            currencySymbol: isUS ? '$' : '₹',
          };
        });
      }
    }
  } catch (err) {
    console.warn('[PredictX Client][Search] Live search API unavailable:', err);
  }
  return [];
}

export async function fetchLiveQuote(symbol: string, marketHint?: MarketType, force = false): Promise<LiveQuoteResponse | null> {
  const cleanSym = symbol.trim();
  if (!cleanSym) {
    console.warn('[PredictX Client][fetchLiveQuote] Empty symbol provided');
    return null;
  }

  const endpoint = `/api/stock/quote/${encodeURIComponent(cleanSym)}?market=${marketHint || ''}${force ? '&force=1' : ''}`;
  console.log(`[PredictX Client][fetchLiveQuote] >>> Requesting quote from ${endpoint} (cleanSym="${cleanSym}", marketHint="${marketHint || ''}")`);

  const startTime = performance.now();
  try {
    const res = await fetch(endpoint);
    const durationMs = Math.round(performance.now() - startTime);

    console.log(`[PredictX Client][fetchLiveQuote] <<< Received response from ${endpoint}: status=${res.status} (${durationMs}ms)`);

    if (res.ok) {
      const data: LiveQuoteResponse = await res.json();
      console.log(`[PredictX Client][fetchLiveQuote] API Response Payload:`, {
        symbol: data.symbol,
        displaySymbol: data.displaySymbol,
        latestPrice: data.latestPrice,
        currencySymbol: data.currencySymbol,
        change: data.change,
        changePct: data.changePct,
        market: data.market,
        barsCount: data.bars?.length,
        source: data.source || 'unknown',
        environment: data.environment || 'unknown',
      });

      if (data && data.success && Array.isArray(data.bars) && data.bars.length > 0) {
        return data;
      } else {
        console.warn(`[PredictX Client][fetchLiveQuote] Response payload missing bars or invalid structure:`, data);
      }
    } else {
      const errorText = await res.text().catch(() => '');
      console.error(`[PredictX Client][fetchLiveQuote] HTTP ${res.status} error from server:`, errorText);
    }
  } catch (err: any) {
    console.warn(`[PredictX Client][fetchLiveQuote] Network fetch error for ${endpoint}:`, err.message);
  }

  console.log(`[PredictX Client][fetchLiveQuote] Attempting client-side fallback via public CORS proxy...`);
  try {
    let resolvedTicker = cleanSym.toUpperCase();
    const bare = resolvedTicker.replace(/\.(NS|BO)$/, '').replace(/^\^/, '');
    if (bare === 'NIFTY' || bare === 'NIFTY 50' || bare === 'NIFTY50' || bare === 'NSEI') resolvedTicker = '^NSEI';
    else if (bare === 'SENSEX' || bare === 'BSE SENSEX' || bare === 'BSESN') resolvedTicker = '^BSESN';
    else if (bare === 'BANKNIFTY' || bare === 'BANK NIFTY' || bare === 'NSEBANK') resolvedTicker = '^NSEBANK';
    else if (bare === 'NIFTY IT' || bare === 'CNXIT') resolvedTicker = '^CNXIT';
    else if (bare === 'INDIA VIX' || bare === 'INDIAVIX') resolvedTicker = '^INDIAVIX';
    else if (['GSPC', 'IXIC', 'DJI', 'NDX', 'RUT', 'VIX', 'FTSE', 'N225', 'HSI', 'GDAXI'].includes(bare)) resolvedTicker = `^${bare}`;
    else if (bare === 'TATAMOTORS') resolvedTicker = marketHint === 'BSE' ? 'TMPV.BO' : 'TMPV.NS';
    else if (bare === 'ZOMATO') resolvedTicker = marketHint === 'BSE' ? 'ETERNAL.BO' : 'ETERNAL.NS';
    else if (!resolvedTicker.includes('.') && !resolvedTicker.startsWith('^') && marketHint !== 'US') {
      resolvedTicker = marketHint === 'BSE' ? `${resolvedTicker}.BO` : `${resolvedTicker}.NS`;
    }

    const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(resolvedTicker)}?range=1y&interval=1d`;
    console.log(`[PredictX Client][fetchLiveQuote] Fallback target URL: ${targetUrl}`);

    let pRes: Response | null = null;
    try {
      pRes = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`, {
        signal: AbortSignal.timeout(4000),
      });
      console.log(`[PredictX Client][fetchLiveQuote] allorigins proxy status: ${pRes?.status}`);
    } catch {
      pRes = null;
    }

    if (pRes && pRes.ok) {
      const pData = await pRes.json();
      const r = pData?.chart?.result?.[0];
      if (r) {
        const meta = r.meta || {};
        const timestamps = r.timestamp || [];
        const quote = r.indicators?.quote?.[0] || {};
        const bars: PriceBar[] = [];

        for (let i = 0; i < timestamps.length; i++) {
          const c = quote.close?.[i];
          if (c !== null && c !== undefined && !isNaN(c)) {
            const o = quote.open?.[i] ?? c;
            const h = quote.high?.[i] ?? Math.max(o, c);
            const l = quote.low?.[i] ?? Math.min(o, c);
            const v = quote.volume?.[i] ?? 0;
            const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
            bars.push({
              date: dateStr,
              open: Number(o.toFixed(2)),
              high: Number(h.toFixed(2)),
              low: Number(l.toFixed(2)),
              close: Number(c.toFixed(2)),
              volume: Math.round(v),
            });
          }
        }

        if (bars.length > 0) {
          const lastBar = bars[bars.length - 1];
          const prevBar = bars[bars.length - 2] || lastBar;
          const latestPrice = meta.regularMarketPrice ?? lastBar.close;

          const metaPrev = Number(meta.regularMarketPreviousClose ?? meta.previousClose);
          const refPrevClose =
            Number.isFinite(metaPrev) && metaPrev > 0
              ? metaPrev
              : bars.length >= 2 && prevBar && prevBar.close > 0
                ? prevBar.close
                : 0;

          let change = 0;
          let changePct = 0;

          if (refPrevClose > 0) {
            change = Number((latestPrice - refPrevClose).toFixed(2));
            changePct = Number(((change / refPrevClose) * 100).toFixed(2));
          } else if (meta.regularMarketChange !== undefined && meta.regularMarketChange !== null && !isNaN(meta.regularMarketChange)) {
            change = Number(Number(meta.regularMarketChange).toFixed(2));
            const inferredPrev = latestPrice - change;
            changePct = inferredPrev > 0 ? Number(((change / inferredPrev) * 100).toFixed(2)) : 0;
          } else if (meta.regularMarketChangePercent !== undefined && meta.regularMarketChangePercent !== null && !isNaN(meta.regularMarketChangePercent)) {
            changePct = Number(Number(meta.regularMarketChangePercent).toFixed(2));
            const inferredPrev = latestPrice / (1 + changePct / 100);
            change = Number((latestPrice - inferredPrev).toFixed(2));
          }

          const curr = meta.currency || (resolvedTicker.endsWith('.NS') ? 'INR' : 'USD');
          const isUS = curr === 'USD' || marketHint === 'US';

          const friendlyMap: Record<string, string> = {
            '^NSEI': 'NIFTY',
            '^BSESN': 'SENSEX',
            '^NSEBANK': 'BANKNIFTY',
            '^CNXIT': 'NIFTY IT',
            '^INDIAVIX': 'INDIA VIX',
          };
          const fallbackResult: LiveQuoteResponse = {
            success: true,
            symbol: resolvedTicker,
            displaySymbol: friendlyMap[resolvedTicker] || (resolvedTicker.startsWith('^') ? resolvedTicker : resolvedTicker.replace('.NS', '').replace('.BO', '')),
            name: meta.shortName || meta.symbol || resolvedTicker,
            currency: curr,
            currencySymbol: curr === 'INR' ? '₹' : (curr === 'USD' ? '$' : '₹'),
            market: isUS ? 'US' : 'NSE',
            latestPrice: Number(latestPrice.toFixed(2)),
            change,
            changePct,
            fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? Math.max(...bars.map((b) => b.high)),
            fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? Math.min(...bars.map((b) => b.low)),
            regularMarketDayHigh: meta.regularMarketDayHigh ?? lastBar.high,
            regularMarketDayLow: meta.regularMarketDayLow ?? lastBar.low,
            regularMarketVolume: meta.regularMarketVolume ?? lastBar.volume,
            bars,
            source: 'client-proxy-fallback',
            sourceLabel: 'Browser Proxy Fallback',
            isFallback: true,
            isStale: false,
            fetchedAt: new Date().toISOString(),
          };

          console.log(`[PredictX Client][fetchLiveQuote] Client fallback succeeded with price: ${fallbackResult.latestPrice}`);
          return fallbackResult;
        }
      }
    }
  } catch (err2: any) {
    console.warn('[PredictX Client][fetchLiveQuote] Client fallback proxy error:', err2.message);
  }

  console.warn(`[PredictX Client][fetchLiveQuote] All live quote attempts failed for ${cleanSym}`);
  return null;
}

export type CandleInterval = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '1d' | '1w' | '1M';

export interface CandleBar {
  time: number;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandlesResponse {
  success: boolean;
  symbol: string;
  exchange?: string;
  interval: CandleInterval;
  source?: string;
  candles: CandleBar[];
  fetchedAt?: string;
  error?: string;
}

export async function fetchCandles(
  symbol: string,
  interval: CandleInterval = '5m',
  marketHint?: MarketType
): Promise<CandlesResponse> {
  const cleanSym = symbol.trim();
  if (!cleanSym) {
    return { success: false, symbol: '', interval, candles: [], error: 'Symbol is required' };
  }
  try {
    const params = new URLSearchParams({ interval });
    if (marketHint) params.set('market', marketHint);
    const res = await fetch(`/api/stock/candles/${encodeURIComponent(cleanSym)}?${params.toString()}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.candles)) {
        return data as CandlesResponse;
      }
    }
    const errBody = await res.json().catch(() => null);
    return {
      success: false,
      symbol: cleanSym,
      interval,
      candles: [],
      error: errBody?.error || `Failed to load ${interval} candles (HTTP ${res.status})`,
    };
  } catch (err: any) {
    return {
      success: false,
      symbol: cleanSym,
      interval,
      candles: [],
      error: err?.message || 'Network error while loading candles',
    };
  }
}

export async function fetchStockInfo(symbol: string, marketHint?: MarketType): Promise<StockInfo | null> {
  const cleanSym = symbol.trim();
  if (!cleanSym) return null;

  try {
    const res = await fetch(`/api/stock/info/${encodeURIComponent(cleanSym)}?market=${marketHint || ''}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.symbol) {
        return data as StockInfo;
      }
    }
  } catch (err) {
    console.warn('[PredictX Client] Failed to fetch live stock info from Yahoo API:', err);
  }
  return null;
}

export async function fetchBatchStockQuotes(
  items: Array<{ symbol: string; market?: MarketType }>
): Promise<Record<string, { price: number; change: number; changePct: number; currencySymbol: string; bars: PriceBar[] }>> {
  const results: Record<string, { price: number; change: number; changePct: number; currencySymbol: string; bars: PriceBar[] }> = {};
  if (!items || items.length === 0) return results;

  await Promise.all(
    items.map(async (item) => {
      const key = item.symbol.toUpperCase();
      try {
        const q = await fetchLiveQuote(item.symbol, item.market);
        if (q && q.latestPrice > 0) {
          results[key] = {
            price: q.latestPrice,
            change: q.change,
            changePct: q.changePct,
            currencySymbol: q.currencySymbol,
            bars: Array.isArray(q.bars) ? q.bars : [],
          };
        }
      } catch (err) {
        console.warn(`[PredictX Client] Batch quote failed for ${item.symbol}:`, err);
      }
    })
  );

  return results;
}

export async function fetchAndAnalyzeStock(
  symbol: string,
  marketHint: MarketType,
  onEnriched?: (a: AnalysisResult) => void,
  force = false
): Promise<AnalysisResult> {
  const quote = await fetchLiveQuote(symbol, marketHint, force);

  if (quote && quote.bars.length > 0) {
    const build = (liveInfo: StockInfo | null | undefined): AnalysisResult => {
      const baseInfo = getStockInfo(quote.displaySymbol, quote.market);
      const mergedInfo: StockInfo = {
        ...baseInfo,
        ...(liveInfo || {}),
        symbol: quote.symbol,
        displaySymbol: quote.displaySymbol,
        longName: liveInfo?.longName || quote.name || baseInfo.longName,
        market: quote.market,
        currency: quote.currency,
        currencySymbol: quote.currencySymbol,
        fiftyTwoWeekHigh: liveInfo?.fiftyTwoWeekHigh || quote.fiftyTwoWeekHigh || baseInfo.fiftyTwoWeekHigh,
        fiftyTwoWeekLow: liveInfo?.fiftyTwoWeekLow || quote.fiftyTwoWeekLow || baseInfo.fiftyTwoWeekLow,
      };
      const result = runFullAnalysis(
        quote.displaySymbol,
        quote.market,
        quote.bars,
        mergedInfo,
        quote.latestPrice,
        quote.change,
        quote.changePct
      );
      return {
        ...result,
        fetchedAt: quote.fetchedAt || new Date().toISOString(),
        dataSource: quote.source || 'yahoo-live',
        dataSourceLabel: quote.sourceLabel || quote.source || 'Live Feed',
        isFallback: Boolean(quote.isFallback),
        isStale: Boolean(quote.isStale),
      };
    };

    const liveInfo = quote.info;
    const analysis = build(liveInfo);

    if ((!liveInfo || !liveInfo.longBusinessSummary) && onEnriched) {
      fetchStockInfo(quote.displaySymbol, quote.market)
        .then((fetched) => {
          if (fetched) onEnriched(build(fetched));
        })
        .catch(() => {});
    }
    return analysis;
  }

  throw new Error(`Live data unavailable for "${symbol}". Check the ticker or that the market data feeds are reachable.`);
}

export async function fetchDividends(symbol: string, marketHint?: MarketType): Promise<DividendResponse | null> {
  const cleanSym = symbol.trim();
  if (!cleanSym) return null;

  try {
    const res = await fetch(`/api/stock/dividends/${encodeURIComponent(cleanSym)}?market=${marketHint || ''}`);
    if (res.ok) {
      const data: DividendResponse = await res.json();
      if (data && data.success) {
        return data;
      }
    }
  } catch (err) {
    console.warn('[PredictX Client] Failed to fetch live dividends from API:', err);
  }
  return null;
}

export async function fetchMarketUpcomingDividends(market?: string): Promise<import('../types').MarketDividendItem[]> {
  try {
    const url = `/api/market/upcoming-dividends${market ? `?market=${encodeURIComponent(market)}` : ''}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.items)) {
        return data.items;
      }
    }
  } catch (err) {
    console.warn('[PredictX Client] Failed to fetch market upcoming dividends:', err);
  }
  return [];
}

export interface LiveOptionChainResponse {
  success: boolean;
  symbol: string;
  spotPrice: number;
  dayChange: number;
  dayChangePerc: number;
  atmStrike: number;
  pcr: number;
  totalCallOI: number;
  totalPutOI: number;
  totalCallChangeOI: number;
  totalPutChangeOI: number;
  maxPain: number;
  aiSignal: { signal: 'BUY CALL' | 'BUY PUT' | 'WATCH' | 'NO TRADE'; confidence: number; reason: string };
  chain: OptionChainRow[];
  expiries?: string[];
  currentExpiry?: string;
  expiryLotSize?: number;
  strikeStep?: number;
  oiChangeReady?: boolean;
  isLiveFeed?: boolean;
  spotSynced?: boolean;
  source?: string;
  fetchedAt?: string;
  extraQuotes?: Record<string, OptionChainRow>;
}

export let lastOptionChainError = '';

export async function fetchLiveOptionChain(
  symbol: string,
  expiry?: string,
  strikes = 10,
  force = false,
  extraStrikes?: number[]
): Promise<LiveOptionChainResponse | null> {
  const clean = symbol.trim();
  if (!clean) return null;
  lastOptionChainError = '';
  try {
    const params = new URLSearchParams({ strikes: String(strikes) });
    if (expiry) params.set('expiry', expiry);
    if (force) params.set('force', '1');
    if (extraStrikes && extraStrikes.length > 0) {
      params.set('extraStrikes', extraStrikes.join(','));
    }
    const res = await fetch(`/api/options/chain/${encodeURIComponent(clean)}?${params.toString()}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && Array.isArray(data.chain)) {
        return data as LiveOptionChainResponse;
      }
    } else {
      const body = await res.json().catch(() => null);
      lastOptionChainError = body?.reason || body?.error || `HTTP ${res.status}`;
    }
  } catch (err) {
    console.warn('[PredictX Client] Failed to fetch live option chain:', err);
  }
  return null;
}

export interface BatchQuote {
  symbol: string; market: string; price: number; change: number; changePct: number;
  open: number; high: number; low: number; prevClose: number; volume: number;
  high52: number; low52: number; source: string;
}

export async function fetchBatchQuotes(
  items: Array<{ symbol: string; market: string }>,
  force = false
): Promise<BatchQuote[]> {
  if (!items.length) return [];
  try {
    const q = items.map((i) => `${encodeURIComponent(i.symbol)}:${i.market}`).join(',');
    const res = await fetch(`/api/stock/batch?symbols=${q}${force ? '&force=1' : ''}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.success && Array.isArray(data.quotes)) return data.quotes;
    }
  } catch (err) {
    console.warn('[PredictX Client] batch quotes failed:', err);
  }
  return [];
}

export async function fetchConstituents(symbol: string): Promise<{ isIndex: boolean; quotes: BatchQuote[]; total: number }> {
  try {
    const res = await fetch(`/api/index/constituents/${encodeURIComponent(symbol)}`, { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      return { isIndex: !!d.isIndex, quotes: d.quotes || [], total: d.total || 0 };
    }
  } catch (err) {
    console.warn('[PredictX Client] constituents failed:', err);
  }
  return { isIndex: false, quotes: [], total: 0 };
}

export interface DepthLevel { price: number; quantity: number; orders: number }
export interface DepthResponse {
  success: boolean; error?: string; ltp: number; open: number; high: number; low: number; close: number;
  oi: number; volume: number; totBuyQuan: number; totSellQuan: number; lowerCircuit: number; upperCircuit: number;
  buy: DepthLevel[]; sell: DepthLevel[]; tradingSymbol: string;
}

export async function fetchDepth(exchange: string, token: string): Promise<DepthResponse> {
  try {
    const res = await fetch(`/api/depth?exchange=${exchange}&token=${encodeURIComponent(token)}`, { cache: 'no-store' });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'depth request failed' } as DepthResponse;
  }
}

export interface FiiDiiRow { category: string; date: string; buyValue: number; sellValue: number; netValue: number }
export interface FiiDiiResponse { success: boolean; rows: FiiDiiRow[]; source?: string; error?: string }

export async function fetchFiiDii(): Promise<FiiDiiResponse> {
  try {
    const res = await fetch('/api/market/fii-dii');
    if (!res.ok) return { success: false, rows: [], error: `Server error ${res.status}` };
    return await res.json();
  } catch (e: any) {
    return { success: false, rows: [], error: e?.message || 'Network error' };
  }
}

export interface SmartMoneyDailyFlow {
  date: string;
  label: string;
  fullDate: string;
  fiiBuy: number;
  fiiSell: number;
  fiiCashNet: number;
  diiBuy: number;
  diiSell: number;
  diiCashNet: number;
  combinedCashNet: number;
  fiiIdxFut: number;
  fiiIdxFutBuy: number;
  fiiIdxFutSell: number;
  fiiIdxOpt: number;
  fiiIdxOptBuy: number;
  fiiIdxOptSell: number;
  fiiStkFut: number;
  fiiStkOpt: number;
  fiiTotalFnoNet: number;
  niftyClose: number | null;
  niftyChange: number | null;
  niftyChangePct: number | null;
  sensexClose: number | null;
  sensexChangePct: number | null;
}

export interface SmartMoneyPeriodTotals {
  daysCount: number;
  fiiCashNet: number;
  diiCashNet: number;
  combinedCashNet: number;
  fiiIdxFut: number;
  fiiIdxOpt: number;
  fiiStkFut: number;
  fiiStkOpt: number;
  fiiTotalFnoNet: number;
}

export interface SmartMoneyParticipantOiRow {
  clientType: 'FII' | 'DII' | 'Pro' | 'Client' | 'TOTAL';
  futureIndexLong: number;
  futureIndexShort: number;
  futureIndexNet: number;
  futureIndexLongPct: number;
  futureStockLong: number;
  futureStockShort: number;
  futureStockNet: number;
  futureStockLongPct: number;
  optionIndexCallLong: number;
  optionIndexCallShort: number;
  optionIndexCallNet: number;
  optionIndexPutLong: number;
  optionIndexPutShort: number;
  optionIndexPutNet: number;
  optionStockCallLong: number;
  optionStockCallShort: number;
  optionStockCallNet: number;
  optionStockPutLong: number;
  optionStockPutShort: number;
  optionStockPutNet: number;
  totalLong: number;
  totalShort: number;
  totalNet: number;
  changeFutureIndexNet: number | null;
  changeFutureIndexLong: number | null;
  changeFutureIndexShort: number | null;
  changeFutureStockNet: number | null;
  changeOptionIndexCallNet: number | null;
  changeOptionIndexPutNet: number | null;
  changeTotalNet: number | null;
}

export interface SmartMoneyParticipantOiHistory {
  date: string;
  label: string;
  fiiIdxFutLong: number;
  fiiIdxFutShort: number;
  fiiIdxFutNet: number;
  fiiIdxFutLongPct: number;
  clientIdxFutNet: number;
  proIdxFutNet: number;
  diiIdxFutNet: number;
  fiiIdxCallNet: number;
  fiiIdxPutNet: number;
}

export interface SmartMoneyParticipantVolumeRow {
  clientType: 'FII' | 'DII' | 'Pro' | 'Client';
  futureIndexVol: number;
  futureStockVol: number;
  optionIndexVol: number;
  optionStockVol: number;
  totalVol: number;
  sharePct: number;
  optionIndexSharePct: number;
}

export interface SmartMoneyFpiSector {
  sector: string;
  latestDate: string;
  latestValue: number;
  cumulativeValue: number;
  periods: Array<{ fdate: string; value: number }>;
}

export interface SmartMoneyLargeDeal {
  date: string;
  dealType: 'BULK' | 'BLOCK';
  symbol: string;
  securityName: string;
  clientName: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  valueCr: number;
  isInstitutional: boolean;
}

export interface SmartMoneyAdvancedResponse {
  success: boolean;
  error?: string;
  updatedAt?: string;
  sources?: string[];
  summary?: {
    latestDate: string;
    latestIsoDate: string;
    day1: SmartMoneyPeriodTotals;
    day5: SmartMoneyPeriodTotals;
    day10: SmartMoneyPeriodTotals;
    day30: SmartMoneyPeriodTotals;
    mtd: SmartMoneyPeriodTotals;
    fiiStreak: { direction: 'BUYING' | 'SELLING' | 'FLAT'; days: number };
    diiStreak: { direction: 'BUYING' | 'SELLING' | 'FLAT'; days: number };
    fiiIdxFutStreak: { direction: 'BUYING' | 'SELLING' | 'FLAT'; days: number };
  };
  posture?: {
    regime: 'BULLISH' | 'CAUTIOUSLY_BULLISH' | 'MIXED' | 'CAUTIOUSLY_BEARISH' | 'BEARISH';
    headline: string;
    signals: Array<{ label: string; sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL'; detail: string }>;
  };
  dailyFlows: SmartMoneyDailyFlow[];
  participantOi?: {
    asOf: string;
    date: string;
    prevDate: string | null;
    rows: SmartMoneyParticipantOiRow[];
    history: SmartMoneyParticipantOiHistory[];
  };
  participantVolume?: {
    date: string;
    rows: SmartMoneyParticipantVolumeRow[];
  } | null;
  fpiSectors: SmartMoneyFpiSector[];
  largeDeals?: {
    date: string;
    totalCount: number;
    blockCount: number;
    bulkCount: number;
    institutionalCount: number;
    items: SmartMoneyLargeDeal[];
  };
}

export async function fetchSmartMoneyAdvanced(forceRefresh = false): Promise<SmartMoneyAdvancedResponse> {
  try {
    const url = forceRefresh ? '/api/market/smart-money-advanced?refresh=1' : '/api/market/smart-money-advanced';
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      return { success: false, dailyFlows: [], fpiSectors: [], error: `Server error ${res.status}` };
    }
    return await res.json();
  } catch (e: any) {
    return { success: false, dailyFlows: [], fpiSectors: [], error: e?.message || 'Network error' };
  }
}

export interface HoldersResponse {
  success: boolean;
  error?: string;
  source?: string;
  insidersPct?: number | null;
  institutionsPct?: number | null;
  institutionsCount?: number | null;
  topInstitutions?: Array<{ name: string; pct: number | null; shares: number | null; reportDate: string | null }>;
  insiderTransactions?: Array<{ name: string; relation: string; text: string; shares: number | null; value: number | null; date: string | null }>;
  nextEarnings?: string | null;
  exDividendDate?: string | null;
}

export async function fetchHolders(symbol: string, marketHint?: MarketType): Promise<HoldersResponse> {
  try {
    const res = await fetch(`/api/stock/holders/${encodeURIComponent(symbol)}?market=${marketHint || ''}`);
    if (!res.ok) return { success: false, error: `Server error ${res.status}` };
    return await res.json();
  } catch (e: any) {
    return { success: false, error: e?.message || 'Network error' };
  }
}

export type NewsSector =
  | 'all'
  | 'markets'
  | 'tech'
  | 'global'
  | 'commodities'
  | 'banking'
  | 'energy';

export interface NewsItem {
  title: string;
  publisher: string;
  link: string;
  time: number | null;
  language?: string;
  isRegionalSource?: boolean;
  sector?: string;
}
export interface NewsResponse {
  success: boolean;
  items: NewsItem[];
  source?: string;
  language?: string;
  sector?: string;
  regionalCount?: number;
  error?: string;
}

export async function fetchStockNews(
  symbol: string,
  marketHint?: MarketType,
  companyName?: string,
  language?: string,
  sector?: NewsSector
): Promise<NewsResponse> {
  try {
    const params = new URLSearchParams();
    if (marketHint) params.set('market', marketHint);
    if (companyName) params.set('name', companyName);
    if (language && language !== 'en') params.set('lang', language);
    if (sector && sector !== 'all') params.set('sector', sector);
    const res = await fetch(`/api/stock/news/${encodeURIComponent(symbol)}?${params.toString()}`);
    if (!res.ok) return { success: false, items: [], error: `Server error ${res.status}` };
    return await res.json();
  } catch (e: any) {
    return { success: false, items: [], error: e?.message || 'Network error' };
  }
}

export interface QuarterlyFinancialRow {
  period: string;
  asOfDate: string;
  revenue: number | null;
  revenueYoYPct: number | null;
  revenueQoQPct: number | null;
  operatingIncome: number | null;
  operatingMarginPct: number | null;
  netProfit: number | null;
  netProfitYoYPct: number | null;
  netProfitQoQPct: number | null;
  netMarginPct: number | null;
  epsActual: number | null;
  epsEstimate: number | null;
  epsSurprisePct: number | null;
}

export interface QuarterlySummaryMetrics {
  profitMarginPct: number | null;
  operatingMarginPct: number | null;
  roePct: number | null;
  rocePct?: number | null;
  bookValue?: number | null;
  faceValue?: number | null;
  revenueGrowthYoYPct: number | null;
  earningsGrowthYoYPct: number | null;
  debtToEquity: number | null;
  trailingEps: number | null;
  forwardEps: number | null;
}

export interface QuarterlyResultsResponse {
  success: boolean;
  source?: string;
  symbol: string;
  currency: string;
  currencySymbol: string;
  nextEarningsDate?: string | null;
  summaryMetrics?: QuarterlySummaryMetrics;
  quarters: QuarterlyFinancialRow[];
  error?: string;
}

export async function fetchQuarterlyResults(symbol: string, marketHint?: MarketType): Promise<QuarterlyResultsResponse> {
  try {
    const res = await fetch(`/api/stock/quarterly/${encodeURIComponent(symbol)}?market=${marketHint || ''}`);
    if (!res.ok) {
      return {
        success: false,
        symbol: symbol.toUpperCase(),
        currency: marketHint === 'US' ? 'USD' : 'INR',
        currencySymbol: marketHint === 'US' ? '$' : '₹',
        quarters: [],
        error: `Server error ${res.status}`,
      };
    }
    return await res.json();
  } catch (e: any) {
    return {
      success: false,
      symbol: symbol.toUpperCase(),
      currency: marketHint === 'US' ? 'USD' : 'INR',
      currencySymbol: marketHint === 'US' ? '$' : '₹',
      quarters: [],
      error: e?.message || 'Network error',
    };
  }
}

export type QuarterlyVerdict = 'Strong Beat' | 'Good' | 'Mixed' | 'Weak' | 'Upcoming';
export type EstimatePerformanceStatus = 'beat' | 'miss' | 'inline' | 'no-estimate';

export interface QuarterlyCalendarItem {
  symbol: string;
  name: string;
  market: 'NSE' | 'US';
  sector: string;
  resultDate: string | null;
  inSelectedMonth: boolean;
  isToday: boolean;
  status: 'today' | 'announced' | 'upcoming';
  latestQuarterLabel: string | null;
  fiscalQuarter?: string | null;
  reportTime?: string | null;
  releaseMonth?: string;
  purpose: string;
  price: number | null;
  changePct: number | null;
  currency: string;
  currencySymbol: string;
  revenueGrowthYoYPct: number | null;
  earningsGrowthYoYPct: number | null;
  profitMarginPct: number | null;
  operatingMarginPct: number | null;
  quarterRevenue?: number | null;
  quarterProfit?: number | null;
  epsActual: number | null;
  epsEstimate: number | null;
  epsSurprisePct: number | null;
  estimateStatus?: EstimatePerformanceStatus;
  verdict: QuarterlyVerdict;
  isGoodResult: boolean | null;
  qualityScore: number;
  verdictSummary: string;
  sourceTag: string;
}

export interface QuarterlyCalendarResponse {
  success: boolean;
  month: string;
  today: string;
  source?: string;
  masterStockCount?: number;
  totalTracked: number;
  todayCount: number;
  monthCount: number;
  goodCount: number;
  weakCount: number;
  beatCount?: number;
  missCount?: number;
  inlineCount?: number;
  items: QuarterlyCalendarItem[];
  error?: string;
}

export interface QuarterlyYearMonthBucket {
  month: string;
  monthIndex: number;
  shortName: string;
  monthName: string;
  count: number;
  beatCount: number;
  missCount: number;
  inlineCount: number;
  goodCount: number;
  weakCount: number;
  upcomingCount: number;
  todayCount: number;
  items: QuarterlyCalendarItem[];
}

export interface QuarterlyMonthSummary {
  month: string;
  monthIndex: number;
  shortName: string;
  monthName: string;
  count: number;
  beatCount: number;
  missCount: number;
  upcomingCount: number;
  todayCount: number;
}

export interface QuarterlyYearlyResponse {
  success: boolean;
  year: number;
  availableYears: number[];
  today: string;
  source?: string;
  masterStockCount?: number;
  requestedMonths?: number[];
  monthSummaries?: QuarterlyMonthSummary[];
  totalReleases: number;
  uniqueCompanies: number;
  todayCount: number;
  beatCount: number;
  missCount: number;
  inlineCount: number;
  goodCount: number;
  weakCount: number;
  months: QuarterlyYearMonthBucket[];
  todayItems: QuarterlyCalendarItem[];
  error?: string;
}

export async function fetchQuarterlyCalendar(
  month?: string,
  market: 'ALL' | 'NSE' | 'US' = 'ALL'
): Promise<QuarterlyCalendarResponse> {
  const fallbackMonth = month || new Date().toISOString().slice(0, 7);
  const fallbackToday = new Date().toISOString().slice(0, 10);
  try {
    const params = new URLSearchParams();
    if (month) params.set('month', month);
    if (market && market !== 'ALL') params.set('market', market);
    const res = await fetch(`/api/quarterly/calendar?${params.toString()}`);
    if (!res.ok) {
      return {
        success: false,
        month: fallbackMonth,
        today: fallbackToday,
        totalTracked: 0,
        todayCount: 0,
        monthCount: 0,
        goodCount: 0,
        weakCount: 0,
        beatCount: 0,
        missCount: 0,
        inlineCount: 0,
        items: [],
        error: `Server error ${res.status}`,
      };
    }
    return await res.json();
  } catch (e: any) {
    return {
      success: false,
      month: fallbackMonth,
      today: fallbackToday,
      totalTracked: 0,
      todayCount: 0,
      monthCount: 0,
      goodCount: 0,
      weakCount: 0,
      beatCount: 0,
      missCount: 0,
      inlineCount: 0,
      items: [],
      error: e?.message || 'Network error',
    };
  }
}

export async function fetchQuarterlyYearly(
  year?: number,
  market: 'ALL' | 'NSE' | 'US' = 'ALL',
  months?: number[]
): Promise<QuarterlyYearlyResponse> {
  const fallbackToday = new Date().toISOString().slice(0, 10);
  const fallbackYear = year || Number(fallbackToday.slice(0, 4)) || new Date().getUTCFullYear();
  try {
    const params = new URLSearchParams();
    if (year) params.set('year', String(year));
    if (market && market !== 'ALL') params.set('market', market);
    if (Array.isArray(months) && months.length > 0) {
      const cleanMonths = Array.from(
        new Set(months.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))
      ).sort((a, b) => a - b);
      if (cleanMonths.length > 0) {
        params.set('months', cleanMonths.join(','));
      }
    }
    const res = await fetch(`/api/quarterly/yearly?${params.toString()}`);
    if (!res.ok) {
      return {
        success: false,
        year: fallbackYear,
        availableYears: [fallbackYear + 1, fallbackYear, fallbackYear - 1, fallbackYear - 2],
        today: fallbackToday,
        totalReleases: 0,
        uniqueCompanies: 0,
        todayCount: 0,
        beatCount: 0,
        missCount: 0,
        inlineCount: 0,
        goodCount: 0,
        weakCount: 0,
        months: [],
        todayItems: [],
        error: `Server error ${res.status}`,
      };
    }
    return await res.json();
  } catch (e: any) {
    return {
      success: false,
      year: fallbackYear,
      availableYears: [fallbackYear + 1, fallbackYear, fallbackYear - 1, fallbackYear - 2],
      today: fallbackToday,
      totalReleases: 0,
      uniqueCompanies: 0,
      todayCount: 0,
      beatCount: 0,
      missCount: 0,
      inlineCount: 0,
      goodCount: 0,
      weakCount: 0,
      months: [],
      todayItems: [],
      error: e?.message || 'Network error',
    };
  }
}

export interface QuarterlyCompanyYearResponse {
  success: boolean;
  symbol: string;
  market: 'NSE' | 'US';
  name: string;
  year: number;
  items: QuarterlyCalendarItem[];
  error?: string;
}

export async function fetchQuarterlyCompanyYear(
  symbol: string,
  market: 'NSE' | 'BSE' | 'US' = 'NSE',
  year?: number
): Promise<QuarterlyCompanyYearResponse> {
  const cleanSym = symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
  const fallbackYear = year || new Date().getUTCFullYear();
  try {
    const params = new URLSearchParams();
    params.set('symbol', cleanSym);
    params.set('market', market);
    if (year) params.set('year', String(year));
    const res = await fetch(`/api/quarterly/company?${params.toString()}`);
    if (!res.ok) {
      return {
        success: false,
        symbol: cleanSym,
        market: market === 'US' ? 'US' : 'NSE',
        name: cleanSym,
        year: fallbackYear,
        items: [],
        error: `Server error ${res.status}`,
      };
    }
    return await res.json();
  } catch (e: any) {
    return {
      success: false,
      symbol: cleanSym,
      market: market === 'US' ? 'US' : 'NSE',
      name: cleanSym,
      year: fallbackYear,
      items: [],
      error: e?.message || 'Network error',
    };
  }
}

export async function searchMasterQuarterlyStocks(
  query: string,
  limit = 10
): Promise<{ totalMasterNse: number; results: StockSearchResult[] }> {
  const q = query.trim();
  if (q.length < 2) return { totalMasterNse: 0, results: [] };
  try {
    const params = new URLSearchParams({ q, limit: String(limit) });
    const res = await fetch(`/api/quarterly/master-search?${params.toString()}`);
    if (!res.ok) return { totalMasterNse: 0, results: [] };
    const data = await res.json();
    return {
      totalMasterNse: typeof data?.totalMasterNse === 'number' ? data.totalMasterNse : 0,
      results: Array.isArray(data?.results) ? data.results : [],
    };
  } catch {
    return { totalMasterNse: 0, results: [] };
  }
}

export interface MasterRegistryStock {
  symbol: string;
  name: string;
  token: string;
  market: 'NSE' | 'BSE';
  ticker: string;
  isFno: boolean;
  segment: string;
  priorityTier: 1 | 2 | 3;
}

export interface MasterRegistryPageResponse {
  success: boolean;
  sourceFile: string;
  loadedFromDisk: boolean;
  loadedAt: string;
  totalNse: number;
  totalBse: number;
  totalEquities: number;
  totalFno: number;
  activeQuarterlyTracked: number;
  segmentCounts: Record<string, number>;
  totalMatched: number;
  page: number;
  pageSize: number;
  totalPages: number;
  items: MasterRegistryStock[];
  error?: string;
}

export async function fetchMasterStockDirectory(params: {
  market?: 'ALL' | 'NSE' | 'BSE';
  segment?: string;
  q?: string;
  letter?: string;
  page?: number;
  pageSize?: number;
}): Promise<MasterRegistryPageResponse> {
  try {
    const sp = new URLSearchParams();
    if (params.market) sp.set('market', params.market);
    if (params.segment && params.segment !== 'ALL') sp.set('segment', params.segment);
    if (params.q?.trim()) sp.set('q', params.q.trim());
    if (params.letter) sp.set('letter', params.letter);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    const res = await fetch(`/api/quarterly/master-registry?${sp.toString()}`);
    if (!res.ok) throw new Error(`Server error ${res.status}`);
    return await res.json();
  } catch (e: any) {
    return {
      success: false,
      sourceFile: 'data/angel-map.json',
      loadedFromDisk: false,
      loadedAt: new Date().toISOString(),
      totalNse: 0,
      totalBse: 0,
      totalEquities: 0,
      totalFno: 0,
      activeQuarterlyTracked: 0,
      segmentCounts: {},
      totalMatched: 0,
      page: 1,
      pageSize: params.pageSize ?? 20,
      totalPages: 1,
      items: [],
      error: e?.message || 'Unable to load master stock registry.',
    };
  }
}

export interface MasterBatchQuarterlyResponse {
  success: boolean;
  sourceFile: string;
  loadedFromDisk: boolean;
  count: number;
  items: QuarterlyCalendarItem[];
  error?: string;
}

export async function fetchMasterBatchQuarterly(
  symbols: string[],
  year?: number
): Promise<MasterBatchQuarterlyResponse> {
  const clean = symbols.map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 20);
  if (clean.length === 0) {
    return { success: false, sourceFile: 'data/angel-map.json', loadedFromDisk: false, count: 0, items: [] };
  }
  try {
    const sp = new URLSearchParams({ symbols: clean.join(',') });
    if (year) sp.set('year', String(year));
    const res = await fetch(`/api/quarterly/master-batch?${sp.toString()}`);
    if (!res.ok) throw new Error(`Server error ${res.status}`);
    return await res.json();
  } catch (e: any) {
    return {
      success: false,
      sourceFile: 'data/angel-map.json',
      loadedFromDisk: false,
      count: 0,
      items: [],
      error: e?.message || 'Unable to pull live quarterly results for selected master stocks.',
    };
  }
}

export function deviceToken(): string {
  const k = 'predictx_device_token';
  try {
    let t = localStorage.getItem(k);
    if (!t) {
      t = (crypto as any).randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem(k, t);
    }
    return t;
  } catch {
    return 'no-storage-token-0000';
  }
}

export interface LeaderRow { username: string; total_value: number; return_pct: number; updated_at: string }

export async function fetchLeaderboard(): Promise<{ configured: boolean; rows: LeaderRow[]; error?: string }> {
  try {
    const r = await fetch('/api/leaderboard');
    if (!r.ok) return { configured: false, rows: [] };
    return await r.json();
  } catch {
    return { configured: false, rows: [], error: 'Network error' };
  }
}

export async function submitLeaderboard(username: string, email: string, totalValue: number): Promise<{ configured?: boolean; ok?: boolean; rank?: number; error?: string }> {
  try {
    const r = await fetch('/api/leaderboard/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, token: deviceToken(), totalValue }),
    });
    return await r.json();
  } catch {
    return { error: 'Network error' };
  }
}

export async function digestConfigured(): Promise<boolean> {
  try {
    const r = await fetch('/api/digest/status');
    return r.ok ? !!(await r.json()).configured : false;
  } catch {
    return false;
  }
}

export async function setDigest(email: string, watchlist: Array<{ symbol: string; market: string }>, enabled: boolean): Promise<{ ok?: boolean; count?: number; needsConfirm?: boolean; error?: string; configured?: boolean }> {
  try {
    const r = await fetch('/api/digest/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, token: deviceToken(), watchlist, enabled }),
    });
    return await r.json();
  } catch {
    return { error: 'Network error' };
  }
}

export interface HeatmapStockItem {
  symbol: string;
  name: string;
  sector: string;
  price: number;
  change: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  prevClose: number;
  volume: number;
  marketCap: number;
  turnover: number;
}

export interface HeatmapSectorSummary {
  sector: string;
  count: number;
  advances: number;
  declines: number;
  unchanged: number;
  avgChangePct: number;
  weightedChangePct: number;
  totalMarketCap: number;
}

export type HeatmapTimeRange = '1D' | '1W' | '1M';

export interface Nse500HeatmapResponse {
  success: boolean;
  range?: HeatmapTimeRange;
  indexName: string;
  source: string;
  totalConstituents: number;
  loadedStocks: number;
  advances: number;
  declines: number;
  unchanged: number;
  avgChangePct: number;
  fetchedAt: string;
  sectors: HeatmapSectorSummary[];
  stocks: HeatmapStockItem[];
  error?: string;
}

export async function fetchNse500Heatmap(
  forceRefresh = false,
  range: HeatmapTimeRange = '1D'
): Promise<Nse500HeatmapResponse> {
  try {
    const params = new URLSearchParams({ range });
    if (forceRefresh) params.set('refresh', '1');
    const res = await fetch(`/api/market/nse500-heatmap?${params.toString()}`, { cache: 'no-store' });
    if (!res.ok) {
      return {
        success: false,
        range,
        indexName: 'NIFTY 500',
        source: 'Unavailable',
        totalConstituents: 500,
        loadedStocks: 0,
        advances: 0,
        declines: 0,
        unchanged: 0,
        avgChangePct: 0,
        fetchedAt: new Date().toISOString(),
        sectors: [],
        stocks: [],
        error: `Server error ${res.status}`,
      };
    }
    return await res.json();
  } catch (err: any) {
    return {
      success: false,
      range,
      indexName: 'NIFTY 500',
      source: 'Unavailable',
      totalConstituents: 500,
      loadedStocks: 0,
      advances: 0,
      declines: 0,
      unchanged: 0,
      avgChangePct: 0,
      fetchedAt: new Date().toISOString(),
      sectors: [],
      stocks: [],
      error: err?.message || 'Failed to load NSE 500 market heatmap',
    };
  }
}

export type GlobalMarketRegion =
  | 'India'
  | 'Americas'
  | 'Europe'
  | 'Asia-Pacific'
  | 'Commodities'
  | 'Forex & Rates';

export type GlobalMarketRange = '1D' | '5D' | '1M' | '3M' | '6M' | '1Y' | '5Y';

export interface GlobalMarketOverviewItem {
  id: string;
  name: string;
  shortName: string;
  yahooSymbol: string;
  region: GlobalMarketRegion;
  country: string;
  exchange: string;
  currency: string;
  currencySymbol: string;
  timezone: string;
  tradingHoursLocal: string;
  methodology: string;
  selectSymbol: string | null;
  selectMarket: MarketType | null;
  sessionStatus: 'Open' | 'Closed' | '24h Active';
  localTime: string;
  price: number;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  volume: number;
  high52: number;
  low52: number;
  dayRangePct: number | null;
  sparkline: number[];
  available: boolean;
}

export interface GlobalRegionalSummary {
  region: GlobalMarketRegion;
  count: number;
  loaded: number;
  advances: number;
  declines: number;
  avgChangePct: number;
  topGainer: { id: string; name: string; changePct: number } | null;
  topLoser: { id: string; name: string; changePct: number } | null;
}

export interface GlobalMarketsOverviewResponse {
  success: boolean;
  fetchedAt: string;
  markets: GlobalMarketOverviewItem[];
  regionalSummary: GlobalRegionalSummary[];
  error?: string;
}

export interface GlobalMarketChartPoint {
  time: number;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  pctFromStart: number;
  sma20: number | null;
  sma50: number | null;
  compareClose: number | null;
  comparePct: number | null;
}

export interface GlobalMarketConstituent {
  symbol: string;
  displaySymbol: string;
  name: string;
  sector: string;
  selectSymbol: string | null;
  selectMarket: MarketType | null;
  price: number;
  change: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
  available: boolean;
}

export interface GlobalMarketNewsItem {
  title: string;
  publisher: string;
  link: string;
  publishedAt: string;
}

export interface GlobalMarketDetailResponse {
  success: boolean;
  fetchedAt: string;
  range: GlobalMarketRange;
  market: {
    id: string;
    name: string;
    shortName: string;
    yahooSymbol: string;
    region: GlobalMarketRegion;
    country: string;
    exchange: string;
    currency: string;
    currencySymbol: string;
    timezone: string;
    tradingHoursLocal: string;
    methodology: string;
    description: string;
    selectSymbol: string | null;
    selectMarket: MarketType | null;
    defaultCompareId: string;
    constituentsTitle: string;
    sessionStatus: 'Open' | 'Closed' | '24h Active';
    localTime: string;
  };
  quote: {
    price: number;
    change: number;
    changePct: number;
    open: number;
    high: number;
    low: number;
    prevClose: number;
    volume: number;
    high52: number;
    low52: number;
    distFrom52HighPct: number | null;
    distFrom52LowPct: number | null;
  };
  chart: {
    baseClose: number;
    periodHigh: number;
    periodLow: number;
    periodReturnPct: number;
    compareMarket: {
      id: string;
      name: string;
      shortName: string;
      periodReturnPct: number | null;
    } | null;
    series: GlobalMarketChartPoint[];
  };
  performance: {
    '1D': number | null;
    '1W': number | null;
    '1M': number | null;
    '3M': number | null;
    '6M': number | null;
    YTD: number | null;
    '1Y': number | null;
  };
  technicals: {
    trendPosture: 'Bullish' | 'Neutral' | 'Bearish';
    bullishSignals: number;
    totalSignals: number;
    rsi14: number | null;
    volatility20d: number | null;
    sma20: number | null;
    sma50: number | null;
    sma200: number | null;
    pivots: {
      s2: number;
      s1: number;
      pivot: number;
      r1: number;
      r2: number;
    };
  };
  constituents: GlobalMarketConstituent[];
  news: GlobalMarketNewsItem[];
  error?: string;
}

export async function fetchGlobalMarketsOverview(
  force = false
): Promise<GlobalMarketsOverviewResponse> {
  try {
    const res = await fetch(`/api/global/markets${force ? '?force=1' : ''}`, { cache: 'no-store' });
    if (!res.ok) {
      return {
        success: false,
        fetchedAt: new Date().toISOString(),
        markets: [],
        regionalSummary: [],
        error: `Unable to load global markets (${res.status})`,
      };
    }
    return await res.json();
  } catch (err: any) {
    return {
      success: false,
      fetchedAt: new Date().toISOString(),
      markets: [],
      regionalSummary: [],
      error: err?.message || 'Network error while loading global markets',
    };
  }
}

export async function fetchGlobalMarketDetail(
  marketId: string,
  range: GlobalMarketRange = '1M',
  compareId?: string | null,
  force = false
): Promise<GlobalMarketDetailResponse | null> {
  try {
    const params = new URLSearchParams({ range });
    if (compareId) params.set('compare', compareId);
    if (force) params.set('force', '1');
    const res = await fetch(
      `/api/global/market-detail/${encodeURIComponent(marketId)}?${params.toString()}`,
      { cache: 'no-store' }
    );
    const data = await res.json();
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error while fetching market details',
    } as GlobalMarketDetailResponse;
  }
}

export interface NseSectorPerformanceItem {
  id: string;
  sector: string;
  indexName: string;
  yahooSymbol: string;
  leaderSymbol: string;
  globalMarketId: string | null;
  price: number;
  change: number;
  changePct: number;
  changePct5D: number | null;
  changePct1M: number | null;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  pe?: number | null;
  pb?: number | null;
  divYield?: number | null;
  available: boolean;
}

export interface NseSectorsPerformanceResponse {
  success: boolean;
  fetchedAt: string;
  asOfDate?: string;
  source?: string;
  sectors: NseSectorPerformanceItem[];
  error?: string;
}

export async function fetchNseSectorsPerformance(
  force = false
): Promise<NseSectorsPerformanceResponse> {
  try {
    const res = await fetch(`/api/global/nse-sectors${force ? '?force=1' : ''}`, { cache: 'no-store' });
    if (!res.ok) {
      return {
        success: false,
        fetchedAt: new Date().toISOString(),
        sectors: [],
        error: `Unable to load NSE sector performance (${res.status})`,
      };
    }
    return await res.json();
  } catch (err: any) {
    return {
      success: false,
      fetchedAt: new Date().toISOString(),
      sectors: [],
      error: err?.message || 'Network error while loading NSE sector performance',
    };
  }
}

export interface PortfolioNewsHoldingInput {
  symbol: string;
  market: MarketType;
  companyName?: string;
  sourceTag?: 'holding' | 'watchlist';
}

export interface PortfolioNewsMatchedSymbol {
  symbol: string;
  market: MarketType;
  sourceTag: 'holding' | 'watchlist';
}

export interface PortfolioNewsItem {
  id: string;
  title: string;
  publisher: string;
  link: string;
  time: number | null;
  primarySymbol: string;
  primaryMarket: MarketType;
  matchedSymbols: PortfolioNewsMatchedSymbol[];
}

export interface PortfolioNewsResponse {
  success: boolean;
  fetchedAt: string;
  source?: string;
  totalHoldings: number;
  countsBySymbol: Record<string, number>;
  items: PortfolioNewsItem[];
  error?: string;
}

export async function fetchPortfolioNews(
  holdings: PortfolioNewsHoldingInput[],
  options?: { limitPerStock?: number; force?: boolean }
): Promise<PortfolioNewsResponse> {
  try {
    const res = await fetch('/api/portfolio/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        holdings,
        limitPerStock: options?.limitPerStock ?? 8,
        force: Boolean(options?.force),
      }),
    });
    if (!res.ok) {
      return {
        success: false,
        fetchedAt: new Date().toISOString(),
        totalHoldings: holdings.length,
        countsBySymbol: {},
        items: [],
        error: `Unable to load portfolio news (${res.status})`,
      };
    }
    return await res.json();
  } catch (err: any) {
    return {
      success: false,
      fetchedAt: new Date().toISOString(),
      totalHoldings: holdings.length,
      countsBySymbol: {},
      items: [],
      error: err?.message || 'Network error while loading portfolio news',
    };
  }
}

export type PortfolioNewsSentimentLabel = 'Bullish' | 'Bearish' | 'Neutral';

export interface PortfolioNewsAiSentimentItem {
  sentiment: PortfolioNewsSentimentLabel;
  reason: string;
}

export interface PortfolioNewsSentimentResponse {
  success: boolean;
  model?: string;
  cachedCount?: number;
  sentiments: Record<string, PortfolioNewsAiSentimentItem>;
  code?: string;
  error?: string;
}

export async function fetchPortfolioNewsSentiment(
  items: Array<{ id: string; title: string; symbol?: string }>,
  signal?: AbortSignal
): Promise<PortfolioNewsSentimentResponse> {
  if (!items.length) {
    return { success: true, sentiments: {} };
  }
  try {
    const res = await fetch('/api/portfolio/news-sentiment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: items.slice(0, 15) }),
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return {
        success: false,
        sentiments: {},
        code: data?.code,
        error: data?.error || `AI sentiment analysis failed (${res.status})`,
      };
    }
    return {
      success: true,
      model: data.model,
      cachedCount: data.cachedCount,
      sentiments: data.sentiments || {},
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { success: false, sentiments: {}, code: 'ABORTED' };
    }
    return {
      success: false,
      sentiments: {},
      error: err?.message || 'Network error during AI sentiment analysis',
    };
  }
}
