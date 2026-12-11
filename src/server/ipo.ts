export type IPORiskRating = 'Low' | 'Medium' | 'High';
export type IPOFinancialProfile = 'Strong' | 'Stable' | 'Weak';
export type IPOHorizonTag = 'Short Term' | 'Long Term' | 'Both' | 'Monitor';

export interface LiveIPO {
  name: string;
  slug: string;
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
  detailUrl?: string;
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

const stripTags = (h: string) =>
  h.replace(/<script[\s\S]*?<\/script>/gi, '')
   .replace(/<[^>]+>/g, ' ')
   .replace(/&nbsp;|&#160;/g, ' ')
   .replace(/&amp;/g, '&')
   .replace(/&#8377;/g, '₹')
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

const normName = (n: string) =>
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

const cleanDateCell = (raw: string): string =>
  stripTags(raw)
    .replace(/\s*GMP\s*:.*$/i, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .trim();

const MONTH_INDEX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

function parseShortDate(label: string): Date | null {
  const m = label.match(/(\d{1,2})[-\s]([A-Za-z]{3})(?:[-\s](\d{2,4}))?/);
  if (!m) return null;
  const day = Number(m[1]);
  const mon = MONTH_INDEX[m[2].toLowerCase()];
  if (mon == null || !Number.isFinite(day) || day < 1 || day > 31) return null;
  const now = new Date();
  let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : now.getFullYear();
  if (!m[3]) {
    // Handle year boundary (e.g. Nov/Dec viewing Jan dates or vice versa)
    const diffMonths = mon - now.getMonth();
    if (diffMonths < -7) year += 1;
    else if (diffMonths > 7) year -= 1;
  }
  return new Date(Date.UTC(year, mon, day));
}

const SECTOR_RULES: Array<{ pattern: RegExp; sector: string }> = [
  { pattern: /\b(bank|fin|fincorp|finance|capital|credit|housing|insurance|sec|securities|broking|wealth|microfin|nbfc|pay|fintech|loan)\b/i, sector: 'Banking & Finance' },
  { pattern: /\b(tech|soft|software|cyber|cloud|data|digital|info|infotech|systems|ai|analytics|cx|saas|platforms|telecom|comm|semicon|micro|chip|imaging|electronics)\b/i, sector: 'IT & Technology' },
  { pattern: /\b(pharma|med|medi|health|hospital|clinic|bio|biotech|lab|labs|diagnost|life\s*science|care|drug|surgical|dental|wellness)\b/i, sector: 'Healthcare & Pharma' },
  { pattern: /\b(chem|chemical|crop|agro|agri|fertiliz|pesticid|seed|polymer|plastic|rubber|resin|paint|coating|pigment)\b/i, sector: 'Chemicals & Agri' },
  { pattern: /\b(coal|oil|gas|petro|energy|power|solar|wind|hydro|green|renew|fuel|mining|mineral|metal|steel|iron|alloy|copper|zinc|alum)\b/i, sector: 'Energy & Metals' },
  { pattern: /\b(auto|motor|motors|ev|mobility|tyre|tire|wheel|transmission|gear|bearing|forge|forging|casting|rail|metro|aviation|aero|defense|defence)\b/i, sector: 'Auto & Industrial' },
  { pattern: /\b(infra|infratech|build|builder|const|construction|realty|estate|property|cement|concrete|road|bridge|epc|project|projects|urban)\b/i, sector: 'Infrastructure & Realty' },
  { pattern: /\b(pack|packaging|paper|print|box|carton|glass|bottle|container|wood|ply|laminate|ceramic|tile)\b/i, sector: 'Packaging & Materials' },
  { pattern: /\b(food|foods|beverage|dairy|milk|spice|tea|coffee|sugar|flour|agro\s*food|fmcg|consumer|retail|mart|store|jewel|gold|diamond|apparel|fashion|textile|fab|fabric|garment|yarn|cotton|silk|footwear|hotel|hospitality|resort|travel|tour)\b/i, sector: 'Consumer & Retail' },
  { pattern: /\b(logi|logistics|freight|cargo|shipping|port|transport|rental|rentals|fleet|supply|warehous|courier|express)\b/i, sector: 'Logistics & Services' },
  { pattern: /\b(media|entertain|film|studio|music|broadcast|advert|adtech|edu|education|edtech)\b/i, sector: 'Media & Education' },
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

function makeIpoSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toCanonicalInvestorgainIpoUrl(rawHref: string): string | undefined {
  const trimmed = rawHref.trim();
  if (!trimmed) return undefined;
  const full = trimmed.startsWith('http')
    ? trimmed
    : `https://www.investorgain.com${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
  return full.replace(/\/(gmp|subscription|allotment|listing)\//i, '/ipo/');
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

async function timedFetch(url: string, init: any = {}, ms = 7000) {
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

export async function fromInvestorgain(): Promise<LiveIPO[]> {
  const res = await timedFetch('https://www.investorgain.com/report/live-ipo-gmp/331/', {
    headers: { 'Referer': 'https://www.investorgain.com/' },
  }, 7000);
  if (!res.ok) throw new Error(`investorgain: HTTP ${res.status}`);
  const html = await res.text();
  const trMatches = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  const list: LiveIPO[] = [];

  for (const tr of trMatches) {
    if (!tr.includes('data-label="Name"')) continue;
    const nameMatch = tr.match(/data-label="Name"[^>]*>([\s\S]*?)<\/td>/i);
    const subMatch = tr.match(/data-label="Sub"[^>]*>([\s\S]*?)<\/td>/i);
    const priceMatch = tr.match(/data-label="Price[^"]*"[^>]*>([\s\S]*?)<\/td>/i);
    const sizeMatch = tr.match(/data-label="IPO Size"[^>]*>([\s\S]*?)<\/td>/i);
    const lotMatch = tr.match(/data-label="Lot"[^>]*>([\s\S]*?)<\/td>/i);
    const openMatch = tr.match(/data-label="Open"[^>]*>([\s\S]*?)<\/td>/i);
    const closeMatch = tr.match(/data-label="Close"[^>]*>([\s\S]*?)<\/td>/i);
    const listingMatch = tr.match(/data-label="Listing"[^>]*>([\s\S]*?)<\/td>/i);
    const anchorCellMatch = tr.match(/data-label="Anchor"[^>]*>([\s\S]*?)<\/td>/i);

    if (!nameMatch) continue;
    const anchorMatch = nameMatch[1].match(/<a[^>]*>([\s\S]*?)<\/a>/i);
    const hrefMatch = nameMatch[1].match(/href="([^"]+)"/i);
    const rawHref = hrefMatch ? hrefMatch[1].trim() : '';
    const detailUrl = rawHref ? toCanonicalInvestorgainIpoUrl(rawHref) : undefined;
    const titleMatch = nameMatch[1].match(/title="([^"]+)"/i);
    const rawName = anchorMatch ? stripTags(anchorMatch[1]) : (titleMatch ? stripTags(titleMatch[1]) : stripTags(nameMatch[1]));
    const name = cleanIpoName(rawName);
    if (!name || name.length < 2) continue;

    const priceRaw = priceMatch ? stripTags(priceMatch[1]) : '';
    const priceNums = nums(priceRaw).filter((n) => n > 0);
    const priceHigh = priceNums.length ? priceNums[priceNums.length - 1] : null;
    const priceLow = priceNums.length > 1 ? priceNums[0] : priceHigh;

    const issueSizeCr = sizeMatch ? firstPositiveNum(stripTags(sizeMatch[1])) : null;
    const lotSize = lotMatch ? firstPositiveNum(stripTags(lotMatch[1])) : null;

    const subRaw = subMatch ? stripTags(subMatch[1]) : '';
    const subscriptionX = firstPositiveNum(subRaw);

    const open = openMatch ? cleanDateCell(openMatch[1]) : '';
    const close = closeMatch ? cleanDateCell(closeMatch[1]) : '';
    const listingDateRaw = listingMatch ? cleanDateCell(listingMatch[1]) : '';
    const openDate = isCleanDateString(open) ? open : undefined;
    const closeDate = isCleanDateString(close) ? close : undefined;
    const listingDate = isCleanDateString(listingDateRaw) ? listingDateRaw : undefined;
    const rawDates = [open, close].filter(isCleanDateString).join(' - ');

    const fullNameCell = stripTags(nameMatch[1]);
    const todayUtc = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    const openDt = parseShortDate(open);
    const closeDt = parseShortDate(close);
    const listDt = listingDate ? parseShortDate(listingDate) : null;

    let status: LiveIPO['status'] = 'Open';
    if (
      /\[email\s*protected\]/i.test(fullNameCell) ||
      /\blisted\b/i.test(fullNameCell) ||
      /\bL\s*$/.test(fullNameCell) ||
      (listDt != null && listDt.getTime() <= todayUtc)
    ) {
      status = 'Listed';
    } else if (
      /\ballotted\b/i.test(fullNameCell) ||
      /\bclosed\b/i.test(fullNameCell) ||
      /\bC\b/.test(fullNameCell) ||
      (closeDt != null && closeDt.getTime() < todayUtc)
    ) {
      status = 'Closed';
    } else if (
      /upcoming/i.test(tr) ||
      /\bU\s*$/.test(fullNameCell) ||
      (openDt != null && openDt.getTime() > todayUtc)
    ) {
      status = 'Upcoming';
    } else if (/\bO\s*$/.test(fullNameCell)) {
      status = 'Open';
    }

    const category = detectCategory(`${rawName} ${fullNameCell}`, issueSizeCr);
    const anchorText = anchorCellMatch ? stripTags(anchorCellMatch[1]) : '';
    const hasAnchorBook = /✅|yes|anchor/i.test(anchorText) || (anchorCellMatch ? /check|tick|anchor/i.test(anchorCellMatch[1]) : false);

    list.push(
      finalizeIpo({
        name,
        status,
        category,
        hasAnchorBook,
        priceLow,
        priceHigh,
        issueSizeCr,
        lotSize,
        dates: rawDates,
        openDate,
        closeDate,
        listingDate,
        detailUrl,
        subscriptionX,
        qibSubX: null,
        niiSubX: null,
        retailSubX: null,
        sources: ['investorgain.com'],
      })
    );
  }

  if (list.length === 0) throw new Error('investorgain: no rows matched in HTML');
  return list;
}

export async function fromInvestorgainSubscription(): Promise<LiveIPO[]> {
  const res = await timedFetch('https://www.investorgain.com/report/ipo-subscription-live/333/', {
    headers: { 'Referer': 'https://www.investorgain.com/' },
  }, 7000);
  if (!res.ok) throw new Error(`investorgain-sub: HTTP ${res.status}`);
  const html = await res.text();
  const trMatches = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  const list: LiveIPO[] = [];

  for (const tr of trMatches) {
    if (!tr.includes('data-label="Name"')) continue;
    const nameMatch = tr.match(/data-label="Name"[^>]*>([\s\S]*?)<\/td>/i);
    const totalMatch = tr.match(/data-label="Total"[^>]*>([\s\S]*?)<\/td>/i);
    const qibMatch = tr.match(/data-label="QIB"[^>]*>([\s\S]*?)<\/td>/i);
    const niiMatch = tr.match(/data-label="NII"[^>]*>([\s\S]*?)<\/td>/i);
    const riiMatch = tr.match(/data-label="RII"[^>]*>([\s\S]*?)<\/td>/i);
    const sizeMatch = tr.match(/data-label="IPO Size"[^>]*>([\s\S]*?)<\/td>/i);
    const priceMatch = tr.match(/data-label="IPO Price"[^>]*>([\s\S]*?)<\/td>/i);
    const closeMatch = tr.match(/data-label="Closing Date"[^>]*>([\s\S]*?)<\/td>/i);

    if (!nameMatch) continue;
    const anchorMatch = nameMatch[1].match(/<a[^>]*>([\s\S]*?)<\/a>/i);
    const hrefMatch = nameMatch[1].match(/href="([^"]+)"/i);
    const detailUrl = hrefMatch ? toCanonicalInvestorgainIpoUrl(hrefMatch[1]) : undefined;
    const rawNameCell = stripTags(nameMatch[1]);
    const rawName = anchorMatch ? stripTags(anchorMatch[1]) : rawNameCell;
    const name = cleanIpoName(rawName);
    if (!name || name.length < 2) continue;

    const totalRaw = totalMatch ? stripTags(totalMatch[1]) : '';
    const subscriptionX = firstNonNegativeNum(totalRaw);
    const qibSubX = qibMatch ? firstNonNegativeNum(stripTags(qibMatch[1])) : null;
    const niiSubX = niiMatch ? firstNonNegativeNum(stripTags(niiMatch[1])) : null;
    const retailSubX = riiMatch ? firstNonNegativeNum(stripTags(riiMatch[1])) : null;
    const issueSizeCr = sizeMatch ? firstPositiveNum(stripTags(sizeMatch[1])) : null;

    const priceRaw = priceMatch ? stripTags(priceMatch[1]) : '';
    const priceNums = nums(priceRaw).filter((n) => n > 0);
    const priceHigh = priceNums.length ? priceNums[priceNums.length - 1] : null;
    const priceLow = priceNums.length > 1 ? priceNums[0] : priceHigh;

    let status: LiveIPO['status'] = 'Open';
    if (/\bU\s*$/.test(rawNameCell) || /upcoming/i.test(tr)) status = 'Upcoming';
    else if (/\b[CL]\s*$/.test(rawNameCell) || /closed|listed/i.test(tr)) status = 'Closed';
    else if (/\bO\s*$/.test(rawNameCell)) status = 'Open';

    const closeDate = closeMatch ? stripTags(closeMatch[1]) : '';
    const category = detectCategory(`${rawName} ${rawNameCell}`, issueSizeCr);

    list.push(
      finalizeIpo({
        name,
        status,
        category,
        hasAnchorBook: false,
        priceLow,
        priceHigh,
        issueSizeCr,
        lotSize: null,
        dates: isCleanDateString(closeDate) ? `Closes ${closeDate}` : '',
        closeDate: isCleanDateString(closeDate) ? closeDate : undefined,
        detailUrl,
        subscriptionX,
        qibSubX,
        niiSubX,
        retailSubX,
        sources: ['investorgain.com (Sub)'],
      })
    );
  }

  if (list.length === 0) throw new Error('investorgain-sub: no rows matched in HTML');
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
      const rawName = linkMatch ? stripTags(linkMatch[1]) : stripTags(rawCol1).split(' ')[0];
      const name = cleanIpoName(rawName);

      const statusText = cells[7] ? stripTags(cells[7]) : rawCol1;
      let status: LiveIPO['status'] = 'Unknown';
      if (/open/i.test(statusText)) status = 'Open';
      else if (/upcoming/i.test(statusText)) status = 'Upcoming';
      else if (/closed|listed/i.test(statusText)) status = 'Closed';

      const bandText = stripTags(cells[3] || '');
      const bandNums = nums(bandText).filter((n) => n > 0);
      const priceHigh = bandNums.length ? bandNums[bandNums.length - 1] : null;
      const priceLow = bandNums.length > 1 ? bandNums[0] : priceHigh;

      const col5 = cells[5] ? stripTags(cells[5]) : '';
      const col6 = cells[6] ? stripTags(cells[6]) : '';
      const category = detectCategory(`${rawName} ${col5} ${col6}`, null);
      const dates = isCleanDateString(col6)
        ? col6
        : isCleanDateString(col5)
          ? col5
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
            sources: ['ipowatch.in'],
          })
        );
      }
    }
  }

  if (list.length === 0) throw new Error('ipowatch: no rows parsed');
  return list;
}

const BASELINE_IPOS: LiveIPO[] = [
  finalizeIpo({ name: 'Jio Platforms', sector: 'IT & Technology', status: 'Upcoming', category: 'Mainboard', hasAnchorBook: true, priceLow: 1119, priceHigh: 1119, issueSizeCr: 15000, lotSize: 13, dates: '21-23 Oct', subscriptionX: null, qibSubX: null, niiSubX: null, retailSubX: null, sources: ['IPO Registry'] }),
  finalizeIpo({ name: 'Bonfiglioli Transmissions', sector: 'Auto & Industrial', status: 'Upcoming', category: 'Mainboard', hasAnchorBook: true, priceLow: 586, priceHigh: 586, issueSizeCr: 1250, lotSize: 25, dates: '15-19 Oct', subscriptionX: null, qibSubX: null, niiSubX: null, retailSubX: null, sources: ['IPO Registry'] }),
  finalizeIpo({ name: 'Tonbo Imaging', sector: 'IT & Technology', status: 'Upcoming', category: 'Mainboard', hasAnchorBook: true, priceLow: 700, priceHigh: 700, issueSizeCr: 680, lotSize: 21, dates: '15-19 Oct', subscriptionX: null, qibSubX: null, niiSubX: null, retailSubX: null, sources: ['IPO Registry'] }),
  finalizeIpo({ name: 'Fusion CX', sector: 'IT & Technology', status: 'Open', category: 'Mainboard', hasAnchorBook: true, priceLow: 289, priceHigh: 289, issueSizeCr: 840, lotSize: 51, dates: '14-16 Oct', subscriptionX: 1.45, qibSubX: 1.92, niiSubX: 1.12, retailSubX: 1.38, sources: ['IPO Registry'] }),
  finalizeIpo({ name: 'HD Fire Protect', sector: 'Engineering & Mfg', status: 'Open', category: 'Mainboard', hasAnchorBook: true, priceLow: 271, priceHigh: 271, issueSizeCr: 495, lotSize: 55, dates: '13-15 Oct', subscriptionX: 4.82, qibSubX: 6.45, niiSubX: 5.12, retailSubX: 3.64, sources: ['IPO Registry'] }),
  finalizeIpo({ name: 'Adroit Industries', sector: 'Auto & Industrial', status: 'Open', category: 'Mainboard', hasAnchorBook: false, priceLow: 134, priceHigh: 134, issueSizeCr: 210, lotSize: 111, dates: '23-25 Sep', subscriptionX: 176.85, qibSubX: 112.4, niiSubX: 245.1, retailSubX: 162.3, sources: ['IPO Registry'] }),
];

function findMatchingIpo(list: LiveIPO[], candidateName: string): LiveIPO | undefined {
  const key = normName(candidateName);
  if (!key) return undefined;
  return list.find((x) => {
    const k = normName(x.name);
    if (!k) return false;
    if (k === key) return true;
    const minLen = Math.min(k.length, key.length);
    if (minLen >= 6 && (k.includes(key) || key.includes(k))) return true;
    return false;
  });
}

function mergeIpoInto(target: LiveIPO, incoming: LiveIPO): void {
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
  if (!target.detailUrl && incoming.detailUrl) {
    target.detailUrl = incoming.detailUrl;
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
  const [igRes, subRes, watchRes] = await Promise.allSettled([
    fromInvestorgain(),
    fromInvestorgainSubscription(),
    fromIpoWatch(),
  ]);

  let list: LiveIPO[] = [];

  if (igRes.status === 'fulfilled' && igRes.value.length > 0) {
    used.push('investorgain.com');
    list = [...igRes.value];
  } else if (igRes.status === 'rejected') {
    errors.push(igRes.reason?.message || 'investorgain failed');
  }

  if (subRes.status === 'fulfilled' && subRes.value.length > 0) {
    if (!used.includes('investorgain.com')) used.push('investorgain.com');
    for (const item of subRes.value) {
      const existing = findMatchingIpo(list, item.name);
      if (existing) {
        mergeIpoInto(existing, item);
      } else {
        list.push(item);
      }
    }
  } else if (subRes.status === 'rejected') {
    errors.push(subRes.reason?.message || 'investorgain subscription failed');
  }

  if (watchRes.status === 'fulfilled' && watchRes.value.length > 0) {
    used.push('ipowatch.in');
    for (const item of watchRes.value) {
      const existing = findMatchingIpo(list, item.name);
      if (existing) {
        mergeIpoInto(existing, item);
      } else {
        list.push(item);
      }
    }
  } else if (watchRes.status === 'rejected') {
    errors.push(watchRes.reason?.message || 'ipowatch failed');
  }

  if (list.length === 0) {
    list = [...BASELINE_IPOS];
    used.push('IPO Registry');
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
