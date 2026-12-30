import {
  evaluateIpoAccuracy,
  type IPOAccuracyInput,
  type IPOAccuracyRow,
  type IPOAccuracySummary,
} from '../utils/ipoAccuracy.js';
import { getLiveIpos } from './ipo.js';

export interface IPOPostListingPoint {
  date: string;
  close: number;
  open?: number;
  high?: number;
  low?: number;
}

export interface IPOPostListingHistory {
  ok: boolean;
  listed: boolean;
  name: string;
  symbol?: string;
  displaySymbol?: string;
  exchange?: string;
  listingDate?: string;
  listingOpen?: number;
  listingClose?: number;
  listingOpenGainPct?: number | null;
  listingCloseGainPct?: number | null;
  currentPrice?: number;
  highSinceListing?: number;
  lowSinceListing?: number;
  issuePrice?: number | null;
  changeSinceListingPct?: number;
  changeSinceIssuePct?: number | null;
  points: IPOPostListingPoint[];
  reason?: string;
}

export interface IPOPostListingAccuracyPayload {
  ok: boolean;
  fetchedAt: string;
  totalListed: number;
  evaluatedCount: number;
  pendingCount: number;
  pendingNames: string[];
  records: IPOAccuracyInput[];
  rows: IPOAccuracyRow[];
  summary: IPOAccuracySummary;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const MONTH_INDEX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const GENERIC_COMPANY_TOKENS = new Set([
  'ltd', 'limited', 'india', 'indian', 'industries', 'industry', 'technologies', 'technology',
  'tech', 'solutions', 'solution', 'services', 'service', 'holdings', 'holding', 'enterprise',
  'enterprises', 'projects', 'project', 'infra', 'infratech', 'engineers', 'engineering',
  'group', 'corp', 'corporation', 'private', 'pvt', 'company', 'co', 'global', 'international',
  'products', 'systems', 'system', 'ipo', 'sme', 'and', 'the', 'of', 'for',
]);

const postListingCache = new Map<string, { at: number; data: IPOPostListingHistory }>();
const POST_LISTING_TTL_MS = 15 * 60_000;

function cleanIpoName(raw: string): string {
  return raw
    .replace(/\[email protected\][^\s]*/gi, '')
    .replace(/GMP\s*:.*$/i, '')
    .replace(/\b(NSE|BSE)\s+SME\b/gi, '')
    .replace(/\b(IPO|SME)\b/gi, '')
    .replace(/\s+[UOCL]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normName(n: string): string {
  return cleanIpoName(n)
    .toLowerCase()
    .replace(/\b(ltd|limited|ipo|sme|pvt|private|india|industries|technologies|technology|holdings|enterprise|enterprises)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function parseShortDate(label: string): Date | null {
  const m = label.match(/(\d{1,2})[-\s]([A-Za-z]{3})(?:[-\s](\d{2,4}))?/);
  if (!m) return null;
  const day = Number(m[1]);
  const mon = MONTH_INDEX[m[2].toLowerCase()];
  if (mon == null || !Number.isFinite(day) || day < 1 || day > 31) return null;
  const now = new Date();
  let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : now.getFullYear();
  if (!m[3]) {
    const diffMonths = mon - now.getMonth();
    if (diffMonths < -7) year += 1;
    else if (diffMonths > 7) year -= 1;
  }
  return new Date(Date.UTC(year, mon, day));
}

async function timedFetch(url: string, init: RequestInit = {}, ms = 5000): Promise<globalThis.Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, {
      ...init,
      signal: ctl.signal,
      headers: {
        'User-Agent': UA,
        'Accept': 'application/json',
        'Accept-Language': 'en-IN,en-US;q=0.9,en;q=0.8',
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(t);
  }
}

function significantTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !GENERIC_COMPANY_TOKENS.has(w));
}

function scoreNameMatch(ipoName: string, candidateName: string, candidateSym: string): number {
  const ipoTokens = significantTokens(ipoName);
  const candText = `${candidateName} ${candidateSym.replace(/\.(NS|BO)$/i, '')}`.toLowerCase();
  const candNorm = candText.replace(/[^a-z0-9]/g, '');
  const ipoNorm = ipoTokens.join('');

  if (!ipoTokens.length) return 0;
  if (ipoNorm.length >= 5 && candNorm.includes(ipoNorm)) return 1.0;

  let matched = 0;
  for (const tok of ipoTokens) {
    if (candText.includes(tok)) matched += 1;
  }
  const ratio = matched / ipoTokens.length;
  const firstMatch = candText.includes(ipoTokens[0]) || candNorm.includes(ipoTokens[0]);
  if (!firstMatch) return 0;
  return ratio;
}

async function resolveYahooIndianTicker(companyName: string): Promise<{ symbol: string; exchange: string } | null> {
  const cleaned = cleanIpoName(companyName);
  const queries = [cleaned];
  const sig = significantTokens(cleaned);
  if (sig.length >= 2 && sig.join(' ').toLowerCase() !== cleaned.toLowerCase()) {
    queries.push(sig.slice(0, 3).join(' '));
  }

  for (const q of queries) {
    try {
      const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`;
      const res = await timedFetch(url, { headers: { Accept: 'application/json' } }, 4500);
      if (!res.ok) continue;
      const json = await res.json();
      const quotes: any[] = json?.quotes || [];
      const indianEquities = quotes
        .filter((item) => {
          const sym = String(item.symbol || '').toUpperCase();
          return (sym.endsWith('.NS') || sym.endsWith('.BO')) && (item.quoteType === 'EQUITY' || !item.quoteType);
        })
        .map((item) => {
          const sym = String(item.symbol || '').toUpperCase();
          const label = String(item.longname || item.shortname || '');
          const score = scoreNameMatch(cleaned, label, sym);
          return {
            symbol: sym,
            exchange: sym.endsWith('.NS') ? 'NSE' : 'BSE',
            score,
          };
        })
        .filter((x) => x.score >= 0.5)
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return (a.exchange === 'NSE' ? -1 : 1) - (b.exchange === 'NSE' ? -1 : 1);
        });

      if (indianEquities.length > 0) {
        return { symbol: indianEquities[0].symbol, exchange: indianEquities[0].exchange };
      }
    } catch {
    }
  }
  return null;
}

export async function getIpoPostListingHistory(
  rawName: string,
  issuePrice?: number | null,
  listingDateHint?: string,
  force = false
): Promise<IPOPostListingHistory> {
  const name = cleanIpoName(rawName);
  const cacheKey = `${normName(name)}|${issuePrice || 0}|${listingDateHint || ''}`;
  const hit = !force ? postListingCache.get(cacheKey) : undefined;
  if (hit && Date.now() - hit.at < POST_LISTING_TTL_MS) {
    return hit.data;
  }

  const notListedPayload = (reason: string): IPOPostListingHistory => ({
    ok: true,
    listed: false,
    name,
    issuePrice: issuePrice ?? null,
    points: [],
    reason,
  });

  if (!name || name.length < 2) {
    return notListedPayload('Invalid IPO name');
  }

  try {
    const resolved = await resolveYahooIndianTicker(name);
    if (!resolved) {
      const data = notListedPayload('Not yet trading on NSE/BSE');
      postListingCache.set(cacheKey, { at: Date.now(), data });
      return data;
    }

    const chartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(resolved.symbol)}?range=1y&interval=1d`;
    const res = await timedFetch(chartUrl, { headers: { Accept: 'application/json' } }, 5000);
    if (!res.ok) {
      const data = notListedPayload('Exchange price history unavailable');
      postListingCache.set(cacheKey, { at: Date.now(), data });
      return data;
    }

    const json = await res.json();
    const chartRes = json?.chart?.result?.[0];
    const timestamps: number[] = chartRes?.timestamp || [];
    const quote = chartRes?.indicators?.quote?.[0] || {};
    const meta = chartRes?.meta || {};

    let points: IPOPostListingPoint[] = [];
    for (let idx = 0; idx < timestamps.length; idx++) {
      const c = quote.close?.[idx];
      if (c == null || !Number.isFinite(c) || c <= 0) continue;
      const o = Number.isFinite(quote.open?.[idx]) && quote.open[idx] > 0 ? quote.open[idx] : c;
      const h = Number.isFinite(quote.high?.[idx]) && quote.high[idx] > 0 ? quote.high[idx] : Math.max(o, c);
      const l = Number.isFinite(quote.low?.[idx]) && quote.low[idx] > 0 ? quote.low[idx] : Math.min(o, c);
      points.push({
        date: new Date(timestamps[idx] * 1000).toISOString().slice(0, 10),
        close: Number(c.toFixed(2)),
        open: Number(o.toFixed(2)),
        high: Number(h.toFixed(2)),
        low: Number(l.toFixed(2)),
      });
    }

    const dedup = new Map<string, IPOPostListingPoint>();
    for (const p of points) dedup.set(p.date, p);
    points = Array.from(dedup.values()).sort((a, b) => a.date.localeCompare(b.date));

    const firstTradeSec = Number(meta?.firstTradeDate);
    const nowSec = Math.floor(Date.now() / 1000);
    const hasRecentFirstTrade =
      Number.isFinite(firstTradeSec) &&
      firstTradeSec > 0 &&
      nowSec - firstTradeSec <= 400 * 86400;

    if (hasRecentFirstTrade) {
      const firstTradeIso = new Date(firstTradeSec * 1000).toISOString().slice(0, 10);
      const fromListing = points.filter((p) => p.date >= firstTradeIso);
      if (fromListing.length > 0) {
        points = fromListing;
      }
    } else if (points.length > 220) {
      const hintDate = listingDateHint ? parseShortDate(listingDateHint) : null;
      if (hintDate) {
        const hintIso = hintDate.toISOString().slice(0, 10);
        const filtered = points.filter((p) => p.date >= hintIso);
        const closeToIssue =
          issuePrice && issuePrice > 0 && filtered[0]
            ? filtered[0].close >= issuePrice * 0.35 && filtered[0].close <= issuePrice * 3.5
            : false;
        if (filtered.length > 0 && closeToIssue) {
          points = filtered;
        } else {
          const data = notListedPayload('Not yet listed on NSE/BSE');
          postListingCache.set(cacheKey, { at: Date.now(), data });
          return data;
        }
      } else {
        const data = notListedPayload('Not yet listed on NSE/BSE');
        postListingCache.set(cacheKey, { at: Date.now(), data });
        return data;
      }
    }

    if (points.length === 0) {
      const data = notListedPayload('Awaiting first exchange trading session');
      postListingCache.set(cacheKey, { at: Date.now(), data });
      return data;
    }

    const first = points[0];
    const last = points[points.length - 1];
    const listingOpen = first.open ?? first.close;
    const currentPrice =
      Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0
        ? Number(meta.regularMarketPrice.toFixed(2))
        : last.close;

    const highSinceListing = Number(Math.max(...points.map((p) => p.high ?? p.close), currentPrice).toFixed(2));
    const lowSinceListing = Number(Math.min(...points.map((p) => p.low ?? p.close), currentPrice).toFixed(2));
    const changeSinceListingPct =
      listingOpen > 0 ? Number((((currentPrice - listingOpen) / listingOpen) * 100).toFixed(2)) : 0;
    const changeSinceIssuePct =
      issuePrice && issuePrice > 0
        ? Number((((currentPrice - issuePrice) / issuePrice) * 100).toFixed(2))
        : null;

    const listingOpenGainPct =
      issuePrice && issuePrice > 0 && listingOpen > 0
        ? Number((((listingOpen - issuePrice) / issuePrice) * 100).toFixed(2))
        : null;
    const listingCloseGainPct =
      issuePrice && issuePrice > 0 && first.close > 0
        ? Number((((first.close - issuePrice) / issuePrice) * 100).toFixed(2))
        : null;

    const data: IPOPostListingHistory = {
      ok: true,
      listed: true,
      name,
      symbol: resolved.symbol,
      displaySymbol: resolved.symbol.replace(/\.(NS|BO)$/i, ''),
      exchange: resolved.exchange,
      listingDate: first.date,
      listingOpen: Number(listingOpen.toFixed(2)),
      listingClose: Number(first.close.toFixed(2)),
      listingOpenGainPct,
      listingCloseGainPct,
      currentPrice,
      highSinceListing,
      lowSinceListing,
      issuePrice: issuePrice ?? null,
      changeSinceListingPct,
      changeSinceIssuePct,
      points,
    };

    postListingCache.set(cacheKey, { at: Date.now(), data });
    return data;
  } catch (err: any) {
    return notListedPayload(err?.message || 'Unable to load post-listing performance');
  }
}

let accuracyCache: { at: number; data: IPOPostListingAccuracyPayload } | null = null;
const ACCURACY_TTL_MS = 10 * 60_000;

export async function getIpoPostListingAccuracy(force = false): Promise<IPOPostListingAccuracyPayload> {
  if (!force && accuracyCache && Date.now() - accuracyCache.at < ACCURACY_TTL_MS) {
    return accuracyCache.data;
  }

  const livePayload = await getLiveIpos(force);
  const allIpos: any[] = Array.isArray(livePayload?.ipos) ? livePayload.ipos : [];
  const listedCandidates = allIpos.filter(
    (x) => x && x.status === 'Listed' && Number(x.priceHigh) > 0
  );

  const records: IPOAccuracyInput[] = [];
  const pendingNames: string[] = [];
  const CONCURRENCY = 6;

  for (let i = 0; i < listedCandidates.length; i += CONCURRENCY) {
    const batch = listedCandidates.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async (ipo) => {
        const hist = await getIpoPostListingHistory(
          ipo.name,
          Number(ipo.priceHigh),
          ipo.listingDate,
          force
        );
        return { ipo, hist };
      })
    );

    for (const res of results) {
      if (res.status !== 'fulfilled') continue;
      const { ipo, hist } = res.value;
      const issuePrice = Number(ipo.priceHigh);
      const listingOpen = Number(hist.listingOpen || 0);
      const currentPrice = Number(hist.currentPrice || 0);

      // Guard against rare ticker-collision mismatches where open price is wildly unrelated to issue price
      const ratio = issuePrice > 0 ? listingOpen / issuePrice : 0;
      const looksValid =
        hist.listed &&
        Boolean(hist.symbol) &&
        Boolean(hist.listingDate) &&
        listingOpen > 0 &&
        currentPrice > 0 &&
        ratio >= 0.15 &&
        ratio <= 6;

      if (!looksValid) {
        pendingNames.push(String(ipo.name));
        continue;
      }

      records.push({
        name: String(ipo.name),
        slug: ipo.slug ? String(ipo.slug) : undefined,
        symbol: String(hist.symbol),
        displaySymbol: String(hist.displaySymbol || hist.symbol),
        exchange: String(hist.exchange || 'NSE'),
        category: ipo.category === 'SME' ? 'SME' : 'Mainboard',
        sector: ipo.sector ? String(ipo.sector) : undefined,
        listingDate: String(hist.listingDate),
        issuePrice,
        priceLow: ipo.priceLow != null ? Number(ipo.priceLow) : issuePrice,
        issueSizeCr: ipo.issueSizeCr != null ? Number(ipo.issueSizeCr) : null,
        lotSize: ipo.lotSize != null ? Number(ipo.lotSize) : null,
        hasAnchorBook: Boolean(ipo.hasAnchorBook),
        financialProfile: ipo.financialProfile,
        subscriptionX: ipo.subscriptionX != null ? Number(ipo.subscriptionX) : null,
        qibSubX: ipo.qibSubX != null ? Number(ipo.qibSubX) : null,
        niiSubX: ipo.niiSubX != null ? Number(ipo.niiSubX) : null,
        retailSubX: ipo.retailSubX != null ? Number(ipo.retailSubX) : null,
        listingOpen,
        listingClose: hist.listingClose ?? null,
        currentPrice,
        highSinceListing: hist.highSinceListing ?? null,
        lowSinceListing: hist.lowSinceListing ?? null,
        changeSinceListingPct: hist.changeSinceListingPct ?? null,
      });
    }
  }

  const evalRes = evaluateIpoAccuracy(records, undefined, 'listing_open');
  const payload: IPOPostListingAccuracyPayload = {
    ok: true,
    fetchedAt: new Date().toISOString(),
    totalListed: listedCandidates.length,
    evaluatedCount: evalRes.rows.length,
    pendingCount: pendingNames.length,
    pendingNames: pendingNames.slice(0, 12),
    records,
    rows: evalRes.rows,
    summary: evalRes.summary,
  };

  if (payload.evaluatedCount > 0) {
    accuracyCache = { at: Date.now(), data: payload };
  }
  return payload;
}
