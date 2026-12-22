import { calculateBlackScholes, type OptionChainRow } from './greeks';

export type OptionStrategyPresetId =
  | 'long-straddle'
  | 'short-straddle'
  | 'long-strangle'
  | 'short-strangle'
  | 'iron-condor'
  | 'iron-butterfly'
  | 'bull-call-spread'
  | 'bear-put-spread';

export interface StrategyBuilderLeg {
  id: string;
  enabled: boolean;
  action: 'BUY' | 'SELL';
  type: 'CE' | 'PE';
  strike: number;
  lots: number;
  premium: number;
  ivPct?: number;
}

export interface StrategyPayoffPoint {
  spot: number;
  expiryPnl: number;
  t0Pnl: number;
  profitPos: number | null;
  lossNeg: number | null;
}

export interface StrategyEvaluation {
  netPremium: number; // positive = Net Credit, negative = Net Debit
  netPremiumType: 'CREDIT' | 'DEBIT' | 'EVEN';
  maxProfit: number | 'Unlimited';
  maxLoss: number | 'Unlimited';
  breakevens: number[];
  riskRewardRatio: number | null;
  probOfProfitPct: number;
  netGreeks: {
    delta: number;
    gamma: number;
    theta: number;
    vega: number;
  };
  payoffCurve: StrategyPayoffPoint[];
}

export const STRATEGY_PRESETS: Array<{
  id: OptionStrategyPresetId;
  name: string;
  outlook: string;
  summary: string;
}> = [
  {
    id: 'long-straddle',
    name: 'Long Straddle',
    outlook: 'High Volatility / Breakout',
    summary: 'Buy ATM Call + ATM Put. Profits from a big move in either direction.',
  },
  {
    id: 'short-straddle',
    name: 'Short Straddle',
    outlook: 'Rangebound / IV Crush',
    summary: 'Sell ATM Call + ATM Put. Collects max premium near ATM strike.',
  },
  {
    id: 'long-strangle',
    name: 'Long Strangle',
    outlook: 'Sharp Breakout',
    summary: 'Buy OTM Call + OTM Put. Lower cost than straddle, needs larger move.',
  },
  {
    id: 'short-strangle',
    name: 'Short Strangle',
    outlook: 'Wide Rangebound',
    summary: 'Sell OTM Call + OTM Put. Wider profit zone with net credit.',
  },
  {
    id: 'iron-condor',
    name: 'Iron Condor',
    outlook: 'Neutral / Defined Risk',
    summary: 'Sell OTM Put & Call spreads. Capped loss with high probability zone.',
  },
  {
    id: 'iron-butterfly',
    name: 'Iron Butterfly',
    outlook: 'Tight Range / Defined Risk',
    summary: 'Sell ATM Straddle + Buy OTM wings for capped risk credit.',
  },
  {
    id: 'bull-call-spread',
    name: 'Bull Call Spread',
    outlook: 'Moderately Bullish',
    summary: 'Buy ATM Call + Sell OTM Call. Reduces debit cost & caps upside.',
  },
  {
    id: 'bear-put-spread',
    name: 'Bear Put Spread',
    outlook: 'Moderately Bearish',
    summary: 'Buy ATM Put + Sell OTM Put. Defined-risk bearish spread.',
  },
];

function inferStrikeStep(chain: OptionChainRow[], spot: number): number {
  const strikes = Array.from(new Set(chain.map((r) => r.strike))).sort((a, b) => a - b);
  if (strikes.length >= 2) {
    let minDiff = Infinity;
    for (let i = 1; i < strikes.length; i++) {
      const d = strikes[i] - strikes[i - 1];
      if (d > 0 && d < minDiff) minDiff = d;
    }
    if (Number.isFinite(minDiff) && minDiff > 0) return minDiff;
  }
  if (spot >= 35000) return 100;
  if (spot >= 10000) return 50;
  if (spot >= 1000) return 20;
  return 5;
}

function findNearestStrike(chain: OptionChainRow[], target: number, step: number): number {
  if (chain.length === 0) return Math.round(target / step) * step;
  let best = chain[0].strike;
  let bestDist = Math.abs(best - target);
  for (const r of chain) {
    const d = Math.abs(r.strike - target);
    if (d < bestDist) {
      best = r.strike;
      bestDist = d;
    }
  }
  return best;
}

export function lookupOptionQuote(
  chain: OptionChainRow[],
  strike: number,
  type: 'CE' | 'PE',
  spot: number,
  daysToExpiry: number = 7
): { premium: number; ivPct: number } {
  const row = chain.find((r) => Math.abs(r.strike - strike) < 0.001);
  if (row) {
    const px = type === 'CE' ? row.callLTP : row.putLTP;
    const iv = type === 'CE' ? row.callIV : row.putIV;
    if (px > 0) {
      return {
        premium: Number(px.toFixed(2)),
        ivPct: iv > 0 ? Number(iv.toFixed(1)) : 16,
      };
    }
  }
  const bs = calculateBlackScholes(
    Math.max(1, spot),
    Math.max(1, strike),
    Math.max(1, daysToExpiry) / 365,
    0.07,
    0.16
  );
  return {
    premium: type === 'CE' ? bs.callPrice : bs.putPrice,
    ivPct: 16,
  };
}

export function buildStrategyPreset(
  preset: OptionStrategyPresetId,
  spot: number,
  chain: OptionChainRow[],
  daysToExpiry: number = 7
): StrategyBuilderLeg[] {
  const step = inferStrikeStep(chain, spot);
  const atm = findNearestStrike(chain, spot, step);
  // Pick wing widths scaled to spot (~1.5% and ~3% OTM, at least 1 and 2 steps)
  const otm1Steps = Math.max(1, Math.round((spot * 0.015) / step));
  const otm2Steps = Math.max(otm1Steps + 1, Math.round((spot * 0.03) / step));
  const call1 = findNearestStrike(chain, atm + otm1Steps * step, step);
  const put1 = findNearestStrike(chain, Math.max(step, atm - otm1Steps * step), step);
  const call2 = findNearestStrike(chain, atm + otm2Steps * step, step);
  const put2 = findNearestStrike(chain, Math.max(step, atm - otm2Steps * step), step);

  const mkLeg = (
    id: string,
    action: 'BUY' | 'SELL',
    type: 'CE' | 'PE',
    strike: number,
    lots = 1
  ): StrategyBuilderLeg => {
    const q = lookupOptionQuote(chain, strike, type, spot, daysToExpiry);
    return {
      id,
      enabled: true,
      action,
      type,
      strike,
      lots,
      premium: q.premium,
      ivPct: q.ivPct,
    };
  };

  switch (preset) {
    case 'long-straddle':
      return [mkLeg('leg-1', 'BUY', 'CE', atm), mkLeg('leg-2', 'BUY', 'PE', atm)];
    case 'short-straddle':
      return [mkLeg('leg-1', 'SELL', 'CE', atm), mkLeg('leg-2', 'SELL', 'PE', atm)];
    case 'long-strangle':
      return [mkLeg('leg-1', 'BUY', 'CE', call1), mkLeg('leg-2', 'BUY', 'PE', put1)];
    case 'short-strangle':
      return [mkLeg('leg-1', 'SELL', 'CE', call1), mkLeg('leg-2', 'SELL', 'PE', put1)];
    case 'iron-condor':
      return [
        mkLeg('leg-1', 'BUY', 'PE', put2),
        mkLeg('leg-2', 'SELL', 'PE', put1),
        mkLeg('leg-3', 'SELL', 'CE', call1),
        mkLeg('leg-4', 'BUY', 'CE', call2),
      ];
    case 'iron-butterfly':
      return [
        mkLeg('leg-1', 'BUY', 'PE', put2),
        mkLeg('leg-2', 'SELL', 'PE', atm),
        mkLeg('leg-3', 'SELL', 'CE', atm),
        mkLeg('leg-4', 'BUY', 'CE', call2),
      ];
    case 'bull-call-spread':
      return [mkLeg('leg-1', 'BUY', 'CE', atm), mkLeg('leg-2', 'SELL', 'CE', call1)];
    case 'bear-put-spread':
      return [mkLeg('leg-1', 'BUY', 'PE', atm), mkLeg('leg-2', 'SELL', 'PE', put1)];
  }
}

function normCdfApprox(x: number): number {
  const b1 = 0.31938153;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;
  const p = 0.2316419;
  const c = 0.39894228;
  if (x >= 0) {
    const t = 1 / (1 + p * x);
    return 1 - c * Math.exp((-x * x) / 2) * t * (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
  }
  const t = 1 / (1 - p * x);
  return c * Math.exp((-x * x) / 2) * t * (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
}

export function evaluateOptionsStrategy(
  legs: StrategyBuilderLeg[],
  spot: number,
  lotSize: number,
  daysToExpiry: number = 7
): StrategyEvaluation {
  const activeLegs = legs.filter((l) => l.enabled && l.lots > 0 && l.strike > 0);
  const safeSpot = Math.max(1, spot);
  const safeLot = Math.max(1, lotSize);
  const safeDte = Math.max(0.25, daysToExpiry);

  if (activeLegs.length === 0) {
    return {
      netPremium: 0,
      netPremiumType: 'EVEN',
      maxProfit: 0,
      maxLoss: 0,
      breakevens: [],
      riskRewardRatio: null,
      probOfProfitPct: 0,
      netGreeks: { delta: 0, gamma: 0, theta: 0, vega: 0 },
      payoffCurve: [],
    };
  }

  let netPremium = 0;
  let rightSlope = 0;
  let weightedIv = 0;
  let totalWeight = 0;

  let netDelta = 0;
  let netGamma = 0;
  let netTheta = 0;
  let netVega = 0;

  for (const leg of activeLegs) {
    const units = leg.lots * safeLot;
    const sign = leg.action === 'BUY' ? 1 : -1;
    // Receiving premium (SELL) is positive cash credit; BUY is negative cash debit
    netPremium += (leg.action === 'SELL' ? 1 : -1) * leg.premium * units;

    if (leg.type === 'CE') {
      rightSlope += sign * units;
    }

    const iv = Math.max(2, leg.ivPct || 16);
    weightedIv += iv * leg.lots;
    totalWeight += leg.lots;

    const bs = calculateBlackScholes(safeSpot, leg.strike, safeDte / 365, 0.07, iv / 100);
    const legDelta = leg.type === 'CE' ? bs.callDelta : bs.putDelta;
    netDelta += sign * legDelta * units;
    netGamma += sign * bs.gamma * units;
    netTheta += sign * bs.theta * units;
    netVega += sign * bs.vega * units;
  }

  const expiryPnlAt = (s: number): number => {
    let total = 0;
    for (const leg of activeLegs) {
      const units = leg.lots * safeLot;
      const intrinsic = leg.type === 'CE' ? Math.max(0, s - leg.strike) : Math.max(0, leg.strike - s);
      const perUnit = leg.action === 'BUY' ? intrinsic - leg.premium : leg.premium - intrinsic;
      total += perUnit * units;
    }
    return total;
  };

  const t0PnlAt = (s: number): number => {
    let total = 0;
    const tYears = safeDte / 365;
    for (const leg of activeLegs) {
      const units = leg.lots * safeLot;
      const iv = Math.max(2, leg.ivPct || 16) / 100;
      const bs = calculateBlackScholes(Math.max(1, s), leg.strike, tYears, 0.07, iv);
      const theo = leg.type === 'CE' ? bs.callPrice : bs.putPrice;
      const perUnit = leg.action === 'BUY' ? theo - leg.premium : leg.premium - theo;
      total += perUnit * units;
    }
    return total;
  };

  const sortedStrikes = Array.from(new Set(activeLegs.map((l) => l.strike))).sort((a, b) => a - b);
  const minStrike = sortedStrikes[0];
  const maxStrike = sortedStrikes[sortedStrikes.length - 1];

  // Critical x-points for exact piecewise linear extremums & breakevens
  const highTail = Math.max(safeSpot * 2, maxStrike * 1.6);
  const criticalSpots = [0, ...sortedStrikes, highTail];
  const criticalPnls = criticalSpots.map((s) => expiryPnlAt(s));

  const maxFiniteProfit = Math.max(...criticalPnls);
  const minFiniteLoss = Math.min(...criticalPnls);

  const maxProfit: number | 'Unlimited' = rightSlope > 0.0001 ? 'Unlimited' : Math.round(maxFiniteProfit * 100) / 100;
  const maxLoss: number | 'Unlimited' = rightSlope < -0.0001 ? 'Unlimited' : Math.round(minFiniteLoss * 100) / 100;

  // Exact breakevens across piecewise linear segments [0 ... strikes ... highTail]
  const breakevens: number[] = [];
  for (let i = 0; i < criticalSpots.length - 1; i++) {
    const x1 = criticalSpots[i];
    const x2 = criticalSpots[i + 1];
    const y1 = criticalPnls[i];
    const y2 = criticalPnls[i + 1];
    if (Math.abs(y1) < 1e-6) {
      if (x1 > 0) breakevens.push(Number(x1.toFixed(2)));
    } else if ((y1 < 0 && y2 > 0) || (y1 > 0 && y2 < 0)) {
      const root = x1 + ((0 - y1) * (x2 - x1)) / (y2 - y1);
      if (root > 0) breakevens.push(Number(root.toFixed(2)));
    }
  }
  const dedupedBreakevens = Array.from(new Set(breakevens.map((b) => Number(b.toFixed(1))))).sort((a, b) => a - b);

  // Compute payoff chart points centered comfortably around strikes & spot
  const chartCenter = (Math.min(safeSpot, minStrike) + Math.max(safeSpot, maxStrike)) / 2;
  const spanFromSpot = Math.max(safeSpot * 0.1, (maxStrike - minStrike) * 1.4, 200);
  const chartMin = Math.max(1, Math.floor(chartCenter - spanFromSpot));
  const chartMax = Math.ceil(chartCenter + spanFromSpot);
  const stepsCount = 60;
  const gridSpots = new Set<number>();
  for (let i = 0; i <= stepsCount; i++) {
    gridSpots.add(Number((chartMin + ((chartMax - chartMin) * i) / stepsCount).toFixed(2)));
  }
  for (const k of sortedStrikes) {
    if (k >= chartMin && k <= chartMax) gridSpots.add(k);
  }
  for (const be of dedupedBreakevens) {
    if (be >= chartMin && be <= chartMax) gridSpots.add(be);
  }
  if (safeSpot >= chartMin && safeSpot <= chartMax) gridSpots.add(Number(safeSpot.toFixed(2)));

  const sortedGrid = Array.from(gridSpots).sort((a, b) => a - b);
  const payoffCurve: StrategyPayoffPoint[] = sortedGrid.map((s) => {
    const expiry = Math.round(expiryPnlAt(s) * 100) / 100;
    const t0 = Math.round(t0PnlAt(s) * 100) / 100;
    return {
      spot: s,
      expiryPnl: expiry,
      t0Pnl: t0,
      profitPos: expiry >= 0 ? expiry : 0,
      lossNeg: expiry < 0 ? expiry : 0,
    };
  });

  // Risk-reward ratio (Reward / Risk magnitude)
  let riskRewardRatio: number | null = null;
  if (typeof maxProfit === 'number' && typeof maxLoss === 'number' && maxLoss < 0) {
    riskRewardRatio = Number((maxProfit / Math.abs(maxLoss)).toFixed(2));
  }

  // Approximate Probability of Profit (POP) via lognormal integration under avg IV
  const avgIv = (totalWeight > 0 ? weightedIv / totalWeight : 16) / 100;
  const sigmaT = Math.max(0.005, avgIv * Math.sqrt(safeDte / 365));
  const mu = -0.5 * sigmaT * sigmaT;
  const popSamples = 200;
  let winProb = 0;
  // Integrate P(S_T in profitable zone) by sampling standard normal quantiles
  for (let i = 0; i < popSamples; i++) {
    const z = -3.5 + (7 * (i + 0.5)) / popSamples;
    const sT = safeSpot * Math.exp(mu + sigmaT * z);
    if (expiryPnlAt(sT) > 0) {
      const zLo = -3.5 + (7 * i) / popSamples;
      const zHi = -3.5 + (7 * (i + 1)) / popSamples;
      winProb += normCdfApprox(zHi) - normCdfApprox(zLo);
    }
  }

  return {
    netPremium: Math.round(netPremium * 100) / 100,
    netPremiumType: netPremium > 0.5 ? 'CREDIT' : netPremium < -0.5 ? 'DEBIT' : 'EVEN',
    maxProfit,
    maxLoss,
    breakevens: dedupedBreakevens,
    riskRewardRatio,
    probOfProfitPct: Math.round(Math.min(99.9, Math.max(0.1, winProb * 100)) * 10) / 10,
    netGreeks: {
      delta: Math.round(netDelta * 100) / 100,
      gamma: Math.round(netGamma * 1000) / 1000,
      theta: Math.round(netTheta * 100) / 100,
      vega: Math.round(netVega * 100) / 100,
    },
    payoffCurve,
  };
}
