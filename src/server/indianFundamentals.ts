export interface ScreenerQuarterRow {
  asOfDate: string;
  revenue: number | null;
  operatingIncome: number | null;
  netProfit: number | null;
  eps: number | null;
  isBanking?: boolean;
}

export interface ScreenerTopRatios {
  marketCapCr: number | null;
  currentPrice: number | null;
  high52: number | null;
  low52: number | null;
  stockPE: number | null;
  bookValue: number | null;
  dividendYieldPct: number | null;
  rocePct: number | null;
  roePct: number | null;
  faceValue: number | null;
}

export interface ScreenerCompanySnapshot {
  resolvedSymbol: string;
  isConsolidated: boolean;
  quarters: ScreenerQuarterRow[];
  ratios: ScreenerTopRatios;
  latestQuarterYoY: {
    asOfDate: string;
    period: string;
    revenueYoYPct: number | null;
    netProfitYoYPct: number | null;
    epsYoYPct: number | null;
    ttmEps: number | null;
  } | null;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const MONTH_NUM: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function lastDayOfMonth(year: number, monthStr: string): string {
  const m = Number(monthStr);
  if (m === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? '29' : '28';
  }
  const days = ['31', '28', '31', '30', '31', '30', '31', '31', '30', '31', '30', '31'];
  return days[m - 1] || '30';
}

export function formatQuarterLabel(asOfDate: string): string {
  const m = asOfDate.match(/^(\d{4})-(\d{2})/);
  if (!m) return asOfDate;
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${MONTH_NAMES[monthIdx]} ${m[1]}`;
}

export function pctGrowth(curr: number | null, prev: number | null): number | null {
  if (
    curr === null ||
    prev === null ||
    !Number.isFinite(curr) ||
    !Number.isFinite(prev) ||
    Math.abs(prev) < 1e-6
  ) {
    return null;
  }
  return Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(2));
}

export function computeEpsSurprisePct(
  epsActual: number | null,
  epsEstimate: number | null,
  fallbackSurprisePct: number | null = null
): number | null {
  if (
    epsActual !== null &&
    epsEstimate !== null &&
    Number.isFinite(epsActual) &&
    Number.isFinite(epsEstimate) &&
    Math.abs(epsEstimate) > 1e-6
  ) {
    return Number((((epsActual - epsEstimate) / Math.abs(epsEstimate)) * 100).toFixed(2));
  }
  return fallbackSurprisePct !== null && Number.isFinite(fallbackSurprisePct)
    ? Number(fallbackSurprisePct.toFixed(2))
    : null;
}

export function findPriorYearQuarter<T extends { asOfDate: string }>(
  chronological: T[],
  idx: number
): T | null {
  const curDate = chronological[idx]?.asOfDate;
  if (curDate && /^\d{4}-\d{2}-\d{2}$/.test(curDate)) {
    const curMs = Date.parse(`${curDate}T00:00:00Z`);
    if (Number.isFinite(curMs)) {
      const targetMs = curMs - 365 * 24 * 3600 * 1000;
      let best: T | null = null;
      let bestDiff = 46 * 24 * 3600 * 1000;
      for (let j = idx - 1; j >= 0; j--) {
        const candDate = chronological[j].asOfDate;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(candDate)) continue;
        const diff = Math.abs(Date.parse(`${candDate}T00:00:00Z`) - targetMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = chronological[j];
        }
      }
      return best;
    }
  }
  return idx >= 4 ? chronological[idx - 4] : null;
}

export function computeTtmEps(chronological: Array<{ eps: number | null }>): number | null {
  if (chronological.length < 4) return null;
  const last4 = chronological.slice(-4);
  if (last4.some((r) => r.eps === null || !Number.isFinite(r.eps))) return null;
  return Number(last4.reduce((sum, r) => sum + (r.eps as number), 0).toFixed(2));
}

function cleanCellText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8377;|₹/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIndianNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').replace(/%/g, '').replace(/Cr\.?/gi, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '--') return null;
  const v = Number(cleaned);
  return Number.isFinite(v) ? v : null;
}

export function parseScreenerQuartersHtml(html: string): ScreenerQuarterRow[] {
  const qSec = html.match(/<section[^>]*id="quarters"[\s\S]*?<\/section>/i)?.[0] || '';
  if (!qSec) return [];

  const rows = [...qSec.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((m) => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => cleanCellText(c[1])))
    .filter((r) => r.length > 2);

  if (rows.length < 3) return [];

  const headerRow = rows[0];
  const periodCols: Array<{ colIdx: number; asOfDate: string }> = [];
  for (let c = 1; c < headerRow.length; c++) {
    const m = headerRow[c].match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$/i);
    if (!m) continue;
    const mm = MONTH_NUM[m[1].toLowerCase()];
    const yyyy = Number(m[2]);
    const dd = lastDayOfMonth(yyyy, mm);
    periodCols.push({ colIdx: c, asOfDate: `${m[2]}-${mm}-${dd}` });
  }
  if (periodCols.length === 0) return [];

  const findRow = (matcher: RegExp) =>
    rows.find((r) => matcher.test(r[0].replace(/\+/g, '').trim()));

  const revRow = findRow(/^(Sales|Revenue)$/i);
  const opProfitRow = findRow(/^Operating Profit$/i);
  const finProfitRow = findRow(/^Financing Profit$/i);
  const otherIncRow = findRow(/^Other Income$/i);
  const pbtRow = findRow(/^Profit before tax$/i);
  const npRow = findRow(/^Net Profit$/i);
  const epsRow = findRow(/^EPS in Rs$/i);

  const isBanking = !opProfitRow && Boolean(finProfitRow);
  const out: ScreenerQuarterRow[] = [];

  for (const col of periodCols) {
    const revCr = revRow ? parseIndianNumber(revRow[col.colIdx] || '') : null;
    const otherIncCr = otherIncRow ? parseIndianNumber(otherIncRow[col.colIdx] || '') : null;
    const pbtCr = pbtRow ? parseIndianNumber(pbtRow[col.colIdx] || '') : null;

    let opCr: number | null = null;
    if (opProfitRow) {
      opCr = parseIndianNumber(opProfitRow[col.colIdx] || '');
    } else if (finProfitRow) {
      const finCr = parseIndianNumber(finProfitRow[col.colIdx] || '');
      if (finCr !== null && otherIncCr !== null) {
        opCr = Number((finCr + otherIncCr).toFixed(2));
      } else if (pbtCr !== null) {
        opCr = pbtCr;
      } else {
        opCr = finCr;
      }
    }

    const npCr = npRow ? parseIndianNumber(npRow[col.colIdx] || '') : null;
    const epsVal = epsRow ? parseIndianNumber(epsRow[col.colIdx] || '') : null;
    if (revCr === null && npCr === null && epsVal === null) continue;

    out.push({
      asOfDate: col.asOfDate,
      revenue: revCr !== null ? Math.round(revCr * 1e7) : null,
      operatingIncome: opCr !== null ? Math.round(opCr * 1e7) : null,
      netProfit: npCr !== null ? Math.round(npCr * 1e7) : null,
      eps: epsVal !== null ? Number(epsVal.toFixed(2)) : null,
      ...(isBanking ? { isBanking: true } : {}),
    });
  }

  return out.sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));
}

export function parseScreenerTopRatios(html: string): ScreenerTopRatios {
  const empty: ScreenerTopRatios = {
    marketCapCr: null,
    currentPrice: null,
    high52: null,
    low52: null,
    stockPE: null,
    bookValue: null,
    dividendYieldPct: null,
    rocePct: null,
    roePct: null,
    faceValue: null,
  };

  const listHtml = html.match(/<ul[^>]*id="top-ratios"[\s\S]*?<\/ul>/i)?.[0] || '';
  if (!listHtml) return empty;

  const items = [...listHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => cleanCellText(m[1]));

  for (const item of items) {
    if (/^Market Cap\b/i.test(item)) {
      const m = item.match(/Market Cap\s+([0-9,]+(?:\.\d+)?)/i);
      if (m) empty.marketCapCr = parseIndianNumber(m[1]);
    } else if (/^Current Price\b/i.test(item)) {
      const m = item.match(/Current Price\s+([0-9,]+(?:\.\d+)?)/i);
      if (m) empty.currentPrice = parseIndianNumber(m[1]);
    } else if (/^High\s*\/\s*Low\b/i.test(item)) {
      const m = item.match(/High\s*\/\s*Low\s+([0-9,]+(?:\.\d+)?)\s*\/\s*([0-9,]+(?:\.\d+)?)/i);
      if (m) {
        empty.high52 = parseIndianNumber(m[1]);
        empty.low52 = parseIndianNumber(m[2]);
      }
    } else if (/^Stock P\/E\b/i.test(item)) {
      const m = item.match(/Stock P\/E\s+(-?[0-9,]+(?:\.\d+)?)/i);
      if (m) empty.stockPE = parseIndianNumber(m[1]);
    } else if (/^Book Value\b/i.test(item)) {
      const m = item.match(/Book Value\s+(-?[0-9,]+(?:\.\d+)?)/i);
      if (m) empty.bookValue = parseIndianNumber(m[1]);
    } else if (/^Dividend Yield\b/i.test(item)) {
      const m = item.match(/Dividend Yield\s+([0-9,]+(?:\.\d+)?)/i);
      if (m) empty.dividendYieldPct = parseIndianNumber(m[1]);
    } else if (/^ROCE\b/i.test(item)) {
      const m = item.match(/ROCE\s+(-?[0-9,]+(?:\.\d+)?)/i);
      if (m) empty.rocePct = parseIndianNumber(m[1]);
    } else if (/^ROE\b/i.test(item)) {
      const m = item.match(/ROE\s+(-?[0-9,]+(?:\.\d+)?)/i);
      if (m) empty.roePct = parseIndianNumber(m[1]);
    } else if (/^Face Value\b/i.test(item)) {
      const m = item.match(/Face Value\s+([0-9,]+(?:\.\d+)?)/i);
      if (m) empty.faceValue = parseIndianNumber(m[1]);
    }
  }

  return empty;
}

function buildSnapshot(
  resolvedSymbol: string,
  isConsolidated: boolean,
  html: string
): ScreenerCompanySnapshot {
  const quarters = parseScreenerQuartersHtml(html);
  const ratios = parseScreenerTopRatios(html);
  let latestQuarterYoY: ScreenerCompanySnapshot['latestQuarterYoY'] = null;

  if (quarters.length > 0) {
    const latestIdx = quarters.length - 1;
    const latest = quarters[latestIdx];
    const prevY = findPriorYearQuarter(quarters, latestIdx);
    latestQuarterYoY = {
      asOfDate: latest.asOfDate,
      period: formatQuarterLabel(latest.asOfDate),
      revenueYoYPct: prevY ? pctGrowth(latest.revenue, prevY.revenue) : null,
      netProfitYoYPct: prevY ? pctGrowth(latest.netProfit, prevY.netProfit) : null,
      epsYoYPct: prevY ? pctGrowth(latest.eps, prevY.eps) : null,
      ttmEps: computeTtmEps(quarters),
    };
  }

  return { resolvedSymbol, isConsolidated, quarters, ratios, latestQuarterYoY };
}

interface SnapshotCacheEntry {
  ts: number;
  data: ScreenerCompanySnapshot | null;
}

const snapshotCache = new Map<string, SnapshotCacheEntry>();
const SNAPSHOT_TTL_MS = 30 * 60 * 1000;

export async function fetchScreenerCompanySnapshot(
  candidates: string[]
): Promise<ScreenerCompanySnapshot | null> {
  const cleanCandidates = Array.from(
    new Set(
      candidates
        .map((c) => c.toUpperCase().replace(/\.(NS|BO)$/i, '').replace(/^\^/, '').trim())
        .filter((c) => /^[A-Z0-9&-]{1,20}$/.test(c))
    )
  );
  if (cleanCandidates.length === 0) return null;

  const cacheKey = cleanCandidates.join('|');
  const cached = snapshotCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < SNAPSHOT_TTL_MS) {
    return cached.data;
  }

  const tryPage = async (sym: string, isConsolidated: boolean): Promise<ScreenerCompanySnapshot | null> => {
    const encoded = encodeURIComponent(sym);
    const url = isConsolidated
      ? `https://www.screener.in/company/${encoded}/consolidated/`
      : `https://www.screener.in/company/${encoded}/`;
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(5500),
        headers: { 'User-Agent': UA, Accept: 'text/html' },
      });
      if (!r.ok) return null;
      const html = await r.text();
      const snap = buildSnapshot(sym, isConsolidated, html);
      if (snap.quarters.length === 0 && snap.ratios.marketCapCr === null && snap.ratios.stockPE === null) {
        return null;
      }
      return snap;
    } catch {
      return null;
    }
  };

  let best: ScreenerCompanySnapshot | null = null;
  for (const sym of cleanCandidates) {
    const consolidated = await tryPage(sym, true);
    if (consolidated && consolidated.quarters.length >= 6) {
      best = consolidated;
      break;
    }
    const standalone = await tryPage(sym, false);
    const candidateBest =
      standalone && (!consolidated || standalone.quarters.length > consolidated.quarters.length)
        ? standalone
        : consolidated;

    if (candidateBest && (!best || candidateBest.quarters.length > best.quarters.length)) {
      best = candidateBest;
    }
    if (best && best.quarters.length >= 4) break;
  }

  snapshotCache.set(cacheKey, { ts: Date.now(), data: best });
  return best;
}
