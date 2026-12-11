import { getLiveIpos, type LiveIPO } from './ipo.js';

export interface InvestorGainKeyValue {
  label: string;
  value: string;
}

export interface InvestorGainTimelineItem {
  event: string;
  date: string;
  active: boolean;
}

export interface InvestorGainLotItem {
  category: string;
  amount: string;
  lots: string;
  shares: string;
}

export interface InvestorGainTableData {
  headers: string[];
  rows: string[][];
}

export interface InvestorGainPeerItem {
  company: string;
  isSubjectIpo: boolean;
  metrics: Array<{ label: string; value: string }>;
}

export interface InvestorGainRegistrarInfo {
  name: string;
  address: string;
  website?: string;
  phone?: string;
  email?: string;
}

export interface InvestorGainDetailPayload {
  ok: boolean;
  name: string;
  title: string;
  sourceSite: 'InvestorGain.com';
  sourceUrl: string;
  fetchedAt: string;
  lastUpdated?: string;
  summary?: string;
  liveFeedMatch?: LiveIPO | null;
  details: InvestorGainKeyValue[];
  timeline: InvestorGainTimelineItem[];
  lotSizeNote?: string;
  lotSizes: InvestorGainLotItem[];
  reservationSummary?: string;
  reservation: InvestorGainTableData | null;
  about: {
    sector?: string;
    incorporated?: string;
    paragraphs: string[];
    strengths: string[];
  };
  objectives: InvestorGainTableData | null;
  financialsSummary?: string;
  financials: InvestorGainTableData | null;
  kpis: InvestorGainTableData | null;
  valuation: InvestorGainTableData | null;
  peers: InvestorGainPeerItem[];
  leadManagers: string[];
  registrar: InvestorGainRegistrarInfo | null;
  error?: string;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const detailCache = new Map<string, { at: number; data: InvestorGainDetailPayload }>();
const CACHE_TTL_MS = 10 * 60_000;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&#8377;|&rupee;/gi, '₹')
    .replace(/&ndash;|&#8211;/gi, '–')
    .replace(/&mdash;|&#8212;/gi, '—')
    .replace(/&middot;|&#183;/gi, '·')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\[email\s*protected\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeCfEmail(hex: string): string | undefined {
  try {
    if (!hex || hex.length < 4) return undefined;
    const key = parseInt(hex.slice(0, 2), 16);
    if (!Number.isFinite(key)) return undefined;
    let out = '';
    for (let i = 2; i < hex.length; i += 2) {
      const code = parseInt(hex.slice(i, i + 2), 16) ^ key;
      out += String.fromCharCode(code);
    }
    return out.includes('@') ? out : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeInvestorgainIpoUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const full = trimmed.startsWith('http')
      ? trimmed
      : `https://www.investorgain.com${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
    const parsed = new URL(full);
    if (!/investorgain\.com$/i.test(parsed.hostname)) return null;
    // Convert /gmp/<slug>/<id>/ or /subscription/<slug>/<id>/ to canonical /ipo/<slug>/<id>/
    parsed.pathname = parsed.pathname.replace(/^\/(gmp|subscription|allotment|listing)\//i, '/ipo/');
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function toIpoSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractSectionById(cleanHtml: string, id: string, stopIds: string[]): string {
  const marker = new RegExp(`id=["']${id}["']`, 'i');
  const startMatch = marker.exec(cleanHtml);
  if (!startMatch) return '';
  const startIdx = startMatch.index;
  let endIdx = cleanHtml.length;

  for (const stopId of stopIds) {
    if (stopId.toLowerCase() === id.toLowerCase()) continue;
    const stopRe = new RegExp(`id=["']${stopId}["']`, 'i');
    const sub = cleanHtml.slice(startIdx + startMatch[0].length);
    const stopMatch = stopRe.exec(sub);
    if (stopMatch) {
      const candidateEnd = startIdx + startMatch[0].length + stopMatch.index;
      if (candidateEnd < endIdx) endIdx = candidateEnd;
    }
  }
  return cleanHtml.slice(startIdx, Math.min(endIdx, startIdx + 32000));
}

function parseHtmlTable(tableHtml: string): InvestorGainTableData | null {
  const rowMatches = tableHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  if (rowMatches.length === 0) return null;

  const isPromoRow = (cells: string[]) => {
    const joined = cells.join(' ');
    return (
      /open free account|a\/c opening|free mf|demat account|₹0 amc|f&o trade/i.test(joined) ||
      joined.length === 0
    );
  };

  let headers: string[] = [];
  const rows: string[][] = [];

  for (let i = 0; i < rowMatches.length; i++) {
    const tr = rowMatches[i];
    const hasTh = /<th\b/i.test(tr);
    const cellMatches = tr.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || [];
    const cells = cellMatches.map((c) => stripTags(c));
    if (cells.length === 0 || isPromoRow(cells)) continue;

    if (headers.length === 0 && (hasTh || i === 0)) {
      headers = cells;
    } else {
      rows.push(cells);
    }
  }

  if (headers.length === 0 && rows.length === 0) return null;
  return { headers, rows };
}

function parseDetailsSection(sectionHtml: string): {
  summary?: string;
  details: InvestorGainKeyValue[];
} {
  const bodyMatch = sectionHtml.match(/itemProp=["']articleBody["'][^>]*content=["']([^"']+)["']/i);
  const summary = bodyMatch ? decodeHtmlEntities(bodyMatch[1]).replace(/\s+/g, ' ').trim() : undefined;

  const details: InvestorGainKeyValue[] = [];
  const seen = new Set<string>();
  const tables = sectionHtml.match(/<table[^>]*>[\s\S]*?<\/table>/gi) || [];

  for (const tbl of tables) {
    const trMatches = tbl.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const tr of trMatches) {
      const cells = (tr.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map((c) => stripTags(c));
      if (cells.length < 2) continue;
      const label = cells[0];
      const value = cells[1];
      if (!label || !value) continue;
      if (/open free account|a\/c opening|gmp|grey market|drhp|final prospectus/i.test(`${label} ${value}`)) {
        continue;
      }
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      details.push({ label, value });
    }
  }

  return { summary, details };
}

function parseTimelineSection(sectionHtml: string): InvestorGainTimelineItem[] {
  const items: InvestorGainTimelineItem[] = [];
  const blocks = sectionHtml.split(/<div[^>]*class=["'][^"']*tl-item[^"']*["'][^>]*>/i).slice(1);

  for (const block of blocks) {
    const active = /class=["'][^"']*tl-dot[^"']*active/i.test(block);
    const titleMatch =
      block.match(/<span[^>]*itemProp=["']name["'][^>]*>([\s\S]*?)<\/span>/i) ||
      block.match(/<div[^>]*class=["'][^"']*tl-title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const dateMetaMatch = block.match(/itemProp=["']description["'][^>]*content=["']([^"']+)["']/i);
    const dateDivMatch = block.match(/<div[^>]*class=["'][^"']*tl-date[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);

    const event = titleMatch ? stripTags(titleMatch[1]) : '';
    const date = dateMetaMatch
      ? decodeHtmlEntities(dateMetaMatch[1]).trim()
      : dateDivMatch
        ? stripTags(dateDivMatch[1])
        : '';

    if (event && date) {
      items.push({ event, date, active });
    }
  }
  return items;
}

function parseLotSizeSection(sectionHtml: string): {
  lotSizeNote?: string;
  lotSizes: InvestorGainLotItem[];
} {
  const descMatch = sectionHtml.match(/<p[^>]*class=["'][^"']*d-card-desc[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
  const lotSizeNote = descMatch ? stripTags(descMatch[1]) : undefined;

  const lotSizes: InvestorGainLotItem[] = [];
  const halves = sectionHtml.split(/<div[^>]*class=["'][^"']*lot-card-half[^"']*["'][^>]*>/i).slice(1);

  for (const half of halves) {
    const labelMatch = half.match(/class=["'][^"']*lot-card-label[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const amtMatch = half.match(/class=["'][^"']*lot-card-amount[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const metaPairs = [
      ...half.matchAll(
        /class=["'][^"']*lot-card-meta-lbl[^"']*["'][^>]*>([\s\S]*?)<\/span>[\s\S]*?class=["'][^"']*lot-card-meta-val[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi
      ),
    ];

    const category = labelMatch ? stripTags(labelMatch[1]) : '';
    const amount = amtMatch ? stripTags(amtMatch[1]) : '';
    let lots = '';
    let shares = '';
    for (const pair of metaPairs) {
      const k = stripTags(pair[1]).toLowerCase();
      const v = stripTags(pair[2]);
      if (k.includes('lot')) lots = v;
      else if (k.includes('share')) shares = v;
    }

    if (category && (amount || shares)) {
      lotSizes.push({
        category,
        amount: amount || '—',
        lots: lots || '—',
        shares: shares || '—',
      });
    }
  }

  if (lotSizes.length === 0) {
    const tblMatch = sectionHtml.match(/<table[^>]*>[\s\S]*?<\/table>/i);
    if (tblMatch) {
      const parsed = parseHtmlTable(tblMatch[0]);
      if (parsed) {
        for (const r of parsed.rows) {
          if (r.length >= 4) {
            lotSizes.push({
              category: r[0],
              lots: r[1],
              shares: r[2],
              amount: r[3],
            });
          }
        }
      }
    }
  }

  return { lotSizeNote, lotSizes };
}

function parseAboutSection(sectionHtml: string): InvestorGainDetailPayload['about'] {
  const plain = stripTags(sectionHtml);
  const sectorMatch = plain.match(/Sector\s*[-–:]\s*([A-Za-z0-9 &,/-]{2,50}?)(?=\s+Incorporated|\s+[A-Z][a-z]+\s+Limited|\s+The\s+company|$)/i);
  const incMatch = plain.match(/Incorporated\s*(?:in\s*)?(\d{4})/i);

  const paragraphs: string[] = [];
  const pMatches = sectionHtml.match(/<p[^>]*>([\s\S]*?)<\/p>/gi) || [];
  for (const p of pMatches) {
    const t = stripTags(p);
    if (t.length >= 35 && !/open free account|demat account|grey market|gmp/i.test(t)) {
      paragraphs.push(t);
    }
  }

  const strengths: string[] = [];
  const liMatches = sectionHtml.match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
  for (const li of liMatches) {
    const t = stripTags(li);
    if (t.length >= 15 && t.length <= 260 && !/open free account|demat account/i.test(t)) {
      strengths.push(t);
    }
  }

  return {
    sector: sectorMatch ? sectorMatch[1].trim() : undefined,
    incorporated: incMatch ? incMatch[1].trim() : undefined,
    paragraphs: paragraphs.slice(0, 6),
    strengths: strengths.slice(0, 8),
  };
}

function parsePeersSection(sectionHtml: string): InvestorGainPeerItem[] {
  const peers: InvestorGainPeerItem[] = [];
  const cards = sectionHtml.split(/<div[^>]*class=["'][^"']*peer-card[^"']*["'][^>]*>/i).slice(1);

  for (const card of cards) {
    const nameMatch = card.match(/class=["'][^"']*peer-company-name[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (!nameMatch) continue;
    const company = stripTags(nameMatch[1]);
    if (!company) continue;
    const isSubjectIpo = /subject\s*ipo/i.test(card.slice(0, 450));

    const metrics: Array<{ label: string; value: string }> = [];
    const chipMatches = [
      ...card.matchAll(
        /class=["'][^"']*peer-chip-lbl[^"']*["'][^>]*>([\s\S]*?)<\/span>[\s\S]*?class=["'][^"']*peer-chip-val[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi
      ),
    ];
    for (const chip of chipMatches) {
      const label = stripTags(chip[1]);
      const value = stripTags(chip[2]);
      if (label && value) metrics.push({ label, value });
    }

    if (metrics.length > 0) {
      peers.push({ company, isSubjectIpo, metrics });
    }
  }

  return peers;
}

function parseLeadManagers(sectionHtml: string): string[] {
  const list: string[] = [];
  const links = sectionHtml.match(/class=["'][^"']*ipo-acc-mgr-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi) || [];
  for (const l of links) {
    const text = stripTags(l);
    if (text && !list.includes(text)) list.push(text);
  }
  if (list.length === 0) {
    const liMatches = sectionHtml.match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
    for (const li of liMatches) {
      const text = stripTags(li).replace(/^\d+\s*/, '').trim();
      if (text.length >= 4 && !list.includes(text)) list.push(text);
    }
  }
  return list.slice(0, 10);
}

function parseRegistrar(sectionHtml: string): InvestorGainRegistrarInfo | null {
  const proseMatch = sectionHtml.match(/class=["'][^"']*ipo-acc-registrar-html[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const body = proseMatch ? proseMatch[1] : sectionHtml;
  const strongMatch = body.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);
  const name = strongMatch ? stripTags(strongMatch[1]) : '';
  if (!name || /website|phone|email/i.test(name)) return null;

  const websiteMatch = body.match(/href=["'](https?:\/\/[^"']+)["']/i);
  const phoneMatch = body.match(/Phone:\s*<\/strong>\s*([^<\n]+)/i) || body.match(/Phone:\s*([+0-9/\-\s()]{6,40})/i);
  const cfEmailMatch = body.match(/data-cfemail=["']([a-f0-9]+)["']/i);
  const plainEmailMatch = body.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);

  const email = cfEmailMatch ? decodeCfEmail(cfEmailMatch[1]) : plainEmailMatch?.[1];
  const beforeContact = body.split(/<strong[^>]*>\s*(?:Website|Phone|Email)/i)[0] || '';
  const withoutStrongName = beforeContact.replace(/<strong[^>]*>[\s\S]*?<\/strong>/i, '');
  const address = stripTags(withoutStrongName).replace(/^,+|,+$/g, '').trim();

  return {
    name,
    address,
    website: websiteMatch?.[1],
    phone: phoneMatch ? stripTags(phoneMatch[1]) : undefined,
    email,
  };
}

const SECTION_STOP_IDS = [
  'details',
  'gmp',
  'timeline',
  'subscription',
  'biddingDetails',
  'lotsize',
  'reservation',
  'about-company',
  'objectives',
  'financials',
  'kpi',
  'peers',
  'issue-expenses',
  'about',
  'leadmanager',
  'registrar',
  'feedback',
];

export async function fetchInvestorgainIpoDetail(params: {
  name?: string;
  slug?: string;
  detailUrl?: string;
  force?: boolean;
}): Promise<InvestorGainDetailPayload> {
  const liveData = await getLiveIpos(false).catch(() => ({ ipos: [] as LiveIPO[] }));
  const ipos: LiveIPO[] = Array.isArray(liveData?.ipos) ? liveData.ipos : [];

  const reqSlug = params.slug ? toIpoSlug(params.slug) : params.name ? toIpoSlug(params.name) : '';
  const liveMatch =
    ipos.find((x) => toIpoSlug(x.name) === reqSlug) ||
    ipos.find((x) => params.name && x.name.toLowerCase() === params.name.trim().toLowerCase()) ||
    ipos.find((x) => reqSlug.length >= 4 && toIpoSlug(x.name).includes(reqSlug)) ||
    null;

  const resolvedName = liveMatch?.name || params.name?.trim() || params.slug?.replace(/-/g, ' ') || 'IPO';
  const canonicalUrl =
    normalizeInvestorgainIpoUrl(params.detailUrl) ||
    normalizeInvestorgainIpoUrl(liveMatch?.detailUrl);

  if (!canonicalUrl) {
    return {
      ok: false,
      name: resolvedName,
      title: `${resolvedName} IPO Details`,
      sourceSite: 'InvestorGain.com',
      sourceUrl: 'https://www.investorgain.com/report/live-ipo-gmp/331/',
      fetchedAt: new Date().toISOString(),
      liveFeedMatch: liveMatch,
      details: [],
      timeline: [],
      lotSizes: [],
      reservation: null,
      about: { paragraphs: [], strengths: [] },
      objectives: null,
      financials: null,
      kpis: null,
      valuation: null,
      peers: [],
      leadManagers: [],
      registrar: null,
      error: 'Official InvestorGain detail URL was not found for this IPO in the live feed.',
    };
  }

  const cacheKey = canonicalUrl.toLowerCase();
  if (!params.force) {
    const cached = detailCache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return {
        ...cached.data,
        liveFeedMatch: liveMatch || cached.data.liveFeedMatch,
      };
    }
  }

  const ctl = new AbortController();
  const timeout = setTimeout(() => ctl.abort(), 9000);
  let html = '';
  try {
    const res = await fetch(canonicalUrl, {
      signal: ctl.signal,
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en-US;q=0.9,en;q=0.8',
        Referer: 'https://www.investorgain.com/',
      },
    });
    if (!res.ok) {
      throw new Error(`InvestorGain returned HTTP ${res.status}`);
    }
    html = await res.text();
  } finally {
    clearTimeout(timeout);
  }

  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

  const h1Match = clean.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = h1Match ? stripTags(h1Match[1]) : `${resolvedName} IPO Details`;

  const updatedMatch = clean.match(/Last updated:\s*(?:<!--[\s\S]*?-->)?\s*([^<\n]+)/i);
  const lastUpdated = updatedMatch ? stripTags(updatedMatch[1]) : undefined;

  const detailsSec = extractSectionById(clean, 'details', SECTION_STOP_IDS);
  const timelineSec = extractSectionById(clean, 'timeline', SECTION_STOP_IDS);
  const lotSizeSec = extractSectionById(clean, 'lotsize', SECTION_STOP_IDS);
  const reservationSec = extractSectionById(clean, 'reservation', SECTION_STOP_IDS);
  const aboutSec = extractSectionById(clean, 'about-company', SECTION_STOP_IDS);
  const objectivesSec = extractSectionById(clean, 'objectives', SECTION_STOP_IDS);
  const financialsSec = extractSectionById(clean, 'financials', SECTION_STOP_IDS);
  const kpiSec = extractSectionById(clean, 'kpi', SECTION_STOP_IDS);
  const peersSec = extractSectionById(clean, 'peers', SECTION_STOP_IDS);
  const leadSec = extractSectionById(clean, 'leadmanager', SECTION_STOP_IDS);
  const registrarSec = extractSectionById(clean, 'registrar', SECTION_STOP_IDS);

  const { summary, details } = parseDetailsSection(detailsSec);
  const timeline = parseTimelineSection(timelineSec);
  const { lotSizeNote, lotSizes } = parseLotSizeSection(lotSizeSec);

  const resTableMatch = reservationSec.match(/<table[^>]*>[\s\S]*?<\/table>/i);
  const resSummaryMatch = reservationSec.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  const reservation = resTableMatch ? parseHtmlTable(resTableMatch[0]) : null;
  const reservationSummary = resSummaryMatch ? stripTags(resSummaryMatch[1]) : undefined;

  const about = parseAboutSection(aboutSec);

  const objTableMatch = objectivesSec.match(/<table[^>]*>[\s\S]*?<\/table>/i);
  const objectives = objTableMatch ? parseHtmlTable(objTableMatch[0]) : null;

  const finTableMatch = financialsSec.match(/<table[^>]*>[\s\S]*?<\/table>/i);
  const finSummaryMatch = financialsSec.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  const financials = finTableMatch ? parseHtmlTable(finTableMatch[0]) : null;
  const financialsSummary = finSummaryMatch ? stripTags(finSummaryMatch[1]) : undefined;

  const kpiTables = kpiSec.match(/<table[^>]*>[\s\S]*?<\/table>/gi) || [];
  let kpis: InvestorGainTableData | null = null;
  let valuation: InvestorGainTableData | null = null;
  for (const tbl of kpiTables) {
    const parsed = parseHtmlTable(tbl);
    if (!parsed) continue;
    const hdr = parsed.headers.join(' ').toLowerCase();
    if (hdr.includes('pre ipo') || hdr.includes('post ipo') || hdr.includes('metric')) {
      valuation = parsed;
    } else if (!kpis) {
      kpis = parsed;
    }
  }

  const peers = parsePeersSection(peersSec);
  const leadManagers = parseLeadManagers(leadSec);
  const registrar = parseRegistrar(registrarSec);

  const payload: InvestorGainDetailPayload = {
    ok: true,
    name: resolvedName,
    title,
    sourceSite: 'InvestorGain.com',
    sourceUrl: canonicalUrl,
    fetchedAt: new Date().toISOString(),
    lastUpdated,
    summary,
    liveFeedMatch: liveMatch,
    details,
    timeline,
    lotSizeNote,
    lotSizes,
    reservationSummary,
    reservation,
    about,
    objectives,
    financialsSummary,
    financials,
    kpis,
    valuation,
    peers,
    leadManagers,
    registrar,
  };

  detailCache.set(cacheKey, { at: Date.now(), data: payload });
  return payload;
}
