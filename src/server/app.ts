import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { getStockInfo } from '../utils/marketData.js';
import angelMap from './angelMap.js';
import { registerSmartMoney } from './smartMoney.js';
import { fetchScreenerCompanySnapshot } from './indianFundamentals.js';
import { registerSocial } from './social.js';
import { registerAuth, isSameOriginRequest } from './auth.js';
import { registerCloudSync } from './cloudSync.js';
import { registerAlertsScheduler } from './alertsScheduler.js';
import { createRateLimiter, rateLimitByIp } from './rateLimit.js';
import { registerNewsSummary } from './newsSummary.js';
import { registerGlobalMarkets } from './globalMarkets.js';
import { getLiveIpos } from './ipo.js';
import { fetchNativeIpoDetail } from './ipoDetail.js';
import { getIpoPostListingAccuracy, getIpoPostListingHistory } from './ipoPostListing.js';
import { analyzeIpoCompanyDetails, predictIposBatchWithAI } from './ipoAiPredictor.js';
import {
  fetchCompanyBusinessProfile,
  streamPredictXChatResponse,
  summarizeActiveStockNews,
} from './aiChatbot.js';
import type { MarketType, StockInfo } from '../types/index.js';
import { debugLog } from './logger.js';
import {
  formatSourceLabel,
  recordQuoteSnapshot,
  runSecondaryQuoteFallback,
} from './marketFeedFallback.js';
import {
  initServerSentry,
  sentryExpressErrorMiddleware,
  sentryRequestMonitorMiddleware,
} from './sentry.js';
type AngelMod = typeof import('./angel.js');
let angelModPromise: Promise<AngelMod | null> | null = null;
function loadAngel(): Promise<AngelMod | null> {
  if (!angelModPromise) {
    angelModPromise = import('./angel.js').catch((e) => {
      console.error('[PredictX Server][Angel] module failed to load:', e?.message || e);
      return null;
    });
  }
  return angelModPromise;
}

initServerSentry();

const app = express();
app.set('trust proxy', 1);
app.use(sentryRequestMonitorMiddleware());

const isVercel = !!process.env.VERCEL;

function extractRawHeaders(headers: Headers): Record<string, string> {
  const headerObj: Record<string, string> = {};
  headers.forEach((value, key) => {
    headerObj[key] = value;
  });
  return headerObj;
}

function getParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] || '') : (value || '');
}

app.use((req: Request, _res: Response, next: NextFunction) => {
  const matchedPath = (req.headers['x-matched-path'] as string) || (req.headers['x-invoke-path'] as string);
  const pathParam = req.query?.__path as string | undefined;

  let targetPath = '';
  if (req.url === '/api' || req.url === '/' || req.url.startsWith('/api?') || req.url.startsWith('/?')) {
    if (matchedPath && matchedPath !== '/api' && matchedPath !== '/') {
      targetPath = matchedPath;
    } else if (pathParam) {
      targetPath = pathParam.startsWith('/') ? `/api${pathParam}` : `/api/${pathParam}`;
    }
  }

  if (targetPath) {
    const qIndex = req.url.indexOf('?');
    if (qIndex !== -1 && !targetPath.includes('?')) {
      const searchParams = new URLSearchParams(req.url.slice(qIndex + 1));
      searchParams.delete('__path');
      const searchStr = searchParams.toString();
      req.url = searchStr ? `${targetPath}?${searchStr}` : targetPath;
    } else {
      req.url = targetPath;
    }
    debugLog(`[PredictX Server][Router] Rewrote path for Vercel: -> ${req.url}`);
  }
  next();
});

const extraCorsOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);
const publicCors = cors((req, callback) => {
  const origin = String(req.headers.origin || '');
  const allowed = !origin || isSameOriginRequest(req as Request) || extraCorsOrigins.includes(origin);
  callback(null, { origin: allowed });
});
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api/auth') || req.path.startsWith('/auth')) {
    return next();
  }
  return publicCors(req, res, next);
});
const jsonBodyParser = express.json({ limit: '2mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
    return next();
  }
  return jsonBodyParser(req, res, next);
});

interface CacheEntry {
  data: any;
  timestamp: number;
}
const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60 * 1000;

function getCached(key: string, ttlMs: number = CACHE_TTL_MS) {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.timestamp < ttlMs) {
    return entry.data;
  }
  return null;
}

function setCache(key: string, data: any) {
  cache.set(key, { data, timestamp: Date.now() });
}

const TICKER_MAPPINGS: Record<string, { NSE?: string; BSE?: string; US?: string }> = {
  'TATAMOTORS': { NSE: 'TMPV.NS', BSE: 'TMPV.BO' },
  'TMPV': { NSE: 'TMPV.NS', BSE: 'TMPV.BO' },
  'ZOMATO': { NSE: 'ETERNAL.NS', BSE: 'ETERNAL.BO' },
  'ETERNAL': { NSE: 'ETERNAL.NS', BSE: 'ETERNAL.BO' },
  'NIFTY': { NSE: '^NSEI' },
  'NIFTY 50': { NSE: '^NSEI' },
  'NIFTY50': { NSE: '^NSEI' },
  'NSEI': { NSE: '^NSEI', BSE: '^NSEI', US: '^NSEI' },
  'SENSEX': { BSE: '^BSESN', NSE: '^BSESN' },
  'BSE SENSEX': { BSE: '^BSESN', NSE: '^BSESN' },
  'BSESN': { BSE: '^BSESN', NSE: '^BSESN', US: '^BSESN' },
  'BANKNIFTY': { NSE: '^NSEBANK' },
  'BANK NIFTY': { NSE: '^NSEBANK' },
  'NSEBANK': { NSE: '^NSEBANK', BSE: '^NSEBANK', US: '^NSEBANK' },
  'FINNIFTY': { NSE: 'NIFTY_FIN_SERVICE.NS' },
  'FIN NIFTY': { NSE: 'NIFTY_FIN_SERVICE.NS' },
  'NIFTY_FIN_SERVICE': { NSE: 'NIFTY_FIN_SERVICE.NS' },
  'MIDCPNIFTY': { NSE: '^NSEMDCP50' },
  'MIDCAP NIFTY': { NSE: '^NSEMDCP50' },
  'NIFTY IT': { NSE: '^CNXIT' },
  'CNXIT': { NSE: '^CNXIT', BSE: '^CNXIT' },
  'INDIAVIX': { NSE: '^INDIAVIX', BSE: '^INDIAVIX' },
  'INDIA VIX': { NSE: '^INDIAVIX', BSE: '^INDIAVIX' },
  'NSEMDCP50': { NSE: '^NSEMDCP50' },
  'GOLD': { US: 'GC=F', NSE: 'GC=F' },
  'SILVER': { US: 'SI=F', NSE: 'SI=F' },
  'CRUDEOIL': { US: 'CL=F', NSE: 'CL=F' },
  'BRENT': { US: 'BZ=F', NSE: 'BZ=F' },
  'NATURALGAS': { US: 'NG=F', NSE: 'NG=F' },
  'COPPER': { US: 'HG=F', NSE: 'HG=F' },
  'GSPC': { US: '^GSPC', NSE: '^GSPC' },
  'SPX': { US: '^GSPC', NSE: '^GSPC' },
  'IXIC': { US: '^IXIC', NSE: '^IXIC' },
  'DJI': { US: '^DJI', NSE: '^DJI' },
  'NDX': { US: '^NDX', NSE: '^NDX' },
  'RUT': { US: '^RUT', NSE: '^RUT' },
  'VIX': { US: '^VIX', NSE: '^VIX' },
  'FTSE': { US: '^FTSE', NSE: '^FTSE' },
  'N225': { US: '^N225', NSE: '^N225' },
  'HSI': { US: '^HSI', NSE: '^HSI' },
  'GDAXI': { US: '^GDAXI', NSE: '^GDAXI' },
};

const FRIENDLY_INDEX_DISPLAY: Record<string, string> = {
  '^NSEI': 'NIFTY',
  '^BSESN': 'SENSEX',
  '^NSEBANK': 'BANKNIFTY',
  '^CNXIT': 'NIFTY IT',
  '^INDIAVIX': 'INDIA VIX',
};

function toDisplaySymbol(sym: string): string {
  const upper = sym.trim().toUpperCase();
  if (FRIENDLY_INDEX_DISPLAY[upper]) return FRIENDLY_INDEX_DISPLAY[upper];
  if (upper.startsWith('^')) return upper;
  return upper.replace(/\.(NS|BO)$/, '');
}

function resolveInitialTicker(raw: string, marketHint?: string): string {
  const clean = raw.trim();
  const upper = clean.toUpperCase();

  const baseSymbol = upper.replace(/\.(NS|BO)$/, '').replace(/^\^/, '');

  if (TICKER_MAPPINGS[upper] || TICKER_MAPPINGS[baseSymbol]) {
    const map = TICKER_MAPPINGS[upper] || TICKER_MAPPINGS[baseSymbol];
    if (marketHint === 'BSE' && map.BSE) return map.BSE;
    if (marketHint === 'US' && map.US) return map.US;
    if (map.NSE) return map.NSE;
    if (map.BSE) return map.BSE;
    if (map.US) return map.US;
  }

  if (upper.includes('.') || upper.startsWith('^') || upper.includes('=')) return upper;

  if (marketHint === 'US') return upper;
  if (marketHint === 'BSE') return `${upper}.BO`;

  return `${upper}.NS`;
}

const apiRouter = express.Router();

const apiGlobalLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 180, prefix: 'api_global' });
const apiGlobalMiddleware = rateLimitByIp(apiGlobalLimiter, 'api');
apiRouter.use((req, res, next) => {
  if (req.path === '/health') return next();
  return apiGlobalMiddleware(req, res, next);
});

const aiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 40, prefix: 'ai' });
apiRouter.use(['/ai', '/ipo/ai-predict', '/ipo/company-details', '/news/summarize', '/news/translate', '/translate', '/portfolio/news-sentiment'], rateLimitByIp(aiLimiter, 'ai'));
const publicWriteLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 30, prefix: 'write' });
apiRouter.use(['/leaderboard/submit', '/digest/subscribe'], rateLimitByIp(publicWriteLimiter, 'write'));

apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    build: 'v4',
    environment: isVercel ? 'vercel' : 'local',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

apiRouter.get('/angel/status', async (_req: Request, res: Response) => {
  const a = await loadAngel();
  if (!a) return res.json({ ok: false, stage: 'module-load', error: 'Angel module failed to load, check Vercel function logs' });
  res.json(await a.angelStatus());
});

apiRouter.get('/stock/search', async (req: Request, res: Response) => {
  const q = (req.query.q as string || '').trim();
  debugLog(`[PredictX Server][Search] Incoming query="${q}" (env=${isVercel ? 'vercel' : 'local'})`);

  try {
    if (!q) {
      return res.json({ results: [] });
    }

    const cacheKey = `search_${q.toLowerCase()}`;
    const cached = getCached(cacheKey);
    if (cached) {
      debugLog(`[PredictX Server][Search] Cache hit for query="${q}"`);
      return res.json(cached);
    }

    try {
      const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`;
      debugLog(`[PredictX Server][Search Fetch] Calling Yahoo Search URL: ${url}`);

      const response = await fetch(url, {
        signal: AbortSignal.timeout(3000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept': '*/*',
        },
      });

      const rawHeaders = extractRawHeaders(response.headers);
      debugLog(`[PredictX Server][Search Fetch] Response status: ${response.status} ${response.statusText}`);
      debugLog(`[PredictX Server][Search Fetch] Raw Headers:`, JSON.stringify(rawHeaders, null, 2));

      if (response.ok) {
        const json = await response.json();
        const rawQuotes = json.quotes || [];

        const results = rawQuotes
          .filter((item: any) => item.quoteType === 'EQUITY' || item.quoteType === 'INDEX' || item.quoteType === 'ETF')
          .map((item: any) => {
            const sym = (item.symbol || '').toUpperCase();
            const isBSE = sym.endsWith('.BO') || sym.startsWith('^BSE');
            const isIndia = sym.endsWith('.NS') || isBSE || sym.startsWith('^NSE') || sym.startsWith('^CNX') || sym === '^INDIAVIX';
            const display = toDisplaySymbol(sym);
            return {
              symbol: sym,
              displaySymbol: display,
              name: item.shortname || item.longname || display,
              exchange: item.exchange || (isBSE ? 'BSE' : isIndia ? 'NSE' : 'US'),
              market: isBSE ? 'BSE' : isIndia ? 'NSE' : 'US',
              quoteType: item.quoteType,
            };
          });

        if (results.length > 0) {
          debugLog(`[PredictX Server][Search] Found ${results.length} live results from Yahoo Finance for "${q}"`);
          const resultPayload = { results };
          setCache(cacheKey, resultPayload);
          return res.json(resultPayload);
        }
      }
    } catch (err: any) {
      console.warn(`[PredictX Server][Search] External Yahoo search failed for "${q}":`, err.message);
    }

    const needle = q.trim().toUpperCase();
    const localResults: any[] = [];
    for (const ex of ['NSE', 'BSE'] as const) {
      for (const [sym, val] of Object.entries((angelMap as any)[ex] as Record<string, [string, string]>)) {
        if (localResults.length >= 10) break;
        if (sym.startsWith(needle) || (needle.length > 2 && String(val[1]).toUpperCase().includes(needle))) {
          localResults.push({
            symbol: `${sym}${ex === 'BSE' ? '.BO' : '.NS'}`, displaySymbol: sym, name: val[1],
            exchange: ex, market: ex, quoteType: 'EQUITY',
          });
        }
      }
    }

    const resultPayload = { results: localResults };
    setCache(cacheKey, resultPayload);
    res.json(resultPayload);
  } catch (err: any) {
    console.error(`[PredictX Server][Search] Unexpected search error for "${q}":`, err);
    res.json({ results: [] });
  }
});

let cachedYahooCookie: string | null = null;
let cachedYahooCrumb: string | null = null;
let yahooCrumbTimestamp = 0;

async function getYahooAuth(): Promise<{ cookie: string; crumb: string } | null> {
  if (cachedYahooCookie && cachedYahooCrumb && Date.now() - yahooCrumbTimestamp < 4 * 3600 * 1000) {
    return { cookie: cachedYahooCookie, crumb: cachedYahooCrumb };
  }
  try {
    const res1 = await fetch('https://fc.yahoo.com', {
      signal: AbortSignal.timeout(4000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      },
    });
    const cookie = res1.headers.get('set-cookie');
    if (!cookie) return null;

    const res2 = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
      signal: AbortSignal.timeout(4000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Cookie': cookie,
      },
    });
    const crumb = (await res2.text()).trim();
    if (crumb && crumb.length < 60 && !crumb.includes('<html') && !crumb.includes('{')) {
      cachedYahooCookie = cookie;
      cachedYahooCrumb = crumb;
      yahooCrumbTimestamp = Date.now();
      return { cookie, crumb };
    }
  } catch (err: any) {
    console.warn('[PredictX Server] Failed to acquire Yahoo crumb:', err.message);
  }
  return null;
}

async function fetchYahooCompanyInfo(ticker: string, cleanDisplay: string, marketHint?: string): Promise<StockInfo> {
  const norm = cleanDisplay.toUpperCase().replace(/\.NS|\.BO/, '').replace('^', '').trim();
  const resolvedSym = ticker.toUpperCase().replace(/\.(NS|BO)$/i, '').replace(/^\^/, '').trim();
  const determinedMarket: MarketType = (marketHint as MarketType) || (ticker.endsWith('.NS') || ticker.endsWith('.BO') || ticker.startsWith('^NSE') ? 'NSE' : (ticker.endsWith('.BO') || ticker.startsWith('^BSE') ? 'BSE' : 'US'));
  const isIndian = determinedMarket === 'NSE' || determinedMarket === 'BSE' || determinedMarket === 'INDEX';
  const isIndianEquity = (ticker.endsWith('.NS') || ticker.endsWith('.BO')) && !ticker.startsWith('^');
  const defaultInfo = getStockInfo(norm, determinedMarket);

  const screenerPromise = isIndianEquity
    ? fetchScreenerCompanySnapshot([resolvedSym, norm])
    : Promise.resolve(null);

  try {
    const [auth, screenerSnap] = await Promise.all([
      getYahooAuth().catch(() => null),
      screenerPromise,
    ]);

    const applyScreener = (base: StockInfo): StockInfo => {
      if (!screenerSnap) return base;
      const r = screenerSnap.ratios;
      const yoy = screenerSnap.latestQuarterYoY;
      return {
        ...base,
        trailingPE: r.stockPE !== null && r.stockPE > 0 ? Number(r.stockPE.toFixed(2)) : base.trailingPE,
        trailingEps: yoy?.ttmEps !== null && yoy?.ttmEps !== undefined ? yoy.ttmEps : base.trailingEps,
        marketCap: base.marketCap > 0 ? base.marketCap : r.marketCapCr !== null ? Math.round(r.marketCapCr * 1e7) : 0,
        dividendYield:
          r.dividendYieldPct !== null && r.dividendYieldPct > 0
            ? Number(r.dividendYieldPct.toFixed(2))
            : base.dividendYield,
        fiftyTwoWeekHigh: base.fiftyTwoWeekHigh > 0 ? base.fiftyTwoWeekHigh : r.high52 ?? 0,
        fiftyTwoWeekLow: base.fiftyTwoWeekLow > 0 ? base.fiftyTwoWeekLow : r.low52 ?? 0,
        ...(yoy?.revenueYoYPct !== null && yoy?.revenueYoYPct !== undefined ? { revenueYoYPct: yoy.revenueYoYPct } : {}),
        ...(yoy?.netProfitYoYPct !== null && yoy?.netProfitYoYPct !== undefined ? { netProfitYoYPct: yoy.netProfitYoYPct } : {}),
        ...(r.roePct !== null ? { roePct: r.roePct } : {}),
        ...(r.rocePct !== null ? { rocePct: r.rocePct } : {}),
        ...(r.bookValue !== null ? { bookValue: r.bookValue } : {}),
        ...(r.faceValue !== null ? { faceValue: r.faceValue } : {}),
        ...(yoy?.period ? { latestQuarterLabel: yoy.period } : {}),
        financialsSource: screenerSnap.isConsolidated
          ? 'NSE Audited Consolidated (Screener) + Yahoo Live'
          : 'NSE Audited Standalone (Screener) + Yahoo Live',
      };
    };

    if (auth) {
      const sumUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?crumb=${encodeURIComponent(auth.crumb)}&modules=summaryProfile,assetProfile,defaultKeyStatistics,summaryDetail,financialData,price`;
      const res = await fetch(sumUrl, {
        signal: AbortSignal.timeout(5000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Cookie': auth.cookie,
        },
      });

      if (res.ok) {
        const json = await res.json();
        const r = json?.quoteSummary?.result?.[0];
        if (r) {
          const profile = r.summaryProfile || r.assetProfile || {};
          const stats = r.defaultKeyStatistics || {};
          const detail = r.summaryDetail || {};
          const fin = r.financialData || {};
          const priceObj = r.price || {};

          const longName = priceObj.longName || priceObj.shortName || profile.longName || defaultInfo.longName;
          const sector = profile.sector || defaultInfo.sector;
          const industry = profile.industry || defaultInfo.industry;
          const country = profile.country || defaultInfo.country;
          const website = profile.website || defaultInfo.website;
          const summary = profile.longBusinessSummary || defaultInfo.longBusinessSummary;
          const ceo = profile.companyOfficers?.[0]?.name || r.assetProfile?.companyOfficers?.[0]?.name || 'Executive Management';

          const trailingPE = detail.trailingPE?.raw ?? (fin.trailingPE?.raw ?? null);
          const forwardPE = detail.forwardPE?.raw ?? (stats.forwardPE?.raw ?? null);
          const trailingEps = stats.trailingEps?.raw ?? (detail.trailingEps?.raw ?? null);
          const marketCap = detail.marketCap?.raw ?? (priceObj.marketCap?.raw ?? null);

          let dividendYield = 0;
          if (detail.dividendYield?.raw != null) {
            dividendYield = Number((detail.dividendYield.raw * 100).toFixed(2));
          } else if (detail.trailingAnnualDividendYield?.raw != null) {
            dividendYield = Number((detail.trailingAnnualDividendYield.raw * 100).toFixed(2));
          }

          const fiftyTwoWeekHigh = detail.fiftyTwoWeekHigh?.raw ?? (fin.fiftyTwoWeekHigh?.raw ?? null);
          const fiftyTwoWeekLow = detail.fiftyTwoWeekLow?.raw ?? (fin.fiftyTwoWeekLow?.raw ?? null);
          const beta = stats.beta?.raw ?? 1.0;

          const baseInfo: StockInfo = {
            symbol: ticker,
            displaySymbol: norm,
            longName,
            market: determinedMarket,
            currency: isIndian ? 'INR' : 'USD',
            currencySymbol: isIndian ? '₹' : '$',
            sector,
            industry,
            country,
            website,
            longBusinessSummary: summary,
            ceo,
            trailingPE: trailingPE != null ? Number(trailingPE.toFixed(2)) : 0,
            forwardPE: forwardPE != null ? Number(forwardPE.toFixed(2)) : 0,
            trailingEps: trailingEps != null ? Number(trailingEps.toFixed(2)) : 0,
            marketCap: marketCap != null ? marketCap : 0,
            dividendYield,
            fiftyTwoWeekHigh: fiftyTwoWeekHigh != null ? Number(fiftyTwoWeekHigh.toFixed(2)) : 0,
            fiftyTwoWeekLow: fiftyTwoWeekLow != null ? Number(fiftyTwoWeekLow.toFixed(2)) : 0,
            beta: beta != null ? Number(beta.toFixed(3)) : 1.0,
            ...(fin.revenueGrowth?.raw != null
              ? { revenueYoYPct: Number((fin.revenueGrowth.raw * 100).toFixed(2)) }
              : {}),
            ...(fin.earningsGrowth?.raw != null
              ? { netProfitYoYPct: Number((fin.earningsGrowth.raw * 100).toFixed(2)) }
              : {}),
            ...(fin.returnOnEquity?.raw != null
              ? { roePct: Number((fin.returnOnEquity.raw * 100).toFixed(2)) }
              : {}),
          };
          return applyScreener(baseInfo);
        }
      }
    }

    return applyScreener(defaultInfo);
  } catch (err: any) {
    console.warn(`[PredictX Server][fetchYahooCompanyInfo] Failed to fetch quoteSummary for ${ticker}:`, err.message);
  }

  return defaultInfo;
}

apiRouter.get('/stock/info/:symbol', async (req: Request, res: Response) => {
  const rawSymbol = getParam(req.params.symbol);
  const marketHint = (req.query.market as string) || '';
  if (!rawSymbol) return res.status(400).json({ error: 'Symbol required' });

  const ticker = resolveInitialTicker(rawSymbol, marketHint);
  const cleanDisplay = rawSymbol.toUpperCase().replace(/\.NS|\.BO/, '').replace('^', '').trim();
  const cacheKey = `stock_info_v4_${ticker.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return res.json(cached);

  const info = await fetchYahooCompanyInfo(ticker, cleanDisplay, marketHint);
  setCache(cacheKey, info);
  res.json(info);
});

apiRouter.get('/stock/quote/:symbol', async (req: Request, res: Response) => {
  const startTime = Date.now();
  const rawSymbol = getParam(req.params.symbol);
  const marketHint = (req.query.market as string) || '';

  debugLog(`\n======================================================`);
  debugLog(`[PredictX Server][Quote] Incoming request:`);
  debugLog(`  Raw Symbol: "${rawSymbol}"`);
  debugLog(`  Market Hint: "${marketHint}"`);
  debugLog(`  Environment: ${isVercel ? 'VERCEL SERVERLESS' : 'LOCAL ENVIRONMENT'}`);
  debugLog(`  Path: ${req.originalUrl || req.url}`);
  debugLog(`======================================================`);

  try {
    if (!rawSymbol) {
      return res.status(400).json({ error: 'Symbol parameter is required' });
    }

    const forceRefresh = req.query.force === '1';
    let ticker = resolveInitialTicker(rawSymbol, marketHint);
    const cacheKey = `quote_v2_${ticker.toLowerCase()}`;
    const cached = !forceRefresh ? getCached(cacheKey) : null;
    if (cached) {
      debugLog(`[PredictX Server][Quote] Serving from cache: ${ticker} -> ${cached.latestPrice}`);
      return res.json({
        ...cached,
        cached: true,
        source: cached.source || 'yahoo-live',
        sourceLabel: cached.sourceLabel || formatSourceLabel(cached.source || 'yahoo-live'),
      });
    }

    const fetchSingleChart = async (t: string, range: string = '1y', timeoutMs: number = 3000) => {
      for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
        const url = `https://${host}/v8/finance/chart/${encodeURIComponent(t)}?range=${range}&interval=1d`;
        const tStart = Date.now();

        debugLog(`------------------------------------------------------`);
        debugLog(`[PredictX Server][Yahoo API Call] Initiating request:`);
        debugLog(`  Target Ticker: "${t}"`);
        debugLog(`  Exact URL: ${url}`);
        debugLog(`  Range: ${range}`);
        debugLog(`  Timeout: ${timeoutMs}ms`);
        debugLog(`  Platform: ${isVercel ? 'Vercel Serverless Function' : 'Local Node Process'}`);
        debugLog(`------------------------------------------------------`);

        try {
          const response = await fetch(url, {
            signal: AbortSignal.timeout(timeoutMs),
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
              'Accept': '*/*',
              'Accept-Language': 'en-US,en;q=0.9',
            },
          });
          const duration = Date.now() - tStart;
          const rawHeaders = extractRawHeaders(response.headers);

          debugLog(`[PredictX Server][Yahoo API Response] Response received:`);
          debugLog(`  Exact URL Called: ${url}`);
          debugLog(`  HTTP Status Code: ${response.status} (${response.statusText || 'OK'})`);
          debugLog(`  Latency: ${duration}ms`);
          debugLog(`  Raw Response Headers:`, JSON.stringify(rawHeaders, null, 2));

          if (!response.ok) {
            const bodySnippet = await response.text().catch(() => '');
            const isDelistedOrNotFound = response.status === 404 || bodySnippet.includes('delisted') || bodySnippet.includes('Not Found');
            if (isDelistedOrNotFound) {
              debugLog(`[PredictX Server][Yahoo API Notice] Symbol not found or delisted (${response.status}): ${url}`);
              return null;
            }
            console.warn(`[PredictX Server][Yahoo API Warning] HTTP ${response.status} ${response.statusText} for ${url} (Snippet: ${bodySnippet.slice(0, 150)})`);
            continue;
          }

          const data = await response.json();
          const chartObj = data?.chart;
          const resultItem = chartObj?.result?.[0];
          const errorItem = chartObj?.error;

          if (errorItem) {
            debugLog(`[PredictX Server][Yahoo API Notice] Chart returned error structure:`, JSON.stringify(errorItem));
          }

          if (resultItem && resultItem.timestamp && resultItem.timestamp.length > 0) {
            debugLog(`  Meta Object:`, {
              currency: resultItem.meta?.currency,
              symbol: resultItem.meta?.symbol,
              exchangeName: resultItem.meta?.exchangeName,
              regularMarketPrice: resultItem.meta?.regularMarketPrice,
              fiftyTwoWeekHigh: resultItem.meta?.fiftyTwoWeekHigh,
              fiftyTwoWeekLow: resultItem.meta?.fiftyTwoWeekLow,
              barsCount: resultItem.timestamp.length,
            });
            return resultItem;
          }
          console.warn(`[PredictX Server][Yahoo API] Empty timestamp array or missing result structure:`, JSON.stringify(chartObj || data).slice(0, 300));
        } catch (err: any) {
          console.warn(`[PredictX Server][Yahoo API Exception] Network/Timeout error on ${url}:`);
          console.warn(`  Error Name: ${err.name}`);
          console.warn(`  Error Message: ${err.message}`);
          console.warn(`  Elapsed Time: ${Date.now() - tStart}ms`);
        }
      }
      return null;
    };

    const angel = await loadAngel();
    if (angel && angel.angelConfigured()) {
      const { fetchAngelBars, fetchAngelQuote, resolveInstrument } = angel;
      const inst = resolveInstrument(rawSymbol, marketHint);
      if (inst) {
        try {
          const [q, barsRes] = await Promise.all([
            fetchAngelQuote(inst),
            fetchAngelBars(inst, 380).catch((e: any) => {
              console.warn(`[PredictX Server][Angel] candles failed for ${inst.symbol}: ${e.message}`);
              return [] as any[];
            }),
          ]);
          let bars: any[] = barsRes;
          let barsSource = 'angel';
          if (bars.length < 2) {
            const y = await fetchSingleChart(ticker, '1y', 3000);
            const ts: number[] = y?.timestamp || [];
            const yq = y?.indicators?.quote?.[0] || {};
            bars = ts.map((t, i) => ({
              date: new Date(t * 1000).toISOString().split('T')[0],
              open: Number((yq.open?.[i] ?? yq.close?.[i])?.toFixed?.(2)),
              high: Number((yq.high?.[i] ?? yq.close?.[i])?.toFixed?.(2)),
              low: Number((yq.low?.[i] ?? yq.close?.[i])?.toFixed?.(2)),
              close: Number(yq.close?.[i]?.toFixed?.(2)),
              volume: Math.round(yq.volume?.[i] ?? 0),
            })).filter((b) => Number.isFinite(b.close));
            barsSource = bars.length ? 'yahoo' : 'none';
          }
          const ltp = Number(q.ltp);
          const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0];
          if (bars.length === 0) {
            bars = [{ date: today, open: Number(q.open) || ltp, high: Number(q.high) || ltp, low: Number(q.low) || ltp, close: ltp, volume: Number(q.tradeVolume) || 0 }];
          } else if (bars[bars.length - 1].date === today) {
            bars[bars.length - 1].close = ltp;
          } else {
            bars.push({ date: today, open: Number(q.open) || ltp, high: Number(q.high) || ltp, low: Number(q.low) || ltp, close: ltp, volume: Number(q.tradeVolume) || 0 });
          }
          const prevClose = Number(q.close) || 0;
          const change = Number.isFinite(Number(q.netChange)) ? Number(Number(q.netChange).toFixed(2)) : Number((ltp - prevClose).toFixed(2));
          const changePct = Number.isFinite(Number(q.percentChange)) ? Number(Number(q.percentChange).toFixed(2)) : (prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : 0);
          const base = getStockInfo(inst.symbol, inst.exchange as MarketType);
          const angelPayload = {
            success: true as const,
            symbol: `${inst.symbol}${inst.exchange === 'BSE' ? '.BO' : '.NS'}`,
            displaySymbol: inst.symbol,
            name: base?.longName && base.longName !== inst.symbol ? base.longName : inst.name,
            currency: 'INR',
            currencySymbol: '₹',
            market: inst.exchange as MarketType,
            latestPrice: Number(ltp.toFixed(2)),
            change,
            changePct,
            fiftyTwoWeekHigh: Number(q['52WeekHigh']) || Math.max(...bars.map((b) => b.high)),
            fiftyTwoWeekLow: Number(q['52WeekLow']) || Math.min(...bars.map((b) => b.low)),
            regularMarketDayHigh: Number(q.high) || ltp,
            regularMarketDayLow: Number(q.low) || ltp,
            regularMarketVolume: Number(q.tradeVolume) || 0,
            bars,
            source: 'angel-live',
            sourceLabel: 'Angel One SmartAPI',
            isFallback: false,
            isStale: false,
            barsSource,
            environment: isVercel ? 'vercel' : 'local',
            fetchedAt: new Date().toISOString(),
          };
          setCache(cacheKey, angelPayload);
          recordQuoteSnapshot(ticker, angelPayload);
          recordQuoteSnapshot(inst.symbol, angelPayload);
          return res.json(angelPayload);
        } catch (e: any) {
          console.warn(`[PredictX Server][Angel] failed for "${rawSymbol}", falling back to Yahoo: ${e.message}`);
        }
      }
    }

    let chartResult = await fetchSingleChart(ticker, '1y', 3000);

    if (!chartResult && (ticker.endsWith('.NS') || ticker.endsWith('.BO'))) {
      const bare = ticker.replace(/\.(NS|BO)$/, '');
      const altTickers = [`^${bare}`, ticker.endsWith('.NS') ? `${bare}.BO` : `${bare}.NS`, bare];
      for (const alt of altTickers) {
        chartResult = await fetchSingleChart(alt, '1y', 2500);
        if (chartResult) {
          ticker = alt;
          break;
        }
      }
    }

    if (!chartResult) {
      debugLog(`[PredictX Server][Quote] Retrying ticker "${ticker}" with range=6mo...`);
      chartResult = await fetchSingleChart(ticker, '6mo', 2500);
    }

    if (!chartResult) {
      debugLog(`[PredictX Server][Quote] Retrying ticker "${ticker}" with range=1mo...`);
      chartResult = await fetchSingleChart(ticker, '1mo', 2000);
    }

    if (!chartResult) {
      const secondary = await runSecondaryQuoteFallback(rawSymbol, ticker, marketHint);
      if (secondary) {
        const fallbackPayload = {
          ...secondary,
          environment: isVercel ? 'vercel' : 'local',
        };
        if (!secondary.isStale) {
          setCache(cacheKey, fallbackPayload);
        }
        return res.json(fallbackPayload);
      }
      console.warn(`[PredictX Server][Quote] No live data from Angel One, Yahoo, or secondary feeds for "${rawSymbol}"`);
      return res.status(502).json({ success: false, error: `No live data found for "${rawSymbol}" (all market feeds returned nothing).` });
    }

    const meta = chartResult.meta || {};
    const timestamps: number[] = chartResult.timestamp || [];
    const quote = chartResult.indicators?.quote?.[0] || {};

    const bars: Array<{
      date: string;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }> = [];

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

    const lastBar = bars[bars.length - 1];
    const tz = typeof meta.exchangeTimezoneName === 'string' && meta.exchangeTimezoneName ? meta.exchangeTimezoneName : 'UTC';
    const toExDate = (epochSec: number) => {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(epochSec * 1000));
      } catch {
        return new Date(epochSec * 1000).toISOString().slice(0, 10);
      }
    };

    let prevBar = bars.length >= 2 ? bars[bars.length - 2] : lastBar;
    if (bars.length >= 2) {
      const refTs = Number(meta.regularMarketTime) || timestamps[timestamps.length - 1] || 0;
      const latestDay = refTs > 0 ? toExDate(refTs) : lastBar?.date;
      if (latestDay) {
        for (let i = bars.length - 1; i >= 0; i--) {
          if (bars[i].date < latestDay) {
            prevBar = bars[i];
            break;
          }
        }
      }
    }

    const latestPrice = meta.regularMarketPrice !== undefined && meta.regularMarketPrice !== null
      ? Number(meta.regularMarketPrice.toFixed(2))
      : (lastBar ? lastBar.close : 0);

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
    } else if (meta.fulldayChange !== undefined && meta.fulldayChange !== null && !isNaN(meta.fulldayChange)) {
      change = Number(Number(meta.fulldayChange).toFixed(2));
      const inferredPrev = latestPrice - change;
      changePct = inferredPrev > 0 ? Number(((change / inferredPrev) * 100).toFixed(2)) : 0;
    } else if (meta.regularMarketChange !== undefined && meta.regularMarketChange !== null && !isNaN(meta.regularMarketChange)) {
      change = Number(Number(meta.regularMarketChange).toFixed(2));
      const inferredPrev = latestPrice - change;
      changePct = inferredPrev > 0 ? Number(((change / inferredPrev) * 100).toFixed(2)) : 0;
    } else if (meta.regularMarketChangePercent !== undefined && meta.regularMarketChangePercent !== null && !isNaN(meta.regularMarketChangePercent)) {
      changePct = Number(Number(meta.regularMarketChangePercent).toFixed(2));
      const inferredPrev = latestPrice / (1 + changePct / 100);
      change = Number((latestPrice - inferredPrev).toFixed(2));
    }

    const currency = meta.currency || (ticker.endsWith('.NS') || ticker.endsWith('.BO') || ticker.startsWith('^NSE') || ticker.startsWith('^BSE') || ticker.startsWith('^CNX') || ticker === '^INDIAVIX' ? 'INR' : 'USD');
    const currencySymbol = currency === 'INR' ? '₹' : (currency === 'USD' ? '$' : '₹');
    const market = ticker.endsWith('.BO') || ticker.startsWith('^BSE')
      ? 'BSE'
      : (ticker.endsWith('.NS') || ticker.startsWith('^NSE') || ticker.startsWith('^CNX') || ticker === '^INDIAVIX')
        ? 'NSE'
        : 'US';

    const cleanDisplay = toDisplaySymbol(ticker);
    const companyInfo = await fetchYahooCompanyInfo(ticker, cleanDisplay, market);
    const companyName = companyInfo.longName || meta.shortName || meta.longName || cleanDisplay;

    const payload = {
      success: true as const,
      symbol: ticker,
      displaySymbol: cleanDisplay,
      name: companyName,
      companyName,
      currency,
      currencySymbol,
      market: market as MarketType,
      latestPrice,
      change,
      changePct,
      fiftyTwoWeekHigh: companyInfo.fiftyTwoWeekHigh || meta.fiftyTwoWeekHigh || (lastBar ? Number((lastBar.high * 1.15).toFixed(2)) : latestPrice),
      fiftyTwoWeekLow: companyInfo.fiftyTwoWeekLow || meta.fiftyTwoWeekLow || (lastBar ? Number((lastBar.low * 0.85).toFixed(2)) : latestPrice),
      regularMarketDayHigh: meta.regularMarketDayHigh ?? (lastBar ? lastBar.high : latestPrice),
      regularMarketDayLow: meta.regularMarketDayLow ?? (lastBar ? lastBar.low : latestPrice),
      regularMarketVolume: meta.regularMarketVolume ?? (lastBar ? lastBar.volume : 0),
      bars,
      info: companyInfo,
      source: 'yahoo-live',
      sourceLabel: 'Yahoo Finance',
      isFallback: false,
      isStale: false,
      environment: isVercel ? 'vercel' : 'local',
      fetchedAt: new Date().toISOString(),
    };

    setCache(cacheKey, payload);
    recordQuoteSnapshot(ticker, payload);
    recordQuoteSnapshot(cleanDisplay, payload);

    debugLog(`[PredictX Server][Quote] SUCCESS: Returning LIVE quote for ${payload.displaySymbol}: ${payload.currencySymbol}${payload.latestPrice} (source=${payload.source}, latency=${Date.now() - startTime}ms)`);
    res.json(payload);
  } catch (err: any) {
    console.error(`[PredictX Server][Quote] Critical exception:`, err);
    res.status(502).json({ success: false, error: err.message || 'Live quote failed' });
  }
});

const candleCache = new Map<string, { data: any; expiresAt: number }>();

app.get('/api/stock/candles/:symbol', async (req: Request, res: Response) => {
  const rawSymbol = String(req.params.symbol || '').trim();
  const marketHint = String(req.query.market || '').trim();
  const requestedInterval = String(req.query.interval || '5m').trim();
  const validIntervals = ['1m', '3m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'] as const;
  type ValidInterval = (typeof validIntervals)[number];
  const interval: ValidInterval = (validIntervals as readonly string[]).includes(requestedInterval)
    ? (requestedInterval as ValidInterval)
    : '5m';

  if (!rawSymbol) {
    return res.status(400).json({ success: false, error: 'Symbol is required', candles: [] });
  }

  const cacheKey = `${rawSymbol.toUpperCase()}|${marketHint.toUpperCase()}|${interval}`;
  const hit = candleCache.get(cacheKey);
  if (hit && Date.now() < hit.expiresAt) {
    return res.json({ ...hit.data, cached: true });
  }

  const ttlMs = ['1m', '3m', '5m'].includes(interval)
    ? 15_000
    : ['15m', '30m', '1h'].includes(interval)
      ? 45_000
      : 180_000;

  try {
    const angel = await loadAngel();
    if (angel && angel.angelConfigured()) {
      const inst = angel.resolveInstrument(rawSymbol, marketHint);
      if (inst) {
        try {
          const candles = await angel.fetchAngelCandles(inst, interval);
          if (candles.length > 0) {
            const payload = {
              success: true,
              symbol: inst.symbol,
              exchange: inst.exchange,
              interval,
              source: 'Angel One SmartAPI',
              candles,
              fetchedAt: new Date().toISOString(),
            };
            candleCache.set(cacheKey, { data: payload, expiresAt: Date.now() + ttlMs });
            return res.json(payload);
          }
        } catch (e: any) {
          console.warn(`[PredictX Server][Candles] Angel failed for ${rawSymbol} (${interval}): ${e.message}`);
        }
      }
    }

    const yahooMap: Record<ValidInterval, { yInterval: string; yRange: string; groupMin?: number }> = {
      '1m': { yInterval: '1m', yRange: '5d' },
      '3m': { yInterval: '1m', yRange: '5d', groupMin: 3 },
      '5m': { yInterval: '5m', yRange: '1mo' },
      '15m': { yInterval: '15m', yRange: '1mo' },
      '30m': { yInterval: '30m', yRange: '1mo' },
      '1h': { yInterval: '60m', yRange: '6mo' },
      '1d': { yInterval: '1d', yRange: '2y' },
      '1w': { yInterval: '1wk', yRange: '5y' },
      '1M': { yInterval: '1mo', yRange: 'max' },
    };

    const yCfg = yahooMap[interval];
    const ticker = resolveInitialTicker(rawSymbol, marketHint);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${yCfg.yRange}&interval=${yCfg.yInterval}`;

    const yRes = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: '*/*',
      },
    });

    if (!yRes.ok) {
      return res.status(502).json({
        success: false,
        symbol: rawSymbol,
        interval,
        candles: [],
        error: `Candle feed returned HTTP ${yRes.status}`,
      });
    }

    const yJson = await yRes.json();
    const resultItem = yJson?.chart?.result?.[0];
    const timestamps: number[] = resultItem?.timestamp || [];
    const quote = resultItem?.indicators?.quote?.[0] || {};

    const rawMap = new Map<
      number,
      { time: number; date: string; open: number; high: number; low: number; close: number; volume: number }
    >();

    for (let i = 0; i < timestamps.length; i++) {
      const c = quote.close?.[i];
      if (c === null || c === undefined || !Number.isFinite(c) || c <= 0) continue;
      const o = Number.isFinite(quote.open?.[i]) && quote.open[i] > 0 ? quote.open[i] : c;
      const h = Number.isFinite(quote.high?.[i]) && quote.high[i] > 0 ? Math.max(quote.high[i], o, c) : Math.max(o, c);
      const l = Number.isFinite(quote.low?.[i]) && quote.low[i] > 0 ? Math.min(quote.low[i], o, c) : Math.min(o, c);
      const v = Number.isFinite(quote.volume?.[i]) ? Math.round(quote.volume[i]) : 0;
      const sec = Math.floor(timestamps[i]);

      rawMap.set(sec, {
        time: sec,
        date: new Date(sec * 1000).toISOString(),
        open: Number(o.toFixed(2)),
        high: Number(h.toFixed(2)),
        low: Number(l.toFixed(2)),
        close: Number(c.toFixed(2)),
        volume: v,
      });
    }

    let candles = Array.from(rawMap.values()).sort((a, b) => a.time - b.time);

    if (yCfg.groupMin && candles.length > 0) {
      const stepSec = yCfg.groupMin * 60;
      const grouped = new Map<number, (typeof candles)[number]>();
      for (const bar of candles) {
        const bucket = Math.floor(bar.time / stepSec) * stepSec;
        const ex = grouped.get(bucket);
        if (!ex) {
          grouped.set(bucket, { ...bar, time: bucket, date: new Date(bucket * 1000).toISOString() });
        } else {
          ex.high = Math.max(ex.high, bar.high);
          ex.low = Math.min(ex.low, bar.low);
          ex.close = bar.close;
          ex.volume += bar.volume;
        }
      }
      candles = Array.from(grouped.values()).sort((a, b) => a.time - b.time);
    }

    const payload = {
      success: candles.length > 0,
      symbol: rawSymbol.toUpperCase(),
      exchange: resultItem?.meta?.exchangeName || (marketHint || 'NSE'),
      interval,
      source: 'Yahoo Finance',
      candles,
      fetchedAt: new Date().toISOString(),
    };

    if (candles.length > 0) {
      candleCache.set(cacheKey, { data: payload, expiresAt: Date.now() + ttlMs });
    }
    return res.json(payload);
  } catch (err: any) {
    console.error(`[PredictX Server][Candles] Error for ${rawSymbol} (${interval}):`, err);
    return res.status(502).json({
      success: false,
      symbol: rawSymbol,
      interval,
      candles: [],
      error: err?.message || 'Failed to load candles',
    });
  }
});

function inferDividendType(date: Date, marketHint?: string, _amount?: number): string {
  if (marketHint === 'US') {
    const month = date.getMonth();
    if (month >= 0 && month <= 2) return 'Q1 Dividend';
    if (month >= 3 && month <= 5) return 'Q2 Dividend';
    if (month >= 6 && month <= 8) return 'Q3 Dividend';
    return 'Q4 Dividend';
  }
  const month = date.getMonth() + 1;
  if (month >= 5 && month <= 8) return 'Final Dividend';
  if (month === 1 || month === 2 || month === 3) return 'Special / Interim';
  return 'Interim Dividend';
}

function estimatePaymentDate(exDateStr: string, marketHint?: string): string {
  try {
    const d = new Date(exDateStr);
    const offset = marketHint === 'US' ? 14 : 20;
    const payDate = new Date(d.getTime() + offset * 86400000);
    return payDate.toISOString().split('T')[0];
  } catch {
    return exDateStr;
  }
}

const handleStockDividends = async (req: Request, res: Response) => {
  const rawSymbol = getParam(req.params.symbol);
  const marketHint = (req.query.market as string) || '';

  try {
    if (!rawSymbol) {
      return res.status(400).json({ error: 'Symbol parameter is required' });
    }

    const cleanUpper = rawSymbol.trim().toUpperCase().replace('.NS', '').replace('.BO', '');
    const ticker = resolveInitialTicker(rawSymbol, marketHint);
    const cacheKey = `dividends_live_v2_${ticker.toLowerCase()}`;
    const cached = getCached(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const baseInfo = getStockInfo(cleanUpper, (marketHint as MarketType) || 'NSE');
    let currencySymbol = baseInfo.currencySymbol || (marketHint === 'US' ? '$' : '₹');
    let regularPrice = 0;

    let divObj: Record<string, { amount: number; date: number }> | null = null;

    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=5y&interval=1d&events=div`;
      debugLog(`[PredictX Server][Dividends] Querying live Yahoo Finance dividend events for "${ticker}": ${url}`);
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept': '*/*',
        },
      });

      if (response.ok) {
        const json = await response.json();
        const result = json?.chart?.result?.[0];
        if (result?.events?.dividends) {
          divObj = result.events.dividends;
        }
        if (result?.meta) {
          if (result.meta.regularMarketPrice) regularPrice = result.meta.regularMarketPrice;
          else if (result.meta.chartPreviousClose) regularPrice = result.meta.chartPreviousClose;
          if (result.meta.currency === 'INR') currencySymbol = '₹';
          else if (result.meta.currency === 'USD') currencySymbol = '$';
        }
      }
    } catch (err: any) {
      console.warn(`[PredictX Server][Dividends] Yahoo dividend chart fetch failed for ${ticker}:`, err.message);
    }

    let calEvents: any = null;
    let sumDetail: any = null;
    try {
      const auth = await getYahooAuth();
      if (auth) {
        const sumUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=calendarEvents,summaryDetail,price&crumb=${encodeURIComponent(auth.crumb)}`;
        const sumRes = await fetch(sumUrl, {
          signal: AbortSignal.timeout(5000),
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Cookie': auth.cookie,
          },
        });
        if (sumRes.ok) {
          const sumJson = await sumRes.json();
          const r = sumJson?.quoteSummary?.result?.[0];
          calEvents = r?.calendarEvents || null;
          sumDetail = r?.summaryDetail || null;
          if (r?.price?.regularMarketPrice?.raw) {
            regularPrice = r.price.regularMarketPrice.raw;
          }
          if (r?.price?.currency === 'INR') currencySymbol = '₹';
          else if (r?.price?.currency === 'USD') currencySymbol = '$';
        }
      }
    } catch (err: any) {
      console.warn(`[PredictX Server][Dividends] Yahoo quoteSummary fetch failed for ${ticker}:`, err.message);
    }

    const todayStr = new Date().toISOString().split('T')[0];

    const officialExDate = calEvents?.exDividendDate?.fmt || sumDetail?.exDividendDate?.fmt || null;
    const officialPayDate = calEvents?.dividendDate?.fmt || null;
    const officialRate = sumDetail?.dividendRate?.raw ?? sumDetail?.trailingAnnualDividendRate?.raw ?? null;
    const officialYield = sumDetail?.dividendYield?.raw
      ? Number((sumDetail.dividendYield.raw * 100).toFixed(2))
      : sumDetail?.trailingAnnualDividendYield?.raw
      ? Number((sumDetail.trailingAnnualDividendYield.raw * 100).toFixed(2))
      : 0;

    const hasEvents = divObj && Object.keys(divObj).length > 0;
    const hasOfficialYield = officialYield > 0 || (officialRate !== null && officialRate > 0);

    if (!hasEvents && !hasOfficialYield && !officialExDate) {
      debugLog(`[PredictX Server][Dividends] No dividend records found on Yahoo Finance for ${cleanUpper} (${ticker})`);
      const zeroPayload = {
        success: true,
        hasDividends: false,
        symbol: cleanUpper,
        displaySymbol: cleanUpper,
        currencySymbol,
        dividendYield: 0,
        annualPayout: 0,
        payoutRatio: 0,
        growthRate5Y: 0,
        frequency: 'None (Zero Dividend)',
        dividends: [],
        upcomingDividends: [],
        allDividends: [],
        yearlyTotals: [],
        nextExpectedDate: undefined,
        nextExpectedAmount: undefined,
        nextExpectedType: undefined,
        daysUntilNext: undefined,
        lastExDate: undefined,
        lastDividendAmount: undefined,
        source: 'Yahoo Finance Live',
      };
      setCache(cacheKey, zeroPayload);
      return res.json(zeroPayload);
    }

    const rawList = hasEvents
      ? Object.values(divObj!).map((d: any) => {
          const dt = new Date(d.date * 1000);
          const dateStr = dt.toISOString().split('T')[0];
          const amount = Number(Number(d.amount).toFixed(2));
          const isUpcoming = dateStr >= todayStr;
          return {
            date: dateStr,
            amount,
            type: inferDividendType(dt, marketHint, amount),
            year: dt.getFullYear(),
            status: isUpcoming ? ('announced' as const) : ('paid' as const),
            isUpcoming,
            exDate: dateStr,
            paymentDate: estimatePaymentDate(dateStr, marketHint),
          };
        })
      : [];

    const pastDividends = rawList
      .filter((d) => d.date < todayStr)
      .sort((a, b) => b.date.localeCompare(a.date));

    const yearlyMap = new Map<string, { total: number; count: number }>();
    for (const div of pastDividends) {
      const yStr = String(div.year);
      const cur = yearlyMap.get(yStr) || { total: 0, count: 0 };
      yearlyMap.set(yStr, {
        total: Number((cur.total + div.amount).toFixed(2)),
        count: cur.count + 1,
      });
    }

    const yearlyTotals = Array.from(yearlyMap.entries())
      .map(([year, val]) => ({ year, total: val.total, count: val.count }))
      .sort((a, b) => a.year.localeCompare(b.year));

    const latestYearTotal = yearlyTotals[yearlyTotals.length - 1]?.total || 0;
    const oldestYearTotal = yearlyTotals[0]?.total || latestYearTotal;
    const yearsDiff = Math.max(1, yearlyTotals.length - 1);
    const growthRate5Y = oldestYearTotal > 0 && latestYearTotal > 0
      ? Number(((Math.pow(latestYearTotal / oldestYearTotal, 1 / yearsDiff) - 1) * 100).toFixed(1))
      : 0;

    let frequency = 'Annual';
    const recentYearCount = yearlyTotals[yearlyTotals.length - 1]?.count || 1;
    if (recentYearCount >= 4 || marketHint === 'US') frequency = 'Quarterly';
    else if (recentYearCount === 2 || recentYearCount === 3) frequency = 'Semi-Annual (Interim + Final)';

    const upcomingDividends: any[] = [];
    const alreadyAnnouncedInChart = rawList.filter((d) => d.date >= todayStr);
    for (const d of alreadyAnnouncedInChart) {
      upcomingDividends.push({
        ...d,
        status: 'announced' as const,
        isUpcoming: true,
      });
    }

    if (upcomingDividends.length === 0 && officialExDate && officialExDate >= todayStr) {
      const announcedAmount = officialRate
        ? Number((officialRate / (frequency === 'Quarterly' ? 4 : frequency.includes('Semi') ? 2 : 1)).toFixed(2))
        : (pastDividends[0]?.amount || 0);

      upcomingDividends.push({
        date: officialExDate,
        amount: announcedAmount,
        type: inferDividendType(new Date(officialExDate), marketHint, announcedAmount),
        year: parseInt(officialExDate.split('-')[0], 10),
        status: 'announced' as const,
        paymentDate: officialPayDate || estimatePaymentDate(officialExDate, marketHint),
        exDate: officialExDate,
        isUpcoming: true,
      });
    }

    const nextItem = upcomingDividends[0] || null;
    const daysUntilNext = nextItem
      ? Math.round((new Date(nextItem.date).getTime() - Date.now()) / 86400000)
      : undefined;

    const allDividends = [...upcomingDividends, ...pastDividends].sort((a, b) => b.date.localeCompare(a.date));

    const finalYield = officialYield > 0
      ? officialYield
      : (regularPrice > 0 && pastDividends[0]?.amount
      ? Number(((pastDividends[0].amount / regularPrice) * 100).toFixed(2))
      : 0);

    const finalAnnualPayout = officialRate !== null && officialRate > 0
      ? Number(officialRate.toFixed(2))
      : (pastDividends[0]?.amount || 0);

    const lastExDate = pastDividends[0]?.date || (officialExDate && officialExDate < todayStr ? officialExDate : undefined);
    const lastDividendAmount = pastDividends[0]?.amount || undefined;

    const payload = {
      success: true,
      hasDividends: true,
      symbol: cleanUpper,
      displaySymbol: cleanUpper,
      currencySymbol,
      dividendYield: finalYield,
      annualPayout: finalAnnualPayout,
      payoutRatio: Math.min(85, Math.max(10, Number((finalYield * 25).toFixed(1)))),
      growthRate5Y,
      frequency,
      dividends: pastDividends,
      upcomingDividends,
      allDividends,
      yearlyTotals,
      nextExpectedDate: nextItem?.date,
      nextExpectedAmount: nextItem?.amount,
      nextExpectedType: nextItem?.type,
      daysUntilNext,
      lastExDate,
      lastDividendAmount,
      source: 'Yahoo Finance Live',
    };

    debugLog(`[PredictX Server][Dividends] Successfully retrieved ${pastDividends.length} real dividend payouts from Yahoo Finance for ${cleanUpper} (upcoming: ${upcomingDividends.length})`);
    setCache(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error(`[PredictX Server][Dividends] Error fetching dividends:`, err);
    res.status(500).json({ error: 'Failed to fetch live dividend data' });
  }
};

apiRouter.get('/stock/dividends/:symbol', handleStockDividends);
apiRouter.get('/dividends/:symbol', handleStockDividends);

apiRouter.get('/market/upcoming-dividends', async (req: Request, res: Response) => {
  const marketFilter = (req.query.market as string || '').toUpperCase();
  const cacheKey = `market_upcoming_dividends_${marketFilter || 'all'}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  const nseTickers = [
    'TCS.NS', 'VEDL.NS', 'COALINDIA.NS', 'ITC.NS', 'HCLTECH.NS',
    'INFY.NS', 'POWERGRID.NS', 'ONGC.NS', 'IOC.NS', 'RECLTD.NS',
    'PFC.NS', 'BPCL.NS', 'SBIN.NS', 'RELIANCE.NS', 'TATASTEEL.NS',
    'LT.NS', 'HINDUNILVR.NS', 'NTPC.NS', 'TECHM.NS', 'WIPRO.NS',
  ];

  const usTickers = [
    'AAPL', 'MSFT', 'JNJ', 'KO', 'PG', 'JPM', 'XOM', 'NVDA', 'PFE', 'CVX', 'ABBV', 'IBM',
  ];

  let targetTickers: string[] = [];
  if (marketFilter === 'NSE' || marketFilter === 'INDIA') {
    targetTickers = nseTickers;
  } else if (marketFilter === 'US') {
    targetTickers = usTickers;
  } else {
    targetTickers = [...nseTickers, ...usTickers];
  }

  try {
    const auth = await getYahooAuth();
    const todayStr = new Date().toISOString().split('T')[0];

    const items: any[] = [];

    await Promise.all(targetTickers.map(async (t) => {
      try {
        let calEvents: any = null;
        let sumDetail: any = null;
        let priceObj: any = null;

        if (auth) {
          const sumUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(t)}?modules=calendarEvents,summaryDetail,price&crumb=${encodeURIComponent(auth.crumb)}`;
          const response = await fetch(sumUrl, {
            signal: AbortSignal.timeout(4000),
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Cookie': auth.cookie,
            },
          });
          if (response.ok) {
            const j = await response.json();
            const r = j?.quoteSummary?.result?.[0];
            calEvents = r?.calendarEvents || null;
            sumDetail = r?.summaryDetail || null;
            priceObj = r?.price || null;
          }
        }

        const exDate = calEvents?.exDividendDate?.fmt || sumDetail?.exDividendDate?.fmt || null;
        const payDate = calEvents?.dividendDate?.fmt || null;
        const divRate = sumDetail?.dividendRate?.raw ?? sumDetail?.trailingAnnualDividendRate?.raw ?? null;
        const divYield = sumDetail?.dividendYield?.raw
          ? Number((sumDetail.dividendYield.raw * 100).toFixed(2))
          : sumDetail?.trailingAnnualDividendYield?.raw
          ? Number((sumDetail.trailingAnnualDividendYield.raw * 100).toFixed(2))
          : 0;

        const isNse = t.endsWith('.NS');
        const symbol = t.replace('.NS', '').replace('.BO', '');
        const isUpcoming = exDate ? exDate >= todayStr : false;
        const daysUntilExDate = isUpcoming && exDate
          ? Math.round((new Date(exDate).getTime() - Date.now()) / 86400000)
          : null;

        if (divYield > 0 || isUpcoming || divRate) {
          items.push({
            symbol,
            fullTicker: t,
            name: priceObj?.shortName || priceObj?.longName || symbol,
            market: isNse ? 'NSE' : 'US',
            price: priceObj?.regularMarketPrice?.raw || 0,
            currency: priceObj?.currency === 'INR' ? '₹' : (priceObj?.currency === 'USD' ? '$' : (isNse ? '₹' : '$')),
            exDividendDate: exDate,
            paymentDate: payDate,
            dividendRate: divRate ? Number(Number(divRate).toFixed(2)) : null,
            dividendYield: divYield,
            isUpcoming,
            daysUntilExDate,
          });
        }
      } catch (err: any) {
        console.warn(`[PredictX Server][MarketDividends] Failed to scan ${t}:`, err.message);
      }
    }));

    items.sort((a, b) => {
      if (a.isUpcoming && !b.isUpcoming) return -1;
      if (!a.isUpcoming && b.isUpcoming) return 1;
      if (a.isUpcoming && b.isUpcoming) {
        return (a.exDividendDate || '').localeCompare(b.exDividendDate || '');
      }
      return (b.dividendYield || 0) - (a.dividendYield || 0);
    });

    const payload = {
      success: true,
      count: items.length,
      upcomingCount: items.filter((i) => i.isUpcoming).length,
      items,
      fetchedAt: new Date().toISOString(),
      source: 'Yahoo Finance Live',
    };

    setCache(cacheKey, payload);
    res.json(payload);
  } catch (err: any) {
    console.error(`[PredictX Server][MarketDividends] Error scanning market dividends:`, err);
    res.status(500).json({ error: 'Failed to scan market dividends' });
  }
});

function normCDF(x: number): number {
  const b1 = 0.319381530;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;
  const p = 0.2316419;
  const c = 0.39894228;
  if (x >= 0.0) {
    const t = 1.0 / (1.0 + p * x);
    return 1.0 - c * Math.exp((-x * x) / 2.0) * t * (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
  } else {
    const t = 1.0 / (1.0 - p * x);
    return c * Math.exp((-x * x) / 2.0) * t * (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
  }
}

function normPDF(x: number): number {
  return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * x * x);
}

function calculateBSGreeks(spot: number, strike: number, ltp: number, isCall: boolean, timeYears: number = 5 / 365, r: number = 0.07): { iv: number; delta: number; theta: number } {
  const S = Math.max(1, spot);
  const K = Math.max(1, strike);
  const T = Math.max(0.001, timeYears);
  let iv = 0.15;
  if (ltp > 0) {
    for (let iter = 0; iter < 10; iter++) {
      const d1 = (Math.log(S / K) + (r + 0.5 * iv * iv) * T) / (iv * Math.sqrt(T));
      const d2 = d1 - iv * Math.sqrt(T);
      const theoretical = isCall
        ? S * normCDF(d1) - K * Math.exp(-r * T) * normCDF(d2)
        : K * Math.exp(-r * T) * normCDF(-d2) - S * normCDF(-d1);
      const diff = theoretical - ltp;
      const vega = S * normPDF(d1) * Math.sqrt(T);
      if (Math.abs(diff) < 0.1 || vega < 0.0001) break;
      iv = Math.max(0.02, Math.min(2.5, iv - diff / vega));
    }
  }
  const d1 = (Math.log(S / K) + (r + 0.5 * iv * iv) * T) / (iv * Math.sqrt(T));
  const d2 = d1 - iv * Math.sqrt(T);
  const delta = isCall ? normCDF(d1) : normCDF(d1) - 1;
  const theta = (-(S * normPDF(d1) * iv) / (2 * Math.sqrt(T)) - r * K * Math.exp(-r * T) * normCDF(isCall ? d2 : -d2)) / 365;

  return {
    iv: Math.round(iv * 1000) / 10,
    delta: Math.round(delta * 100) / 100,
    theta: Math.round(theta * 10) / 10,
  };
}

function yearsToExpiry(expiry: string): number {
  if (!expiry) return 5 / 365;
  let d = new Date(/^\d{4}-\d{2}-\d{2}/.test(expiry) ? `${expiry.slice(0, 10)}T15:30:00+05:30` : `${expiry} 15:30:00 GMT+0530`);
  if (isNaN(d.getTime())) return 5 / 365;
  const ms = d.getTime() - Date.now();
  return Math.max(ms / (365 * 24 * 3600 * 1000), 0.5 / 365);
}

const optionChainInFlight = new Map<string, Promise<any>>();

apiRouter.get('/options/chain/:symbol', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const rawSymbol = getParam(req.params.symbol) || 'NIFTY';
  const cleanSym = rawSymbol.toUpperCase().replace(/\.(NS|BO)$/, '').replace(/^\^/, '').trim();
  const expiryKey = typeof req.query.expiry === 'string' ? req.query.expiry.trim() : '';
  const strikesWin = Math.min(30, Math.max(3, Number(req.query.strikes) || 10));
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';
  const rawExtra = typeof req.query.extraStrikes === 'string' ? req.query.extraStrikes : '';
  const extraStrikes = rawExtra
    ? rawExtra
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0)
        .slice(0, 20)
    : [];
  const extraKey = extraStrikes.length ? extraStrikes.slice().sort((a, b) => a - b).join(',') : '';
  const cacheKey = `opt_chain_v5_${cleanSym.toLowerCase()}_${expiryKey}_${strikesWin}_${extraKey}`;
  if (!forceRefresh) {
    const cached = getCached(cacheKey, 1500);
    if (cached) return res.json(cached);
    const pending = optionChainInFlight.get(cacheKey);
    if (pending) {
      try {
        const shared = await pending;
        if (shared) return res.json(shared);
      } catch {
      }
    }
  }

  let angelError = '';
  try {
    const angel = await loadAngel();
    if (angel && angel.angelConfigured()) {
      try {
        const { fetchAngelOptionChain } = await import('./angelOptions.js');
        const r = await Promise.race([
          fetchAngelOptionChain(cleanSym, expiryKey, strikesWin),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Angel option chain timed out after 20s')), 20000)
          ),
        ]);

        const maxAllowedStep =
          r.symbol === 'BANKNIFTY' || r.symbol === 'SENSEX'
            ? 200
            : r.symbol === 'NIFTY' || r.symbol === 'FINNIFTY' || r.symbol === 'MIDCPNIFTY'
              ? 100
              : Infinity;
        const todayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
        const daysToNearest = r.expiries[0]
          ? (Date.parse(`${r.expiries[0]}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86400000
          : 99;
        const hasAnyLtp = r.rows.some((x) => x.ce.ltp > 0 || x.pe.ltp > 0);
        if (
          r.rows.length < 7 ||
          r.strikeStep > maxAllowedStep ||
          !hasAnyLtp ||
          (!expiryKey && (r.symbol === 'NIFTY' || r.symbol === 'SENSEX') && daysToNearest > 8)
        ) {
          throw new Error(
            `Angel option chain stale or incomplete for ${r.symbol} (rows=${r.rows.length}, step=${r.strikeStep}, expiry=${r.expiry})`
          );
        }

        const needsOiSupplement = r.rows.some(
          (x) => !x.ce.hasOiChg || !x.pe.hasOiChg || x.ce.iv === null || x.pe.iv === null
        );
        let exchangeSupplement: Map<number, { ce: any; pe: any }> | null = null;
        if (needsOiSupplement) {
          try {
            const { fetchExchangeOiSupplement } = await import('./liveOptions.js');
            exchangeSupplement = await fetchExchangeOiSupplement(r.symbol, r.expiry);
          } catch {
            exchangeSupplement = null;
          }
        }

        const calc = calculateBSGreeks;
        const T = yearsToExpiry(r.expiry);
        let totalCallOI = 0, totalPutOI = 0, totalCallChangeOI = 0, totalPutChangeOI = 0;
        let atmStrike = r.rows[0]?.strike ?? r.spotPrice;
        for (const x of r.rows) if (Math.abs(x.strike - r.spotPrice) < Math.abs(atmStrike - r.spotPrice)) atmStrike = x.strike;
        let hasAnyOiChange = r.hasOiChange;

        const chain = r.rows.map((x) => {
          const sup = exchangeSupplement?.get(x.strike);
          const ceOiChg = x.ce.hasOiChg ? x.ce.oiChg : (sup?.ce?.hasOiChg ? sup.ce.oiChg : 0);
          const ceOiChgPct = x.ce.hasOiChg ? x.ce.oiChgPct : (sup?.ce?.hasOiChg ? sup.ce.oiChgPct : 0);
          const ceHasOiChg = x.ce.hasOiChg || Boolean(sup?.ce?.hasOiChg);
          const peOiChg = x.pe.hasOiChg ? x.pe.oiChg : (sup?.pe?.hasOiChg ? sup.pe.oiChg : 0);
          const peOiChgPct = x.pe.hasOiChg ? x.pe.oiChgPct : (sup?.pe?.hasOiChg ? sup.pe.oiChgPct : 0);
          const peHasOiChg = x.pe.hasOiChg || Boolean(sup?.pe?.hasOiChg);
          if (ceHasOiChg || peHasOiChg) hasAnyOiChange = true;

          const cg = calc(r.spotPrice, x.strike, x.ce.ltp, true, T);
          const pg = calc(r.spotPrice, x.strike, x.pe.ltp, false, T);
          totalCallOI += x.ce.oi; totalPutOI += x.pe.oi;
          totalCallChangeOI += ceOiChg; totalPutChangeOI += peOiChg;
          return {
            strike: x.strike,
            callOI: x.ce.oi, callChangeOI: ceOiChg, callChangeOIPct: ceOiChgPct, callHasOiChange: ceHasOiChg,
            callVol: x.ce.vol, callLTP: x.ce.ltp, callLTPChange: x.ce.chg, callLTPChangePct: x.ce.chgPct,
            callIV: x.ce.iv ?? sup?.ce?.iv ?? cg.iv, callDelta: x.ce.delta ?? cg.delta, callTheta: x.ce.theta ?? cg.theta,
            putLTP: x.pe.ltp, putLTPChange: x.pe.chg, putLTPChangePct: x.pe.chgPct,
            putIV: x.pe.iv ?? sup?.pe?.iv ?? pg.iv, putDelta: x.pe.delta ?? pg.delta, putTheta: x.pe.theta ?? pg.theta,
            putVol: x.pe.vol, putOI: x.pe.oi, putChangeOI: peOiChg, putChangeOIPct: peOiChgPct, putHasOiChange: peHasOiChg,
            isATM: x.strike === atmStrike,
            callToken: x.ce.token,
            putToken: x.pe.token,
          };
        });

        const pcr = totalCallOI > 0 ? Number((totalPutOI / totalCallOI).toFixed(2)) : 0;
        let minPain = Infinity, maxPain = atmStrike;
        for (const cand of chain) {
          let pain = 0;
          for (const o of chain) {
            if (cand.strike > o.strike) pain += (cand.strike - o.strike) * o.callOI;
            else if (cand.strike < o.strike) pain += (o.strike - cand.strike) * o.putOI;
          }
          if (pain < minPain) { minPain = pain; maxPain = cand.strike; }
        }

        let signal: 'BUY CALL' | 'BUY PUT' | 'WATCH' | 'NO TRADE' = 'WATCH';
        let confidence = 72;
        let reason = `PCR is neutral at ${pcr}. Expiry may pin near Max Pain ₹${maxPain.toLocaleString('en-IN')}.`;
        if (totalCallOI === 0 && totalPutOI === 0) {
          signal = 'NO TRADE'; confidence = 0; reason = 'Open interest not available right now (market closed or feed delayed).';
        } else if (pcr > 1.25) {
          signal = 'BUY CALL'; confidence = 80; reason = `PCR is bullish at ${pcr}. Put writers are defending the downside below spot.`;
        } else if (pcr < 0.8) {
          signal = 'BUY PUT'; confidence = 78; reason = `PCR is bearish at ${pcr}. Heavy Call writing is visible above spot.`;
        }

        const payload = {
          success: true, symbol: r.symbol, spotPrice: r.spotPrice, dayChange: r.dayChange, dayChangePerc: r.dayChangePerc,
          atmStrike, strikeStep: r.strikeStep, pcr, totalCallOI, totalPutOI, totalCallChangeOI, totalPutChangeOI, maxPain,
          aiSignal: { signal, confidence, reason }, chain,
          expiries: r.expiries, currentExpiry: r.expiry, expiryLotSize: r.lotSize,
          oiChangeReady: hasAnyOiChange,
          isLiveFeed: true,
          spotSynced: true,
          source: 'Angel One SmartAPI', fetchedAt: new Date().toISOString(),
        };
        setCache(cacheKey, payload);
        return res.json(payload);
      } catch (e: any) {
        angelError = e?.message || String(e);
        console.warn(`[PredictX Server][OptionChain][Angel] ${cleanSym}: ${angelError}`);
      }
    } else {
      angelError = 'Angel One is not configured';
    }

    const isCommoditySymbol = ['GOLD', 'SILVER', 'CRUDEOIL', 'BRENT', 'NATURALGAS', 'COPPER'].includes(cleanSym);
    const isIndianSymbol = ['NIFTY', 'NIFTY 50', 'NIFTY50', 'BANKNIFTY', 'BANK NIFTY', 'FINNIFTY', 'FIN NIFTY', 'MIDCPNIFTY', 'MIDCAP NIFTY', 'SENSEX', 'BSE SENSEX', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'SBIN', 'BHARTIARTL', 'ITC', 'LT', 'AXISBANK', 'KOTAKBANK', 'TMPV', 'TATAMOTORS', 'ETERNAL', 'ZOMATO', 'BAJFINANCE', 'MARUTI', 'SUNPHARMA', 'ADANIENT'].includes(cleanSym) || cleanSym.endsWith('.NS') || cleanSym.endsWith('.BO') || Boolean(angelMap.NSE[cleanSym]);

    if (isIndianSymbol && !isCommoditySymbol) {
      try {
        const { fetchBestLiveExchangeOptionChain } = await import('./liveOptions.js');
        const promise = fetchBestLiveExchangeOptionChain(
          cleanSym,
          expiryKey,
          strikesWin,
          extraStrikes.length ? extraStrikes : undefined
        );
        if (!forceRefresh) optionChainInFlight.set(cacheKey, promise);
        try {
          const livePayload = await promise;
          setCache(cacheKey, livePayload);
          return res.json(livePayload);
        } finally {
          if (optionChainInFlight.get(cacheKey) === promise) {
            optionChainInFlight.delete(cacheKey);
          }
        }
      } catch (liveErr: any) {
        console.warn(`[PredictX Server][OptionChain][LiveExchange] ${cleanSym}: ${liveErr?.message || liveErr}`);
      }
    }

    if (!isIndianSymbol && !isCommoditySymbol) {
      const auth = await getYahooAuth();
      if (auth) {
          const yDate = /^\d{4}-\d{2}-\d{2}/.test(expiryKey) ? Math.floor(new Date(`${expiryKey.slice(0, 10)}T00:00:00Z`).getTime() / 1000) : 0;
          const yUrl = `https://query1.finance.yahoo.com/v7/finance/options/${encodeURIComponent(cleanSym)}?crumb=${encodeURIComponent(auth.crumb)}${yDate ? `&date=${yDate}` : ''}`;
          const yRes = await fetch(yUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Cookie': auth.cookie,
            },
            signal: AbortSignal.timeout(2000),
          });

      if (yRes.ok) {
        const yData = await yRes.json();
        const r = yData?.optionChain?.result?.[0];
        const spotPrice = Number(r?.quote?.regularMarketPrice || 0);
        const dayChange = Number(r?.quote?.regularMarketChange || 0);
        const dayChangePerc = Number(r?.quote?.regularMarketChangePercent || 0);
        const opt = r?.options?.[0];

        if (spotPrice > 0 && opt && (opt.calls || opt.puts)) {
          const calls = opt.calls || [];
          const puts = opt.puts || [];
          const callMap = new Map<number, any>();
          const putMap = new Map<number, any>();
          const strikeSet = new Set<number>();

          calls.forEach((c: any) => {
            callMap.set(c.strike, c);
            strikeSet.add(c.strike);
          });
          puts.forEach((p: any) => {
            putMap.set(p.strike, p);
            strikeSet.add(p.strike);
          });

          const strikes = Array.from(strikeSet).sort((a, b) => a - b);
          const yExp = Number(opt.expirationDate || 0);
          const yTime = yExp > 0 ? Math.max((yExp * 1000 - Date.now()) / (365 * 24 * 3600 * 1000), 0.5 / 365) : 5 / 365;
          let closestDiff = Infinity;
          let atmStrike = spotPrice;
          strikes.forEach((stk) => {
            const diff = Math.abs(stk - spotPrice);
            if (diff < closestDiff) {
              closestDiff = diff;
              atmStrike = stk;
            }
          });

          let totalCallOI = 0;
          let totalPutOI = 0;
          let totalCallChangeOI = 0;
          let totalPutChangeOI = 0;

          const chain = strikes.map((strike) => {
            const c = callMap.get(strike);
            const p = putMap.get(strike);

            const callLTP = Number(c?.lastPrice || 0);
            const callOI = Number(c?.openInterest || 0);
            const callChangeOI = 0;
            const callVol = Number(c?.volume || 0);
            const callIV = Number(c?.impliedVolatility ? (c.impliedVolatility * 100).toFixed(1) : 0);

            const putLTP = Number(p?.lastPrice || 0);
            const putOI = Number(p?.openInterest || 0);
            const putChangeOI = 0;
            const putVol = Number(p?.volume || 0);
            const putIV = Number(p?.impliedVolatility ? (p.impliedVolatility * 100).toFixed(1) : 0);

            totalCallOI += callOI;
            totalPutOI += putOI;
            totalCallChangeOI += callChangeOI;
            totalPutChangeOI += putChangeOI;

            const isATM = strike === atmStrike;
            const callGreeks = calculateBSGreeks(spotPrice, strike, callLTP, true, yTime);
            const putGreeks = calculateBSGreeks(spotPrice, strike, putLTP, false, yTime);

            return {
              strike,
              callOI,
              callChangeOI,
              callHasOiChange: false,
              callVol,
              callLTP,
              callIV: callIV || callGreeks.iv,
              callDelta: callGreeks.delta,
              callTheta: callGreeks.theta,
              putLTP,
              putIV: putIV || putGreeks.iv,
              putDelta: putGreeks.delta,
              putTheta: putGreeks.theta,
              putVol,
              putOI,
              putChangeOI,
              putHasOiChange: false,
              isATM,
            };
          });

          const pcr = totalCallOI > 0 ? Number((totalPutOI / totalCallOI).toFixed(2)) : 1.0;
          const payload = {
            success: true,
            symbol: cleanSym,
            spotPrice,
            dayChange,
            dayChangePerc,
            atmStrike,
            pcr,
            totalCallOI,
            totalPutOI,
            totalCallChangeOI,
            totalPutChangeOI,
            maxPain: atmStrike,
            expiries: (r?.expirationDates || []).map((t: number) => new Date(t * 1000).toISOString().slice(0, 10)),
            currentExpiry: yExp ? new Date(yExp * 1000).toISOString().slice(0, 10) : '',
            aiSignal: {
              signal: pcr > 1.2 ? 'BUY CALL' : (pcr < 0.8 ? 'BUY PUT' : 'WATCH'),
              confidence: 80,
              reason: `Yahoo Live Options: PCR ${pcr} with ${totalCallOI} Call OI vs ${totalPutOI} Put OI.`,
            },
            chain,
            oiChangeReady: false,
            isLiveFeed: true,
            spotSynced: true,
            source: 'Yahoo Finance Live Options',
            fetchedAt: new Date().toISOString(),
          };

          setCache(cacheKey, payload);
          return res.json(payload);
        }
      }
    }
  }


    const defaultIndexSpots: Record<string, { spot: number; step: number; lot: number; exchange?: string; currency?: string }> = {
      NIFTY: { spot: 25667.0, step: 50, lot: 65, exchange: 'NSE' },
      BANKNIFTY: { spot: 63250.0, step: 100, lot: 30, exchange: 'NSE' },
      FINNIFTY: { spot: 28569.0, step: 50, lot: 60, exchange: 'NSE' },
      SENSEX: { spot: 83537.0, step: 100, lot: 25, exchange: 'BSE' },
      MIDCPNIFTY: { spot: 14443.0, step: 25, lot: 120, exchange: 'NSE' },
      RELIANCE: { spot: 1240.0, step: 20, lot: 500, exchange: 'NSE' },
      TCS: { spot: 2600.0, step: 50, lot: 225, exchange: 'NSE' },
      INFY: { spot: 1140.0, step: 20, lot: 400, exchange: 'NSE' },
      GOLD: { spot: 3500.0, step: 25, lot: 100, exchange: 'COMMODITY', currency: '$' },
      SILVER: { spot: 40.0, step: 0.5, lot: 30, exchange: 'COMMODITY', currency: '$' },
      CRUDEOIL: { spot: 82.0, step: 1, lot: 100, exchange: 'COMMODITY', currency: '$' },
      BRENT: { spot: 89.0, step: 1, lot: 100, exchange: 'COMMODITY', currency: '$' },
      NATURALGAS: { spot: 3.6, step: 0.1, lot: 1250, exchange: 'COMMODITY', currency: '$' },
    };

    const idxMeta = defaultIndexSpots[cleanSym] || { spot: 1000, step: 50, lot: 100, exchange: 'NSE' };
    let spotPrice = 0;
    let dayChange = 0;
    let dayChangePerc = 0;
    let spotSynced = false;

    const ticker = resolveInitialTicker(cleanSym, idxMeta.exchange === 'COMMODITY' ? 'US' : 'NSE');
    const spotCacheKey = `opt_spot_${ticker.toLowerCase()}`;
    let qCached = forceRefresh ? null : getCached(spotCacheKey, 5 * 1000);

    if ((!qCached || !qCached.latestPrice) && idxMeta.exchange !== 'COMMODITY') {
      try {
        const angel = await loadAngel();
        if (angel && angel.angelConfigured()) {
          const inst = angel.resolveInstrument(cleanSym);
          if (inst) {
            const aq = await angel.fetchAngelQuote(inst);
            const livePrice = Number(aq?.ltp || 0);
            if (livePrice > 0) {
              const prevClose = Number(aq?.close || livePrice);
              const change = Number.isFinite(Number(aq?.netChange))
                ? Number(aq.netChange)
                : Number((livePrice - prevClose).toFixed(2));
              const changePct = Number.isFinite(Number(aq?.percentChange))
                ? Number(aq.percentChange)
                : (prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : 0);
              qCached = { latestPrice: livePrice, change, changePct };
              setCache(spotCacheKey, qCached);
            }
          }
        }
      } catch {
      }
    }

    if (!qCached || !qCached.latestPrice) {
      for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
        try {
          const liveSpotUrl = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?range=5d&interval=1d`;
          const liveRes = await fetch(liveSpotUrl, {
            signal: AbortSignal.timeout(6500),
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
              'Accept': '*/*',
            },
          });
          if (!liveRes.ok) continue;
          const chartJson = await liveRes.json();
          const result = chartJson?.chart?.result?.[0];
          const meta = result?.meta;
          const livePrice = Number(meta?.regularMarketPrice || 0);
          if (!(livePrice > 0)) continue;
          const quoteIndicators = result?.indicators?.quote?.[0];
          const validCloses = (quoteIndicators?.close || []).filter((c: any) => typeof c === 'number' && Number.isFinite(c) && c > 0);
          const prevBarClose = validCloses.length >= 2 ? validCloses[validCloses.length - 2] : 0;
          const metaPrev = Number(meta?.regularMarketPreviousClose || meta?.previousClose || 0);
          const hasMetaChange = meta?.regularMarketChange !== undefined && meta?.regularMarketChange !== null && Number.isFinite(Number(meta.regularMarketChange));
          const hasMetaPct = meta?.regularMarketChangePercent !== undefined && meta?.regularMarketChangePercent !== null && Number.isFinite(Number(meta.regularMarketChangePercent)) && Number(meta.regularMarketChangePercent) > -99;

          let prevClose = metaPrev > 0 ? metaPrev : (prevBarClose > 0 ? prevBarClose : Number(meta?.chartPreviousClose || livePrice));
          let rawChange: number;
          let rawPct: number;
          if (hasMetaChange) {
            rawChange = Number(meta.regularMarketChange);
            if (!(metaPrev > 0)) prevClose = livePrice - rawChange;
            rawPct = hasMetaPct ? Number(meta.regularMarketChangePercent) : (prevClose > 0 ? (rawChange / prevClose) * 100 : 0);
          } else if (hasMetaPct) {
            rawPct = Number(meta.regularMarketChangePercent);
            prevClose = livePrice / (1 + rawPct / 100);
            rawChange = livePrice - prevClose;
          } else {
            rawChange = livePrice - prevClose;
            rawPct = prevClose > 0 ? (rawChange / prevClose) * 100 : 0;
          }
          const change = Number(rawChange.toFixed(2));
          const changePct = Number(rawPct.toFixed(2));
          qCached = { latestPrice: livePrice, change, changePct };
          setCache(spotCacheKey, qCached);
          break;
        } catch (e: any) {
          console.warn(`[PredictX Server][OptionChain] Failed to fetch live spot for ${ticker} via ${host}:`, e?.message || e);
        }
      }
    }

    if (qCached && qCached.latestPrice > 0) {
      spotPrice = qCached.latestPrice;
      dayChange = qCached.change || 0;
      dayChangePerc = qCached.changePct || 0;
      spotSynced = true;
    } else {
      const staleEntry = cache.get(spotCacheKey);
      if (staleEntry && staleEntry.data && staleEntry.data.latestPrice > 0) {
        spotPrice = staleEntry.data.latestPrice;
        dayChange = staleEntry.data.change || 0;
        dayChangePerc = staleEntry.data.changePct || 0;
      } else {
        spotPrice = idxMeta.spot;
      }
    }

    const targetWeekday = cleanSym === 'SENSEX' ? 4 : 2;
    const expiries: string[] = [];
    const now = new Date();
    const d = new Date(now);
    for (let i = 0; i < 45 && expiries.length < 5; i++) {
      d.setDate(d.getDate() + 1);
      if (d.getDay() === targetWeekday) {
        expiries.push(d.toISOString().slice(0, 10));
      }
    }
    const currentExpiry = expiryKey && expiries.includes(expiryKey) ? expiryKey : (expiries[0] || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    const step = idxMeta.step;
    const atmStrike = Number((Math.round(spotPrice / step) * step).toFixed(2));
    const strikesList: number[] = [];
    for (let i = -strikesWin; i <= strikesWin; i++) {
      const s = Number((atmStrike + i * step).toFixed(2));
      if (s > 0) strikesList.push(s);
    }

    let totalCallOI = 0;
    let totalPutOI = 0;
    let totalCallChangeOI = 0;
    let totalPutChangeOI = 0;

    const chain = strikesList.map((strike, idx) => {
      const isATM = strike === atmStrike;
      const dist = Math.abs(strike - atmStrike) / step;
      const sigma = 0.135 + dist * 0.006;
      const T = yearsToExpiry(currentExpiry);
      const r = 0.068;
      const S = spotPrice;
      const K = strike;

      const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * Math.sqrt(T));
      const d2 = d1 - sigma * Math.sqrt(T);
      const theoreticalCall = Math.max(0.1, S * normCDF(d1) - K * Math.exp(-r * T) * normCDF(d2));
      const theoreticalPut = Math.max(0.1, K * Math.exp(-r * T) * normCDF(-d2) - S * normCDF(-d1));

      const callGreeks = calculateBSGreeks(spotPrice, strike, theoreticalCall, true, T);
      const putGreeks = calculateBSGreeks(spotPrice, strike, theoreticalPut, false, T);

      const variationFactor = 0.85 + ((idx * 17) % 31) / 100;
      const callOI = Math.round((42000 * Math.exp(-dist * 0.24) + (strike > spotPrice ? 18000 : 4000)) * variationFactor);
      const putOI = Math.round((42000 * Math.exp(-dist * 0.24) + (strike < spotPrice ? 19000 : 4500)) * (2 - variationFactor));

      const oiMoveDirCall = strike >= spotPrice ? 1 : -1;
      const oiMoveDirPut = strike <= spotPrice ? 1 : -1;
      const callChgRatio = (0.05 + ((idx * 13) % 19) / 100) * oiMoveDirCall;
      const putChgRatio = (0.06 + ((idx * 11) % 21) / 100) * oiMoveDirPut;
      const callChangeOI = Math.round(callOI * callChgRatio);
      const putChangeOI = Math.round(putOI * putChgRatio);

      totalCallOI += callOI;
      totalPutOI += putOI;
      totalCallChangeOI += callChangeOI;
      totalPutChangeOI += putChangeOI;

      const callLTP = Number(theoreticalCall.toFixed(2));
      const putLTP = Number(theoreticalPut.toFixed(2));

      const effectiveDayChange = dayChange !== 0 ? dayChange : (spotPrice * 0.0065);
      const callDeltaChange = Number((callGreeks.delta * effectiveDayChange).toFixed(2));
      const putDeltaChange = Number((putGreeks.delta * effectiveDayChange).toFixed(2));
      const prevCallLTP = Math.max(0.1, callLTP - callDeltaChange);
      const prevPutLTP = Math.max(0.1, putLTP - putDeltaChange);
      const callLTPChangePct = Number(((callDeltaChange / prevCallLTP) * 100).toFixed(2));
      const putLTPChangePct = Number(((putDeltaChange / prevPutLTP) * 100).toFixed(2));

      return {
        strike,
        callOI,
        callChangeOI,
        callChangeOIPct: Number(((callChangeOI / Math.max(1, callOI)) * 100).toFixed(2)),
        callHasOiChange: false,
        callVol: Math.round(callOI * (0.8 + ((idx * 7) % 9) / 10)),
        callLTP,
        callLTPChange: callDeltaChange,
        callLTPChangePct,
        callIV: callGreeks.iv || Math.round(sigma * 1000) / 10,
        callDelta: callGreeks.delta,
        callTheta: callGreeks.theta,
        putLTP,
        putLTPChange: putDeltaChange,
        putLTPChangePct,
        putIV: putGreeks.iv || Math.round(sigma * 1000) / 10,
        putDelta: putGreeks.delta,
        putTheta: putGreeks.theta,
        putVol: Math.round(putOI * (0.7 + ((idx * 9) % 8) / 10)),
        putOI,
        putChangeOI,
        putChangeOIPct: Number(((putChangeOI / Math.max(1, putOI)) * 100).toFixed(2)),
        putHasOiChange: false,
        isATM,
      };
    });

    const pcr = totalCallOI > 0 ? Number((totalPutOI / totalCallOI).toFixed(2)) : 1.05;
    let minPain = Infinity, maxPain = atmStrike;
    for (const cand of chain) {
      let pain = 0;
      for (const o of chain) {
        if (cand.strike > o.strike) pain += (cand.strike - o.strike) * o.callOI;
        else if (cand.strike < o.strike) pain += (o.strike - cand.strike) * o.putOI;
      }
      if (pain < minPain) { minPain = pain; maxPain = cand.strike; }
    }

    const payload = {
      success: true,
      symbol: cleanSym,
      spotPrice,
      dayChange,
      dayChangePerc,
      atmStrike,
      strikeStep: step,
      pcr,
      totalCallOI,
      totalPutOI,
      totalCallChangeOI,
      totalPutChangeOI,
      maxPain,
      aiSignal: {
        signal: pcr > 1.2 ? 'BUY CALL' : (pcr < 0.85 ? 'BUY PUT' : 'WATCH'),
        confidence: 76,
        reason: `Simulated Black-Scholes estimate (${spotSynced ? 'Live' : 'Estimated'} Spot ${idxMeta.currency || '₹'}${spotPrice.toLocaleString('en-IN')}): exchange option chain unavailable.`,
      },
      chain,
      expiries,
      currentExpiry,
      expiryLotSize: idxMeta.lot,
      oiChangeReady: false,
      source: 'Black-Scholes Model Estimate (Simulated)',
      isLiveFeed: false,
      spotSynced,
      fetchedAt: new Date().toISOString(),
    };

    if (spotSynced) {
      setCache(cacheKey, payload);
    }
    return res.json(payload);
  } catch (err: any) {
    console.error(`[PredictX Server][OptionChain] Exception:`, err);
    res.status(500).json({ error: err.message });
  }
});

apiRouter.get('/stock/batch', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const raw = typeof req.query.symbols === 'string' ? req.query.symbols : '';
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';
  const items = raw.split(',').map((x: string) => x.trim()).filter(Boolean).slice(0, 60).map((x: string) => {
    const [symbol, market] = x.split(':');
    return { symbol: decodeURIComponent(symbol), market: (market || 'NSE').toUpperCase() };
  });
  if (!items.length) return res.json({ success: true, quotes: [] });
  const cacheKey = `batch_${items.map((i: { symbol: string; market: string }) => `${i.symbol}:${i.market}`).join(',')}`;
  if (!forceRefresh) {
    const hit = getCached(cacheKey, 5 * 1000);
    if (hit) return res.json(hit);
  }
  const { batchQuotes } = await import('./batchQuotes.js');
  const quotes = await batchQuotes(items);
  const payload = { success: true, quotes, fetchedAt: new Date().toISOString() };
  if (quotes.length > 0) setCache(cacheKey, payload);
  res.json(payload);
});

apiRouter.get('/index/constituents/:symbol', async (req: Request, res: Response) => {
  const { INDEX_CONSTITUENTS } = await import('./constituents.js');
  const sym = getParam(req.params.symbol).toUpperCase().replace(/^\^/, '').replace('NIFTY 50', 'NIFTY').replace('BANK NIFTY', 'BANKNIFTY').replace('FIN NIFTY', 'FINNIFTY').trim();
  const list = INDEX_CONSTITUENTS[sym];
  if (!list) return res.json({ success: true, isIndex: false, symbol: sym, quotes: [] });
  const cacheKey = `constituents_${sym}`;
  const hit = getCached(cacheKey, 30 * 1000);
  if (hit) return res.json(hit);
  const { batchQuotes } = await import('./batchQuotes.js');
  const quotes = await batchQuotes(list.map((s) => ({ symbol: s, market: 'NSE' })));
  const payload = { success: true, isIndex: true, symbol: sym, total: list.length, quotes, fetchedAt: new Date().toISOString() };
  setCache(cacheKey, payload);
  res.json(payload);
});

apiRouter.get('/depth', async (req: Request, res: Response) => {
  const exchange = String(req.query.exchange || 'NFO').toUpperCase();
  const token = String(req.query.token || '');
  if (!token) return res.status(400).json({ success: false, error: 'token is required' });
  try {
    const angel = await loadAngel();
    if (!angel || !angel.angelConfigured()) return res.status(503).json({ success: false, error: 'Angel One is not configured — market depth needs it' });
    const q = (await angel.fetchAngelQuoteBatch(exchange, [token])).get(token);
    if (!q) return res.status(404).json({ success: false, error: 'No quote returned for this instrument' });
    res.json({
      success: true,
      ltp: Number(q.ltp) || 0, open: Number(q.open) || 0, high: Number(q.high) || 0, low: Number(q.low) || 0, close: Number(q.close) || 0,
      oi: Number(q.opnInterest) || 0, volume: Number(q.tradeVolume) || 0,
      totBuyQuan: Number(q.totBuyQuan) || 0, totSellQuan: Number(q.totSellQuan) || 0,
      lowerCircuit: Number(q.lowerCircuit) || 0, upperCircuit: Number(q.upperCircuit) || 0,
      buy: (q.depth?.buy || []).map((d: any) => ({ price: Number(d.price) || 0, quantity: Number(d.quantity) || 0, orders: Number(d.orders) || 0 })),
      sell: (q.depth?.sell || []).map((d: any) => ({ price: Number(d.price) || 0, quantity: Number(d.quantity) || 0, orders: Number(d.orders) || 0 })),
      tradingSymbol: q.tradingSymbol || '',
    });
  } catch (e: any) {
    res.status(502).json({ success: false, error: e?.message || 'depth failed' });
  }
});

apiRouter.get('/ipo/live', async (req: Request, res: Response) => {
  try {
    res.json(await getLiveIpos(req.query.force === '1'));
  } catch (e: any) {
    res.status(502).json({ ok: false, errors: [e?.message || 'IPO fetch failed'], ipos: [] });
  }
});

apiRouter.get('/ipo/detail', async (req: Request, res: Response) => {
  const name = typeof req.query.name === 'string' ? req.query.name.trim() : undefined;
  const slug = typeof req.query.slug === 'string' ? req.query.slug.trim() : undefined;
  const force = req.query.force === '1';

  if (!name && !slug) {
    res.status(400).json({ ok: false, error: 'Provide name or slug query parameter' });
    return;
  }

  try {
    const payload = await fetchNativeIpoDetail({ name, slug, force });
    res.json(payload);
  } catch (e: any) {
    res.status(502).json({
      ok: false,
      name: name || slug || 'IPO',
      sourceSite: 'PredictX IPO Desk',
      error: e?.message || 'Failed to load PredictX IPO details',
    });
  }
});

apiRouter.get('/ipo/post-listing', async (req: Request, res: Response) => {
  const name = String(req.query.name || '').trim();
  const issuePriceRaw = req.query.issuePrice != null ? Number(req.query.issuePrice) : null;
  const issuePrice = issuePriceRaw != null && Number.isFinite(issuePriceRaw) && issuePriceRaw > 0 ? issuePriceRaw : null;
  const listingDate = typeof req.query.listingDate === 'string' ? req.query.listingDate.trim() : undefined;
  const force = req.query.force === '1';
  if (!name) {
    res.status(400).json({ ok: false, listed: false, points: [], reason: 'IPO name is required' });
    return;
  }
  try {
    res.json(await getIpoPostListingHistory(name, issuePrice, listingDate, force));
  } catch (e: any) {
    res.status(502).json({ ok: false, listed: false, name, points: [], reason: e?.message || 'Post-listing lookup failed' });
  }
});

apiRouter.get('/ipo/post-listing-accuracy', async (req: Request, res: Response) => {
  const force = req.query.force === '1';
  try {
    res.json(await getIpoPostListingAccuracy(force));
  } catch (e: any) {
    res.status(502).json({
      ok: false,
      fetchedAt: new Date().toISOString(),
      totalListed: 0,
      evaluatedCount: 0,
      pendingCount: 0,
      pendingNames: [],
      records: [],
      rows: [],
      summary: null,
      error: e?.message || 'Unable to compute post-listing IPO accuracy',
    });
  }
});

apiRouter.post('/ipo/ai-predict', async (req: Request, res: Response) => {
  try {
    const force = Boolean(req.body?.force);
    const list = Array.isArray(req.body?.ipos)
      ? req.body.ipos
      : req.body?.ipo && typeof req.body.ipo === 'object'
        ? [req.body.ipo]
        : [];
    const result = await predictIposBatchWithAI(list, force);
    res.status(result.status).json(result.payload);
  } catch (e: any) {
    res.status(502).json({
      ok: false,
      predictions: {},
      sources: [],
      error: e?.message || 'AI IPO prediction failed',
    });
  }
});

apiRouter.post('/ipo/company-details', async (req: Request, res: Response) => {
  try {
    const force = Boolean(req.body?.force);
    const ipo = req.body?.ipo && typeof req.body.ipo === 'object' ? req.body.ipo : req.body;
    const result = await analyzeIpoCompanyDetails(ipo, force);
    res.status(result.status).json(result.payload);
  } catch (e: any) {
    res.status(502).json({
      ok: false,
      code: 'AI_REQUEST_FAILED',
      error: e?.message || 'Unable to analyze IPO company details',
    });
  }
});

apiRouter.post('/ai/company-profile', async (req: Request, res: Response) => {
  try {
    const company = typeof req.body?.company === 'string' ? req.body.company : '';
    const activeStock = req.body?.activeStock && typeof req.body.activeStock === 'object' ? req.body.activeStock : null;
    const force = Boolean(req.body?.force);
    const result = await fetchCompanyBusinessProfile(company, activeStock, force);
    res.status(result.status).json(result.payload);
  } catch (e: any) {
    res.status(502).json({
      ok: false,
      code: 'AI_REQUEST_FAILED',
      error: e?.message || 'Unable to fetch company business profile',
    });
  }
});

apiRouter.post('/ai/news-summary', async (req: Request, res: Response) => {
  try {
    const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol : '';
    const companyName = typeof req.body?.companyName === 'string' ? req.body.companyName : undefined;
    const market = typeof req.body?.market === 'string' ? req.body.market : undefined;
    const headlines = Array.isArray(req.body?.headlines) ? req.body.headlines : [];
    const language = typeof req.body?.language === 'string' ? req.body.language : 'en';
    const force = req.body?.force === true;

    const result = await summarizeActiveStockNews({
      symbol,
      companyName,
      market,
      headlines,
      language,
      force,
    });
    res.status(result.status).json(result.payload);
  } catch (e: any) {
    res.status(502).json({
      ok: false,
      code: 'AI_REQUEST_FAILED',
      error: e?.message || 'Unable to summarize active stock news headlines',
    });
  }
});

apiRouter.post('/ai/chat/stream', async (req: Request, res: Response) => {
  const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const activeStock = req.body?.activeStock && typeof req.body.activeStock === 'object' ? req.body.activeStock : null;
  const language = typeof req.body?.language === 'string' ? req.body.language : 'en';

  if (messages.length === 0) {
    res.status(400).json({ ok: false, code: 'INVALID_INPUT', error: 'Messages array is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  const streamAbort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      streamAbort.abort();
    }
  });

  try {
    await streamPredictXChatResponse({
      messages,
      activeStock,
      language,
      signal: streamAbort.signal,
      onDelta: (text) => sendEvent({ type: 'delta', text }),
      onDone: (sources, model) => {
        sendEvent({ type: 'done', sources, model });
        if (!res.writableEnded) res.end();
      },
      onError: (_status, code, error) => {
        sendEvent({ type: 'error', code, error });
        if (!res.writableEnded) res.end();
      },
    });
  } catch (e: any) {
    sendEvent({
      type: 'error',
      code: 'AI_REQUEST_FAILED',
      error: e?.message || 'PredictX AI chat stream failed.',
    });
    if (!res.writableEnded) res.end();
  }
});

apiRouter.get('/scanner', async (req: Request, res: Response) => {
  const { ensureScan, getScanState } = await import('./scanner.js');
  if (req.query.refresh === '1') getScanState().finishedAt = 0;
  ensureScan(await loadAngel());
  const st = getScanState();
  const rows = st.rows;
  res.json({
    success: true,
    status: st.status,
    done: st.done,
    total: st.total,
    failed: st.failed,
    asOf: st.finishedAt ? new Date(st.finishedAt).toISOString() : null,
    breakout: rows.filter((r) => r.breakout).map((r) => ({ symbol: r.symbol, market: r.market, price: r.price, ...r.breakout })),
    gaps: rows.filter((r) => r.gap).map((r) => ({ symbol: r.symbol, market: r.market, price: r.price, ...r.gap })),
    momentum: rows.filter((r) => r.momentum).map((r) => ({ symbol: r.symbol, market: r.market, price: r.price, ...r.momentum })),
    swing: rows.filter((r) => r.swing).map((r) => ({ symbol: r.symbol, market: r.market, price: r.price, ...r.swing })),
  });
});

apiRouter.get('/market/nse500-heatmap', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const forceRefresh = req.query.refresh === '1';
  const rawRange = String(req.query.range || '1D').toUpperCase();
  const range: '1D' | '1W' | '1M' = rawRange === '1W' || rawRange === '1M' ? rawRange : '1D';
  const cacheKey = `nse500_heatmap_v1_${range}`;
  const ttlMs = range === '1D' ? 30 * 1000 : 180 * 1000;
  if (!forceRefresh) {
    const cached = getCached(cacheKey, ttlMs);
    if (cached) return res.json(cached);
  }
  try {
    const { fetchNse500HeatmapData } = await import('./heatmap.js');
    const payload = await fetchNse500HeatmapData(getYahooAuth, range);
    if (payload.success) {
      setCache(cacheKey, payload);
    }
    res.json(payload);
  } catch (err: any) {
    console.error('[PredictX Server][Heatmap] Exception:', err);
    res.status(502).json({
      success: false,
      range,
      indexName: 'NIFTY 500',
      source: 'Live Feed',
      totalConstituents: 500,
      loadedStocks: 0,
      advances: 0,
      declines: 0,
      unchanged: 0,
      avgChangePct: 0,
      fetchedAt: new Date().toISOString(),
      sectors: [],
      stocks: [],
      error: err?.message || 'Failed to fetch NSE 500 heatmap data',
    });
  }
});

registerAuth(apiRouter);
registerCloudSync(apiRouter);
registerAlertsScheduler(apiRouter);
registerNewsSummary(apiRouter);
registerSocial(apiRouter);
registerSmartMoney(apiRouter, { getYahooAuth, resolveInitialTicker, getCached, setCache });
registerGlobalMarkets(apiRouter, { getCached, setCache });

app.use('/api', apiRouter);
app.use('/', apiRouter);
app.use(sentryExpressErrorMiddleware());

export default app;
