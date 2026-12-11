import type { Router } from 'express';
import { getLanguageOption } from '../utils/languages.js';
import {
  getMasterRegistry,
  getMasterDirectoryPage,
  lookupMasterStock,
  searchMasterRegistry,
} from './masterStockRegistry.js';
import {
  registerAdvancedSmartMoney,
  fetchMoneycontrolLatestCashRows,
} from './fiiDiiAdvanced.js';

interface Helpers {
  getYahooAuth: () => Promise<{ cookie: string; crumb: string } | null>;
  resolveInitialTicker: (raw: string, marketHint?: string) => string;
  getCached: (key: string, ttlMs?: number) => any;
  setCache: (key: string, data: any) => void;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const num = (v: any): number | null => (typeof v?.raw === 'number' ? v.raw : typeof v === 'number' ? v : null);

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .trim();
}

function parseGoogleNewsRss(xml: string): Array<{ title: string; publisher: string; link: string; time: number | null }> {
  const items: Array<{ title: string; publisher: string; link: string; time: number | null }> = [];
  const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  for (const block of itemMatches) {
    const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
    const rawLink = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
    const rawPubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
    const rawSource = (block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '').trim();

    let title = decodeXml(rawTitle);
    const publisher = decodeXml(rawSource) || 'Google News';
    if (publisher && title.endsWith(` - ${publisher}`)) {
      title = title.slice(0, -(` - ${publisher}`).length).trim();
    } else if (title.includes(' - ') && !rawSource) {
      const idx = title.lastIndexOf(' - ');
      if (idx > 25) title = title.slice(0, idx).trim();
    }

    const link = decodeXml(rawLink);
    const parsedTime = rawPubDate ? Date.parse(rawPubDate) : NaN;
    const time = Number.isFinite(parsedTime) ? parsedTime : null;

    if (title && link) {
      items.push({ title, publisher, link, time });
    }
  }
  return items;
}

function formatQuarterLabel(asOfDate: string): string {
  const m = asOfDate.match(/^(\d{4})-(\d{2})/);
  if (!m) return asOfDate;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${monthNames[Math.max(0, Math.min(11, month - 1))]} ${year}`;
}

function pctGrowth(curr: number | null, prev: number | null): number | null {
  if (curr === null || prev === null || !Number.isFinite(curr) || !Number.isFinite(prev) || Math.abs(prev) < 1e-6) {
    return null;
  }
  return Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(2));
}

async function fetchNseFiiDii(): Promise<any[]> {
  const home = await fetch('https://www.nseindia.com/', {
    signal: AbortSignal.timeout(6000),
    headers: { 'User-Agent': UA, Accept: 'text/html' },
  });
  const raw = (home.headers as any).getSetCookie ? (home.headers as any).getSetCookie() : [home.headers.get('set-cookie') || ''];
  const cookie = raw.map((c: string) => c.split(';')[0]).filter(Boolean).join('; ');
  const res = await fetch('https://www.nseindia.com/api/fiidiiTradeReact', {
    signal: AbortSignal.timeout(6000),
    headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.nseindia.com/', Cookie: cookie },
  });
  if (!res.ok) throw new Error(`NSE responded ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json)) throw new Error('Unexpected NSE response');
  return json;
}

export function registerSmartMoney(router: Router, h: Helpers) {
  registerAdvancedSmartMoney(router, h);

  router.get('/market/fii-dii', async (_req, res) => {
    const key = 'fii_dii_v2';
    const cached = h.getCached(key, 15 * 60 * 1000);
    if (cached) return res.json(cached);
    try {
      const rows = await fetchNseFiiDii();
      const out = {
        success: true,
        source: 'NSE India',
        rows: rows.map((r: any) => ({
          category: String(r.category || ''),
          date: String(r.date || ''),
          buyValue: Number(r.buyValue),
          sellValue: Number(r.sellValue),
          netValue: Number(r.netValue),
        })),
      };
      h.setCache(key, out);
      res.json(out);
    } catch (err: any) {
      try {
        const mcRows = await fetchMoneycontrolLatestCashRows();
        if (mcRows.length > 0) {
          const out = { success: true, source: 'Moneycontrol / NSE', rows: mcRows };
          h.setCache(key, out);
          return res.json(out);
        }
      } catch {
      }
      res.json({ success: false, rows: [], error: err?.message || 'FII/DII data is currently unavailable' });
    }
  });

  router.get('/stock/holders/:symbol', async (req, res) => {
    const raw = req.params.symbol;
    const marketHint = (req.query.market as string) || '';
    if (!raw) return res.status(400).json({ success: false, error: 'Symbol required' });
    const ticker = h.resolveInitialTicker(raw, marketHint);
    const key = `holders_v1_${ticker.toLowerCase()}`;
    const cached = h.getCached(key, 30 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      const auth = await h.getYahooAuth();
      if (!auth) throw new Error('Yahoo auth unavailable');
      const modules = 'majorHoldersBreakdown,institutionOwnership,insiderTransactions,calendarEvents';
      const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=${modules}&crumb=${encodeURIComponent(auth.crumb)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': UA, Cookie: auth.cookie } });
      if (!r.ok) throw new Error(`Yahoo responded ${r.status}`);
      const j = await r.json();
      const d = j?.quoteSummary?.result?.[0] || {};
      const mh = d.majorHoldersBreakdown || {};
      const out = {
        success: true,
        source: 'Yahoo Finance',
        symbol: raw.toUpperCase(),
        insidersPct: num(mh.insidersPercentHeld),
        institutionsPct: num(mh.institutionsPercentHeld),
        institutionsCount: num(mh.institutionsCount),
        topInstitutions: (d.institutionOwnership?.ownershipList || []).slice(0, 8).map((o: any) => ({
          name: o.organization,
          pct: num(o.pctHeld),
          shares: num(o.position),
          reportDate: o.reportDate?.fmt || null,
        })),
        insiderTransactions: (d.insiderTransactions?.transactions || []).slice(0, 10).map((t: any) => ({
          name: t.filerName,
          relation: t.filerRelation,
          text: t.transactionText,
          shares: num(t.shares),
          value: num(t.value),
          date: t.startDate?.fmt || null,
        })),
        nextEarnings: d.calendarEvents?.earnings?.earningsDate?.[0]?.fmt || null,
        exDividendDate: d.calendarEvents?.exDividendDate?.fmt || null,
      };
      h.setCache(key, out);
      res.json(out);
    } catch (err: any) {
      res.json({ success: false, error: err?.message || 'Holders data is currently unavailable' });
    }
  });

  async function fetchScreenerIndianQuarters(
    cleanSym: string
  ): Promise<
    Array<{
      asOfDate: string;
      revenue: number | null;
      operatingIncome: number | null;
      netProfit: number | null;
      eps: number | null;
    }>
  > {
    if (!/^[A-Z0-9&-]{1,20}$/.test(cleanSym)) return [];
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
    const LAST_DAY: Record<string, string> = {
      '01': '31',
      '02': '28',
      '03': '31',
      '04': '30',
      '05': '31',
      '06': '30',
      '07': '31',
      '08': '31',
      '09': '30',
      '10': '31',
      '11': '30',
      '12': '31',
    };
    const parseCrNum = (rawCell: string): number | null => {
      const cleaned = rawCell.replace(/,/g, '').replace(/%/g, '').trim();
      if (!cleaned || cleaned === '-' || cleaned === '--') return null;
      const v = Number(cleaned);
      return Number.isFinite(v) ? v : null;
    };
    const parseHtmlQuarters = (html: string) => {
      const qSec = html.match(/<section[^>]*id="quarters"[\s\S]*?<\/section>/i)?.[0] || '';
      if (!qSec) return [];
      const rows = [...qSec.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
        .map((m) =>
          [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
            c[1]
              .replace(/<[^>]+>/g, '')
              .replace(/&nbsp;/gi, ' ')
              .replace(/&amp;/gi, '&')
              .replace(/\s+/g, ' ')
              .trim()
          )
        )
        .filter((r) => r.length > 2);

      if (rows.length < 3) return [];
      const headerRow = rows[0];
      const periodCols: Array<{ colIdx: number; asOfDate: string }> = [];
      for (let c = 1; c < headerRow.length; c++) {
        const m = headerRow[c].match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$/i);
        if (!m) continue;
        const mm = MONTH_NUM[m[1].toLowerCase()];
        const yyyy = m[2];
        const dd = LAST_DAY[mm] || '30';
        periodCols.push({ colIdx: c, asOfDate: `${yyyy}-${mm}-${dd}` });
      }
      if (periodCols.length === 0) return [];

      const findRow = (matcher: RegExp) =>
        rows.find((r) => matcher.test(r[0].replace(/\+/g, '').trim()));

      const revRow = findRow(/^(Sales|Revenue)$/i);
      const opRow = findRow(/^(Operating Profit|Financing Profit)$/i);
      const npRow = findRow(/^Net Profit$/i);
      const epsRow = findRow(/^EPS in Rs$/i);

      const out: Array<{
        asOfDate: string;
        revenue: number | null;
        operatingIncome: number | null;
        netProfit: number | null;
        eps: number | null;
      }> = [];

      for (const col of periodCols) {
        const revCr = revRow ? parseCrNum(revRow[col.colIdx] || '') : null;
        const opCr = opRow ? parseCrNum(opRow[col.colIdx] || '') : null;
        const npCr = npRow ? parseCrNum(npRow[col.colIdx] || '') : null;
        const epsVal = epsRow ? parseCrNum(epsRow[col.colIdx] || '') : null;
        if (revCr === null && npCr === null && epsVal === null) continue;
        out.push({
          asOfDate: col.asOfDate,
          revenue: revCr !== null ? Math.round(revCr * 1e7) : null,
          operatingIncome: opCr !== null ? Math.round(opCr * 1e7) : null,
          netProfit: npCr !== null ? Math.round(npCr * 1e7) : null,
          eps: epsVal !== null ? Number(epsVal.toFixed(2)) : null,
        });
      }
      return out.sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));
    };

    const tryUrl = async (url: string) => {
      try {
        const r = await fetch(url, {
          signal: AbortSignal.timeout(4500),
          headers: { 'User-Agent': UA, Accept: 'text/html' },
        });
        if (!r.ok) return [];
        const html = await r.text();
        return parseHtmlQuarters(html);
      } catch {
        return [];
      }
    };

    const encodedSym = encodeURIComponent(cleanSym);
    const consolidated = await tryUrl(`https://www.screener.in/company/${encodedSym}/consolidated/`);
    if (consolidated.length >= 6) return consolidated;
    const standalone = await tryUrl(`https://www.screener.in/company/${encodedSym}/`);
    return standalone.length > consolidated.length ? standalone : consolidated;
  }

  router.get('/stock/quarterly/:symbol', async (req, res) => {
    const raw = req.params.symbol;
    const marketHint = (req.query.market as string) || '';
    if (!raw) return res.status(400).json({ success: false, error: 'Symbol required' });
    const ticker = h.resolveInitialTicker(raw, marketHint);
    const cleanSym = raw.toUpperCase().replace(/\.(NS|BO)$/i, '').trim();
    const isIndiaEquity =
      (ticker.endsWith('.NS') || ticker.endsWith('.BO')) && !ticker.startsWith('^');
    const key = `quarterly_v3_${ticker.toLowerCase()}`;
    const cached = h.getCached(key, 30 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const yrSec = 365 * 24 * 3600;
      const types = [
        'quarterlyTotalRevenue',
        'quarterlyOperatingRevenue',
        'quarterlyOperatingIncome',
        'quarterlyEBIT',
        'quarterlyNetIncome',
        'quarterlyDilutedEPS',
        'quarterlyBasicEPS',
      ].join(',');

      const auth = await h.getYahooAuth().catch(() => null);
      const yahooHeaders: Record<string, string> = auth
        ? { 'User-Agent': UA, Cookie: auth.cookie }
        : { 'User-Agent': UA };

      const tsWindows: Array<[number, number]> = [
        [Math.floor(nowSec - 3.6 * yrSec), Math.floor(nowSec - 1.15 * yrSec)],
        [Math.floor(nowSec - 1.25 * yrSec), nowSec],
      ];
      const tsFetches = tsWindows.map(([p1, p2]) =>
        fetch(
          `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(ticker)}?type=${types}&period1=${p1}&period2=${p2}`,
          { signal: AbortSignal.timeout(6500), headers: yahooHeaders }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      );

      const summaryFetch = auth
        ? fetch(
            `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=earnings,earningsHistory,financialData,defaultKeyStatistics,price,calendarEvents&crumb=${encodeURIComponent(auth.crumb)}`,
            { signal: AbortSignal.timeout(7000), headers: { 'User-Agent': UA, Cookie: auth.cookie } }
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null);

      const screenerFetch = isIndiaEquity
        ? fetchScreenerIndianQuarters(cleanSym)
        : Promise.resolve([]);

      const [tsOldJson, tsNewJson, summaryJson, screenerQuarters] = await Promise.all([
        tsFetches[0],
        tsFetches[1],
        summaryFetch,
        screenerFetch,
      ]);

      const summaryResult = summaryJson?.quoteSummary?.result?.[0] || {};
      const finData = summaryResult.financialData || {};
      const keyStats = summaryResult.defaultKeyStatistics || {};
      const priceObj = summaryResult.price || {};
      const currency =
        finData.financialCurrency ||
        priceObj.currency ||
        (ticker.endsWith('.NS') || ticker.endsWith('.BO') ? 'INR' : 'USD');

      const epsHistoryMap = new Map<
        string,
        { epsActual: number | null; epsEstimate: number | null; surprisePct: number | null; quarterLabel: string }
      >();
      for (const hItem of summaryResult.earningsHistory?.history || []) {
        const fmtDate = hItem?.quarter?.fmt;
        if (!fmtDate) continue;
        const ym = fmtDate.slice(0, 7);
        const rawSurprise = num(hItem.surprisePercent);
        epsHistoryMap.set(ym, {
          epsActual: num(hItem.epsActual),
          epsEstimate: num(hItem.epsEstimate),
          surprisePct: rawSurprise !== null ? Number((rawSurprise * 100).toFixed(2)) : null,
          quarterLabel: formatQuarterLabel(fmtDate),
        });
      }

      const byDate = new Map<
        string,
        {
          asOfDate: string;
          revenue: number | null;
          operatingIncome: number | null;
          netProfit: number | null;
          eps: number | null;
        }
      >();

      const allTsLists: any[] = [
        ...(tsOldJson?.timeseries?.result || []),
        ...(tsNewJson?.timeseries?.result || []),
      ];
      for (const series of allTsLists) {
        const typeName = series?.meta?.type?.[0];
        if (!typeName || !Array.isArray(series[typeName])) continue;
        for (const pt of series[typeName]) {
          const asOf = pt?.asOfDate;
          const val = num(pt?.reportedValue);
          if (!asOf || val === null) continue;
          const row = byDate.get(asOf) || {
            asOfDate: asOf,
            revenue: null,
            operatingIncome: null,
            netProfit: null,
            eps: null,
          };
          if (typeName === 'quarterlyTotalRevenue') row.revenue = val;
          else if (typeName === 'quarterlyOperatingRevenue' && row.revenue === null) row.revenue = val;
          else if (typeName === 'quarterlyOperatingIncome') row.operatingIncome = val;
          else if (typeName === 'quarterlyEBIT' && row.operatingIncome === null) row.operatingIncome = val;
          else if (typeName === 'quarterlyNetIncome') row.netProfit = val;
          else if (typeName === 'quarterlyDilutedEPS') row.eps = val;
          else if (typeName === 'quarterlyBasicEPS' && row.eps === null) row.eps = val;
          byDate.set(asOf, row);
        }
      }

      const yahooChronological = Array.from(byDate.values())
        .filter((r) => r.revenue !== null || r.netProfit !== null || r.eps !== null)
        .sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));

      let chronological = yahooChronological;
      let dataSource =
        allTsLists.length > 0 ? 'Yahoo Fundamentals Timeseries' : 'Yahoo Finance Summary';

      if (isIndiaEquity && screenerQuarters.length >= Math.max(6, yahooChronological.length)) {
        chronological = screenerQuarters;
        dataSource = 'Screener Audited Filings + Yahoo Live';
      } else if (chronological.length < 2) {
        const chartQ: any[] = summaryResult.earnings?.financialsChart?.quarterly || [];
        if (chartQ.length > 0) {
          chronological = chartQ.map((qItem: any, idx: number) => ({
            asOfDate: String(qItem.date || `Q${idx + 1}`),
            revenue: num(qItem.revenue),
            operatingIncome: null,
            netProfit: num(qItem.earnings),
            eps: null,
          }));
        }
      }

      const findPriorYearRow = (idx: number) => {
        const curDate = chronological[idx]?.asOfDate;
        if (curDate && /^\d{4}-\d{2}-\d{2}$/.test(curDate)) {
          const curMs = Date.parse(`${curDate}T00:00:00Z`);
          if (Number.isFinite(curMs)) {
            const targetMs = curMs - 365 * 24 * 3600 * 1000;
            let best: (typeof chronological)[number] | null = null;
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
      };

      const quarters = chronological
        .map((row, idx) => {
          const prevQ = idx > 0 ? chronological[idx - 1] : null;
          const prevY = findPriorYearRow(idx);
          const ym = row.asOfDate.slice(0, 7);
          const epsMatch = epsHistoryMap.get(ym);

          const operatingMarginPct =
            row.revenue && row.operatingIncome !== null && row.revenue > 0
              ? Number(((row.operatingIncome / row.revenue) * 100).toFixed(2))
              : null;
          const netMarginPct =
            row.revenue && row.netProfit !== null && row.revenue > 0
              ? Number(((row.netProfit / row.revenue) * 100).toFixed(2))
              : null;

          return {
            period: /^\d{4}-\d{2}/.test(row.asOfDate) ? formatQuarterLabel(row.asOfDate) : row.asOfDate,
            asOfDate: row.asOfDate,
            revenue: row.revenue,
            revenueYoYPct: prevY ? pctGrowth(row.revenue, prevY.revenue) : null,
            revenueQoQPct: prevQ ? pctGrowth(row.revenue, prevQ.revenue) : null,
            operatingIncome: row.operatingIncome,
            operatingMarginPct,
            netProfit: row.netProfit,
            netProfitYoYPct: prevY ? pctGrowth(row.netProfit, prevY.netProfit) : null,
            netProfitQoQPct: prevQ ? pctGrowth(row.netProfit, prevQ.netProfit) : null,
            netMarginPct,
            epsActual: row.eps ?? epsMatch?.epsActual ?? null,
            epsEstimate: epsMatch?.epsEstimate ?? null,
            epsSurprisePct: epsMatch?.surprisePct ?? null,
          };
        })
        .slice(-12)
        .reverse();

      const out = {
        success: true,
        source: dataSource,
        symbol: raw.toUpperCase(),
        currency,
        currencySymbol: currency === 'INR' ? '₹' : '$',
        nextEarningsDate: summaryResult.calendarEvents?.earnings?.earningsDate?.[0]?.fmt || null,
        summaryMetrics: {
          profitMarginPct:
            num(finData.profitMargins) !== null ? Number((num(finData.profitMargins)! * 100).toFixed(2)) : null,
          operatingMarginPct:
            num(finData.operatingMargins) !== null ? Number((num(finData.operatingMargins)! * 100).toFixed(2)) : null,
          roePct: num(finData.returnOnEquity) !== null ? Number((num(finData.returnOnEquity)! * 100).toFixed(2)) : null,
          revenueGrowthYoYPct:
            num(finData.revenueGrowth) !== null ? Number((num(finData.revenueGrowth)! * 100).toFixed(2)) : null,
          earningsGrowthYoYPct:
            num(finData.earningsGrowth) !== null ? Number((num(finData.earningsGrowth)! * 100).toFixed(2)) : null,
          debtToEquity: num(finData.debtToEquity) !== null ? Number(num(finData.debtToEquity)!.toFixed(2)) : null,
          trailingEps: num(keyStats.trailingEps),
          forwardEps: num(keyStats.forwardEps),
        },
        quarters,
      };

      h.setCache(key, out);
      res.json(out);
    } catch (err: any) {
      res.json({
        success: false,
        symbol: raw.toUpperCase(),
        currency: 'USD',
        currencySymbol: '$',
        quarters: [],
        error: err?.message || 'Quarterly results are currently unavailable',
      });
    }
  });

  const US_BENCHMARK_UNIVERSE: Array<{ symbol: string; ticker: string; name: string; market: 'NSE' | 'US'; sector: string }> = [
    { symbol: 'AAPL', ticker: 'AAPL', name: 'Apple Inc.', market: 'US', sector: 'Technology' },
    { symbol: 'MSFT', ticker: 'MSFT', name: 'Microsoft Corp.', market: 'US', sector: 'Technology' },
    { symbol: 'NVDA', ticker: 'NVDA', name: 'NVIDIA Corp.', market: 'US', sector: 'Semiconductors' },
    { symbol: 'GOOGL', ticker: 'GOOGL', name: 'Alphabet Inc.', market: 'US', sector: 'Technology' },
    { symbol: 'AMZN', ticker: 'AMZN', name: 'Amazon.com', market: 'US', sector: 'E-Commerce & Cloud' },
    { symbol: 'META', ticker: 'META', name: 'Meta Platforms', market: 'US', sector: 'Technology' },
    { symbol: 'TSLA', ticker: 'TSLA', name: 'Tesla Inc.', market: 'US', sector: 'EV & Auto' },
    { symbol: 'AMD', ticker: 'AMD', name: 'AMD', market: 'US', sector: 'Semiconductors' },
    { symbol: 'NFLX', ticker: 'NFLX', name: 'Netflix Inc.', market: 'US', sector: 'Media' },
    { symbol: 'JPM', ticker: 'JPM', name: 'JPMorgan Chase', market: 'US', sector: 'Banking' },
    { symbol: 'BAC', ticker: 'BAC', name: 'Bank of America', market: 'US', sector: 'Banking' },
    { symbol: 'V', ticker: 'V', name: 'Visa Inc.', market: 'US', sector: 'Payments' },
    { symbol: 'WMT', ticker: 'WMT', name: 'Walmart Inc.', market: 'US', sector: 'Retail' },
    { symbol: 'COST', ticker: 'COST', name: 'Costco Wholesale', market: 'US', sector: 'Retail' },
    { symbol: 'ORCL', ticker: 'ORCL', name: 'Oracle Corp.', market: 'US', sector: 'Enterprise Cloud' },
    { symbol: 'ADBE', ticker: 'ADBE', name: 'Adobe Inc.', market: 'US', sector: 'Software' },
    { symbol: 'CRM', ticker: 'CRM', name: 'Salesforce Inc.', market: 'US', sector: 'Software' },
    { symbol: 'AVGO', ticker: 'AVGO', name: 'Broadcom Inc.', market: 'US', sector: 'Semiconductors' },
    { symbol: 'MU', ticker: 'MU', name: 'Micron Technology', market: 'US', sector: 'Semiconductors' },
    { symbol: 'ACN', ticker: 'ACN', name: 'Accenture plc', market: 'US', sector: 'IT Consulting' },
    { symbol: 'CSCO', ticker: 'CSCO', name: 'Cisco Systems', market: 'US', sector: 'Networking' },
    { symbol: 'NKE', ticker: 'NKE', name: 'NIKE Inc.', market: 'US', sector: 'Consumer' },
    { symbol: 'KO', ticker: 'KO', name: 'Coca-Cola Company', market: 'US', sector: 'Beverages' },
    { symbol: 'LLY', ticker: 'LLY', name: 'Eli Lilly & Co.', market: 'US', sector: 'Pharma' },
    { symbol: 'XOM', ticker: 'XOM', name: 'Exxon Mobil', market: 'US', sector: 'Energy' },
  ];

  function getActiveCalendarUniverse(marketFilter: 'ALL' | 'NSE' | 'US') {
    const reg = getMasterRegistry();
    const nseList =
      marketFilter === 'US'
        ? []
        : reg.activeQuarterlyUniverse.map((rec) => ({
            symbol: rec.symbol,
            ticker: rec.ticker,
            name: rec.name,
            market: 'NSE' as const,
            sector: rec.segment,
          }));
    const usList = marketFilter === 'NSE' ? [] : US_BENCHMARK_UNIVERSE;
    return { reg, universe: [...nseList, ...usList] };
  }

  const MONTH_MAP: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };

  const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_FULL_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  function toIsoDate(raw: any): string | null {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1e8) {
      const ms = raw > 1e12 ? raw : raw * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
    if (typeof raw === 'string') {
      const s = raw.trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      const dmy = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/](\d{4})$/);
      if (dmy) {
        const mm = MONTH_MAP[dmy[2].toLowerCase()];
        if (mm) return `${dmy[3]}-${mm}-${dmy[1].padStart(2, '0')}`;
      }
      const parsed = Date.parse(s);
      if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
    }
    return null;
  }

  function parseDollarNum(raw: any): number | null {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.toUpperCase() === 'N/A' || trimmed === '--') return null;
    const isNeg = trimmed.startsWith('(') && trimmed.endsWith(')');
    const cleaned = trimmed.replace(/[$,()\s]/g, '');
    const v = Number(cleaned);
    if (!Number.isFinite(v)) return null;
    return isNeg ? -v : v;
  }

  function computeEstimateStatus(
    epsSurprisePct: number | null,
    epsActual: number | null,
    epsEstimate: number | null
  ): 'beat' | 'miss' | 'inline' | 'no-estimate' {
    if (epsSurprisePct !== null && Number.isFinite(epsSurprisePct)) {
      if (epsSurprisePct > 0.5) return 'beat';
      if (epsSurprisePct < -0.5) return 'miss';
      return 'inline';
    }
    if (epsActual !== null && epsEstimate !== null) {
      if (epsActual > epsEstimate) return 'beat';
      if (epsActual < epsEstimate) return 'miss';
      return 'inline';
    }
    return 'no-estimate';
  }

  interface NasdaqEarningsRow {
    symbol: string;
    name: string;
    date: string;
    fiscalQuarterEnding: string | null;
    epsForecast: number | null;
    epsActual: number | null;
    epsSurprisePct: number | null;
    lastYearEps: number | null;
    reportTime: string | null;
    marketCapNum: number;
  }

  async function fetchNasdaqEarningsForDate(dateIso: string): Promise<NasdaqEarningsRow[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return [];
    try {
      const url = `https://api.nasdaq.com/api/calendar/earnings?date=${encodeURIComponent(dateIso)}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(5000),
        headers: {
          'User-Agent': UA,
          Accept: 'application/json, text/plain, */*',
          Origin: 'https://www.nasdaq.com',
          Referer: 'https://www.nasdaq.com/',
        },
      });
      if (!res.ok) return [];
      const json = await res.json();
      const rows: any[] = Array.isArray(json?.data?.rows) ? json.data.rows : [];
      const parsed: NasdaqEarningsRow[] = [];
      const seen = new Set<string>();

      for (const r of rows) {
        const sym = String(r?.symbol || '').trim().toUpperCase();
        if (!sym || !/^[A-Z0-9.-]{1,10}$/.test(sym) || seen.has(sym)) continue;
        seen.add(sym);

        const rawTime = String(r?.time || '').toLowerCase();
        const reportTime =
          rawTime.includes('pre-market')
            ? 'Pre-Market'
            : rawTime.includes('after-hours')
            ? 'After-Hours'
            : null;

        const epsForecast = parseDollarNum(r?.epsForecast);
        const epsActual = parseDollarNum(r?.eps);
        const rawSurprise = parseDollarNum(r?.surprise);
        let epsSurprisePct = rawSurprise;
        if (epsSurprisePct === null && epsActual !== null && epsForecast !== null && Math.abs(epsForecast) > 1e-6) {
          epsSurprisePct = Number((((epsActual - epsForecast) / Math.abs(epsForecast)) * 100).toFixed(2));
        }

        const lastYearEps = parseDollarNum(r?.lastYearEPS);
        const marketCapNum = parseDollarNum(r?.marketCap) ?? 0;
        const fqRaw = typeof r?.fiscalQuarterEnding === 'string' && r.fiscalQuarterEnding !== 'N/A'
          ? r.fiscalQuarterEnding.replace('/', ' ')
          : null;

        parsed.push({
          symbol: sym,
          name: String(r?.name || sym).trim(),
          date: dateIso,
          fiscalQuarterEnding: fqRaw,
          epsForecast,
          epsActual,
          epsSurprisePct,
          lastYearEps,
          reportTime,
          marketCapNum,
        });
      }

      parsed.sort((a, b) => b.marketCapNum - a.marketCapNum);
      return parsed.slice(0, 25);
    } catch {
      return [];
    }
  }

  async function fetchNseBoardMeetingResults(): Promise<
    Array<{ symbol: string; name: string; date: string; purpose: string }>
  > {
    try {
      const home = await fetch('https://www.nseindia.com/', {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': UA, Accept: 'text/html' },
      });
      const raw = (home.headers as any).getSetCookie
        ? (home.headers as any).getSetCookie()
        : [home.headers.get('set-cookie') || ''];
      const cookie = raw.map((c: string) => c.split(';')[0]).filter(Boolean).join('; ');
      const res = await fetch('https://www.nseindia.com/api/corporate-board-meetings?index=equities', {
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.nseindia.com/', Cookie: cookie },
      });
      if (!res.ok) return [];
      const json = await res.json();
      if (!Array.isArray(json)) return [];

      const out: Array<{ symbol: string; name: string; date: string; purpose: string }> = [];
      const seen = new Set<string>();
      for (const row of json) {
        const purpose = String(row?.bm_purpose || row?.bm_desc || '');
        if (!/(financial\s*result|quarterly|unaudited|audited\s*financial|q[1-4]\s*result)/i.test(purpose)) {
          continue;
        }
        const sym = String(row?.bm_symbol || row?.symbol || '').trim().toUpperCase();
        const iso = toIsoDate(row?.bm_date || row?.meetingDate);
        if (!sym || !iso || seen.has(`${sym}:${iso}`)) continue;
        seen.add(`${sym}:${iso}`);
        out.push({
          symbol: sym,
          name: String(row?.sm_name || row?.companyName || sym).trim(),
          date: iso,
          purpose: purpose.slice(0, 140),
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  function evaluateQuarterlyVerdict(params: {
    status: 'today' | 'announced' | 'upcoming';
    revenueGrowthYoYPct: number | null;
    earningsGrowthYoYPct: number | null;
    epsSurprisePct: number | null;
    profitMarginPct: number | null;
    changePct: number | null;
    resultDate: string | null;
  }): {
    verdict: 'Strong Beat' | 'Good' | 'Mixed' | 'Weak' | 'Upcoming';
    isGoodResult: boolean | null;
    qualityScore: number;
    verdictSummary: string;
  } {
    const {
      status,
      revenueGrowthYoYPct: revG,
      earningsGrowthYoYPct: earnG,
      epsSurprisePct: epsSurp,
      profitMarginPct: margin,
      resultDate,
    } = params;

    let score = 50;
    const signals: string[] = [];

    if (epsSurp !== null) {
      if (epsSurp >= 5) {
        score += 22;
        signals.push(`EPS beat estimates by +${epsSurp.toFixed(1)}%`);
      } else if (epsSurp > 0.5) {
        score += 12;
        signals.push(`EPS beat by +${epsSurp.toFixed(1)}%`);
      } else if (epsSurp <= -5) {
        score -= 22;
        signals.push(`EPS missed estimates by ${epsSurp.toFixed(1)}%`);
      } else if (epsSurp < -0.5) {
        score -= 12;
        signals.push(`EPS slight miss (${epsSurp.toFixed(1)}%)`);
      }
    }

    if (earnG !== null) {
      if (earnG >= 15) {
        score += 20;
        signals.push(`strong +${earnG.toFixed(1)}% YoY profit growth`);
      } else if (earnG >= 5) {
        score += 11;
        signals.push(`+${earnG.toFixed(1)}% YoY profit growth`);
      } else if (earnG <= -10) {
        score -= 20;
        signals.push(`profit contracted ${earnG.toFixed(1)}% YoY`);
      } else if (earnG < 0) {
        score -= 10;
        signals.push(`profit dipped ${earnG.toFixed(1)}% YoY`);
      }
    }

    if (revG !== null) {
      if (revG >= 12) {
        score += 14;
        signals.push(`+${revG.toFixed(1)}% YoY revenue expansion`);
      } else if (revG >= 4) {
        score += 7;
        signals.push(`+${revG.toFixed(1)}% YoY revenue growth`);
      } else if (revG <= -5) {
        score -= 14;
        signals.push(`revenue fell ${revG.toFixed(1)}% YoY`);
      } else if (revG < 0) {
        score -= 6;
        signals.push(`flat/soft revenue (${revG.toFixed(1)}% YoY)`);
      }
    }

    if (margin !== null) {
      if (margin >= 18) score += 6;
      else if (margin < 3) score -= 8;
    }

    score = Math.max(5, Math.min(98, Math.round(score)));
    const hasMetrics = revG !== null || earnG !== null || epsSurp !== null;

    if (status === 'upcoming') {
      const priorTrack =
        signals.length > 0
          ? `Latest reported trend: ${signals.slice(0, 2).join(' & ')}.`
          : 'Quarterly numbers will be scored once officially declared.';
      return {
        verdict: 'Upcoming',
        isGoodResult: hasMetrics ? (score >= 62 ? true : score <= 42 ? false : null) : null,
        qualityScore: score,
        verdictSummary: `Results scheduled${resultDate ? ` on ${resultDate}` : ''}. ${priorTrack}`,
      };
    }

    if (!hasMetrics) {
      return {
        verdict: 'Mixed',
        isGoodResult: null,
        qualityScore: 50,
        verdictSummary:
          status === 'today'
            ? 'Scheduled to report today — click to inspect live quarterly financials & estimate consensus.'
            : 'Filing date detected — click to load full quarterly Revenue, Net Profit & EPS statement.',
      };
    }

    if (score >= 76) {
      return {
        verdict: 'Strong Beat',
        isGoodResult: true,
        qualityScore: score,
        verdictSummary: `Good result: ${signals.slice(0, 2).join(' with ')}.`,
      };
    }
    if (score >= 60) {
      return {
        verdict: 'Good',
        isGoodResult: true,
        qualityScore: score,
        verdictSummary: `Good result: ${signals.slice(0, 2).join(' and ')}.`,
      };
    }
    if (score <= 43) {
      return {
        verdict: 'Weak',
        isGoodResult: false,
        qualityScore: score,
        verdictSummary: `Not good / Weak: ${signals.slice(0, 2).join('; ')}.`,
      };
    }
    return {
      verdict: 'Mixed',
      isGoodResult: null,
      qualityScore: score,
      verdictSummary: `Mixed result: ${signals.slice(0, 2).join('; ') || 'steady margins with moderate growth'}.`,
    };
  }

  const tickerSummaryCache = new Map<string, { ts: number; data: any }>();
  const TICKER_SUMMARY_TTL_MS = 30 * 60 * 1000;

  async function batchFetchYahooQuotes(tickers: string[], auth: { cookie: string; crumb: string } | null): Promise<Map<string, any>> {
    const quoteMap = new Map<string, any>();
    const unique = Array.from(new Set(tickers.filter(Boolean)));
    const batchSize = 50;
    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += batchSize) {
      chunks.push(unique.slice(i, i + batchSize));
    }
    await Promise.all(
      chunks.map(async (chunk) => {
        const symbolsParam = chunk.join(',');
        const qUrl = auth
          ? `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbolsParam)}&crumb=${encodeURIComponent(auth.crumb)}`
          : `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbolsParam)}`;
        const qJson = await fetch(qUrl, {
          signal: AbortSignal.timeout(6500),
          headers: auth ? { 'User-Agent': UA, Cookie: auth.cookie } : { 'User-Agent': UA },
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        for (const q of qJson?.quoteResponse?.result || []) {
          if (q?.symbol) quoteMap.set(String(q.symbol), q);
        }
      })
    );
    return quoteMap;
  }

  async function batchFetchYahooEarningsSummaries(
    tickers: string[],
    auth: { cookie: string; crumb: string } | null
  ): Promise<Map<string, any>> {
    const summaryMap = new Map<string, any>();
    const unique = Array.from(new Set(tickers.filter(Boolean)));
    const now = Date.now();
    const toFetch: string[] = [];

    for (const ticker of unique) {
      const hit = tickerSummaryCache.get(ticker);
      if (hit && now - hit.ts < TICKER_SUMMARY_TTL_MS) {
        summaryMap.set(ticker, hit.data);
      } else {
        toFetch.push(ticker);
      }
    }

    if (!auth || toFetch.length === 0) return summaryMap;
    const conc = 24;
    for (let i = 0; i < toFetch.length; i += conc) {
      const slice = toFetch.slice(i, i + conc);
      await Promise.all(
        slice.map(async (ticker) => {
          const sUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=financialData,earningsHistory,calendarEvents,earnings&crumb=${encodeURIComponent(auth.crumb)}`;
          const sj = await fetch(sUrl, {
            signal: AbortSignal.timeout(4800),
            headers: { 'User-Agent': UA, Cookie: auth.cookie },
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
          const r0 = sj?.quoteSummary?.result?.[0];
          if (r0) {
            tickerSummaryCache.set(ticker, { ts: Date.now(), data: r0 });
            summaryMap.set(ticker, r0);
          }
        })
      );
    }
    return summaryMap;
  }

  router.get('/quarterly/calendar', async (req, res) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const rawMonth = typeof req.query.month === 'string' ? req.query.month.trim() : '';
    const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : todayIso.slice(0, 7);
    const rawMarket = typeof req.query.market === 'string' ? req.query.market.trim().toUpperCase() : 'ALL';
    const marketFilter: 'ALL' | 'NSE' | 'US' = rawMarket === 'NSE' || rawMarket === 'US' ? rawMarket : 'ALL';

    const cacheKey = `quarterly_calendar_v5_${month}_${marketFilter}`;
    const cached = h.getCached(cacheKey, 20 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      const includeTodayNasdaq = marketFilter !== 'NSE' && month === todayIso.slice(0, 7);
      const [auth, nseMeetings, nasdaqToday] = await Promise.all([
        h.getYahooAuth().catch(() => null),
        marketFilter === 'US' ? Promise.resolve([]) : fetchNseBoardMeetingResults(),
        includeTodayNasdaq ? fetchNasdaqEarningsForDate(todayIso) : Promise.resolve([]),
      ]);

      const { reg: masterReg, universe } = getActiveCalendarUniverse(marketFilter);
      const universeTickerSet = new Set(universe.map((u) => u.ticker));
      const entryMap = new Map<
        string,
        {
          symbol: string;
          ticker: string;
          name: string;
          market: 'NSE' | 'US';
          sector: string;
          nseDate: string | null;
          nsePurpose: string | null;
          nasdaqRow: NasdaqEarningsRow | null;
        }
      >();

      for (const u of universe) {
        entryMap.set(u.ticker, {
          ...u,
          nseDate: null,
          nsePurpose: null,
          nasdaqRow: null,
        });
      }

      let extraNseAdded = 0;
      for (const m of nseMeetings) {
        const masterRec = masterReg.byNseSymbol.get(m.symbol);
        const ticker = `${m.symbol}.NS`;
        const existing = entryMap.get(ticker);
        if (existing) {
          if (!existing.nseDate || m.date.startsWith(month)) {
            existing.nseDate = m.date;
            existing.nsePurpose = m.purpose;
          }
        } else if (m.date.startsWith(month) && extraNseAdded < 40) {
          extraNseAdded += 1;
          entryMap.set(ticker, {
            symbol: m.symbol,
            ticker,
            name: m.name || masterRec?.name || m.symbol,
            market: 'NSE',
            sector: masterRec?.segment || 'NSE Equity',
            nseDate: m.date,
            nsePurpose: m.purpose,
            nasdaqRow: null,
          });
        }
      }

      let extraNasdaqAdded = 0;
      for (const nr of nasdaqToday) {
        const existing = entryMap.get(nr.symbol);
        if (existing) {
          existing.nasdaqRow = nr;
        } else if (extraNasdaqAdded < 20) {
          extraNasdaqAdded += 1;
          entryMap.set(nr.symbol, {
            symbol: nr.symbol,
            ticker: nr.symbol,
            name: nr.name,
            market: 'US',
            sector: 'US Equities',
            nseDate: null,
            nsePurpose: null,
            nasdaqRow: nr,
          });
        }
      }

      const allEntries = Array.from(entryMap.values());
      const quoteMap = await batchFetchYahooQuotes(
        allEntries.map((e) => e.ticker),
        auth
      );

      const scoredForEnrich = allEntries
        .map((e) => {
          const q = quoteMap.get(e.ticker);
          const yDate =
            toIsoDate(q?.earningsTimestamp) ||
            toIsoDate(q?.earningsTimestampStart) ||
            toIsoDate(q?.earningsTimestampEnd);
          const date = e.nasdaqRow?.date || e.nseDate || yDate;
          const inMonth = !!(date && date.startsWith(month));
          const isToday = date === todayIso || !!e.nasdaqRow;
          const isBenchmark = universeTickerSet.has(e.ticker);
          return {
            entry: e,
            date,
            priority: (isToday ? 100 : 0) + (inMonth ? 50 : 0) + (isBenchmark ? 20 : 0),
          };
        })
        .sort((a, b) => b.priority - a.priority);

      const enrichTargets = scoredForEnrich.slice(0, 260).map((s) => s.entry.ticker);
      const summaryMap = await batchFetchYahooEarningsSummaries(enrichTargets, auth);

      const items = allEntries.map((e) => {
        const q = quoteMap.get(e.ticker) || {};
        const s = summaryMap.get(e.ticker) || {};
        const fin = s.financialData || {};
        const calDate = toIsoDate(s.calendarEvents?.earnings?.earningsDate?.[0]?.raw || s.calendarEvents?.earnings?.earningsDate?.[0]?.fmt);
        const quoteDate =
          toIsoDate(q.earningsTimestamp) ||
          toIsoDate(q.earningsTimestampStart) ||
          toIsoDate(q.earningsTimestampEnd);

        const eqList: any[] = Array.isArray(s.earnings?.earningsChart?.quarterly) ? s.earnings.earningsChart.quarterly : [];
        const matchedMonthQuarter = eqList.find((qr) => {
          const repIso = toIsoDate(qr?.reportedDate?.fmt || qr?.reportedDate?.raw);
          return repIso && repIso.startsWith(month);
        });
        const matchedRepDate = matchedMonthQuarter
          ? toIsoDate(matchedMonthQuarter?.reportedDate?.fmt || matchedMonthQuarter?.reportedDate?.raw)
          : null;

        const resultDate =
          (e.nasdaqRow ? e.nasdaqRow.date : null) ||
          (e.nseDate && e.nseDate.startsWith(month) ? e.nseDate : null) ||
          matchedRepDate ||
          (calDate && calDate.startsWith(month) ? calDate : null) ||
          (quoteDate && quoteDate.startsWith(month) ? quoteDate : null) ||
          e.nseDate ||
          calDate ||
          quoteDate ||
          null;

        const historyArr: any[] = Array.isArray(s.earningsHistory?.history) ? s.earningsHistory.history : [];
        const latestHist = historyArr.length > 0 ? historyArr[historyArr.length - 1] : null;

        let epsActual: number | null = null;
        let epsEstimate: number | null = null;
        let epsSurprisePct: number | null = null;
        let latestQuarterLabel: string | null = null;

        if (matchedMonthQuarter) {
          epsActual = num(matchedMonthQuarter.actual);
          epsEstimate = num(matchedMonthQuarter.estimate);
          const rawSurp = matchedMonthQuarter.surprisePct !== undefined ? Number(matchedMonthQuarter.surprisePct) : null;
          epsSurprisePct = rawSurp !== null && Number.isFinite(rawSurp) ? Number(rawSurp.toFixed(2)) : null;
          latestQuarterLabel =
            matchedMonthQuarter?.periodEndDate?.fmt
              ? formatQuarterLabel(matchedMonthQuarter.periodEndDate.fmt)
              : String(matchedMonthQuarter?.date || '');
        } else if (e.nasdaqRow && (e.nasdaqRow.epsActual !== null || e.nasdaqRow.epsForecast !== null)) {
          epsActual = e.nasdaqRow.epsActual ?? num(latestHist?.epsActual);
          epsEstimate = e.nasdaqRow.epsForecast ?? num(latestHist?.epsEstimate);
          epsSurprisePct = e.nasdaqRow.epsSurprisePct;
          if (epsSurprisePct === null && e.nasdaqRow.epsActual === null) {
            const rawSurprise = num(latestHist?.surprisePercent);
            epsSurprisePct = rawSurprise !== null ? Number((rawSurprise * 100).toFixed(2)) : null;
          }
          latestQuarterLabel = e.nasdaqRow.fiscalQuarterEnding || (latestHist?.quarter?.fmt ? formatQuarterLabel(latestHist.quarter.fmt) : null);
        } else {
          epsActual =
            num(latestHist?.epsActual) ??
            (typeof q.epsTrailingTwelveMonths === 'number' ? Number(q.epsTrailingTwelveMonths.toFixed(2)) : null);
          epsEstimate = num(latestHist?.epsEstimate);
          const rawSurprise = num(latestHist?.surprisePercent);
          epsSurprisePct = rawSurprise !== null ? Number((rawSurprise * 100).toFixed(2)) : null;
          latestQuarterLabel = latestHist?.quarter?.fmt ? formatQuarterLabel(latestHist.quarter.fmt) : null;
        }

        if (epsSurprisePct === null && epsActual !== null && epsEstimate !== null && Math.abs(epsEstimate) > 1e-6) {
          epsSurprisePct = Number((((epsActual - epsEstimate) / Math.abs(epsEstimate)) * 100).toFixed(2));
        }

        const estimateStatus = computeEstimateStatus(epsSurprisePct, epsActual, epsEstimate);
        const revenueGrowthYoYPct = num(fin.revenueGrowth) !== null ? Number((num(fin.revenueGrowth)! * 100).toFixed(2)) : null;
        const earningsGrowthYoYPct = num(fin.earningsGrowth) !== null ? Number((num(fin.earningsGrowth)! * 100).toFixed(2)) : null;
        const profitMarginPct = num(fin.profitMargins) !== null ? Number((num(fin.profitMargins)! * 100).toFixed(2)) : null;
        const operatingMarginPct = num(fin.operatingMargins) !== null ? Number((num(fin.operatingMargins)! * 100).toFixed(2)) : null;

        const price = typeof q.regularMarketPrice === 'number' ? Number(q.regularMarketPrice.toFixed(2)) : null;
        const changePct = typeof q.regularMarketChangePercent === 'number' ? Number(q.regularMarketChangePercent.toFixed(2)) : null;
        const currency = q.currency || (e.market === 'US' ? 'USD' : 'INR');
        const currencySymbol = currency === 'INR' ? '₹' : '$';

        let status: 'today' | 'announced' | 'upcoming' = 'announced';
        if (resultDate) {
          if (resultDate === todayIso) status = 'today';
          else if (resultDate > todayIso) status = 'upcoming';
          else status = 'announced';
        }

        const evalRes = evaluateQuarterlyVerdict({
          status,
          revenueGrowthYoYPct,
          earningsGrowthYoYPct,
          epsSurprisePct,
          profitMarginPct,
          changePct,
          resultDate,
        });

        return {
          symbol: e.symbol,
          name: String(q.longName || q.shortName || e.name),
          market: e.market,
          sector: e.sector,
          resultDate,
          inSelectedMonth: !!(resultDate && resultDate.startsWith(month)),
          isToday: resultDate === todayIso,
          status,
          latestQuarterLabel,
          reportTime: e.nasdaqRow?.reportTime || null,
          purpose: e.nsePurpose || 'Quarterly Financial Results',
          price,
          changePct,
          currency,
          currencySymbol,
          revenueGrowthYoYPct,
          earningsGrowthYoYPct,
          profitMarginPct,
          operatingMarginPct,
          epsActual,
          epsEstimate,
          epsSurprisePct,
          estimateStatus,
          verdict: evalRes.verdict,
          isGoodResult: evalRes.isGoodResult,
          qualityScore: evalRes.qualityScore,
          verdictSummary: evalRes.verdictSummary,
          sourceTag: e.nasdaqRow
            ? 'Nasdaq + Yahoo Live'
            : e.nseDate
            ? 'NSE + Yahoo Live'
            : 'Yahoo Finance Live',
        };
      });

      items.sort((a, b) => {
        if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
        if (a.inSelectedMonth !== b.inSelectedMonth) return a.inSelectedMonth ? -1 : 1;
        if (a.inSelectedMonth && b.inSelectedMonth && a.resultDate && b.resultDate && a.resultDate !== b.resultDate) {
          return a.resultDate.localeCompare(b.resultDate);
        }
        return b.qualityScore - a.qualityScore;
      });

      const monthItems = items.filter((i) => i.inSelectedMonth);
      const sources: string[] = ['Yahoo Finance Live'];
      if (nasdaqToday.length > 0) sources.unshift('Nasdaq Daily Earnings');
      if (nseMeetings.length > 0) sources.unshift('NSE Board Meetings');

      const out = {
        success: true,
        month,
        today: todayIso,
        source: `${sources.join(' & ')} · Master JSON (${masterReg.sourceFile}: ${masterReg.totalNse.toLocaleString()} NSE)`,
        masterStockCount: masterReg.totalNse,
        masterSource: {
          sourceFile: masterReg.sourceFile,
          loadedFromDisk: masterReg.loadedFromDisk,
          totalNse: masterReg.totalNse,
          totalBse: masterReg.totalBse,
          totalEquities: masterReg.totalEquities,
        },
        totalTracked: items.length,
        todayCount: items.filter((i) => i.isToday).length,
        monthCount: monthItems.length,
        goodCount: items.filter((i) => i.isGoodResult === true).length,
        weakCount: items.filter((i) => i.isGoodResult === false).length,
        beatCount: items.filter((i) => i.estimateStatus === 'beat').length,
        missCount: items.filter((i) => i.estimateStatus === 'miss').length,
        inlineCount: items.filter((i) => i.estimateStatus === 'inline').length,
        items,
      };

      h.setCache(cacheKey, out);
      res.json(out);
    } catch (err: any) {
      res.json({
        success: false,
        month,
        today: todayIso,
        totalTracked: 0,
        todayCount: 0,
        monthCount: 0,
        goodCount: 0,
        weakCount: 0,
        beatCount: 0,
        missCount: 0,
        inlineCount: 0,
        items: [],
        error: err?.message || 'Unable to load quarterly results calendar right now.',
      });
    }
  });

  router.get('/quarterly/yearly', async (req, res) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const currentYear = Number(todayIso.slice(0, 4)) || new Date().getUTCFullYear();
    const rawYear = typeof req.query.year === 'string' ? Number(req.query.year.trim()) : currentYear;
    const year =
      Number.isInteger(rawYear) && rawYear >= currentYear - 3 && rawYear <= currentYear + 1
        ? rawYear
        : currentYear;
    const yearPrefix = `${year}-`;
    const rawMarket = typeof req.query.market === 'string' ? req.query.market.trim().toUpperCase() : 'ALL';
    const marketFilter: 'ALL' | 'NSE' | 'US' = rawMarket === 'NSE' || rawMarket === 'US' ? rawMarket : 'ALL';
    const availableYears = [currentYear + 1, currentYear, currentYear - 1, currentYear - 2];

    let requestedMonths: number[] | null = null;
    if (typeof req.query.months === 'string' && req.query.months.trim() !== '') {
      const tokens = req.query.months.split(',').map((t) => t.trim()).filter(Boolean);
      if (tokens.length === 0 || tokens.length > 12) {
        return res.status(400).json({
          success: false,
          year,
          availableYears,
          today: todayIso,
          totalReleases: 0,
          uniqueCompanies: 0,
          todayCount: 0,
          beatCount: 0,
          missCount: 0,
          inlineCount: 0,
          goodCount: 0,
          weakCount: 0,
          months: [],
          todayItems: [],
          error: 'Provide between 1 and 12 valid month numbers (1-12).',
        });
      }
      const parsedSet = new Set<number>();
      for (const tok of tokens) {
        if (!/^\d{1,2}$/.test(tok)) {
          return res.status(400).json({
            success: false,
            year,
            availableYears,
            today: todayIso,
            totalReleases: 0,
            uniqueCompanies: 0,
            todayCount: 0,
            beatCount: 0,
            missCount: 0,
            inlineCount: 0,
            goodCount: 0,
            weakCount: 0,
            months: [],
            todayItems: [],
            error: `Invalid month value "${tok}". Month numbers must be integers between 1 and 12.`,
          });
        }
        const mNum = Number(tok);
        if (!Number.isInteger(mNum) || mNum < 1 || mNum > 12) {
          return res.status(400).json({
            success: false,
            year,
            availableYears,
            today: todayIso,
            totalReleases: 0,
            uniqueCompanies: 0,
            todayCount: 0,
            beatCount: 0,
            missCount: 0,
            inlineCount: 0,
            goodCount: 0,
            weakCount: 0,
            months: [],
            todayItems: [],
            error: `Invalid month number ${mNum}. Allowed range is 1 to 12.`,
          });
        }
        parsedSet.add(mNum);
      }
      requestedMonths = Array.from(parsedSet).sort((a, b) => a - b);
    }

    const projectYearlyResponse = (fullPayload: any) => {
      const allMonths: any[] = Array.isArray(fullPayload?.months) ? fullPayload.months : [];
      const monthSummaries = allMonths.map((b) => ({
        month: b.month,
        monthIndex: b.monthIndex,
        shortName: b.shortName,
        monthName: b.monthName,
        count: b.count,
        beatCount: b.beatCount,
        missCount: b.missCount,
        upcomingCount: b.upcomingCount,
        todayCount: b.todayCount,
      }));

      if (!requestedMonths) {
        return {
          ...fullPayload,
          requestedMonths: allMonths.map((b) => b.monthIndex),
          monthSummaries,
        };
      }

      const selectedSet = new Set(requestedMonths);
      const filteredMonths = allMonths.filter((b) => selectedSet.has(b.monthIndex));
      let totalReleases = 0;
      let totalBeat = 0;
      let totalMiss = 0;
      let totalInline = 0;
      let totalGood = 0;
      let totalWeak = 0;
      let totalToday = 0;
      const uniqueSyms = new Set<string>();
      const todayItems: any[] = [];

      for (const b of filteredMonths) {
        totalReleases += b.count || 0;
        totalBeat += b.beatCount || 0;
        totalMiss += b.missCount || 0;
        totalInline += b.inlineCount || 0;
        totalGood += b.goodCount || 0;
        totalWeak += b.weakCount || 0;
        totalToday += b.todayCount || 0;
        for (const it of b.items || []) {
          uniqueSyms.add(`${it.market}:${it.symbol}`);
          if (it.isToday) todayItems.push(it);
        }
      }

      return {
        ...fullPayload,
        requestedMonths,
        monthSummaries,
        totalReleases,
        uniqueCompanies: uniqueSyms.size,
        todayCount: totalToday,
        beatCount: totalBeat,
        missCount: totalMiss,
        inlineCount: totalInline,
        goodCount: totalGood,
        weakCount: totalWeak,
        months: filteredMonths,
        todayItems,
      };
    };

    const cacheKey = `quarterly_yearly_v3_${year}_${marketFilter}`;
    const cached = h.getCached(cacheKey, 25 * 60 * 1000);
    if (cached) return res.json(projectYearlyResponse(cached));

    try {
      const includeTodayNasdaq = marketFilter !== 'NSE' && year === currentYear;
      const [auth, nseMeetings, nasdaqToday] = await Promise.all([
        h.getYahooAuth().catch(() => null),
        marketFilter === 'US' ? Promise.resolve([]) : fetchNseBoardMeetingResults(),
        includeTodayNasdaq ? fetchNasdaqEarningsForDate(todayIso) : Promise.resolve([]),
      ]);

      const { reg: masterReg, universe } = getActiveCalendarUniverse(marketFilter);
      const universeByTicker = new Map(universe.map((u) => [u.ticker, u]));

      const quoteTickers = new Set<string>(universe.map((u) => u.ticker));
      for (const nr of nasdaqToday.slice(0, 20)) quoteTickers.add(nr.symbol);

      const [quoteMap, summaryMap] = await Promise.all([
        batchFetchYahooQuotes(Array.from(quoteTickers), auth),
        batchFetchYahooEarningsSummaries(universe.map((u) => u.ticker), auth),
      ]);

      const histTimeseriesMap = new Map<
        string,
        Array<{ asOfDate: string; revenue: number | null; netProfit: number | null; eps: number | null }>
      >();
      if (year < currentYear) {
        const period1 = Math.floor(Date.UTC(year - 1, 8, 1) / 1000);
        const period2 = Math.floor(Date.UTC(year + 1, 1, 1) / 1000);
        const types = 'quarterlyTotalRevenue,quarterlyNetIncome,quarterlyDilutedEPS';
        const conc = 12;
        for (let i = 0; i < universe.length; i += conc) {
          const slice = universe.slice(i, i + conc);
          await Promise.all(
            slice.map(async (u) => {
              const tsUrl = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(u.ticker)}?type=${types}&period1=${period1}&period2=${period2}`;
              const tsJson = await fetch(tsUrl, {
                signal: AbortSignal.timeout(5000),
                headers: auth ? { 'User-Agent': UA, Cookie: auth.cookie } : { 'User-Agent': UA },
              })
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null);
              const byDate = new Map<string, { asOfDate: string; revenue: number | null; netProfit: number | null; eps: number | null }>();
              for (const series of tsJson?.timeseries?.result || []) {
                const typeName = series?.meta?.type?.[0];
                if (!typeName || !Array.isArray(series[typeName])) continue;
                for (const pt of series[typeName]) {
                  const asOf = pt?.asOfDate;
                  const val = num(pt?.reportedValue);
                  if (!asOf || val === null) continue;
                  const row = byDate.get(asOf) || { asOfDate: asOf, revenue: null, netProfit: null, eps: null };
                  if (typeName === 'quarterlyTotalRevenue') row.revenue = val;
                  else if (typeName === 'quarterlyNetIncome') row.netProfit = val;
                  else if (typeName === 'quarterlyDilutedEPS') row.eps = val;
                  byDate.set(asOf, row);
                }
              }
              const arr = Array.from(byDate.values()).sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));
              if (arr.length > 0) histTimeseriesMap.set(u.ticker, arr);
            })
          );
        }
      }

      const monthBuckets = Array.from({ length: 12 }, (_, idx) => ({
        month: `${year}-${String(idx + 1).padStart(2, '0')}`,
        monthIndex: idx + 1,
        shortName: MONTH_SHORT_NAMES[idx],
        monthName: `${MONTH_FULL_NAMES[idx]} ${year}`,
        items: [] as any[],
      }));

      const seenCompanyMonth = new Set<string>();

      const pushRelease = (releaseDate: string, item: any) => {
        if (!releaseDate || !releaseDate.startsWith(yearPrefix)) return;
        const mIdx = Number(releaseDate.slice(5, 7)) - 1;
        if (mIdx < 0 || mIdx > 11) return;
        const dedupeKey = `${item.market}:${item.symbol}:${releaseDate.slice(0, 7)}`;
        if (seenCompanyMonth.has(dedupeKey)) return;
        seenCompanyMonth.add(dedupeKey);
        monthBuckets[mIdx].items.push({
          ...item,
          releaseMonth: releaseDate.slice(0, 7),
        });
      };

      for (const u of universe) {
        const q = quoteMap.get(u.ticker) || {};
        const s = summaryMap.get(u.ticker) || {};
        const fin = s.financialData || {};
        const price = typeof q.regularMarketPrice === 'number' ? Number(q.regularMarketPrice.toFixed(2)) : null;
        const changePct = typeof q.regularMarketChangePercent === 'number' ? Number(q.regularMarketChangePercent.toFixed(2)) : null;
        const currency = q.currency || (u.market === 'US' ? 'USD' : 'INR');
        const currencySymbol = currency === 'INR' ? '₹' : '$';
        const companyName = String(q.longName || q.shortName || u.name);

        const defaultRevG = num(fin.revenueGrowth) !== null ? Number((num(fin.revenueGrowth)! * 100).toFixed(2)) : null;
        const defaultEarnG = num(fin.earningsGrowth) !== null ? Number((num(fin.earningsGrowth)! * 100).toFixed(2)) : null;
        const defaultMargin = num(fin.profitMargins) !== null ? Number((num(fin.profitMargins)! * 100).toFixed(2)) : null;
        const defaultOpMargin = num(fin.operatingMargins) !== null ? Number((num(fin.operatingMargins)! * 100).toFixed(2)) : null;

        const finChartList: any[] = Array.isArray(s.earnings?.financialsChart?.quarterly)
          ? s.earnings.financialsChart.quarterly
          : [];
        const finByDateKey = new Map<string, { revenue: number | null; earnings: number | null; profitMarginPct: number | null }>();
        for (const fc of finChartList) {
          if (!fc?.date) continue;
          const pm = num(fc.profitMargin);
          finByDateKey.set(String(fc.date), {
            revenue: num(fc.revenue),
            earnings: num(fc.earnings),
            profitMarginPct: pm !== null ? Number((pm * 100).toFixed(2)) : null,
          });
        }

        const eqList: any[] = Array.isArray(s.earnings?.earningsChart?.quarterly)
          ? s.earnings.earningsChart.quarterly
          : [];
        for (let idx = 0; idx < eqList.length; idx++) {
          const qr = eqList[idx];
          const repIso = toIsoDate(qr?.reportedDate?.fmt || qr?.reportedDate?.raw);
          if (!repIso || !repIso.startsWith(yearPrefix)) continue;

          const epsActual = num(qr?.actual);
          const epsEstimate = num(qr?.estimate);
          const rawSurp = qr?.surprisePct !== undefined && qr?.surprisePct !== null ? Number(qr.surprisePct) : null;
          let epsSurprisePct = rawSurp !== null && Number.isFinite(rawSurp) ? Number(rawSurp.toFixed(2)) : null;
          if (epsSurprisePct === null && epsActual !== null && epsEstimate !== null && Math.abs(epsEstimate) > 1e-6) {
            epsSurprisePct = Number((((epsActual - epsEstimate) / Math.abs(epsEstimate)) * 100).toFixed(2));
          }
          const estimateStatus = computeEstimateStatus(epsSurprisePct, epsActual, epsEstimate);
          const fRow = qr?.date ? finByDateKey.get(String(qr.date)) : undefined;
          const isLatestQuarter = idx === eqList.length - 1;

          const profitMarginPct = fRow?.profitMarginPct ?? (isLatestQuarter ? defaultMargin : null);
          const revenueGrowthYoYPct = isLatestQuarter ? defaultRevG : null;
          const earningsGrowthYoYPct = isLatestQuarter ? defaultEarnG : null;

          const status: 'today' | 'announced' | 'upcoming' =
            repIso === todayIso ? 'today' : repIso > todayIso ? 'upcoming' : 'announced';

          const evalRes = evaluateQuarterlyVerdict({
            status,
            revenueGrowthYoYPct,
            earningsGrowthYoYPct,
            epsSurprisePct,
            profitMarginPct,
            changePct,
            resultDate: repIso,
          });

          const qLabel = qr?.periodEndDate?.fmt
            ? formatQuarterLabel(qr.periodEndDate.fmt)
            : String(qr?.date || qr?.fiscalQuarter || '');

          pushRelease(repIso, {
            symbol: u.symbol,
            name: companyName,
            market: u.market,
            sector: u.sector,
            resultDate: repIso,
            inSelectedMonth: true,
            isToday: repIso === todayIso,
            status,
            latestQuarterLabel: qLabel,
            fiscalQuarter: qr?.fiscalQuarter ? String(qr.fiscalQuarter) : null,
            reportTime: null,
            purpose: `Quarterly Financial Results (${qLabel})`,
            price,
            changePct,
            currency,
            currencySymbol,
            revenueGrowthYoYPct,
            earningsGrowthYoYPct,
            profitMarginPct,
            operatingMarginPct: isLatestQuarter ? defaultOpMargin : null,
            quarterRevenue: fRow?.revenue ?? null,
            quarterProfit: fRow?.earnings ?? null,
            epsActual,
            epsEstimate,
            epsSurprisePct,
            estimateStatus,
            verdict: evalRes.verdict,
            isGoodResult: evalRes.isGoodResult,
            qualityScore: evalRes.qualityScore,
            verdictSummary: evalRes.verdictSummary,
            sourceTag: 'Yahoo Finance Live',
          });
        }

        const nextCalIso =
          toIsoDate(s.calendarEvents?.earnings?.earningsDate?.[0]?.raw || s.calendarEvents?.earnings?.earningsDate?.[0]?.fmt) ||
          toIsoDate(q.earningsTimestamp) ||
          toIsoDate(q.earningsTimestampStart);

        if (nextCalIso && nextCalIso.startsWith(yearPrefix)) {
          const status: 'today' | 'announced' | 'upcoming' =
            nextCalIso === todayIso ? 'today' : nextCalIso > todayIso ? 'upcoming' : 'announced';
          const estEps = num(s.calendarEvents?.earnings?.earningsAverage);
          const evalRes = evaluateQuarterlyVerdict({
            status,
            revenueGrowthYoYPct: defaultRevG,
            earningsGrowthYoYPct: defaultEarnG,
            epsSurprisePct: null,
            profitMarginPct: defaultMargin,
            changePct,
            resultDate: nextCalIso,
          });

          pushRelease(nextCalIso, {
            symbol: u.symbol,
            name: companyName,
            market: u.market,
            sector: u.sector,
            resultDate: nextCalIso,
            inSelectedMonth: true,
            isToday: nextCalIso === todayIso,
            status,
            latestQuarterLabel: status === 'upcoming' ? 'Upcoming Quarter' : 'Reported',
            fiscalQuarter: null,
            reportTime: null,
            purpose: 'Scheduled Quarterly Results',
            price,
            changePct,
            currency,
            currencySymbol,
            revenueGrowthYoYPct: defaultRevG,
            earningsGrowthYoYPct: defaultEarnG,
            profitMarginPct: defaultMargin,
            operatingMarginPct: defaultOpMargin,
            quarterRevenue: num(s.calendarEvents?.earnings?.revenueAverage),
            quarterProfit: null,
            epsActual: null,
            epsEstimate: estEps,
            epsSurprisePct: null,
            estimateStatus: 'no-estimate',
            verdict: evalRes.verdict,
            isGoodResult: evalRes.isGoodResult,
            qualityScore: evalRes.qualityScore,
            verdictSummary: evalRes.verdictSummary,
            sourceTag: 'Yahoo Calendar Live',
          });
        }

        if (year < currentYear) {
          const tsRows = histTimeseriesMap.get(u.ticker) || [];
          for (let i = 0; i < tsRows.length; i++) {
            const row = tsRows[i];
            const [ry, rm] = row.asOfDate.split('-').map(Number);
            if (!ry || !rm) continue;
            const releaseDt = new Date(Date.UTC(ry, rm, 20));
            const estReleaseIso = releaseDt.toISOString().slice(0, 10);
            if (!estReleaseIso.startsWith(yearPrefix)) continue;

            const prevYearRow = tsRows.find((r) => {
              const [py, pm] = r.asOfDate.split('-').map(Number);
              return py === ry - 1 && Math.abs(pm - rm) <= 1;
            });
            const revG =
              row.revenue !== null && prevYearRow?.revenue && Math.abs(prevYearRow.revenue) > 0
                ? Number((((row.revenue - prevYearRow.revenue) / Math.abs(prevYearRow.revenue)) * 100).toFixed(2))
                : null;
            const earnG =
              row.netProfit !== null && prevYearRow?.netProfit && Math.abs(prevYearRow.netProfit) > 0
                ? Number((((row.netProfit - prevYearRow.netProfit) / Math.abs(prevYearRow.netProfit)) * 100).toFixed(2))
                : null;
            const pmPct =
              row.revenue && row.netProfit !== null
                ? Number(((row.netProfit / row.revenue) * 100).toFixed(2))
                : null;

            const evalRes = evaluateQuarterlyVerdict({
              status: 'announced',
              revenueGrowthYoYPct: revG,
              earningsGrowthYoYPct: earnG,
              epsSurprisePct: null,
              profitMarginPct: pmPct,
              changePct,
              resultDate: row.asOfDate,
            });

            const qLabel = formatQuarterLabel(row.asOfDate);
            pushRelease(estReleaseIso, {
              symbol: u.symbol,
              name: companyName,
              market: u.market,
              sector: u.sector,
              resultDate: row.asOfDate,
              inSelectedMonth: true,
              isToday: false,
              status: 'announced',
              latestQuarterLabel: `Qtr Ended ${qLabel}`,
              fiscalQuarter: qLabel,
              reportTime: null,
              purpose: `Quarterly Filing (${qLabel})`,
              price,
              changePct,
              currency,
              currencySymbol,
              revenueGrowthYoYPct: revG,
              earningsGrowthYoYPct: earnG,
              profitMarginPct: pmPct,
              operatingMarginPct: null,
              quarterRevenue: row.revenue,
              quarterProfit: row.netProfit,
              epsActual: row.eps,
              epsEstimate: null,
              epsSurprisePct: null,
              estimateStatus: 'no-estimate',
              verdict: evalRes.verdict,
              isGoodResult: evalRes.isGoodResult,
              qualityScore: evalRes.qualityScore,
              verdictSummary: evalRes.verdictSummary,
              sourceTag: 'Yahoo Financials Live',
            });
          }
        }
      }

      for (const m of nseMeetings) {
        if (!m.date.startsWith(yearPrefix)) continue;
        const ticker = `${m.symbol}.NS`;
        const u = universeByTicker.get(ticker);
        const q = quoteMap.get(ticker) || {};
        const status: 'today' | 'announced' | 'upcoming' =
          m.date === todayIso ? 'today' : m.date > todayIso ? 'upcoming' : 'announced';
        const evalRes = evaluateQuarterlyVerdict({
          status,
          revenueGrowthYoYPct: null,
          earningsGrowthYoYPct: null,
          epsSurprisePct: null,
          profitMarginPct: null,
          changePct: null,
          resultDate: m.date,
        });
        pushRelease(m.date, {
          symbol: m.symbol,
          name: u?.name || m.name,
          market: 'NSE',
          sector: u?.sector || 'NSE Equities',
          resultDate: m.date,
          inSelectedMonth: true,
          isToday: m.date === todayIso,
          status,
          latestQuarterLabel: status === 'upcoming' ? 'Board Meeting' : 'Reported',
          fiscalQuarter: null,
          reportTime: null,
          purpose: m.purpose,
          price: typeof q.regularMarketPrice === 'number' ? Number(q.regularMarketPrice.toFixed(2)) : null,
          changePct: typeof q.regularMarketChangePercent === 'number' ? Number(q.regularMarketChangePercent.toFixed(2)) : null,
          currency: 'INR',
          currencySymbol: '₹',
          revenueGrowthYoYPct: null,
          earningsGrowthYoYPct: null,
          profitMarginPct: null,
          operatingMarginPct: null,
          quarterRevenue: null,
          quarterProfit: null,
          epsActual: null,
          epsEstimate: null,
          epsSurprisePct: null,
          estimateStatus: 'no-estimate',
          verdict: evalRes.verdict,
          isGoodResult: evalRes.isGoodResult,
          qualityScore: evalRes.qualityScore,
          verdictSummary: evalRes.verdictSummary,
          sourceTag: 'NSE Board Meetings Live',
        });
      }

      for (const nr of nasdaqToday.slice(0, 20)) {
        const q = quoteMap.get(nr.symbol) || {};
        const estimateStatus = computeEstimateStatus(nr.epsSurprisePct, nr.epsActual, nr.epsForecast);
        const epsGrowthYoYPct =
          nr.epsActual !== null && nr.lastYearEps !== null && Math.abs(nr.lastYearEps) > 0.05
            ? Number((((nr.epsActual - nr.lastYearEps) / Math.abs(nr.lastYearEps)) * 100).toFixed(2))
            : null;
        const evalRes = evaluateQuarterlyVerdict({
          status: 'today',
          revenueGrowthYoYPct: null,
          earningsGrowthYoYPct: epsGrowthYoYPct,
          epsSurprisePct: nr.epsSurprisePct,
          profitMarginPct: null,
          changePct: typeof q.regularMarketChangePercent === 'number' ? q.regularMarketChangePercent : null,
          resultDate: nr.date,
        });

        pushRelease(nr.date, {
          symbol: nr.symbol,
          name: String(q.longName || q.shortName || nr.name),
          market: 'US',
          sector: universeByTicker.get(nr.symbol)?.sector || 'US Equities',
          resultDate: nr.date,
          inSelectedMonth: true,
          isToday: true,
          status: 'today',
          latestQuarterLabel: nr.fiscalQuarterEnding || 'Reporting Today',
          fiscalQuarter: nr.fiscalQuarterEnding,
          reportTime: nr.reportTime,
          purpose: 'Quarterly Financial Results (Today)',
          price: typeof q.regularMarketPrice === 'number' ? Number(q.regularMarketPrice.toFixed(2)) : null,
          changePct: typeof q.regularMarketChangePercent === 'number' ? Number(q.regularMarketChangePercent.toFixed(2)) : null,
          currency: 'USD',
          currencySymbol: '$',
          revenueGrowthYoYPct: null,
          earningsGrowthYoYPct: epsGrowthYoYPct,
          profitMarginPct: null,
          operatingMarginPct: null,
          quarterRevenue: null,
          quarterProfit: null,
          epsActual: nr.epsActual,
          epsEstimate: nr.epsForecast,
          epsSurprisePct: nr.epsSurprisePct,
          estimateStatus,
          verdict: evalRes.verdict,
          isGoodResult: evalRes.isGoodResult,
          qualityScore: evalRes.qualityScore,
          verdictSummary:
            nr.epsForecast !== null && nr.epsActual === null
              ? `Reporting today${nr.reportTime ? ` (${nr.reportTime})` : ''}. Street EPS Est: $${nr.epsForecast.toFixed(2)}${nr.lastYearEps !== null ? ` vs Prior Yr $${nr.lastYearEps.toFixed(2)}` : ''}.`
              : evalRes.verdictSummary,
          sourceTag: 'Nasdaq Live Today',
        });
      }

      let totalReleases = 0;
      let totalBeat = 0;
      let totalMiss = 0;
      let totalInline = 0;
      let totalGood = 0;
      let totalWeak = 0;
      let totalToday = 0;
      const uniqueSyms = new Set<string>();
      const todayItems: any[] = [];

      const months = monthBuckets.map((b) => {
        b.items.sort((a, c) => {
          if (a.isToday !== c.isToday) return a.isToday ? -1 : 1;
          const da = a.resultDate || '';
          const dc = c.resultDate || '';
          if (da !== dc) return da.localeCompare(dc);
          return c.qualityScore - a.qualityScore;
        });

        const beatCount = b.items.filter((i) => i.estimateStatus === 'beat').length;
        const missCount = b.items.filter((i) => i.estimateStatus === 'miss').length;
        const inlineCount = b.items.filter((i) => i.estimateStatus === 'inline').length;
        const goodCount = b.items.filter((i) => i.isGoodResult === true).length;
        const weakCount = b.items.filter((i) => i.isGoodResult === false).length;
        const upcomingCount = b.items.filter((i) => i.status === 'upcoming').length;
        const todayCount = b.items.filter((i) => i.isToday).length;

        totalReleases += b.items.length;
        totalBeat += beatCount;
        totalMiss += missCount;
        totalInline += inlineCount;
        totalGood += goodCount;
        totalWeak += weakCount;
        totalToday += todayCount;
        for (const it of b.items) {
          uniqueSyms.add(`${it.market}:${it.symbol}`);
          if (it.isToday) todayItems.push(it);
        }

        return {
          month: b.month,
          monthIndex: b.monthIndex,
          shortName: b.shortName,
          monthName: b.monthName,
          count: b.items.length,
          beatCount,
          missCount,
          inlineCount,
          goodCount,
          weakCount,
          upcomingCount,
          todayCount,
          items: b.items,
        };
      });

      const sources: string[] = ['Yahoo Finance Live'];
      if (nasdaqToday.length > 0) sources.unshift('Nasdaq Daily Earnings');
      if (nseMeetings.length > 0) sources.unshift('NSE Board Meetings');

      const out = {
        success: true,
        year,
        availableYears,
        today: todayIso,
        source: `${sources.join(' & ')} · Master JSON (${masterReg.sourceFile}: ${masterReg.totalNse.toLocaleString()} NSE)`,
        masterStockCount: masterReg.totalNse,
        masterSource: {
          sourceFile: masterReg.sourceFile,
          loadedFromDisk: masterReg.loadedFromDisk,
          totalNse: masterReg.totalNse,
          totalBse: masterReg.totalBse,
          totalEquities: masterReg.totalEquities,
        },
        totalReleases,
        uniqueCompanies: uniqueSyms.size,
        todayCount: totalToday,
        beatCount: totalBeat,
        missCount: totalMiss,
        inlineCount: totalInline,
        goodCount: totalGood,
        weakCount: totalWeak,
        months,
        todayItems,
      };

      h.setCache(cacheKey, out);
      res.json(projectYearlyResponse(out));
    } catch (err: any) {
      res.json({
        success: false,
        year,
        availableYears,
        today: todayIso,
        totalReleases: 0,
        uniqueCompanies: 0,
        todayCount: 0,
        beatCount: 0,
        missCount: 0,
        inlineCount: 0,
        goodCount: 0,
        weakCount: 0,
        months: [],
        todayItems: [],
        error: err?.message || 'Unable to load full-year quarterly results schedule right now.',
      });
    }
  });

  router.get('/quarterly/company', async (req, res) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const currentYear = Number(todayIso.slice(0, 4)) || new Date().getUTCFullYear();
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : '';
    if (!rawSymbol || !/^[A-Z0-9._&-]{1,22}$/.test(rawSymbol)) {
      return res.status(400).json({ success: false, items: [], error: 'Valid stock symbol is required.' });
    }
    const rawMarket = typeof req.query.market === 'string' ? req.query.market.trim().toUpperCase() : '';
    const marketHint: 'NSE' | 'BSE' | 'US' =
      rawMarket === 'US' ? 'US' : rawMarket === 'BSE' ? 'BSE' : 'NSE';
    const rawYear = typeof req.query.year === 'string' ? Number(req.query.year.trim()) : currentYear;
    const year =
      Number.isInteger(rawYear) && rawYear >= currentYear - 3 && rawYear <= currentYear + 1
        ? rawYear
        : currentYear;
    const yearPrefix = `${year}-`;

    const cleanSym = rawSymbol.replace(/\.(NS|BO)$/i, '');
    const masterMatch = marketHint === 'US' ? null : lookupMasterStock(cleanSym, marketHint);
    const ticker =
      marketHint === 'US'
        ? cleanSym
        : rawSymbol.endsWith('.BO') || marketHint === 'BSE'
        ? `${cleanSym}.BO`
        : masterMatch
        ? masterMatch.ticker
        : `${cleanSym}.NS`;
    const displayMarket: 'NSE' | 'US' = marketHint === 'US' ? 'US' : 'NSE';

    const cacheKey = `quarterly_company_v2_${ticker}_${year}`;
    const cached = h.getCached(cacheKey, 20 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      const auth = await h.getYahooAuth().catch(() => null);
      const [quoteMap, summaryMap] = await Promise.all([
        batchFetchYahooQuotes([ticker], auth),
        batchFetchYahooEarningsSummaries([ticker], auth),
      ]);

      const q = quoteMap.get(ticker) || {};
      const s = summaryMap.get(ticker) || {};
      const fin = s.financialData || {};
      const companyName = String(q.longName || q.shortName || masterMatch?.name || cleanSym);
      const price = typeof q.regularMarketPrice === 'number' ? Number(q.regularMarketPrice.toFixed(2)) : null;
      const changePct = typeof q.regularMarketChangePercent === 'number' ? Number(q.regularMarketChangePercent.toFixed(2)) : null;
      const currency = q.currency || (displayMarket === 'US' ? 'USD' : 'INR');
      const currencySymbol = currency === 'INR' ? '₹' : '$';
      const sector = String(q.sector || masterMatch?.segment || (displayMarket === 'US' ? 'US Equities' : 'NSE Equity'));

      const defaultRevG = num(fin.revenueGrowth) !== null ? Number((num(fin.revenueGrowth)! * 100).toFixed(2)) : null;
      const defaultEarnG = num(fin.earningsGrowth) !== null ? Number((num(fin.earningsGrowth)! * 100).toFixed(2)) : null;
      const defaultMargin = num(fin.profitMargins) !== null ? Number((num(fin.profitMargins)! * 100).toFixed(2)) : null;
      const defaultOpMargin = num(fin.operatingMargins) !== null ? Number((num(fin.operatingMargins)! * 100).toFixed(2)) : null;

      const finByDateKey = new Map<string, { revenue: number | null; earnings: number | null; profitMarginPct: number | null }>();
      for (const fc of Array.isArray(s.earnings?.financialsChart?.quarterly) ? s.earnings.financialsChart.quarterly : []) {
        if (!fc?.date) continue;
        const pm = num(fc.profitMargin);
        finByDateKey.set(String(fc.date), {
          revenue: num(fc.revenue),
          earnings: num(fc.earnings),
          profitMarginPct: pm !== null ? Number((pm * 100).toFixed(2)) : null,
        });
      }

      const items: any[] = [];
      const seenMonth = new Set<string>();
      const pushItem = (releaseDate: string, item: any) => {
        if (!releaseDate || !releaseDate.startsWith(yearPrefix)) return;
        const mKey = releaseDate.slice(0, 7);
        if (seenMonth.has(mKey)) return;
        seenMonth.add(mKey);
        items.push({ ...item, releaseMonth: mKey });
      };

      const eqList: any[] = Array.isArray(s.earnings?.earningsChart?.quarterly) ? s.earnings.earningsChart.quarterly : [];
      for (let idx = 0; idx < eqList.length; idx++) {
        const qr = eqList[idx];
        const repIso = toIsoDate(qr?.reportedDate?.fmt || qr?.reportedDate?.raw);
        if (!repIso || !repIso.startsWith(yearPrefix)) continue;

        const epsActual = num(qr?.actual);
        const epsEstimate = num(qr?.estimate);
        const rawSurp = qr?.surprisePct !== undefined && qr?.surprisePct !== null ? Number(qr.surprisePct) : null;
        let epsSurprisePct = rawSurp !== null && Number.isFinite(rawSurp) ? Number(rawSurp.toFixed(2)) : null;
        if (epsSurprisePct === null && epsActual !== null && epsEstimate !== null && Math.abs(epsEstimate) > 1e-6) {
          epsSurprisePct = Number((((epsActual - epsEstimate) / Math.abs(epsEstimate)) * 100).toFixed(2));
        }
        const estimateStatus = computeEstimateStatus(epsSurprisePct, epsActual, epsEstimate);
        const fRow = qr?.date ? finByDateKey.get(String(qr.date)) : undefined;
        const isLatest = idx === eqList.length - 1;
        const profitMarginPct = fRow?.profitMarginPct ?? (isLatest ? defaultMargin : null);
        const revenueGrowthYoYPct = isLatest ? defaultRevG : null;
        const earningsGrowthYoYPct = isLatest ? defaultEarnG : null;
        const status: 'today' | 'announced' | 'upcoming' =
          repIso === todayIso ? 'today' : repIso > todayIso ? 'upcoming' : 'announced';
        const evalRes = evaluateQuarterlyVerdict({
          status,
          revenueGrowthYoYPct,
          earningsGrowthYoYPct,
          epsSurprisePct,
          profitMarginPct,
          changePct,
          resultDate: repIso,
        });
        const qLabel = qr?.periodEndDate?.fmt
          ? formatQuarterLabel(qr.periodEndDate.fmt)
          : String(qr?.date || qr?.fiscalQuarter || '');

        pushItem(repIso, {
          symbol: cleanSym,
          name: companyName,
          market: displayMarket,
          sector,
          resultDate: repIso,
          inSelectedMonth: true,
          isToday: repIso === todayIso,
          status,
          latestQuarterLabel: qLabel,
          fiscalQuarter: qr?.fiscalQuarter ? String(qr.fiscalQuarter) : null,
          reportTime: null,
          purpose: `Quarterly Financial Results (${qLabel})`,
          price,
          changePct,
          currency,
          currencySymbol,
          revenueGrowthYoYPct,
          earningsGrowthYoYPct,
          profitMarginPct,
          operatingMarginPct: isLatest ? defaultOpMargin : null,
          quarterRevenue: fRow?.revenue ?? null,
          quarterProfit: fRow?.earnings ?? null,
          epsActual,
          epsEstimate,
          epsSurprisePct,
          estimateStatus,
          verdict: evalRes.verdict,
          isGoodResult: evalRes.isGoodResult,
          qualityScore: evalRes.qualityScore,
          verdictSummary: evalRes.verdictSummary,
          sourceTag: 'Yahoo Finance Live',
        });
      }

      const nextCalIso =
        toIsoDate(s.calendarEvents?.earnings?.earningsDate?.[0]?.raw || s.calendarEvents?.earnings?.earningsDate?.[0]?.fmt) ||
        toIsoDate(q.earningsTimestamp) ||
        toIsoDate(q.earningsTimestampStart);
      if (nextCalIso && nextCalIso.startsWith(yearPrefix)) {
        const status: 'today' | 'announced' | 'upcoming' =
          nextCalIso === todayIso ? 'today' : nextCalIso > todayIso ? 'upcoming' : 'announced';
        const estEps = num(s.calendarEvents?.earnings?.earningsAverage);
        const evalRes = evaluateQuarterlyVerdict({
          status,
          revenueGrowthYoYPct: defaultRevG,
          earningsGrowthYoYPct: defaultEarnG,
          epsSurprisePct: null,
          profitMarginPct: defaultMargin,
          changePct,
          resultDate: nextCalIso,
        });
        pushItem(nextCalIso, {
          symbol: cleanSym,
          name: companyName,
          market: displayMarket,
          sector,
          resultDate: nextCalIso,
          inSelectedMonth: true,
          isToday: nextCalIso === todayIso,
          status,
          latestQuarterLabel: status === 'upcoming' ? 'Upcoming Quarter' : 'Reported',
          fiscalQuarter: null,
          reportTime: null,
          purpose: 'Scheduled Quarterly Results',
          price,
          changePct,
          currency,
          currencySymbol,
          revenueGrowthYoYPct: defaultRevG,
          earningsGrowthYoYPct: defaultEarnG,
          profitMarginPct: defaultMargin,
          operatingMarginPct: defaultOpMargin,
          quarterRevenue: num(s.calendarEvents?.earnings?.revenueAverage),
          quarterProfit: null,
          epsActual: null,
          epsEstimate: estEps,
          epsSurprisePct: null,
          estimateStatus: 'no-estimate',
          verdict: evalRes.verdict,
          isGoodResult: evalRes.isGoodResult,
          qualityScore: evalRes.qualityScore,
          verdictSummary: evalRes.verdictSummary,
          sourceTag: 'Yahoo Calendar Live',
        });
      }

      if (items.length < 2) {
        const period1 = Math.floor(Date.UTC(year - 1, 8, 1) / 1000);
        const period2 = Math.floor(Date.UTC(year + 1, 1, 1) / 1000);
        const types = 'quarterlyTotalRevenue,quarterlyNetIncome,quarterlyDilutedEPS';
        const tsUrl = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(ticker)}?type=${types}&period1=${period1}&period2=${period2}`;
        const tsJson = await fetch(tsUrl, {
          signal: AbortSignal.timeout(5500),
          headers: auth ? { 'User-Agent': UA, Cookie: auth.cookie } : { 'User-Agent': UA },
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);

        const byDate = new Map<string, { asOfDate: string; revenue: number | null; netProfit: number | null; eps: number | null }>();
        for (const series of tsJson?.timeseries?.result || []) {
          const typeName = series?.meta?.type?.[0];
          if (!typeName || !Array.isArray(series[typeName])) continue;
          for (const pt of series[typeName]) {
            const asOf = pt?.asOfDate;
            const val = num(pt?.reportedValue);
            if (!asOf || val === null) continue;
            const row = byDate.get(asOf) || { asOfDate: asOf, revenue: null, netProfit: null, eps: null };
            if (typeName === 'quarterlyTotalRevenue') row.revenue = val;
            else if (typeName === 'quarterlyNetIncome') row.netProfit = val;
            else if (typeName === 'quarterlyDilutedEPS') row.eps = val;
            byDate.set(asOf, row);
          }
        }
        const tsRows = Array.from(byDate.values()).sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));
        for (const row of tsRows) {
          const [ry, rm] = row.asOfDate.split('-').map(Number);
          if (!ry || !rm) continue;
          const releaseDt = new Date(Date.UTC(ry, rm, 20));
          const estReleaseIso = releaseDt.toISOString().slice(0, 10);
          if (!estReleaseIso.startsWith(yearPrefix)) continue;

          const prevYearRow = tsRows.find((r) => {
            const [py, pm] = r.asOfDate.split('-').map(Number);
            return py === ry - 1 && Math.abs(pm - rm) <= 1;
          });
          const revG =
            row.revenue !== null && prevYearRow?.revenue && Math.abs(prevYearRow.revenue) > 0
              ? Number((((row.revenue - prevYearRow.revenue) / Math.abs(prevYearRow.revenue)) * 100).toFixed(2))
              : null;
          const earnG =
            row.netProfit !== null && prevYearRow?.netProfit && Math.abs(prevYearRow.netProfit) > 0
              ? Number((((row.netProfit - prevYearRow.netProfit) / Math.abs(prevYearRow.netProfit)) * 100).toFixed(2))
              : null;
          const pmPct =
            row.revenue && row.netProfit !== null
              ? Number(((row.netProfit / row.revenue) * 100).toFixed(2))
              : null;
          const evalRes = evaluateQuarterlyVerdict({
            status: 'announced',
            revenueGrowthYoYPct: revG,
            earningsGrowthYoYPct: earnG,
            epsSurprisePct: null,
            profitMarginPct: pmPct,
            changePct,
            resultDate: row.asOfDate,
          });
          const qLabel = formatQuarterLabel(row.asOfDate);
          pushItem(estReleaseIso, {
            symbol: cleanSym,
            name: companyName,
            market: displayMarket,
            sector,
            resultDate: row.asOfDate,
            inSelectedMonth: true,
            isToday: false,
            status: 'announced',
            latestQuarterLabel: `Qtr Ended ${qLabel}`,
            fiscalQuarter: qLabel,
            reportTime: null,
            purpose: `Quarterly Filing (${qLabel})`,
            price,
            changePct,
            currency,
            currencySymbol,
            revenueGrowthYoYPct: revG,
            earningsGrowthYoYPct: earnG,
            profitMarginPct: pmPct,
            operatingMarginPct: null,
            quarterRevenue: row.revenue,
            quarterProfit: row.netProfit,
            epsActual: row.eps,
            epsEstimate: null,
            epsSurprisePct: null,
            estimateStatus: 'no-estimate',
            verdict: evalRes.verdict,
            isGoodResult: evalRes.isGoodResult,
            qualityScore: evalRes.qualityScore,
            verdictSummary: evalRes.verdictSummary,
            sourceTag: 'Yahoo Financials Live',
          });
        }
      }

      items.sort((a, b) => (a.resultDate || '').localeCompare(b.resultDate || ''));
      const out = {
        success: true,
        symbol: cleanSym,
        market: displayMarket,
        name: companyName,
        year,
        items,
      };
      h.setCache(cacheKey, out);
      res.json(out);
    } catch (err: any) {
      res.json({
        success: false,
        symbol: cleanSym,
        market: displayMarket,
        name: cleanSym,
        year,
        items: [],
        error: err?.message || 'Unable to fetch quarterly results for this company.',
      });
    }
  });

  router.get('/quarterly/master-search', (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 10;
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 25 ? rawLimit : 10;
    const rawMkt = typeof req.query.market === 'string' ? req.query.market.trim().toUpperCase() : 'ALL';
    const market: 'ALL' | 'NSE' | 'BSE' = rawMkt === 'NSE' || rawMkt === 'BSE' ? rawMkt : 'ALL';

    const found = searchMasterRegistry(rawQ, { market, limit });
    res.json({
      success: true,
      sourceFile: found.sourceFile,
      totalMasterNse: found.totalMasterNse,
      totalMasterEquities: found.totalMasterEquities,
      results: found.results.map((e) => ({
        symbol: e.symbol,
        displaySymbol: e.symbol,
        longName: e.name,
        market: e.market,
        sector: e.segment,
        price: 0,
        currencySymbol: '₹',
      })),
    });
  });

  router.get('/quarterly/master-registry', (req, res) => {
    const rawMkt = typeof req.query.market === 'string' ? req.query.market.trim().toUpperCase() : 'NSE';
    const market: 'ALL' | 'NSE' | 'BSE' = rawMkt === 'ALL' || rawMkt === 'BSE' ? rawMkt : 'NSE';
    const rawSegment = typeof req.query.segment === 'string' ? req.query.segment.trim().slice(0, 32) : 'ALL';
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 40) : '';
    const rawLetter = typeof req.query.letter === 'string' ? req.query.letter.trim().toUpperCase().slice(0, 1) : '';
    const rawPage = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const rawPageSize = typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : 20;

    const dir = getMasterDirectoryPage({
      market,
      segment: rawSegment || 'ALL',
      q: rawQ,
      letter: /^[A-Z]$/.test(rawLetter) ? rawLetter : '',
      page: Number.isInteger(rawPage) ? rawPage : 1,
      pageSize: Number.isInteger(rawPageSize) ? rawPageSize : 20,
    });

    res.json({
      success: true,
      ...dir,
    });
  });

  router.get('/quarterly/master-batch', async (req, res) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const currentYear = Number(todayIso.slice(0, 4)) || new Date().getUTCFullYear();
    const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols : '';
    const rawYear = typeof req.query.year === 'string' ? Number(req.query.year.trim()) : currentYear;
    const year =
      Number.isInteger(rawYear) && rawYear >= currentYear - 3 && rawYear <= currentYear + 1
        ? rawYear
        : currentYear;

    const requested = Array.from(
      new Set(
        rawSymbols
          .split(',')
          .map((s) => s.trim().toUpperCase().replace(/\.(NS|BO)$/i, ''))
          .filter((s) => /^[A-Z][A-Z0-9&-]{0,19}$/.test(s))
      )
    ).slice(0, 20);

    if (requested.length === 0) {
      return res.status(400).json({ success: false, items: [], error: 'Provide 1 to 20 valid symbols from the master stock file.' });
    }

    const reg = getMasterRegistry();
    const records = requested
      .map((sym) => reg.byNseSymbol.get(sym) || reg.byAnySymbol.get(sym))
      .filter((r): r is NonNullable<typeof r> => !!r);

    if (records.length === 0) {
      return res.status(404).json({ success: false, items: [], error: 'None of the requested symbols were found in the master stock file.' });
    }

    const cacheKey = `quarterly_master_batch_v1_${year}_${records.map((r) => r.ticker).sort().join('_')}`;
    const cached = h.getCached(cacheKey, 20 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      const auth = await h.getYahooAuth().catch(() => null);
      const tickers = records.map((r) => r.ticker);
      const [quoteMap, summaryMap] = await Promise.all([
        batchFetchYahooQuotes(tickers, auth),
        batchFetchYahooEarningsSummaries(tickers, auth),
      ]);

      const items = records.map((rec) => {
        const q = quoteMap.get(rec.ticker) || {};
        const s = summaryMap.get(rec.ticker) || {};
        const fin = s.financialData || {};
        const eqList: any[] = Array.isArray(s.earnings?.earningsChart?.quarterly) ? s.earnings.earningsChart.quarterly : [];
        const latestEq = eqList.length > 0 ? eqList[eqList.length - 1] : null;
        const historyArr: any[] = Array.isArray(s.earningsHistory?.history) ? s.earningsHistory.history : [];
        const latestHist = historyArr.length > 0 ? historyArr[historyArr.length - 1] : null;
        const finChartList: any[] = Array.isArray(s.earnings?.financialsChart?.quarterly) ? s.earnings.financialsChart.quarterly : [];
        const latestFinChart = finChartList.length > 0 ? finChartList[finChartList.length - 1] : null;

        const reportedIso = toIsoDate(latestEq?.reportedDate?.fmt || latestEq?.reportedDate?.raw);
        const calIso =
          toIsoDate(s.calendarEvents?.earnings?.earningsDate?.[0]?.raw || s.calendarEvents?.earnings?.earningsDate?.[0]?.fmt) ||
          toIsoDate(q.earningsTimestamp) ||
          toIsoDate(q.earningsTimestampStart);
        const resultDate = reportedIso || calIso || null;

        const epsActual =
          num(latestEq?.actual) ??
          num(latestHist?.epsActual) ??
          (typeof q.epsTrailingTwelveMonths === 'number' ? Number(q.epsTrailingTwelveMonths.toFixed(2)) : null);
        const epsEstimate = num(latestEq?.estimate) ?? num(latestHist?.epsEstimate);
        let epsSurprisePct =
          latestEq?.surprisePct !== undefined && latestEq?.surprisePct !== null && Number.isFinite(Number(latestEq.surprisePct))
            ? Number(Number(latestEq.surprisePct).toFixed(2))
            : num(latestHist?.surprisePercent) !== null
            ? Number((num(latestHist?.surprisePercent)! * 100).toFixed(2))
            : null;
        if (epsSurprisePct === null && epsActual !== null && epsEstimate !== null && Math.abs(epsEstimate) > 1e-6) {
          epsSurprisePct = Number((((epsActual - epsEstimate) / Math.abs(epsEstimate)) * 100).toFixed(2));
        }

        const estimateStatus = computeEstimateStatus(epsSurprisePct, epsActual, epsEstimate);
        const revenueGrowthYoYPct = num(fin.revenueGrowth) !== null ? Number((num(fin.revenueGrowth)! * 100).toFixed(2)) : null;
        const earningsGrowthYoYPct = num(fin.earningsGrowth) !== null ? Number((num(fin.earningsGrowth)! * 100).toFixed(2)) : null;
        const profitMarginPct = num(fin.profitMargins) !== null ? Number((num(fin.profitMargins)! * 100).toFixed(2)) : null;
        const operatingMarginPct = num(fin.operatingMargins) !== null ? Number((num(fin.operatingMargins)! * 100).toFixed(2)) : null;
        const price = typeof q.regularMarketPrice === 'number' ? Number(q.regularMarketPrice.toFixed(2)) : null;
        const changePct = typeof q.regularMarketChangePercent === 'number' ? Number(q.regularMarketChangePercent.toFixed(2)) : null;

        let status: 'today' | 'announced' | 'upcoming' = 'announced';
        if (resultDate) {
          if (resultDate === todayIso) status = 'today';
          else if (resultDate > todayIso) status = 'upcoming';
        }

        const evalRes = evaluateQuarterlyVerdict({
          status,
          revenueGrowthYoYPct,
          earningsGrowthYoYPct,
          epsSurprisePct,
          profitMarginPct,
          changePct,
          resultDate,
        });

        const latestQuarterLabel =
          latestEq?.periodEndDate?.fmt
            ? formatQuarterLabel(latestEq.periodEndDate.fmt)
            : latestHist?.quarter?.fmt
            ? formatQuarterLabel(latestHist.quarter.fmt)
            : latestFinChart?.date
            ? String(latestFinChart.date)
            : null;

        return {
          symbol: rec.symbol,
          name: String(q.longName || q.shortName || rec.name),
          market: 'NSE' as const,
          sector: String(q.sector || rec.segment),
          resultDate,
          inSelectedMonth: !!(resultDate && resultDate.startsWith(todayIso.slice(0, 7))),
          isToday: resultDate === todayIso,
          status,
          latestQuarterLabel,
          reportTime: null,
          purpose: 'Quarterly Financial Results (Master JSON)',
          price,
          changePct,
          currency: 'INR',
          currencySymbol: '₹',
          revenueGrowthYoYPct,
          earningsGrowthYoYPct,
          profitMarginPct,
          operatingMarginPct,
          quarterRevenue: num(latestFinChart?.revenue),
          quarterProfit: num(latestFinChart?.earnings),
          epsActual,
          epsEstimate,
          epsSurprisePct,
          estimateStatus,
          verdict: evalRes.verdict,
          isGoodResult: evalRes.isGoodResult,
          qualityScore: evalRes.qualityScore,
          verdictSummary: evalRes.verdictSummary,
          sourceTag: 'Master JSON + Yahoo Live',
        };
      });

      const out = {
        success: true,
        sourceFile: reg.sourceFile,
        loadedFromDisk: reg.loadedFromDisk,
        count: items.length,
        items,
      };
      h.setCache(cacheKey, out);
      res.json(out);
    } catch (err: any) {
      res.json({
        success: false,
        sourceFile: reg.sourceFile,
        loadedFromDisk: reg.loadedFromDisk,
        count: 0,
        items: [],
        error: err?.message || 'Unable to load batch quarterly results from master stock file.',
      });
    }
  });

  router.get('/stock/news/:symbol', async (req, res) => {
    const raw = req.params.symbol;
    const marketHint = (req.query.market as string) || '';
    const companyName = ((req.query.name as string) || '').trim();
    const rawLang = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : 'en';
    const langOpt = getLanguageOption(rawLang);
    const rawSector = typeof req.query.sector === 'string' ? req.query.sector.trim().toLowerCase() : 'all';
    const VALID_SECTORS = new Set(['all', 'markets', 'tech', 'global', 'commodities', 'banking', 'energy']);
    const sector = VALID_SECTORS.has(rawSector) ? rawSector : 'all';

    if (!raw) return res.status(400).json({ success: false, error: 'Symbol required' });

    const ticker = h.resolveInitialTicker(raw, marketHint);
    const cleanSym = raw.toUpperCase().replace(/\.(NS|BO)$/i, '').replace(/^\^/, '').trim();
    const isIndia = marketHint === 'NSE' || marketHint === 'BSE' || marketHint === 'INDEX' || ticker.endsWith('.NS') || ticker.endsWith('.BO') || ticker.startsWith('^');

    const key = `news_v4_${sector}_${isIndia ? 'in' : 'us'}_${sector === 'all' ? `${ticker.toLowerCase()}_${companyName.toLowerCase().slice(0, 24)}` : 'sector'}_${langOpt.code}`;
    const cached = h.getCached(key, 10 * 60 * 1000);
    if (cached) return res.json(cached);

    const SECTOR_QUERIES: Record<string, { yahoo: string; google: string }> = {
      markets: {
        yahoo: isIndia ? 'Nifty Sensex India stock market' : 'S&P 500 Nasdaq Wall Street market',
        google: isIndia
          ? 'Indian stock market Nifty Sensex equity markets news'
          : 'US stock market S&P 500 Nasdaq Wall Street news',
      },
      tech: {
        yahoo: isIndia ? 'India IT tech AI stocks TCS Infosys' : 'technology AI semiconductor stocks',
        google: isIndia
          ? 'India IT technology AI software semiconductor stocks news'
          : 'technology AI semiconductor cloud software stocks news',
      },
      global: {
        yahoo: 'global stock markets Federal Reserve economy',
        google: 'global financial markets central banks Fed macro economy news',
      },
      commodities: {
        yahoo: 'gold silver crude oil commodities futures',
        google: isIndia
          ? 'MCX gold silver crude oil metals commodities price news'
          : 'gold silver crude oil copper commodities market news',
      },
      banking: {
        yahoo: isIndia ? 'India banking RBI HDFC ICICI bank stocks' : 'US banking Federal Reserve bank stocks',
        google: isIndia
          ? 'India banking RBI NBFC financial services bank stocks news'
          : 'banking financial services Fed interest rates bank stocks news',
      },
      energy: {
        yahoo: isIndia ? 'India oil gas renewable power energy stocks' : 'oil gas renewable energy stocks',
        google: isIndia
          ? 'India oil gas solar renewable power energy stocks news'
          : 'oil gas renewable energy power utility stocks news',
      },
    };

    const searchPhrase =
      sector !== 'all' && SECTOR_QUERIES[sector]
        ? SECTOR_QUERIES[sector].google
        : companyName && companyName.toUpperCase() !== cleanSym
          ? `${companyName} ${isIndia ? 'share price news' : 'stock news'}`
          : `${cleanSym} ${isIndia ? 'NSE stock news' : 'stock news'}`;

    const inferSector = (title: string): string => {
      if (sector !== 'all') return sector;
      const lower = title.toLowerCase();
      if (/(gold|silver|crude|oil|brent|wti|copper|mcx|bullion|commodity|commodities|metal|steel|zinc|aluminium|aluminum|natural gas|wheat|cotton)/.test(lower)) {
        return 'commodities';
      }
      if (/(ai\b|artificial intelligence|software|semiconductor|chip|cloud|tech|it sector|saas|cyber|data center|nvidia|apple|microsoft|google|meta|infosys|tcs|wipro|hcl)/.test(lower)) {
        return 'tech';
      }
      if (/(rbi|bank|banking|nbfc|credit|lending|loan|hdfc|icici|sbi|kotak|axis bank|fintech|deposit|net interest|npa|jpmorgan|goldman)/.test(lower)) {
        return 'banking';
      }
      if (/(renewable|solar|wind|ev\b|electric vehicle|power|grid|refinery|petrochemical|biogas|hydrogen|ongc|ntpc|coal|energy|fuel|opec)/.test(lower)) {
        return 'energy';
      }
      if (/(fed\b|federal reserve|wall street|nasdaq|dow jones|s&p 500|europe|china|japan|nikkei|ftse|global|tariff|geopolit|imf|world bank|forex|dollar|us treasury|ecb)/.test(lower)) {
        return 'global';
      }
      return 'markets';
    };

    type RawNewsItem = {
      title: string;
      publisher: string;
      link: string;
      time: number | null;
      language: string;
      isRegionalSource?: boolean;
      sector?: string;
    };

    const yahooSearch = (qStr: string) =>
      fetch(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(qStr)}&quotesCount=0&newsCount=12`, {
        signal: AbortSignal.timeout(5500),
        headers: { 'User-Agent': UA },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) =>
          (j?.news || []).map((n: any): RawNewsItem => {
            const title = String(n.title || '').trim();
            return {
              title,
              publisher: String(n.publisher || 'Yahoo Finance').trim(),
              link: String(n.link || '').trim(),
              time: typeof n.providerPublishTime === 'number' ? n.providerPublishTime * 1000 : null,
              language: 'en',
              isRegionalSource: false,
              sector: inferSector(title),
            };
          })
        )
        .catch(() => [] as RawNewsItem[]);

    const fetchGoogleRss = (hl: string, gl: string, ceid: string, langCode: string, isRegional: boolean) => {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(searchPhrase)}&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(ceid)}`;
      return fetch(rssUrl, {
        signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' },
      })
        .then((r) => (r.ok ? r.text() : ''))
        .then((xml) =>
          xml
            ? parseGoogleNewsRss(xml).map((item): RawNewsItem => ({
                ...item,
                language: langCode,
                isRegionalSource: isRegional,
                sector: inferSector(item.title),
              }))
            : []
        )
        .catch(() => [] as RawNewsItem[]);
    };

    const enHl = sector === 'global' ? 'en-US' : isIndia ? 'en-IN' : 'en-US';
    const enGl = sector === 'global' ? 'US' : isIndia ? 'IN' : 'US';
    const enCeid = sector === 'global' ? 'US:en' : isIndia ? 'IN:en' : 'US:en';

    try {
      const yahooPrimaryQuery = sector !== 'all' && SECTOR_QUERIES[sector] ? SECTOR_QUERIES[sector].yahoo : ticker;
      const yahooSecondaryQuery =
        sector === 'all' && companyName && companyName.toUpperCase() !== cleanSym ? companyName : '';

      const [yahooTickerNews, yahooNameNews, englishGoogleNews, regionalGoogleNews] = await Promise.all([
        yahooSearch(yahooPrimaryQuery),
        yahooSecondaryQuery ? yahooSearch(yahooSecondaryQuery) : Promise.resolve([] as RawNewsItem[]),
        fetchGoogleRss(enHl, enGl, enCeid, 'en', false),
        langOpt.code !== 'en'
          ? fetchGoogleRss(
              langOpt.googleNews.hl,
              langOpt.googleNews.gl,
              langOpt.googleNews.ceid,
              langOpt.code,
              true
            )
          : Promise.resolve([] as RawNewsItem[]),
      ]);

      const combined = [...regionalGoogleNews, ...yahooTickerNews, ...yahooNameNews, ...englishGoogleNews];
      const seen = new Set<string>();
      const deduped: RawNewsItem[] = [];

      for (const item of combined) {
        if (!item.title || !item.link) continue;
        const normKey = item.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 64);
        if (!normKey || seen.has(normKey)) continue;
        seen.add(normKey);
        deduped.push(item);
      }

      let finalItems: RawNewsItem[];
      if (langOpt.code !== 'en' && regionalGoogleNews.length > 0) {
        const regionalItems = deduped
          .filter((item) => item.isRegionalSource)
          .sort((a, b) => (b.time || 0) - (a.time || 0))
          .slice(0, 10);
        const globalItems = deduped
          .filter((item) => !item.isRegionalSource)
          .sort((a, b) => (b.time || 0) - (a.time || 0))
          .slice(0, Math.max(8, 18 - regionalItems.length));
        finalItems = [...regionalItems, ...globalItems].slice(0, 18);
      } else {
        deduped.sort((a, b) => (b.time || 0) - (a.time || 0));
        finalItems = deduped.slice(0, 18);
      }

      const usedYahoo = yahooTickerNews.length > 0 || yahooNameNews.length > 0;
      const usedGoogle = englishGoogleNews.length > 0 || regionalGoogleNews.length > 0;
      const regionalCount = finalItems.filter((item) => item.isRegionalSource).length;
      const source =
        regionalCount > 0 && usedYahoo
          ? `Regional ${langOpt.name} News & Yahoo Finance`
          : regionalCount > 0
          ? `Regional ${langOpt.name} News`
          : usedYahoo && usedGoogle
          ? 'Yahoo Finance & Google News'
          : usedGoogle
          ? 'Google Finance News'
          : 'Yahoo Finance';

      const out = {
        success: true,
        source,
        language: langOpt.code,
        sector,
        regionalCount,
        items: finalItems,
      };
      h.setCache(key, out);
      res.json(out);
    } catch (err: any) {
      res.json({ success: false, items: [], error: err?.message || 'News is currently unavailable' });
    }
  });

  router.post('/portfolio/news', async (req, res) => {
    try {
      const rawHoldings = Array.isArray(req.body?.holdings) ? req.body.holdings : [];
      const force = Boolean(req.body?.force);
      const limitPerStock = Math.max(3, Math.min(12, Number(req.body?.limitPerStock) || 8));

      type HoldingReq = {
        symbol: string;
        market: string;
        companyName: string;
        sourceTag: 'holding' | 'watchlist';
      };

      const seenReq = new Set<string>();
      const normalizedHoldings: HoldingReq[] = [];

      for (const entry of rawHoldings) {
        if (!entry || typeof entry !== 'object') continue;
        const rawSym = String((entry as any).symbol || '').trim().toUpperCase();
        const cleanSym = rawSym.replace(/\.(NS|BO)$/i, '').replace(/[^A-Z0-9&^.\-]/g, '').slice(0, 24);
        if (!cleanSym || seenReq.has(cleanSym)) continue;
        seenReq.add(cleanSym);

        const rawMarket = String((entry as any).market || 'NSE').trim().toUpperCase();
        const market = ['NSE', 'BSE', 'US', 'INDEX'].includes(rawMarket) ? rawMarket : 'NSE';
        const companyName = String((entry as any).companyName || '').trim().slice(0, 80);
        const sourceTag = (entry as any).sourceTag === 'watchlist' ? 'watchlist' : 'holding';

        normalizedHoldings.push({ symbol: cleanSym, market, companyName, sourceTag });
        if (normalizedHoldings.length >= 25) break;
      }

      if (normalizedHoldings.length === 0) {
        return res.json({
          success: true,
          fetchedAt: new Date().toISOString(),
          source: 'Yahoo Finance & Google News',
          totalHoldings: 0,
          countsBySymbol: {},
          items: [],
        });
      }

      type SymNewsItem = {
        title: string;
        publisher: string;
        link: string;
        time: number | null;
        primarySymbol: string;
        market: string;
      };

      const fetchForHolding = async (item: HoldingReq): Promise<SymNewsItem[]> => {
        const ticker = h.resolveInitialTicker(item.symbol, item.market);
        const isIndia =
          item.market === 'NSE' ||
          item.market === 'BSE' ||
          item.market === 'INDEX' ||
          ticker.endsWith('.NS') ||
          ticker.endsWith('.BO') ||
          ticker.startsWith('^');

        const symCacheKey = `portfolio_sym_news_v1_${item.market}_${item.symbol}_${item.companyName.toLowerCase().slice(0, 20)}`;
        if (!force) {
          const hit = h.getCached(symCacheKey, 10 * 60 * 1000) as SymNewsItem[] | null;
          if (hit) return hit;
        }

        const googleQuery =
          item.companyName && item.companyName.toUpperCase() !== item.symbol
            ? `${item.companyName} ${isIndia ? 'share price OR stock news' : 'stock news'}`
            : `${item.symbol} ${isIndia ? 'NSE share price OR stock news' : 'stock news'}`;

        const yahooPromise = fetch(
          `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(ticker)}&quotesCount=0&newsCount=${limitPerStock}`,
          {
            signal: AbortSignal.timeout(5000),
            headers: { 'User-Agent': UA },
          }
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((j) =>
            (j?.news || []).map((n: any): SymNewsItem => ({
              title: String(n.title || '').trim(),
              publisher: String(n.publisher || 'Yahoo Finance').trim(),
              link: String(n.link || '').trim(),
              time: typeof n.providerPublishTime === 'number' ? n.providerPublishTime * 1000 : null,
              primarySymbol: item.symbol,
              market: item.market,
            }))
          )
          .catch(() => [] as SymNewsItem[]);

        const hl = isIndia ? 'en-IN' : 'en-US';
        const gl = isIndia ? 'IN' : 'US';
        const ceid = isIndia ? 'IN:en' : 'US:en';
        const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(googleQuery)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;

        const googlePromise = fetch(rssUrl, {
          signal: AbortSignal.timeout(5500),
          headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' },
        })
          .then((r) => (r.ok ? r.text() : ''))
          .then((xml) =>
            xml
              ? parseGoogleNewsRss(xml)
                  .slice(0, limitPerStock)
                  .map((n): SymNewsItem => ({
                    title: n.title,
                    publisher: n.publisher,
                    link: n.link,
                    time: n.time,
                    primarySymbol: item.symbol,
                    market: item.market,
                  }))
              : []
          )
          .catch(() => [] as SymNewsItem[]);

        const [yNews, gNews] = await Promise.all([yahooPromise, googlePromise]);
        const merged = [...yNews, ...gNews].filter((n) => n.title && n.link);
        const seenLocal = new Set<string>();
        const localDeduped: SymNewsItem[] = [];
        for (const n of merged) {
          const nk = n.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 64);
          if (!nk || seenLocal.has(nk)) continue;
          seenLocal.add(nk);
          localDeduped.push(n);
        }
        localDeduped.sort((a, b) => (b.time || 0) - (a.time || 0));
        const sliced = localDeduped.slice(0, limitPerStock);
        if (sliced.length > 0) {
          h.setCache(symCacheKey, sliced);
        }
        return sliced;
      };

      // Bounded concurrency pool (6 parallel holding fetches)
      const allBatches: SymNewsItem[][] = [];
      const concurrency = 6;
      for (let i = 0; i < normalizedHoldings.length; i += concurrency) {
        const chunk = normalizedHoldings.slice(i, i + concurrency);
        const resChunk = await Promise.all(chunk.map(fetchForHolding));
        allBatches.push(...resChunk);
      }

      const holdingBySym = new Map(normalizedHoldings.map((x) => [x.symbol, x]));

      interface AggregatedPortfolioNewsItem {
        id: string;
        title: string;
        publisher: string;
        link: string;
        time: number | null;
        primarySymbol: string;
        primaryMarket: string;
        matchedSymbols: Array<{ symbol: string; market: string; sourceTag: 'holding' | 'watchlist' }>;
      }

      const dedupeMap = new Map<string, AggregatedPortfolioNewsItem>();

      for (const batch of allBatches) {
        for (const n of batch) {
          const normKey = n.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 64);
          if (!normKey) continue;
          const meta = holdingBySym.get(n.primarySymbol);
          const tagObj = {
            symbol: n.primarySymbol,
            market: n.market,
            sourceTag: meta?.sourceTag || ('holding' as const),
          };
          const existing = dedupeMap.get(normKey);
          if (existing) {
            if (!existing.matchedSymbols.some((m) => m.symbol === n.primarySymbol)) {
              existing.matchedSymbols.push(tagObj);
            }
            if ((n.time || 0) > (existing.time || 0)) {
              existing.time = n.time;
            }
          } else {
            dedupeMap.set(normKey, {
              id: `${normKey.slice(0, 28)}_${n.primarySymbol}`,
              title: n.title,
              publisher: n.publisher,
              link: n.link,
              time: n.time,
              primarySymbol: n.primarySymbol,
              primaryMarket: n.market,
              matchedSymbols: [tagObj],
            });
          }
        }
      }

      // Cross-tag headlines mentioning another holding's exact ticker word (>= 3 chars)
      const items = Array.from(dedupeMap.values());
      for (const story of items) {
        const upperTitle = ` ${story.title.toUpperCase()} `;
        for (const hold of normalizedHoldings) {
          if (hold.symbol.length < 3) continue;
          if (story.matchedSymbols.some((m) => m.symbol === hold.symbol)) continue;
          const regex = new RegExp(`[^A-Z0-9]${hold.symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^A-Z0-9]`);
          if (regex.test(upperTitle)) {
            story.matchedSymbols.push({
              symbol: hold.symbol,
              market: hold.market,
              sourceTag: hold.sourceTag,
            });
          }
        }
      }

      items.sort((a, b) => (b.time || 0) - (a.time || 0));
      const finalItems = items.slice(0, 80);

      const countsBySymbol: Record<string, number> = {};
      for (const hold of normalizedHoldings) countsBySymbol[hold.symbol] = 0;
      for (const story of finalItems) {
        for (const m of story.matchedSymbols) {
          countsBySymbol[m.symbol] = (countsBySymbol[m.symbol] || 0) + 1;
        }
      }

      return res.json({
        success: true,
        fetchedAt: new Date().toISOString(),
        source: 'Yahoo Finance & Google News',
        totalHoldings: normalizedHoldings.length,
        countsBySymbol,
        items: finalItems,
      });
    } catch (err: any) {
      return res.status(502).json({
        success: false,
        fetchedAt: new Date().toISOString(),
        totalHoldings: 0,
        countsBySymbol: {},
        items: [],
        error: err?.message || 'Unable to load portfolio news right now.',
      });
    }
  });
}
