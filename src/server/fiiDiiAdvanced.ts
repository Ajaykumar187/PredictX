import type { Router } from 'express';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface CacheHelpers {
  getCached: (key: string, ttlMs?: number) => any;
  setCache: (key: string, data: any) => void;
}

export interface DailyFlowRecord {
  date: string;
  label: string; 
  fullDate: string; 
  fiiBuy: number;
  fiiSell: number;
  fiiCashNet: number;
  diiBuy: number;
  diiSell: number;
  diiCashNet: number;
  combinedCashNet: number;
  fiiIdxFut: number;
  fiiIdxFutBuy: number;
  fiiIdxFutSell: number;
  fiiIdxOpt: number;
  fiiIdxOptBuy: number;
  fiiIdxOptSell: number;
  fiiStkFut: number;
  fiiStkOpt: number;
  fiiTotalFnoNet: number;
  niftyClose: number | null;
  niftyChange: number | null;
  niftyChangePct: number | null;
  sensexClose: number | null;
  sensexChangePct: number | null;
}

export interface ParticipantOiRow {
  clientType: 'FII' | 'DII' | 'Pro' | 'Client' | 'TOTAL';
  futureIndexLong: number;
  futureIndexShort: number;
  futureIndexNet: number;
  futureIndexLongPct: number;
  futureStockLong: number;
  futureStockShort: number;
  futureStockNet: number;
  futureStockLongPct: number;
  optionIndexCallLong: number;
  optionIndexCallShort: number;
  optionIndexCallNet: number;
  optionIndexPutLong: number;
  optionIndexPutShort: number;
  optionIndexPutNet: number;
  optionStockCallLong: number;
  optionStockCallShort: number;
  optionStockCallNet: number;
  optionStockPutLong: number;
  optionStockPutShort: number;
  optionStockPutNet: number;
  totalLong: number;
  totalShort: number;
  totalNet: number;
  // Day-over-day change vs prior trading day
  changeFutureIndexNet: number | null;
  changeFutureIndexLong: number | null;
  changeFutureIndexShort: number | null;
  changeFutureStockNet: number | null;
  changeOptionIndexCallNet: number | null;
  changeOptionIndexPutNet: number | null;
  changeTotalNet: number | null;
}

export interface ParticipantOiHistoryPoint {
  date: string; // YYYY-MM-DD
  label: string; // DD MMM
  fiiIdxFutLong: number;
  fiiIdxFutShort: number;
  fiiIdxFutNet: number;
  fiiIdxFutLongPct: number;
  clientIdxFutNet: number;
  proIdxFutNet: number;
  diiIdxFutNet: number;
  fiiIdxCallNet: number;
  fiiIdxPutNet: number;
}

export interface ParticipantVolumeRow {
  clientType: 'FII' | 'DII' | 'Pro' | 'Client';
  futureIndexVol: number;
  futureStockVol: number;
  optionIndexVol: number;
  optionStockVol: number;
  totalVol: number;
  sharePct: number;
  optionIndexSharePct: number;
}

export interface FpiSectorFlow {
  sector: string;
  latestDate: string;
  latestValue: number;
  cumulativeValue: number;
  periods: Array<{ fdate: string; value: number }>;
}

export interface MarketLargeDeal {
  date: string;
  dealType: 'BULK' | 'BLOCK';
  symbol: string;
  securityName: string;
  clientName: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  valueCr: number;
  isInstitutional: boolean;
}

function parseIndianNum(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.replace(/,/g, '').replace(/%/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '--') return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseOptionalNum(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/,/g, '').replace(/%/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '--') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

async function fetchMoneycontrolNextData(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(7000),
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) return null;
    const json = JSON.parse(match[1]);
    return json?.props?.pageProps || null;
  } catch {
    return null;
  }
}

function parseCsvLine(line: string): string[] {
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
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

interface RawParticipantDay {
  date: string; // YYYY-MM-DD
  label: string; // DD MMM
  asOfText: string;
  rows: Record<'FII' | 'DII' | 'Pro' | 'Client' | 'TOTAL', Omit<ParticipantOiRow,
    'changeFutureIndexNet' | 'changeFutureIndexLong' | 'changeFutureIndexShort' |
    'changeFutureStockNet' | 'changeOptionIndexCallNet' | 'changeOptionIndexPutNet' | 'changeTotalNet'
  >>;
}

function parseParticipantOiCsv(csv: string, isoDate: string, label: string): RawParticipantDay | null {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 5) return null;

  const titleLine = lines[0].replace(/"/g, '').trim();
  const asOfMatch = titleLine.match(/as on\s+([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
  const asOfText = asOfMatch ? asOfMatch[1] : label;

  const parsedRows: Partial<RawParticipantDay['rows']> = {};

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const typeRaw = (cols[0] || '').trim();
    if (!['Client', 'DII', 'FII', 'Pro', 'TOTAL'].includes(typeRaw)) continue;
    const clientType = typeRaw as 'FII' | 'DII' | 'Pro' | 'Client' | 'TOTAL';

    const futureIndexLong = parseIndianNum(cols[1]);
    const futureIndexShort = parseIndianNum(cols[2]);
    const futureStockLong = parseIndianNum(cols[3]);
    const futureStockShort = parseIndianNum(cols[4]);
    const optionIndexCallLong = parseIndianNum(cols[5]);
    const optionIndexPutLong = parseIndianNum(cols[6]);
    const optionIndexCallShort = parseIndianNum(cols[7]);
    const optionIndexPutShort = parseIndianNum(cols[8]);
    const optionStockCallLong = parseIndianNum(cols[9]);
    const optionStockPutLong = parseIndianNum(cols[10]);
    const optionStockCallShort = parseIndianNum(cols[11]);
    const optionStockPutShort = parseIndianNum(cols[12]);
    const totalLong = parseIndianNum(cols[13]);
    const totalShort = parseIndianNum(cols[14]);

    const futIdxTotal = futureIndexLong + futureIndexShort;
    const futStkTotal = futureStockLong + futureStockShort;

    parsedRows[clientType] = {
      clientType,
      futureIndexLong,
      futureIndexShort,
      futureIndexNet: futureIndexLong - futureIndexShort,
      futureIndexLongPct: futIdxTotal > 0 ? Number(((futureIndexLong / futIdxTotal) * 100).toFixed(2)) : 50,
      futureStockLong,
      futureStockShort,
      futureStockNet: futureStockLong - futureStockShort,
      futureStockLongPct: futStkTotal > 0 ? Number(((futureStockLong / futStkTotal) * 100).toFixed(2)) : 50,
      optionIndexCallLong,
      optionIndexCallShort,
      optionIndexCallNet: optionIndexCallLong - optionIndexCallShort,
      optionIndexPutLong,
      optionIndexPutShort,
      optionIndexPutNet: optionIndexPutLong - optionIndexPutShort,
      optionStockCallLong,
      optionStockCallShort,
      optionStockCallNet: optionStockCallLong - optionStockCallShort,
      optionStockPutLong,
      optionStockPutShort,
      optionStockPutNet: optionStockPutLong - optionStockPutShort,
      totalLong,
      totalShort,
      totalNet: totalLong - totalShort,
    };
  }

  if (!parsedRows.FII || !parsedRows.DII || !parsedRows.Client || !parsedRows.Pro) {
    return null;
  }

  return {
    date: isoDate,
    label,
    asOfText,
    rows: parsedRows as RawParticipantDay['rows'],
  };
}

function recentWeekdays(count: number): Array<{ ddmmyyyy: string; iso: string; label: string }> {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const out: Array<{ ddmmyyyy: string; iso: string; label: string }> = [];
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  let cursor = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()));

  for (let i = 0; i < 24 && out.length < count; i++) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const dd = String(cursor.getUTCDate()).padStart(2, '0');
      const mm = String(cursor.getUTCMonth() + 1).padStart(2, '0');
      const yyyy = cursor.getUTCFullYear();
      out.push({
        ddmmyyyy: `${dd}${mm}${yyyy}`,
        iso: `${yyyy}-${mm}-${dd}`,
        label: `${dd} ${MONTHS[cursor.getUTCMonth()]}`,
      });
    }
    cursor = new Date(cursor.getTime() - 86400 * 1000);
  }
  return out;
}

async function fetchNseParticipantOiHistory(): Promise<RawParticipantDay[]> {
  const candidates = recentWeekdays(14);
  const results = await Promise.all(
    candidates.map(async (c) => {
      try {
        const url = `https://nsearchives.nseindia.com/content/nsccl/fao_participant_oi_${c.ddmmyyyy}.csv`;
        const res = await fetch(url, {
          signal: AbortSignal.timeout(4500),
          headers: { 'User-Agent': UA, Accept: 'text/csv,text/plain' },
        });
        if (!res.ok) return null;
        const txt = await res.text();
        return parseParticipantOiCsv(txt, c.iso, c.label);
      } catch {
        return null;
      }
    })
  );
  return results.filter((x): x is RawParticipantDay => x !== null).sort((a, b) => b.date.localeCompare(a.date));
}

async function fetchNseParticipantVolume(ddmmyyyyHint?: string): Promise<{
  date: string;
  rows: ParticipantVolumeRow[];
} | null> {
  const candidates = ddmmyyyyHint
    ? [ddmmyyyyHint, ...recentWeekdays(5).map((c) => c.ddmmyyyy)]
    : recentWeekdays(5).map((c) => c.ddmmyyyy);
  const unique = Array.from(new Set(candidates));

  for (const ddmmyyyy of unique) {
    try {
      const url = `https://nsearchives.nseindia.com/content/nsccl/fao_participant_vol_${ddmmyyyy}.csv`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4000),
        headers: { 'User-Agent': UA, Accept: 'text/csv,text/plain' },
      });
      if (!res.ok) continue;
      const csv = await res.text();
      const lines = csv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 5) continue;

      const titleMatch = lines[0].replace(/"/g, '').match(/as on\s+([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
      const dateStr = titleMatch ? titleMatch[1] : `${ddmmyyyy.slice(0, 2)}-${ddmmyyyy.slice(2, 4)}-${ddmmyyyy.slice(4)}`;

      const raw: Array<Omit<ParticipantVolumeRow, 'sharePct' | 'optionIndexSharePct'>> = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const t = (cols[0] || '').trim();
        if (!['FII', 'DII', 'Pro', 'Client'].includes(t)) continue;
        const futureIndexVol = parseIndianNum(cols[1]) + parseIndianNum(cols[2]);
        const futureStockVol = parseIndianNum(cols[3]) + parseIndianNum(cols[4]);
        const optionIndexVol =
          parseIndianNum(cols[5]) + parseIndianNum(cols[6]) + parseIndianNum(cols[7]) + parseIndianNum(cols[8]);
        const optionStockVol =
          parseIndianNum(cols[9]) + parseIndianNum(cols[10]) + parseIndianNum(cols[11]) + parseIndianNum(cols[12]);
        const totalVol = parseIndianNum(cols[13]) + parseIndianNum(cols[14]);
        raw.push({
          clientType: t as 'FII' | 'DII' | 'Pro' | 'Client',
          futureIndexVol,
          futureStockVol,
          optionIndexVol,
          optionStockVol,
          totalVol,
        });
      }
      if (raw.length === 0) continue;

      const sumTotal = Math.max(1, raw.reduce((s, r) => s + r.totalVol, 0));
      const sumOptIdx = Math.max(1, raw.reduce((s, r) => s + r.optionIndexVol, 0));

      const order: Record<string, number> = { FII: 0, DII: 1, Pro: 2, Client: 3 };
      const rows: ParticipantVolumeRow[] = raw
        .map((r) => ({
          ...r,
          sharePct: Number(((r.totalVol / sumTotal) * 100).toFixed(2)),
          optionIndexSharePct: Number(((r.optionIndexVol / sumOptIdx) * 100).toFixed(2)),
        }))
        .sort((a, b) => (order[a.clientType] ?? 9) - (order[b.clientType] ?? 9));

      return { date: dateStr, rows };
    } catch {
      continue;
    }
  }
  return null;
}

const INSTITUTIONAL_REGEX =
  /(MUTUAL FUND|MF\b|INSURANCE|LIFE\b|ASSET MANAGEMENT|AMC\b|INVESTMENT AUTHORITY|SOVEREIGN|PENSION|CAPITAL PARTNERS|GOLDMAN|MORGAN STANLEY|BOFA|CITIGROUP|SOCIETE GENERALE|BNP PARIBAS|JP MORGAN|JPMORGAN|VANGUARD|BLACKROCK|FIDELITY|NOMURA|CLSA|UBS|BARCLAYS|HSBC|CREDIT SUISSE|MERRILL|MACQUARIE|TEMASEK|GIC\b|ADIA|ABU DHABI|NORGES|COPTHALL|ELARA|KOTAK|HDFC|SBI\b|ICICI|NIPPON|AXIS\b|ADITYA BIRLA|MIRAE|MOTILAL|QUANT\b|DSP\b|UTI\b|FRANKLIN|INVESCO|EDELWEISS|IIFL|NUVAMA|360 ONE|WHITE OAK|MALABAR|SMALLCAP WORLD|PLUTUS|FUND\b|FPI\b|FII\b|VENTURES|BANK\b)/i;

async function fetchNseDeals(kind: 'BULK' | 'BLOCK'): Promise<MarketLargeDeal[]> {
  try {
    const url =
      kind === 'BLOCK'
        ? 'https://nsearchives.nseindia.com/content/equities/block.csv'
        : 'https://nsearchives.nseindia.com/content/equities/bulk.csv';
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': UA, Accept: 'text/csv,text/plain' },
    });
    if (!res.ok) return [];
    const csv = await res.text();
    const lines = csv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];

    const deals: MarketLargeDeal[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      if (cols.length < 7) continue;
      const date = cols[0];
      const symbol = (cols[1] || '').toUpperCase().trim();
      const securityName = (cols[2] || symbol).trim();
      const clientName = (cols[3] || '').trim();
      const sideRaw = (cols[4] || '').toUpperCase().trim();
      const side: 'BUY' | 'SELL' = sideRaw.startsWith('S') ? 'SELL' : 'BUY';
      const quantity = parseIndianNum(cols[5]);
      const price = parseIndianNum(cols[6]);
      if (!symbol || quantity <= 0 || price <= 0) continue;
      const valueCr = Number(((quantity * price) / 1e7).toFixed(2));
      deals.push({
        date,
        dealType: kind,
        symbol,
        securityName,
        clientName,
        side,
        quantity,
        price,
        valueCr,
        isInstitutional: INSTITUTIONAL_REGEX.test(clientName),
      });
    }
    return deals;
  } catch {
    return [];
  }
}

function computeStreak(values: number[]): { direction: 'BUYING' | 'SELLING' | 'FLAT'; days: number } {
  if (values.length === 0) return { direction: 'FLAT', days: 0 };
  const first = values[0];
  if (Math.abs(first) < 1) return { direction: 'FLAT', days: 0 };
  const buying = first > 0;
  let days = 0;
  for (const v of values) {
    if ((buying && v > 0) || (!buying && v < 0)) days++;
    else break;
  }
  return { direction: buying ? 'BUYING' : 'SELLING', days };
}

function sumRange(days: DailyFlowRecord[], count: number) {
  const slice = days.slice(0, count);
  const sum = (fn: (d: DailyFlowRecord) => number) =>
    Number(slice.reduce((acc, d) => acc + fn(d), 0).toFixed(2));
  return {
    daysCount: slice.length,
    fiiCashNet: sum((d) => d.fiiCashNet),
    diiCashNet: sum((d) => d.diiCashNet),
    combinedCashNet: sum((d) => d.combinedCashNet),
    fiiIdxFut: sum((d) => d.fiiIdxFut),
    fiiIdxOpt: sum((d) => d.fiiIdxOpt),
    fiiStkFut: sum((d) => d.fiiStkFut),
    fiiStkOpt: sum((d) => d.fiiStkOpt),
    fiiTotalFnoNet: sum((d) => d.fiiTotalFnoNet),
  };
}

export async function fetchMoneycontrolLatestCashRows(): Promise<
  Array<{ category: string; date: string; buyValue: number; sellValue: number; netValue: number }>
> {
  const cashPage = await fetchMoneycontrolNextData('https://www.moneycontrol.com/markets/fii-dii-data/cash/');
  const rows: any[] = cashPage?.FiiDiiData?.fiiDiiData || [];
  if (rows.length === 0) return [];
  const latest = rows[0];
  const dateLabel = latest.fDate || latest.date || '';
  return [
    {
      category: 'FII/FPI *',
      date: dateLabel,
      buyValue: parseIndianNum(latest.fiiPurchase),
      sellValue: parseIndianNum(latest.fiiSales),
      netValue: parseIndianNum(latest.fiiNet),
    },
    {
      category: 'DII **',
      date: dateLabel,
      buyValue: parseIndianNum(latest.diiPurchase),
      sellValue: parseIndianNum(latest.diiSale),
      netValue: parseIndianNum(latest.diiNet),
    },
  ];
}

export function registerAdvancedSmartMoney(router: Router, h: CacheHelpers) {
  router.get('/market/smart-money-advanced', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = 'smart_money_advanced_v1';
    if (!forceRefresh) {
      const cached = h.getCached(cacheKey, 10 * 60 * 1000);
      if (cached) return res.json(cached);
    }

    try {
      const [mcMainRes, mcCashRes, mcFnoRes, mcSectorRes, oiHistoryRes, bulkRes, blockRes] =
        await Promise.allSettled([
          fetchMoneycontrolNextData('https://www.moneycontrol.com/markets/fii-dii-data/'),
          fetchMoneycontrolNextData('https://www.moneycontrol.com/markets/fii-dii-data/cash/'),
          fetchMoneycontrolNextData('https://www.moneycontrol.com/markets/fii-dii-data/futures-and-options/'),
          fetchMoneycontrolNextData('https://www.moneycontrol.com/markets/fii-dii-data/fpi-sectoral-activity/'),
          fetchNseParticipantOiHistory(),
          fetchNseDeals('BULK'),
          fetchNseDeals('BLOCK'),
        ]);

      const mcMainArr: any[] =
        mcMainRes.status === 'fulfilled' ? mcMainRes.value?.FiiDiiData?.fiiDiiData || [] : [];
      const mcCashArr: any[] =
        mcCashRes.status === 'fulfilled' ? mcCashRes.value?.FiiDiiData?.fiiDiiData || [] : [];
      const mcFnoArr: any[] =
        mcFnoRes.status === 'fulfilled' ? mcFnoRes.value?.FiiDiiData?.fiiDiiData || [] : [];
      const mcSectorArr: any[] =
        mcSectorRes.status === 'fulfilled' ? mcSectorRes.value?.FiiDiiData?.fiiDiiData || [] : [];
      const oiDays: RawParticipantDay[] =
        oiHistoryRes.status === 'fulfilled' ? oiHistoryRes.value : [];
      const bulkDeals: MarketLargeDeal[] = bulkRes.status === 'fulfilled' ? bulkRes.value : [];
      const blockDeals: MarketLargeDeal[] = blockRes.status === 'fulfilled' ? blockRes.value : [];

      const latestOiHint = oiDays[0]
        ? `${oiDays[0].date.slice(8, 10)}${oiDays[0].date.slice(5, 7)}${oiDays[0].date.slice(0, 4)}`
        : undefined;
      const participantVolume = await fetchNseParticipantVolume(latestOiHint).catch(() => null);

      const cashByDate = new Map<string, any>();
      mcCashArr.forEach((r) => {
        if (r?.date) cashByDate.set(String(r.date), r);
      });
      const fnoByDate = new Map<string, any>();
      mcFnoArr.forEach((r) => {
        if (r?.date) fnoByDate.set(String(r.date), r);
      });

      const baseArr = mcMainArr.length > 0 ? mcMainArr : mcCashArr;
      const dailyFlows: DailyFlowRecord[] = baseArr
        .map((row) => {
          const date = String(row.date || '');
          const c = cashByDate.get(date) || {};
          const f = fnoByDate.get(date) || {};

          const fiiCashNet = parseIndianNum(row.fiiCM ?? c.fiiNet);
          const diiCashNet = parseIndianNum(row.diiCM ?? c.diiNet);
          const fiiBuy = parseIndianNum(c.fiiPurchase);
          const fiiSell = parseIndianNum(c.fiiSales);
          const diiBuy = parseIndianNum(c.diiPurchase);
          const diiSell = parseIndianNum(c.diiSale);

          const fiiIdxFut = parseIndianNum(row.fiiIdxFut ?? f.futNet);
          const fiiIdxOpt = parseIndianNum(row.fiiIdxOpt ?? f.optNet);
          const fiiStkFut = parseIndianNum(row.fiiStkFut);
          const fiiStkOpt = parseIndianNum(row.fiiStkOpt);

          return {
            date,
            label: String(c.graphRecordDate || row.fDate || date).replace(/,\s*\d{4}$/, '').trim(),
            fullDate: String(row.fDate || c.fDate || date),
            fiiBuy,
            fiiSell,
            fiiCashNet,
            diiBuy,
            diiSell,
            diiCashNet,
            combinedCashNet: Number((fiiCashNet + diiCashNet).toFixed(2)),
            fiiIdxFut,
            fiiIdxFutBuy: parseIndianNum(f.futPurchase),
            fiiIdxFutSell: parseIndianNum(f.futSales),
            fiiIdxOpt,
            fiiIdxOptBuy: parseIndianNum(f.optPurchase),
            fiiIdxOptSell: parseIndianNum(f.optSale),
            fiiStkFut,
            fiiStkOpt,
            fiiTotalFnoNet: Number((fiiIdxFut + fiiIdxOpt + fiiStkFut + fiiStkOpt).toFixed(2)),
            niftyClose: parseOptionalNum(row.niftyClose ?? c.niftyClose),
            niftyChange: parseOptionalNum(row.niftyChange),
            niftyChangePct: parseOptionalNum(row.niftyChangePer ?? c.niftyChangePer),
            sensexClose: parseOptionalNum(row.sensexClose),
            sensexChangePct: parseOptionalNum(row.sensexChangePer),
          };
        })
        .filter((d) => Boolean(d.date))
        .sort((a, b) => b.date.localeCompare(a.date));

      const latestMonthPrefix = dailyFlows[0]?.date.slice(0, 7) || '';
      const mtdDays = dailyFlows.filter((d) => d.date.startsWith(latestMonthPrefix));
      const summary = {
        latestDate: dailyFlows[0]?.fullDate || oiDays[0]?.asOfText || '',
        latestIsoDate: dailyFlows[0]?.date || oiDays[0]?.date || '',
        day1: sumRange(dailyFlows, 1),
        day5: sumRange(dailyFlows, 5),
        day10: sumRange(dailyFlows, 10),
        day30: sumRange(dailyFlows, 30),
        mtd: sumRange(mtdDays, mtdDays.length),
        fiiStreak: computeStreak(dailyFlows.map((d) => d.fiiCashNet)),
        diiStreak: computeStreak(dailyFlows.map((d) => d.diiCashNet)),
        fiiIdxFutStreak: computeStreak(dailyFlows.map((d) => d.fiiIdxFut)),
      };

      // Build Participant-wise OI with 1D Change + Multi-Day History
      const latestOiDay = oiDays[0] || null;
      const prevOiDay = oiDays[1] || null;
      const participantOrder: Array<'FII' | 'DII' | 'Pro' | 'Client' | 'TOTAL'> = [
        'FII',
        'DII',
        'Pro',
        'Client',
        'TOTAL',
      ];

      const participantOi: ParticipantOiRow[] = latestOiDay
        ? participantOrder
            .filter((k) => Boolean(latestOiDay.rows[k]))
            .map((k) => {
              const cur = latestOiDay.rows[k];
              const prev = prevOiDay?.rows[k];
              return {
                ...cur,
                changeFutureIndexNet: prev ? cur.futureIndexNet - prev.futureIndexNet : null,
                changeFutureIndexLong: prev ? cur.futureIndexLong - prev.futureIndexLong : null,
                changeFutureIndexShort: prev ? cur.futureIndexShort - prev.futureIndexShort : null,
                changeFutureStockNet: prev ? cur.futureStockNet - prev.futureStockNet : null,
                changeOptionIndexCallNet: prev ? cur.optionIndexCallNet - prev.optionIndexCallNet : null,
                changeOptionIndexPutNet: prev ? cur.optionIndexPutNet - prev.optionIndexPutNet : null,
                changeTotalNet: prev ? cur.totalNet - prev.totalNet : null,
              };
            })
        : [];

      const participantOiHistory: ParticipantOiHistoryPoint[] = [...oiDays]
        .reverse()
        .map((day) => ({
          date: day.date,
          label: day.label,
          fiiIdxFutLong: day.rows.FII.futureIndexLong,
          fiiIdxFutShort: day.rows.FII.futureIndexShort,
          fiiIdxFutNet: day.rows.FII.futureIndexNet,
          fiiIdxFutLongPct: day.rows.FII.futureIndexLongPct,
          clientIdxFutNet: day.rows.Client.futureIndexNet,
          proIdxFutNet: day.rows.Pro.futureIndexNet,
          diiIdxFutNet: day.rows.DII.futureIndexNet,
          fiiIdxCallNet: day.rows.FII.optionIndexCallNet,
          fiiIdxPutNet: day.rows.FII.optionIndexPutNet,
        }));

      const fpiSectors: FpiSectorFlow[] = mcSectorArr
        .map((item) => {
          const periods: Array<{ fdate: string; value: number }> = Array.isArray(item.fpiData)
            ? item.fpiData.map((p: any) => ({
                fdate: String(p.fdate || ''),
                value: parseIndianNum(p.value),
              }))
            : [];
          const latestNonZero = [...periods].reverse().find((p) => p.value !== 0) || periods[periods.length - 1];
          const cumulativeValue = Number(periods.reduce((s, p) => s + p.value, 0).toFixed(2));
          return {
            sector: String(item.sector || '').trim(),
            latestDate: latestNonZero?.fdate || '',
            latestValue: latestNonZero?.value ?? 0,
            cumulativeValue,
            periods,
          };
        })
        .filter((s) => Boolean(s.sector))
        .sort((a, b) => b.cumulativeValue - a.cumulativeValue);

      const largeDeals = [...blockDeals, ...bulkDeals].sort((a, b) => b.valueCr - a.valueCr);

      const fiiRow = participantOi.find((r) => r.clientType === 'FII');
      const clientRow = participantOi.find((r) => r.clientType === 'Client');
      const latestDay = dailyFlows[0];

      const signals: Array<{ label: string; sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL'; detail: string }> = [];
      let bullPts = 0;
      let bearPts = 0;

      if (latestDay) {
        if (latestDay.fiiCashNet > 250) {
          bullPts += 2;
          signals.push({
            label: 'FII Cash Buying',
            sentiment: 'BULLISH',
            detail: `FIIs bought ₹${Math.round(latestDay.fiiCashNet).toLocaleString('en-IN')} Cr net in equities on ${latestDay.label}.`,
          });
        } else if (latestDay.fiiCashNet < -250) {
          bearPts += 2;
          signals.push({
            label: 'FII Cash Outflow',
            sentiment: 'BEARISH',
            detail: `FIIs sold ₹${Math.round(Math.abs(latestDay.fiiCashNet)).toLocaleString('en-IN')} Cr net in cash equities on ${latestDay.label}.`,
          });
        } else {
          signals.push({
            label: 'FII Cash Neutral',
            sentiment: 'NEUTRAL',
            detail: `FII cash flow was muted (${latestDay.fiiCashNet >= 0 ? '+' : '-'}₹${Math.round(Math.abs(latestDay.fiiCashNet)).toLocaleString('en-IN')} Cr).`,
          });
        }

        if (latestDay.diiCashNet > 500) {
          bullPts += 1.5;
          signals.push({
            label: 'Strong DII Cushion',
            sentiment: 'BULLISH',
            detail: `DIIs infused +₹${Math.round(latestDay.diiCashNet).toLocaleString('en-IN')} Cr${summary.diiStreak.direction === 'BUYING' && summary.diiStreak.days >= 2 ? ` (${summary.diiStreak.days}-day buying streak)` : ''}.`,
          });
        } else if (latestDay.diiCashNet < -500) {
          bearPts += 1.5;
          signals.push({
            label: 'DII Profit Booking',
            sentiment: 'BEARISH',
            detail: `DIIs booked -₹${Math.round(Math.abs(latestDay.diiCashNet)).toLocaleString('en-IN')} Cr net in cash market.`,
          });
        }

        if (latestDay.fiiStkFut > 800) {
          bullPts += 1;
          signals.push({
            label: 'FII Stock Futures Long Build',
            sentiment: 'BULLISH',
            detail: `FIIs added +₹${Math.round(latestDay.fiiStkFut).toLocaleString('en-IN')} Cr net in single-stock futures.`,
          });
        } else if (latestDay.fiiStkFut < -800) {
          bearPts += 1;
          signals.push({
            label: 'FII Stock Futures Unwinding',
            sentiment: 'BEARISH',
            detail: `FIIs reduced -₹${Math.round(Math.abs(latestDay.fiiStkFut)).toLocaleString('en-IN')} Cr net in stock futures.`,
          });
        }
      }

      if (fiiRow) {
        if (fiiRow.futureIndexLongPct < 25) {
          bearPts += 1.5;
          signals.push({
            label: 'FII Index Futures Heavily Short (Short-Covering Zone)',
            sentiment: 'NEUTRAL',
            detail: `FII Index Futures Long ratio is ${fiiRow.futureIndexLongPct.toFixed(1)}% (${fiiRow.futureIndexNet.toLocaleString('en-IN')} net contracts). Bearish bias, but extreme shorts can trigger sharp short-covering bounces.`,
          });
        } else if (fiiRow.futureIndexLongPct >= 55) {
          bullPts += 2;
          signals.push({
            label: 'FII Index Futures Net Long',
            sentiment: 'BULLISH',
            detail: `FII Index Futures Long ratio stands at ${fiiRow.futureIndexLongPct.toFixed(1)}% (+${fiiRow.futureIndexNet.toLocaleString('en-IN')} net contracts).`,
          });
        } else if (fiiRow.futureIndexLongPct < 42) {
          bearPts += 1.5;
          signals.push({
            label: 'FII Index Futures Net Short',
            sentiment: 'BEARISH',
            detail: `FII Index Futures Long ratio is ${fiiRow.futureIndexLongPct.toFixed(1)}% (${fiiRow.futureIndexNet.toLocaleString('en-IN')} net contracts).`,
          });
        }

        if (fiiRow.optionIndexPutNet > 100000 && fiiRow.optionIndexCallNet < 0) {
          bearPts += 1;
          signals.push({
            label: 'FII Index Options Defensive Hedge',
            sentiment: 'BEARISH',
            detail: `FIIs hold +${fiiRow.optionIndexPutNet.toLocaleString('en-IN')} net Index Put longs alongside ${fiiRow.optionIndexCallNet.toLocaleString('en-IN')} net Index Call contracts.`,
          });
        } else if (fiiRow.optionIndexCallNet > 80000 && fiiRow.optionIndexPutNet < 0) {
          bullPts += 1;
          signals.push({
            label: 'FII Index Options Bullish Skew',
            sentiment: 'BULLISH',
            detail: `FIIs hold +${fiiRow.optionIndexCallNet.toLocaleString('en-IN')} net Index Call longs and ${fiiRow.optionIndexPutNet.toLocaleString('en-IN')} net Put writes.`,
          });
        }

        if (clientRow && Math.sign(clientRow.futureIndexNet) !== Math.sign(fiiRow.futureIndexNet)) {
          signals.push({
            label: 'FII vs Retail Divergence',
            sentiment: fiiRow.futureIndexNet > 0 ? 'BULLISH' : 'BEARISH',
            detail: `Retail (Client) is ${clientRow.futureIndexNet > 0 ? 'Net Long' : 'Net Short'} ${Math.abs(clientRow.futureIndexNet).toLocaleString('en-IN')} Index Futures while FII is ${fiiRow.futureIndexNet > 0 ? 'Net Long' : 'Net Short'} ${Math.abs(fiiRow.futureIndexNet).toLocaleString('en-IN')}.`,
          });
        }
      }

      let posture: 'BULLISH' | 'CAUTIOUSLY_BULLISH' | 'MIXED' | 'CAUTIOUSLY_BEARISH' | 'BEARISH' = 'MIXED';
      let headline = 'Mixed Institutional Flows';
      if (bullPts - bearPts >= 3) {
        posture = 'BULLISH';
        headline = 'Broad Institutional Accumulation';
      } else if (bullPts - bearPts >= 1) {
        posture = 'CAUTIOUSLY_BULLISH';
        headline = 'Domestic Support Leading Market Bias';
      } else if (bearPts - bullPts >= 3) {
        posture = 'BEARISH';
        headline = 'Institutional Hedging & Distribution';
      } else if (bearPts - bullPts >= 1) {
        posture = 'CAUTIOUSLY_BEARISH';
        headline = 'FII Derivatives Caution vs Cash Support';
      }

      const payload = {
        success: dailyFlows.length > 0 || participantOi.length > 0 || largeDeals.length > 0,
        updatedAt: new Date().toISOString(),
        sources: [
          dailyFlows.length > 0 ? 'Moneycontrol FII/DII Cash & F&O' : null,
          participantOi.length > 0 ? 'NSE Archives Participant OI' : null,
          participantVolume ? 'NSE Archives Participant Volume' : null,
          largeDeals.length > 0 ? 'NSE Bulk & Block Deals' : null,
        ].filter(Boolean),
        summary,
        posture: {
          regime: posture,
          headline,
          signals,
        },
        dailyFlows,
        participantOi: {
          asOf: latestOiDay?.asOfText || '',
          date: latestOiDay?.date || '',
          prevDate: prevOiDay?.date || null,
          rows: participantOi,
          history: participantOiHistory,
        },
        participantVolume,
        fpiSectors,
        largeDeals: {
          date: largeDeals[0]?.date || '',
          totalCount: largeDeals.length,
          blockCount: blockDeals.length,
          bulkCount: bulkDeals.length,
          institutionalCount: largeDeals.filter((d) => d.isInstitutional).length,
          items: largeDeals.slice(0, 160),
        },
      };

      if (payload.success) {
        h.setCache(cacheKey, payload);
      }
      res.json(payload);
    } catch (err: any) {
      res.json({
        success: false,
        error: err?.message || 'Unable to load advanced FII/DII smart money data right now.',
      });
    }
  });
}
