import { AnalysisResult, MarketType } from '../types';
import { runFullAnalysis } from './aiEngine';
import { buildAuthHeaders, userKey } from './storage';
import { fetchLiveQuote } from './stockApi';

export const PREDICTIONS_UPDATED_EVENT = 'predictx_predictions_updated';

export interface BandPoint {
  day: number;
  mid: number;
  low: number;
  high: number;
}

export const BAND_LEVELS = { 68: 1.0, 80: 1.2816, 95: 1.96 } as const;
export type BandLevel = keyof typeof BAND_LEVELS;

export function dailyVolatility(closes: number[], lookback = 60): number {
  const c = closes.slice(-(lookback + 1));
  const rets: number[] = [];
  for (let i = 1; i < c.length; i++) {
    if (c[i - 1] > 0 && c[i] > 0) rets.push(Math.log(c[i] / c[i - 1]));
  }
  if (rets.length < 5) return 0.02;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const v = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  return Math.sqrt(v);
}

export function forecastBand(data: AnalysisResult, horizon: number, level: BandLevel = 80): BandPoint[] {
  const closes = data.df.map((b) => b.close);
  const sigma = dailyVolatility(closes);
  const z = BAND_LEVELS[level];
  const out: BandPoint[] = [];
  const fc = data.forecast30 || [];
  for (let d = 1; d <= Math.min(horizon, fc.length); d++) {
    const mid = fc[d - 1];
    const spread = z * sigma * Math.sqrt(d);
    out.push({
      day: d,
      mid,
      low: Number((mid * Math.exp(-spread)).toFixed(2)),
      high: Number((mid * Math.exp(spread)).toFixed(2)),
    });
  }
  return out;
}

export interface BacktestSample {
  date: string;
  price: number;
  signal: 'BUY' | 'SELL' | 'HOLD';
  target: number;
  actual: number;
  lo: number;
  hi: number;
}

export interface BacktestSummary {
  samples: BacktestSample[];
  horizon: number;
  directional: { calls: number; correct: number; pct: number | null };
  baselineUpPct: number | null;
  mapePct: number | null;
  baselineMapePct: number | null;
  maeAmount: number | null;
  bandHitPct: number | null;
  holdCount: number;
  strategyAvgReturnPct: number | null;
  buyHoldAvgReturnPct: number | null;
  alphaPct: number | null;
  beatBuyHold: boolean | null;
}

export function walkForwardBacktest(data: AnalysisResult, horizon = 7, step = 3, maxSamples = 60): BacktestSummary {
  const bars = data.df;
  const n = bars.length;
  const start = 60;
  const samples: BacktestSample[] = [];

  for (let i = start; i < n - horizon; i += step) {
    try {
      const past = bars.slice(0, i + 1);
      const res = runFullAnalysis(data.displaySymbol, data.market, past, undefined, past[i].close, 0, 0);
      const band = forecastBand(res, horizon, 80);
      const b = band[horizon - 1];
      samples.push({
        date: bars[i].date.slice(0, 10),
        price: bars[i].close,
        signal: res.signal,
        target: res.forecast30[horizon - 1],
        actual: bars[i + horizon].close,
        lo: b.low,
        hi: b.high,
      });
    } catch {
    }
  }
  const used = samples.slice(-maxSamples);

  const calls = used.filter((s) => s.signal !== 'HOLD');
  const correct = calls.filter((s) => (s.signal === 'BUY' ? s.actual > s.price : s.actual < s.price)).length;
  const ups = used.filter((s) => s.actual > s.price).length;
  const mape = used.length
    ? (used.reduce((a, s) => a + Math.abs(s.actual - s.target) / s.actual, 0) / used.length) * 100
    : null;
  const maeAmount = used.length
    ? used.reduce((a, s) => a + Math.abs(s.actual - s.target), 0) / used.length
    : null;
  const inBand = used.filter((s) => s.actual >= s.lo && s.actual <= s.hi).length;

  let stratSum = 0;
  let bhSum = 0;
  for (const s of used) {
    const bhRet = s.price > 0 ? ((s.actual - s.price) / s.price) * 100 : 0;
    const stratRet = s.signal === 'BUY' ? bhRet : s.signal === 'SELL' ? -bhRet : 0;
    bhSum += bhRet;
    stratSum += stratRet;
  }
  const strategyAvgReturnPct = used.length ? stratSum / used.length : null;
  const buyHoldAvgReturnPct = used.length ? bhSum / used.length : null;
  const alphaPct =
    strategyAvgReturnPct !== null && buyHoldAvgReturnPct !== null
      ? strategyAvgReturnPct - buyHoldAvgReturnPct
      : null;

  return {
    samples: used,
    horizon,
    directional: { calls: calls.length, correct, pct: calls.length ? (correct / calls.length) * 100 : null },
    baselineUpPct: used.length ? (ups / used.length) * 100 : null,
    mapePct: mape,
    baselineMapePct: used.length ? (used.reduce((a, s) => a + Math.abs(s.actual - s.price) / s.actual, 0) / used.length) * 100 : null,
    maeAmount,
    bandHitPct: used.length ? (inBand / used.length) * 100 : null,
    holdCount: used.length - calls.length,
    strategyAvgReturnPct,
    buyHoldAvgReturnPct,
    alphaPct,
    beatBuyHold: alphaPct !== null ? alphaPct >= 0 : null,
  };
}

export interface LoggedPrediction {
  id: string;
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
    absError?: number;
    inBand: boolean;
    modelReturnPct?: number;
    buyHoldReturnPct?: number;
    beatBuyHold?: boolean;
  };
}

const LOG_BASE = 'predictx_prediction_log';
const HORIZON = 7;

export function getPredictionLog(): LoggedPrediction[] {
  try {
    return JSON.parse(localStorage.getItem(userKey(LOG_BASE)) || '[]');
  } catch {
    return [];
  }
}

function savePredictionLog(l: LoggedPrediction[]) {
  try {
    localStorage.setItem(userKey(LOG_BASE), JSON.stringify(l.slice(0, 500)));
  } catch {
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PREDICTIONS_UPDATED_EVENT));
  }
}

export function clearPredictionLog() {
  try {
    localStorage.removeItem(userKey(LOG_BASE));
  } catch {
  }
  if (typeof fetch !== 'undefined') {
    fetch('/api/predictions', {
      method: 'DELETE',
      credentials: 'include',
      headers: buildAuthHeaders(false, true),
    }).catch(() => {});
  }
}

function normalizeServerPrediction(r: any): LoggedPrediction {
  return {
    id: String(r.id),
    symbol: String(r.symbol),
    market: (r.market || 'NSE') as MarketType,
    date: String(r.date).slice(0, 10),
    price: Number(r.price),
    signal: (r.signal || 'HOLD') as 'BUY' | 'SELL' | 'HOLD',
    score: Number(r.score || 0),
    horizon: Number(r.horizon || HORIZON),
    target: Number(r.target),
    lo: Number(r.lo),
    hi: Number(r.hi),
    currencySymbol: String(r.currencySymbol || '₹'),
    ...(r.result
      ? {
          result: {
            resolvedOn: String(r.result.resolvedOn),
            actual: Number(r.result.actual),
            directionCorrect: r.result.directionCorrect === null ? null : Boolean(r.result.directionCorrect),
            errorPct: Number(r.result.errorPct || 0),
            absError: r.result.absError != null ? Number(r.result.absError) : undefined,
            inBand: Boolean(r.result.inBand),
            modelReturnPct: r.result.modelReturnPct != null ? Number(r.result.modelReturnPct) : undefined,
            buyHoldReturnPct: r.result.buyHoldReturnPct != null ? Number(r.result.buyHoldReturnPct) : undefined,
            beatBuyHold: r.result.beatBuyHold != null ? Boolean(r.result.beatBuyHold) : undefined,
          },
        }
      : {}),
  };
}

function mergePredictionLists(serverList: LoggedPrediction[], localList: LoggedPrediction[]): LoggedPrediction[] {
  const byKey = new Map<string, LoggedPrediction>();
  for (const item of [...serverList, ...localList]) {
    const k = `${item.symbol}|${item.market}|${item.date}`;
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, item);
    } else if (!existing.result && item.result) {
      byKey.set(k, item);
    }
  }
  return [...byKey.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 500);
}

async function persistPredictionToServer(entry: LoggedPrediction): Promise<void> {
  if (typeof fetch === 'undefined') return;
  try {
    await fetch('/api/predictions', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(true, true),
      body: JSON.stringify(entry),
    });
  } catch {
  }
}

export function logPrediction(a: AnalysisResult) {
  const last = a.df[a.df.length - 1];
  if (!last) return;
  const date = last.date.slice(0, 10);
  const log = getPredictionLog();
  if (log.some((p) => p.symbol === a.displaySymbol && p.market === a.market && p.date === date)) return;
  const band = forecastBand(a, HORIZON, 80)[HORIZON - 1];
  if (!band) return;
  const entry: LoggedPrediction = {
    id: `${a.displaySymbol}-${a.market}-${date}`,
    symbol: a.displaySymbol,
    market: a.market,
    date,
    price: a.latestPrice,
    signal: a.signal,
    score: a.score,
    horizon: HORIZON,
    target: band.mid,
    lo: band.low,
    hi: band.high,
    currencySymbol: a.currencySymbol,
  };
  log.unshift(entry);
  savePredictionLog(log);
  void persistPredictionToServer(entry);
}

export async function syncPredictionsFromServer(): Promise<{
  records: LoggedPrediction[];
  storageMode: 'supabase' | 'local-server' | 'local-only';
}> {
  const local = getPredictionLog();
  if (typeof fetch === 'undefined') {
    return { records: local, storageMode: 'local-only' };
  }
  try {
    const res = await fetch('/api/predictions', {
      method: 'GET',
      credentials: 'include',
      headers: buildAuthHeaders(false, true),
      cache: 'no-store',
    });
    if (!res.ok) return { records: local, storageMode: 'local-only' };
    const data = await res.json();
    const serverRecords = Array.isArray(data?.records) ? data.records.map(normalizeServerPrediction) : [];
    const merged = mergePredictionLists(serverRecords, local);

    // Push any local-only records up to DB
    const serverKeys = new Set(serverRecords.map((r: LoggedPrediction) => `${r.symbol}|${r.market}|${r.date}`));
    const unsynced = local.filter((l) => !serverKeys.has(`${l.symbol}|${l.market}|${l.date}`));
    for (const u of unsynced.slice(0, 20)) {
      await persistPredictionToServer(u);
    }

    savePredictionLog(merged);
    return {
      records: merged,
      storageMode: data?.storageMode === 'supabase' ? 'supabase' : 'local-server',
    };
  } catch {
    return { records: local, storageMode: 'local-only' };
  }
}

function buildPredictionResult(p: LoggedPrediction, actual: number, resolvedOn: string): NonNullable<LoggedPrediction['result']> {
  const buyHoldReturnPct = p.price > 0 ? ((actual - p.price) / p.price) * 100 : 0;
  const modelReturnPct = p.signal === 'BUY' ? buyHoldReturnPct : p.signal === 'SELL' ? -buyHoldReturnPct : 0;
  const absError = Math.abs(actual - p.target);
  return {
    resolvedOn,
    actual: Number(actual.toFixed(2)),
    directionCorrect: p.signal === 'HOLD' ? null : p.signal === 'BUY' ? actual > p.price : actual < p.price,
    errorPct: actual > 0 ? (absError / actual) * 100 : 0,
    absError: Number(absError.toFixed(2)),
    inBand: actual >= p.lo && actual <= p.hi,
    modelReturnPct: Number(modelReturnPct.toFixed(3)),
    buyHoldReturnPct: Number(buyHoldReturnPct.toFixed(3)),
    beatBuyHold: p.signal === 'BUY' ? buyHoldReturnPct >= 0 : modelReturnPct > buyHoldReturnPct,
  };
}

export async function resolveDuePredictions(): Promise<boolean> {
  let changed = false;

  // 1. Ask backend DB to resolve pending records first
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/predictions/resolve', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true, true),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.records)) {
          const serverRecords = data.records.map(normalizeServerPrediction);
          const merged = mergePredictionLists(serverRecords, getPredictionLog());
          savePredictionLog(merged);
          if (data.changed) changed = true;
        }
      }
    } catch {
    }
  }

  // 2. Fallback client-side resolution for any still-pending local records
  const log = getPredictionLog();
  const pending = log.filter((p) => !p.result);
  if (!pending.length) return changed;

  const bySymbol = new Map<string, LoggedPrediction[]>();
  pending.forEach((p) => {
    const k = `${p.symbol}|${p.market}`;
    bySymbol.set(k, [...(bySymbol.get(k) || []), p]);
  });

  for (const [, preds] of bySymbol) {
    const quote = await fetchLiveQuote(preds[0].symbol, preds[0].market).catch(() => null);
    if (!quote || !quote.bars?.length) continue;
    for (const p of preds) {
      const after = quote.bars.filter((b) => b.date.slice(0, 10) > p.date);
      if (after.length < p.horizon) continue;
      const bar = after[p.horizon - 1];
      p.result = buildPredictionResult(p, bar.close, bar.date.slice(0, 10));
      changed = true;
    }
  }
  if (changed) savePredictionLog(log);
  return changed;
}

export interface LiveStats {
  total: number;
  resolved: number;
  pending: number;
  directionalCalls: number;
  directionalCorrect: number;
  directionalPct: number | null;
  alwaysUpBaselinePct: number | null;
  mapePct: number | null;
  naiveFlatMapePct: number | null;
  maeAmount: number | null;
  bandHitPct: number | null;
  modelAvgReturnPct: number | null;
  buyHoldAvgReturnPct: number | null;
  alphaPct: number | null;
  beatBuyHoldCount: number;
  beatBuyHoldPct: number | null;
  beatBuyHold: boolean | null;
}

export function liveStats(log: LoggedPrediction[]): LiveStats {
  const res = log.filter((p) => p.result);
  const calls = res.filter((p) => p.result!.directionCorrect !== null);
  const correct = calls.filter((p) => p.result!.directionCorrect).length;
  const ups = res.filter((p) => p.result!.actual > p.price).length;

  let maeSum = 0;
  let flatMapeSum = 0;
  let modelRetSum = 0;
  let bhRetSum = 0;
  let beatCount = 0;

  for (const p of res) {
    const r = p.result!;
    const absErr = r.absError ?? Math.abs(r.actual - p.target);
    maeSum += absErr;
    flatMapeSum += r.actual > 0 ? (Math.abs(r.actual - p.price) / r.actual) * 100 : 0;
    const bhRet = r.buyHoldReturnPct ?? (p.price > 0 ? ((r.actual - p.price) / p.price) * 100 : 0);
    const modRet =
      r.modelReturnPct ?? (p.signal === 'BUY' ? bhRet : p.signal === 'SELL' ? -bhRet : 0);
    bhRetSum += bhRet;
    modelRetSum += modRet;
    const beat = r.beatBuyHold ?? (p.signal === 'BUY' ? bhRet >= 0 : modRet > bhRet);
    if (beat) beatCount++;
  }

  const modelAvgReturnPct = res.length ? modelRetSum / res.length : null;
  const buyHoldAvgReturnPct = res.length ? bhRetSum / res.length : null;
  const alphaPct =
    modelAvgReturnPct !== null && buyHoldAvgReturnPct !== null
      ? modelAvgReturnPct - buyHoldAvgReturnPct
      : null;

  return {
    total: log.length,
    resolved: res.length,
    pending: log.length - res.length,
    directionalCalls: calls.length,
    directionalCorrect: correct,
    directionalPct: calls.length ? (correct / calls.length) * 100 : null,
    alwaysUpBaselinePct: res.length ? (ups / res.length) * 100 : null,
    mapePct: res.length ? res.reduce((a, p) => a + p.result!.errorPct, 0) / res.length : null,
    naiveFlatMapePct: res.length ? flatMapeSum / res.length : null,
    maeAmount: res.length ? maeSum / res.length : null,
    bandHitPct: res.length ? (res.filter((p) => p.result!.inBand).length / res.length) * 100 : null,
    modelAvgReturnPct,
    buyHoldAvgReturnPct,
    alphaPct,
    beatBuyHoldCount: beatCount,
    beatBuyHoldPct: res.length ? (beatCount / res.length) * 100 : null,
    beatBuyHold: alphaPct !== null ? alphaPct >= 0 : null,
  };
}

