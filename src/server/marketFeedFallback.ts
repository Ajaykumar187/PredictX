import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MarketType, PriceBar } from '../types/index.js';
import { getStockInfo } from '../utils/marketData.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export interface FallbackQuotePayload {
  success: true;
  symbol: string;
  displaySymbol: string;
  name: string;
  companyName?: string;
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
  info?: any;
  source: string;
  sourceLabel: string;
  isFallback: boolean;
  isStale: boolean;
  fetchedAt: string;
}

export function formatSourceLabel(source: string): string {
  switch (source) {
    case 'angel-live':
    case 'angel':
      return 'Angel One SmartAPI';
    case 'yahoo-live':
    case 'yahoo':
      return 'Yahoo Finance';
    case 'nse-official':
      return 'NSE India Official';
    case 'stooq-fallback':
      return 'Stooq Market Feed';
    case 'alphavantage-fallback':
      return 'Alpha Vantage Feed';
    case 'stale-cache':
      return 'Saved Snapshot Cache';
    case 'client-proxy-fallback':
      return 'Browser Proxy Fallback';
    default:
      return source || 'Market Feed';
  }
}

const SNAPSHOT_MAX_AGE_MS = 48 * 3600 * 1000;
const SNAPSHOT_MAX_ITEMS = 250;
const snapshotMap = new Map<string, FallbackQuotePayload>();
let snapshotLoaded = false;

function snapshotFilePath(): string {
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), 'predictx-quote-snapshots.json');
  }
  return path.resolve(process.cwd(), '.predictx-data', 'quote-snapshots.json');
}

function loadSnapshotsOnce(): void {
  if (snapshotLoaded) return;
  snapshotLoaded = true;
  try {
    const file = snapshotFilePath();
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (raw && typeof raw === 'object') {
      const now = Date.now();
      for (const [k, v] of Object.entries(raw)) {
        const item = v as FallbackQuotePayload;
        if (item && item.latestPrice > 0 && item.fetchedAt) {
          const age = now - Date.parse(item.fetchedAt);
          if (Number.isFinite(age) && age < SNAPSHOT_MAX_AGE_MS) {
            snapshotMap.set(k, item);
          }
        }
      }
    }
  } catch {
  }
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSnapshotFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      const file = snapshotFilePath();
      const dir = path.dirname(file);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const entries = [...snapshotMap.entries()].slice(-SNAPSHOT_MAX_ITEMS);
      const obj = Object.fromEntries(entries);
      fs.writeFileSync(file, JSON.stringify(obj), 'utf-8');
    } catch {
    }
  }, 1500);
}

export function recordQuoteSnapshot(key: string, payload: Omit<FallbackQuotePayload, 'sourceLabel' | 'isFallback' | 'isStale'> & Partial<FallbackQuotePayload>): void {
  loadSnapshotsOnce();
  if (!payload || !(payload.latestPrice > 0)) return;
  const k = key.trim().toUpperCase();
  const normalized: FallbackQuotePayload = {
    ...(payload as FallbackQuotePayload),
    sourceLabel: payload.sourceLabel || formatSourceLabel(payload.source || 'yahoo-live'),
    isFallback: Boolean(payload.isFallback),
    isStale: false,
    fetchedAt: payload.fetchedAt || new Date().toISOString(),
  };
  snapshotMap.delete(k);
  snapshotMap.set(k, normalized);
  if (snapshotMap.size > SNAPSHOT_MAX_ITEMS) {
    const firstKey = snapshotMap.keys().next().value;
    if (firstKey) snapshotMap.delete(firstKey);
  }
  scheduleSnapshotFlush();
}

export function getLastKnownSnapshot(keys: string[]): FallbackQuotePayload | null {
  loadSnapshotsOnce();
  const now = Date.now();
  for (const rawKey of keys) {
    const k = rawKey.trim().toUpperCase();
    const hit = snapshotMap.get(k);
    if (hit && hit.latestPrice > 0) {
      const age = now - Date.parse(hit.fetchedAt);
      if (!Number.isFinite(age) || age < SNAPSHOT_MAX_AGE_MS) {
        return {
          ...hit,
          source: 'stale-cache',
          sourceLabel: `Cached (${formatSourceLabel(hit.source)})`,
          isFallback: true,
          isStale: true,
        };
      }
    }
  }
  return null;
}

let nseCookie = '';
let nseCookieAt = 0;

async function getNseCookie(): Promise<string> {
  if (nseCookie && Date.now() - nseCookieAt < 4 * 60 * 1000) return nseCookie;
  try {
    const res = await fetch('https://www.nseindia.com/', {
      signal: AbortSignal.timeout(4000),
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const rawCookies = (res.headers as any).getSetCookie?.() as string[] | undefined;
    const single = res.headers.get('set-cookie');
    const joined = rawCookies?.length
      ? rawCookies.map((c) => c.split(';')[0]).join('; ')
      : single
        ? single.split(',').map((c) => c.trim().split(';')[0]).join('; ')
        : '';
    if (joined) {
      nseCookie = joined;
      nseCookieAt = Date.now();
    }
  } catch {
  }
  return nseCookie;
}

function normalizeNseSymbol(raw: string): string {
  const bare = raw.trim().toUpperCase().replace(/\.(NS|BO)$/i, '').replace(/^\^/, '');
  const map: Record<string, string> = {
    NSEI: 'NIFTY 50',
    NIFTY: 'NIFTY 50',
    NIFTY50: 'NIFTY 50',
    NSEBANK: 'NIFTY BANK',
    BANKNIFTY: 'NIFTY BANK',
    CNXIT: 'NIFTY IT',
    INDIAVIX: 'INDIA VIX',
    TATAMOTORS: 'TMPV',
    ZOMATO: 'ETERNAL',
  };
  return map[bare] || bare;
}

export async function fetchNseOfficialQuote(
  rawSymbol: string,
  marketHint?: string,
  prevSnapshot?: FallbackQuotePayload | null
): Promise<FallbackQuotePayload | null> {
  if (marketHint === 'US') return null;
  const nseSym = normalizeNseSymbol(rawSymbol);
  const isIndex = ['NIFTY 50', 'NIFTY BANK', 'NIFTY IT', 'INDIA VIX', 'NIFTY FIN SERVICE', 'NIFTY MIDCAP 50'].includes(nseSym);

  try {
    const cookie = await getNseCookie();
    const headers: Record<string, string> = {
      'User-Agent': UA,
      Accept: 'application/json,text/plain,*/*',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: 'https://www.nseindia.com/',
    };
    if (cookie) headers.Cookie = cookie;

    const nowIso = new Date().toISOString();
    const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    if (isIndex) {
      const res = await fetch('https://www.nseindia.com/api/allIndices', {
        signal: AbortSignal.timeout(4500),
        headers,
      });
      if (!res.ok) return null;
      const json: any = await res.json().catch(() => null);
      const list: any[] = Array.isArray(json?.data) ? json.data : [];
      const hit = list.find((row) => String(row?.index || row?.indexSymbol || '').toUpperCase() === nseSym);
      const ltp = Number(hit?.last);
      if (!(ltp > 0)) return null;
      const prev = Number(hit?.previousClose) || ltp;
      const open = Number(hit?.open) || ltp;
      const high = Number(hit?.high) || ltp;
      const low = Number(hit?.low) || ltp;
      const change = Number((ltp - prev).toFixed(2));
      const changePct = prev > 0 ? Number(((change / prev) * 100).toFixed(2)) : 0;

      const baseBars = prevSnapshot?.bars?.length ? [...prevSnapshot.bars] : [];
      if (baseBars.length && baseBars[baseBars.length - 1].date === today) {
        baseBars[baseBars.length - 1] = { ...baseBars[baseBars.length - 1], close: ltp, high: Math.max(baseBars[baseBars.length - 1].high, high), low: Math.min(baseBars[baseBars.length - 1].low, low) };
      } else {
        baseBars.push({ date: today, open, high, low, close: ltp, volume: 0 });
      }

      const displaySym = nseSym === 'NIFTY 50' ? 'NIFTY' : nseSym === 'NIFTY BANK' ? 'BANKNIFTY' : nseSym;
      return {
        success: true,
        symbol: nseSym === 'NIFTY 50' ? '^NSEI' : nseSym === 'NIFTY BANK' ? '^NSEBANK' : `^${displaySym.replace(/\s+/g, '')}`,
        displaySymbol: displaySym,
        name: nseSym,
        companyName: nseSym,
        currency: 'INR',
        currencySymbol: '₹',
        market: 'NSE',
        latestPrice: Number(ltp.toFixed(2)),
        change,
        changePct,
        fiftyTwoWeekHigh: Number(hit?.yearHigh) || Math.max(...baseBars.map((b) => b.high), ltp),
        fiftyTwoWeekLow: Number(hit?.yearLow) || Math.min(...baseBars.map((b) => b.low), ltp),
        regularMarketDayHigh: high,
        regularMarketDayLow: low,
        regularMarketVolume: 0,
        bars: baseBars,
        info: getStockInfo(displaySym, 'NSE'),
        source: 'nse-official',
        sourceLabel: 'NSE India Official',
        isFallback: true,
        isStale: false,
        fetchedAt: nowIso,
      };
    }

    const res = await fetch(
      `https://www.nseindia.com/api/quote-equity?symbol=${encodeURIComponent(nseSym)}`,
      { signal: AbortSignal.timeout(4500), headers }
    );
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    const pInfo = json?.priceInfo;
    const ltp = Number(pInfo?.lastPrice ?? pInfo?.close);
    if (!(ltp > 0)) return null;

    const prev = Number(pInfo?.previousClose) || ltp;
    const open = Number(pInfo?.open) || ltp;
    const high = Number(pInfo?.intraDayHighLow?.max) || ltp;
    const low = Number(pInfo?.intraDayHighLow?.min) || ltp;
    const change = Number.isFinite(Number(pInfo?.change)) ? Number(Number(pInfo.change).toFixed(2)) : Number((ltp - prev).toFixed(2));
    const changePct = Number.isFinite(Number(pInfo?.pChange)) ? Number(Number(pInfo.pChange).toFixed(2)) : (prev > 0 ? Number(((change / prev) * 100).toFixed(2)) : 0);
    const volume = Number(json?.preOpenMarket?.totalTradedVolume) || 0;
    const companyName = String(json?.info?.companyName || nseSym);

    const baseBars = prevSnapshot?.bars?.length ? [...prevSnapshot.bars] : [];
    if (baseBars.length && baseBars[baseBars.length - 1].date === today) {
      baseBars[baseBars.length - 1] = {
        ...baseBars[baseBars.length - 1],
        close: Number(ltp.toFixed(2)),
        high: Math.max(baseBars[baseBars.length - 1].high, high),
        low: Math.min(baseBars[baseBars.length - 1].low, low),
      };
    } else {
      baseBars.push({ date: today, open, high, low, close: Number(ltp.toFixed(2)), volume });
    }

    const baseInfo = getStockInfo(nseSym, 'NSE');
    return {
      success: true,
      symbol: `${nseSym}.NS`,
      displaySymbol: nseSym,
      name: companyName,
      companyName,
      currency: 'INR',
      currencySymbol: '₹',
      market: 'NSE',
      latestPrice: Number(ltp.toFixed(2)),
      change,
      changePct,
      fiftyTwoWeekHigh: Number(pInfo?.weekHighLow?.max) || Math.max(...baseBars.map((b) => b.high), ltp),
      fiftyTwoWeekLow: Number(pInfo?.weekHighLow?.min) || Math.min(...baseBars.map((b) => b.low), ltp),
      regularMarketDayHigh: high,
      regularMarketDayLow: low,
      regularMarketVolume: volume,
      bars: baseBars,
      info: {
        ...baseInfo,
        longName: companyName,
        sector: json?.industryInfo?.sector || baseInfo.sector,
        industry: json?.industryInfo?.industry || baseInfo.industry,
      },
      source: 'nse-official',
      sourceLabel: 'NSE India Official',
      isFallback: true,
      isStale: false,
      fetchedAt: nowIso,
    };
  } catch {
    return null;
  }
}

function toStooqSymbol(rawSymbol: string, marketHint?: string): string | null {
  const clean = rawSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
  if (!clean) return null;
  const idxMap: Record<string, string> = {
    '^GSPC': '^SPX',
    GSPC: '^SPX',
    SPX: '^SPX',
    '^IXIC': '^NDQ',
    IXIC: '^NDQ',
    '^NDX': '^NDQ',
    NDX: '^NDQ',
    '^DJI': '^DJI',
    DJI: '^DJI',
    '^FTSE': '^UKX',
    FTSE: '^UKX',
    '^N225': '^NKX',
    N225: '^NKX',
    '^GDAXI': '^DAX',
    GDAXI: '^DAX',
    'GC=F': 'XAUUSD',
    GOLD: 'XAUUSD',
    'SI=F': 'XAGUSD',
    SILVER: 'XAGUSD',
  };
  if (idxMap[clean]) return idxMap[clean];
  if (marketHint === 'US' || (!rawSymbol.includes('.') && !rawSymbol.startsWith('^') && marketHint === 'US')) {
    return `${clean.toLowerCase()}.us`;
  }
  return null;
}

export async function fetchStooqQuote(
  rawSymbol: string,
  marketHint?: string
): Promise<FallbackQuotePayload | null> {
  const stooqSym = toStooqSymbol(rawSymbol, marketHint);
  if (!stooqSym) return null;

  try {
    const end = new Date();
    const start = new Date(end.getTime() - 370 * 86400 * 1000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
    const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(stooqSym)}&d1=${fmt(start)}&d2=${fmt(end)}&i=d`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': UA },
    });
    if (!res.ok) return null;
    const csv = await res.text();
    const lines = csv.trim().split(/\r?\n/);
    if (lines.length < 3 || !lines[0].toLowerCase().startsWith('date,')) return null;

    const bars: PriceBar[] = [];
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',');
      if (parts.length < 5) continue;
      const [date, oStr, hStr, lStr, cStr, vStr] = parts;
      const close = Number(cStr);
      if (!Number.isFinite(close) || close <= 0) continue;
      const open = Number.isFinite(Number(oStr)) ? Number(oStr) : close;
      const high = Number.isFinite(Number(hStr)) ? Number(hStr) : Math.max(open, close);
      const low = Number.isFinite(Number(lStr)) ? Number(lStr) : Math.min(open, close);
      const volume = Number.isFinite(Number(vStr)) ? Math.round(Number(vStr)) : 0;
      bars.push({
        date: date.trim(),
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume,
      });
    }
    if (!bars.length) return null;

    const last = bars[bars.length - 1];
    const prev = bars.length >= 2 ? bars[bars.length - 2] : last;
    const change = Number((last.close - prev.close).toFixed(2));
    const changePct = prev.close > 0 ? Number(((change / prev.close) * 100).toFixed(2)) : 0;
    const displaySym = rawSymbol.trim().toUpperCase().replace(/\.(US|NS|BO)$/i, '');

    return {
      success: true,
      symbol: displaySym,
      displaySymbol: displaySym,
      name: displaySym,
      companyName: displaySym,
      currency: 'USD',
      currencySymbol: '$',
      market: 'US',
      latestPrice: last.close,
      change,
      changePct,
      fiftyTwoWeekHigh: Math.max(...bars.map((b) => b.high)),
      fiftyTwoWeekLow: Math.min(...bars.map((b) => b.low)),
      regularMarketDayHigh: last.high,
      regularMarketDayLow: last.low,
      regularMarketVolume: last.volume,
      bars,
      info: getStockInfo(displaySym, 'US'),
      source: 'stooq-fallback',
      sourceLabel: 'Stooq Market Feed',
      isFallback: true,
      isStale: false,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function fetchAlphaVantageQuote(
  rawSymbol: string,
  marketHint?: string
): Promise<FallbackQuotePayload | null> {
  const apiKey = (process.env.ALPHA_VANTAGE_API_KEY || '').trim();
  if (!apiKey) return null;

  const clean = rawSymbol.trim().toUpperCase().replace(/^\^/, '');
  const avSymbol =
    marketHint === 'BSE'
      ? `${clean.replace(/\.(NS|BO)$/, '')}.BSE`
      : marketHint === 'NSE'
        ? `${clean.replace(/\.(NS|BO)$/, '')}.NS`
        : clean;

  try {
    const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(avSymbol)}&outputsize=compact&apikey=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    const series = json?.['Time Series (Daily)'];
    if (!series || typeof series !== 'object') return null;

    const bars: PriceBar[] = Object.entries(series)
      .map(([date, row]: [string, any]) => ({
        date,
        open: Number(Number(row['1. open']).toFixed(2)),
        high: Number(Number(row['2. high']).toFixed(2)),
        low: Number(Number(row['3. low']).toFixed(2)),
        close: Number(Number(row['4. close']).toFixed(2)),
        volume: Math.round(Number(row['5. volume']) || 0),
      }))
      .filter((b) => Number.isFinite(b.close) && b.close > 0)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (!bars.length) return null;
    const last = bars[bars.length - 1];
    const prev = bars.length >= 2 ? bars[bars.length - 2] : last;
    const change = Number((last.close - prev.close).toFixed(2));
    const changePct = prev.close > 0 ? Number(((change / prev.close) * 100).toFixed(2)) : 0;
    const isIndia = marketHint === 'NSE' || marketHint === 'BSE' || avSymbol.endsWith('.NS') || avSymbol.endsWith('.BSE');
    const displaySym = clean.replace(/\.(NS|BO)$/, '');

    return {
      success: true,
      symbol: clean,
      displaySymbol: displaySym,
      name: displaySym,
      companyName: displaySym,
      currency: isIndia ? 'INR' : 'USD',
      currencySymbol: isIndia ? '₹' : '$',
      market: isIndia ? (marketHint === 'BSE' ? 'BSE' : 'NSE') : 'US',
      latestPrice: last.close,
      change,
      changePct,
      fiftyTwoWeekHigh: Math.max(...bars.map((b) => b.high)),
      fiftyTwoWeekLow: Math.min(...bars.map((b) => b.low)),
      regularMarketDayHigh: last.high,
      regularMarketDayLow: last.low,
      regularMarketVolume: last.volume,
      bars,
      info: getStockInfo(displaySym, isIndia ? 'NSE' : 'US'),
      source: 'alphavantage-fallback',
      sourceLabel: 'Alpha Vantage Feed',
      isFallback: true,
      isStale: false,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function runSecondaryQuoteFallback(
  rawSymbol: string,
  resolvedTicker: string,
  marketHint?: string
): Promise<FallbackQuotePayload | null> {
  const snapshotKeys = [resolvedTicker, rawSymbol, `${rawSymbol.toUpperCase()}.NS`, `${rawSymbol.toUpperCase()}.BO`];
  const prevSnap = getLastKnownSnapshot(snapshotKeys);

  // 1. Official NSE India feed for Indian equities/indices
  const nse = await fetchNseOfficialQuote(rawSymbol, marketHint, prevSnap);
  if (nse && nse.bars.length > 0) {
    recordQuoteSnapshot(resolvedTicker, nse);
    return nse;
  }

  // 2. Stooq feed for US & global indices
  const stooq = await fetchStooqQuote(rawSymbol, marketHint);
  if (stooq && stooq.bars.length > 0) {
    recordQuoteSnapshot(resolvedTicker, stooq);
    return stooq;
  }

  // 3. Alpha Vantage if API key is configured
  const av = await fetchAlphaVantageQuote(rawSymbol, marketHint);
  if (av && av.bars.length > 0) {
    recordQuoteSnapshot(resolvedTicker, av);
    return av;
  }

  // 4. Last-known-good snapshot so the app never stalls if all live feeds temporarily block
  if (prevSnap && prevSnap.bars.length > 0) {
    return prevSnap;
  }

  return null;
}
