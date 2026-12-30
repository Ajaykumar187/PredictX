import {
  getLiveIpos,
  getInternalPrimaryDetailUrl,
  getInternalIpoFilingPath,
  evaluateIpoRisk,
  classifyIpoHorizon,
  makeIpoSlug,
  normIpoName,
  stripTags,
  timedFetch,
  type LiveIPO,
} from './ipo.js';

export interface NativeIpoKeyValue {
  label: string;
  value: string;
}

export interface NativeIpoTimelineItem {
  event: string;
  date: string;
  active: boolean;
}

export interface NativeIpoLotItem {
  category: string;
  amount: string;
  lots: string;
  shares: string;
}

export interface NativeIpoTableData {
  headers: string[];
  rows: string[][];
}

export interface NativeIpoPeerItem {
  company: string;
  isSubjectIpo: boolean;
  metrics: Array<{ label: string; value: string }>;
}

export interface NativeIpoRegistrarInfo {
  name: string;
  address: string;
  website?: string;
  phone?: string;
  email?: string;
}

export interface NativeIpoDetailPayload {
  ok: boolean;
  name: string;
  title: string;
  sourceSite: 'PredictX IPO Desk';
  fetchedAt: string;
  lastUpdated?: string;
  summary?: string;
  prospectusUrl?: string;
  liveFeedMatch?: LiveIPO | null;
  details: NativeIpoKeyValue[];
  timeline: NativeIpoTimelineItem[];
  lotSizeNote?: string;
  lotSizes: NativeIpoLotItem[];
  reservationSummary?: string;
  reservation: NativeIpoTableData | null;
  about: {
    sector?: string;
    incorporated?: string;
    paragraphs: string[];
    strengths: string[];
    risks?: string[];
  };
  objectives: NativeIpoTableData | null;
  financialsSummary?: string;
  financials: NativeIpoTableData | null;
  kpis: NativeIpoTableData | null;
  valuation: NativeIpoTableData | null;
  peers: NativeIpoPeerItem[];
  leadManagers: string[];
  registrar: NativeIpoRegistrarInfo | null;
  error?: string;
}

const CACHE_TTL_MS = 10 * 60_000;
const detailCache = new Map<string, { at: number; data: NativeIpoDetailPayload }>();

function sanitizeWhiteLabel(text: string): string {
  return text
    .replace(/\b(?:on|at|via|from)?\s*investorgain(?:\.com)?\b/gi, '')
    .replace(/\b(?:on|at|via|from)?\s*chittorgarh(?:\.com|\.net)?\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
}

function isOfficialProspectusUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return /(?:sebi\.gov\.in|nseindia\.com|bseindia\.com)$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

function parseHtmlTable(tableHtml: string): NativeIpoTableData | null {
  const trs = tableHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  if (trs.length === 0) return null;

  let headers: string[] = [];
  const rows: string[][] = [];

  for (const tr of trs) {
    const ths = tr.match(/<th[^>]*>[\s\S]*?<\/th>/gi);
    const tds = tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi);
    if (ths && ths.length > 0 && headers.length === 0) {
      headers = ths.map((c) => sanitizeWhiteLabel(stripTags(c))).filter((c) => c.length > 0);
      continue;
    }
    if (tds && tds.length > 0) {
      const row = tds.map((c) => sanitizeWhiteLabel(stripTags(c)));
      if (row.some((v) => v.length > 0)) {
        rows.push(row);
      }
    }
  }

  if (headers.length === 0 && rows.length > 1) {
    headers = rows.shift() || [];
  }
  if (rows.length === 0) return null;
  return { headers, rows };
}

function fmtPriceBand(low: number | null, high: number | null): string {
  if (!high && !low) return 'TBA';
  if (low && high && low !== high) {
    return `₹${low.toLocaleString('en-IN')} – ₹${high.toLocaleString('en-IN')}`;
  }
  return `₹${(high || low || 0).toLocaleString('en-IN')}`;
}

const SHORT_MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

function fmtIsoDate(raw?: string): string {
  if (!raw) return '';
  const trimmed = stripTags(raw).trim();
  if (!trimmed || trimmed === '0000-00-00' || /^null$/i.test(trimmed)) return '';
  const noOrd = trimmed.replace(/(\d+)(st|nd|rd|th)\b/gi, '$1').trim();
  const shortOnly = noOrd.match(/^(\d{1,2})[-\s]([A-Za-z]{3,})$/);
  if (shortOnly) {
    const day = Number(shortOnly[1]);
    const mon = SHORT_MONTHS[shortOnly[2].slice(0, 3).toLowerCase()];
    if (mon != null && day >= 1 && day <= 31) {
      const now = new Date();
      let yr = now.getFullYear();
      const diff = mon - now.getMonth();
      if (diff < -7) yr += 1;
      else if (diff > 7) yr -= 1;
      const dt = new Date(Date.UTC(yr, mon, day));
      return dt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
  }
  const dmyDash = noOrd.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyDash) {
    const day = Number(dmyDash[1]);
    const mon = Number(dmyDash[2]) - 1;
    const yr = Number(dmyDash[3]);
    if (mon >= 0 && mon <= 11 && day >= 1 && day <= 31) {
      const dt = new Date(Date.UTC(yr, mon, day));
      return dt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
  }
  const dt = new Date(noOrd);
  if (Number.isNaN(dt.getTime())) return trimmed;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function buildSebiLotRows(
  priceHigh: number | null,
  lotSize: number | null,
  category: 'Mainboard' | 'SME'
): NativeIpoLotItem[] {
  if (!priceHigh || !lotSize || priceHigh <= 0 || lotSize <= 0) return [];
  const oneLotAmt = priceHigh * lotSize;
  const fmtAmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

  if (category === 'SME') {
    const retailLots = oneLotAmt < 150_000 ? 2 : 1;
    const hniLots = retailLots + 1;
    return [
      {
        category: 'Retail (Min / Max)',
        lots: String(retailLots),
        shares: (lotSize * retailLots).toLocaleString('en-IN'),
        amount: fmtAmt(oneLotAmt * retailLots),
      },
      {
        category: 'HNI (Min)',
        lots: String(hniLots),
        shares: (lotSize * hniLots).toLocaleString('en-IN'),
        amount: fmtAmt(oneLotAmt * hniLots),
      },
    ];
  }

  const retailMaxLots = Math.max(1, Math.floor(200_000 / oneLotAmt));
  const shniMinLots = retailMaxLots + 1;
  const shniMaxLots = Math.max(shniMinLots, Math.floor(1_000_000 / oneLotAmt));
  const bhniMinLots = shniMaxLots + 1;

  return [
    {
      category: 'Retail (Min)',
      lots: '1',
      shares: lotSize.toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt),
    },
    {
      category: 'Retail (Max ≤ ₹2L)',
      lots: String(retailMaxLots),
      shares: (lotSize * retailMaxLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * retailMaxLots),
    },
    {
      category: 'sHNI (Min > ₹2L)',
      lots: String(shniMinLots),
      shares: (lotSize * shniMinLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * shniMinLots),
    },
    {
      category: 'sHNI (Max ≤ ₹10L)',
      lots: String(shniMaxLots),
      shares: (lotSize * shniMaxLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * shniMaxLots),
    },
    {
      category: 'bHNI (Min > ₹10L)',
      lots: String(bhniMinLots),
      shares: (lotSize * bhniMinLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * bhniMinLots),
    },
  ];
}

function buildStandardSebiReservation(category: 'Mainboard' | 'SME'): NativeIpoTableData {
  if (category === 'SME') {
    return {
      headers: ['Investor Category', 'SEBI Standard Quota', 'Allocation Basis'],
      rows: [
        ['Qualified Institutional Buyers (QIB)', 'Up to 50% (if Book Built)', 'Proportionate'],
        ['Non-Institutional Investors (NII / HNI)', 'Not less than 15%', 'Proportionate'],
        ['Retail Individual Investors (RII)', 'Not less than 35%', 'Lottery / Minimum Lot'],
        ['Market Maker Portion', 'Min 5% of Issue Size', 'Firm Allotment'],
      ],
    };
  }
  return {
    headers: ['Investor Category', 'SEBI Standard Quota', 'Allocation Basis'],
    rows: [
      ['QIB (Incl. Anchor up to 60% of QIB)', 'Not more than 50%', 'Proportionate'],
      ['NII / HNI (1/3rd sHNI · 2/3rd bHNI)', 'Not less than 15%', 'Lottery (Min Application)'],
      ['Retail Individual Investors (≤ ₹2L)', 'Not less than 35%', 'Lottery (1 Lot Each)'],
    ],
  };
}

function extractRscTextChunks(joined: string): Map<string, string> {
  const map = new Map<string, string>();
  const buf = Buffer.from(joined, 'utf8');
  let i = 0;
  let atBoundary = true;

  while (i < buf.length) {
    if (atBoundary) {
      const slice = buf.subarray(i, Math.min(i + 24, buf.length)).toString('utf8');
      const m = slice.match(/^([0-9a-f]{1,6}):T([0-9a-f]{1,8}),/);
      if (m) {
        const id = m[1];
        const byteLen = parseInt(m[2], 16);
        const headerBytes = Buffer.byteLength(m[0], 'utf8');
        const payloadStart = i + headerBytes;
        if (Number.isFinite(byteLen) && byteLen >= 0 && payloadStart + byteLen <= buf.length) {
          map.set(id, buf.subarray(payloadStart, payloadStart + byteLen).toString('utf8'));
          i = payloadStart + byteLen;
          atBoundary = true;
          continue;
        }
      }
    }
    const nextNl = buf.indexOf(0x0a, i);
    if (nextNl < 0) break;
    i = nextNl + 1;
    atBoundary = true;
  }
  return map;
}

function resolveRscRefs(val: any, chunks: Map<string, string>, depth = 0): any {
  if (depth > 6 || val == null) return val;
  if (typeof val === 'string') {
    if (/^\$[0-9a-f]{1,6}$/.test(val)) {
      const target = chunks.get(val.slice(1));
      return target !== undefined ? target : val;
    }
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => resolveRscRefs(item, chunks, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = resolveRscRefs(v, chunks, depth + 1);
    }
    return out;
  }
  return val;
}

export function extractEmbeddedPrimaryJson(html: string): any | null {
  try {
    const pushes = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)];
    let joined = '';
    for (const m of pushes) {
      try {
        joined += JSON.parse(`"${m[1]}"`);
      } catch {
      }
    }
    const markerIdx = joined.indexOf('"cacheKey":"ig_ipo_detail_v2');
    if (markerIdx < 0) return null;
    const start = joined.lastIndexOf('{"response":', markerIdx);
    if (start < 0) return null;

    let depth = 0;
    let end = start;
    let inStr = false;
    let esc = false;
    for (let i = start; i < joined.length; i++) {
      const ch = joined[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
    }
    if (end <= start) return null;
    const parsed = JSON.parse(joined.slice(start, end));
    const response = parsed?.response || null;
    if (!response) return null;
    const chunks = extractRscTextChunks(joined);
    return chunks.size > 0 ? resolveRscRefs(response, chunks) : response;
  } catch {
    return null;
  }
}

function parseRegistrarBasicInfo(name: string, html: string): NativeIpoRegistrarInfo {
  const cleanName = sanitizeWhiteLabel(stripTags(name));
  const websiteMatch = html.match(/href="(https?:\/\/[^"]+)"/i);
  const website =
    websiteMatch && !/investorgain|chittorgarh/i.test(websiteMatch[1])
      ? websiteMatch[1]
      : undefined;
  const phoneMatch = html.match(/Phone:<\/strong>\s*([^<]+)/i);
  const emailMatch = html.match(/Email:<\/strong>\s*([^<\s]+@[^<\s]+)/i);
  const lines = html
    .split(/<br\s*\/?>/i)
    .map((l) => sanitizeWhiteLabel(stripTags(l)))
    .filter((l) => l && !/^(Website|Phone|Email):/i.test(l) && l.toLowerCase() !== cleanName.toLowerCase());

  return {
    name: cleanName,
    address: lines.join(', '),
    website,
    phone: phoneMatch ? stripTags(phoneMatch[1]).trim() : undefined,
    email: emailMatch ? stripTags(emailMatch[1]).trim() : undefined,
  };
}

export function parsePrimaryDetailHtml(
  html: string,
  displayName: string,
  liveMatch: LiveIPO | null
): NativeIpoDetailPayload {
  const embedded = extractEmbeddedPrimaryJson(html);
  const d = embedded?.ipoData?.[0] || {};

  const catRaw = String(d.issue_category || d.ipo_category_desc || '').trim();
  const listAtRaw = String(d.ipo_listing_at || '').trim();
  let category: 'Mainboard' | 'SME' = liveMatch?.category || 'Mainboard';
  if (/\bsme\b/i.test(catRaw) || /\bsme\b/i.test(listAtRaw)) {
    category = 'SME';
  } else if (/\b(?:mainline|mainboard)\b/i.test(catRaw) || /\b(?:nse|bse)\b/i.test(listAtRaw)) {
    category = 'Mainboard';
  }

  const priceLow = Number(d.issue_price_lower) > 0 ? Number(d.issue_price_lower) : liveMatch?.priceLow ?? null;
  const priceHigh =
    Number(d.issue_price_upper) > 0
      ? Number(d.issue_price_upper)
      : Number(d.issue_price_final) > 0
        ? Number(d.issue_price_final)
        : liveMatch?.priceHigh ?? null;

  const lotSize = Number(d.market_lot_size) > 0 ? Number(d.market_lot_size) : liveMatch?.lotSize ?? null;

  const parseIssueSizeCr = (): number | null => {
    const ttlRaw = Number(String(d.ttl_issue_size_in_amt || '').replace(/,/g, ''));
    if (Number.isFinite(ttlRaw) && ttlRaw > 0) return ttlRaw;
    const descMatch = stripTags(String(d.issue_size || '')).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    if (descMatch) {
      const v = Number(descMatch[1]);
      if (Number.isFinite(v) && v > 0) return v;
    }
    const amtRaw = Number(String(d.issue_size_in_amt || '').replace(/,/g, ''));
    if (Number.isFinite(amtRaw) && amtRaw > 0) {
      return amtRaw >= 1_000_000 ? Number((amtRaw / 1e7).toFixed(2)) : amtRaw;
    }
    return liveMatch?.issueSizeCr ?? null;
  };
  const issueSizeCr = parseIssueSizeCr();

  const hasAnchorBook =
    Number(d.anchor_investor_status) === 1 ||
    Number(d.shares_offered_anchor_investor) > 0 ||
    Boolean(liveMatch?.hasAnchorBook);

  const symbol =
    (typeof d.nse_symbol === 'string' && d.nse_symbol.trim()) ||
    (typeof d.nse_cd === 'string' && d.nse_cd.trim()) ||
    liveMatch?.symbol;

  const sector =
    (typeof d.company_sector === 'string' && d.company_sector.trim()) ||
    liveMatch?.sector;

  const incorporated =
    typeof d.company_incorporation === 'string' && d.company_incorporation.trim()
      ? d.company_incorporation.trim()
      : undefined;

  const details: NativeIpoKeyValue[] = [];
  const pushDetail = (label: string, val?: string | number | null) => {
    const s = sanitizeWhiteLabel(stripTags(String(val ?? '')));
    if (s && s !== 'null' && s !== 'undefined' && s !== '0') {
      details.push({ label, value: s });
    }
  };

  if (symbol) pushDetail('Exchange Symbol', symbol);
  pushDetail('IPO Category', `${category} IPO`);
  if (d.issue_process_type_desc) pushDetail('Issue Type', d.issue_process_type_desc);
  if (d.ipo_listing_at) pushDetail('Listing Exchanges', d.ipo_listing_at);
  if (d.face_value) pushDetail('Face Value', `₹${d.face_value} per equity share`);
  pushDetail('Issue Price Band', fmtPriceBand(priceLow, priceHigh));
  if (d.issue_size) pushDetail('Total Issue Size', d.issue_size);
  else if (issueSizeCr) pushDetail('Total Issue Size', `₹${issueSizeCr.toLocaleString('en-IN')} Cr`);
  if (d.fresh_issue) pushDetail('Fresh Issue', d.fresh_issue);
  if (d.ofs) pushDetail('Offer for Sale (OFS)', d.ofs);
  if (lotSize) pushDetail('Market Lot Size', `${lotSize.toLocaleString('en-IN')} shares`);
  if (lotSize && priceHigh) {
    pushDetail('Min Retail Investment', `₹${Math.round(lotSize * priceHigh).toLocaleString('en-IN')}`);
  }
  if (d.market_cap && Number(d.market_cap) > 0) {
    pushDetail('Post-Issue Market Cap', `₹${Number(d.market_cap).toLocaleString('en-IN')} Cr`);
  }
  if (d.promoter_shareholding_pre_issue) {
    pushDetail('Promoter Holding (Pre-IPO)', `${d.promoter_shareholding_pre_issue}%`);
  }
  if (d.promoter_shareholding_post_issue) {
    pushDetail('Promoter Holding (Post-IPO)', `${d.promoter_shareholding_post_issue}%`);
  }

  const nowMs = Date.now();
  const openDateFmt = fmtIsoDate(d.issue_open_date || d.issue_open_dt_json || d.issue_open_dt || liveMatch?.openDate);
  const closeDateFmt = fmtIsoDate(d.issue_close_date || d.issue_end_dt_json || d.issue_end_dt || liveMatch?.closeDate);
  const listingDateFmt = fmtIsoDate(d.timetable_listing_dt || d.ipo_listing_date || liveMatch?.listingDate);

  const timelineCandidates: Array<{ event: string; raw?: string }> = [
    { event: 'IPO Open Date', raw: d.issue_open_date || d.issue_open_dt_json || d.issue_open_dt || liveMatch?.openDate },
    { event: 'IPO Close Date', raw: d.issue_close_date || d.issue_end_dt_json || d.issue_end_dt || liveMatch?.closeDate },
    { event: 'Basis of Allotment', raw: d.timetable_boa_dt || d.basic_of_allotment_dt },
    { event: 'Initiation of Refunds', raw: d.timetable_refunds_dt || d.initiation_of_refund_dt },
    { event: 'Credit of Shares to Demat', raw: d.timetable_share_credit_dt || d.demat_acct_credit_dt },
    { event: 'IPO Listing Date', raw: d.timetable_listing_dt || d.ipo_listing_date || liveMatch?.listingDate },
  ];
  const timeline: NativeIpoTimelineItem[] = [];
  for (const item of timelineCandidates) {
    const formatted = fmtIsoDate(item.raw);
    if (!formatted) continue;
    const ts = Date.parse(String(formatted).replace(/(\d+)(st|nd|rd|th)/gi, '$1'));
    timeline.push({
      event: item.event,
      date: formatted,
      active: Number.isFinite(ts) ? ts <= nowMs : false,
    });
  }

  let reservation: NativeIpoTableData | null = null;
  let objectives: NativeIpoTableData | null = null;
  let financials: NativeIpoTableData | null = null;
  let kpis: NativeIpoTableData | null = null;
  let valuation: NativeIpoTableData | null = null;
  let peers: NativeIpoPeerItem[] = [];

  const embeddedChunksHtml = [
    typeof d.ipo_reservation_desc === 'string' ? d.ipo_reservation_desc : '',
    typeof d.financial === 'string' ? d.financial : '',
    typeof d.peer_analysis === 'string' ? d.peer_analysis : '',
    typeof d.issue_objects === 'string' ? d.issue_objects : '',
  ]
    .filter(Boolean)
    .join('\n');

  const combinedTableSource = `${html}\n${embeddedChunksHtml}`;
  const tableMatches = [...combinedTableSource.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  for (const m of tableMatches) {
    const tblHtml = m[0];
    if (/A\/C Opening|Open Free Account|AMC|F&O Trade/i.test(tblHtml)) continue;
    const pos = m.index || 0;
    const before = stripTags(combinedTableSource.slice(Math.max(0, pos - 280), pos));
    const parsed = parseHtmlTable(tblHtml);
    if (!parsed) continue;

    const hdr = parsed.headers.join(' ').toLowerCase();
    const firstCol = parsed.rows.map((r) => r[0] || '').join(' ').toLowerCase();

    if (!reservation && (/investor category/i.test(hdr) || /issue reservation|ipo reservation/i.test(before))) {
      reservation = parsed;
      continue;
    }
    if (!objectives && (/issue objects|objects of the issue/i.test(hdr + ' ' + before) || /utilise the net proceeds/i.test(before))) {
      objectives = parsed;
      continue;
    }
    if (!financials && (/period ended/i.test(hdr) || /restated consolidated|financial highlights/i.test(before)) && /assets|total income|revenue/i.test(firstCol)) {
      financials = parsed;
      continue;
    }
    if (!kpis && (/^kpi\b/i.test(hdr) || /key performance indicators/i.test(before)) && /roce|ronw|roe|margin|debt/i.test(firstCol)) {
      kpis = parsed;
      continue;
    }
    if (!valuation && /pre ipo/i.test(hdr) && /post ipo/i.test(hdr)) {
      valuation = parsed;
      continue;
    }
    if (peers.length === 0 && (/peer comparison/i.test(before) || (/company/i.test(parsed.headers[0] || '') && /p\/e|ronw|eps|nav/i.test(hdr)))) {
      const metricCols = parsed.headers.slice(1);
      if (metricCols.length >= 2) {
        peers = parsed.rows
          .filter((r) => r[0] && r[0].length > 1)
          .map((r, idx) => ({
            company: r[0],
            isSubjectIpo: idx === 0 || normIpoName(r[0]) === normIpoName(displayName),
            metrics: metricCols.map((label, cIdx) => ({
              label,
              value: r[cIdx + 1] || '—',
            })),
          }));
      }
      continue;
    }
  }

  if (!kpis) {
    const kpiRows: string[][] = [];
    if (d.kpi_roe) kpiRows.push(['ROE (%)', `${d.kpi_roe}%`]);
    if (d.kpi_roce) kpiRows.push(['ROCE (%)', `${d.kpi_roce}%`]);
    if (d.kpi_ronw) kpiRows.push(['RoNW (%)', `${d.kpi_ronw}%`]);
    if (d.kpi_pat_margin) kpiRows.push(['PAT Margin (%)', `${d.kpi_pat_margin}%`]);
    if (d.kpi_ebitda) kpiRows.push(['EBITDA Margin (%)', `${d.kpi_ebitda}%`]);
    if (d.kpi_debt_equity) kpiRows.push(['Debt / Equity', String(d.kpi_debt_equity)]);
    if (kpiRows.length > 0) {
      kpis = {
        headers: ['KPI Metric', d.kpi_as_of_date ? `As of ${fmtIsoDate(d.kpi_as_of_date)}` : 'Latest FY'],
        rows: kpiRows,
      };
    }
  }

  if (!valuation) {
    const valRows: string[][] = [];
    if (d.kpi_eps || d.kpi_eps_post) {
      valRows.push(['EPS (₹)', d.kpi_eps ? `₹${d.kpi_eps}` : '—', d.kpi_eps_post ? `₹${d.kpi_eps_post}` : '—']);
    }
    if (d.pe_ratio || d.post_pe_ratio) {
      valRows.push(['P/E (x)', d.pe_ratio ? `${d.pe_ratio}x` : '—', d.post_pe_ratio ? `${d.post_pe_ratio}x` : '—']);
    }
    if (d.promoter_shareholding_pre_issue || d.promoter_shareholding_post_issue) {
      valRows.push([
        'Promoter Holding',
        d.promoter_shareholding_pre_issue ? `${d.promoter_shareholding_pre_issue}%` : '—',
        d.promoter_shareholding_post_issue ? `${d.promoter_shareholding_post_issue}%` : '—',
      ]);
    }
    if (valRows.length > 0) {
      valuation = { headers: ['Metric', 'Pre-IPO', 'Post-IPO'], rows: valRows };
    }
  }

  const aboutHtml = [
    typeof d.about_company === 'string' && !/^\$[0-9a-f]+$/i.test(d.about_company) ? d.about_company : '',
    typeof d.company_desc === 'string' && !/^\$[0-9a-f]+$/i.test(d.company_desc) ? d.company_desc : '',
  ]
    .filter(Boolean)
    .join('\n');
  const summaryHtml = typeof d.ipo_detail === 'string' ? d.ipo_detail : '';
  const aboutParagraphs = [...aboutHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => sanitizeWhiteLabel(stripTags(m[1])))
    .filter((p) => p.length > 30 && !/refer to .* drhp|lead manager|registrar of the issue/i.test(p))
    .filter((p, idx, arr) => arr.indexOf(p) === idx)
    .slice(0, 4);

  const summaryParas = [...summaryHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => sanitizeWhiteLabel(stripTags(m[1])))
    .filter((p) => p.length > 25 && !/gmp|grey market|refer to .* drhp/i.test(p));

  const strengths = [...aboutHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((m) => sanitizeWhiteLabel(stripTags(m[1])))
    .filter((s) => s.length > 12)
    .slice(0, 6);

  const leadManagers: string[] = Array.isArray(embedded?.ipoLeadManagersList)
    ? embedded.ipoLeadManagersList
        .map((lm: any) => sanitizeWhiteLabel(String(lm?.comp_name || '')))
        .filter((s: string) => s.length > 1)
    : [];

  let registrar: NativeIpoRegistrarInfo | null = null;
  if (Array.isArray(embedded?.registrarInfo) && embedded.registrarInfo[0]) {
    const r = embedded.registrarInfo[0];
    registrar = parseRegistrarBasicInfo(
      String(r.registrar_name || 'IPO Registrar'),
      String(r.registrar_basic_info || '')
    );
  }

  const prospectusUrl = isOfficialProspectusUrl(d.prospectus_rhp)
    ? d.prospectus_rhp
    : isOfficialProspectusUrl(d.prospectus_drhp)
      ? d.prospectus_drhp
      : undefined;

  const lotSizes = buildSebiLotRows(priceHigh, lotSize, category);

  const rawStatus = String(d.ipo_status || '').toLowerCase();
  const parsedStatus: LiveIPO['status'] =
    rawStatus === 'open'
      ? 'Open'
      : rawStatus === 'upcoming'
        ? 'Upcoming'
        : rawStatus === 'listed'
          ? 'Listed'
          : rawStatus === 'closed'
            ? 'Closed'
            : liveMatch?.status || 'Unknown';

  const resolvedDates =
    openDateFmt && closeDateFmt
      ? `${openDateFmt} - ${closeDateFmt}`
      : liveMatch?.dates || openDateFmt || closeDateFmt || 'TBA';

  const baseForSignal: LiveIPO = {
    name: liveMatch?.name || displayName,
    slug: liveMatch?.slug || makeIpoSlug(displayName),
    symbol: symbol || liveMatch?.symbol,
    sector: sector || liveMatch?.sector || 'Diversified Services',
    status: parsedStatus,
    category,
    hasAnchorBook,
    financialProfile: liveMatch?.financialProfile || 'Stable',
    riskRating: liveMatch?.riskRating || 'Medium',
    riskSummary: liveMatch?.riskSummary || '',
    horizonTag: liveMatch?.horizonTag || 'Monitor',
    horizonReason: liveMatch?.horizonReason || '',
    priceLow: priceLow ?? liveMatch?.priceLow ?? null,
    priceHigh: priceHigh ?? liveMatch?.priceHigh ?? null,
    issueSizeCr: issueSizeCr ?? liveMatch?.issueSizeCr ?? null,
    lotSize: lotSize ?? liveMatch?.lotSize ?? null,
    dates: resolvedDates,
    openDate: openDateFmt || liveMatch?.openDate,
    closeDate: closeDateFmt || liveMatch?.closeDate,
    listingDate: listingDateFmt || liveMatch?.listingDate,
    subscriptionX: liveMatch?.subscriptionX ?? null,
    qibSubX: liveMatch?.qibSubX ?? null,
    niiSubX: liveMatch?.niiSubX ?? null,
    retailSubX: liveMatch?.retailSubX ?? null,
    sources: liveMatch?.sources || ['PredictX IPO Desk'],
  };
  const recalcRisk = evaluateIpoRisk(baseForSignal);
  const recalcHorizon = classifyIpoHorizon({
    ...baseForSignal,
    riskRating: recalcRisk.riskRating,
    financialProfile: recalcRisk.financialProfile,
  });
  const enrichedLive: LiveIPO = {
    ...baseForSignal,
    riskRating: recalcRisk.riskRating,
    financialProfile: recalcRisk.financialProfile,
    riskSummary: recalcRisk.riskSummary,
    horizonTag: recalcHorizon.horizonTag,
    horizonReason: recalcHorizon.horizonReason,
  };

  return {
    ok: true,
    name: displayName,
    title: `${displayName} ${category === 'SME' ? 'SME ' : ''}IPO Details`,
    sourceSite: 'PredictX IPO Desk',
    fetchedAt: new Date().toISOString(),
    summary: summaryParas[0] || aboutParagraphs[0],
    prospectusUrl,
    liveFeedMatch: enrichedLive,
    details,
    timeline:
      timeline.length > 0
        ? timeline
        : buildFallbackPayload(displayName, enrichedLive).timeline,
    lotSizeNote:
      lotSizes.length > 0 && lotSize
        ? `Minimum bid is ${lotSize.toLocaleString('en-IN')} shares (${lotSizes[0].amount}) at the upper price band.`
        : undefined,
    lotSizes,
    reservationSummary: reservation
      ? 'Issue Share Quota Allocation (RHP / DRHP)'
      : `Standard SEBI ${category} Share Reservation Structure`,
    reservation: reservation || buildStandardSebiReservation(category),
    about: {
      sector,
      incorporated,
      paragraphs: aboutParagraphs,
      strengths,
    },
    objectives,
    financialsSummary: financials ? 'Restated Consolidated Financial Highlights (₹ Crores)' : undefined,
    financials,
    kpis,
    valuation,
    peers,
    leadManagers,
    registrar,
  };
}

function extractSectionHtml(html: string, headingPattern: RegExp): string {
  const re = new RegExp(
    `(<h[234][^>]*>[\\s\\S]*?${headingPattern.source}[\\s\\S]*?<\\/h[234]>)([\\s\\S]*?)(?=<h[23][^>]*>|<footer|$)`,
    'i'
  );
  const m = html.match(re);
  return m ? m[2] : '';
}

function parseSecondaryDetailHtml(
  html: string,
  displayName: string,
  liveMatch: LiveIPO | null
): NativeIpoDetailPayload {
  const pageText = stripTags(html);

  let lotSize = liveMatch?.lotSize ?? null;
  const lotMatch = pageText.match(/Lot size\s+(\d[\d,]*)/i);
  if (lotMatch) {
    const n = Number(lotMatch[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0 && n < 100000) lotSize = n;
  }

  let issueSizeCr = liveMatch?.issueSizeCr ?? null;
  const totalSizeMatch = pageText.match(/Total issue size\s+([\d,.]+)/i);
  const quickSizeMatch = pageText.match(/Issue size\s+([\d,.]+)\s*cr/i);
  const rawSizeStr = totalSizeMatch?.[1] || quickSizeMatch?.[1];
  if (rawSizeStr) {
    const n = Number(rawSizeStr.replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0) issueSizeCr = n;
  }

  const freshMatch = pageText.match(/Fresh Issue[^0-9]*([\d,.]+)/i);
  const ofsMatch = pageText.match(/Offer for sale[^0-9]*([\d,.]+)/i);

  const tableMatches = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  let timeline: NativeIpoTimelineItem[] = [];
  let objectives: NativeIpoTableData | null = null;
  let financials: NativeIpoTableData | null = null;
  let shareholding: NativeIpoTableData | null = null;
  let subscriptionTable: NativeIpoTableData | null = null;
  let peers: NativeIpoPeerItem[] = [];

  let qibSubX = liveMatch?.qibSubX ?? null;
  let niiSubX = liveMatch?.niiSubX ?? null;
  let retailSubX = liveMatch?.retailSubX ?? null;
  let subscriptionX = liveMatch?.subscriptionX ?? null;

  const nowMs = Date.now();
  for (const m of tableMatches) {
    const tblHtml = m[0];
    const pos = m.index || 0;
    const before = stripTags(html.slice(Math.max(0, pos - 240), pos));
    const parsed = parseHtmlTable(tblHtml);
    if (!parsed) continue;

    const joinedHeaders = parsed.headers.join(' ').toLowerCase();
    const firstRowText = parsed.rows.map((r) => r.join(' ')).join(' ').toLowerCase();

    if (/schedule|issue open date|allotment finalization/i.test(before + ' ' + firstRowText + ' ' + joinedHeaders)) {
      const allRows = parsed.headers.length === 2 ? [parsed.headers, ...parsed.rows] : parsed.rows;
      const parsedTimeline: NativeIpoTimelineItem[] = [];
      for (const r of allRows) {
        if (r.length < 2) continue;
        const ev = r[0].trim();
        const dt = r[1].trim();
        if (!ev || !dt || /funds raised/i.test(ev)) continue;
        const parsedDt = Date.parse(dt.replace(/\(.*?\)/g, '').trim());
        parsedTimeline.push({
          event: ev,
          date: dt,
          active: Number.isFinite(parsedDt) ? parsedDt <= nowMs : false,
        });
      }
      if (parsedTimeline.length >= 3 && timeline.length === 0) {
        timeline = parsedTimeline;
        continue;
      }
    }

    if (/purpose|utilisation|objects/i.test(before + ' ' + joinedHeaders) && !objectives) {
      objectives = parsed;
      continue;
    }

    if (/particulars|net worth|borrowings|total assets|revenue/i.test(before + ' ' + joinedHeaders + ' ' + firstRowText) && !/company/i.test(parsed.headers[0] || '') && !financials) {
      financials = parsed;
      continue;
    }

    if (/peer comparison/i.test(before) || (/company/i.test(parsed.headers[0] || '') && /p\/e|ronw|eps|revenue/i.test(joinedHeaders))) {
      const metricHeaders = parsed.headers.slice(1);
      peers = parsed.rows
        .filter((r) => r[0] && r[0].length > 1)
        .map((r, idx) => ({
          company: r[0],
          isSubjectIpo: idx === 0 || normIpoName(r[0]) === normIpoName(displayName),
          metrics: metricHeaders.map((h, hIdx) => ({
            label: h,
            value: r[hIdx + 1] || '—',
          })),
        }));
      continue;
    }

    if (/shareholder|promoter|pre-offer|who owns/i.test(before + ' ' + joinedHeaders)) {
      shareholding = parsed;
      continue;
    }

    if (/subscription|reserved|applied/i.test(before + ' ' + joinedHeaders)) {
      subscriptionTable = parsed;
      let totalReserved = 0;
      let totalApplied = 0;
      for (const r of parsed.rows) {
        if (r.length < 4) continue;
        const cat = r[0].toLowerCase();
        const resNum = Number(r[1].replace(/,/g, ''));
        const appNum = Number(r[2].replace(/,/g, ''));
        const subMatch = r[3].replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*x/i);
        const subVal = subMatch ? Number(subMatch[1]) : null;
        if (cat.includes('total')) {
          if (subVal != null) subscriptionX = subVal;
          continue;
        }
        if (Number.isFinite(resNum) && resNum > 0) totalReserved += resNum;
        if (Number.isFinite(appNum) && appNum >= 0) totalApplied += appNum;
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
  }

  const aboutHtml = extractSectionHtml(html, /About\s+/i);
  const strengthsHtml = extractSectionHtml(html, /Strengths/i);
  const risksHtml = extractSectionHtml(html, /Risks/i);

  const aboutParagraphs = [...aboutHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => sanitizeWhiteLabel(stripTags(m[1])))
    .filter((s) => s.length > 35 && !/sign-up|account|apply now|zerodha/i.test(s))
    .slice(0, 4);
  const strengths = [...strengthsHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((m) => sanitizeWhiteLabel(stripTags(m[1])))
    .filter((s) => s.length > 10)
    .slice(0, 6);
  const risks = [...risksHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((m) => sanitizeWhiteLabel(stripTags(m[1])))
    .filter((s) => s.length > 10)
    .slice(0, 6);

  const category = liveMatch?.category || 'Mainboard';
  const enrichedLive: LiveIPO | null = liveMatch
    ? {
        ...liveMatch,
        issueSizeCr: issueSizeCr ?? liveMatch.issueSizeCr,
        lotSize: lotSize ?? liveMatch.lotSize,
        subscriptionX: subscriptionX ?? liveMatch.subscriptionX,
        qibSubX: qibSubX ?? liveMatch.qibSubX,
        niiSubX: niiSubX ?? liveMatch.niiSubX,
        retailSubX: retailSubX ?? liveMatch.retailSubX,
      }
    : null;

  const details: NativeIpoKeyValue[] = [
    ...(enrichedLive?.symbol ? [{ label: 'Exchange Symbol', value: enrichedLive.symbol }] : []),
    { label: 'IPO Category', value: `${category} IPO` },
    { label: 'Sector', value: enrichedLive?.sector || 'Diversified Services' },
    { label: 'Issue Price Band', value: fmtPriceBand(enrichedLive?.priceLow ?? null, enrichedLive?.priceHigh ?? null) },
    { label: 'Total Issue Size', value: issueSizeCr ? `₹${issueSizeCr.toLocaleString('en-IN')} Cr` : 'TBA' },
    ...(freshMatch ? [{ label: 'Fresh Issue', value: `₹${freshMatch[1]} Cr` }] : []),
    ...(ofsMatch ? [{ label: 'Offer for Sale (OFS)', value: `₹${ofsMatch[1]} Cr` }] : []),
    { label: 'Market Lot Size', value: lotSize ? `${lotSize.toLocaleString('en-IN')} shares` : 'TBA' },
    ...(lotSize && enrichedLive?.priceHigh
      ? [{ label: 'Min Retail Investment', value: `₹${Math.round(lotSize * enrichedLive.priceHigh).toLocaleString('en-IN')}` }]
      : []),
    { label: 'Issue Dates', value: enrichedLive?.dates || 'TBA' },
    { label: 'Listing Date', value: enrichedLive?.listingDate || 'TBA' },
    { label: 'Listing Exchanges', value: category === 'SME' ? 'NSE SME / BSE SME' : 'NSE, BSE' },
  ];

  const lotSizes = buildSebiLotRows(enrichedLive?.priceHigh ?? null, lotSize, category);

  const issueBreakdownRows: string[][] = [];
  if (issueSizeCr) issueBreakdownRows.push(['Total Issue Size', `₹${issueSizeCr.toLocaleString('en-IN')} Cr`]);
  if (freshMatch) issueBreakdownRows.push(['Fresh Issue (Company Proceeds)', `₹${freshMatch[1]} Cr`]);
  if (ofsMatch) issueBreakdownRows.push(['Offer for Sale (Existing Shareholders)', `₹${ofsMatch[1]} Cr`]);

  return {
    ok: true,
    name: displayName,
    title: `${displayName} IPO — PredictX Research Dossier`,
    sourceSite: 'PredictX IPO Desk',
    fetchedAt: new Date().toISOString(),
    summary: aboutParagraphs[0],
    liveFeedMatch: enrichedLive,
    details,
    timeline: timeline.length > 0 ? timeline : buildFallbackPayload(displayName, enrichedLive).timeline,
    lotSizeNote:
      lotSizes.length > 0 && lotSize
        ? `Minimum bid is ${lotSize.toLocaleString('en-IN')} shares (${lotSizes[0].amount}) at the upper band.`
        : undefined,
    lotSizes,
    reservationSummary: subscriptionTable
      ? 'Live Category Quota, Bid Volume & Subscription Breakdown'
      : `Standard SEBI ${category} Share Reservation Structure`,
    reservation: subscriptionTable || buildStandardSebiReservation(category),
    about: {
      sector: enrichedLive?.sector,
      paragraphs: aboutParagraphs,
      strengths,
      risks,
    },
    objectives,
    financialsSummary: financials ? 'Restated Balance Sheet & Cash Flow (₹ Crores)' : undefined,
    financials,
    kpis: shareholding,
    valuation:
      issueBreakdownRows.length > 0
        ? { headers: ['Issue Structure Component', 'Value'], rows: issueBreakdownRows }
        : null,
    peers,
    leadManagers: [],
    registrar: null,
  };
}

function buildFallbackPayload(
  name: string,
  liveMatch: LiveIPO | null
): NativeIpoDetailPayload {
  const category = liveMatch?.category || 'Mainboard';
  const details: NativeIpoKeyValue[] = [
    ...(liveMatch?.symbol ? [{ label: 'Exchange Symbol', value: liveMatch.symbol }] : []),
    { label: 'IPO Category', value: `${category} IPO` },
    { label: 'Sector', value: liveMatch?.sector || 'Diversified Services' },
    { label: 'Issue Price Band', value: fmtPriceBand(liveMatch?.priceLow ?? null, liveMatch?.priceHigh ?? null) },
    {
      label: 'Total Issue Size',
      value: liveMatch?.issueSizeCr ? `₹${liveMatch.issueSizeCr.toLocaleString('en-IN')} Cr` : 'TBA',
    },
    {
      label: 'Market Lot Size',
      value: liveMatch?.lotSize ? `${liveMatch.lotSize.toLocaleString('en-IN')} shares` : 'TBA',
    },
    { label: 'Issue Dates', value: liveMatch?.dates || 'TBA' },
    { label: 'Listing Date', value: liveMatch?.listingDate || 'TBA' },
    { label: 'Listing Exchanges', value: category === 'SME' ? 'NSE SME / BSE SME' : 'NSE, BSE' },
  ];

  const timeline: NativeIpoTimelineItem[] = [
    { event: 'IPO Open Date', date: liveMatch?.openDate || liveMatch?.dates || 'TBA', active: liveMatch ? liveMatch.status !== 'Upcoming' : false },
    { event: 'IPO Close Date', date: liveMatch?.closeDate || 'TBA', active: liveMatch?.status === 'Closed' || liveMatch?.status === 'Listed' },
    { event: 'Basis of Allotment', date: 'T+1 Working Day', active: liveMatch?.status === 'Listed' },
    { event: 'Refunds & Demat Credit', date: 'T+2 Working Days', active: liveMatch?.status === 'Listed' },
    { event: 'Listing Date', date: liveMatch?.listingDate || 'T+3 Working Days', active: liveMatch?.status === 'Listed' },
  ];

  const lotSizes = buildSebiLotRows(liveMatch?.priceHigh ?? null, liveMatch?.lotSize ?? null, category);

  return {
    ok: true,
    name,
    title: `${name} IPO — PredictX Research Dossier`,
    sourceSite: 'PredictX IPO Desk',
    fetchedAt: new Date().toISOString(),
    liveFeedMatch: liveMatch,
    details,
    timeline,
    lotSizeNote:
      lotSizes.length > 0
        ? `Minimum bid is ${liveMatch?.lotSize?.toLocaleString('en-IN')} shares (${lotSizes[0].amount}) at the upper price band.`
        : undefined,
    lotSizes,
    reservationSummary: `Standard SEBI ${category} reservation structure`,
    reservation: buildStandardSebiReservation(category),
    about: {
      sector: liveMatch?.sector,
      paragraphs: [],
      strengths: [],
    },
    objectives: null,
    financials: null,
    kpis: null,
    valuation: null,
    peers: [],
    leadManagers: [],
    registrar: null,
  };
}

export async function fetchNativeIpoDetail(params: {
  name?: string;
  slug?: string;
  force?: boolean;
}): Promise<NativeIpoDetailPayload> {
  const livePayload = await getLiveIpos(Boolean(params.force));
  const liveList: LiveIPO[] = Array.isArray(livePayload?.ipos) ? livePayload.ipos : [];

  const normQueryName = params.name ? normIpoName(params.name) : '';
  const slugLower = (params.slug || '').trim().toLowerCase();

  const liveMatch =
    liveList.find((x) => {
      if (slugLower && x.slug.toLowerCase() === slugLower) return true;
      if (normQueryName && normIpoName(x.name) === normQueryName) return true;
      return false;
    }) ||
    liveList.find((x) => {
      if (!normQueryName) return false;
      const k = normIpoName(x.name);
      return Math.min(k.length, normQueryName.length) >= 6 && (k.includes(normQueryName) || normQueryName.includes(k));
    }) ||
    null;

  const displayName =
    liveMatch?.name ||
    params.name ||
    (params.slug || '')
      .split('-')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ') ||
    'IPO Details';

  const cacheKey = (liveMatch?.slug || slugLower || normQueryName || displayName).toLowerCase();
  if (!params.force) {
    const cached = detailCache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      const mergedMatch =
        cached.data.liveFeedMatch && liveMatch
          ? {
              ...cached.data.liveFeedMatch,
              subscriptionX: liveMatch.subscriptionX ?? cached.data.liveFeedMatch.subscriptionX,
              qibSubX: liveMatch.qibSubX ?? cached.data.liveFeedMatch.qibSubX,
              niiSubX: liveMatch.niiSubX ?? cached.data.liveFeedMatch.niiSubX,
              retailSubX: liveMatch.retailSubX ?? cached.data.liveFeedMatch.retailSubX,
            }
          : cached.data.liveFeedMatch || liveMatch;
      return { ...cached.data, liveFeedMatch: mergedMatch };
    }
  }

  const primaryUrl =
    getInternalPrimaryDetailUrl(liveMatch?.slug) ||
    getInternalPrimaryDetailUrl(params.slug) ||
    getInternalPrimaryDetailUrl(liveMatch?.name || params.name);

  if (primaryUrl) {
    try {
      const res = await timedFetch(primaryUrl, {
        headers: { Referer: 'https://www.investorgain.com/' },
      }, 9000);
      if (res.ok) {
        const html = await res.text();
        const payload = parsePrimaryDetailHtml(html, displayName, liveMatch);
        detailCache.set(cacheKey, { at: Date.now(), data: payload });
        return payload;
      }
    } catch {
    }
  }

  const secondaryPath =
    getInternalIpoFilingPath(liveMatch?.slug) ||
    getInternalIpoFilingPath(params.slug) ||
    getInternalIpoFilingPath(liveMatch?.name || params.name);

  if (secondaryPath) {
    try {
      const res = await timedFetch(`https://zerodha.com${secondaryPath}`, {}, 8500);
      if (res.ok) {
        const html = await res.text();
        const payload = parseSecondaryDetailHtml(html, displayName, liveMatch);
        detailCache.set(cacheKey, { at: Date.now(), data: payload });
        return payload;
      }
    } catch {
    }
  }

  const fallback = buildFallbackPayload(displayName, liveMatch);
  detailCache.set(cacheKey, { at: Date.now(), data: fallback });
  return fallback;
}
