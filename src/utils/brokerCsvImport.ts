import type { MarketType, PortfolioHolding } from '../types';

export interface ParsedBrokerHolding {
  id: string;
  symbol: string;
  rawName: string;
  market: MarketType;
  quantity: number;
  buyPrice: number;
  ltp?: number;
  brokerPnl?: number;
  dateAdded: string;
  needsReview?: boolean;
}

export interface CsvColumnMapping {
  symbolCol: number;
  nameCol: number;
  qtyCol: number;
  avgCol: number;
  ltpCol: number;
  pnlCol: number;
  exchangeCol: number;
  dateCol: number;
}

export interface BrokerCsvParseResult {
  headers: string[];
  mapping: CsvColumnMapping;
  holdings: ParsedBrokerHolding[];
  skippedRows: number;
  warnings: string[];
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
  [/\bltimindtree\b/i, 'LTM'],
  [/\bpfc\b|\bpower\s+finance\b/i, 'PFC'],
  [/\brec\s+limited\b|\brec\s+ltd\b/i, 'RECLTD'],
  [/\bshriram\s+finance\b/i, 'SHRIRAMFIN'],
  [/\beicher\s+motors\b/i, 'EICHERMOT'],
  [/\btvs\s+motor\b/i, 'TVSMOTOR'],
  [/\bhero\s+motocorp\b/i, 'HEROMOTOCO'],
  [/\bindian\s+oil\b/i, 'IOC'],
  [/\bbharat\s+petroleum\b/i, 'BPCL'],
  [/\bgail\b/i, 'GAIL'],
];

function detectDelimiter(sampleLine: string): ',' | ';' | '\t' {
  const counts: Record<',' | ';' | '\t', number> = {
    ',': (sampleLine.match(/,/g) || []).length,
    ';': (sampleLine.match(/;/g) || []).length,
    '\t': (sampleLine.match(/\t/g) || []).length,
  };
  if (counts['\t'] > counts[','] && counts['\t'] >= counts[';']) return '\t';
  if (counts[';'] > counts[','] && counts[';'] > 0) return ';';
  return ',';
}

function splitDelimitedRow(line: string, delimiter: ',' | ';' | '\t'): string[] {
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

function parseNumeric(raw: string | undefined): number | null {
  if (!raw) return null;
  const withoutParens = raw.replace(/\([^)]*\)/g, ' ').trim();
  const cleaned = withoutParens.replace(/[₹$,%\s]/g, '').replace(/,/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === 'N/A' || cleaned === 'NA') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeSymbolAndMarket(rawInput: string): {
  symbol: string;
  market: MarketType;
  needsReview: boolean;
} {
  const trimmed = rawInput
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\s+(NSE|BSE|EQ|BE|BZ|SM|ST)$/i, '')
    .trim();
  const upper = trimmed.toUpperCase();

  let market: MarketType = 'NSE';
  if (upper.endsWith('.BO') || upper.includes('BSE:')) {
    market = 'BSE';
  }

  const cleanedTicker = upper
    .replace(/^(NSE|BSE|NASDAQ|NYSE):/, '')
    .replace(/\.(NS|BO)$/, '')
    .replace(/-(EQ|BE|BZ|SM|ST)$/i, '')
    .trim();

  if (/^[A-Z0-9&-]{1,16}$/.test(cleanedTicker)) {
    return { symbol: cleanedTicker, market, needsReview: false };
  }

  for (const [pattern, sym] of COMPANY_TO_NSE_SYMBOL) {
    if (pattern.test(trimmed)) {
      return { symbol: sym, market: 'NSE', needsReview: false };
    }
  }

  const fallback = trimmed
    .replace(/\b(ltd|limited|india|industries|corp|corporation|pvt|private|inc)\b\.?/gi, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 14);
  return {
    symbol: fallback || upper.slice(0, 12),
    market,
    needsReview: true,
  };
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function inferColumnMapping(headers: string[]): CsvColumnMapping {
  const normHeaders = headers.map(normalizeHeader);
  const findCol = (candidates: string[], exactOnlyCandidates: string[] = []): number => {
    for (const cand of [...candidates, ...exactOnlyCandidates]) {
      const exactIdx = normHeaders.findIndex((h) => h === cand);
      if (exactIdx !== -1) return exactIdx;
    }
    for (const cand of candidates) {
      const partIdx = normHeaders.findIndex((h) => h.includes(cand));
      if (partIdx !== -1) return partIdx;
    }
    return -1;
  };

  const symbolCol = findCol(
    [
      'tradingsymbol',
      'trading symbol',
      'nse symbol',
      'nse code',
      'bse code',
      'symbol',
      'ticker',
      'instrument',
      'scrip name',
      'script name',
      'scrip',
      'stock symbol',
      'security id',
    ],
    ['stock', 'company']
  );
  const nameCol = findCol([
    'stock name',
    'company name',
    'security name',
    'company',
    'holding',
    'name',
  ]);
  const qtyCol = findCol([
    'quantity available',
    'net qty',
    'net quantity',
    'total qty',
    'hold qty',
    'free qty',
    'demat qty',
    'bal qty',
    'available qty',
    'quantity',
    'qty',
    'shares',
    'units',
  ]);
  const avgCol = findCol(
    [
      'average buy price',
      'avg buy price',
      'avg cost',
      'average cost',
      'avg price',
      'average price',
      'buy avg',
      'avg buy',
      'buy price',
      'cost price',
      'purchase price',
      'avg rate',
      'buy rate',
      'rate',
    ],
    ['avg', 'average', 'atp']
  );
  const ltpCol = findCol(
    [
      'ltp',
      'closing price',
      'close price',
      'last price',
      'current price',
      'market price',
      'market rate',
      'prev close',
      'cmp',
    ]
  );
  const pnlCol = findCol([
    'unrealised p l',
    'unrealized p l',
    'unrealised pnl',
    'unrealized pnl',
    'net p l',
    'profit loss',
    'total pnl',
    'overall p l',
    'overall pnl',
    'gain loss',
    'p l',
    'pnl',
  ]);
  const exchangeCol = findCol(['exchange', 'market', 'exch', 'segment']);
  const dateCol = findCol(['date added', 'buy date', 'purchase date', 'trade date', 'date', 'added']);

  return {
    symbolCol: symbolCol !== -1 ? symbolCol : nameCol,
    nameCol,
    qtyCol,
    avgCol,
    ltpCol,
    pnlCol,
    exchangeCol,
    dateCol,
  };
}

export function parseBrokerHoldingsCsv(
  csvText: string,
  customMapping?: Partial<CsvColumnMapping>
): BrokerCsvParseResult {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const rawLines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const emptyMapping: CsvColumnMapping = {
    symbolCol: -1,
    nameCol: -1,
    qtyCol: -1,
    avgCol: -1,
    ltpCol: -1,
    pnlCol: -1,
    exchangeCol: -1,
    dateCol: -1,
  };

  if (rawLines.length < 2) {
    return {
      headers: [],
      mapping: emptyMapping,
      holdings: [],
      skippedRows: 0,
      warnings: ['CSV file appears empty or missing header and data rows.'],
    };
  }

  let headerLineIdx = 0;
  let delimiter: ',' | ';' | '\t' = detectDelimiter(rawLines[0]);
  for (let i = 0; i < Math.min(30, rawLines.length - 1); i++) {
    const candidateDelim = detectDelimiter(rawLines[i]);
    const cols = splitDelimitedRow(rawLines[i], candidateDelim).map(normalizeHeader);
    const hasSym = cols.some((c) =>
      [
        'instrument',
        'symbol',
        'stock',
        'stock name',
        'company name',
        'company',
        'scrip',
        'scrip name',
        'script name',
        'tradingsymbol',
        'trading symbol',
        'ticker',
      ].includes(c)
    );
    const hasQty = cols.some(
      (c) => c.includes('qty') || c.includes('quantity') || c.includes('shares') || c.includes('units')
    );
    if (hasSym && hasQty) {
      headerLineIdx = i;
      delimiter = candidateDelim;
      break;
    }
  }

  const headers = splitDelimitedRow(rawLines[headerLineIdx], delimiter);
  const inferred = inferColumnMapping(headers);
  const mapping: CsvColumnMapping = {
    ...inferred,
    ...Object.fromEntries(
      Object.entries(customMapping || {}).filter(([, v]) => typeof v === 'number')
    ),
  };

  const normHeaders = headers.map(normalizeHeader);
  const investedCol = normHeaders.findIndex((h) =>
    ['invested', 'invested value', 'invested amount', 'buy value', 'total cost'].includes(h)
  );

  if (
    (mapping.symbolCol === -1 && mapping.nameCol === -1) ||
    mapping.qtyCol === -1 ||
    (mapping.avgCol === -1 && investedCol === -1)
  ) {
    return {
      headers,
      mapping,
      holdings: [],
      skippedRows: rawLines.length - headerLineIdx - 1,
      warnings: [
        'Could not locate required columns (Symbol/Stock Name, Quantity, and Avg Buy Price). Select the matching columns in Column Mapping below.',
      ],
    };
  }

  const holdings: ParsedBrokerHolding[] = [];
  const warnings: string[] = [];
  let skippedRows = 0;
  const todayIso = new Date().toISOString().split('T')[0];

  for (let i = headerLineIdx + 1; i < rawLines.length; i++) {
    const cols = splitDelimitedRow(rawLines[i], delimiter);
    if (cols.every((c) => !c)) continue;

    const rawSym = mapping.symbolCol >= 0 ? cols[mapping.symbolCol] || '' : '';
    const rawName = mapping.nameCol >= 0 ? cols[mapping.nameCol] || '' : rawSym;
    const primaryToken = rawSym.trim() || rawName.trim();
    if (!primaryToken || /^total$/i.test(primaryToken) || /^grand total$/i.test(primaryToken)) {
      continue;
    }

    const qty = parseNumeric(cols[mapping.qtyCol]);
    let avgPrice = mapping.avgCol >= 0 ? parseNumeric(cols[mapping.avgCol]) : null;
    if ((avgPrice === null || avgPrice <= 0) && investedCol >= 0 && qty && qty > 0) {
      const inv = parseNumeric(cols[investedCol]);
      if (inv !== null && inv > 0) {
        avgPrice = inv / qty;
      }
    }
    if (!qty || qty <= 0 || avgPrice === null || avgPrice <= 0) {
      skippedRows++;
      continue;
    }

    const resolved = normalizeSymbolAndMarket(primaryToken);
    let market = resolved.market;
    if (mapping.exchangeCol >= 0) {
      const ex = (cols[mapping.exchangeCol] || '').toUpperCase();
      if (ex.includes('BSE')) market = 'BSE';
      else if (ex.includes('NASDAQ') || ex.includes('NYSE') || ex.includes('US')) market = 'US';
      else if (ex.includes('NSE')) market = 'NSE';
    }

    const ltp = mapping.ltpCol >= 0 ? parseNumeric(cols[mapping.ltpCol]) ?? undefined : undefined;
    const brokerPnl = mapping.pnlCol >= 0 ? parseNumeric(cols[mapping.pnlCol]) ?? undefined : undefined;
    const rawDate = mapping.dateCol >= 0 ? (cols[mapping.dateCol] || '').trim() : '';
    const dateAdded = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayIso;

    holdings.push({
      id: `imp-${Date.now()}-${i}`,
      symbol: resolved.symbol,
      rawName: rawName || primaryToken,
      market,
      quantity: qty,
      buyPrice: Number(avgPrice.toFixed(2)),
      ltp: ltp !== undefined && ltp > 0 ? Number(ltp.toFixed(2)) : undefined,
      brokerPnl: brokerPnl !== undefined ? Number(brokerPnl.toFixed(2)) : undefined,
      dateAdded,
      needsReview: resolved.needsReview,
    });
  }

  const reviewCount = holdings.filter((h) => h.needsReview).length;
  if (reviewCount > 0) {
    warnings.push(
      `${reviewCount} holding(s) were matched from company names and may need ticker verification before importing.`
    );
  }

  return {
    headers,
    mapping,
    holdings,
    skippedRows,
    warnings,
  };
}

const PASTE_NOISE_LINE_RE =
  /^(holdings(?:\s*\(\d+\))?|search for stock.*|select\s*&\s*exit|group holdings.*|invested(?:\s*value)?|current(?:\s*value)?|overall(?:\s*p\s*&?\s*l)?|today'?s?\s*(?:gain|p\s*&?\s*l)?|day'?s?\s*(?:gain|p\s*&?\s*l)?|total(?:\s*returns?)?|grand total|company|stock(?:\s*name)?|scrip(?:\s*name)?|instrument|symbol|qty|quantity|avg\.?(?:\s*price)?|ltp|cmp|p\s*&?\s*l|action|view|buy|sell|exit|add|nse|bse|eq|be|all|equity)$/i;

function isUiNoiseLine(line: string): boolean {
  const clean = line.replace(/[•|·]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  if (PASTE_NOISE_LINE_RE.test(clean)) return true;
  if (/^isin\s*[:\-]/i.test(clean)) return true;
  return false;
}

function isPureNumericOrPctLine(line: string): boolean {
  const clean = line.trim();
  if (!clean) return true;
  if (/^[+-]?\s*\(?[\d,]+(?:\.\d+)?\s*%\)?$/.test(clean)) return true;
  if (/^[+-]?\s*₹?\s*[\d,]+(?:\.\d+)?(?:\s*\([+-]?[\d.,]+%?\))?$/.test(clean)) return true;
  return false;
}

function hasBrokerMetricLabel(line: string): boolean {
  return /\b(qty|quantity|shares?|units?|avg\.?|average|ltp|cmp|invested|current|overall|p\s*&?\s*l|gain|loss|profit|day'?s?)\b/i.test(
    line
  );
}

function extractNumbersFromToken(token: string): number[] {
  const withoutPct = token.replace(/[+-]?\s*\(?[\d,]+(?:\.\d+)?\s*%\)?/g, ' ');
  const matches = withoutPct.match(/(?:^|[\s₹$+\-(:])([+-]?\d[\d,]*(?:\.\d+)?)(?=$|[\s),|•])/g) || [];
  const nums: number[] = [];
  for (const m of matches) {
    const val = parseNumeric(m.replace(/^[:\s(•]+/, ''));
    if (val !== null) nums.push(val);
  }
  return nums;
}

function parseLabeledOrTokenizedBlock(
  stockLabel: string,
  lines: string[],
  idxSeed: number,
  todayIso: string
): ParsedBrokerHolding | null {
  const combined = lines.join(' | ');
  let qty: number | null = null;
  let avg: number | null = null;
  let ltp: number | null = null;
  let invested: number | null = null;
  let brokerPnl: number | undefined;

  const qtyMatch =
    combined.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:qty|shares?|units?)\b/i) ||
    combined.match(/\b(?:qty|quantity|hold\s*qty|shares?|units?)\s*[:\-•]?\s*(\d[\d,]*(?:\.\d+)?)/i);
  if (qtyMatch) {
    qty = parseNumeric(qtyMatch[1]);
  }

  const avgMatch = combined.match(
    /\b(?:avg\.?\s*(?:buy\s*)?(?:price|cost|rate)?|buy\s*avg|cost\s*price)\s*[:\-•]?\s*₹?\s*([\d,]+(?:\.\d+)?)/i
  );
  if (avgMatch) {
    avg = parseNumeric(avgMatch[1]);
  }

  const ltpMatch = combined.match(
    /\b(?:ltp|cmp|last\s*price|current\s*price|mkt\s*price)\s*[:\-•]?\s*₹?\s*([\d,]+(?:\.\d+)?)/i
  );
  if (ltpMatch) {
    ltp = parseNumeric(ltpMatch[1]);
  }

  const invMatch = combined.match(
    /\b(?:invested(?:\s*value|\s*amt)?|buy\s*value)\s*[:\-•]?\s*₹?\s*([\d,]+(?:\.\d+)?)/i
  );
  if (invMatch) {
    invested = parseNumeric(invMatch[1]);
  }

  const pnlMatch = combined.match(
    /\b(?:overall|p\s*&?\s*l|pnl|profit|gain)\s*[:\-•]?\s*([+-]?\s*₹?\s*[\d,]+(?:\.\d+)?)/i
  );
  if (pnlMatch) {
    const parsedPnl = parseNumeric(pnlMatch[1]);
    if (parsedPnl !== null) brokerPnl = parsedPnl;
  }

  const unlabeledNums: number[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^[+-]?\s*\(?[\d,]+(?:\.\d+)?\s*%\)?$/.test(trimmed)) continue;

    let remainder = trimmed
      .replace(/(\d[\d,]*(?:\.\d+)?)\s*(?:qty|shares?|units?)\b/gi, ' ')
      .replace(/\b(?:qty|quantity|hold\s*qty|shares?|units?)\s*[:\-•]?\s*(\d[\d,]*(?:\.\d+)?)/gi, ' ')
      .replace(/\b(?:avg\.?\s*(?:buy\s*)?(?:price|cost|rate)?|buy\s*avg|cost\s*price)\s*[:\-•]?\s*₹?\s*([\d,]+(?:\.\d+)?)/gi, ' ')
      .replace(/\b(?:ltp|cmp|last\s*price|current\s*price|mkt\s*price)\s*[:\-•]?\s*₹?\s*([\d,]+(?:\.\d+)?)/gi, ' ')
      .replace(/\b(?:invested(?:\s*value|\s*amt)?|buy\s*value)\s*[:\-•]?\s*₹?\s*([\d,]+(?:\.\d+)?)/gi, ' ');

    const isSignedPnlLine =
      /^[+-]\s*₹/.test(trimmed) ||
      (/\([+-]?[\d.,]+%\)/.test(trimmed) && /^[+-]/.test(trimmed));

    const nums = extractNumbersFromToken(remainder);
    if (isSignedPnlLine && nums.length > 0 && brokerPnl === undefined) {
      brokerPnl = nums[0];
      continue;
    }

    for (const n of nums) {
      if (n > 0) unlabeledNums.push(n);
    }
  }

  let cursor = 0;
  if ((!qty || qty <= 0) && cursor < unlabeledNums.length) {
    qty = unlabeledNums[cursor++];
  }
  if ((!avg || avg <= 0) && invested && invested > 0 && qty && qty > 0) {
    avg = invested / qty;
  }
  if ((!avg || avg <= 0) && cursor < unlabeledNums.length) {
    avg = unlabeledNums[cursor++];
  }
  if ((!ltp || ltp <= 0) && cursor < unlabeledNums.length) {
    const candidateLtp = unlabeledNums[cursor++];
    const estInvested = qty && avg ? qty * avg : 0;
    if (qty && qty > 1 && estInvested > 0 && Math.abs(candidateLtp - estInvested) / estInvested < 0.03) {
      if (cursor < unlabeledNums.length) {
        const nextVal = unlabeledNums[cursor++];
        if (Math.abs(nextVal - candidateLtp) > 0) {
          const derivedLtp = nextVal / qty;
          if (derivedLtp > 0 && avg && derivedLtp < avg * 10 && derivedLtp > avg * 0.1) {
            ltp = derivedLtp;
          }
        }
      }
    } else {
      ltp = candidateLtp;
    }
  }

  if (!qty || qty <= 0 || !avg || avg <= 0) return null;

  const resolved = normalizeSymbolAndMarket(stockLabel);
  if (!resolved.symbol) return null;

  return {
    id: `imp-${Date.now()}-${idxSeed}`,
    symbol: resolved.symbol,
    rawName: stockLabel.trim(),
    market: resolved.market,
    quantity: qty,
    buyPrice: Number(avg.toFixed(2)),
    ltp: ltp !== null && ltp > 0 ? Number(ltp.toFixed(2)) : undefined,
    brokerPnl: brokerPnl !== undefined ? Number(brokerPnl.toFixed(2)) : undefined,
    dateAdded: todayIso,
    needsReview: resolved.needsReview,
  };
}

function parseSingleLineRow(line: string, idxSeed: number, todayIso: string): ParsedBrokerHolding | null {
  const trimmed = line.trim();
  if (!trimmed || isUiNoiseLine(trimmed) || isPureNumericOrPctLine(trimmed)) return null;

  let cells: string[];
  if (trimmed.includes('\t')) {
    cells = trimmed.split('\t').map((c) => c.trim()).filter(Boolean);
  } else if (trimmed.includes('|')) {
    cells = trimmed.split('|').map((c) => c.trim()).filter(Boolean);
  } else if (trimmed.includes(';')) {
    cells = trimmed.split(';').map((c) => c.trim()).filter(Boolean);
  } else if (/\s{2,}/.test(trimmed)) {
    cells = trimmed.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
  } else if (trimmed.includes(',')) {
    cells = splitDelimitedRow(trimmed, ',').filter(Boolean);
  } else {
    const m = trimmed.match(/^([A-Za-z][A-Za-z0-9&.\-\s]{0,40}?)\s+(\d[\d,]*(?:\.\d+)?)\s+(.*)$/);
    if (!m) return null;
    cells = [m[1].trim(), m[2].trim(), ...m[3].trim().split(/\s+/)];
  }

  if (cells.length < 2) return null;

  const nameParts: string[] = [];
  const dataParts: string[] = [];
  let seenNumeric = false;
  for (const c of cells) {
    const clean = c.trim();
    if (!seenNumeric && /[A-Za-z]{2,}/.test(clean) && !hasBrokerMetricLabel(clean) && extractNumbersFromToken(clean).length === 0) {
      if (!/^(NSE|BSE)$/i.test(clean)) nameParts.push(clean);
    } else {
      seenNumeric = true;
      dataParts.push(clean);
    }
  }

  const stockLabel = nameParts.join(' ').trim();
  if (!stockLabel || isUiNoiseLine(stockLabel)) return null;

  return parseLabeledOrTokenizedBlock(stockLabel, dataParts, idxSeed, todayIso);
}

export function parseBrokerPastedHoldings(
  rawText: string,
  customMapping?: Partial<CsvColumnMapping>
): BrokerCsvParseResult {
  const emptyMapping: CsvColumnMapping = {
    symbolCol: -1,
    nameCol: -1,
    qtyCol: -1,
    avgCol: -1,
    ltpCol: -1,
    pnlCol: -1,
    exchangeCol: -1,
    dateCol: -1,
  };

  const cleanText = rawText.replace(/^\uFEFF/, '');
  const rawLines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (rawLines.length === 0) {
    return {
      headers: [],
      mapping: emptyMapping,
      holdings: [],
      skippedRows: 0,
      warnings: ['Paste your broker holdings text above to preview and import.'],
    };
  }

  const csvResult = parseBrokerHoldingsCsv(cleanText, customMapping);
  if (customMapping || csvResult.holdings.length > 0) {
    return csvResult;
  }

  const todayIso = new Date().toISOString().split('T')[0];

  const singleLineHoldings: ParsedBrokerHolding[] = [];
  let singleLineCandidates = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (isUiNoiseLine(line) || isPureNumericOrPctLine(line)) continue;
    singleLineCandidates++;
    const parsed = parseSingleLineRow(line, i, todayIso);
    if (parsed) singleLineHoldings.push(parsed);
  }
  if (singleLineHoldings.length > 0 && singleLineHoldings.length >= Math.ceil(singleLineCandidates / 3)) {
    const reviewCount = singleLineHoldings.filter((h) => h.needsReview).length;
    const warnings: string[] = [];
    if (reviewCount > 0) {
      warnings.push(
        `${reviewCount} holding(s) were matched from company names and may need ticker verification before importing.`
      );
    }
    return {
      headers: [],
      mapping: emptyMapping,
      holdings: singleLineHoldings,
      skippedRows: Math.max(0, singleLineCandidates - singleLineHoldings.length),
      warnings,
    };
  }

  const blocks: Array<{ label: string; lines: string[] }> = [];
  let currentBlock: { label: string; lines: string[] } | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (isUiNoiseLine(line)) continue;

    const looksLikeStockTitle =
      /[A-Za-z]{2,}/.test(line) &&
      !isPureNumericOrPctLine(line) &&
      !hasBrokerMetricLabel(line) &&
      extractNumbersFromToken(line).length === 0 &&
      !/[₹%]/.test(line) &&
      line.length <= 60;

    if (looksLikeStockTitle) {
      if (currentBlock) blocks.push(currentBlock);
      currentBlock = { label: line, lines: [] };
    } else if (currentBlock) {
      currentBlock.lines.push(line);
    }
  }
  if (currentBlock) blocks.push(currentBlock);

  const blockHoldings: ParsedBrokerHolding[] = [];
  let skippedBlocks = 0;
  for (let i = 0; i < blocks.length; i++) {
    const parsed = parseLabeledOrTokenizedBlock(blocks[i].label, blocks[i].lines, i, todayIso);
    if (parsed) {
      blockHoldings.push(parsed);
    } else {
      skippedBlocks++;
    }
  }

  if (blockHoldings.length > 0) {
    const warnings: string[] = [];
    const reviewCount = blockHoldings.filter((h) => h.needsReview).length;
    if (reviewCount > 0) {
      warnings.push(
        `${reviewCount} holding(s) were matched from company names and may need ticker verification before importing.`
      );
    }
    return {
      headers: [],
      mapping: emptyMapping,
      holdings: blockHoldings,
      skippedRows: skippedBlocks,
      warnings,
    };
  }

  return {
    headers: csvResult.headers,
    mapping: csvResult.mapping,
    holdings: [],
    skippedRows: rawLines.length,
    warnings: [
      'Could not detect holdings from pasted text. Try copying the stock rows (Name, Qty, Avg Price) or paste in "SYMBOL QTY AVG_PRICE" format (e.g. RELIANCE 10 2450).',
    ],
  };
}

export function mergeImportedHoldings(
  existing: PortfolioHolding[],
  imported: ParsedBrokerHolding[],
  mode: 'merge' | 'replace'
): PortfolioHolding[] {
  const normalizedImported: PortfolioHolding[] = imported
    .filter((h) => h.symbol.trim() && h.quantity > 0 && h.buyPrice > 0)
    .map((h, idx) => ({
      id: `${Date.now()}-${idx}`,
      symbol: h.symbol.toUpperCase().trim(),
      market: h.market,
      quantity: h.quantity,
      buyPrice: h.buyPrice,
      dateAdded: h.dateAdded,
    }));

  if (mode === 'replace') {
    return normalizedImported;
  }

  const map = new Map<string, PortfolioHolding>();
  for (const h of existing) {
    const key = `${h.market}:${h.symbol.toUpperCase().trim()}`;
    map.set(key, { ...h });
  }

  for (const imp of normalizedImported) {
    const key = `${imp.market}:${imp.symbol}`;
    const prev = map.get(key);
    if (prev) {
      const totalQty = prev.quantity + imp.quantity;
      const weightedBuy =
        (prev.quantity * prev.buyPrice + imp.quantity * imp.buyPrice) / totalQty;
      map.set(key, {
        ...prev,
        quantity: Number(totalQty.toFixed(4)),
        buyPrice: Number(weightedBuy.toFixed(2)),
      });
    } else {
      map.set(key, imp);
    }
  }

  return Array.from(map.values());
}
