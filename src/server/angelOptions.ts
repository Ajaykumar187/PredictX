import fs from 'node:fs';
import { authedPost, fetchAngelQuote, resolveInstrument } from './angel.js';
import angelOptionsMap from './angelOptionsMap.js';

export type OptionMap = Record<
  string,
  { lot: number; exch?: 'NFO' | 'BFO'; e: Record<string, Array<[number, string, string]>> }
>;

const SCRIP_MASTER_URL =
  process.env.ANGEL_SCRIP_MASTER_URL || 'https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json';
const MASTER_TTL_MS = 6 * 3600 * 1000;
const TMP_MASTER_PATH = '/tmp/angel-options-map-v2.json';
const TMP_PREVOI_PATH = '/tmp/angel-prev-oi-v1.json';
const MON: Record<string, string> = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
const MON_REV = Object.fromEntries(Object.entries(MON).map(([k, v]) => [v, k]));

export const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

let liveMaster: { at: number; map: OptionMap } | null = null;
let masterInFlight: Promise<OptionMap | null> | null = null;

function loadTmpMaster(): { at: number; map: OptionMap } | null {
  try {
    if (!fs.existsSync(TMP_MASTER_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(TMP_MASTER_PATH, 'utf8'));
    if (raw && typeof raw.at === 'number' && Date.now() - raw.at < MASTER_TTL_MS && raw.map && Object.keys(raw.map).length > 0) {
      return raw;
    }
  } catch {
  }
  return null;
}

function saveTmpMaster(entry: { at: number; map: OptionMap }) {
  try {
    fs.writeFileSync(TMP_MASTER_PATH, JSON.stringify(entry));
  } catch {
  }
}

async function downloadMaster(): Promise<OptionMap | null> {
  try {
    const res = await fetch(SCRIP_MASTER_URL, { signal: AbortSignal.timeout(40000) });
    if (!res.ok) return null;
    const rows: any[] = await res.json();
    const out: OptionMap = {};
    for (const x of rows) {
      if ((x.exch_seg !== 'NFO' && x.exch_seg !== 'BFO') || (x.instrumenttype !== 'OPTIDX' && x.instrumenttype !== 'OPTSTK')) continue;
      const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(x.expiry);
      const kind = String(x.symbol).endsWith('CE') ? 1 : String(x.symbol).endsWith('PE') ? 2 : 0;
      if (!m || !kind) continue;
      const iso = `${m[3]}-${MON[m[2]]}-${m[1]}`;
      const strike = Math.round((Number(x.strike) / 100) * 100) / 100;
      const existing = out[x.name];
      if (existing && existing.exch === 'NFO' && x.exch_seg === 'BFO') continue;
      const u = (out[x.name] ||= { lot: Number(x.lotsize) || 0, exch: x.exch_seg, e: {} });
      const list = (u.e[iso] ||= []);
      let row = list.find((r) => r[0] === strike);
      if (!row) list.push((row = [strike, '', '']));
      row[kind] = x.token;
    }
    for (const u of Object.values(out)) for (const l of Object.values(u.e)) l.sort((a, b) => a[0] - b[0]);
    if (!Object.keys(out).length) return null;
    saveTmpMaster({ at: Date.now(), map: out });
    return out;
  } catch (e: any) {
    console.warn('[Angel][Options] scrip master download failed:', e?.message || e);
    return null;
  }
}

const RETRY_AFTER_FAIL_MS = 10 * 60 * 1000;
let lastDownloadAttempt = 0;
let lastDownloadFailed = false;

function refreshMasterInBackground(): Promise<OptionMap | null> {
  if (masterInFlight) return masterInFlight;
  const failedRecently = lastDownloadFailed && Date.now() - lastDownloadAttempt < RETRY_AFTER_FAIL_MS;
  if (failedRecently) return Promise.resolve(null);
  lastDownloadAttempt = Date.now();
  masterInFlight = downloadMaster()
    .then((fresh) => {
      lastDownloadFailed = !fresh;
      if (fresh) liveMaster = { at: Date.now(), map: fresh };
      return fresh;
    })
    .finally(() => { masterInFlight = null; });
  return masterInFlight;
}

function getMasterNow(): OptionMap {
  if (!liveMaster) {
    const tmp = loadTmpMaster();
    if (tmp) liveMaster = tmp;
  }
  if (!liveMaster || Date.now() - liveMaster.at >= MASTER_TTL_MS) void refreshMasterInBackground();
  return liveMaster ? liveMaster.map : (angelOptionsMap as OptionMap);
}

function upcomingExpiries(map: OptionMap, name: string): string[] {
  const und = map[name];
  if (!und) return [];
  const today = todayIST();
  return Object.keys(und.e).filter((e) => e >= today).sort();
}

function isBundledMapStaleForSymbol(map: OptionMap, name: string): boolean {
  const exps = upcomingExpiries(map, name);
  if (!exps.length) return true;
  if (name === 'NIFTY' || name === 'SENSEX') {
    const todayMs = Date.parse(`${todayIST()}T00:00:00Z`);
    const nearestMs = Date.parse(`${exps[0]}T00:00:00Z`);
    if (Number.isFinite(nearestMs) && Number.isFinite(todayMs) && nearestMs - todayMs > 8 * 86400000) {
      return true;
    }
  }
  const nearestList = map[name]?.e[exps[0]] || [];
  if (nearestList.length < 30) return true;
  const mid = Math.floor(nearestList.length / 2);
  if (mid > 0) {
    const centerGap = nearestList[mid][0] - nearestList[mid - 1][0];
    if ((name === 'NIFTY' || name === 'FINNIFTY' || name === 'MIDCPNIFTY') && centerGap > 100) return true;
    if ((name === 'BANKNIFTY' || name === 'SENSEX') && centerGap > 200) return true;
  }
  return false;
}

const prevOi = new Map<string, { oi: number; day: string }>();
let prevOiLoadedDay = '';
const oiQueue: string[] = [];
let oiWorker = false;

function ensurePrevOiLoaded() {
  const today = todayIST();
  if (prevOiLoadedDay === today) return;
  prevOiLoadedDay = today;
  try {
    if (!fs.existsSync(TMP_PREVOI_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(TMP_PREVOI_PATH, 'utf8'));
    if (raw?.day === today && raw?.entries && typeof raw.entries === 'object') {
      for (const [k, v] of Object.entries(raw.entries)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          prevOi.set(k, { oi: v, day: today });
        }
      }
    }
  } catch {
  }
}

function persistPrevOi() {
  try {
    const today = todayIST();
    const entries: Record<string, number> = {};
    for (const [k, v] of prevOi.entries()) {
      if (v.day === today) entries[k] = v.oi;
    }
    fs.writeFileSync(TMP_PREVOI_PATH, JSON.stringify({ day: today, entries }));
  } catch {
  }
}

async function fetchPrevOi(token: string, exch: 'NFO' | 'BFO' = 'NFO') {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  const from = new Date(now.getTime() - 7 * 86400000);
  const fmt = (d: Date, t: string) => `${d.toISOString().slice(0, 10)} ${t}`;
  const data = await authedPost('/rest/secure/angelbroking/historical/v1/getOIData', {
    exchange: exch, symboltoken: token, interval: 'ONE_DAY', fromdate: fmt(from, '09:00'), todate: fmt(now, '23:59'),
  });
  const rows: any[] = Array.isArray(data) ? data : [];
  if (rows.length < 2) return;
  const today = todayIST();
  const last = rows[rows.length - 1];
  const lastDay = String(last.time || '').slice(0, 10);
  const prev = lastDay === today ? rows[rows.length - 2] : last;
  const oi = Number(prev?.oi);
  if (Number.isFinite(oi)) prevOi.set(token, { oi, day: today });
}

async function warmAtmPrevOi(tokens: string[], exch: 'NFO' | 'BFO', budgetMs = 900) {
  const today = todayIST();
  const missing = tokens.filter((t) => t && prevOi.get(t)?.day !== today).slice(0, 12);
  if (!missing.length) return;
  const deadline = Date.now() + budgetMs;
  for (let i = 0; i < missing.length && Date.now() < deadline; i += 3) {
    const batch = missing.slice(i, i + 3);
    await Promise.race([
      Promise.allSettled(batch.map((t) => fetchPrevOi(t, exch))),
      new Promise<void>((r) => setTimeout(r, Math.max(150, deadline - Date.now()))),
    ]);
    if (i === 0 && !batch.some((t) => prevOi.get(t)?.day === today)) break;
    if (i + 3 < missing.length && Date.now() + 200 < deadline) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  persistPrevOi();
}

function queuePrevOi(tokens: string[], exch: 'NFO' | 'BFO') {
  const today = todayIST();
  for (const t of tokens) if (t && prevOi.get(t)?.day !== today && !oiQueue.includes(t)) oiQueue.push(t);
  if (oiWorker || !oiQueue.length) return;
  oiWorker = true;
  (async () => {
    let fails = 0;
    while (oiQueue.length && fails < 5) {
      const batch = oiQueue.splice(0, 3);
      const results = await Promise.allSettled(batch.map((t) => fetchPrevOi(t, exch)));
      fails += results.filter((r) => r.status === 'rejected').length;
      await new Promise((r) => setTimeout(r, 900));
    }
    persistPrevOi();
    oiQueue.length = 0;
    oiWorker = false;
  })().catch(() => { oiWorker = false; });
}

async function quoteTokens(tokens: string[], exch: 'NFO' | 'BFO' = 'NFO'): Promise<Map<string, any>> {
  const out = new Map<string, any>();
  for (let i = 0; i < tokens.length; i += 50) {
    const data = await authedPost('/rest/secure/angelbroking/market/v1/quote/', {
      mode: 'FULL',
      exchangeTokens: { [exch]: tokens.slice(i, i + 50) },
    });
    for (const q of data?.fetched || []) out.set(String(q.symbolToken), q);
  }
  return out;
}

async function fetchGreeks(name: string, iso: string): Promise<Map<string, { iv: number; delta: number; theta: number }>> {
  const out = new Map<string, { iv: number; delta: number; theta: number }>();
  try {
    const [y, m, d] = iso.split('-');
    const data = await authedPost('/rest/secure/angelbroking/marketData/v1/optionGreek', {
      name, expirydate: `${d}${MON_REV[m]}${y}`,
    });
    for (const g of Array.isArray(data) ? data : []) {
      const k = `${Math.round(Number(g.strikePrice) * 100) / 100}_${g.optionType}`;
      out.set(k, { iv: Number(g.impliedVolatility) || 0, delta: Number(g.delta) || 0, theta: Number(g.theta) || 0 });
    }
  } catch (e: any) {
    console.warn('[Angel][Options] greeks unavailable:', e?.message || e);
  }
  return out;
}

const ALIASES: Record<string, string> = {
  'NIFTY 50': 'NIFTY', NIFTY50: 'NIFTY', NSEI: 'NIFTY',
  'BANK NIFTY': 'BANKNIFTY', NSEBANK: 'BANKNIFTY', 'NIFTY BANK': 'BANKNIFTY',
  'FIN NIFTY': 'FINNIFTY', NIFTY_FIN_SERVICE: 'FINNIFTY', 'NIFTY FIN SERVICE': 'FINNIFTY',
  'MIDCAP NIFTY': 'MIDCPNIFTY', 'NIFTY MID SELECT': 'MIDCPNIFTY',
  BSESN: 'SENSEX', 'BSE SENSEX': 'SENSEX',
  TATAMOTORS: 'TMPV', ZOMATO: 'ETERNAL',
};

export interface AngelChainResult {
  symbol: string; spotPrice: number; dayChange: number; dayChangePerc: number;
  expiry: string; expiries: string[]; lotSize: number; strikeStep: number;
  rows: Array<{
    strike: number;
    ce: { ltp: number; oi: number; vol: number; chg: number; chgPct: number; oiChg: number; oiChgPct: number; hasOiChg: boolean; iv: number | null; delta: number | null; theta: number | null; token: string };
    pe: { ltp: number; oi: number; vol: number; chg: number; chgPct: number; oiChg: number; oiChgPct: number; hasOiChg: boolean; iv: number | null; delta: number | null; theta: number | null; token: string };
  }>;
  hasOiChange: boolean;
}

export async function fetchAngelOptionChain(rawSymbol: string, expiryParam: string, window = 15): Promise<AngelChainResult> {
  ensurePrevOiLoaded();
  const up = rawSymbol.trim().toUpperCase().replace(/\.(NS|BO)$/, '').replace(/^\^/, '');
  const name = ALIASES[up] || up;
  let master = getMasterNow();
  if (
    !liveMaster &&
    masterInFlight &&
    (!upcomingExpiries(master, name).length || isBundledMapStaleForSymbol(master, name))
  ) {
    const fresh = await Promise.race([
      masterInFlight,
      new Promise<null>((r) => setTimeout(() => r(null), 1000)),
    ]);
    if (fresh) master = fresh;
  }
  const und = master[name];
  if (!und) throw new Error(`No F&O contracts found for "${name}" in Angel scrip master`);

  const exch: 'NFO' | 'BFO' = und.exch === 'BFO' ? 'BFO' : 'NFO';
  const expiries = upcomingExpiries(master, name);
  if (!expiries.length) throw new Error(`No upcoming expiries for ${name} (scrip master is stale - run \`npm run build:angel-map\`)`);
  const expiry = expiryParam && expiries.includes(expiryParam.slice(0, 10)) ? expiryParam.slice(0, 10) : expiries[0];

  const inst = resolveInstrument(name);
  if (!inst) throw new Error(`Angel has no spot instrument for ${name}`);
  const spotQ = await fetchAngelQuote(inst);
  const spot = Number(spotQ.ltp);
  const dayChange = Number(spotQ.netChange ?? 0);
  const dayChangePerc = Number(spotQ.percentChange ?? 0);

  const all = und.e[expiry];
  let atmIdx = 0;
  all.forEach((r, i) => { if (Math.abs(r[0] - spot) < Math.abs(all[atmIdx][0] - spot)) atmIdx = i; });
  const slice = all.slice(Math.max(0, atmIdx - window), atmIdx + window + 1);

  const tokens = slice.flatMap((r) => [r[1], r[2]]).filter(Boolean);
  const sortedByAtm = [...slice].sort((a, b) => Math.abs(a[0] - spot) - Math.abs(b[0] - spot)).flatMap((r) => [r[1], r[2]]).filter(Boolean);

  const [quotes, greeks] = await Promise.all([
    quoteTokens(tokens, exch),
    exch === 'NFO' ? fetchGreeks(name, expiry) : Promise.resolve(new Map<string, { iv: number; delta: number; theta: number }>()),
    warmAtmPrevOi(sortedByAtm.slice(0, 12), exch, 900),
  ]);
  queuePrevOi(sortedByAtm, exch);

  let hasOiChange = false;
  const today = todayIST();
  const side = (token: string, strike: number, type: 'CE' | 'PE') => {
    const q = quotes.get(token) || {};
    const oi = Number(q.opnInterest) || 0;
    const base = prevOi.get(token);
    const hasBase = Boolean(base && base.day === today);
    const oiChg = hasBase && base ? oi - base.oi : 0;
    if (hasBase) hasOiChange = true;
    const g = greeks.get(`${strike}_${type}`);
    return {
      ltp: Number(q.ltp) || 0, oi, vol: Number(q.tradeVolume) || 0,
      chg: Number(q.netChange) || 0, chgPct: Number(q.percentChange) || 0,
      oiChg, oiChgPct: hasBase && base && base.oi > 0 ? Number(((oiChg / base.oi) * 100).toFixed(2)) : 0,
      hasOiChg: hasBase,
      iv: g?.iv ?? null, delta: g?.delta ?? null, theta: g?.theta ?? null, token,
    };
  };

  const rows = slice.map((r) => ({ strike: r[0], ce: side(r[1], r[0], 'CE'), pe: side(r[2], r[0], 'PE') }));
  const atmLocalIdx = Math.min(window, atmIdx);
  const centerSlice = slice.slice(Math.max(0, atmLocalIdx - 4), atmLocalIdx + 5);
  const gaps = centerSlice.slice(1).map((r, i) => r[0] - centerSlice[i][0]).filter((g) => g > 0).sort((a, b) => a - b);
  return {
    symbol: name, spotPrice: spot, dayChange, dayChangePerc, expiry, expiries, lotSize: und.lot,
    strikeStep: gaps.length ? gaps[0] : 50, rows, hasOiChange,
  };
}
