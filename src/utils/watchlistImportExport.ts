import type { MarketType, WatchlistItem } from '../types';
import { escapeCsvCell } from './portfolioExport';

export interface ParsedWatchlistItem {
  id: string;
  symbol: string;
  market: MarketType;
  rawName: string;
  needsReview?: boolean;
}

export interface WatchlistParseResult {
  items: ParsedWatchlistItem[];
  skippedCount: number;
  warnings: string[];
}

export interface WatchlistCsvRowInput {
  symbol: string;
  market: MarketType;
  price?: number | null;
  change?: number | null;
  changePct?: number | null;
  rsi?: number | null;
  sentimentLabel?: string;
  sentimentScore?: number | null;
  smartStatus?: string;
  low?: number | null;
  high?: number | null;
  low52?: number | null;
  high52?: number | null;
  volume?: number | null;
}

const COMPANY_TO_NSE_SYMBOL: Array<[RegExp, string]> = [
  [/\breliance\s+industries\b/i, 'RELIANCE'],
  [/\btata\s+consultancy\b|\btcs\b/i, 'TCS'],
  [/\bhdfc\s+bank\b/i, 'HDFCBANK'],
  [/\bicici\s+bank\b/i, 'ICICIBANK'],
  [/\bstate\s+bank\s+of\s+india\b|\bsbi\b/i, 'SBIN'],
  [/\binfosys\b/i, 'INFY'],
  [/\bhindustan\s+unilever\b/i, 'HINDUNILVR'],
  [/\bitc\b/i, 'ITC'],
  [/\bbharti\s+airtel\b/i, 'BHARTIARTL'],
  [/\blarsen\s*&?\s*toubro\b/i, 'LT'],
  [/\baxis\s+bank\b/i, 'AXISBANK'],
  [/\bkotak\s+mahindra\b/i, 'KOTAKBANK'],
  [/\bbajaj\s+finance\b/i, 'BAJFINANCE'],
  [/\bbajaj\s+finserv\b/i, 'BAJAJFINSV'],
  [/\bbajaj\s+auto\b/i, 'BAJAJ-AUTO'],
  [/\bmaruti\s+suzuki\b/i, 'MARUTI'],
  [/\bmahindra\s*&?\s*mahindra\b/i, 'M&M'],
  [/\btata\s+motors\b/i, 'TATAMOTORS'],
  [/\btata\s+steel\b/i, 'TATASTEEL'],
  [/\btata\s+power\b/i, 'TATAPOWER'],
  [/\btata\s+consumer\b/i, 'TATACONSUM'],
  [/\bsun\s+pharma/i, 'SUNPHARMA'],
  [/\btitan\s+company\b/i, 'TITAN'],
  [/\basian\s+paints\b/i, 'ASIANPAINT'],
  [/\bhcl\s+tech/i, 'HCLTECH'],
  [/\bwipro\b/i, 'WIPRO'],
  [/\btech\s+mahindra\b/i, 'TECHM'],
  [/\bntpc\b/i, 'NTPC'],
  [/\bpower\s+grid\b/i, 'POWERGRID'],
  [/\bcoal\s+india\b/i, 'COALINDIA'],
  [/\boil\s*&?\s*natural\s+gas\b|\bongc\b/i, 'ONGC'],
  [/\badani\s+enterprises\b/i, 'ADANIENT'],
  [/\badani\s+ports\b/i, 'ADANIPORTS'],
  [/\badani\s+green\b/i, 'ADANIGREEN'],
  [/\badani\s+power\b/i, 'ADANIPOWER'],
  [/\bultratech\s+cement\b/i, 'ULTRACEMCO'],
  [/\bgrasim\b/i, 'GRASIM'],
  [/\bjsw\s+steel\b/i, 'JSWSTEEL'],
  [/\bhindalco\b/i, 'HINDALCO'],
  [/\bvedanta\b/i, 'VEDL'],
  [/\bcipla\b/i, 'CIPLA'],
  [/\bdr\.?\s*reddy/i, 'DRREDDY'],
  [/\bdivi'?s\b/i, 'DIVISLAB'],
  [/\bapollo\s+hospitals\b/i, 'APOLLOHOSP'],
  [/\btrent\b/i, 'TRENT'],
  [/\bzomato\b|\beternal\b/i, 'ETERNAL'],
  [/\binterglobe\s+aviation\b|\bindigo\b/i, 'INDIGO'],
  [/\bjio\s+financial\b/i, 'JIOFIN'],
  [/\bhindustan\s+aeronautics\b|\bhal\b/i, 'HAL'],
  [/\bbharat\s+electronics\b|\bbel\b/i, 'BEL'],
  [/\bmazagon\s+dock\b/i, 'MAZDOCK'],
  [/\bsuzlon\b/i, 'SUZLON'],
  [/\bvarun\s+beverages\b/i, 'VBL'],
  [/\bnestle\s+india\b/i, 'NESTLEIND'],
  [/\bbritannia\b/i, 'BRITANNIA'],
  [/\bdixon\b/i, 'DIXON'],
  [/\bpunjab\s+national\s+bank\b/i, 'PNB'],
  [/\bbank\s+of\s+baroda\b/i, 'BANKBARODA'],
  [/\bindusind\s+bank\b/i, 'INDUSINDBK'],
  [/\bsbi\s+life\b/i, 'SBILIFE'],
  [/\bhdfc\s+life\b/i, 'HDFCLIFE'],
  [/\blife\s+insurance\s+corp/i, 'LICI'],
  [/\bdlf\b/i, 'DLF'],
  [/\bbse\s+ltd\b|\bbse\s+limited\b/i, 'BSE'],
  [/\birctc\b/i, 'IRCTC'],
  [/\biex\b|\bindian\s+energy\s+exchange\b/i, 'IEX'],
  [/\bpersistent\s+systems\b/i, 'PERSISTENT'],
  [/\bcoforge\b/i, 'COFORGE'],
  [/\beicher\s+motors\b/i, 'EICHERMOT'],
  [/\btvs\s+motor\b/i, 'TVSMOTOR'],
  [/\bhero\s+motocorp\b/i, 'HEROMOTOCO'],
  [/\bindian\s+oil\b/i, 'IOC'],
  [/\bbharat\s+petroleum\b/i, 'BPCL'],
  [/\bgail\b/i, 'GAIL'],
];

const KNOWN_INDEX_MAP: Record<string, string> = {
  NIFTY: 'NIFTY',
  NIFTY50: 'NIFTY',
  'NIFTY 50': 'NIFTY',
  NSEI: 'NIFTY',
  BANKNIFTY: 'BANKNIFTY',
  'BANK NIFTY': 'BANKNIFTY',
  NSEBANK: 'BANKNIFTY',
  FINNIFTY: 'FINNIFTY',
  SENSEX: 'SENSEX',
  BSESN: 'SENSEX',
  MIDCPNIFTY: 'MIDCPNIFTY',
  INDIAVIX: 'INDIA VIX',
  'INDIA VIX': 'INDIA VIX',
};

const KNOWN_US_TICKERS = new Set([
  'AAPL',
  'MSFT',
  'GOOGL',
  'GOOG',
  'AMZN',
  'NVDA',
  'META',
  'TSLA',
  'AMD',
  'NFLX',
  'INTC',
  'AVGO',
  'ORCL',
  'CRM',
  'ADBE',
  'CSCO',
  'QCOM',
  'SPY',
  'QQQ',
  'DIA',
  'IWM',
  'VOO',
  'VTI',
  'JPM',
  'V',
  'MA',
  'WMT',
  'DIS',
  'PYPL',
  'UBER',
  'COIN',
  'PLTR',
  'ARM',
  'SMCI',
]);

const WATCHLIST_NOISE_RE =
  /^(watchlist(?:\s*\(\d+\))?|my watchlist|live prices.*|symbol|market|exchange|ltp|price|change|chg\s*%?|rsi(?:\(\d+\))?|sentiment(?:\s*score)?|smart status|day\s*(?:low|high|range)|52w\s*(?:low|high|range)|volume|vol|actions?|analyze|remove|search stock.*|add to watchlist|nse|bse|us|index|eq|be|all|bullish|bearish|neutral|overbought|oversold|pending|total|grand total)$/i;

function splitCsvLine(line: string, delimiter: ',' | ';' | '\t'): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectDelimiter(line: string): ',' | ';' | '\t' {
  const c = (line.match(/,/g) || []).length;
  const s = (line.match(/;/g) || []).length;
  const t = (line.match(/\t/g) || []).length;
  if (t >= c && t >= s && t > 0) return '\t';
  if (s > c && s > 0) return ';';
  return ',';
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseMarketToken(raw: string | undefined): MarketType | null {
  if (!raw) return null;
  const u = raw.trim().toUpperCase();
  if (!u) return null;
  if (u === 'NSE' || u.includes('NSE')) return 'NSE';
  if (u === 'BSE' || u.includes('BSE')) return 'BSE';
  if (u === 'INDEX' || u.includes('INDEX') || u === 'INDICES') return 'INDEX';
  if (u === 'US' || u.includes('NASDAQ') || u.includes('NYSE') || u === 'USA') return 'US';
  return null;
}

function isNumericOrMetricLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^[+-]?\s*\(?[\d,]+(?:\.\d+)?\s*%\)?$/.test(t)) return true;
  if (/^[+-]?\s*[₹$]?\s*[\d,]+(?:\.\d+)?(?:\s*(?:Cr|L|K|M|B))?(?:\s*\([+-]?[\d.,]+%?\))?$/i.test(t)) {
    return true;
  }
  if (/^[\d,]+\s*(?:qty|shares?|units?)\b/i.test(t)) return true;
  if (/^(?:avg|ltp|cmp|rsi|vol|day|52w|isin)\b/i.test(t)) return true;
  return false;
}

function resolveWatchlistSymbol(
  rawInput: string,
  marketHint?: MarketType | null
): { symbol: string; market: MarketType; needsReview: boolean } | null {
  const trimmed = rawInput
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\s+(NSE|BSE|US|INDEX|EQ|BE|BZ|SM|ST)$/i, '')
    .trim();

  if (!trimmed || WATCHLIST_NOISE_RE.test(trimmed) || isNumericOrMetricLine(trimmed)) {
    return null;
  }
  if (!/[A-Za-z]{2,}/.test(trimmed)) {
    return null;
  }

  const upper = trimmed.toUpperCase();
  let inferredMarket: MarketType | null = marketHint ?? null;

  if (!inferredMarket) {
    if (/^(NASDAQ|NYSE|US):/.test(upper)) inferredMarket = 'US';
    else if (upper.startsWith('BSE:') || upper.endsWith('.BO')) inferredMarket = 'BSE';
    else if (upper.startsWith('NSE:') || upper.endsWith('.NS')) inferredMarket = 'NSE';
    else if (upper.startsWith('INDEX:') || upper.startsWith('^')) inferredMarket = 'INDEX';
  }

  const cleanedTicker = upper
    .replace(/^(NSE|BSE|NASDAQ|NYSE|US|INDEX):/, '')
    .replace(/^\^/, '')
    .replace(/\.(NS|BO)$/, '')
    .replace(/-(EQ|BE|BZ|SM|ST)$/i, '')
    .trim();

  const indexHit = KNOWN_INDEX_MAP[cleanedTicker];
  if (indexHit) {
    return {
      symbol: indexHit,
      market: marketHint || 'INDEX',
      needsReview: false,
    };
  }

  if (/^[A-Z0-9&.\-]{1,16}$/.test(cleanedTicker)) {
    const resolvedMarket: MarketType =
      inferredMarket || (KNOWN_US_TICKERS.has(cleanedTicker) ? 'US' : 'NSE');
    return {
      symbol: cleanedTicker,
      market: resolvedMarket,
      needsReview: false,
    };
  }

  for (const [pattern, sym] of COMPANY_TO_NSE_SYMBOL) {
    if (pattern.test(trimmed)) {
      return {
        symbol: sym,
        market: inferredMarket || 'NSE',
        needsReview: false,
      };
    }
  }

  const fallback = trimmed
    .replace(/\b(ltd|limited|india|industries|corp|corporation|pvt|private|inc)\b\.?/gi, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 14);

  if (!fallback || fallback.length < 2) return null;
  return {
    symbol: fallback,
    market: inferredMarket || 'NSE',
    needsReview: true,
  };
}

export function parseWatchlistInput(rawText: string): WatchlistParseResult {
  const cleanText = rawText.replace(/^\uFEFF/, '');
  const rawLines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  if (rawLines.length === 0) {
    return {
      items: [],
      skippedCount: 0,
      warnings: ['Paste stock symbols or upload a watchlist CSV file to preview.'],
    };
  }

  const seen = new Set<string>();
  const items: ParsedWatchlistItem[] = [];
  let skippedCount = 0;

  const pushResolved = (rawSym: string, marketHint: MarketType | null, idxSeed: number) => {
    const resolved = resolveWatchlistSymbol(rawSym, marketHint);
    if (!resolved) {
      skippedCount++;
      return;
    }
    const dedupKey = `${resolved.symbol}|${resolved.market}`;
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    items.push({
      id: `wl-imp-${Date.now()}-${idxSeed}-${items.length}`,
      symbol: resolved.symbol,
      market: resolved.market,
      rawName: rawSym.trim(),
      needsReview: resolved.needsReview,
    });
  };

  let headerIdx = -1;
  let headerDelim: ',' | ';' | '\t' = ',';
  let symbolCol = -1;
  let marketCol = -1;

  for (let i = 0; i < Math.min(15, rawLines.length - 1); i++) {
    const delim = detectDelimiter(rawLines[i]);
    const cols = splitCsvLine(rawLines[i], delim).map(normalizeHeader);
    const sIdx = cols.findIndex((c) =>
      [
        'symbol',
        'ticker',
        'tradingsymbol',
        'trading symbol',
        'instrument',
        'stock',
        'stock name',
        'company',
        'company name',
        'scrip',
        'scrip name',
      ].includes(c)
    );
    if (sIdx !== -1 && cols.length >= 1) {
      headerIdx = i;
      headerDelim = delim;
      symbolCol = sIdx;
      marketCol = cols.findIndex((c) => ['market', 'exchange', 'exch', 'segment'].includes(c));
      break;
    }
  }

  if (headerIdx !== -1 && symbolCol !== -1) {
    for (let i = headerIdx + 1; i < rawLines.length; i++) {
      const cols = splitCsvLine(rawLines[i], headerDelim);
      const rawSym = cols[symbolCol] || '';
      if (!rawSym.trim() || WATCHLIST_NOISE_RE.test(rawSym.trim())) continue;
      const mHint = marketCol >= 0 ? parseMarketToken(cols[marketCol]) : null;
      pushResolved(rawSym, mHint, i);
    }
  } else {
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (WATCHLIST_NOISE_RE.test(line) || isNumericOrMetricLine(line)) continue;

      if (line.includes('\t') || line.includes('|') || line.includes(';') || /\s{2,}/.test(line)) {
        const parts = line.includes('\t')
          ? line.split('\t')
          : line.includes('|')
            ? line.split('|')
            : line.includes(';')
              ? line.split(';')
              : line.split(/\s{2,}/);
        const cleaned = parts.map((p) => p.trim()).filter(Boolean);
        if (cleaned.length > 0) {
          let mHint: MarketType | null = null;
          for (const part of cleaned.slice(1)) {
            const parsedM = parseMarketToken(part);
            if (parsedM) {
              mHint = parsedM;
              break;
            }
          }
          const allTickers =
            cleaned.length >= 2 &&
            cleaned.every(
              (c) => /^[A-Za-z0-9&.\-:^]{1,18}$/.test(c) && !parseMarketToken(c) && !isNumericOrMetricLine(c)
            );
          if (allTickers) {
            for (const tok of cleaned) pushResolved(tok, null, i);
          } else {
            pushResolved(cleaned[0], mHint, i);
          }
        }
        continue;
      }

      if (line.includes(',')) {
        const tokens = splitCsvLine(line, ',').filter(Boolean);
        if (tokens.length === 2 && parseMarketToken(tokens[1])) {
          pushResolved(tokens[0], parseMarketToken(tokens[1]), i);
        } else {
          for (const tok of tokens) {
            if (!isNumericOrMetricLine(tok) && !WATCHLIST_NOISE_RE.test(tok)) {
              pushResolved(tok, null, i);
            }
          }
        }
        continue;
      }

      const trailingExchange = line.match(/^(.+?)\s+(NSE|BSE|US|INDEX)$/i);
      if (trailingExchange) {
        pushResolved(trailingExchange[1], parseMarketToken(trailingExchange[2]), i);
        continue;
      }

      const tickerPlusNums = line.match(/^([A-Za-z][A-Za-z0-9&.\-:]{1,16})\s+[+-]?[₹$]?\d[\d,]*(?:\.\d+)?/);
      if (tickerPlusNums) {
        pushResolved(tickerPlusNums[1], null, i);
        continue;
      }

      pushResolved(line, null, i);
    }
  }

  const warnings: string[] = [];
  if (items.length === 0) {
    warnings.push(
      'No valid stock symbols found. Try pasting symbols like "RELIANCE, TCS, INFY" or upload a Watchlist CSV.'
    );
  } else {
    const reviewCount = items.filter((it) => it.needsReview).length;
    if (reviewCount > 0) {
      warnings.push(
        `${reviewCount} symbol(s) were derived from company names — please double-check the ticker before importing.`
      );
    }
  }

  return {
    items,
    skippedCount,
    warnings,
  };
}

export function mergeImportedWatchlist(
  existing: WatchlistItem[],
  imported: Array<Pick<WatchlistItem, 'symbol' | 'market'>>,
  mode: 'merge' | 'replace'
): WatchlistItem[] {
  const normalizedImported: WatchlistItem[] = [];
  const seen = new Set<string>();

  if (mode === 'merge') {
    for (const item of existing) {
      const sym = item.symbol.toUpperCase().trim();
      const k = `${sym}|${item.market}`;
      if (sym && !seen.has(k)) {
        seen.add(k);
        normalizedImported.push({ symbol: sym, market: item.market });
      }
    }
  }

  for (const imp of imported) {
    const sym = imp.symbol.toUpperCase().trim();
    const k = `${sym}|${imp.market}`;
    if (sym && !seen.has(k)) {
      seen.add(k);
      normalizedImported.push({ symbol: sym, market: imp.market });
    }
  }

  return normalizedImported;
}

export function buildWatchlistCsv(options: {
  rows: WatchlistCsvRowInput[];
  smartMode?: boolean;
}): string {
  const { rows, smartMode = false } = options;
  const header = smartMode
    ? [
        'Symbol',
        'Market',
        'LTP',
        'Change',
        'Change %',
        'RSI(14)',
        'Sentiment',
        'Sentiment Score',
        'Smart Status',
        'Day Low',
        'Day High',
        '52W Low',
        '52W High',
        'Volume',
      ]
    : ['Symbol', 'Market', 'LTP', 'Change', 'Change %', 'Day Low', 'Day High', '52W Low', '52W High', 'Volume'];

  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  for (const r of rows) {
    const base = [
      r.symbol.toUpperCase().trim(),
      r.market,
      r.price ?? '',
      r.change ?? '',
      r.changePct ?? '',
    ];
    const smartCols = smartMode
      ? [r.rsi ?? '', r.sentimentLabel ?? '', r.sentimentScore ?? '', r.smartStatus ?? '']
      : [];
    const tail = [r.low ?? '', r.high ?? '', r.low52 ?? '', r.high52 ?? '', r.volume ?? ''];
    lines.push([...base, ...smartCols, ...tail].map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function downloadWatchlistCsv(options: {
  listName?: string;
  rows: WatchlistCsvRowInput[];
  smartMode?: boolean;
  generatedAt?: Date;
}): string {
  const csv = buildWatchlistCsv({ rows: options.rows, smartMode: options.smartMode });
  const now = options.generatedAt ?? new Date();
  const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const slug = (options.listName || 'watchlist')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'watchlist';
  const filename = `predictx-${slug}${options.smartMode ? '-smart' : ''}-${dateStamp}.csv`;

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}
