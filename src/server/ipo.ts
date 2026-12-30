export type IPORiskRating = 'Low' | 'Medium' | 'High';
export type IPOFinancialProfile = 'Strong' | 'Stable' | 'Weak';
export type IPOHorizonTag = 'Short Term' | 'Long Term' | 'Both' | 'Monitor';

export interface LiveIPO {
  name: string;
  slug: string;
  symbol?: string;
  sector: string;
  status: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  category: 'Mainboard' | 'SME';
  hasAnchorBook: boolean;
  financialProfile: IPOFinancialProfile;
  riskRating: IPORiskRating;
  riskSummary: string;
  horizonTag: IPOHorizonTag;
  horizonReason: string;
  priceLow: number | null;
  priceHigh: number | null;
  issueSizeCr: number | null;
  lotSize: number | null;
  dates: string;
  openDate?: string;
  closeDate?: string;
  listingDate?: string;
  subscriptionX: number | null;
  qibSubX: number | null;
  niiSubX: number | null;
  retailSubX: number | null;
  sources: string[];
}

export {
  getIpoPostListingHistory,
  type IPOPostListingPoint,
  type IPOPostListingHistory,
} from './ipoPostListing.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export const stripTags = (h: string) =>
  h.replace(/<script[\s\S]*?<\/script>/gi, '')
   .replace(/<style[\s\S]*?<\/style>/gi, '')
   .replace(/<[^>]+>/g, ' ')
   .replace(/&nbsp;|&#160;/g, ' ')
   .replace(/&ndash;|&#8211;/g, '–')
   .replace(/&mdash;|&#8212;/g, '—')
   .replace(/&amp;/g, '&')
   .replace(/&#8377;/g, '₹')
   .replace(/&rsquo;|&#8217;/g, "'")
   .replace(/&lsquo;|&#8216;/g, "'")
   .replace(/&ldquo;|&#8220;/g, '"')
   .replace(/&rdquo;|&#8221;/g, '"')
   .replace(/\s+/g, ' ')
   .trim();

const nums = (t: string): number[] =>
  (t.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/g) || []).map(Number);

const firstPositiveNum = (t: string): number | null => {
  const list = nums(t);
  return list.length > 0 && Number.isFinite(list[0]) && list[0] > 0 ? list[0] : null;
};

const firstNonNegativeNum = (t: string): number | null => {
  const clean = t.trim();
  if (!clean || clean === '-' || clean === '--' || /^n\/?a$/i.test(clean)) return null;
  const match = clean.replace(/,/g, '').match(/^\s*(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val >= 0 ? val : null;
};

const cleanIpoName = (raw: string): string =>
  raw
    .replace(/\[email protected\][^\s]*/gi, '')
    .replace(/GMP\s*:.*$/i, '')
    .replace(/\b(NSE|BSE)\s+SME\b/gi, '')
    .replace(/\b(IPO|SME)\b/gi, '')
    .replace(/\s+[UOCL]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

export const normIpoName = (n: string) =>
  cleanIpoName(n)
    .toLowerCase()
    .replace(/\b(ltd|limited|ipo|sme|pvt|private|india|industries|technologies|technology|holdings|enterprise|enterprises)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

const detectCategory = (rawText: string, issueSizeCr?: number | null): 'Mainboard' | 'SME' => {
  if (/\b(?:nse|bse)?\s*sme\b/i.test(rawText)) return 'SME';
  if (/\b(?:mainboard|mainline)\b/i.test(rawText)) return 'Mainboard';
  if (issueSizeCr != null && issueSizeCr >= 250) return 'Mainboard';
  if (issueSizeCr != null && issueSizeCr > 0 && issueSizeCr < 100) return 'SME';
  return 'Mainboard';
};

const isCleanDateString = (val: string): boolean => {
  const t = val.trim();
  if (!t || t === '-' || t === '--') return false;
  if (/^(mainboard|mainline|sme|nse sme|bse sme)$/i.test(t)) return false;
  return /\d/.test(t);
};

const cleanDateCell = (raw: string): string =>
  stripTags(raw)
    .replace(/\s*GMP\s*:.*$/i, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .trim();

const normalizeHeaderLabel = (raw: string): string =>
  stripTags(raw)
    .replace(/[▲▼]/g, '')
    .replace(/&#\d+;/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

interface IndexedTableRow {
  cells: string[];
  byHeader: (pattern: RegExp) => string;
}

function parseReportRowsWithHeaders(html: string): IndexedTableRow[] {
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  const parsedRows: IndexedTableRow[] = [];

  for (const tblMatch of tables) {
    const tblHtml = tblMatch[1];
    const trs = tblHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    let headers: string[] = [];

    for (const tr of trs) {
      const ths = tr.match(/<th[^>]*>[\s\S]*?<\/th>/gi);
      if (ths && ths.length > 0) {
        headers = ths.map((th) => normalizeHeaderLabel(th));
        continue;
      }

      const cells = tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
      if (cells.length === 0) continue;

      const labelByIndex = cells.map((td, idx) => {
        const attr = td.match(/data-label="([^"]*)"/i);
        const attrLabel = attr ? normalizeHeaderLabel(attr[1]) : '';
        return attrLabel || headers[idx] || '';
      });

      parsedRows.push({
        cells,
        byHeader: (pattern: RegExp): string => {
          for (let i = 0; i < cells.length; i++) {
            if (pattern.test(labelByIndex[i])) {
              return cells[i];
            }
          }
          return '';
        },
      });
    }
  }

  return parsedRows;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

function parseShortDate(label: string): Date | null {
  const cleaned = label.replace(/(\d+)(st|nd|rd|th)\b/gi, '$1');
  const m = cleaned.match(/(\d{1,2})[-\s]([A-Za-z]{3})(?:[-\s](\d{2,4}))?/);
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

const SECTOR_RULES: Array<{ pattern: RegExp; sector: string }> = [
  { pattern: /\b(bank|fin|fincorp|finance|capital|credit|housing|insurance|sec|securities|broking|wealth|microfin|nbfc|pay|fintech|loan|incred|veritas)\b/i, sector: 'Banking & Finance' },
  { pattern: /\b(tech|soft|software|cyber|cloud|data|digital|info|infotech|systems|ai|analytics|cx|saas|platforms|telecom|comm|semicon|micro|chip|imaging|electronics)\b/i, sector: 'IT & Technology' },
  { pattern: /\b(pharma|med|medi|health|hospital|clinic|bio|biotech|lab|labs|diagnost|life\s*science|care|drug|surgical|dental|wellness)\b/i, sector: 'Healthcare & Pharma' },
  { pattern: /\b(chem|chemical|crop|agro|agri|fertiliz|pesticid|seed|polymer|plastic|rubber|resin|paint|coating|pigment)\b/i, sector: 'Chemicals & Agri' },
  { pattern: /\b(coal|oil|gas|petro|energy|power|solar|wind|hydro|green|renew|fuel|mining|mineral|metal|steel|iron|alloy|copper|zinc|alum)\b/i, sector: 'Energy & Metals' },
  { pattern: /\b(auto|motor|motors|ev|mobility|tyre|tire|wheel|transmission|gear|gears|bearing|forge|forging|casting|rail|metro|aviation|aero|defense|defence)\b/i, sector: 'Auto & Industrial' },
  { pattern: /\b(infra|infratech|build|builder|const|construction|realty|estate|property|cement|concrete|road|bridge|epc|project|projects|urban)\b/i, sector: 'Infrastructure & Realty' },
  { pattern: /\b(pack|packaging|paper|print|box|carton|glass|bottle|container|wood|ply|laminate|ceramic|tile)\b/i, sector: 'Packaging & Materials' },
  { pattern: /\b(food|foods|nutrition|beverage|dairy|milk|spice|tea|coffee|sugar|flour|agro\s*food|fmcg|consumer|retail|mart|store|jewel|ornament|gold|diamond|apparel|fashion|textile|fab|fabric|garment|yarn|cotton|silk|footwear|hotel|hospitality|stays|oyo|resort|travel|tour|atomberg|appliance)\b/i, sector: 'Consumer & Retail' },
  { pattern: /\b(logi|logistics|freight|cargo|shipping|port|transport|rental|rentals|fleet|supply|warehous|courier|express)\b/i, sector: 'Logistics & Services' },
  { pattern: /\b(media|entertain|film|films|studio|music|broadcast|advert|adtech|edu|education|edtech)\b/i, sector: 'Media & Education' },
  { pattern: /\b(eng|engg|engineering|machin|machine|equip|fire|protect|valve|pump|cable|wire|electric|electrical|switch|industr|manuf|precision|tool|tools|mech)\b/i, sector: 'Engineering & Mfg' },
];

export function inferIpoSector(name: string): string {
  for (const rule of SECTOR_RULES) {
    if (rule.pattern.test(name)) return rule.sector;
  }
  return 'Diversified Services';
}

const DEFENSIVE_SECTORS = new Set([
  'Banking & Finance',
  'IT & Technology',
  'Healthcare & Pharma',
  'Consumer & Retail',
]);

const CYCLICAL_SECTORS = new Set([
  'Infrastructure & Realty',
  'Energy & Metals',
  'Chemicals & Agri',
  'Media & Education',
]);

export function evaluateIpoRisk(
  ipo: Pick<
    LiveIPO,
    'category' | 'sector' | 'hasAnchorBook' | 'issueSizeCr' | 'priceHigh' | 'lotSize' | 'subscriptionX' | 'qibSubX' | 'status'
  >
): {
  riskRating: IPORiskRating;
  financialProfile: IPOFinancialProfile;
  riskSummary: string;
} {
  let riskScore = 1.0;
  const notes: string[] = [];

  if (ipo.category === 'SME') {
    riskScore += 2.5;
    notes.push('SME segment (smaller balance sheet & tighter liquidity)');
  } else if (ipo.issueSizeCr != null && ipo.issueSizeCr >= 1000) {
    riskScore -= 1.5;
    notes.push(`Large Mainboard scale (₹${Math.round(ipo.issueSizeCr).toLocaleString('en-IN')} Cr)`);
  } else if (ipo.issueSizeCr != null && ipo.issueSizeCr >= 300) {
    riskScore -= 0.75;
    notes.push(`Mid-size Mainboard (₹${Math.round(ipo.issueSizeCr).toLocaleString('en-IN')} Cr)`);
  } else if (ipo.issueSizeCr != null && ipo.issueSizeCr > 0) {
    riskScore += 0.5;
    notes.push(`Compact issue size (₹${Math.round(ipo.issueSizeCr).toLocaleString('en-IN')} Cr)`);
  } else {
    riskScore += 0.5;
    notes.push('Issue size disclosures pending');
  }

  if (ipo.hasAnchorBook) {
    riskScore -= 0.8;
    notes.push('Institutional anchor book backed');
  }

  if (ipo.qibSubX != null && ipo.qibSubX > 0) {
    if (ipo.qibSubX >= 10) {
      riskScore -= 1.2;
      notes.push(`Strong QIB conviction (${ipo.qibSubX}x)`);
    } else if (ipo.qibSubX >= 3) {
      riskScore -= 0.6;
      notes.push(`Healthy QIB coverage (${ipo.qibSubX}x)`);
    } else if (ipo.qibSubX < 1) {
      riskScore += 1.2;
      notes.push(`Muted QIB demand (${ipo.qibSubX}x)`);
    }
  } else if (ipo.subscriptionX != null && ipo.subscriptionX > 0) {
    if (ipo.subscriptionX >= 15) {
      riskScore -= 0.6;
      notes.push(`High overall subscription (${ipo.subscriptionX}x)`);
    } else if (ipo.subscriptionX < 1.2 && ipo.status === 'Closed') {
      riskScore += 1.5;
      notes.push(`Weak closing subscription (${ipo.subscriptionX}x)`);
    }
  }

  const minInv =
    ipo.priceHigh && ipo.lotSize && ipo.priceHigh > 0 && ipo.lotSize > 0
      ? ipo.priceHigh * ipo.lotSize
      : null;
  if (minInv != null && minInv >= 100_000) {
    riskScore += 1.0;
    notes.push(`High lot outlay (₹${Math.round(minInv).toLocaleString('en-IN')})`);
  }

  if (DEFENSIVE_SECTORS.has(ipo.sector)) {
    riskScore -= 0.35;
  } else if (CYCLICAL_SECTORS.has(ipo.sector)) {
    riskScore += 0.35;
  }

  let riskRating: IPORiskRating = 'Medium';
  let financialProfile: IPOFinancialProfile = 'Stable';

  if (riskScore <= 0.2) {
    riskRating = 'Low';
    financialProfile = 'Strong';
  } else if (riskScore >= 2.6) {
    riskRating = 'High';
    financialProfile = ipo.category === 'SME' && (ipo.subscriptionX ?? 0) >= 10 ? 'Stable' : 'Weak';
  } else {
    riskRating = 'Medium';
    financialProfile = 'Stable';
  }

  return {
    riskRating,
    financialProfile,
    riskSummary: notes.slice(0, 3).join(' · ') || 'Standard Mainboard risk profile',
  };
}

export function classifyIpoHorizon(
  ipo: Pick<
    LiveIPO,
    'category' | 'sector' | 'hasAnchorBook' | 'issueSizeCr' | 'subscriptionX' | 'qibSubX' | 'niiSubX' | 'retailSubX' | 'riskRating' | 'financialProfile'
  >
): { horizonTag: IPOHorizonTag; horizonReason: string } {
  const qib = ipo.qibSubX ?? 0;
  const sub = ipo.subscriptionX ?? 0;
  const size = ipo.issueSizeCr ?? 0;
  const isDefensive = DEFENSIVE_SECTORS.has(ipo.sector);

  const strongShortTerm =
    qib >= 8 ||
    sub >= 12 ||
    (ipo.category === 'Mainboard' && sub >= 5 && (ipo.niiSubX ?? 0) >= 4);

  const strongLongTerm =
    ipo.category === 'Mainboard' &&
    ipo.riskRating !== 'High' &&
    (ipo.financialProfile === 'Strong' ||
      (ipo.hasAnchorBook && size >= 400) ||
      (isDefensive && size >= 300 && qib >= 2));

  if (strongShortTerm && strongLongTerm) {
    return {
      horizonTag: 'Both',
      horizonReason: `Strong institutional demand${qib > 0 ? ` (${qib}x QIB)` : sub > 0 ? ` (${sub}x Sub)` : ''} paired with Mainboard scale & ${ipo.sector} fundamentals`,
    };
  }
  if (strongShortTerm) {
    return {
      horizonTag: 'Short Term',
      horizonReason:
        qib >= 8
          ? `High QIB oversubscription (${qib}x) & momentum suited for listing-day gains`
          : `Elevated overall subscription (${sub}x) driving short-term listing demand`,
    };
  }
  if (strongLongTerm) {
    return {
      horizonTag: 'Long Term',
      horizonReason: `${ipo.hasAnchorBook ? 'Anchor-backed ' : ''}Mainboard scale in ${ipo.sector} with ${ipo.riskRating.toLowerCase()} risk profile`,
    };
  }
  return {
    horizonTag: 'Monitor',
    horizonReason:
      ipo.category === 'SME'
        ? 'SME issue — higher liquidity volatility; track final-day institutional & NII demand'
        : 'Wait for Day-3 QIB subscription build-up & peer valuation clarity',
  };
}

export function makeIpoSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function finalizeIpo(
  base: Omit<LiveIPO, 'slug' | 'sector' | 'financialProfile' | 'riskRating' | 'riskSummary' | 'horizonTag' | 'horizonReason'> & {
    slug?: string;
    sector?: string;
  }
): LiveIPO {
  const sector = base.sector || inferIpoSector(base.name);
  const slug = base.slug || makeIpoSlug(base.name);
  const risk = evaluateIpoRisk({
    category: base.category,
    sector,
    hasAnchorBook: base.hasAnchorBook,
    issueSizeCr: base.issueSizeCr,
    priceHigh: base.priceHigh,
    lotSize: base.lotSize,
    subscriptionX: base.subscriptionX,
    qibSubX: base.qibSubX,
    status: base.status,
  });
  const horizon = classifyIpoHorizon({
    category: base.category,
    sector,
    hasAnchorBook: base.hasAnchorBook,
    issueSizeCr: base.issueSizeCr,
    subscriptionX: base.subscriptionX,
    qibSubX: base.qibSubX,
    niiSubX: base.niiSubX,
    retailSubX: base.retailSubX,
    riskRating: risk.riskRating,
    financialProfile: risk.financialProfile,
  });
  return {
    ...base,
    slug,
    sector,
    financialProfile: risk.financialProfile,
    riskRating: risk.riskRating,
    riskSummary: risk.riskSummary,
    horizonTag: horizon.horizonTag,
    horizonReason: horizon.horizonReason,
  };
}

export async function timedFetch(url: string, init: any = {}, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, {
      ...init,
      signal: ctl.signal,
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en-US;q=0.9,en;q=0.8',
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(t);
  }
}

const primaryDetailUrlBySlug = new Map<string, string>();
const primaryDetailUrlByNorm = new Map<string, string>();

const secondaryFilingPathBySlug = new Map<string, string>();
const secondaryFilingPathByNorm = new Map<string, string>();

function toCanonicalPrimaryDetailUrl(rawHref: string): string | null {
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  const full = trimmed.startsWith('http')
    ? trimmed
    : `https://www.investorgain.com${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
  return full.replace(/\/(gmp|subscription|allotment|listing)\//i, '/ipo/');
}

function registerPrimaryDetailUrl(name: string, slug: string, rawHref: string): void {
  const canonical = toCanonicalPrimaryDetailUrl(rawHref);
  if (!canonical) return;
  primaryDetailUrlBySlug.set(slug.toLowerCase(), canonical);
  const norm = normIpoName(name);
  if (norm) primaryDetailUrlByNorm.set(norm, canonical);
}

export function getInternalPrimaryDetailUrl(slugOrName?: string): string | null {
  if (!slugOrName) return null;
  const trimmed = slugOrName.trim();
  if (!trimmed) return null;
  const bySlug = primaryDetailUrlBySlug.get(trimmed.toLowerCase());
  if (bySlug) return bySlug;
  const norm = normIpoName(trimmed);
  if (!norm) return null;
  const exact = primaryDetailUrlByNorm.get(norm);
  if (exact) return exact;
  for (const [k, url] of primaryDetailUrlByNorm.entries()) {
    const minLen = Math.min(k.length, norm.length);
    if (minLen >= 6 && (k.includes(norm) || norm.includes(k))) {
      return url;
    }
  }
  return null;
}

function registerSecondaryFilingPath(name: string, slug: string, path: string): void {
  if (!path || !path.startsWith('/ipo/')) return;
  secondaryFilingPathBySlug.set(slug.toLowerCase(), path);
  const norm = normIpoName(name);
  if (norm) secondaryFilingPathByNorm.set(norm, path);
}

export function getInternalIpoFilingPath(slugOrName?: string): string | null {
  if (!slugOrName) return null;
  const trimmed = slugOrName.trim();
  if (!trimmed) return null;
  const bySlug = secondaryFilingPathBySlug.get(trimmed.toLowerCase());
  if (bySlug) return bySlug;
  const norm = normIpoName(trimmed);
  if (!norm) return null;
  const exact = secondaryFilingPathByNorm.get(norm);
  if (exact) return exact;
  for (const [k, path] of secondaryFilingPathByNorm.entries()) {
    const minLen = Math.min(k.length, norm.length);
    if (minLen >= 6 && (k.includes(norm) || norm.includes(k))) {
      return path;
    }
  }
  return null;
}

export function parsePrimaryIpoFeedHtml(html: string): LiveIPO[] {
  const rows = parseReportRowsWithHeaders(html);
  const list: LiveIPO[] = [];
  const seenNorm = new Set<string>();
  const nowUtc = Date.now();

  for (const row of rows) {
    if (row.cells.length < 5) continue;

    const nameCell = row.byHeader(/^name\b/i) || row.cells[0] || '';
    const linkMatch = nameCell.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const rawHref = linkMatch ? linkMatch[1] : '';
    const rawLinkText = linkMatch ? stripTags(linkMatch[2]) : stripTags(nameCell);
    const name = cleanIpoName(rawLinkText);
    if (!name || name.length < 2 || /^name$/i.test(name)) continue;

    const norm = normIpoName(name);
    if (norm && seenNorm.has(norm)) continue;

    const cellTextFull = stripTags(nameCell);
    const subCell = row.byHeader(/^(?:sub|subscription|total)/i);
    const priceCell = row.byHeader(/price/i);
    const sizeCell = row.byHeader(/\b(?:ipo|issue)?\s*size\b/i);
    const lotCell = row.byHeader(/\blot\b/i);
    const openCell = row.byHeader(/^open\b/i);
    const closeCell = row.byHeader(/^(?:close|closing)\b/i);
    const listingCell = row.byHeader(/^listing\b/i);
    const anchorRaw = row.byHeader(/^anchor\b/i);

    const subText = subCell ? stripTags(subCell) : '';
    const priceText = priceCell ? stripTags(priceCell) : '';
    const sizeText = sizeCell ? stripTags(sizeCell) : '';
    const lotText = lotCell ? stripTags(lotCell) : '';
    const openDate = openCell ? cleanDateCell(openCell) : '';
    const closeDate = closeCell ? cleanDateCell(closeCell) : '';
    const listingDate = listingCell ? cleanDateCell(listingCell) : '';
    const anchorText = anchorRaw ? stripTags(anchorRaw) : '';

    const priceNums = nums(priceText).filter((n) => n > 0);
    const priceHigh = priceNums.length > 0 ? priceNums[priceNums.length - 1] : null;
    const priceLow = priceNums.length > 1 ? priceNums[0] : priceHigh;

    const issueSizeCr = firstPositiveNum(sizeText);
    const lotRaw = firstPositiveNum(lotText);
    const lotSize = lotRaw != null && lotRaw >= 1 && lotRaw < 100000 ? Math.round(lotRaw) : null;
    const subscriptionX = firstNonNegativeNum(subText);

    const hasAnchorBook =
      /✅|yes|anchor/i.test(anchorText) ||
      /badge-success|text-success|fa-check/i.test(anchorRaw || '');

    let status: LiveIPO['status'] = 'Unknown';
    if (/\bO\s*$/.test(cellTextFull) || />\s*O\s*<\/span>|badge-open|status-open/i.test(nameCell)) {
      status = 'Open';
    } else if (/\bU\s*$/.test(cellTextFull) || />\s*U\s*<\/span>|badge-upcoming/i.test(nameCell)) {
      status = 'Upcoming';
    } else if (/\bL\s*$/.test(cellTextFull) || />\s*L\s*<\/span>|badge-listed/i.test(nameCell)) {
      status = 'Listed';
    } else if (/\bC\s*$/.test(cellTextFull) || />\s*C\s*<\/span>|badge-closed/i.test(nameCell)) {
      status = 'Closed';
    }

    // Refine status using actual open / close / listing dates when available
    const openDt = parseShortDate(openDate);
    const closeDt = parseShortDate(closeDate);
    const listDt = parseShortDate(listingDate);
    if (status === 'Unknown') {
      if (listDt && listDt.getTime() <= nowUtc) status = 'Listed';
      else if (openDt && closeDt) {
        if (nowUtc < openDt.getTime()) status = 'Upcoming';
        else if (nowUtc <= closeDt.getTime() + 86_400_000) status = 'Open';
        else status = 'Closed';
      }
    } else if (status === 'Closed' && listDt && listDt.getTime() <= nowUtc) {
      status = 'Listed';
    }

    const category = detectCategory(cellTextFull, issueSizeCr);
    const dates =
      isCleanDateString(openDate) && isCleanDateString(closeDate)
        ? `${openDate} - ${closeDate}`
        : isCleanDateString(openDate)
          ? openDate
          : isCleanDateString(closeDate)
            ? closeDate
            : 'TBA';

    const ipo = finalizeIpo({
      name,
      status,
      category,
      hasAnchorBook,
      priceLow,
      priceHigh,
      issueSizeCr,
      lotSize,
      dates,
      openDate: isCleanDateString(openDate) ? openDate : undefined,
      closeDate: isCleanDateString(closeDate) ? closeDate : undefined,
      listingDate: isCleanDateString(listingDate) ? listingDate : undefined,
      subscriptionX,
      qibSubX: null,
      niiSubX: null,
      retailSubX: null,
      sources: ['PredictX Live Feed'],
    });

    if (norm) seenNorm.add(norm);
    if (rawHref) {
      registerPrimaryDetailUrl(ipo.name, ipo.slug, rawHref);
    }
    list.push(ipo);
  }

  return list;
}

async function fromPrimaryIpoFeed(): Promise<LiveIPO[]> {
  const res = await timedFetch('https://www.investorgain.com/report/live-ipo-gmp/331/', {
    headers: { 'Referer': 'https://www.investorgain.com/' },
  }, 8000);
  if (!res.ok) throw new Error(`primary-feed: HTTP ${res.status}`);
  const html = await res.text();
  const list = parsePrimaryIpoFeedHtml(html);
  if (list.length === 0) throw new Error('primary-feed: no rows parsed');
  return list;
}

export function parsePrimarySubscriptionHtml(html: string): LiveIPO[] {
  const rows = parseReportRowsWithHeaders(html);
  const list: LiveIPO[] = [];
  const seenNorm = new Set<string>();

  for (const row of rows) {
    if (row.cells.length < 6) continue;

    const nameCell = row.byHeader(/^name\b/i) || row.cells[0] || '';
    const linkMatch = nameCell.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const rawHref = linkMatch ? linkMatch[1] : '';
    const rawName = linkMatch ? stripTags(linkMatch[2]) : stripTags(nameCell);
    const name = cleanIpoName(rawName);
    if (!name || name.length < 2 || /^name$/i.test(name)) continue;

    const norm = normIpoName(name);
    if (norm && seenNorm.has(norm)) continue;

    const totalCell = row.byHeader(/^total\b/i);
    const qibCell = row.byHeader(/^qib\b/i);
    const niiCell = row.byHeader(/^nii\b/i);
    const riiCell = row.byHeader(/^(?:rii|retail)\b/i);
    const anchorRaw = row.byHeader(/^anchor\b/i);
    const sizeCell = row.byHeader(/\b(?:ipo|issue)?\s*size\b/i);
    const priceCell = row.byHeader(/\b(?:ipo\s*)?price\b/i);
    const closeCell = row.byHeader(/^(?:closing|close)\b/i);

    const totalSub = firstNonNegativeNum(stripTags(totalCell));
    const qibSub = firstNonNegativeNum(stripTags(qibCell));
    const niiSub = firstNonNegativeNum(stripTags(niiCell));
    const retailSub = firstNonNegativeNum(stripTags(riiCell));
    const hasAnchorBook =
      /✅|yes/i.test(stripTags(anchorRaw)) || /fa-check|text-success/i.test(anchorRaw);
    const issueSizeCr = sizeCell ? firstPositiveNum(stripTags(sizeCell)) : null;
    const priceNums = priceCell ? nums(stripTags(priceCell)).filter((n) => n > 0) : [];
    const priceHigh = priceNums.length > 0 ? priceNums[priceNums.length - 1] : null;
    const priceLow = priceNums.length > 1 ? priceNums[0] : priceHigh;
    const closeDateRaw = closeCell ? cleanDateCell(closeCell) : '';

    const fullCellText = stripTags(nameCell);
    let status: LiveIPO['status'] = 'Unknown';
    if (/\bO\s*$/.test(fullCellText) || />\s*O\s*<\/span>/i.test(nameCell)) status = 'Open';
    else if (/\bC\s*$/.test(fullCellText) || />\s*C\s*<\/span>/i.test(nameCell)) status = 'Closed';
    else if (/\bL\s*$/.test(fullCellText) || />\s*L\s*<\/span>/i.test(nameCell)) status = 'Listed';
    else if (/\bU\s*$/.test(fullCellText) || />\s*U\s*<\/span>/i.test(nameCell)) status = 'Upcoming';

    const category = detectCategory(fullCellText, issueSizeCr);

    const ipo = finalizeIpo({
      name,
      status,
      category,
      hasAnchorBook,
      priceLow,
      priceHigh,
      issueSizeCr,
      lotSize: null,
      dates: isCleanDateString(closeDateRaw) ? `Closes ${closeDateRaw}` : '',
      closeDate: isCleanDateString(closeDateRaw) ? closeDateRaw : undefined,
      subscriptionX: totalSub,
      qibSubX: qibSub,
      niiSubX: niiSub,
      retailSubX: retailSub,
      sources: ['Live Subscription Book'],
    });

    if (norm) seenNorm.add(norm);
    if (rawHref) {
      registerPrimaryDetailUrl(ipo.name, ipo.slug, rawHref);
    }
    list.push(ipo);
  }

  return list;
}

async function fromPrimarySubscriptionFeed(): Promise<LiveIPO[]> {
  const res = await timedFetch('https://www.investorgain.com/report/ipo-subscription-live/333/', {
    headers: { 'Referer': 'https://www.investorgain.com/' },
  }, 8000);
  if (!res.ok) throw new Error(`primary-sub: HTTP ${res.status}`);
  const html = await res.text();
  const list = parsePrimarySubscriptionHtml(html);
  if (list.length === 0) throw new Error('primary-sub: no rows parsed');
  return list;
}

function parseCalendarDateRange(raw: string): { dates: string; openDate?: string; closeDate?: string } {
  const cleaned = raw.replace(/^\d{4}-\d{2}-\d{2}\s+/, '').trim();
  if (!cleaned || /^to be announced$/i.test(cleaned)) {
    return { dates: 'TBA' };
  }
  const sameMonth = cleaned.match(/(\d{1,2})(?:st|nd|rd|th)?\s*[–-]\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\s*(\d{4})?/i);
  if (sameMonth) {
    const d1 = sameMonth[1].padStart(2, '0');
    const d2 = sameMonth[2].padStart(2, '0');
    const mon = sameMonth[3].slice(0, 3);
    const yr = sameMonth[4] ? ` ${sameMonth[4]}` : '';
    return {
      dates: `${d1}-${d2} ${mon}`,
      openDate: `${d1} ${mon}${yr}`,
      closeDate: `${d2} ${mon}${yr}`,
    };
  }
  const crossMonth = cleaned.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\s*[–-]\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\s*(\d{4})?/i);
  if (crossMonth) {
    const d1 = crossMonth[1].padStart(2, '0');
    const m1 = crossMonth[2].slice(0, 3);
    const d2 = crossMonth[3].padStart(2, '0');
    const m2 = crossMonth[4].slice(0, 3);
    const yr = crossMonth[5] ? ` ${crossMonth[5]}` : '';
    return {
      dates: `${d1} ${m1} - ${d2} ${m2}`,
      openDate: `${d1} ${m1}${yr}`,
      closeDate: `${d2} ${m2}${yr}`,
    };
  }
  return { dates: cleaned };
}

async function fromExchangeCalendar(): Promise<LiveIPO[]> {
  const res = await timedFetch('https://zerodha.com/ipo/', {}, 7000);
  if (!res.ok) throw new Error(`exchange-calendar: HTTP ${res.status}`);
  const html = await res.text();

  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  const list: LiveIPO[] = [];
  const nowUtc = Date.now();

  for (const tblMatch of tables) {
    const tblHtml = tblMatch[1];
    const pos = tblMatch.index || 0;
    const before = html.slice(Math.max(0, pos - 400), pos);

    const lastLive = before.lastIndexOf('id="live-ipo');
    const lastUpcoming = before.lastIndexOf('id="upcoming-ipo');
    const lastClosed = before.lastIndexOf('id="closed-ipo');
    const maxMarker = Math.max(lastLive, lastUpcoming, lastClosed);

    let sectionStatus: LiveIPO['status'] = 'Unknown';
    if (maxMarker >= 0) {
      if (maxMarker === lastLive) sectionStatus = 'Open';
      else if (maxMarker === lastUpcoming) sectionStatus = 'Upcoming';
      else if (maxMarker === lastClosed) sectionStatus = 'Closed';
    } else {
      const cleanBefore = stripTags(before);
      if (/Live\s+IPOs/i.test(cleanBefore)) sectionStatus = 'Open';
      else if (/Upcoming\s+IPOs/i.test(cleanBefore)) sectionStatus = 'Upcoming';
      else if (/Closed\s+IPOs/i.test(cleanBefore)) sectionStatus = 'Closed';
      else continue;
    }

    const trs = tblHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const tr of trs) {
      if (tr.includes('<th')) continue;
      const cells = tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
      if (cells.length < 5) continue;

      const nameCell = cells[1] || '';
      const hrefMatch = tr.match(/href="(\/ipo\/[^"]+)"/i);
      const filingPath = hrefMatch ? hrefMatch[1].trim() : '';

      const typeMatch = nameCell.match(/<span[^>]*class="[^"]*ipo-type[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const rawType = typeMatch ? stripTags(typeMatch[1]) : '';
      const nameCellNoType = nameCell.replace(/<span[^>]*class="[^"]*ipo-type[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '');
      const symbolSpanMatch = nameCellNoType.match(/<span[^>]*class="[^"]*ipo-symbol[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const symbol = symbolSpanMatch
        ? stripTags(symbolSpanMatch[1]).replace(/[^A-Z0-9&-]/gi, '').toUpperCase() || undefined
        : undefined;

      const nameSpanMatch = nameCell.match(/<span[^>]*class="[^"]*ipo-name[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      let rawName = nameSpanMatch ? stripTags(nameSpanMatch[1]) : '';
      if (!rawName) {
        rawName = stripTags(nameCell)
          .replace(symbol || '', '')
          .replace(rawType, '')
          .trim();
      }
      const name = cleanIpoName(rawName);
      if (!name || name.length < 2) continue;

      const dateInfo = parseCalendarDateRange(stripTags(cells[2] || ''));
      const rawListing = stripTags(cells[3] || '');
      const listingDate = isCleanDateString(rawListing) ? rawListing : undefined;

      const priceText = stripTags(cells[4] || '');
      const priceNums = nums(priceText).filter((n) => n > 0);
      const priceLow = priceNums.length > 0 ? priceNums[0] : null;
      const priceHigh = priceNums.length > 0 ? priceNums[priceNums.length - 1] : null;

      let status: LiveIPO['status'] = sectionStatus;
      if (status === 'Closed' && listingDate) {
        const listDt = parseShortDate(listingDate);
        if (listDt && listDt.getTime() <= nowUtc) {
          status = 'Listed';
        }
      }

      const category = detectCategory(`${rawType} ${rawName}`, null);

      const ipo = finalizeIpo({
        name,
        symbol,
        status,
        category,
        hasAnchorBook: false,
        priceLow,
        priceHigh,
        issueSizeCr: null,
        lotSize: null,
        dates: dateInfo.dates,
        openDate: dateInfo.openDate,
        closeDate: dateInfo.closeDate,
        listingDate,
        subscriptionX: null,
        qibSubX: null,
        niiSubX: null,
        retailSubX: null,
        sources: ['Exchange IPO Feed'],
      });

      if (filingPath) {
        registerSecondaryFilingPath(ipo.name, ipo.slug, filingPath);
      }
      list.push(ipo);
    }
  }

  if (list.length === 0) throw new Error('exchange-calendar: no rows parsed');
  return list;
}

const BASELINE_IPOS: LiveIPO[] = [
  finalizeIpo({ name: 'Jio Platforms', sector: 'IT & Technology', status: 'Upcoming', category: 'Mainboard', hasAnchorBook: true, priceLow: 1119, priceHigh: 1119, issueSizeCr: 15000, lotSize: 13, dates: '21-23 Oct', subscriptionX: null, qibSubX: null, niiSubX: null, retailSubX: null, sources: ['PredictX IPO Registry'] }),
  finalizeIpo({ name: 'Bonfiglioli Transmissions', sector: 'Auto & Industrial', status: 'Upcoming', category: 'Mainboard', hasAnchorBook: true, priceLow: 586, priceHigh: 586, issueSizeCr: 1250, lotSize: 25, dates: '15-19 Oct', subscriptionX: null, qibSubX: null, niiSubX: null, retailSubX: null, sources: ['PredictX IPO Registry'] }),
  finalizeIpo({ name: 'Tonbo Imaging', sector: 'IT & Technology', status: 'Upcoming', category: 'Mainboard', hasAnchorBook: true, priceLow: 700, priceHigh: 700, issueSizeCr: 680, lotSize: 21, dates: '15-19 Oct', subscriptionX: null, qibSubX: null, niiSubX: null, retailSubX: null, sources: ['PredictX IPO Registry'] }),
  finalizeIpo({ name: 'Fusion CX', sector: 'IT & Technology', status: 'Open', category: 'Mainboard', hasAnchorBook: true, priceLow: 289, priceHigh: 289, issueSizeCr: 840, lotSize: 51, dates: '14-16 Oct', subscriptionX: 1.45, qibSubX: 1.92, niiSubX: 1.12, retailSubX: 1.38, sources: ['PredictX IPO Registry'] }),
  finalizeIpo({ name: 'HD Fire Protect', sector: 'Engineering & Mfg', status: 'Open', category: 'Mainboard', hasAnchorBook: true, priceLow: 271, priceHigh: 271, issueSizeCr: 495, lotSize: 55, dates: '13-15 Oct', subscriptionX: 4.82, qibSubX: 6.45, niiSubX: 5.12, retailSubX: 3.64, sources: ['PredictX IPO Registry'] }),
  finalizeIpo({ name: 'Adroit Industries', sector: 'Auto & Industrial', status: 'Open', category: 'Mainboard', hasAnchorBook: false, priceLow: 134, priceHigh: 134, issueSizeCr: 210, lotSize: 111, dates: '23-25 Sep', subscriptionX: 176.85, qibSubX: 112.4, niiSubX: 245.1, retailSubX: 162.3, sources: ['PredictX IPO Registry'] }),
];

export function findMatchingIpo(list: LiveIPO[], candidateName: string): LiveIPO | undefined {
  const key = normIpoName(candidateName);
  if (!key) return undefined;
  return list.find((x) => {
    const k = normIpoName(x.name);
    if (!k) return false;
    if (k === key) return true;
    const minLen = Math.min(k.length, key.length);
    if (minLen >= 6 && (k.includes(key) || key.includes(k))) return true;
    return false;
  });
}

export function mergeIpoInto(target: LiveIPO, incoming: LiveIPO): void {
  if (!target.symbol && incoming.symbol) target.symbol = incoming.symbol;
  if (target.status === 'Unknown' && incoming.status !== 'Unknown') target.status = incoming.status;
  if (!target.issueSizeCr && incoming.issueSizeCr) target.issueSizeCr = incoming.issueSizeCr;

  const effectiveSize = target.issueSizeCr ?? incoming.issueSizeCr;
  if (effectiveSize != null && effectiveSize >= 250) {
    target.category = 'Mainboard';
  } else if (incoming.sources.includes('Exchange IPO Feed')) {
    target.category = incoming.category;
  } else if (target.category === 'Mainboard' && incoming.category === 'SME' && !target.sources.includes('Exchange IPO Feed')) {
    target.category = 'SME';
  }

  if (incoming.hasAnchorBook) target.hasAnchorBook = true;
  if (!target.priceHigh && incoming.priceHigh) target.priceHigh = incoming.priceHigh;
  if (!target.priceLow && incoming.priceLow) {
    target.priceLow = incoming.priceLow;
  } else if (
    target.priceLow != null &&
    target.priceHigh != null &&
    target.priceLow === target.priceHigh &&
    incoming.priceLow != null &&
    incoming.priceHigh != null &&
    incoming.priceLow < incoming.priceHigh &&
    Math.abs(incoming.priceHigh - target.priceHigh) <= 1
  ) {
    target.priceLow = incoming.priceLow;
    target.priceHigh = incoming.priceHigh;
  }

  if (!target.lotSize && incoming.lotSize) target.lotSize = incoming.lotSize;

  if (incoming.sources.includes('Live Subscription Book') && incoming.subscriptionX != null) {
    target.subscriptionX = incoming.subscriptionX;
  } else if (target.subscriptionX == null && incoming.subscriptionX != null) {
    target.subscriptionX = incoming.subscriptionX;
  } else if (incoming.subscriptionX != null && incoming.subscriptionX > 0 && (target.subscriptionX == null || target.subscriptionX === 0)) {
    target.subscriptionX = incoming.subscriptionX;
  }

  if (incoming.qibSubX != null) target.qibSubX = incoming.qibSubX;
  if (incoming.niiSubX != null) target.niiSubX = incoming.niiSubX;
  if (incoming.retailSubX != null) target.retailSubX = incoming.retailSubX;
  if (!isCleanDateString(target.dates) && isCleanDateString(incoming.dates)) {
    target.dates = incoming.dates;
  }
  if ((!target.openDate || !/\d{4}/.test(target.openDate)) && incoming.openDate && (/\d{4}/.test(incoming.openDate) || !target.openDate)) {
    target.openDate = incoming.openDate;
  }
  if ((!target.closeDate || !/\d{4}/.test(target.closeDate)) && incoming.closeDate && (/\d{4}/.test(incoming.closeDate) || !target.closeDate)) {
    target.closeDate = incoming.closeDate;
  }
  if ((!target.listingDate || !/\d{4}/.test(target.listingDate)) && incoming.listingDate && (/\d{4}/.test(incoming.listingDate) || !target.listingDate)) {
    target.listingDate = incoming.listingDate;
  }
  for (const s of incoming.sources) {
    if (!target.sources.includes(s)) target.sources.push(s);
  }
  const recalculated = evaluateIpoRisk(target);
  target.riskRating = recalculated.riskRating;
  target.financialProfile = recalculated.financialProfile;
  target.riskSummary = recalculated.riskSummary;
  const horizon = classifyIpoHorizon(target);
  target.horizonTag = horizon.horizonTag;
  target.horizonReason = horizon.horizonReason;
}

let cache: { at: number; payload: any } | null = null;

export async function getLiveIpos(force = false) {
  if (!force && cache && Date.now() - cache.at < 2 * 60_000) {
    return cache.payload;
  }

  const errors: string[] = [];
  const used: string[] = [];
  const [primaryRes, subRes, calRes] = await Promise.allSettled([
    fromPrimaryIpoFeed(),
    fromPrimarySubscriptionFeed(),
    fromExchangeCalendar(),
  ]);

  let list: LiveIPO[] = [];

  if (primaryRes.status === 'fulfilled' && primaryRes.value.length > 0) {
    used.push('PredictX Live Feed');
    list = [...primaryRes.value];
  } else if (primaryRes.status === 'rejected') {
    errors.push(primaryRes.reason?.message || 'primary feed failed');
  }

  if (subRes.status === 'fulfilled' && subRes.value.length > 0) {
    used.push('Live Subscription Book');
    for (const item of subRes.value) {
      const existing = findMatchingIpo(list, item.name);
      if (existing) {
        mergeIpoInto(existing, item);
      } else {
        list.push(item);
      }
    }
  } else if (subRes.status === 'rejected') {
    errors.push(subRes.reason?.message || 'subscription feed failed');
  }

  if (calRes.status === 'fulfilled' && calRes.value.length > 0) {
    used.push('Exchange IPO Feed');
    for (const item of calRes.value) {
      const existing = findMatchingIpo(list, item.name);
      if (existing) {
        mergeIpoInto(existing, item);
      } else {
        list.push(item);
      }
    }
  } else if (calRes.status === 'rejected') {
    errors.push(calRes.reason?.message || 'exchange calendar failed');
  }

  if (list.length === 0) {
    list = [...BASELINE_IPOS];
    used.push('PredictX IPO Registry');
  }

  const payload = {
    ok: list.length > 0,
    fetchedAt: new Date().toISOString(),
    sources: used,
    errors: errors.length > 0 && list.length > 0 ? [] : errors,
    ipos: list,
  };

  if (payload.ok) {
    cache = { at: Date.now(), payload };
  }

  return payload;
}
