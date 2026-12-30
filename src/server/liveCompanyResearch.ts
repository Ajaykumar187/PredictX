import type {
  ActiveStockContext,
  ActiveStockNewsSummary,
  ChatTurnMessage,
  CompanyBusinessProfile,
  CompanyCompetitorItem,
  CompanyMetricItem,
  CompanySegmentItem,
  GroundingSource,
  HeadlineInput,
  NewsSummaryPoint,
} from './aiChatbot.js';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const KNOWN_ALIASES: Record<string, string> = {
  eternal: 'ETERNAL.NS',
  zomato: 'ETERNAL.NS',
  'eternal limited': 'ETERNAL.NS',
  'eternal ltd': 'ETERNAL.NS',
  'tata motors': 'TMPV.NS',
  tatamotors: 'TMPV.NS',
  reliance: 'RELIANCE.NS',
  'reliance industries': 'RELIANCE.NS',
  tcs: 'TCS.NS',
  'tata consultancy services': 'TCS.NS',
  infosys: 'INFY.NS',
  infy: 'INFY.NS',
  hdfc: 'HDFCBANK.NS',
  'hdfc bank': 'HDFCBANK.NS',
  icici: 'ICICIBANK.NS',
  'icici bank': 'ICICIBANK.NS',
  sbi: 'SBIN.NS',
  'state bank of india': 'SBIN.NS',
  itc: 'ITC.NS',
  wipro: 'WIPRO.NS',
  bharti: 'BHARTIARTL.NS',
  airtel: 'BHARTIARTL.NS',
  'bharti airtel': 'BHARTIARTL.NS',
  paytm: 'PAYTM.NS',
  nykaa: 'NYKAA.NS',
  swiggy: 'SWIGGY.NS',
  'jio financial': 'JIOFIN.NS',
  jiofin: 'JIOFIN.NS',
  'tata power': 'TATAPOWER.NS',
  'tata steel': 'TATASTEEL.NS',
  'tata elxsi': 'TATAELXSI.NS',
  'bajaj finance': 'BAJFINANCE.NS',
  'adani enterprises': 'ADANIENT.NS',
  'adani ports': 'ADANIPORTS.NS',
  'larsen & toubro': 'LT.NS',
  'l&t': 'LT.NS',
  'maruti suzuki': 'MARUTI.NS',
  maruti: 'MARUTI.NS',
  'mahindra & mahindra': 'M&M.NS',
  'sun pharma': 'SUNPHARMA.NS',
  'asian paints': 'ASIANPAINT.NS',
  titan: 'TITAN.NS',
  apple: 'AAPL',
  microsoft: 'MSFT',
  google: 'GOOGL',
  alphabet: 'GOOGL',
  amazon: 'AMZN',
  nvidia: 'NVDA',
  tesla: 'TSLA',
  meta: 'META',
  netflix: 'NFLX',
};

let yahooAuthCache: { cookie: string; crumb: string; at: number } | null = null;
let yahooAuthInFlight: Promise<{ cookie: string; crumb: string } | null> | null = null;

const tickerResolveCache = new Map<string, { at: number; data: YahooSearchCandidate | null }>();
const liveProfileCache = new Map<
  string,
  { at: number; data: { status: number; payload: { ok: boolean; profile?: CompanyBusinessProfile; error?: string; code?: string } } }
>();
const liveNewsCache = new Map<
  string,
  { at: number; data: Array<{ title: string; publisher: string; link: string; time: number | null }> }
>();

const TICKER_CACHE_TTL_MS = 60 * 60 * 1000;
const LIVE_PROFILE_TTL_MS = 15 * 60 * 1000;
const LIVE_NEWS_TTL_MS = 5 * 60 * 1000;

function raceWithFallback<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function getYahooAuthLive(): Promise<{ cookie: string; crumb: string } | null> {
  if (yahooAuthCache && Date.now() - yahooAuthCache.at < 3 * 3600 * 1000) {
    return { cookie: yahooAuthCache.cookie, crumb: yahooAuthCache.crumb };
  }
  if (yahooAuthInFlight) return yahooAuthInFlight;

  yahooAuthInFlight = (async () => {
    try {
      const res1 = await fetch('https://fc.yahoo.com', {
        signal: AbortSignal.timeout(2200),
        headers: { 'User-Agent': BROWSER_UA },
      });
      const cookie = res1.headers.get('set-cookie');
      if (!cookie) return null;

      const res2 = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
        signal: AbortSignal.timeout(2200),
        headers: { 'User-Agent': BROWSER_UA, Cookie: cookie },
      });
      const crumb = (await res2.text()).trim();
      if (crumb && crumb.length < 60 && !crumb.includes('<html') && !crumb.includes('{')) {
        yahooAuthCache = { cookie, crumb, at: Date.now() };
        return { cookie, crumb };
      }
    } catch {
    }
    return null;
  })().finally(() => {
    yahooAuthInFlight = null;
  });

  return yahooAuthInFlight;
}

interface YahooSearchCandidate {
  symbol: string;
  shortname?: string;
  longname?: string;
  exchange?: string;
  quoteType?: string;
  sector?: string;
  industry?: string;
}

async function resolveCompanyTicker(query: string): Promise<YahooSearchCandidate | null> {
  const clean = query
    .trim()
    .replace(/\b(ltd|limited|inc|corp|corporation|company|stock|share|shares|ipo)\b/gi, ' ')
    .replace(/[?!.,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return null;

  const lower = clean.toLowerCase();
  if (KNOWN_ALIASES[lower]) {
    return { symbol: KNOWN_ALIASES[lower], longname: clean };
  }

  const cached = tickerResolveCache.get(lower);
  if (cached && Date.now() - cached.at < TICKER_CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(clean)}&quotesCount=6&newsCount=0&enableFuzzyQuery=true`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(2200),
      headers: { 'User-Agent': BROWSER_UA },
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    const quotes: YahooSearchCandidate[] = Array.isArray(json?.quotes) ? json.quotes : [];
    const equities = quotes.filter((q) => q?.symbol && (!q.quoteType || q.quoteType === 'EQUITY'));
    if (equities.length === 0) {
      tickerResolveCache.set(lower, { at: Date.now(), data: null });
      return null;
    }

    const picked =
      equities.find((q) => q.symbol.endsWith('.NS')) ||
      equities.find((q) => q.symbol.endsWith('.BO')) ||
      equities[0];
    tickerResolveCache.set(lower, { at: Date.now(), data: picked });
    return picked;
  } catch {
    return null;
  }
}

async function fetchYahooQuoteSummaryRaw(ticker: string): Promise<any | null> {
  try {
    const auth = await getYahooAuthLive();
    if (!auth) return null;
    const modules = 'summaryProfile,assetProfile,defaultKeyStatistics,summaryDetail,financialData,price';
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?crumb=${encodeURIComponent(auth.crumb)}&modules=${modules}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(2800),
      headers: { 'User-Agent': BROWSER_UA, Cookie: auth.cookie },
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    return json?.quoteSummary?.result?.[0] || null;
  } catch {
    return null;
  }
}

async function fetchYahooCompetitors(ticker: string): Promise<CompanyCompetitorItem[]> {
  try {
    const recUrl = `https://query2.finance.yahoo.com/v6/finance/recommendationsbysymbol/${encodeURIComponent(ticker)}`;
    const res = await fetch(recUrl, {
      signal: AbortSignal.timeout(1800),
      headers: { 'User-Agent': BROWSER_UA },
    });
    if (!res.ok) return [];
    const json: any = await res.json();
    const recs: Array<{ symbol: string; score?: number }> =
      json?.finance?.result?.[0]?.recommendedSymbols || [];
    const symbols = recs.map((r) => r.symbol).filter(Boolean).slice(0, 4);
    if (symbols.length === 0) return [];

    const fallbackList: CompanyCompetitorItem[] = symbols.map((sym) => ({
      name: sym.replace(/\.NS|\.BO$/, ''),
      ticker: sym.replace(/\.NS|\.BO$/, ''),
      positioning: `Listed market peer tracked alongside ${ticker.replace(/\.NS|\.BO$/, '')}.`,
    }));

    const enriched = await raceWithFallback(
      Promise.all(
        symbols.map(async (sym, idx): Promise<CompanyCompetitorItem> => {
          try {
            const sUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=1&newsCount=0`;
            const sRes = await fetch(sUrl, {
              signal: AbortSignal.timeout(1200),
              headers: { 'User-Agent': BROWSER_UA },
            });
            if (sRes.ok) {
              const sJson: any = await sRes.json();
              const match = sJson?.quotes?.[0];
              if (match) {
                const name = match.longname || match.shortname || sym.replace(/\.NS|\.BO$/, '');
                const sectorBits = [match.sector, match.industry].filter(Boolean).join(' · ');
                return {
                  name,
                  ticker: sym.replace(/\.NS|\.BO$/, ''),
                  positioning: sectorBits
                    ? `Listed peer in ${sectorBits} (${match.exchange || (sym.endsWith('.NS') ? 'NSE' : 'Global')}).`
                    : fallbackList[idx].positioning,
                };
              }
            }
          } catch {
          }
          return fallbackList[idx];
        })
      ),
      1300,
      fallbackList
    );
    return enriched;
  } catch {
    return [];
  }
}

interface WikiSummary {
  title: string;
  extract: string;
  description?: string;
  url?: string;
}

async function fetchWikipediaSummary(query: string): Promise<WikiSummary | null> {
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`${query} company`)}&srlimit=1&format=json`;
    const sRes = await fetch(searchUrl, {
      signal: AbortSignal.timeout(1600),
      headers: { 'User-Agent': 'PredictXResearch/1.0 (https://github.com/Ajaykumar187/PredictX)' },
    });
    if (!sRes.ok) return null;
    const sJson: any = await sRes.json();
    const first = sJson?.query?.search?.[0];
    if (!first?.title) return null;

    const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(first.title.replace(/ /g, '_'))}`;
    const res = await fetch(sumUrl, {
      signal: AbortSignal.timeout(1600),
      headers: { 'User-Agent': 'PredictXResearch/1.0 (https://github.com/Ajaykumar187/PredictX)' },
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    if (!json?.extract) return null;
    return {
      title: String(json.title || first.title),
      extract: String(json.extract),
      description: json.description ? String(json.description) : undefined,
      url: json.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(first.title.replace(/ /g, '_'))}`,
    };
  } catch {
    return null;
  }
}

async function fetchLiveGoogleNewsRss(query: string, limit = 6): Promise<Array<{ title: string; publisher: string; link: string; time: number | null }>> {
  const key = `${query.trim().toLowerCase()}:${limit}`;
  const cached = liveNewsCache.get(key);
  if (cached && Date.now() - cached.at < LIVE_NEWS_TTL_MS) {
    return cached.data;
  }

  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} stock OR company`)}&hl=en-IN&gl=IN&ceid=IN:en`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(2200),
      headers: { 'User-Agent': BROWSER_UA },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items: Array<{ title: string; publisher: string; link: string; time: number | null }> = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) !== null && items.length < limit) {
      const block = m[1];
      const titleRaw = (block.match(/<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>/) || block.match(/<title>([\s\S]*?)<\/title>/))?.[1] || '';
      const link = (block.match(/<link>([\s\S]*?)<\/link>/))?.[1]?.trim() || '';
      const source = (block.match(/<source[^>]*>([\s\S]*?)<\/source>/))?.[1]?.trim() || 'Google News';
      const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/))?.[1]?.trim() || '';

      let title = titleRaw
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
      if (source && title.endsWith(` - ${source}`)) {
        title = title.slice(0, -(` - ${source}`).length).trim();
      }
      if (!title) continue;
      const parsedTime = pubDate ? Date.parse(pubDate) : NaN;
      items.push({
        title,
        publisher: source,
        link,
        time: Number.isFinite(parsedTime) ? parsedTime : null,
      });
    }
    if (items.length > 0) {
      liveNewsCache.set(key, { at: Date.now(), data: items });
    }
    return items;
  } catch {
    return [];
  }
}

function formatMoneyCompact(val: number | null | undefined, currency: string): string {
  if (val == null || !Number.isFinite(val) || val === 0) return 'Not disclosed';
  const isInr = currency === 'INR';
  if (isInr) {
    const cr = val / 1e7;
    if (Math.abs(cr) >= 1000) return `₹${(cr / 1000).toFixed(2)}K Cr`;
    if (Math.abs(cr) >= 1) return `₹${cr.toFixed(0)} Cr`;
    return `₹${val.toLocaleString('en-IN')}`;
  }
  const sym = currency === 'USD' ? '$' : `${currency} `;
  const abs = Math.abs(val);
  if (abs >= 1e12) return `${sym}${(val / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sym}${(val / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sym}${(val / 1e6).toFixed(1)}M`;
  return `${sym}${val.toLocaleString('en-US')}`;
}

function formatPct(raw: number | null | undefined): string {
  if (raw == null || !Number.isFinite(raw)) return 'Not disclosed';
  return `${(raw * 100).toFixed(1)}%`;
}

function splitSummarySentences(summary: string): string[] {
  return summary
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractSegmentsFromSummary(summary: string, sector: string, industry: string): CompanySegmentItem[] {
  const segMatch = summary.match(/operates through\s+([^.]+?)\s+segments?/i);
  if (segMatch?.[1]) {
    const rawList = segMatch[1]
      .replace(/\s+and\s+/gi, ', ')
      .split(',')
      .map((s) => s.replace(/^the\s+/i, '').trim())
      .filter((s) => s.length >= 2 && s.length <= 65);
    if (rawList.length > 0) {
      return rawList.slice(0, 5).map((seg) => ({
        segment: seg,
        description: `Core operating division reported in official company filings.`,
        shareApprox: '',
      }));
    }
  }
  if (industry && industry !== 'General') {
    return [
      {
        segment: industry,
        description: `Primary operating segment within the ${sector || 'listed equity'} sector.`,
        shareApprox: 'Primary',
      },
    ];
  }
  return [];
}

export async function fetchLivePublicCompanyProfile(
  rawCompany: string,
  activeStock?: ActiveStockContext | null
): Promise<{ status: number; payload: { ok: boolean; profile?: CompanyBusinessProfile; error?: string; code?: string } }> {
  const query = rawCompany.trim();
  const profileCacheKey = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cachedProfile = liveProfileCache.get(profileCacheKey);
  if (cachedProfile && Date.now() - cachedProfile.at < LIVE_PROFILE_TTL_MS) {
    return cachedProfile.data;
  }

  const activeMatches =
    activeStock?.symbol &&
    (query.toLowerCase() === activeStock.symbol.toLowerCase() ||
      (activeStock.longName && query.toLowerCase() === activeStock.longName.toLowerCase()));

  let tickerCandidate: YahooSearchCandidate | null = null;
  if (activeMatches && activeStock?.symbol) {
    const suffix = activeStock.market === 'NSE' ? '.NS' : activeStock.market === 'BSE' ? '.BO' : '';
    const mapped = KNOWN_ALIASES[activeStock.symbol.toLowerCase()];
    tickerCandidate = {
      symbol: mapped || `${activeStock.symbol.toUpperCase()}${suffix}`,
      longname: activeStock.longName || activeStock.symbol,
    };
  } else {
    tickerCandidate = await resolveCompanyTicker(query);
  }

  const yahooPromise = tickerCandidate?.symbol
    ? fetchYahooQuoteSummaryRaw(tickerCandidate.symbol)
    : Promise.resolve(null);
  const competitorsPromise = tickerCandidate?.symbol
    ? raceWithFallback(fetchYahooCompetitors(tickerCandidate.symbol), 2200, [])
    : Promise.resolve([]);

  const [yahooSummary, competitors] = await Promise.all([yahooPromise, competitorsPromise]);

  const hasYahooBusinessDesc = Boolean(
    yahooSummary?.summaryProfile?.longBusinessSummary || yahooSummary?.assetProfile?.longBusinessSummary
  );
  const wikiSummary = hasYahooBusinessDesc
    ? null
    : await raceWithFallback(fetchWikipediaSummary(tickerCandidate?.longname || query), 2000, null);

  if (!yahooSummary && !wikiSummary) {
    return {
      status: 404,
      payload: {
        ok: false,
        code: 'COMPANY_NOT_FOUND',
        error: `Could not locate live public company records for "${query}". Try searching with the full company name or ticker symbol (e.g. Eternal, Reliance, TCS, Nvidia).`,
      },
    };
  }

  const profile = yahooSummary?.summaryProfile || yahooSummary?.assetProfile || {};
  const stats = yahooSummary?.defaultKeyStatistics || {};
  const detail = yahooSummary?.summaryDetail || {};
  const fin = yahooSummary?.financialData || {};
  const priceObj = yahooSummary?.price || {};

  const currency = String(priceObj?.currency || (tickerCandidate?.symbol?.endsWith('.NS') || tickerCandidate?.symbol?.endsWith('.BO') ? 'INR' : 'USD'));
  const companyName = String(
    priceObj?.longName || priceObj?.shortName || wikiSummary?.title || tickerCandidate?.longname || query
  ).trim();
  const rawTicker = tickerCandidate?.symbol || 'Unlisted / Private';
  const cleanTicker = rawTicker.replace(/\.NS$/, ' (NSE)').replace(/\.BO$/, ' (BSE)');
  const sector = String(profile?.sector || tickerCandidate?.sector || wikiSummary?.description || 'Public Company').trim();
  const industry = String(profile?.industry || tickerCandidate?.industry || '').trim();
  const headquarters = [profile?.city, profile?.state, profile?.country].filter(Boolean).join(', ') || 'Not disclosed';

  const ceoName = profile?.companyOfficers?.[0]?.name || yahooSummary?.assetProfile?.companyOfficers?.[0]?.name;
  const employees =
    typeof profile?.fullTimeEmployees === 'number' && profile.fullTimeEmployees > 0
      ? `${profile.fullTimeEmployees.toLocaleString('en-IN')} employees`
      : '';
  const foundedAndLeadership = [ceoName ? `Leadership: ${ceoName}` : '', employees].filter(Boolean).join(' · ') || 'Not disclosed';

  const fullSummary = String(profile?.longBusinessSummary || wikiSummary?.extract || '').trim();
  const sentences = splitSummarySentences(fullSummary);

  const whatTheyMake =
    sentences.slice(0, 2).join(' ') ||
    wikiSummary?.extract ||
    `${companyName} operates in the ${sector}${industry ? ` (${industry})` : ''} industry.`;

  const remainingSentences = sentences.slice(2, 5).join(' ');
  const businessModelSummary =
    remainingSentences ||
    (wikiSummary?.extract && wikiSummary.extract !== fullSummary ? wikiSummary.extract : '') ||
    `${companyName} generates revenue through its core ${industry || sector} operations${headquarters !== 'Not disclosed' ? `, headquartered in ${headquarters}` : ''}.`;

  const revenueSegments = extractSegmentsFromSummary(fullSummary, sector, industry);

  const keyMetrics: CompanyMetricItem[] = [];
  const marketCap = detail?.marketCap?.raw ?? priceObj?.marketCap?.raw;
  const currentPrice = fin?.currentPrice?.raw ?? priceObj?.regularMarketPrice?.raw;
  const totalRevenue = fin?.totalRevenue?.raw;
  const profitMargins = fin?.profitMargins?.raw;
  const operatingMargins = fin?.operatingMargins?.raw;
  const roe = fin?.returnOnEquity?.raw;
  const debtToEquity = fin?.debtToEquity?.raw;
  const trailingPE = detail?.trailingPE?.raw ?? fin?.trailingPE?.raw;
  const revenueGrowth = fin?.revenueGrowth?.raw;

  if (currentPrice != null) {
    const sym = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : `${currency} `;
    keyMetrics.push({
      label: 'Share Price',
      value: `${sym}${Number(currentPrice).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
      note: 'Live Yahoo Finance',
    });
  }
  if (marketCap != null) {
    keyMetrics.push({
      label: 'Market Cap',
      value: formatMoneyCompact(marketCap, currency),
      note: currency,
    });
  }
  if (totalRevenue != null) {
    keyMetrics.push({
      label: 'Total Revenue (TTM)',
      value: formatMoneyCompact(totalRevenue, currency),
      note: revenueGrowth != null ? `YoY Growth: ${formatPct(revenueGrowth)}` : 'Trailing 12M',
    });
  }
  if (profitMargins != null) {
    keyMetrics.push({
      label: 'Net Profit Margin',
      value: formatPct(profitMargins),
      note: operatingMargins != null ? `Operating: ${formatPct(operatingMargins)}` : 'TTM',
    });
  }
  if (trailingPE != null && Number.isFinite(trailingPE)) {
    keyMetrics.push({
      label: 'P/E Ratio',
      value: `${Number(trailingPE).toFixed(1)}x`,
      note: stats?.priceToBook?.raw ? `P/B: ${Number(stats.priceToBook.raw).toFixed(1)}x` : 'Trailing',
    });
  }
  if (roe != null) {
    keyMetrics.push({
      label: 'Return on Equity',
      value: formatPct(roe),
      note: debtToEquity != null ? `Debt/Equity: ${Number(debtToEquity).toFixed(1)}%` : 'TTM',
    });
  } else if (debtToEquity != null) {
    keyMetrics.push({
      label: 'Debt / Equity',
      value: `${Number(debtToEquity).toFixed(1)}%`,
      note: 'Latest balance sheet',
    });
  }

  const keyStrengths: string[] = [];
  const keyRisks: string[] = [];
  if (revenueGrowth != null && revenueGrowth > 0.08) {
    keyStrengths.push(`Healthy top-line momentum with ${formatPct(revenueGrowth)} YoY revenue growth.`);
  }
  if (operatingMargins != null && operatingMargins > 0.12) {
    keyStrengths.push(`Solid operating profitability at ${formatPct(operatingMargins)} operating margin.`);
  }
  if (roe != null && roe > 0.14) {
    keyStrengths.push(`Strong capital efficiency with ${formatPct(roe)} Return on Equity.`);
  }
  if (debtToEquity != null && debtToEquity < 40) {
    keyStrengths.push(`Conservative balance sheet leverage (Debt/Equity at ${Number(debtToEquity).toFixed(1)}%).`);
  }
  if (revenueSegments.length >= 2) {
    keyStrengths.push(`Diversified across ${revenueSegments.length} reported operating segments.`);
  }

  if (trailingPE != null && trailingPE > 45) {
    keyRisks.push(`Premium valuation multiple (Trailing P/E ${Number(trailingPE).toFixed(1)}x) leaves less margin for earnings misses.`);
  }
  if (profitMargins != null && profitMargins < 0.05) {
    keyRisks.push(`Thin net profit margin (${formatPct(profitMargins)}) makes earnings sensitive to cost pressures.`);
  }
  if (debtToEquity != null && debtToEquity > 100) {
    keyRisks.push(`Elevated leverage with Debt/Equity at ${Number(debtToEquity).toFixed(1)}%.`);
  }
  if (revenueGrowth != null && revenueGrowth < 0) {
    keyRisks.push(`Recent revenue contraction (${formatPct(revenueGrowth)} YoY) warrants monitoring.`);
  }

  const sources: GroundingSource[] = [];
  if (tickerCandidate?.symbol) {
    sources.push({
      title: `Yahoo Finance — ${tickerCandidate.symbol}`,
      uri: `https://finance.yahoo.com/quote/${encodeURIComponent(tickerCandidate.symbol)}`,
    });
  }
  if (profile?.website && /^https?:\/\//i.test(profile.website)) {
    sources.push({ title: `${companyName} Official Website`, uri: profile.website });
  }
  if (wikiSummary?.url) {
    sources.push({ title: `Wikipedia — ${wikiSummary.title}`, uri: wikiSummary.url });
  }

  const data: CompanyBusinessProfile = {
    companyName,
    ticker: cleanTicker,
    sector: industry ? `${sector} · ${industry}` : sector,
    headquarters,
    foundedAndLeadership,
    whatTheyMake,
    businessModelSummary,
    revenueSegments,
    keyMetrics,
    majorCompetitors: competitors,
    keyStrengths: keyStrengths.slice(0, 3),
    keyRisks: keyRisks.slice(0, 3),
    sources,
    model: 'Live Market Data (Yahoo Finance & Wikipedia)',
    generatedAt: new Date().toISOString(),
  };

  const result = { status: 200, payload: { ok: true, profile: data } };
  liveProfileCache.set(profileCacheKey, { at: Date.now(), data: result });
  return result;
}

function inferHeadlineImpact(title: string): NewsSummaryPoint['impact'] {
  const t = title.toLowerCase();
  if (/\b(surge|soar|jump|rally|gain|beat|record|profit rises|order win|expansion|upgrade|buy|growth|acquisition|launch|partnership|dividend|promoters buy)\b/.test(t)) {
    return 'Positive';
  }
  if (/\b(fall|drop|plunge|slump|loss|decline|downgrade|sell|penalty|probe|lawsuit|cut|miss|warning|fraud|resign|debt concern)\b/.test(t)) {
    return 'Negative';
  }
  return 'Neutral';
}

export async function buildLivePublicNewsSummary(params: {
  symbol: string;
  companyName?: string;
  market?: string;
  headlines?: HeadlineInput[];
}): Promise<{
  status: number;
  payload: { ok: boolean; summary?: ActiveStockNewsSummary; error?: string; code?: string };
}> {
  const symbol = String(params.symbol || '').trim().toUpperCase();
  const companyName = String(params.companyName || symbol).trim();
  const market = String(params.market || 'NSE').trim().toUpperCase();

  let cleanHeadlines = (Array.isArray(params.headlines) ? params.headlines : [])
    .filter((h) => h && typeof h.title === 'string' && h.title.trim().length > 4)
    .map((h) => ({
      title: h.title.trim(),
      publisher: String(h.publisher || 'Market News').trim(),
      link: typeof h.link === 'string' && /^https?:\/\//i.test(h.link) ? h.link.trim() : '',
      time: typeof h.time === 'number' && Number.isFinite(h.time) ? h.time : null,
    }));

  if (cleanHeadlines.length < 3) {
    const liveRss = await fetchLiveGoogleNewsRss(companyName || symbol, 8);
    const seen = new Set(cleanHeadlines.map((h) => h.title.toLowerCase()));
    for (const item of liveRss) {
      if (!seen.has(item.title.toLowerCase())) {
        cleanHeadlines.push(item);
        seen.add(item.title.toLowerCase());
      }
    }
  }

  if (cleanHeadlines.length === 0) {
    return {
      status: 404,
      payload: {
        ok: false,
        code: 'NO_HEADLINES',
        error: `No recent live news headlines were found for ${companyName} (${symbol}) right now.`,
      },
    };
  }

  const topThree = cleanHeadlines.slice(0, 3);
  const points: NewsSummaryPoint[] = topThree.map((h) => {
    const impact = inferHeadlineImpact(h.title);
    const dateLabel = h.time
      ? new Date(h.time > 1e12 ? h.time : h.time * 1000).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : 'Recent';
    return {
      headline: h.title.length > 88 ? `${h.title.slice(0, 85)}…` : h.title,
      summary: `Reported by ${h.publisher} (${dateLabel}): ${h.title}`,
      impact,
      sourcePublisher: h.publisher,
      sourceUrl: h.link,
    };
  });

  const pos = points.filter((p) => p.impact === 'Positive').length;
  const neg = points.filter((p) => p.impact === 'Negative').length;
  const overallTone: ActiveStockNewsSummary['overallTone'] =
    pos > neg && pos >= 2 ? 'Positive' : neg > pos && neg >= 2 ? 'Cautious' : pos > 0 && neg > 0 ? 'Mixed' : 'Neutral';

  const sources: GroundingSource[] = topThree
    .filter((h) => h.link)
    .map((h) => ({ title: h.publisher, uri: h.link }));

  return {
    status: 200,
    payload: {
      ok: true,
      summary: {
        companyName,
        symbol,
        market,
        overallTone,
        headlineCount: cleanHeadlines.length,
        points,
        headlinesUsed: cleanHeadlines.slice(0, 6),
        sources,
        model: 'Live News Feed (Google Finance)',
        generatedAt: new Date().toISOString(),
      },
    },
  };
}

function extractCompanyCandidateFromChat(text: string, activeStock?: ActiveStockContext | null): string | null {
  const q = text.trim();

  const lower = q.toLowerCase();
  for (const alias of Object.keys(KNOWN_ALIASES).sort((a, b) => b.length - a.length)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
      return alias;
    }
  }

  const patterns: RegExp[] = [
    /(?:business|bussiness|model|products?|competitors?|rivals?|details|info|information|overview|summary|about|news|updates?)\s+(?:of|for|about|on)\s+([a-z0-9&.,'\-\s]{2,45})/i,
    /what\s+(?:does|do)\s+([a-z0-9&.,'\-\s]{2,45}?)\s+(?:make|made|manufacture|produce|sell|do|build)/i,
    /(?:tell\s+me\s+about|explain|research|analyze|who\s+is|what\s+is)\s+([a-z0-9&.,'\-\s]{2,45})/i,
  ];

  const stopWords = new Set(['the', 'this', 'that', 'their', 'there', 'its', 'it', 'a', 'an', 'company', 'stock', 'share', 'market', 'my', 'our']);
  for (const re of patterns) {
    const m = q.match(re);
    if (m?.[1]) {
      const cleaned = m[1]
        .replace(/[?!.,]+$/g, '')
        .replace(/\b(company|stock|share|shares|business|bussiness|model|metrics|competitors?|rivals?|today|now)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const tokens = cleaned.toLowerCase().split(/\s+/).filter((t) => t && !stopWords.has(t));
      if (tokens.length > 0 && cleaned.length >= 2) {
        return cleaned;
      }
    }
  }

  const words = q.replace(/[?!.,]+/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 1 && words.length <= 4 && !/^(hi|hello|hey|thanks|thank you|help|ok|okay)$/i.test(q)) {
    return q.replace(/[?!.,]+/g, '').trim();
  }

  if (activeStock?.longName || activeStock?.symbol) {
    return activeStock.longName || activeStock.symbol || null;
  }
  return null;
}

export async function answerChatWithLivePublicData(params: {
  messages: ChatTurnMessage[];
  activeStock?: ActiveStockContext | null;
  fallbackReason?: 'missing_key' | 'gemini_busy';
}): Promise<{ text: string; sources: GroundingSource[]; model: string; foundLiveRecord: boolean }> {
  const lastUserMsg = [...params.messages].reverse().find((m) => m.role === 'user')?.text?.trim() || '';
  const isVercel = !!process.env.VERCEL;
  const isBusyFallback = params.fallbackReason === 'gemini_busy';
  const setupHint = isBusyFallback
    ? 'Live Market Engine (Yahoo Finance & Wikipedia) — Gemini free-tier servers are temporarily experiencing high demand, so live public market data was fetched directly.'
    : isVercel
      ? 'Live Market Engine (Yahoo Finance & Wikipedia). To enable full conversational Gemini AI, add `GEMINI_API_KEY` in Vercel Project Settings → Environment Variables and redeploy.'
      : 'Live Market Engine (Yahoo Finance & Wikipedia). To enable full conversational Gemini AI, add `GEMINI_API_KEY` in Settings > Secrets (or Vercel Environment Variables).';
  const modelLabel = isBusyFallback
    ? 'Live Market Data (Yahoo Finance & Wikipedia — Gemini 503 fallback)'
    : 'Live Market Data (Yahoo Finance & Wikipedia)';

  const isPatternSummaryAsk =
    /\b(visible chart pattern|summarize.*pattern|pattern summary|candlestick.*pattern)\b/i.test(lastUserMsg);
  const isChartExplainAsk =
    isPatternSummaryAsk ||
    /\b(chart|charts|candlestick|candle|pattern|patterns|technical|indicator|rsi|macd|sma|bollinger|supertrend|चार्ट|ग्राफ)\b/i.test(
      lastUserMsg
    );

  if (isChartExplainAsk && params.activeStock?.symbol && typeof params.activeStock.latestPrice === 'number') {
    const s = params.activeStock;
    const curr = s.currencySymbol || (s.market === 'US' ? '$' : '₹');
    const fmt = (n?: number | null) =>
      typeof n === 'number' && Number.isFinite(n) ? `${curr}${n.toFixed(2)}` : '—';
    const price = s.latestPrice!;
    const chgPct = typeof s.changePct === 'number' ? `${s.changePct >= 0 ? '+' : ''}${s.changePct.toFixed(2)}%` : '';

    if (isPatternSummaryAsk) {
      const detected = Array.isArray(s.patterns) ? s.patterns.filter(Boolean) : [];
      const bullishCount = detected.filter((p) => /bullish|hammer|morning star/i.test(p)).length;
      const bearishCount = detected.filter((p) => /bearish|shooting star|evening star/i.test(p)).length;
      const biasLabel =
        bullishCount > bearishCount
          ? 'bullish leaning'
          : bearishCount > bullishCount
          ? 'bearish leaning'
          : detected.length > 0
          ? 'mixed / indecisive'
          : typeof s.sma20 === 'number' && price >= s.sma20
          ? 'steady above short-term trend support'
          : 'cautious / consolidating';

      const rsiClause =
        typeof s.rsi14 === 'number'
          ? `RSI(14) at ${s.rsi14.toFixed(1)} reflects ${s.rsi14 >= 65 ? 'strong upward momentum approaching overbought territory' : s.rsi14 <= 35 ? 'oversold pressure where reversal candles carry extra weight' : 'balanced momentum'}.`
          : '';
      const maClause =
        typeof s.sma20 === 'number'
          ? `Price (${fmt(price)}) is currently trading ${price >= s.sma20 ? 'above' : 'below'} its 20-period average (${fmt(s.sma20)})${typeof s.sma50 === 'number' ? ` and ${price >= s.sma50 ? 'above' : 'below'} SMA50 (${fmt(s.sma50)})` : ''}.`
          : '';

      const patternLines: string[] = [
        `### ${s.longName || s.symbol} (${s.symbol}) — Visible Chart Pattern Summary (${s.chartTimeframe || 'Daily'} · ${s.chartType || 'Candlestick'})`,
        '',
        detected.length > 0
          ? `Across the recent visible sessions, **${detected.length} candlestick pattern${detected.length > 1 ? 's' : ''}** ${detected.length > 1 ? 'have' : 'has'} appeared, giving the chart a **${biasLabel}** price-action tone:`
          : `No classic single or multi-candle reversal patterns (such as Doji, Hammer, Engulfing, or Star formations) are flagged across the latest visible sessions, suggesting a **${biasLabel}** price-action structure rather than an abrupt reversal setup.`,
        ...(detected.length > 0 ? ['', ...detected.map((p) => `- **${p}**`)] : []),
        '',
        '**Context & Confirmation**',
        ...[
          maClause && `- ${maClause}`,
          rsiClause && `- ${rsiClause}`,
          s.dayLow != null && s.dayHigh != null
            ? `- **Key Levels to Watch:** Immediate intraday/recent candle range sits between **${fmt(s.dayLow)}** (support) and **${fmt(s.dayHigh)}** (resistance)${s.pivotP != null ? `, with Pivot at **${fmt(s.pivotP)}**` : ''}.`
            : '',
        ].filter(Boolean),
        '',
        `*${setupHint}*`,
      ];

      return {
        text: patternLines.join('\n'),
        sources: [],
        model: modelLabel,
        foundLiveRecord: true,
      };
    }

    const trendNotes: string[] = [];
    if (typeof s.sma20 === 'number') {
      trendNotes.push(
        `Price (${fmt(price)}) is **${price >= s.sma20 ? 'above' : 'below'} SMA20** (${fmt(s.sma20)}) — ${price >= s.sma20 ? 'short-term bullish' : 'short-term pressure'}`
      );
    }
    if (typeof s.sma50 === 'number') {
      trendNotes.push(
        `Price is **${price >= s.sma50 ? 'above' : 'below'} SMA50** (${fmt(s.sma50)})${typeof s.sma200 === 'number' ? ` & **${price >= s.sma200 ? 'above' : 'below'} SMA200** (${fmt(s.sma200)})` : ''}`
      );
    }
    if (typeof s.bbUpper === 'number' && typeof s.bbLower === 'number') {
      const pos =
        price >= s.bbUpper * 0.99
          ? 'near upper Bollinger band (overextended zone)'
          : price <= s.bbLower * 1.01
          ? 'near lower Bollinger band (oversold support zone)'
          : 'inside the Bollinger channel';
      trendNotes.push(`**Bollinger Bands:** ${fmt(s.bbLower)} – ${fmt(s.bbUpper)} (${pos})`);
    }
    if (typeof s.supertrend === 'number') {
      trendNotes.push(
        `**Supertrend:** ${fmt(s.supertrend)} (${price >= s.supertrend ? 'bullish support below price' : 'bearish resistance above price'})`
      );
    }
    if (typeof s.rsi14 === 'number') {
      const rsiZone = s.rsi14 >= 70 ? 'Overbought' : s.rsi14 <= 30 ? 'Oversold' : s.rsi14 >= 55 ? 'Bullish momentum' : s.rsi14 <= 45 ? 'Weak momentum' : 'Neutral';
      trendNotes.push(`**RSI(14):** ${s.rsi14.toFixed(1)} (${rsiZone})`);
    }
    if (typeof s.macd === 'number') {
      const macdBias = typeof s.macdHist === 'number' ? (s.macdHist >= 0 ? 'Positive/Bullish histogram' : 'Negative/Bearish histogram') : '';
      trendNotes.push(
        `**MACD:** ${s.macd.toFixed(2)}${typeof s.macdSignal === 'number' ? ` vs Signal ${s.macdSignal.toFixed(2)}` : ''}${macdBias ? ` (${macdBias})` : ''}`
      );
    }

    const lines: string[] = [
      `### ${s.longName || s.symbol} (${s.symbol} · ${s.market || 'NSE'}) — Overview & Chart Explanation`,
      '',
      '**1) Stock Overview**',
      `- **Live Price:** ${fmt(price)}${chgPct ? ` (${chgPct} today)` : ''}${s.signal ? ` · **Signal:** ${s.signal}` : ''}`,
      ...(s.sector ? [`- **Sector:** ${s.sector}`] : []),
      ...(s.dayOpen != null && s.dayHigh != null && s.dayLow != null
        ? [`- **Latest Candle:** Open ${fmt(s.dayOpen)} · High ${fmt(s.dayHigh)} · Low ${fmt(s.dayLow)} · Close ${fmt(price)}`]
        : []),
      ...(s.week52Low != null && s.week52High != null
        ? [`- **52-Week Range:** ${fmt(s.week52Low)} – ${fmt(s.week52High)}`]
        : []),
      '',
      `**2) Chart & Technical Explanation (${s.chartTimeframe || 'Daily'} · ${s.chartType || 'Candlestick'})**`,
      ...trendNotes.map((t) => `- ${t}`),
      ...(s.pivotP != null || (s.fib382 != null && s.fib618 != null)
        ? [
            `- **Key Levels:**${s.pivotP != null ? ` Pivot ${fmt(s.pivotP)}` : ''}${s.fib382 != null && s.fib618 != null ? ` · Fib 38.2% ${fmt(s.fib382)} / 61.8% ${fmt(s.fib618)}` : ''}`,
          ]
        : []),
      ...(Array.isArray(s.patterns) && s.patterns.length > 0
        ? [`- **Detected Candlestick Patterns:** ${s.patterns.join(', ')}`]
        : ['- **Candlestick Patterns:** No major classic reversal pattern flagged in the latest sessions.']),
      '',
      `*${setupHint}*`,
    ];

    return {
      text: lines.join('\n'),
      sources: [],
      model: modelLabel,
      foundLiveRecord: true,
    };
  }

  if (/^(hi|hello|hey|namaste|good morning|good evening)\b/i.test(lastUserMsg) && lastUserMsg.split(/\s+/).length <= 4) {
    const activeLine = params.activeStock?.symbol
      ? `Currently active stock: **${params.activeStock.longName || params.activeStock.symbol}** (${params.activeStock.symbol}).`
      : '';
    return {
      text: `Hello! Ask me about any company's business, what they make, key financial metrics, competitors, or latest news — for example: *"What is the business of Eternal?"* or *"Reliance Industries competitors & metrics"*. ${activeLine}\n\n*${setupHint}*`,
      sources: [],
      model: modelLabel,
      foundLiveRecord: true,
    };
  }

  const vsMatch = lastUserMsg.match(/\b(?:compare\s+)?([a-z0-9&.\-\s]{2,32}?)\s+(?:vs\.?|versus)\s+([a-z0-9&.\-\s]{2,32}?)(?:\s+(?:on|for|in|stock|stocks|shares|business|metrics|margins)\b|[?!.,]|$)/i);
  if (vsMatch?.[1] && vsMatch?.[2]) {
    const leftName = vsMatch[1].replace(/\b(compare|between)\b/gi, '').trim();
    const rightName = vsMatch[2].trim();
    if (leftName && rightName) {
      const [leftRes, rightRes] = await Promise.all([
        fetchLivePublicCompanyProfile(leftName, params.activeStock),
        fetchLivePublicCompanyProfile(rightName, params.activeStock),
      ]);
      if (leftRes.payload.ok && leftRes.payload.profile && rightRes.payload.ok && rightRes.payload.profile) {
        const a = leftRes.payload.profile;
        const b = rightRes.payload.profile;
        const metricLabels = Array.from(
          new Set([...a.keyMetrics.map((m) => m.label), ...b.keyMetrics.map((m) => m.label)])
        ).slice(0, 6);
        const lines: string[] = [
          `### ${a.companyName} (${a.ticker}) vs ${b.companyName} (${b.ticker})`,
          `**Sectors:** ${a.sector} vs ${b.sector}`,
          '',
          '| Metric | ' + a.companyName + ' | ' + b.companyName + ' |',
          '| --- | --- | --- |',
          ...metricLabels.map((lbl) => {
            const av = a.keyMetrics.find((m) => m.label === lbl)?.value || '—';
            const bv = b.keyMetrics.find((m) => m.label === lbl)?.value || '—';
            return `| ${lbl} | ${av} | ${bv} |`;
          }),
          '',
          `**${a.companyName}:** ${a.whatTheyMake}`,
          '',
          `**${b.companyName}:** ${b.whatTheyMake}`,
          '',
          `*${setupHint}*`,
        ];
        return {
          text: lines.join('\n'),
          sources: [...a.sources, ...b.sources].slice(0, 6),
          model: modelLabel,
          foundLiveRecord: true,
        };
      }
    }
  }

  const companyCandidate = extractCompanyCandidateFromChat(lastUserMsg, params.activeStock);
  if (!companyCandidate) {
    return {
      text: `Please include a company name or ticker symbol (for example: **Eternal**, **Tata Motors**, **Reliance**, **TCS**, or **Nvidia**) so I can pull its live business overview, financial metrics, competitors, and latest headlines.\n\n*${setupHint}*`,
      sources: [],
      model: modelLabel,
      foundLiveRecord: false,
    };
  }

  const [profileRes, liveNews] = await Promise.all([
    fetchLivePublicCompanyProfile(companyCandidate, params.activeStock),
    raceWithFallback(fetchLiveGoogleNewsRss(companyCandidate, 3), 1300, []),
  ]);

  if (!profileRes.payload.ok || !profileRes.payload.profile) {
    return {
      text: `I could not find live public market records for **${companyCandidate}**. Try typing the exact NSE/BSE/US company name or ticker symbol (e.g. **Eternal**, **Zomato**, **Tata Motors**, **Infosys**, **Nvidia**).\n\n*${setupHint}*`,
      sources: [],
      model: modelLabel,
      foundLiveRecord: false,
    };
  }

  const p = profileRes.payload.profile;
  const lines: string[] = [];
  lines.push(`### ${p.companyName} (${p.ticker})`);
  lines.push(`**Sector:** ${p.sector}${p.headquarters !== 'Not disclosed' ? ` · **HQ:** ${p.headquarters}` : ''}`);
  lines.push('');
  lines.push(`**What They Make & Business Overview**`);
  lines.push(p.whatTheyMake);
  if (p.businessModelSummary && p.businessModelSummary !== p.whatTheyMake) {
    lines.push('');
    lines.push(p.businessModelSummary);
  }

  if (p.revenueSegments.length > 0) {
    lines.push('');
    lines.push('**Key Operating Segments**');
    for (const seg of p.revenueSegments) {
      lines.push(`- **${seg.segment}**`);
    }
  }

  if (p.keyMetrics.length > 0) {
    lines.push('');
    lines.push('**Live Key Metrics**');
    lines.push('| Metric | Value | Note |');
    lines.push('| --- | --- | --- |');
    for (const m of p.keyMetrics) {
      lines.push(`| ${m.label} | ${m.value} | ${m.note || '—'} |`);
    }
  }

  if (p.majorCompetitors.length > 0) {
    lines.push('');
    lines.push('**Major Listed Peers / Competitors**');
    for (const c of p.majorCompetitors.slice(0, 5)) {
      lines.push(`- **${c.name}** (${c.ticker}) — ${c.positioning}`);
    }
  }

  if (liveNews.length > 0) {
    lines.push('');
    lines.push('**Latest Headlines**');
    for (const n of liveNews) {
      lines.push(`- ${n.title} *(${n.publisher})*`);
    }
  }

  lines.push('');
  lines.push(`*${setupHint}*`);

  return {
    text: lines.join('\n'),
    sources: p.sources,
    model: modelLabel,
    foundLiveRecord: true,
  };
}
