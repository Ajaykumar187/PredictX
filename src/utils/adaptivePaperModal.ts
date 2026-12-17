import type { AnalysisResult, MarketType, PaperAccount, PaperPendingOrder, PriceBar } from '../types';
import { runFullAnalysis } from './aiEngine';
import { storage, userKey } from './storage';
import { saveTradeForecast, directionFromSignal } from './tradeAccuracy';
import type { LiveQuoteResponse } from './stockApi';

export type MarketRegime =
  | 'Trending Up'
  | 'Range / Mean-Reverting'
  | 'High Volatility'
  | 'Downtrend';

export type HoldVerdict =
  | 'HOLD LONG-TERM'
  | 'SWING HOLD'
  | 'SHORT-TERM EXIT';

export type PlanActionCall = 'BUY NOW' | 'BUY ON DIP' | 'WAIT / AVOID';

export type PlanStatus =
  | 'AWAITING_ENTRY'
  | 'ACTIVE'
  | 'TARGET_HIT'
  | 'STOP_HIT'
  | 'TIME_EXIT'
  | 'MISSED_ENTRY';

export type PredictionOutcomeVerdict = 'PENDING' | 'CORRECT' | 'MISSED' | 'PARTIAL';

export type MarketBehaviorTag =
  | 'CLEAN_TARGET_HIT'
  | 'STOP_HUNT_REVERSAL'
  | 'PREMATURE_ENTRY'
  | 'MISSED_BREAKOUT'
  | 'TARGET_OVERSHOOT'
  | 'EARLY_REVERSAL'
  | 'HOLD_VALIDATED'
  | 'HOLD_FADE';

export interface MarketFeedbackEntry {
  id: string;
  timestamp: string;
  symbol: string;
  regime: MarketRegime;
  behaviorTag: MarketBehaviorTag;
  outcome: PredictionOutcomeVerdict;
  pnlPct: number;
  lesson: string;
  adjustmentSummary: string;
  source: 'live-paper' | 'market-replay';
}

export interface RegimeAccuracyStat {
  total: number;
  correct: number;
}

export interface AdaptiveModelCalibration {
  version: number;
  updatedAt: string;
  buyBufferAtrMult: number;
  targetAtrMult: number;
  stopAtrMult: number;
  holdBiasScore: number;
  totalFeedbackProcessed: number;
  liveEvaluatedCount: number;
  liveCorrectCount: number;
  replayEvaluatedCount: number;
  replayCorrectCount: number;
  holdCallsEvaluated: number;
  holdCallsCorrect: number;
  regimeStats: Record<MarketRegime, RegimeAccuracyStat>;
  feedbackHistory: MarketFeedbackEntry[];
}

export interface GeneratedPaperPlan {
  symbol: string;
  displaySymbol: string;
  market: MarketType;
  currencySymbol: string;
  generatedAt: string;
  currentPrice: number;
  atr14: number;
  atrPct: number;
  regime: MarketRegime;
  actionCall: PlanActionCall;
  entryType: 'MARKET' | 'LIMIT';
  buyLevel: number;
  exitLevel: number;
  stopLossLevel: number;
  expectedGainPct: number;
  riskPct: number;
  riskRewardRatio: number;
  plannedHoldDays: number;
  exitWindowLabel: string;
  exitTargetDate: string;
  holdForLong: boolean;
  holdVerdict: HoldVerdict;
  holdRationale: string;
  confidence: number;
  score: number;
  suggestedQty: number;
  reasons: string[];
  calibrationSnapshot: {
    buyBufferAtrMult: number;
    targetAtrMult: number;
    stopAtrMult: number;
    holdBiasScore: number;
  };
}

export interface PaperPredictionPlan extends GeneratedPaperPlan {
  id: string;
  qty: number;
  executedMode: 'MARKET' | 'LIMIT' | 'TRACK_ONLY';
  createdDateIso: string;
  status: PlanStatus;
  verdict: PredictionOutcomeVerdict;
  entryTriggeredAt?: string;
  entryFillPrice?: number;
  latestPrice: number;
  latestCheckedAt?: string;
  resolvedAt?: string;
  resolvedPrice?: number;
  realizedPnlPct?: number;
  holdCallCorrect?: boolean | null;
  behaviorTag?: MarketBehaviorTag;
  feedbackApplied?: boolean;
  feedbackSummary?: string;
  maxFavorablePrice?: number;
  maxAdversePrice?: number;
}

export interface MarketReplayResult {
  symbol: string;
  market: MarketType;
  currencySymbol: string;
  samplesTested: number;
  filledTrades: number;
  missedEntries: number;
  correctCalls: number;
  accuracyPct: number;
  fillRatePct: number;
  avgReturnPct: number;
  holdLongCalls: number;
  holdLongCorrect: number;
  holdLongAccuracyPct: number | null;
  behaviorCounts: Partial<Record<MarketBehaviorTag, number>>;
  calibrationBefore: AdaptiveModelCalibration;
  calibrationAfter: AdaptiveModelCalibration;
  recentLessons: MarketFeedbackEntry[];
}

const CALIBRATION_KEY_BASE = 'predictx_adaptive_paper_calibration_v1';
const PLANS_KEY_BASE = 'predictx_adaptive_paper_plans_v1';
const CALIBRATION_EVENT = 'predictx_adaptive_paper_updated';

export const DEFAULT_CALIBRATION_PARAMS = {
  buyBufferAtrMult: 0.45,
  targetAtrMult: 2.1,
  stopAtrMult: 1.2,
  holdBiasScore: 0,
} as const;

const clamp = (val: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, val));

const round2 = (val: number): number => Number(val.toFixed(2));

export function createDefaultCalibration(): AdaptiveModelCalibration {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    buyBufferAtrMult: DEFAULT_CALIBRATION_PARAMS.buyBufferAtrMult,
    targetAtrMult: DEFAULT_CALIBRATION_PARAMS.targetAtrMult,
    stopAtrMult: DEFAULT_CALIBRATION_PARAMS.stopAtrMult,
    holdBiasScore: DEFAULT_CALIBRATION_PARAMS.holdBiasScore,
    totalFeedbackProcessed: 0,
    liveEvaluatedCount: 0,
    liveCorrectCount: 0,
    replayEvaluatedCount: 0,
    replayCorrectCount: 0,
    holdCallsEvaluated: 0,
    holdCallsCorrect: 0,
    regimeStats: {
      'Trending Up': { total: 0, correct: 0 },
      'Range / Mean-Reverting': { total: 0, correct: 0 },
      'High Volatility': { total: 0, correct: 0 },
      Downtrend: { total: 0, correct: 0 },
    },
    feedbackHistory: [],
  };
}

export function getAdaptiveCalibration(): AdaptiveModelCalibration {
  try {
    const raw = localStorage.getItem(userKey(CALIBRATION_KEY_BASE));
    if (!raw) return createDefaultCalibration();
    const parsed = JSON.parse(raw) as Partial<AdaptiveModelCalibration>;
    const def = createDefaultCalibration();
    return {
      ...def,
      ...parsed,
      regimeStats: {
        ...def.regimeStats,
        ...(parsed.regimeStats || {}),
      },
      feedbackHistory: Array.isArray(parsed.feedbackHistory)
        ? parsed.feedbackHistory.slice(0, 40)
        : [],
    };
  } catch {
    return createDefaultCalibration();
  }
}

export function saveAdaptiveCalibration(cal: AdaptiveModelCalibration): void {
  try {
    localStorage.setItem(
      userKey(CALIBRATION_KEY_BASE),
      JSON.stringify({
        ...cal,
        updatedAt: new Date().toISOString(),
        feedbackHistory: cal.feedbackHistory.slice(0, 40),
      })
    );
  } catch {
  }
  window.dispatchEvent(new Event(CALIBRATION_EVENT));
}

export function resetAdaptiveCalibration(): AdaptiveModelCalibration {
  const fresh = createDefaultCalibration();
  saveAdaptiveCalibration(fresh);
  return fresh;
}

export function getPaperPredictionPlans(): PaperPredictionPlan[] {
  try {
    const raw = localStorage.getItem(userKey(PLANS_KEY_BASE));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePaperPredictionPlans(plans: PaperPredictionPlan[]): void {
  try {
    localStorage.setItem(userKey(PLANS_KEY_BASE), JSON.stringify(plans.slice(0, 150)));
  } catch {
  }
  window.dispatchEvent(new Event(CALIBRATION_EVENT));
}

export function subscribeAdaptivePaperUpdates(cb: () => void): () => void {
  window.addEventListener(CALIBRATION_EVENT, cb);
  return () => window.removeEventListener(CALIBRATION_EVENT, cb);
}

export function computeAtr14(bars: PriceBar[]): number {
  if (!bars || bars.length < 2) return 0;
  const start = Math.max(1, bars.length - 20);
  const trs: number[] = [];
  for (let i = start; i < bars.length; i++) {
    const curr = bars[i];
    const prevClose = bars[i - 1].close;
    const high = Number.isFinite(curr.high) && curr.high > 0 ? curr.high : curr.close;
    const low = Number.isFinite(curr.low) && curr.low > 0 ? curr.low : curr.close;
    const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    if (Number.isFinite(tr) && tr > 0) trs.push(tr);
  }
  if (trs.length === 0) return bars[bars.length - 1].close * 0.015;
  const slice = trs.slice(-14);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function addTradingDays(baseDateIso: string, tradingDays: number): string {
  const d = new Date(`${baseDateIso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    now.setDate(now.getDate() + Math.ceil(tradingDays * 1.4));
    return now.toISOString().slice(0, 10);
  }
  let added = 0;
  while (added < tradingDays) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function detectMarketRegime(analysis: AnalysisResult): MarketRegime {
  const df = analysis.df;
  const last = df[df.length - 1];
  const price = analysis.latestPrice;
  const annVol = analysis.risk?.annual_volatility_pct ?? 25;

  if (annVol >= 38) return 'High Volatility';

  const above50 = last?.sma50 !== undefined ? price > last.sma50 : analysis.score >= 15;
  const above200 = last?.sma200 !== undefined ? price > last.sma200 : analysis.score >= 10;
  const macdPos =
    last?.macd !== undefined && last?.macdSignal !== undefined
      ? last.macd > last.macdSignal
      : analysis.score >= 0;

  if (above50 && above200 && (macdPos || analysis.score >= 15)) return 'Trending Up';
  if (!above50 && !above200 && analysis.score <= -15) return 'Downtrend';
  return 'Range / Mean-Reverting';
}

export function generateAdaptivePaperPlan(
  analysis: AnalysisResult,
  calibration: AdaptiveModelCalibration,
  availableCash = 1_000_000
): GeneratedPaperPlan {
  const df = analysis.df;
  const last = df[df.length - 1];
  const price = analysis.latestPrice;
  const atr = Math.max(computeAtr14(df), price * 0.008);
  const atrPct = price > 0 ? (atr / price) * 100 : 1.5;
  const regime = detectMarketRegime(analysis);

  const recentWindow = df.slice(-20);
  const recentLow = Math.min(...recentWindow.map((b) => (b.low > 0 ? b.low : b.close)));
  const recentHigh = Math.max(...recentWindow.map((b) => (b.high > 0 ? b.high : b.close)));
  const rsi = last?.rsi14 ?? 50;
  const sma20 = last?.sma20;
  const sma50 = last?.sma50;
  const sma200 = last?.sma200;

  let effectiveBuyMult = calibration.buyBufferAtrMult;
  if (regime === 'High Volatility') effectiveBuyMult *= 1.15;
  if (regime === 'Downtrend') effectiveBuyMult *= 1.35;
  if (rsi < 35) effectiveBuyMult *= 0.55;
  if (rsi > 68) effectiveBuyMult *= 1.25;

  const rawPullbackBuy = price - effectiveBuyMult * atr;
  const structuralAnchor =
    sma20 && sma20 < price && sma20 > price - 2.2 * atr
      ? (rawPullbackBuy * 0.65 + sma20 * 0.35)
      : rawPullbackBuy;

  const minFloor = Math.max(recentLow * 0.985, price * 0.91);
  const buyLevel = round2(clamp(structuralAnchor, minFloor, price));

  const pullbackPct = price > 0 ? ((price - buyLevel) / price) * 100 : 0;
  const entryType: 'MARKET' | 'LIMIT' = pullbackPct <= 0.45 && analysis.score >= 10 ? 'MARKET' : 'LIMIT';

  const effectiveStopMult =
    regime === 'High Volatility' ? calibration.stopAtrMult * 1.15 : calibration.stopAtrMult;
  const effectiveTargetMult =
    regime === 'Trending Up'
      ? calibration.targetAtrMult * 1.12
      : regime === 'Downtrend'
        ? calibration.targetAtrMult * 0.85
        : calibration.targetAtrMult;

  const stopLossLevel = round2(Math.max(buyLevel * 0.85, buyLevel - effectiveStopMult * atr));
  const atrTarget = buyLevel + effectiveTargetMult * atr;
  const forecast7 = analysis.forecast7d?.[analysis.forecast7d.length - 1] ?? atrTarget;
  const forecast15 = analysis.forecast30?.[14] ?? forecast7;
  const blendedTarget =
    forecast15 > buyLevel * 1.01
      ? atrTarget * 0.72 + Math.min(forecast15, buyLevel + 4.5 * atr) * 0.28
      : atrTarget;
  const exitLevel = round2(Math.max(buyLevel + 1.2 * (buyLevel - stopLossLevel), blendedTarget));

  const expectedGainPct = buyLevel > 0 ? round2(((exitLevel - buyLevel) / buyLevel) * 100) : 0;
  const riskPct = buyLevel > 0 ? round2(((buyLevel - stopLossLevel) / buyLevel) * 100) : 0;
  const riskRewardRatio =
    buyLevel > stopLossLevel ? round2((exitLevel - buyLevel) / (buyLevel - stopLossLevel)) : 1.5;

  let holdScore = calibration.holdBiasScore;
  const above50 = sma50 !== undefined ? price > sma50 : false;
  const above200 = sma200 !== undefined ? price > sma200 : false;
  const goldenCross = sma50 !== undefined && sma200 !== undefined ? sma50 > sma200 : false;

  if (above200) holdScore += 22;
  else holdScore -= 18;
  if (above50) holdScore += 14;
  else holdScore -= 10;
  if (goldenCross) holdScore += 15;
  if (analysis.score >= 25) holdScore += 14;
  else if (analysis.score <= -20) holdScore -= 20;
  if (analysis.risk.annual_volatility_pct < 28) holdScore += 10;
  else if (analysis.risk.annual_volatility_pct > 42) holdScore -= 15;
  if (rsi > 72) holdScore -= 12;

  let holdVerdict: HoldVerdict;
  let holdForLong: boolean;
  let plannedHoldDays: number;
  let exitWindowLabel: string;
  let holdRationale: string;

  if (holdScore >= 26) {
    holdVerdict = 'HOLD LONG-TERM';
    holdForLong = true;
    plannedHoldDays = 20;
    exitWindowLabel = '15–25 trading sessions (Positional / Hold Long)';
    holdRationale =
      'Price structure is aligned above key long-term moving averages with controlled volatility — trail stop-loss and hold beyond initial target.';
  } else if (holdScore >= -5) {
    holdVerdict = 'SWING HOLD';
    holdForLong = false;
    plannedHoldDays = 8;
    exitWindowLabel = '5–10 trading sessions (Swing Exit)';
    holdRationale =
      'Momentum supports a multi-day swing toward resistance, but long-term trend conviction is moderate — book profits near the exit level.';
  } else {
    holdVerdict = 'SHORT-TERM EXIT';
    holdForLong = false;
    plannedHoldDays = 4;
    exitWindowLabel = '2–5 trading sessions (Quick Exit / Do Not Hold Long)';
    holdRationale =
      'Weak trend alignment or elevated volatility increases give-back risk — exit strictly at target or time-stop rather than holding long.';
  }

  let actionCall: PlanActionCall = 'BUY ON DIP';
  if (analysis.score <= -20 || (regime === 'Downtrend' && rsi > 45)) {
    actionCall = 'WAIT / AVOID';
  } else if (entryType === 'MARKET' && analysis.score >= 15) {
    actionCall = 'BUY NOW';
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const exitTargetDate = addTradingDays(todayIso, plannedHoldDays);

  const regStat = calibration.regimeStats[regime];
  let confidence = analysis.confidence || 58;
  if (regStat && regStat.total >= 4) {
    const regAcc = (regStat.correct / regStat.total) * 100;
    confidence = confidence * 0.55 + regAcc * 0.45;
  }
  if (actionCall === 'WAIT / AVOID') confidence = Math.min(confidence, 52);
  confidence = round2(clamp(confidence, 35, 92));

  const riskBudget = Math.max(2000, availableCash * 0.015);
  const perShareRisk = Math.max(buyLevel - stopLossLevel, buyLevel * 0.015);
  const byRisk = Math.floor(riskBudget / perShareRisk);
  const byAllocation = Math.floor((availableCash * 0.18) / Math.max(buyLevel, 1));
  const suggestedQty = Math.max(1, Math.min(byRisk, byAllocation));

  const reasons: string[] = [
    `Buy level ${analysis.currencySymbol}${buyLevel.toFixed(2)} is set ${pullbackPct.toFixed(2)}% below LTP using calibrated ${calibration.buyBufferAtrMult.toFixed(2)}× ATR (${analysis.currencySymbol}${atr.toFixed(2)}) pullback support.`,
    `Exit level ${analysis.currencySymbol}${exitLevel.toFixed(2)} (+${expectedGainPct.toFixed(2)}%) vs Stop-Loss ${analysis.currencySymbol}${stopLossLevel.toFixed(2)} (-${riskPct.toFixed(2)}%) yields a 1:${riskRewardRatio.toFixed(2)} reward-to-risk setup (20D range ${analysis.currencySymbol}${recentLow.toFixed(0)}–${analysis.currencySymbol}${recentHigh.toFixed(0)}).`,
    `Regime classified as ${regime} (RSI ${rsi.toFixed(1)}, Vol ${analysis.risk.annual_volatility_pct.toFixed(1)}%) → ${holdVerdict}${calibration.totalFeedbackProcessed > 0 ? ` (informed by ${calibration.totalFeedbackProcessed} market feedback samples)` : ''}.`,
  ];

  return {
    symbol: analysis.symbol,
    displaySymbol: analysis.displaySymbol,
    market: analysis.market,
    currencySymbol: analysis.currencySymbol,
    generatedAt: new Date().toISOString(),
    currentPrice: round2(price),
    atr14: round2(atr),
    atrPct: round2(atrPct),
    regime,
    actionCall,
    entryType,
    buyLevel,
    exitLevel,
    stopLossLevel,
    expectedGainPct,
    riskPct,
    riskRewardRatio,
    plannedHoldDays,
    exitWindowLabel,
    exitTargetDate,
    holdForLong,
    holdVerdict,
    holdRationale,
    confidence,
    score: analysis.score,
    suggestedQty,
    reasons,
    calibrationSnapshot: {
      buyBufferAtrMult: calibration.buyBufferAtrMult,
      targetAtrMult: calibration.targetAtrMult,
      stopAtrMult: calibration.stopAtrMult,
      holdBiasScore: calibration.holdBiasScore,
    },
  };
}

export function deployPlanToPaperTrading(
  generated: GeneratedPaperPlan,
  qty: number,
  executionChoice: 'LIMIT_BUY_LEVEL' | 'MARKET_NOW'
): { ok: boolean; message: string; plan?: PaperPredictionPlan; account?: PaperAccount } {
  const safeQty = Math.max(1, Math.floor(qty));
  const acc = storage.getPaperAccount();
  const nowIso = new Date().toISOString();
  const sym = generated.displaySymbol.toUpperCase();
  const execPrice =
    executionChoice === 'MARKET_NOW' ? generated.currentPrice : generated.buyLevel;
  const orderValue = safeQty * execPrice;

  if (orderValue > acc.cash) {
    return {
      ok: false,
      message: `Insufficient paper cash (${generated.currencySymbol}${acc.cash.toLocaleString('en-IN', { maximumFractionDigits: 0 })} available, need ${generated.currencySymbol}${orderValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}). Reduce quantity.`,
    };
  }

  let nextAcc: PaperAccount = acc;

  if (executionChoice === 'MARKET_NOW' || generated.currentPrice <= generated.buyLevel * 1.002) {
    const fillPx = generated.currentPrice;
    const total = safeQty * fillPx;
    const existing = acc.positions[sym];
    const newQty = (existing?.quantity || 0) + safeQty;
    const newAvg = ((existing?.quantity || 0) * (existing?.avgPrice || 0) + total) / newQty;

    nextAcc = {
      ...acc,
      cash: acc.cash - total,
      positions: {
        ...acc.positions,
        [sym]: {
          quantity: newQty,
          avgPrice: newAvg,
          market: generated.market,
          product: generated.holdForLong ? 'CNC' : 'MIS',
          stopLoss: generated.stopLossLevel,
          target: generated.exitLevel,
        },
      },
      history: [
        {
          id: `tx-model-${Date.now()}`,
          date: nowIso.slice(0, 10),
          timestamp: nowIso,
          market: generated.market,
          product: generated.holdForLong ? 'CNC' : 'MIS',
          orderType: 'MARKET',
          type: 'BUY',
          symbol: sym,
          shares: safeQty,
          price: fillPx,
          total,
        },
        ...(acc.history || []),
      ],
    };
    storage.savePaperAccount(nextAcc);

    saveTradeForecast({
      segment: 'Equity',
      instrument: sym,
      symbol: sym,
      market: generated.market,
      tradeSide: 'LONG',
      entryPrice: fillPx,
      openedAt: nowIso,
      predictedSignal: generated.actionCall === 'WAIT / AVOID' ? 'HOLD' : 'BUY',
      predictedDirection: directionFromSignal(
        generated.actionCall === 'WAIT / AVOID' ? 'HOLD' : 'BUY'
      ),
      predictedTarget: generated.exitLevel,
      predictedMovePct: generated.expectedGainPct,
      confidence: generated.confidence,
      score: generated.score,
      userStopLoss: generated.stopLossLevel,
      userTarget: generated.exitLevel,
      summary: `Adaptive Model ${generated.actionCall} (${generated.holdVerdict}) · Buy ${generated.currencySymbol}${fillPx.toFixed(2)} → Exit ${generated.currencySymbol}${generated.exitLevel.toFixed(2)} by ${generated.exitTargetDate}`,
      reasons: generated.reasons,
      source: 'pre-trade-model',
    });

    const plan: PaperPredictionPlan = {
      ...generated,
      id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      qty: safeQty,
      executedMode: 'MARKET',
      createdDateIso: nowIso.slice(0, 10),
      status: 'ACTIVE',
      verdict: 'PENDING',
      entryTriggeredAt: nowIso,
      entryFillPrice: fillPx,
      latestPrice: fillPx,
      latestCheckedAt: nowIso,
      maxFavorablePrice: fillPx,
      maxAdversePrice: fillPx,
    };

    const allPlans = [plan, ...getPaperPredictionPlans()];
    savePaperPredictionPlans(allPlans);

    return {
      ok: true,
      message: `Executed paper BUY of ${safeQty} ${sym} at ${generated.currencySymbol}${fillPx.toFixed(2)} with Target ${generated.currencySymbol}${generated.exitLevel.toFixed(2)} & SL ${generated.currencySymbol}${generated.stopLossLevel.toFixed(2)}.`,
      plan,
      account: nextAcc,
    };
  }

  const pendingOrder: PaperPendingOrder = {
    id: `po-model-${Date.now()}`,
    createdAt: nowIso,
    symbol: sym,
    market: generated.market,
    type: 'BUY',
    product: generated.holdForLong ? 'CNC' : 'MIS',
    orderType: 'LIMIT',
    shares: safeQty,
    limitPrice: generated.buyLevel,
    stopLoss: generated.stopLossLevel,
    target: generated.exitLevel,
  };

  nextAcc = {
    ...acc,
    pendingOrders: [pendingOrder, ...(acc.pendingOrders || [])],
  };
  storage.savePaperAccount(nextAcc);

  const plan: PaperPredictionPlan = {
    ...generated,
    id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    qty: safeQty,
    executedMode: 'LIMIT',
    createdDateIso: nowIso.slice(0, 10),
    status: 'AWAITING_ENTRY',
    verdict: 'PENDING',
    latestPrice: generated.currentPrice,
    latestCheckedAt: nowIso,
    maxFavorablePrice: generated.currentPrice,
    maxAdversePrice: generated.currentPrice,
  };

  const allPlans = [plan, ...getPaperPredictionPlans()];
  savePaperPredictionPlans(allPlans);

  return {
    ok: true,
    message: `Queued paper LIMIT BUY for ${safeQty} ${sym} at Buy Level ${generated.currencySymbol}${generated.buyLevel.toFixed(2)} (Target ${generated.currencySymbol}${generated.exitLevel.toFixed(2)}, SL ${generated.currencySymbol}${generated.stopLossLevel.toFixed(2)}).`,
    plan,
    account: nextAcc,
  };
}

export function applyBehaviorFeedback(
  cal: AdaptiveModelCalibration,
  input: {
    symbol: string;
    regime: MarketRegime;
    behaviorTag: MarketBehaviorTag;
    outcome: PredictionOutcomeVerdict;
    pnlPct: number;
    holdCallCorrect: boolean | null;
    source: 'live-paper' | 'market-replay';
    lesson: string;
  }
): { next: AdaptiveModelCalibration; entry: MarketFeedbackEntry } {
  const stepScale = input.source === 'live-paper' ? 1.0 : 0.45;
  let buyBuf = cal.buyBufferAtrMult;
  let tgtMult = cal.targetAtrMult;
  let stopMult = cal.stopAtrMult;
  let holdBias = cal.holdBiasScore;
  let adjustmentSummary = 'Parameters validated by market behavior';

  switch (input.behaviorTag) {
    case 'STOP_HUNT_REVERSAL':
      stopMult = clamp(stopMult + 0.14 * stepScale, 0.75, 2.25);
      adjustmentSummary = `Widened stop buffer (${cal.stopAtrMult.toFixed(2)}× → ${stopMult.toFixed(2)}× ATR) to absorb whipsaws`;
      break;
    case 'PREMATURE_ENTRY':
      buyBuf = clamp(buyBuf + 0.12 * stepScale, 0.15, 1.25);
      stopMult = clamp(stopMult - 0.05 * stepScale, 0.75, 2.25);
      adjustmentSummary = `Deepened buy dip level (${cal.buyBufferAtrMult.toFixed(2)}× → ${buyBuf.toFixed(2)}× ATR)`;
      break;
    case 'MISSED_BREAKOUT':
      buyBuf = clamp(buyBuf - 0.11 * stepScale, 0.15, 1.25);
      adjustmentSummary = `Tightened buy entry closer to LTP (${cal.buyBufferAtrMult.toFixed(2)}× → ${buyBuf.toFixed(2)}× ATR)`;
      break;
    case 'EARLY_REVERSAL':
      tgtMult = clamp(tgtMult - 0.16 * stepScale, 1.15, 3.6);
      holdBias = clamp(holdBias - 3.5 * stepScale, -22, 22);
      adjustmentSummary = `Tightened exit target (${cal.targetAtrMult.toFixed(2)}× → ${tgtMult.toFixed(2)}× ATR) & shortened hold bias`;
      break;
    case 'TARGET_OVERSHOOT':
      tgtMult = clamp(tgtMult + 0.14 * stepScale, 1.15, 3.6);
      holdBias = clamp(holdBias + 3.0 * stepScale, -22, 22);
      adjustmentSummary = `Raised exit target (${cal.targetAtrMult.toFixed(2)}× → ${tgtMult.toFixed(2)}× ATR) & boosted hold-long bias`;
      break;
    case 'HOLD_VALIDATED':
      holdBias = clamp(holdBias + 2.5 * stepScale, -22, 22);
      adjustmentSummary = `Reinforced hold-long threshold (bias ${holdBias >= 0 ? '+' : ''}${holdBias.toFixed(1)})`;
      break;
    case 'HOLD_FADE':
      holdBias = clamp(holdBias - 4.0 * stepScale, -22, 22);
      tgtMult = clamp(tgtMult - 0.1 * stepScale, 1.15, 3.6);
      adjustmentSummary = `Shifted toward faster swing exits (hold bias ${holdBias >= 0 ? '+' : ''}${holdBias.toFixed(1)})`;
      break;
    case 'CLEAN_TARGET_HIT':
    default:
      tgtMult = clamp(tgtMult + 0.04 * stepScale, 1.15, 3.6);
      adjustmentSummary = `Confirmed buy/exit calibration (${cal.targetAtrMult.toFixed(2)}× → ${tgtMult.toFixed(2)}× ATR)`;
      break;
  }

  const isCorrect = input.outcome === 'CORRECT';
  const prevReg = cal.regimeStats[input.regime] || { total: 0, correct: 0 };

  const entry: MarketFeedbackEntry = {
    id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    symbol: input.symbol,
    regime: input.regime,
    behaviorTag: input.behaviorTag,
    outcome: input.outcome,
    pnlPct: round2(input.pnlPct),
    lesson: input.lesson,
    adjustmentSummary,
    source: input.source,
  };

  const next: AdaptiveModelCalibration = {
    ...cal,
    updatedAt: new Date().toISOString(),
    buyBufferAtrMult: round2(buyBuf),
    targetAtrMult: round2(tgtMult),
    stopAtrMult: round2(stopMult),
    holdBiasScore: round2(holdBias),
    totalFeedbackProcessed: cal.totalFeedbackProcessed + 1,
    liveEvaluatedCount:
      cal.liveEvaluatedCount + (input.source === 'live-paper' ? 1 : 0),
    liveCorrectCount:
      cal.liveCorrectCount + (input.source === 'live-paper' && isCorrect ? 1 : 0),
    replayEvaluatedCount:
      cal.replayEvaluatedCount + (input.source === 'market-replay' ? 1 : 0),
    replayCorrectCount:
      cal.replayCorrectCount + (input.source === 'market-replay' && isCorrect ? 1 : 0),
    holdCallsEvaluated:
      cal.holdCallsEvaluated + (input.holdCallCorrect !== null ? 1 : 0),
    holdCallsCorrect:
      cal.holdCallsCorrect + (input.holdCallCorrect === true ? 1 : 0),
    regimeStats: {
      ...cal.regimeStats,
      [input.regime]: {
        total: prevReg.total + 1,
        correct: prevReg.correct + (isCorrect ? 1 : 0),
      },
    },
    feedbackHistory: [entry, ...cal.feedbackHistory].slice(0, 40),
  };

  return { next, entry };
}

export function evaluatePlanAgainstLiveQuote(
  plan: PaperPredictionPlan,
  quote: Pick<LiveQuoteResponse, 'latestPrice' | 'bars'>,
  calibration: AdaptiveModelCalibration,
  forceCloseNow = false
): { updatedPlan: PaperPredictionPlan; updatedCalibration: AdaptiveModelCalibration; changed: boolean } {
  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);
  const livePx = quote.latestPrice > 0 ? quote.latestPrice : plan.latestPrice;

  if (
    plan.status === 'TARGET_HIT' ||
    plan.status === 'STOP_HIT' ||
    plan.status === 'TIME_EXIT' ||
    plan.status === 'MISSED_ENTRY'
  ) {
    return { updatedPlan: plan, updatedCalibration: calibration, changed: false };
  }

  let nextPlan: PaperPredictionPlan = {
    ...plan,
    latestPrice: round2(livePx),
    latestCheckedAt: nowIso,
    maxFavorablePrice: Math.max(plan.maxFavorablePrice ?? livePx, livePx),
    maxAdversePrice: Math.min(plan.maxAdversePrice ?? livePx, livePx),
  };
  let nextCal = calibration;

  const afterBars: PriceBar[] = (quote.bars || []).filter(
    (b: PriceBar) => b.date.slice(0, 10) >= plan.createdDateIso
  );

  if (nextPlan.status === 'AWAITING_ENTRY') {
    const touchedBuy =
      livePx <= nextPlan.buyLevel ||
      afterBars.some((b: PriceBar) => (b.low > 0 ? b.low : b.close) <= nextPlan.buyLevel);

    if (touchedBuy) {
      nextPlan.status = 'ACTIVE';
      nextPlan.entryTriggeredAt = nowIso;
      nextPlan.entryFillPrice = nextPlan.buyLevel;
    } else if (
      livePx >= nextPlan.exitLevel ||
      todayIso > nextPlan.exitTargetDate ||
      forceCloseNow
    ) {
      const ranAway = livePx >= nextPlan.exitLevel * 0.985;
      nextPlan.status = 'MISSED_ENTRY';
      nextPlan.verdict = ranAway ? 'MISSED' : 'PARTIAL';
      nextPlan.resolvedAt = nowIso;
      nextPlan.resolvedPrice = round2(livePx);
      nextPlan.realizedPnlPct = 0;
      nextPlan.behaviorTag = ranAway ? 'MISSED_BREAKOUT' : 'EARLY_REVERSAL';
      nextPlan.holdCallCorrect = null;

      if (!nextPlan.feedbackApplied) {
        const fb = applyBehaviorFeedback(nextCal, {
          symbol: nextPlan.displaySymbol,
          regime: nextPlan.regime,
          behaviorTag: nextPlan.behaviorTag,
          outcome: nextPlan.verdict,
          pnlPct: 0,
          holdCallCorrect: null,
          source: 'live-paper',
          lesson: ranAway
            ? `${nextPlan.displaySymbol} rallied to ${nextPlan.currencySymbol}${livePx.toFixed(2)} without pulling back to Buy Level ${nextPlan.currencySymbol}${nextPlan.buyLevel.toFixed(2)}.`
            : `${nextPlan.displaySymbol} expired without filling the Buy Level ${nextPlan.currencySymbol}${nextPlan.buyLevel.toFixed(2)}.`,
        });
        nextCal = fb.next;
        nextPlan.feedbackApplied = true;
        nextPlan.feedbackSummary = fb.entry.adjustmentSummary;
      }
      return { updatedPlan: nextPlan, updatedCalibration: nextCal, changed: true };
    }
  }

  if (nextPlan.status === 'ACTIVE') {
    const entryPx = nextPlan.entryFillPrice ?? nextPlan.buyLevel;
    const maxHigh = Math.max(
      livePx,
      nextPlan.maxFavorablePrice ?? livePx,
      ...afterBars.map((b: PriceBar) => (b.high > 0 ? b.high : b.close))
    );
    const minLow = Math.min(
      livePx,
      nextPlan.maxAdversePrice ?? livePx,
      ...afterBars.map((b: PriceBar) => (b.low > 0 ? b.low : b.close))
    );
    nextPlan.maxFavorablePrice = round2(maxHigh);
    nextPlan.maxAdversePrice = round2(minLow);

    const hitTarget = livePx >= nextPlan.exitLevel || maxHigh >= nextPlan.exitLevel;
    const hitStop = livePx <= nextPlan.stopLossLevel || minLow <= nextPlan.stopLossLevel;
    const expired = todayIso >= nextPlan.exitTargetDate;

    if (hitTarget || hitStop || expired || forceCloseNow) {
      let resolvedPx = livePx;
      let status: PlanStatus = 'TIME_EXIT';
      if (hitTarget && !hitStop) {
        status = 'TARGET_HIT';
        resolvedPx = Math.max(nextPlan.exitLevel, livePx);
      } else if (hitStop && !hitTarget) {
        status = 'STOP_HIT';
        resolvedPx = nextPlan.stopLossLevel;
      } else if (hitTarget && hitStop) {
        status = livePx >= entryPx ? 'TARGET_HIT' : 'STOP_HIT';
        resolvedPx = status === 'TARGET_HIT' ? nextPlan.exitLevel : nextPlan.stopLossLevel;
      }

      const pnlPct = entryPx > 0 ? round2(((resolvedPx - entryPx) / entryPx) * 100) : 0;
      const verdict: PredictionOutcomeVerdict =
        status === 'TARGET_HIT' || pnlPct >= 0.4
          ? 'CORRECT'
          : status === 'STOP_HIT' || pnlPct <= -0.4
            ? 'MISSED'
            : 'PARTIAL';

      let behaviorTag: MarketBehaviorTag = 'CLEAN_TARGET_HIT';
      const targetDist = Math.max(nextPlan.exitLevel - entryPx, 0.01);
      const peakProgress = (maxHigh - entryPx) / targetDist;

      if (status === 'TARGET_HIT') {
        behaviorTag =
          livePx > nextPlan.exitLevel * 1.02 ? 'TARGET_OVERSHOOT' : 'CLEAN_TARGET_HIT';
      } else if (status === 'STOP_HIT') {
        if (livePx > entryPx * 1.005) {
          behaviorTag = 'STOP_HUNT_REVERSAL';
        } else if (peakProgress >= 0.55) {
          behaviorTag = 'EARLY_REVERSAL';
        } else {
          behaviorTag = 'PREMATURE_ENTRY';
        }
      } else {
        if (pnlPct >= 0.5) {
          behaviorTag = nextPlan.holdForLong ? 'HOLD_VALIDATED' : 'CLEAN_TARGET_HIT';
        } else if (peakProgress >= 0.55) {
          behaviorTag = 'EARLY_REVERSAL';
        } else {
          behaviorTag = nextPlan.holdForLong ? 'HOLD_FADE' : 'PREMATURE_ENTRY';
        }
      }

      const holdCallCorrect = nextPlan.holdForLong
        ? pnlPct > 0.5
        : status === 'TARGET_HIT' || livePx <= maxHigh * 0.99;

      const lessonMap: Record<MarketBehaviorTag, string> = {
        CLEAN_TARGET_HIT: `${nextPlan.displaySymbol} filled at ${nextPlan.currencySymbol}${entryPx.toFixed(2)} and hit exit target ${nextPlan.currencySymbol}${nextPlan.exitLevel.toFixed(2)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%).`,
        TARGET_OVERSHOOT: `${nextPlan.displaySymbol} surged past target ${nextPlan.currencySymbol}${nextPlan.exitLevel.toFixed(2)} to ${nextPlan.currencySymbol}${livePx.toFixed(2)} — trend had extra runway.`,
        STOP_HUNT_REVERSAL: `${nextPlan.displaySymbol} briefly wicked below stop ${nextPlan.currencySymbol}${nextPlan.stopLossLevel.toFixed(2)} before rebounding to ${nextPlan.currencySymbol}${livePx.toFixed(2)}.`,
        PREMATURE_ENTRY: `${nextPlan.displaySymbol} broke lower right after entry at ${nextPlan.currencySymbol}${entryPx.toFixed(2)} (${pnlPct.toFixed(2)}%).`,
        EARLY_REVERSAL: `${nextPlan.displaySymbol} moved ${(peakProgress * 100).toFixed(0)}% toward target then reversed before exit.`,
        MISSED_BREAKOUT: `${nextPlan.displaySymbol} broke out without revisiting the Buy Level.`,
        HOLD_VALIDATED: `${nextPlan.displaySymbol} sustained gains (+${pnlPct.toFixed(2)}%) through the hold window.`,
        HOLD_FADE: `${nextPlan.displaySymbol} faded during the extended hold (${pnlPct.toFixed(2)}%) — shorter exit preferred.`,
      };

      nextPlan.status = status;
      nextPlan.verdict = verdict;
      nextPlan.resolvedAt = nowIso;
      nextPlan.resolvedPrice = round2(resolvedPx);
      nextPlan.realizedPnlPct = pnlPct;
      nextPlan.behaviorTag = behaviorTag;
      nextPlan.holdCallCorrect = holdCallCorrect;

      if (!nextPlan.feedbackApplied) {
        const fb = applyBehaviorFeedback(nextCal, {
          symbol: nextPlan.displaySymbol,
          regime: nextPlan.regime,
          behaviorTag,
          outcome: verdict,
          pnlPct,
          holdCallCorrect,
          source: 'live-paper',
          lesson: lessonMap[behaviorTag],
        });
        nextCal = fb.next;
        nextPlan.feedbackApplied = true;
        nextPlan.feedbackSummary = fb.entry.adjustmentSummary;
      }

      return { updatedPlan: nextPlan, updatedCalibration: nextCal, changed: true };
    }
  }

  return { updatedPlan: nextPlan, updatedCalibration: nextCal, changed: true };
}

export function runHistoricalMarketReplayAndCalibrate(
  analysis: AnalysisResult,
  initialCalibration: AdaptiveModelCalibration,
  maxSamples = 18
): MarketReplayResult {
  const bars = analysis.df;
  const n = bars.length;
  const calibrationBefore = {
    ...initialCalibration,
    regimeStats: { ...initialCalibration.regimeStats },
    feedbackHistory: [...initialCalibration.feedbackHistory],
  };

  let workingCal = {
    ...initialCalibration,
    regimeStats: {
      'Trending Up': { ...initialCalibration.regimeStats['Trending Up'] },
      'Range / Mean-Reverting': { ...initialCalibration.regimeStats['Range / Mean-Reverting'] },
      'High Volatility': { ...initialCalibration.regimeStats['High Volatility'] },
      Downtrend: { ...initialCalibration.regimeStats.Downtrend },
    },
    feedbackHistory: [...initialCalibration.feedbackHistory],
  };

  const horizonCap = 12;
  const startIdx = Math.max(60, n - maxSamples * 6 - horizonCap);
  const step = Math.max(4, Math.floor((n - horizonCap - startIdx) / Math.max(maxSamples, 1)));

  let samplesTested = 0;
  let filledTrades = 0;
  let missedEntries = 0;
  let correctCalls = 0;
  let pnlSum = 0;
  let holdLongCalls = 0;
  let holdLongCorrect = 0;
  const behaviorCounts: Partial<Record<MarketBehaviorTag, number>> = {};
  const recentLessons: MarketFeedbackEntry[] = [];

  for (let i = startIdx; i < n - horizonCap && samplesTested < maxSamples; i += step) {
    try {
      const slice = bars.slice(0, i + 1);
      const histAnalysis = runFullAnalysis(
        analysis.displaySymbol,
        analysis.market,
        slice,
        analysis.info,
        slice[slice.length - 1].close,
        0,
        0
      );

      const plan = generateAdaptivePaperPlan(histAnalysis, workingCal, 1_000_000);
      if (plan.actionCall === 'WAIT / AVOID') continue;

      samplesTested++;
      const holdWindow = Math.min(plan.plannedHoldDays, n - 1 - i);
      const futureBars = bars.slice(i + 1, i + 1 + holdWindow);
      if (futureBars.length < 2) continue;

      let fillBarIdx = -1;
      let fillPx = plan.buyLevel;

      if (plan.entryType === 'MARKET') {
        fillBarIdx = 0;
        fillPx = plan.currentPrice;
      } else {
        const entrySearchLimit = Math.min(3, futureBars.length - 1);
        for (let k = 0; k < entrySearchLimit; k++) {
          const b = futureBars[k];
          const lo = b.low > 0 ? b.low : b.close;
          if (lo <= plan.buyLevel) {
            fillBarIdx = k;
            fillPx = plan.buyLevel;
            break;
          }
        }
      }

      if (fillBarIdx === -1) {
        missedEntries++;
        const maxFutureHigh = Math.max(...futureBars.map((b) => (b.high > 0 ? b.high : b.close)));
        const ranAway = maxFutureHigh >= plan.exitLevel * 0.985;
        if (ranAway) {
          behaviorCounts.MISSED_BREAKOUT = (behaviorCounts.MISSED_BREAKOUT || 0) + 1;
          const fb = applyBehaviorFeedback(workingCal, {
            symbol: analysis.displaySymbol,
            regime: plan.regime,
            behaviorTag: 'MISSED_BREAKOUT',
            outcome: 'MISSED',
            pnlPct: 0,
            holdCallCorrect: null,
            source: 'market-replay',
            lesson: `Replay (${bars[i].date.slice(0, 10)}): ${analysis.displaySymbol} broke past ${plan.currencySymbol}${plan.exitLevel.toFixed(2)} without touching Buy Level ${plan.currencySymbol}${plan.buyLevel.toFixed(2)}.`,
          });
          workingCal = fb.next;
          recentLessons.unshift(fb.entry);
        }
        continue;
      }

      filledTrades++;
      let exitPx = futureBars[futureBars.length - 1].close;
      let hitTarget = false;
      let hitStop = false;
      let peakAfterEntry = fillPx;
      let stopBarIdx = -1;

      for (let k = fillBarIdx; k < futureBars.length; k++) {
        const b = futureBars[k];
        const hi = b.high > 0 ? b.high : b.close;
        const lo = b.low > 0 ? b.low : b.close;
        if (hi > peakAfterEntry) peakAfterEntry = hi;

        if (lo <= plan.stopLossLevel) {
          hitStop = true;
          stopBarIdx = k;
          exitPx = plan.stopLossLevel;
          break;
        }
        if (hi >= plan.exitLevel) {
          hitTarget = true;
          exitPx = plan.exitLevel;
          break;
        }
      }

      const endClose = futureBars[futureBars.length - 1].close;
      const pnlPct = fillPx > 0 ? ((exitPx - fillPx) / fillPx) * 100 : 0;
      pnlSum += pnlPct;

      const outcome: PredictionOutcomeVerdict =
        hitTarget || pnlPct >= 0.4 ? 'CORRECT' : hitStop || pnlPct <= -0.4 ? 'MISSED' : 'PARTIAL';
      if (outcome === 'CORRECT') correctCalls++;

      let behaviorTag: MarketBehaviorTag = 'CLEAN_TARGET_HIT';
      const targetDist = Math.max(plan.exitLevel - fillPx, 0.01);
      const peakProgress = (peakAfterEntry - fillPx) / targetDist;

      if (hitTarget) {
        behaviorTag = endClose > plan.exitLevel * 1.02 ? 'TARGET_OVERSHOOT' : 'CLEAN_TARGET_HIT';
      } else if (hitStop) {
        const recoveredAfterStop =
          stopBarIdx >= 0 &&
          futureBars.slice(stopBarIdx + 1).some((b) => b.close >= fillPx * 1.01);
        if (recoveredAfterStop) {
          behaviorTag = 'STOP_HUNT_REVERSAL';
        } else if (peakProgress >= 0.55) {
          behaviorTag = 'EARLY_REVERSAL';
        } else {
          behaviorTag = 'PREMATURE_ENTRY';
        }
      } else if (pnlPct >= 0.5) {
        behaviorTag = plan.holdForLong ? 'HOLD_VALIDATED' : 'CLEAN_TARGET_HIT';
      } else if (peakProgress >= 0.55) {
        behaviorTag = 'EARLY_REVERSAL';
      } else {
        behaviorTag = plan.holdForLong ? 'HOLD_FADE' : 'PREMATURE_ENTRY';
      }

      const extendedBar = bars[Math.min(n - 1, i + Math.min(20, holdWindow + 8))];
      const extendedPnlPct =
        extendedBar && fillPx > 0 ? ((extendedBar.close - fillPx) / fillPx) * 100 : pnlPct;
      let holdCorrect: boolean | null = null;
      if (plan.holdForLong) {
        holdLongCalls++;
        holdCorrect = extendedPnlPct > 0.5;
        if (holdCorrect) holdLongCorrect++;
      } else {
        holdCorrect = pnlPct >= extendedPnlPct - 0.5;
      }

      behaviorCounts[behaviorTag] = (behaviorCounts[behaviorTag] || 0) + 1;

      const fb = applyBehaviorFeedback(workingCal, {
        symbol: analysis.displaySymbol,
        regime: plan.regime,
        behaviorTag,
        outcome,
        pnlPct,
        holdCallCorrect: holdCorrect,
        source: 'market-replay',
        lesson: `Replay (${bars[i].date.slice(0, 10)}): ${hitTarget ? 'Hit exit target' : hitStop ? 'Stopped out' : 'Time-exit'} at ${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}% (${behaviorTag.replace(/_/g, ' ').toLowerCase()}).`,
      });
      workingCal = fb.next;
      recentLessons.unshift(fb.entry);
    } catch {
    }
  }

  saveAdaptiveCalibration(workingCal);

  return {
    symbol: analysis.displaySymbol,
    market: analysis.market,
    currencySymbol: analysis.currencySymbol,
    samplesTested,
    filledTrades,
    missedEntries,
    correctCalls,
    accuracyPct: filledTrades > 0 ? round2((correctCalls / filledTrades) * 100) : 0,
    fillRatePct: samplesTested > 0 ? round2((filledTrades / samplesTested) * 100) : 0,
    avgReturnPct: filledTrades > 0 ? round2(pnlSum / filledTrades) : 0,
    holdLongCalls,
    holdLongCorrect,
    holdLongAccuracyPct:
      holdLongCalls > 0 ? round2((holdLongCorrect / holdLongCalls) * 100) : null,
    behaviorCounts,
    calibrationBefore,
    calibrationAfter: workingCal,
    recentLessons: recentLessons.slice(0, 6),
  };
}
