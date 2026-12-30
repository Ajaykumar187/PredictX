import type { Request, Response, Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getAuthenticatedSession,
  getSupabaseConfig,
  supabaseBearer,
  verifyCsrfAndOrigin,
} from './auth.js';
import { runSecondaryQuoteFallback } from './marketFeedFallback.js';
import type { MarketType, PriceBar } from '../types/index.js';

export interface ServerPredictionRecord {
  id: string;
  userEmail: string;
  symbol: string;
  market: MarketType;
  date: string;
  price: number;
  signal: 'BUY' | 'SELL' | 'HOLD';
  score: number;
  horizon: number;
  target: number;
  lo: number;
  hi: number;
  currencySymbol: string;
  result?: {
    resolvedOn: string;
    actual: number;
    directionCorrect: boolean | null;
    errorPct: number;
    absError: number;
    inBand: boolean;
    modelReturnPct: number;
    buyHoldReturnPct: number;
    beatBuyHold: boolean;
  };
}

export interface CloudUserState {
  email: string;
  paperAccount: any | null;
  optionOrders: any[];
  optionRisk: Record<string, any>;
  journalTrades: any[];
  portfolio: any[];
  watchlist: any[];
  tradeForecasts: any[];
  telegramChatId: string;
  updatedAt: string;
}

interface LocalCloudStore {
  states: Record<string, CloudUserState>;
  predictions: Record<string, ServerPredictionRecord[]>;
}

const PRIMARY_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), 'predictx-cloud-store.json')
  : path.resolve(process.cwd(), '.predictx-data', 'cloud-store.json');
const TMP_PATH = path.join(os.tmpdir(), 'predictx-cloud-store.json');
let activePath = PRIMARY_PATH;
let memStore: LocalCloudStore | null = null;

function emptyLocalStore(): LocalCloudStore {
  return { states: {}, predictions: {} };
}

function loadLocalStore(): LocalCloudStore {
  if (memStore) return memStore;
  for (const p of [activePath, TMP_PATH]) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        memStore = {
          states: parsed?.states && typeof parsed.states === 'object' ? parsed.states : {},
          predictions: parsed?.predictions && typeof parsed.predictions === 'object' ? parsed.predictions : {},
        };
        return memStore;
      }
    } catch {
    }
  }
  memStore = emptyLocalStore();
  return memStore;
}

function saveLocalStore(store: LocalCloudStore): void {
  memStore = store;
  for (const p of [activePath, TMP_PATH]) {
    try {
      const dir = path.dirname(p);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, p);
      activePath = p;
      return;
    } catch {
    }
  }
}

async function supaFetch(pathAndQuery: string, init: RequestInit = {}) {
  const cfg = getSupabaseConfig();
  if (!cfg) throw new Error('Supabase not configured');
  const res = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
    ...init,
    signal: AbortSignal.timeout(8000),
    headers: {
      apikey: cfg.key,
      ...supabaseBearer(cfg.key),
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Supabase HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function emptyCloudState(email: string): CloudUserState {
  return {
    email,
    paperAccount: null,
    optionOrders: [],
    optionRisk: {},
    journalTrades: [],
    portfolio: [],
    watchlist: [],
    tradeForecasts: [],
    telegramChatId: '',
    updatedAt: new Date().toISOString(),
  };
}

export async function getCloudState(email: string): Promise<{ state: CloudUserState; storageMode: 'supabase' | 'local-server' }> {
  const cleanEmail = email.trim().toLowerCase();
  const cfg = getSupabaseConfig();
  if (cfg) {
    try {
      const rows = await supaFetch(`user_cloud_state?select=*&email=eq.${encodeURIComponent(cleanEmail)}&limit=1`);
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row) {
        return {
          storageMode: 'supabase',
          state: {
            email: cleanEmail,
            paperAccount: row.paper_account && Object.keys(row.paper_account).length > 0 ? row.paper_account : null,
            optionOrders: Array.isArray(row.option_orders) ? row.option_orders : [],
            optionRisk: row.option_risk && typeof row.option_risk === 'object' ? row.option_risk : {},
            journalTrades: Array.isArray(row.journal_trades) ? row.journal_trades : [],
            portfolio: Array.isArray(row.portfolio) ? row.portfolio : [],
            watchlist: Array.isArray(row.watchlist) ? row.watchlist : [],
            tradeForecasts: Array.isArray(row.trade_forecasts) ? row.trade_forecasts : [],
            telegramChatId: String(row.telegram_chat_id || ''),
            updatedAt: String(row.updated_at || new Date().toISOString()),
          },
        };
      }
      return { storageMode: 'supabase', state: emptyCloudState(cleanEmail) };
    } catch (e: any) {
      console.warn('[PredictX CloudSync] Supabase read failed, falling back to local store:', e?.message);
    }
  }

  const store = loadLocalStore();
  return {
    storageMode: cfg ? 'supabase' : 'local-server',
    state: store.states[cleanEmail] || emptyCloudState(cleanEmail),
  };
}

export async function saveCloudState(
  email: string,
  patch: Partial<Omit<CloudUserState, 'email'>>
): Promise<{ state: CloudUserState; storageMode: 'supabase' | 'local-server' }> {
  const cleanEmail = email.trim().toLowerCase();
  const { state: current, storageMode } = await getCloudState(cleanEmail);
  const next: CloudUserState = {
    ...current,
    ...(patch.paperAccount !== undefined ? { paperAccount: patch.paperAccount } : {}),
    ...(Array.isArray(patch.optionOrders) ? { optionOrders: patch.optionOrders.slice(-300) } : {}),
    ...(patch.optionRisk && typeof patch.optionRisk === 'object' ? { optionRisk: patch.optionRisk } : {}),
    ...(Array.isArray(patch.journalTrades) ? { journalTrades: patch.journalTrades.slice(0, 500) } : {}),
    ...(Array.isArray(patch.portfolio) ? { portfolio: patch.portfolio.slice(0, 300) } : {}),
    ...(Array.isArray(patch.watchlist) ? { watchlist: patch.watchlist.slice(0, 200) } : {}),
    ...(Array.isArray(patch.tradeForecasts) ? { tradeForecasts: patch.tradeForecasts.slice(0, 300) } : {}),
    ...(typeof patch.telegramChatId === 'string' ? { telegramChatId: patch.telegramChatId.trim().slice(0, 64) } : {}),
    email: cleanEmail,
    updatedAt: new Date().toISOString(),
  };

  const store = loadLocalStore();
  store.states[cleanEmail] = next;
  saveLocalStore(store);

  if (getSupabaseConfig()) {
    try {
      await supaFetch('user_cloud_state?on_conflict=email', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          email: cleanEmail,
          paper_account: next.paperAccount || {},
          option_orders: next.optionOrders,
          option_risk: next.optionRisk,
          journal_trades: next.journalTrades,
          portfolio: next.portfolio,
          watchlist: next.watchlist,
          trade_forecasts: next.tradeForecasts,
          telegram_chat_id: next.telegramChatId,
          updated_at: next.updatedAt,
        }),
      });
    } catch (e: any) {
      console.warn('[PredictX CloudSync] Supabase write failed:', e?.message);
    }
  }

  return { state: next, storageMode };
}

function mergeById<T extends { id?: string }>(primary: T[], secondary: T[], maxLen = 400): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of [...primary, ...secondary]) {
    if (!item || typeof item !== 'object') continue;
    const id = item.id ? String(item.id) : JSON.stringify(item);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(item);
    if (out.length >= maxLen) break;
  }
  return out;
}

function mergeWatchlist(a: any[], b: any[]): any[] {
  const seen = new Set<string>();
  const out: any[] = [];
  for (const item of [...a, ...b]) {
    if (!item?.symbol) continue;
    const k = `${String(item.symbol).toUpperCase()}|${String(item.market || 'NSE').toUpperCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ symbol: String(item.symbol).toUpperCase(), market: item.market || 'NSE' });
  }
  return out.slice(0, 200);
}

function mergePaperAccount(cloud: any, local: any): any {
  const hasCloudActivity =
    cloud &&
    (Object.keys(cloud.positions || {}).length > 0 ||
      (Array.isArray(cloud.history) && cloud.history.length > 0) ||
      (Array.isArray(cloud.pendingOrders) && cloud.pendingOrders.length > 0));
  const hasLocalActivity =
    local &&
    (Object.keys(local.positions || {}).length > 0 ||
      (Array.isArray(local.history) && local.history.length > 0) ||
      (Array.isArray(local.pendingOrders) && local.pendingOrders.length > 0));

  if (!hasCloudActivity && hasLocalActivity) return local;
  if (!hasLocalActivity && hasCloudActivity) return cloud;
  if (!hasCloudActivity && !hasLocalActivity) return cloud || local || null;

  const cloudHistLen = Array.isArray(cloud.history) ? cloud.history.length : 0;
  const localHistLen = Array.isArray(local.history) ? local.history.length : 0;
  return localHistLen > cloudHistLen ? local : cloud;
}

function rowToPrediction(row: any): ServerPredictionRecord {
  const resolved = row.resolved_on && row.actual_price != null;
  return {
    id: String(row.id),
    userEmail: String(row.user_email || 'public'),
    symbol: String(row.symbol),
    market: (row.market || 'NSE') as MarketType,
    date: String(row.prediction_date),
    price: Number(row.entry_price),
    signal: (row.signal || 'HOLD') as 'BUY' | 'SELL' | 'HOLD',
    score: Number(row.score || 0),
    horizon: Number(row.horizon || 7),
    target: Number(row.target_price),
    lo: Number(row.band_low),
    hi: Number(row.band_high),
    currencySymbol: String(row.currency_symbol || '₹'),
    ...(resolved
      ? {
          result: {
            resolvedOn: String(row.resolved_on),
            actual: Number(row.actual_price),
            directionCorrect: row.direction_correct === null ? null : Boolean(row.direction_correct),
            errorPct: Number(row.error_pct || 0),
            absError: Number(row.abs_error || 0),
            inBand: Boolean(row.in_band),
            modelReturnPct: Number(row.model_return_pct || 0),
            buyHoldReturnPct: Number(row.buy_hold_return_pct || 0),
            beatBuyHold: Boolean(row.beat_buy_hold),
          },
        }
      : {}),
  };
}

async function resolveScope(req: Request): Promise<string> {
  const auth = await getAuthenticatedSession(req);
  if (auth?.user?.email) return auth.user.email.toLowerCase();
  const device = String(req.headers['x-device-token'] || '').trim();
  if (device && /^[A-Za-z0-9_-]{8,80}$/.test(device)) {
    return `guest:${device}`;
  }
  return 'public';
}

async function listPredictions(scope: string): Promise<{ records: ServerPredictionRecord[]; storageMode: 'supabase' | 'local-server' }> {
  if (getSupabaseConfig()) {
    try {
      const rows = await supaFetch(
        `prediction_records?select=*&user_email=eq.${encodeURIComponent(scope)}&order=prediction_date.desc&limit=500`
      );
      if (Array.isArray(rows)) {
        return { storageMode: 'supabase', records: rows.map(rowToPrediction) };
      }
    } catch (e: any) {
      console.warn('[PredictX Predictions] Supabase list failed:', e?.message);
    }
  }
  const store = loadLocalStore();
  return {
    storageMode: getSupabaseConfig() ? 'supabase' : 'local-server',
    records: (store.predictions[scope] || []).slice(0, 500),
  };
}

async function upsertPrediction(rec: ServerPredictionRecord): Promise<void> {
  const store = loadLocalStore();
  const list = store.predictions[rec.userEmail] || [];
  const idx = list.findIndex((p) => p.id === rec.id);
  if (idx >= 0) {
    list[idx] = rec;
  } else {
    list.unshift(rec);
  }
  store.predictions[rec.userEmail] = list.slice(0, 500);
  saveLocalStore(store);

  if (getSupabaseConfig()) {
    try {
      await supaFetch('prediction_records?on_conflict=id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          id: rec.id,
          user_email: rec.userEmail,
          symbol: rec.symbol,
          market: rec.market,
          prediction_date: rec.date,
          entry_price: rec.price,
          signal: rec.signal,
          score: rec.score,
          horizon: rec.horizon,
          target_price: rec.target,
          band_low: rec.lo,
          band_high: rec.hi,
          currency_symbol: rec.currencySymbol,
          resolved_on: rec.result?.resolvedOn ?? null,
          actual_price: rec.result?.actual ?? null,
          direction_correct: rec.result ? rec.result.directionCorrect : null,
          error_pct: rec.result?.errorPct ?? null,
          abs_error: rec.result?.absError ?? null,
          in_band: rec.result?.inBand ?? null,
          model_return_pct: rec.result?.modelReturnPct ?? null,
          buy_hold_return_pct: rec.result?.buyHoldReturnPct ?? null,
          beat_buy_hold: rec.result?.beatBuyHold ?? null,
        }),
      });
    } catch (e: any) {
      console.warn('[PredictX Predictions] Supabase upsert failed:', e?.message);
    }
  }
}

async function fetchHistoricalBarsForResolution(symbol: string, market: MarketType): Promise<PriceBar[]> {
  const up = symbol.trim().toUpperCase();
  const bare = up.replace(/\.(NS|BO)$/i, '').replace(/^\^/, '');
  let ticker = up;
  if (bare === 'NIFTY' || bare === 'NIFTY 50' || bare === 'NIFTY50' || bare === 'NSEI') ticker = '^NSEI';
  else if (bare === 'SENSEX' || bare === 'BSE SENSEX' || bare === 'BSESN') ticker = '^BSESN';
  else if (bare === 'BANKNIFTY' || bare === 'BANK NIFTY' || bare === 'NSEBANK') ticker = '^NSEBANK';
  else if (market !== 'US' && !up.includes('.') && !up.startsWith('^') && !up.includes('=')) {
    ticker = market === 'BSE' ? `${up}.BO` : `${up}.NS`;
  }

  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const res = await fetch(
        `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?range=6mo&interval=1d`,
        {
          signal: AbortSignal.timeout(4500),
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          },
        }
      );
      if (!res.ok) continue;
      const json: any = await res.json().catch(() => null);
      const r = json?.chart?.result?.[0];
      const ts: number[] = r?.timestamp || [];
      const q = r?.indicators?.quote?.[0] || {};
      const bars: PriceBar[] = [];
      for (let i = 0; i < ts.length; i++) {
        const c = q.close?.[i];
        if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
          bars.push({
            date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
            open: Number((q.open?.[i] ?? c).toFixed(2)),
            high: Number((q.high?.[i] ?? c).toFixed(2)),
            low: Number((q.low?.[i] ?? c).toFixed(2)),
            close: Number(c.toFixed(2)),
            volume: Math.round(q.volume?.[i] ?? 0),
          });
        }
      }
      if (bars.length > 0) return bars;
    } catch {
    }
  }

  const fb = await runSecondaryQuoteFallback(symbol, ticker, market).catch(() => null);
  return fb?.bars || [];
}

function scorePrediction(p: ServerPredictionRecord, actual: number, resolvedOn: string): ServerPredictionRecord['result'] {
  const buyHoldReturnPct = p.price > 0 ? ((actual - p.price) / p.price) * 100 : 0;
  const modelReturnPct =
    p.signal === 'BUY' ? buyHoldReturnPct : p.signal === 'SELL' ? -buyHoldReturnPct : 0;
  const directionCorrect =
    p.signal === 'HOLD' ? null : p.signal === 'BUY' ? actual > p.price : actual < p.price;
  const absError = Math.abs(actual - p.target);
  const errorPct = actual > 0 ? (absError / actual) * 100 : 0;
  const inBand = actual >= p.lo && actual <= p.hi;
  const beatBuyHold =
    p.signal === 'BUY'
      ? buyHoldReturnPct >= 0
      : modelReturnPct > buyHoldReturnPct;

  return {
    resolvedOn,
    actual: Number(actual.toFixed(2)),
    directionCorrect,
    errorPct: Number(errorPct.toFixed(4)),
    absError: Number(absError.toFixed(2)),
    inBand,
    modelReturnPct: Number(modelReturnPct.toFixed(3)),
    buyHoldReturnPct: Number(buyHoldReturnPct.toFixed(3)),
    beatBuyHold,
  };
}

export function registerCloudSync(router: Router): void {
  router.get('/cloud/state', async (req: Request, res: Response) => {
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Authentication required for cloud sync.' });
    }
    const result = await getCloudState(auth.user.email);
    return res.json({ ok: true, ...result });
  });

  router.put('/cloud/state', async (req: Request, res: Response) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Authentication required for cloud sync.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await saveCloudState(auth.user.email, {
      paperAccount: body.paperAccount,
      optionOrders: body.optionOrders,
      optionRisk: body.optionRisk,
      journalTrades: body.journalTrades,
      portfolio: body.portfolio,
      watchlist: body.watchlist,
      tradeForecasts: body.tradeForecasts,
      telegramChatId: body.telegramChatId,
    });
    return res.json({ ok: true, ...result });
  });

  router.post('/cloud/sync', async (req: Request, res: Response) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Authentication required for cloud sync.' });
    }
    const local = req.body && typeof req.body === 'object' ? req.body : {};
    const { state: cloud } = await getCloudState(auth.user.email);

    const mergedPaper = mergePaperAccount(cloud.paperAccount, local.paperAccount);
    const mergedOrders = mergeById(
      Array.isArray(cloud.optionOrders) ? cloud.optionOrders : [],
      Array.isArray(local.optionOrders) ? local.optionOrders : [],
      300
    );
    const mergedRisk = {
      ...(local.optionRisk && typeof local.optionRisk === 'object' ? local.optionRisk : {}),
      ...(cloud.optionRisk && typeof cloud.optionRisk === 'object' ? cloud.optionRisk : {}),
    };
    const mergedJournal = mergeById(
      Array.isArray(cloud.journalTrades) ? cloud.journalTrades : [],
      Array.isArray(local.journalTrades) ? local.journalTrades : [],
      500
    );
    const mergedPortfolio = mergeById(
      Array.isArray(cloud.portfolio) ? cloud.portfolio : [],
      Array.isArray(local.portfolio) ? local.portfolio : [],
      300
    );
    const mergedWatchlist = mergeWatchlist(
      Array.isArray(cloud.watchlist) ? cloud.watchlist : [],
      Array.isArray(local.watchlist) ? local.watchlist : []
    );
    const mergedForecasts = mergeById(
      Array.isArray(cloud.tradeForecasts) ? cloud.tradeForecasts : [],
      Array.isArray(local.tradeForecasts) ? local.tradeForecasts : [],
      300
    );

    const saved = await saveCloudState(auth.user.email, {
      paperAccount: mergedPaper,
      optionOrders: mergedOrders,
      optionRisk: mergedRisk,
      journalTrades: mergedJournal,
      portfolio: mergedPortfolio,
      watchlist: mergedWatchlist,
      tradeForecasts: mergedForecasts,
      telegramChatId: cloud.telegramChatId || auth.user.telegramChatId || '',
    });

    // Also migrate any guest predictions into the signed-in user's DB scope
    const device = String(req.headers['x-device-token'] || '').trim();
    if (device && /^[A-Za-z0-9_-]{8,80}$/.test(device)) {
      const guestScope = `guest:${device}`;
      const { records: guestPreds } = await listPredictions(guestScope);
      const userEmail = auth.user.email.toLowerCase();
      for (const gp of guestPreds) {
        const scopedId = `${userEmail}::${gp.symbol}-${gp.market}-${gp.date}`;
        await upsertPrediction({ ...gp, id: scopedId, userEmail });
      }
    }

    return res.json({ ok: true, ...saved });
  });

  router.get('/predictions', async (req: Request, res: Response) => {
    const scope = await resolveScope(req);
    const data = await listPredictions(scope);
    return res.json({ ok: true, scope, ...data });
  });

  router.post('/predictions', async (req: Request, res: Response) => {
    const scope = await resolveScope(req);
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const symbol = String(b.symbol || '').trim().toUpperCase();
    const market = (['NSE', 'BSE', 'US', 'INDEX'].includes(String(b.market)) ? String(b.market) : 'NSE') as MarketType;
    const date = String(b.date || '').slice(0, 10);
    const price = Number(b.price);
    const target = Number(b.target);
    const lo = Number(b.lo);
    const hi = Number(b.hi);
    const signal = (['BUY', 'SELL', 'HOLD'].includes(String(b.signal)) ? String(b.signal) : 'HOLD') as 'BUY' | 'SELL' | 'HOLD';
    const score = Number(b.score || 0);
    const horizon = Math.max(1, Math.min(30, Number(b.horizon || 7)));
    const currencySymbol = String(b.currencySymbol || (market === 'US' ? '$' : '₹')).slice(0, 4);

    if (!symbol || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(price > 0) || !(target > 0)) {
      return res.status(400).json({ ok: false, error: 'Invalid prediction payload.' });
    }

    const id = `${scope}::${symbol}-${market}-${date}`;
    const existing = (await listPredictions(scope)).records.find((r) => r.id === id);
    if (existing) {
      return res.json({ ok: true, record: existing, duplicate: true });
    }

    const record: ServerPredictionRecord = {
      id,
      userEmail: scope,
      symbol,
      market,
      date,
      price: Number(price.toFixed(2)),
      signal,
      score: Number(score.toFixed(2)),
      horizon,
      target: Number(target.toFixed(2)),
      lo: Number((Number.isFinite(lo) && lo > 0 ? lo : target * 0.95).toFixed(2)),
      hi: Number((Number.isFinite(hi) && hi > 0 ? hi : target * 1.05).toFixed(2)),
      currencySymbol,
    };
    await upsertPrediction(record);
    return res.status(201).json({ ok: true, record });
  });

  router.post('/predictions/resolve', async (req: Request, res: Response) => {
    const scope = await resolveScope(req);
    const { records, storageMode } = await listPredictions(scope);
    const pending = records.filter((r) => !r.result);
    if (!pending.length) {
      return res.json({ ok: true, changed: false, resolvedCount: 0, records, storageMode });
    }

    const bySymbol = new Map<string, ServerPredictionRecord[]>();
    for (const p of pending) {
      const k = `${p.symbol}|${p.market}`;
      bySymbol.set(k, [...(bySymbol.get(k) || []), p]);
    }

    let resolvedCount = 0;
    for (const [, group] of bySymbol) {
      const bars = await fetchHistoricalBarsForResolution(group[0].symbol, group[0].market);
      if (!bars.length) continue;
      for (const p of group) {
        const after = bars.filter((b) => b.date > p.date);
        if (after.length < p.horizon) continue;
        const bar = after[p.horizon - 1];
        p.result = scorePrediction(p, bar.close, bar.date);
        await upsertPrediction(p);
        resolvedCount++;
      }
    }

    const updated = await listPredictions(scope);
    return res.json({
      ok: true,
      changed: resolvedCount > 0,
      resolvedCount,
      records: updated.records,
      storageMode: updated.storageMode,
    });
  });

  router.delete('/predictions', async (req: Request, res: Response) => {
    const scope = await resolveScope(req);
    const store = loadLocalStore();
    delete store.predictions[scope];
    saveLocalStore(store);

    if (getSupabaseConfig()) {
      try {
        await supaFetch(`prediction_records?user_email=eq.${encodeURIComponent(scope)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        });
      } catch (e: any) {
        console.warn('[PredictX Predictions] Supabase delete failed:', e?.message);
      }
    }
    return res.json({ ok: true });
  });
}
