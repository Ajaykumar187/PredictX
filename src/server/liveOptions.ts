import angelOptionsMap from './angelOptionsMap.js';

const MON_NUM: Record<string, string> = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
};
const MON_STR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const NSE_INDEX_SYMBOLS = new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY']);
export const BSE_INDEX_SYMBOLS = new Set(['SENSEX']);

const ALIAS_TO_CANONICAL: Record<string, string> = {
  'NIFTY 50': 'NIFTY',
  NIFTY50: 'NIFTY',
  NSEI: 'NIFTY',
  'BANK NIFTY': 'BANKNIFTY',
  NSEBANK: 'BANKNIFTY',
  'NIFTY BANK': 'BANKNIFTY',
  'FIN NIFTY': 'FINNIFTY',
  NIFTY_FIN_SERVICE: 'FINNIFTY',
  'NIFTY FIN SERVICE': 'FINNIFTY',
  'MIDCAP NIFTY': 'MIDCPNIFTY',
  'NIFTY MID SELECT': 'MIDCPNIFTY',
  BSESN: 'SENSEX',
  'BSE SENSEX': 'SENSEX',
  TATAMOTORS: 'TMPV',
  ZOMATO: 'ETERNAL',
};

const NSE_INDEX_QUOTE_NAME: Record<string, string[]> = {
  NIFTY: ['NIFTY 50'],
  BANKNIFTY: ['NIFTY BANK'],
  FINNIFTY: ['NIFTY FINANCIAL SERVICES', 'NIFTY FIN SERVICE'],
  MIDCPNIFTY: ['NIFTY MIDCAP SELECT'],
};

const GROWW_SLUG_MAP: Record<string, { slug: string; type: 'NSE_IDX' | 'BSE_IDX' | 'NSE_EQ'; spotKey: string }> = {
  NIFTY: { slug: 'nifty', type: 'NSE_IDX', spotKey: 'NIFTY' },
  BANKNIFTY: { slug: 'nifty-bank', type: 'NSE_IDX', spotKey: 'BANKNIFTY' },
  FINNIFTY: { slug: 'nifty-financial-services', type: 'NSE_IDX', spotKey: 'CNXFINANCE' },
  MIDCPNIFTY: { slug: 'nifty-midcap-select', type: 'NSE_IDX', spotKey: 'NIFTYMIDCAPSELECT' },
  SENSEX: { slug: 'sp-bse-sensex', type: 'BSE_IDX', spotKey: 'SENSEX' },
  RELIANCE: { slug: 'reliance-industries-ltd', type: 'NSE_EQ', spotKey: 'RELIANCE' },
  TCS: { slug: 'tata-consultancy-services-ltd', type: 'NSE_EQ', spotKey: 'TCS' },
  INFY: { slug: 'infosys-ltd', type: 'NSE_EQ', spotKey: 'INFY' },
  HDFCBANK: { slug: 'hdfc-bank-ltd', type: 'NSE_EQ', spotKey: 'HDFCBANK' },
  ICICIBANK: { slug: 'icici-bank-ltd', type: 'NSE_EQ', spotKey: 'ICICIBANK' },
  SBIN: { slug: 'state-bank-of-india', type: 'NSE_EQ', spotKey: 'SBIN' },
  BHARTIARTL: { slug: 'bharti-airtel-ltd', type: 'NSE_EQ', spotKey: 'BHARTIARTL' },
  ITC: { slug: 'itc-ltd', type: 'NSE_EQ', spotKey: 'ITC' },
  LT: { slug: 'larsen-toubro-ltd', type: 'NSE_EQ', spotKey: 'LT' },
  AXISBANK: { slug: 'axis-bank-ltd', type: 'NSE_EQ', spotKey: 'AXISBANK' },
  KOTAKBANK: { slug: 'kotak-mahindra-bank-ltd', type: 'NSE_EQ', spotKey: 'KOTAKBANK' },
  TATAMOTORS: { slug: 'tata-motors-ltd', type: 'NSE_EQ', spotKey: 'TMPV' },
  TMPV: { slug: 'tata-motors-ltd', type: 'NSE_EQ', spotKey: 'TMPV' },
  BAJFINANCE: { slug: 'bajaj-finance-ltd', type: 'NSE_EQ', spotKey: 'BAJFINANCE' },
  MARUTI: { slug: 'maruti-suzuki-india-ltd', type: 'NSE_EQ', spotKey: 'MARUTI' },
  SUNPHARMA: { slug: 'sun-pharmaceutical-industries-ltd', type: 'NSE_EQ', spotKey: 'SUNPHARMA' },
  ADANIENT: { slug: 'adani-enterprises-ltd', type: 'NSE_EQ', spotKey: 'ADANIENT' },
};

const DEFAULT_LOT_SIZES: Record<string, number> = {
  NIFTY: 65,
  BANKNIFTY: 30,
  FINNIFTY: 60,
  MIDCPNIFTY: 120,
  SENSEX: 25,
  RELIANCE: 500,
  TCS: 225,
  INFY: 400,
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export function canonicalOptionSymbol(raw: string): string {
  const up = raw.trim().toUpperCase().replace(/\.(NS|BO)$/, '').replace(/^\^/, '');
  return ALIAS_TO_CANONICAL[up] || up;
}

export function nseExpiryToIso(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const m = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(trimmed);
  if (!m) return trimmed;
  const mon = MON_NUM[m[2].toUpperCase()];
  return mon ? `${m[3]}-${mon}-${m[1]}` : trimmed;
}

export function isoToNseExpiry(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').slice(0, 10));
  if (!m) return iso;
  const monthIdx = Number(m[2]) - 1;
  const mon = MON_STR[monthIdx];
  return mon ? `${m[3]}-${mon}-${m[1]}` : iso;
}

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
  }
  const t = 1.0 / (1.0 - p * x);
  return c * Math.exp((-x * x) / 2.0) * t * (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
}

function normPDF(x: number): number {
  return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * x * x);
}

export function yearsToExpiryIso(expiry: string): number {
  if (!expiry) return 5 / 365;
  const iso = nseExpiryToIso(expiry);
  const d = /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T15:30:00+05:30`) : new Date(expiry);
  if (isNaN(d.getTime())) return 5 / 365;
  const ms = d.getTime() - Date.now();
  return Math.max(ms / (365 * 24 * 3600 * 1000), 0.5 / 365);
}

export function computeBSGreeks(
  spot: number,
  strike: number,
  ltp: number,
  isCall: boolean,
  timeYears: number = 5 / 365,
  ivOverridePct?: number,
  r: number = 0.07
): { iv: number; delta: number; theta: number } {
  const S = Math.max(1, spot);
  const K = Math.max(1, strike);
  const T = Math.max(0.001, timeYears);
  let iv = ivOverridePct && ivOverridePct > 0 ? Math.max(0.02, Math.min(2.5, ivOverridePct / 100)) : 0.15;
  if (!(ivOverridePct && ivOverridePct > 0) && ltp > 0) {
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
    iv: ivOverridePct && ivOverridePct > 0 ? Math.round(ivOverridePct * 10) / 10 : Math.round(iv * 1000) / 10,
    delta: Math.round(delta * 100) / 100,
    theta: Math.round(theta * 10) / 10,
  };
}

export interface LiveExchangeChainRow {
  strike: number;
  callOI: number;
  callChangeOI: number;
  callChangeOIPct: number;
  callHasOiChange: boolean;
  callVol: number;
  callLTP: number;
  callLTPChange: number;
  callLTPChangePct: number;
  callIV: number;
  callDelta: number;
  callTheta: number;
  putLTP: number;
  putLTPChange: number;
  putLTPChangePct: number;
  putIV: number;
  putDelta: number;
  putTheta: number;
  putVol: number;
  putOI: number;
  putChangeOI: number;
  putChangeOIPct: number;
  putHasOiChange: boolean;
  isATM: boolean;
}

export interface LiveExchangeOptionChainPayload {
  success: true;
  symbol: string;
  spotPrice: number;
  dayChange: number;
  dayChangePerc: number;
  atmStrike: number;
  strikeStep: number;
  pcr: number;
  totalCallOI: number;
  totalPutOI: number;
  totalCallChangeOI: number;
  totalPutChangeOI: number;
  maxPain: number;
  aiSignal: { signal: 'BUY CALL' | 'BUY PUT' | 'WATCH' | 'NO TRADE'; confidence: number; reason: string };
  chain: LiveExchangeChainRow[];
  expiries: string[];
  currentExpiry: string;
  expiryLotSize: number;
  oiChangeReady: boolean;
  isLiveFeed: true;
  spotSynced: true;
  source: string;
  fetchedAt: string;
  extraQuotes?: Record<string, LiveExchangeChainRow>;
}

export interface RawStrikeSide {
  oi: number;
  oiChg: number;
  oiChgPct: number;
  hasOiChg: boolean;
  vol: number;
  ltp: number;
  chg: number;
  chgPct: number;
  iv: number | null;
}

export interface RawExchangeStrike {
  strike: number;
  ce: RawStrikeSide;
  pe: RawStrikeSide;
}

function finalizeExchangePayload(params: {
  symbol: string;
  source: string;
  spotPrice: number;
  dayChange: number;
  dayChangePerc: number;
  expiries: string[];
  currentExpiry: string;
  lotSize: number;
  allRows: RawExchangeStrike[];
  window: number;
  extraStrikes?: number[];
}): LiveExchangeOptionChainPayload {
  const { symbol, source, spotPrice, dayChange, dayChangePerc, expiries, currentExpiry, lotSize, allRows, window, extraStrikes } = params;
  const sorted = [...allRows].sort((a, b) => a.strike - b.strike);

  let atmIdx = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (Math.abs(sorted[i].strike - spotPrice) < Math.abs(sorted[atmIdx].strike - spotPrice)) {
      atmIdx = i;
    }
  }
  const atmStrike = sorted[atmIdx]?.strike ?? spotPrice;
  const slice = sorted.slice(Math.max(0, atmIdx - window), atmIdx + window + 1);

  const centerLocal = Math.min(window, atmIdx);
  const center = slice.slice(Math.max(0, centerLocal - 4), centerLocal + 5);
  const gaps = center.slice(1).map((r, i) => r.strike - center[i].strike).filter((g) => g > 0).sort((a, b) => a - b);
  const strikeStep = gaps.length ? gaps[0] : 50;

  let fullCallOI = 0;
  let fullPutOI = 0;
  let fullCallChgOI = 0;
  let fullPutChgOI = 0;
  for (const r of sorted) {
    fullCallOI += r.ce.oi;
    fullPutOI += r.pe.oi;
    fullCallChgOI += r.ce.oiChg;
    fullPutChgOI += r.pe.oiChg;
  }

  const painPool = sorted.slice(Math.max(0, atmIdx - 25), atmIdx + 26);
  let minPain = Infinity;
  let maxPain = atmStrike;
  for (const cand of painPool) {
    let pain = 0;
    for (const o of painPool) {
      if (cand.strike > o.strike) pain += (cand.strike - o.strike) * o.ce.oi;
      else if (cand.strike < o.strike) pain += (o.strike - cand.strike) * o.pe.oi;
    }
    if (pain < minPain) {
      minPain = pain;
      maxPain = cand.strike;
    }
  }

  const T = yearsToExpiryIso(currentExpiry);
  let oiChangeReady = false;

  const toChainRow = (r: RawExchangeStrike): LiveExchangeChainRow => {
    const cg = computeBSGreeks(spotPrice, r.strike, r.ce.ltp, true, T, r.ce.iv ?? undefined);
    const pg = computeBSGreeks(spotPrice, r.strike, r.pe.ltp, false, T, r.pe.iv ?? undefined);
    if (r.ce.hasOiChg || r.pe.hasOiChg) oiChangeReady = true;
    return {
      strike: r.strike,
      callOI: r.ce.oi,
      callChangeOI: r.ce.oiChg,
      callChangeOIPct: r.ce.oiChgPct,
      callHasOiChange: r.ce.hasOiChg,
      callVol: r.ce.vol,
      callLTP: r.ce.ltp,
      callLTPChange: r.ce.chg,
      callLTPChangePct: r.ce.chgPct,
      callIV: cg.iv,
      callDelta: cg.delta,
      callTheta: cg.theta,
      putLTP: r.pe.ltp,
      putLTPChange: r.pe.chg,
      putLTPChangePct: r.pe.chgPct,
      putIV: pg.iv,
      putDelta: pg.delta,
      putTheta: pg.theta,
      putVol: r.pe.vol,
      putOI: r.pe.oi,
      putChangeOI: r.pe.oiChg,
      putChangeOIPct: r.pe.oiChgPct,
      putHasOiChange: r.pe.hasOiChg,
      isATM: r.strike === atmStrike,
    };
  };

  const chain: LiveExchangeChainRow[] = slice.map(toChainRow);

  let extraQuotes: Record<string, LiveExchangeChainRow> | undefined;
  if (extraStrikes && extraStrikes.length > 0) {
    const inChain = new Set(chain.map((r) => r.strike));
    for (const stk of extraStrikes) {
      if (!Number.isFinite(stk) || inChain.has(stk)) continue;
      const rawRow = sorted.find((r) => r.strike === stk);
      if (rawRow) {
        if (!extraQuotes) extraQuotes = {};
        extraQuotes[String(stk)] = toChainRow(rawRow);
      }
    }
  }

  const pcr = fullCallOI > 0 ? Number((fullPutOI / fullCallOI).toFixed(2)) : 0;
  let signal: 'BUY CALL' | 'BUY PUT' | 'WATCH' | 'NO TRADE' = 'WATCH';
  let confidence = 72;
  let reason = `PCR is neutral at ${pcr}. Expiry may pin near Max Pain ₹${maxPain.toLocaleString('en-IN')}.`;
  if (fullCallOI === 0 && fullPutOI === 0) {
    signal = 'NO TRADE';
    confidence = 0;
    reason = 'Open interest not available right now (market closed or feed delayed).';
  } else if (pcr > 1.25) {
    signal = 'BUY CALL';
    confidence = 80;
    reason = `PCR is bullish at ${pcr}. Put writers are defending the downside below spot.`;
  } else if (pcr < 0.8) {
    signal = 'BUY PUT';
    confidence = 78;
    reason = `PCR is bearish at ${pcr}. Heavy Call writing is visible above spot.`;
  }

  return {
    success: true,
    symbol,
    spotPrice: Number(spotPrice.toFixed(2)),
    dayChange: Number(dayChange.toFixed(2)),
    dayChangePerc: Number(dayChangePerc.toFixed(2)),
    atmStrike,
    strikeStep,
    pcr,
    totalCallOI: fullCallOI,
    totalPutOI: fullPutOI,
    totalCallChangeOI: fullCallChgOI,
    totalPutChangeOI: fullPutChgOI,
    maxPain,
    aiSignal: { signal, confidence, reason },
    chain,
    expiries,
    currentExpiry,
    expiryLotSize: lotSize,
    oiChangeReady,
    isLiveFeed: true,
    spotSynced: true,
    source,
    fetchedAt: new Date().toISOString(),
    ...(extraQuotes ? { extraQuotes } : {}),
  };
}

let cachedNseCookie: { cookie: string; at: number } | null = null;
const NSE_COOKIE_TTL_MS = 8 * 60 * 1000;
let nseUnavailableUntil = 0;
const NSE_COOLDOWN_MS = 3 * 60 * 1000;

function extractCookies(res: Response): string {
  const h: any = res.headers;
  const arr: string[] = typeof h.getSetCookie === 'function' ? h.getSetCookie() : [];
  return arr.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

async function getNseSessionCookies(force = false): Promise<string> {
  if (!force && cachedNseCookie && Date.now() - cachedNseCookie.at < NSE_COOKIE_TTL_MS) {
    return cachedNseCookie.cookie;
  }
  const res = await fetch('https://www.nseindia.com/option-chain', {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(3500),
  });
  const cookie = extractCookies(res);
  if (cookie) cachedNseCookie = { cookie, at: Date.now() };
  return cookie;
}

async function fetchNseSpotQuote(
  symbol: string,
  isIndex: boolean,
  cookies: string
): Promise<{ spot: number; dayChange: number; dayChangePerc: number } | null> {
  try {
    if (isIndex) {
      const candidates = NSE_INDEX_QUOTE_NAME[symbol] || [symbol];
      const res = await fetch('https://www.nseindia.com/api/allIndices', {
        headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.nseindia.com/', Cookie: cookies },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      const json: any = await res.json();
      const row = (json?.data || []).find((x: any) => candidates.includes(String(x.index || '').toUpperCase()));
      if (row && Number(row.last) > 0) {
        return {
          spot: Number(row.last),
          dayChange: Number(row.variation ?? 0),
          dayChangePerc: Number(row.percentChange ?? 0),
        };
      }
    } else {
      const res = await fetch(`https://www.nseindia.com/api/quote-equity?symbol=${encodeURIComponent(symbol)}`, {
        headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.nseindia.com/', Cookie: cookies },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      const json: any = await res.json();
      const pi = json?.priceInfo;
      if (pi && Number(pi.lastPrice) > 0) {
        return {
          spot: Number(pi.lastPrice),
          dayChange: Number(pi.change ?? 0),
          dayChangePerc: Number(pi.pChange ?? 0),
        };
      }
    }
  } catch {
  }
  return null;
}

function parseNseRawRows(recordsData: any[], lotSize: number): { spotFromChain: number; rows: RawExchangeStrike[] } {
  let spotFromChain = 0;
  const rows: RawExchangeStrike[] = [];
  for (const item of recordsData) {
    const strike = Number(item?.strikePrice);
    if (!(strike > 0)) continue;
    const ce = item?.CE || {};
    const pe = item?.PE || {};
    const uv = Number(ce.underlyingValue || pe.underlyingValue || item?.underlyingValue || 0);
    if (uv > 0 && spotFromChain === 0) spotFromChain = uv;

    const mapSide = (s: any): RawStrikeSide => {
      const hasOi = s && typeof s.openInterest === 'number';
      const hasChgOi = s && typeof s.changeinOpenInterest === 'number';
      const oi = hasOi ? Math.round(Number(s.openInterest) * lotSize) : 0;
      const oiChg = hasChgOi ? Math.round(Number(s.changeinOpenInterest) * lotSize) : 0;
      const oiChgPct = Number.isFinite(Number(s?.pchangeinOpenInterest)) ? Number(Number(s.pchangeinOpenInterest).toFixed(2)) : 0;
      const ivVal = Number(s?.impliedVolatility);
      return {
        oi,
        oiChg,
        oiChgPct,
        hasOiChg: Boolean(hasChgOi),
        vol: Math.round(Number(s?.totalTradedVolume || 0) * lotSize),
        ltp: Number(s?.lastPrice || 0),
        chg: Number((Number(s?.change || 0)).toFixed(2)),
        chgPct: Number((Number(s?.pChange ?? s?.PChange ?? 0)).toFixed(2)),
        iv: Number.isFinite(ivVal) && ivVal > 0 ? Number(ivVal.toFixed(1)) : null,
      };
    };

    rows.push({ strike, ce: mapSide(ce), pe: mapSide(pe) });
  }
  return { spotFromChain, rows };
}

export async function fetchNseOptionChainRaw(
  rawSymbol: string,
  expiryParam = ''
): Promise<{
  symbol: string;
  spotPrice: number;
  dayChange: number;
  dayChangePerc: number;
  expiries: string[];
  currentExpiry: string;
  lotSize: number;
  rows: RawExchangeStrike[];
}> {
  const symbol = canonicalOptionSymbol(rawSymbol);
  if (BSE_INDEX_SYMBOLS.has(symbol)) {
    throw new Error(`${symbol} is listed on BSE/BFO, not NSE`);
  }
  const isIndex = NSE_INDEX_SYMBOLS.has(symbol);
  let cookies = await getNseSessionCookies();

  const contractUrl = `https://www.nseindia.com/api/option-chain-contract-info?symbol=${encodeURIComponent(symbol)}`;
  let cRes = await fetch(contractUrl, {
    headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.nseindia.com/option-chain', Cookie: cookies },
    signal: AbortSignal.timeout(3500),
  });
  if (cRes.status === 401 || cRes.status === 403) {
    cookies = await getNseSessionCookies(true);
    cRes = await fetch(contractUrl, {
      headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.nseindia.com/option-chain', Cookie: cookies },
      signal: AbortSignal.timeout(3500),
    });
  }
  if (!cRes.ok) throw new Error(`NSE contract-info HTTP ${cRes.status}`);
  const freshCookies = extractCookies(cRes);
  if (freshCookies) {
    cookies = freshCookies;
    cachedNseCookie = { cookie: freshCookies, at: Date.now() };
  }
  const cJson: any = await cRes.json();
  const nseExpiries: string[] = Array.isArray(cJson?.expiryDates) ? cJson.expiryDates : [];
  if (!nseExpiries.length) throw new Error(`NSE returned no option expiries for ${symbol}`);

  const isoExpiries = nseExpiries.map(nseExpiryToIso);
  const cleanTargetIso = expiryParam ? nseExpiryToIso(expiryParam) : '';
  const targetIdx = cleanTargetIso ? isoExpiries.indexOf(cleanTargetIso) : 0;
  const selectedNseExpiry = targetIdx >= 0 ? nseExpiries[targetIdx] : nseExpiries[0];
  const currentExpiry = nseExpiryToIso(selectedNseExpiry);

  const ocUrl = `https://www.nseindia.com/api/option-chain-v3?type=${isIndex ? 'Indices' : 'Equity'}&symbol=${encodeURIComponent(symbol)}&expiry=${encodeURIComponent(selectedNseExpiry)}`;
  const [ocRes, spotInfo] = await Promise.all([
    fetch(ocUrl, {
      headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.nseindia.com/option-chain', Cookie: cookies },
      signal: AbortSignal.timeout(4000),
    }),
    fetchNseSpotQuote(symbol, isIndex, cookies),
  ]);
  if (!ocRes.ok) throw new Error(`NSE option-chain-v3 HTTP ${ocRes.status}`);
  const ocJson: any = await ocRes.json();
  const recordsData: any[] = Array.isArray(ocJson?.records?.data) ? ocJson.records.data : [];
  if (!recordsData.length) throw new Error(`NSE option-chain-v3 returned 0 strikes for ${symbol}`);

  const lotSize = angelOptionsMap[symbol]?.lot || DEFAULT_LOT_SIZES[symbol] || 1;
  const { spotFromChain, rows } = parseNseRawRows(recordsData, lotSize);
  const spotPrice = spotInfo?.spot || spotFromChain || Number(ocJson?.records?.underlyingValue || 0);
  if (!(spotPrice > 0)) throw new Error(`NSE returned invalid spot price for ${symbol}`);

  return {
    symbol,
    spotPrice,
    dayChange: spotInfo?.dayChange ?? 0,
    dayChangePerc: spotInfo?.dayChangePerc ?? 0,
    expiries: isoExpiries,
    currentExpiry,
    lotSize,
    rows,
  };
}

export async function fetchNseOptionChain(
  rawSymbol: string,
  expiryParam = '',
  window = 10,
  extraStrikes?: number[]
): Promise<LiveExchangeOptionChainPayload> {
  const raw = await fetchNseOptionChainRaw(rawSymbol, expiryParam);
  return finalizeExchangePayload({
    symbol: raw.symbol,
    source: 'NSE India Official Feed',
    spotPrice: raw.spotPrice,
    dayChange: raw.dayChange,
    dayChangePerc: raw.dayChangePerc,
    expiries: raw.expiries,
    currentExpiry: raw.currentExpiry,
    lotSize: raw.lotSize,
    allRows: raw.rows,
    window,
    extraStrikes,
  });
}

async function fetchGrowwSpotQuote(meta: { type: 'NSE_IDX' | 'BSE_IDX' | 'NSE_EQ'; spotKey: string }): Promise<{
  spot: number;
  dayChange: number;
  dayChangePerc: number;
} | null> {
  try {
    let url = '';
    if (meta.type === 'NSE_IDX') {
      url = `https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_indices_ohlc/${meta.spotKey}`;
    } else if (meta.type === 'BSE_IDX') {
      url = `https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/BSE/segment/CASH/latest_indices_ohlc/${meta.spotKey}`;
    } else {
      url = `https://groww.in/v1/api/stocks_data/v1/tr_live_prices/exchange/NSE/segment/CASH/${meta.spotKey}/latest`;
    }
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const j: any = await res.json();
    const spot = Number(j?.value || j?.ltp || j?.indexIndicativePrice || 0);
    if (!(spot > 0)) return null;
    return {
      spot,
      dayChange: Number(j?.dayChange ?? 0),
      dayChangePerc: Number(j?.dayChangePerc ?? 0),
    };
  } catch {
    return null;
  }
}

export async function fetchGrowwOptionChainRaw(
  rawSymbol: string,
  expiryParam = ''
): Promise<{
  symbol: string;
  spotPrice: number;
  dayChange: number;
  dayChangePerc: number;
  expiries: string[];
  currentExpiry: string;
  lotSize: number;
  rows: RawExchangeStrike[];
}> {
  const symbol = canonicalOptionSymbol(rawSymbol);
  const meta = GROWW_SLUG_MAP[symbol] || { slug: symbol.toLowerCase(), type: 'NSE_EQ' as const, spotKey: symbol };
  const targetIso = expiryParam ? nseExpiryToIso(expiryParam) : '';
  const ocUrl = targetIso
    ? `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(meta.slug)}?expiry=${encodeURIComponent(targetIso)}`
    : `https://groww.in/v1/api/option_chain_service/v1/option_chain/${encodeURIComponent(meta.slug)}`;

  const [ocRes, spotQuote] = await Promise.all([
    fetch(ocUrl, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(5500) }),
    fetchGrowwSpotQuote(meta),
  ]);
  if (!ocRes.ok) throw new Error(`Groww option chain HTTP ${ocRes.status}`);
  const json: any = await ocRes.json();
  const dto = json?.optionChain?.expiryDetailsDto;
  const list: any[] = Array.isArray(json?.optionChain?.optionChains) ? json.optionChain.optionChains : [];
  if (!list.length) throw new Error(`Groww returned 0 option strikes for ${symbol}`);

  const lotSize = Number(dto?.expiryLotSize) || angelOptionsMap[symbol]?.lot || DEFAULT_LOT_SIZES[symbol] || 1;
  const expiries: string[] = Array.isArray(dto?.expiryDates) ? dto.expiryDates.map((d: string) => String(d).slice(0, 10)) : [];
  const currentExpiry = String(dto?.currentExpiry || targetIso || expiries[0] || '');

  const rows: RawExchangeStrike[] = [];
  for (const entry of list) {
    const rawStrike = Number(entry?.strikePrice || entry?.callOption?.strikePrice || entry?.putOption?.strikePrice || 0);
    const strike = Math.round((rawStrike / 100) * 100) / 100;
    if (!(strike > 0)) continue;

    const mapSide = (s: any): RawStrikeSide => {
      const hasOi = s && typeof s.openInterest === 'number';
      const hasPrev = s && typeof s.prevOpenInterest === 'number';
      const rawOi = hasOi ? Number(s.openInterest) : 0;
      const rawPrev = hasPrev ? Number(s.prevOpenInterest) : 0;
      const oi = Math.round(rawOi * lotSize);
      const oiChg = hasOi && hasPrev ? Math.round((rawOi - rawPrev) * lotSize) : 0;
      const oiChgPct = hasOi && hasPrev && rawPrev > 0 ? Number((((rawOi - rawPrev) / rawPrev) * 100).toFixed(2)) : 0;
      return {
        oi,
        oiChg,
        oiChgPct,
        hasOiChg: Boolean(hasOi && hasPrev),
        vol: Math.round(Number(s?.volume || 0)),
        ltp: Number(s?.ltp || 0),
        chg: Number((Number(s?.dayChange || 0)).toFixed(2)),
        chgPct: Number((Number(s?.dayChangePerc || 0)).toFixed(2)),
        iv: null,
      };
    };

    rows.push({
      strike,
      ce: mapSide(entry?.callOption || {}),
      pe: mapSide(entry?.putOption || {}),
    });
  }

  let spotPrice = spotQuote?.spot || 0;
  if (!(spotPrice > 0)) {
    const mid = rows.reduce((best, r) => {
      const diff = Math.abs(r.ce.ltp - r.pe.ltp);
      const bestDiff = Math.abs(best.ce.ltp - best.pe.ltp);
      return r.ce.ltp > 0 && r.pe.ltp > 0 && diff < bestDiff ? r : best;
    }, rows[Math.floor(rows.length / 2)]);
    spotPrice = mid ? mid.strike + (mid.ce.ltp - mid.pe.ltp) : 0;
  }
  if (!(spotPrice > 0)) throw new Error(`Could not determine live spot price for ${symbol}`);

  return {
    symbol,
    spotPrice,
    dayChange: spotQuote?.dayChange ?? 0,
    dayChangePerc: spotQuote?.dayChangePerc ?? 0,
    expiries,
    currentExpiry,
    lotSize,
    rows,
  };
}

export async function fetchGrowwOptionChain(
  rawSymbol: string,
  expiryParam = '',
  window = 10,
  extraStrikes?: number[]
): Promise<LiveExchangeOptionChainPayload> {
  const raw = await fetchGrowwOptionChainRaw(rawSymbol, expiryParam);
  return finalizeExchangePayload({
    symbol: raw.symbol,
    source: 'NSE/BSE Derivatives Live Feed',
    spotPrice: raw.spotPrice,
    dayChange: raw.dayChange,
    dayChangePerc: raw.dayChangePerc,
    expiries: raw.expiries,
    currentExpiry: raw.currentExpiry,
    lotSize: raw.lotSize,
    allRows: raw.rows,
    window,
    extraStrikes,
  });
}

export async function fetchBestLiveExchangeOptionChain(
  rawSymbol: string,
  expiryParam = '',
  window = 10,
  extraStrikes?: number[]
): Promise<LiveExchangeOptionChainPayload> {
  const symbol = canonicalOptionSymbol(rawSymbol);
  if (BSE_INDEX_SYMBOLS.has(symbol)) {
    return await fetchGrowwOptionChain(symbol, expiryParam, window, extraStrikes);
  }
  if (GROWW_SLUG_MAP[symbol] || Date.now() < nseUnavailableUntil) {
    try {
      return await fetchGrowwOptionChain(symbol, expiryParam, window, extraStrikes);
    } catch (growwErr: any) {
      if (Date.now() < nseUnavailableUntil) {
        throw new Error(`Live feed: ${growwErr?.message || growwErr}`);
      }
      try {
        return await fetchNseOptionChain(symbol, expiryParam, window, extraStrikes);
      } catch (nseErr: any) {
        nseUnavailableUntil = Date.now() + NSE_COOLDOWN_MS;
        throw new Error(`Fallback: ${growwErr?.message || growwErr}; NSE: ${nseErr?.message || nseErr}`);
      }
    }
  }
  try {
    return await fetchNseOptionChain(symbol, expiryParam, window, extraStrikes);
  } catch (nseErr: any) {
    nseUnavailableUntil = Date.now() + NSE_COOLDOWN_MS;
    try {
      return await fetchGrowwOptionChain(symbol, expiryParam, window, extraStrikes);
    } catch (growwErr: any) {
      throw new Error(`NSE: ${nseErr?.message || nseErr}; Fallback: ${growwErr?.message || growwErr}`);
    }
  }
}

export async function fetchExchangeOiSupplement(
  rawSymbol: string,
  expiryIso: string
): Promise<Map<number, { ce: RawStrikeSide; pe: RawStrikeSide }>> {
  const map = new Map<number, { ce: RawStrikeSide; pe: RawStrikeSide }>();
  const symbol = canonicalOptionSymbol(rawSymbol);
  const preferGroww = BSE_INDEX_SYMBOLS.has(symbol) || Boolean(GROWW_SLUG_MAP[symbol]) || Date.now() < nseUnavailableUntil;
  try {
    const raw = preferGroww
      ? await Promise.race([
          fetchGrowwOptionChainRaw(symbol, expiryIso),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 2200)),
        ])
      : await Promise.race([
          fetchNseOptionChainRaw(symbol, expiryIso),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500)),
        ]);
    for (const r of raw.rows) map.set(r.strike, { ce: r.ce, pe: r.pe });
  } catch {
    if (!preferGroww && !BSE_INDEX_SYMBOLS.has(symbol)) {
      nseUnavailableUntil = Date.now() + NSE_COOLDOWN_MS;
      try {
        const raw = await Promise.race([
          fetchGrowwOptionChainRaw(symbol, expiryIso),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 2200)),
        ]);
        for (const r of raw.rows) map.set(r.strike, { ce: r.ce, pe: r.pe });
      } catch {
      }
    }
  }
  return map;
}
