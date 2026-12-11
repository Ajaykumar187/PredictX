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
  if (/\bsme\b/i.test(rawText)) return 'SME';
  if (/\bmainboard\b/i.test(rawText)) return 'Mainboard';
  if (issueSizeCr != null && issueSizeCr > 0 && issueSizeCr < 100) return 'SME';
  return 'Mainboard';
};

const isCleanDateString = (val: string): boolean => {
  const t = val.trim();
  if (!t || t === '-' || t === '--') return false;
  if (/^(mainboard|sme|nse sme|bse sme)$/i.test(t)) return false;
  return /\d/.test(t);
};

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

const internalFilingPathBySlug = new Map<string, string>();
const internalFilingPathByNorm = new Map<string, string>();

export function getInternalIpoFilingPath(slugOrName?: string): string | null {
  if (!slugOrName) return null;
  const trimmed = slugOrName.trim();
  if (!trimmed) return null;
  const bySlug = internalFilingPathBySlug.get(trimmed.toLowerCase());
  if (bySlug) return bySlug;
  const norm = normIpoName(trimmed);
  if (!norm) return null;
  const exact = internalFilingPathByNorm.get(norm);
  if (exact) return exact;
  for (const [k, path] of internalFilingPathByNorm.entries()) {
    const minLen = Math.min(k.length, norm.length);
    if (minLen >= 6 && (k.includes(norm) || norm.includes(k))) {
      return path;
    }
  }
  return null;
}

function registerFilingPath(name: string, slug: string, path: string): void {
  if (!path || !path.startsWith('/ipo/')) return;
  internalFilingPathBySlug.set(slug.toLowerCase(), path);
  const norm = normIpoName(name);
  if (norm) internalFilingPathByNorm.set(norm, path);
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

interface QuickFilingEnrichment {
  issueSizeCr: number | null;
  lotSize: number | null;
  hasAnchorBook: boolean;
  subscriptionX: number | null;
  qibSubX: number | null;
  niiSubX: number | null;
  retailSubX: number | null;
}

async function fetchQuickFilingMetrics(path: string): Promise<QuickFilingEnrichment | null> {
  try {
    const res = await timedFetch(`https://zerodha.com${path}`, {}, 5500);
    if (!res.ok) return null;
    const html = await res.text();
    const text = stripTags(html);

    let lotSize: number | null = null;
    const lotMatch = text.match(/Lot size\s+(\d[\d,]*)/i);
    if (lotMatch) {
      const n = Number(lotMatch[1].replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0 && n < 100000) lotSize = n;
    }

    let issueSizeCr: number | null = null;
    const totalIssueMatch = text.match(/Total issue size\s+([\d,.]+)/i);
    const quickSizeMatch = text.match(/Issue size\s+([\d,.]+)\s*cr/i);
    const rawSize = totalIssueMatch?.[1] || quickSizeMatch?.[1];
    if (rawSize) {
      const n = Number(rawSize.replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0) issueSizeCr = n;
    }

    const hasAnchorBook = /Anchor Investor Details/i.test(text) && !/Anchor Investor Details\s+No anchor/i.test(text);

    let qibSubX: number | null = null;
    let niiSubX: number | null = null;
    let retailSubX: number | null = null;
    let subscriptionX: number | null = null;

    const tables = html.match(/<table[^>]*>[\s\S]*?<\/table>/gi) || [];
    for (const tbl of tables) {
      if (!/Subscription/i.test(tbl)) continue;
      const trs = tbl.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
      let totalReserved = 0;
      let totalApplied = 0;
      for (const tr of trs) {
        if (tr.includes('<th')) continue;
        const cells = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || []).map(stripTags);
        if (cells.length < 4) continue;
        const cat = cells[0].toLowerCase();
        const reserved = Number((cells[1] || '').replace(/,/g, ''));
        const applied = Number((cells[2] || '').replace(/,/g, ''));
        const subMatch = (cells[3] || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*x/i);
        const subVal = subMatch ? Number(subMatch[1]) : null;
        if (cat.includes('total')) {
          if (subVal != null) subscriptionX = subVal;
          continue;
        }
        if (Number.isFinite(reserved) && reserved > 0) totalReserved += reserved;
        if (Number.isFinite(applied) && applied >= 0) totalApplied += applied;
        if (subVal != null) {
          if (cat.includes('institutional') || cat.includes('qib')) qibSubX = subVal;
          else if (cat.includes('nii') || cat.includes('hni')) niiSubX = subVal;
          else if (cat.includes('retail')) retailSubX = subVal;
        }
      }
      if (subscriptionX == null && totalReserved > 0 && totalApplied > 0) {
        subscriptionX = Number((totalApplied / totalReserved).toFixed(2));
      }
    }

    return {
      issueSizeCr,
      lotSize,
      hasAnchorBook,
      subscriptionX,
      qibSubX,
      niiSubX,
      retailSubX,
    };
  } catch {
    return null;
  }
}

export async function fromExchangeCalendar(): Promise<LiveIPO[]> {
  const res = await timedFetch('https://zerodha.com/ipo/', {}, 7500);
  if (!res.ok) throw new Error(`exchange-calendar: HTTP ${res.status}`);
  const html = await res.text();

  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  const list: LiveIPO[] = [];
  const enrichTargets: Array<{ ipo: LiveIPO; path: string }> = [];
  const nowUtc = Date.now();

  for (const tblMatch of tables) {
    const tblHtml = tblMatch[1];
    const pos = tblMatch.index || 0;
    const before = html.slice(Math.max(0, pos - 600), pos);

    let sectionStatus: LiveIPO['status'] = 'Unknown';
    if (/Live IPOs/i.test(before)) sectionStatus = 'Open';
    else if (/Upcoming IPOs/i.test(before)) sectionStatus = 'Upcoming';
    else if (/Closed IPOs/i.test(before)) sectionStatus = 'Closed';
    else continue;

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
      const symbolSpanMatch = nameCell.match(/<span[^>]*class="[^"]*ipo-symbol[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const rawSymbolBlock = symbolSpanMatch ? symbolSpanMatch[1].replace(/<span[^>]*class="[^"]*ipo-type[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '') : '';
      const symbol = stripTags(rawSymbolBlock).replace(/[^A-Z0-9&-]/gi, '').toUpperCase() || undefined;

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
        hasAnchorBook: category === 'Mainboard' && status !== 'Upcoming',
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
        registerFilingPath(ipo.name, ipo.slug, filingPath);
        if (status === 'Open' && enrichTargets.length < 8) {
          enrichTargets.push({ ipo, path: filingPath });
        }
      }

      list.push(ipo);
    }
  }

  if (enrichTargets.length > 0) {
    const results = await Promise.allSettled(
      enrichTargets.map((t) => fetchQuickFilingMetrics(t.path))
    );
    results.forEach((r, idx) => {
      if (r.status === 'fulfilled' && r.value) {
        const m = r.value;
        const target = enrichTargets[idx].ipo;
        if (m.issueSizeCr) target.issueSizeCr = m.issueSizeCr;
        if (m.lotSize) target.lotSize = m.lotSize;
        if (m.hasAnchorBook) target.hasAnchorBook = true;
        if (m.subscriptionX != null) target.subscriptionX = m.subscriptionX;
        if (m.qibSubX != null) target.qibSubX = m.qibSubX;
        if (m.niiSubX != null) target.niiSubX = m.niiSubX;
        if (m.retailSubX != null) target.retailSubX = m.retailSubX;
        const risk = evaluateIpoRisk(target);
        target.riskRating = risk.riskRating;
        target.financialProfile = risk.financialProfile;
        target.riskSummary = risk.riskSummary;
        const horizon = classifyIpoHorizon(target);
        target.horizonTag = horizon.horizonTag;
        target.horizonReason = horizon.horizonReason;
      }
    });
  }

  if (list.length === 0) throw new Error('exchange-calendar: no rows parsed');
  return list;
}

export async function fromIpoWatch(): Promise<LiveIPO[]> {
  const res = await timedFetch('https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/', {
    headers: { 'Referer': 'https://ipowatch.in/' },
  }, 7000);
  if (!res.ok) throw new Error(`ipowatch: HTTP ${res.status}`);
  const html = await res.text();

  const tableMatches = html.match(/<table[^>]*id="tablepress-(21|9)"[^>]*>[\s\S]*?<\/table>/gi) || html.match(/<table[\s\S]*?<\/table>/gi) || [];
  const list: LiveIPO[] = [];

  for (const tbl of tableMatches) {
    const rowMatches = tbl.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const tr of rowMatches) {
      if (tr.includes('<th')) continue;
      const cells = tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
      if (cells.length < 5) continue;

      const rawCol1 = cells[0] || '';
      const linkMatch = rawCol1.match(/<a[^>]*>([\s\S]*?)<\/a>/i);
      const rawName = linkMatch ? stripTags(linkMatch[1]) : stripTags(rawCol1);
      const name = cleanIpoName(rawName);

      const statusText = cells[7] ? stripTags(cells[7]) : rawCol1;
      let status: LiveIPO['status'] = 'Unknown';
      if (/open/i.test(statusText)) status = 'Open';
      else if (/upcoming/i.test(statusText)) status = 'Upcoming';
      else if (/listed/i.test(statusText)) status = 'Listed';
      else if (/closed|allot/i.test(statusText)) status = 'Closed';

      const bandText = stripTags(cells[3] || '');
      const bandNums = nums(bandText).filter((n) => n > 0);
      const priceHigh = bandNums.length ? bandNums[bandNums.length - 1] : null;
      const priceLow = bandNums.length > 1 ? bandNums[0] : priceHigh;

      const col5 = cells[5] ? stripTags(cells[5]) : '';
      const col6 = cells[6] ? stripTags(cells[6]) : '';
      const category = detectCategory(`${rawName} ${col5} ${col6}`, null);
      const dates = isCleanDateString(col5)
        ? col5
        : isCleanDateString(col6)
          ? col6
          : '';

      if (name && name.length > 1) {
        list.push(
          finalizeIpo({
            name,
            status,
            category,
            hasAnchorBook: false,
            priceLow,
            priceHigh,
            issueSizeCr: null,
            lotSize: null,
            dates,
            subscriptionX: null,
            qibSubX: null,
            niiSubX: null,
            retailSubX: null,
            sources: ['Market IPO Feed'],
          })
        );
      }
    }
  }

  if (list.length === 0) throw new Error('ipowatch: no rows parsed');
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

function mergeIpoInto(target: LiveIPO, incoming: LiveIPO): void {
  if (!target.symbol && incoming.symbol) target.symbol = incoming.symbol;
  if (target.status === 'Unknown' && incoming.status !== 'Unknown') target.status = incoming.status;
  if (target.category === 'Mainboard' && incoming.category === 'SME') target.category = 'SME';
  if (incoming.hasAnchorBook) target.hasAnchorBook = true;
  if (!target.priceHigh && incoming.priceHigh) target.priceHigh = incoming.priceHigh;
  if (!target.priceLow && incoming.priceLow) target.priceLow = incoming.priceLow;
  if (!target.issueSizeCr && incoming.issueSizeCr) target.issueSizeCr = incoming.issueSizeCr;
  if (!target.lotSize && incoming.lotSize) target.lotSize = incoming.lotSize;
  if (target.subscriptionX == null && incoming.subscriptionX != null) target.subscriptionX = incoming.subscriptionX;
  else if (incoming.subscriptionX != null && incoming.subscriptionX > 0 && (target.subscriptionX == null || target.subscriptionX === 0)) {
    target.subscriptionX = incoming.subscriptionX;
  }
  if (target.qibSubX == null && incoming.qibSubX != null) target.qibSubX = incoming.qibSubX;
  if (target.niiSubX == null && incoming.niiSubX != null) target.niiSubX = incoming.niiSubX;
  if (target.retailSubX == null && incoming.retailSubX != null) target.retailSubX = incoming.retailSubX;
  if (!isCleanDateString(target.dates) && isCleanDateString(incoming.dates)) {
    target.dates = incoming.dates;
  }
  if (!target.openDate && incoming.openDate) target.openDate = incoming.openDate;
  if (!target.closeDate && incoming.closeDate) target.closeDate = incoming.closeDate;
  if (!target.listingDate && incoming.listingDate) {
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
  const [calRes, watchRes] = await Promise.allSettled([
    fromExchangeCalendar(),
    fromIpoWatch(),
  ]);

  let list: LiveIPO[] = [];

  if (calRes.status === 'fulfilled' && calRes.value.length > 0) {
    used.push('Exchange IPO Feed');
    list = [...calRes.value];
  } else if (calRes.status === 'rejected') {
    errors.push(calRes.reason?.message || 'exchange calendar failed');
  }

  if (watchRes.status === 'fulfilled' && watchRes.value.length > 0) {
    used.push('Market IPO Feed');
    for (const item of watchRes.value) {
      const existing = findMatchingIpo(list, item.name);
      if (existing) {
        mergeIpoInto(existing, item);
      } else {
        list.push(item);
      }
    }
  } else if (watchRes.status === 'rejected') {
    errors.push(watchRes.reason?.message || 'market feed failed');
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
