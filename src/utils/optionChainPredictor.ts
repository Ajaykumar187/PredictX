import type { OptionChainRow } from './greeks';
import type { ChainSummary } from '../components/option/OptionTabs';

export type PredictionBias = 'BULLISH' | 'BEARISH' | 'RANGE-BOUND';
export type FactorDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface OiWallInfo {
  strike: number;
  oi: number;
  changeOi: number;
  distancePts: number;
  distancePct: number;
}

export interface PredictionFactor {
  id: string;
  label: string;
  reading: string;
  direction: FactorDirection;
  weight: number;
  detail: string;
}

export interface PredictedTradeSetup {
  id: string;
  tier: 'Primary Setup' | 'Conservative Setup' | 'Wall / Breakout Setup';
  title: string;
  strike: number;
  type: 'CE' | 'PE';
  action: 'BUY' | 'SELL';
  entryLtp: number;
  stopLoss: number;
  target1: number;
  target2: number;
  riskPerUnit: number;
  reward1PerUnit: number;
  reward2PerUnit: number;
  riskPerLot: number;
  reward1PerLot: number;
  reward2PerLot: number;
  rrRatio: number;
  capitalPerLot: number;
  delta: number;
  iv: number;
  theta: number;
  oi: number;
  changeOi: number;
  triggerNote: string;
  rationale: string;
}

export interface StrikeMarker {
  role: 'PICK' | 'SUPPORT' | 'RESISTANCE' | 'MAX_PAIN';
  shortLabel: string;
  tooltip: string;
}

export interface OptionChainPrediction {
  symbol: string;
  spotPrice: number;
  atmStrike: number;
  strikeStep: number;
  bias: PredictionBias;
  signalTitle: string;
  actionHeadline: string;
  regime: string;
  confidence: number;
  score: number;
  bullishCount: number;
  bearishCount: number;
  neutralCount: number;
  pcr: number;
  intradayOiFlowRatio: number | null;
  totalCallOI: number;
  totalPutOI: number;
  totalCallChangeOI: number;
  totalPutChangeOI: number;
  maxPain: number;
  maxPainDiffPts: number;
  maxPainDiffPct: number;
  atmStraddle: number;
  expectedMovePts: number;
  expectedMovePct: number;
  expectedRangeLow: number;
  expectedRangeHigh: number;
  predictedSpotTarget: number;
  avgCallIV: number;
  avgPutIV: number;
  ivSkew: number;
  supportWall: OiWallInfo;
  resistanceWall: OiWallInfo;
  activePutWritingStrike: number | null;
  activeCallWritingStrike: number | null;
  summaryText: string;
  factors: PredictionFactor[];
  setups: PredictedTradeSetup[];
  strikeMarkers: Record<number, StrikeMarker[]>;
}

export interface OptionPredictionInput {
  symbol: string;
  spotPrice: number;
  dayChange: number;
  dayChangePerc: number;
  chain: OptionChainRow[];
  atmStrike: number;
  lotSize: number;
  pcr?: number;
  maxPain?: number;
  summary?: ChainSummary;
}

const roundTick = (value: number): number => Math.max(0.05, Math.round(value * 20) / 20);

function fmtCompactOi(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs).toLocaleString('en-IN')}`;
}

function inferStrikeStep(chain: OptionChainRow[]): number {
  if (chain.length < 2) return 50;
  let minStep = Infinity;
  for (let i = 1; i < chain.length; i++) {
    const diff = Math.abs(chain[i].strike - chain[i - 1].strike);
    if (diff > 0 && diff < minStep) minStep = diff;
  }
  return Number.isFinite(minStep) ? minStep : 50;
}

function computeMaxPainFromChain(chain: OptionChainRow[], fallback: number): number {
  if (chain.length === 0) return fallback;
  let bestStrike = fallback;
  let minPayout = Infinity;
  for (const candidate of chain) {
    const k = candidate.strike;
    let totalPayout = 0;
    for (const row of chain) {
      if (k > row.strike) totalPayout += (k - row.strike) * Math.max(0, row.callOI);
      if (k < row.strike) totalPayout += (row.strike - k) * Math.max(0, row.putOI);
    }
    if (totalPayout < minPayout) {
      minPayout = totalPayout;
      bestStrike = k;
    }
  }
  return bestStrike;
}

function findNearestRow(chain: OptionChainRow[], targetStrike: number): OptionChainRow | undefined {
  if (chain.length === 0) return undefined;
  return chain.reduce((best, row) =>
    Math.abs(row.strike - targetStrike) < Math.abs(best.strike - targetStrike) ? row : best
  );
}

function buildTradeSetup(params: {
  id: string;
  tier: PredictedTradeSetup['tier'];
  title: string;
  row: OptionChainRow;
  type: 'CE' | 'PE';
  action: 'BUY' | 'SELL';
  lotSize: number;
  slPct: number;
  t1Pct: number;
  t2Pct: number;
  triggerNote: string;
  rationale: string;
}): PredictedTradeSetup | null {
  const { id, tier, title, row, type, action, lotSize, slPct, t1Pct, t2Pct, triggerNote, rationale } = params;
  const entryLtp = type === 'CE' ? row.callLTP : row.putLTP;
  if (!(entryLtp > 0)) return null;

  const isBuy = action === 'BUY';
  let stopLoss = roundTick(isBuy ? entryLtp * (1 - slPct) : entryLtp * (1 + slPct));
  let target1 = roundTick(isBuy ? entryLtp * (1 + t1Pct) : entryLtp * (1 - t1Pct));
  let target2 = roundTick(isBuy ? entryLtp * (1 + t2Pct) : entryLtp * (1 - t2Pct));

  // Enforce strict ordering required by QuickOptionOrderModal risk validation
  if (isBuy) {
    if (stopLoss >= entryLtp) stopLoss = roundTick(Math.max(0.05, entryLtp - 0.05));
    if (target1 <= entryLtp) target1 = roundTick(entryLtp + 0.1);
    if (target2 <= target1) target2 = roundTick(target1 + 0.1);
  } else {
    if (stopLoss <= entryLtp) stopLoss = roundTick(entryLtp + 0.1);
    if (target1 >= entryLtp) target1 = roundTick(Math.max(0.05, entryLtp - 0.05));
    if (target2 >= target1) target2 = roundTick(Math.max(0.05, target1 - 0.05));
  }

  const riskPerUnit = Math.abs(entryLtp - stopLoss);
  const reward1PerUnit = Math.abs(target1 - entryLtp);
  const reward2PerUnit = Math.abs(target2 - entryLtp);
  const riskPerLot = riskPerUnit * lotSize;
  const reward1PerLot = reward1PerUnit * lotSize;
  const reward2PerLot = reward2PerUnit * lotSize;
  const rrRatio = riskPerUnit > 0 ? Number((reward1PerUnit / riskPerUnit).toFixed(2)) : 1.5;

  return {
    id,
    tier,
    title,
    strike: row.strike,
    type,
    action,
    entryLtp,
    stopLoss,
    target1,
    target2,
    riskPerUnit,
    reward1PerUnit,
    reward2PerUnit,
    riskPerLot,
    reward1PerLot,
    reward2PerLot,
    rrRatio,
    capitalPerLot: entryLtp * lotSize,
    delta: type === 'CE' ? row.callDelta : row.putDelta,
    iv: type === 'CE' ? row.callIV : row.putIV,
    theta: type === 'CE' ? row.callTheta : row.putTheta,
    oi: type === 'CE' ? row.callOI : row.putOI,
    changeOi: type === 'CE' ? row.callChangeOI : row.putChangeOI,
    triggerNote,
    rationale,
  };
}

export function computeOptionChainPrediction(input: OptionPredictionInput): OptionChainPrediction | null {
  const { symbol, spotPrice, dayChangePerc, chain, atmStrike, lotSize, summary } = input;
  if (!chain || chain.length === 0 || !(spotPrice > 0)) return null;

  const sorted = [...chain].sort((a, b) => a.strike - b.strike);
  const strikeStep = inferStrikeStep(sorted);
  const resolvedAtm = atmStrike > 0 ? atmStrike : (findNearestRow(sorted, spotPrice)?.strike ?? sorted[0].strike);
  const atmRow = findNearestRow(sorted, resolvedAtm) ?? sorted[Math.floor(sorted.length / 2)];

  const totalCallOI = summary?.totalCallOI && summary.totalCallOI > 0
    ? summary.totalCallOI
    : sorted.reduce((acc, r) => acc + Math.max(0, r.callOI), 0);
  const totalPutOI = summary?.totalPutOI && summary.totalPutOI > 0
    ? summary.totalPutOI
    : sorted.reduce((acc, r) => acc + Math.max(0, r.putOI), 0);
  const totalCallChangeOI = summary?.totalCallChangeOI !== undefined
    ? summary.totalCallChangeOI
    : sorted.reduce((acc, r) => acc + r.callChangeOI, 0);
  const totalPutChangeOI = summary?.totalPutChangeOI !== undefined
    ? summary.totalPutChangeOI
    : sorted.reduce((acc, r) => acc + r.putChangeOI, 0);

  const pcr =
    (typeof input.pcr === 'number' && input.pcr > 0
      ? input.pcr
      : typeof summary?.pcr === 'number' && summary.pcr > 0
        ? summary.pcr
        : totalCallOI > 0
          ? totalPutOI / totalCallOI
          : 1);

  const maxPain =
    (typeof input.maxPain === 'number' && input.maxPain > 0
      ? input.maxPain
      : typeof summary?.maxPain === 'number' && summary.maxPain > 0
        ? summary.maxPain
        : computeMaxPainFromChain(sorted, atmRow.strike));

  const supportCandidates = sorted.filter((r) => r.strike <= spotPrice + strikeStep * 0.5);
  const supportRow = (supportCandidates.length > 0 ? supportCandidates : sorted).reduce((best, r) =>
    r.putOI > best.putOI ? r : best
  );

  const resistanceCandidates = sorted.filter((r) => r.strike >= spotPrice - strikeStep * 0.5);
  const resistanceRow = (resistanceCandidates.length > 0 ? resistanceCandidates : sorted).reduce((best, r) =>
    r.callOI > best.callOI ? r : best
  );

  const putWritingPool = sorted.filter((r) => r.strike <= spotPrice + strikeStep && r.putChangeOI > 0);
  const activePutWritingStrike = putWritingPool.length > 0
    ? putWritingPool.reduce((b, r) => (r.putChangeOI > b.putChangeOI ? r : b)).strike
    : null;

  const callWritingPool = sorted.filter((r) => r.strike >= spotPrice - strikeStep && r.callChangeOI > 0);
  const activeCallWritingStrike = callWritingPool.length > 0
    ? callWritingPool.reduce((b, r) => (r.callChangeOI > b.callChangeOI ? r : b)).strike
    : null;

  const supportWall: OiWallInfo = {
    strike: supportRow.strike,
    oi: supportRow.putOI,
    changeOi: supportRow.putChangeOI,
    distancePts: Number((spotPrice - supportRow.strike).toFixed(2)),
    distancePct: Number((((spotPrice - supportRow.strike) / spotPrice) * 100).toFixed(2)),
  };

  const resistanceWall: OiWallInfo = {
    strike: resistanceRow.strike,
    oi: resistanceRow.callOI,
    changeOi: resistanceRow.callChangeOI,
    distancePts: Number((resistanceRow.strike - spotPrice).toFixed(2)),
    distancePct: Number((((resistanceRow.strike - spotPrice) / spotPrice) * 100).toFixed(2)),
  };

  const atmStraddle = Number((Math.max(0, atmRow.callLTP) + Math.max(0, atmRow.putLTP)).toFixed(2));
  const expectedMovePts = atmStraddle > 0 ? Math.round(atmStraddle * 0.85) : Math.round(strikeStep * 2);
  const expectedMovePct = Number(((expectedMovePts / spotPrice) * 100).toFixed(2));
  const expectedRangeLow = Math.round(spotPrice - expectedMovePts);
  const expectedRangeHigh = Math.round(spotPrice + expectedMovePts);

  const nearAtmRows = sorted.filter((r) => Math.abs(r.strike - atmRow.strike) <= strikeStep * 2);
  const validCallIvs = nearAtmRows.map((r) => r.callIV).filter((v) => v > 0);
  const validPutIvs = nearAtmRows.map((r) => r.putIV).filter((v) => v > 0);
  const avgCallIV = validCallIvs.length > 0 ? Number((validCallIvs.reduce((a, b) => a + b, 0) / validCallIvs.length).toFixed(1)) : 0;
  const avgPutIV = validPutIvs.length > 0 ? Number((validPutIvs.reduce((a, b) => a + b, 0) / validPutIvs.length).toFixed(1)) : 0;
  const ivSkew = Number((avgPutIV - avgCallIV).toFixed(1));

  const maxPainDiffPts = Number((maxPain - spotPrice).toFixed(2));
  const maxPainDiffPct = Number(((maxPainDiffPts / spotPrice) * 100).toFixed(2));

  const netPutAdd = totalPutChangeOI;
  const netCallAdd = totalCallChangeOI;
  const intradayOiFlowRatio =
    netCallAdd > 0 && netPutAdd > 0
      ? Number((netPutAdd / netCallAdd).toFixed(2))
      : null;

  const factors: PredictionFactor[] = [];

  let pcrWeight = 0;
  let pcrDir: FactorDirection = 'NEUTRAL';
  let pcrDetail = `Balanced Put/Call positioning (${pcr.toFixed(2)}). Neither buyers nor writers dominate.`;
  if (pcr >= 1.3) {
    pcrWeight = 2;
    pcrDir = 'BULLISH';
    pcrDetail = `Strong Put writing floor (PCR ${pcr.toFixed(2)}). Put writers defending downside aggressively.`;
  } else if (pcr >= 1.1) {
    pcrWeight = 1;
    pcrDir = 'BULLISH';
    pcrDetail = `Constructive Put OI cushion (PCR ${pcr.toFixed(2)}) leaning bullish.`;
  } else if (pcr <= 0.72) {
    pcrWeight = -2;
    pcrDir = 'BEARISH';
    pcrDetail = `Heavy overhead Call writing (PCR ${pcr.toFixed(2)}) capping rallies firmly.`;
  } else if (pcr <= 0.9) {
    pcrWeight = -1;
    pcrDir = 'BEARISH';
    pcrDetail = `Call OI outweighs Put OI (PCR ${pcr.toFixed(2)}), tilting pressure downward.`;
  }
  factors.push({
    id: 'pcr',
    label: 'Put-Call Ratio (Total OI)',
    reading: pcr.toFixed(2),
    direction: pcrDir,
    weight: pcrWeight,
    detail: pcrDetail,
  });

  let oiFlowWeight = 0;
  let oiFlowDir: FactorDirection = 'NEUTRAL';
  const netOiDiff = netPutAdd - netCallAdd;
  const oiFlowBase = Math.max(1, Math.abs(netPutAdd) + Math.abs(netCallAdd));
  const oiFlowSkew = netOiDiff / oiFlowBase;
  let oiFlowDetail = `Fresh Put ΔOI (${fmtCompactOi(netPutAdd)}) vs Call ΔOI (${fmtCompactOi(netCallAdd)}) is evenly matched.`;
  if (oiFlowSkew >= 0.3) {
    oiFlowWeight = 2;
    oiFlowDir = 'BULLISH';
    oiFlowDetail = `Aggressive fresh Put writing (${fmtCompactOi(netPutAdd)}) vs Call ΔOI (${fmtCompactOi(netCallAdd)}) signals upward support.`;
  } else if (oiFlowSkew >= 0.12) {
    oiFlowWeight = 1;
    oiFlowDir = 'BULLISH';
    oiFlowDetail = `Net intraday Put additions (${fmtCompactOi(netPutAdd)}) outpacing Call additions (${fmtCompactOi(netCallAdd)}).`;
  } else if (oiFlowSkew <= -0.3) {
    oiFlowWeight = -2;
    oiFlowDir = 'BEARISH';
    oiFlowDetail = `Heavy fresh Call writing (${fmtCompactOi(netCallAdd)}) vs Put ΔOI (${fmtCompactOi(netPutAdd)}) builds overhead supply.`;
  } else if (oiFlowSkew <= -0.12) {
    oiFlowWeight = -1;
    oiFlowDir = 'BEARISH';
    oiFlowDetail = `Call writers more active today (${fmtCompactOi(netCallAdd)} vs Put ${fmtCompactOi(netPutAdd)}).`;
  }
  factors.push({
    id: 'oi-flow',
    label: 'Intraday ΔOI Flow (PE vs CE)',
    reading: `PE ${fmtCompactOi(netPutAdd)} / CE ${fmtCompactOi(netCallAdd)}`,
    direction: oiFlowDir,
    weight: oiFlowWeight,
    detail: oiFlowDetail,
  });

  const wallRatio = resistanceWall.oi > 0 ? supportWall.oi / resistanceWall.oi : 1;
  let wallWeight = 0;
  let wallDir: FactorDirection = 'NEUTRAL';
  let wallDetail = `Support ${supportWall.strike.toLocaleString('en-IN')} (${fmtCompactOi(supportWall.oi)}) and Resistance ${resistanceWall.strike.toLocaleString('en-IN')} (${fmtCompactOi(resistanceWall.oi)}) are balanced.`;
  if (wallRatio >= 1.22) {
    wallWeight = 1;
    wallDir = 'BULLISH';
    wallDetail = `Put wall at ${supportWall.strike.toLocaleString('en-IN')} (${fmtCompactOi(supportWall.oi)}) is significantly thicker than Call wall at ${resistanceWall.strike.toLocaleString('en-IN')}.`;
  } else if (wallRatio <= 0.82) {
    wallWeight = -1;
    wallDir = 'BEARISH';
    wallDetail = `Call wall at ${resistanceWall.strike.toLocaleString('en-IN')} (${fmtCompactOi(resistanceWall.oi)}) outweighs Put wall at ${supportWall.strike.toLocaleString('en-IN')}.`;
  }
  factors.push({
    id: 'oi-walls',
    label: 'Key OI Wall Balance',
    reading: `${supportWall.strike.toLocaleString('en-IN')} – ${resistanceWall.strike.toLocaleString('en-IN')}`,
    direction: wallDir,
    weight: wallWeight,
    detail: wallDetail,
  });

  let mpWeight = 0;
  let mpDir: FactorDirection = 'NEUTRAL';
  let mpDetail = `Spot is trading close to Max Pain (${maxPain.toLocaleString('en-IN')}), favoring consolidation.`;
  if (maxPainDiffPct >= 0.35) {
    mpWeight = 1;
    mpDir = 'BULLISH';
    mpDetail = `Max Pain sits ${Math.abs(Math.round(maxPainDiffPts))} pts (+${maxPainDiffPct.toFixed(2)}%) above spot, creating upward expiry pull.`;
  } else if (maxPainDiffPct <= -0.35) {
    mpWeight = -1;
    mpDir = 'BEARISH';
    mpDetail = `Max Pain sits ${Math.abs(Math.round(maxPainDiffPts))} pts (${maxPainDiffPct.toFixed(2)}%) below spot, creating downward drag.`;
  }
  factors.push({
    id: 'max-pain',
    label: 'Max Pain Equilibrium',
    reading: `${maxPain.toLocaleString('en-IN')} (${maxPainDiffPts >= 0 ? '+' : ''}${Math.round(maxPainDiffPts)} pts)`,
    direction: mpDir,
    weight: mpWeight,
    detail: mpDetail,
  });

  let momWeight = 0;
  let momDir: FactorDirection = 'NEUTRAL';
  let momDetail = `Spot move (${dayChangePerc >= 0 ? '+' : ''}${dayChangePerc.toFixed(2)}%) is muted inside intraday range.`;
  if (dayChangePerc >= 0.4) {
    momWeight = 1;
    momDir = 'BULLISH';
    momDetail = `Positive spot trend (+${dayChangePerc.toFixed(2)}%) supports buying dips above ${supportWall.strike.toLocaleString('en-IN')}.`;
  } else if (dayChangePerc <= -0.4) {
    momWeight = -1;
    momDir = 'BEARISH';
    momDetail = `Negative spot trend (${dayChangePerc.toFixed(2)}%) favors selling rallies below ${resistanceWall.strike.toLocaleString('en-IN')}.`;
  }
  factors.push({
    id: 'momentum',
    label: 'Spot Price Momentum',
    reading: `${dayChangePerc >= 0 ? '+' : ''}${dayChangePerc.toFixed(2)}%`,
    direction: momDir,
    weight: momWeight,
    detail: momDetail,
  });

  let ivWeight = 0;
  let ivDir: FactorDirection = 'NEUTRAL';
  let ivDetail = `Call IV (${avgCallIV}%) and Put IV (${avgPutIV}%) are evenly priced around ATM.`;
  if (ivSkew >= 2.2) {
    ivWeight = -1;
    ivDir = 'BEARISH';
    ivDetail = `Put IV (${avgPutIV}%) trades +${ivSkew}% above Call IV (${avgCallIV}%), reflecting elevated downside hedging demand.`;
  } else if (ivSkew <= -1.8) {
    ivWeight = 1;
    ivDir = 'BULLISH';
    ivDetail = `Call IV (${avgCallIV}%) trades above Put IV (${avgPutIV}%), showing active upside call demand.`;
  }
  factors.push({
    id: 'iv-skew',
    label: 'ATM IV Skew (PE − CE)',
    reading: avgCallIV > 0 || avgPutIV > 0 ? `${ivSkew >= 0 ? '+' : ''}${ivSkew.toFixed(1)}%` : '—',
    direction: ivDir,
    weight: ivWeight,
    detail: ivDetail,
  });

  const score = factors.reduce((sum, f) => sum + f.weight, 0);
  const bullishCount = factors.filter((f) => f.direction === 'BULLISH').length;
  const bearishCount = factors.filter((f) => f.direction === 'BEARISH').length;
  const neutralCount = factors.filter((f) => f.direction === 'NEUTRAL').length;

  let bias: PredictionBias = 'RANGE-BOUND';
  let signalTitle = 'Range-Bound';
  let actionHeadline = 'Respect OI Walls · Fade Extremes or Wait for Breakout';

  if (score >= 4) {
    bias = 'BULLISH';
    signalTitle = 'Strong Bullish';
    actionHeadline = 'Favor Buying Calls on Dips';
  } else if (score >= 2) {
    bias = 'BULLISH';
    signalTitle = 'Bullish';
    actionHeadline = 'Mild Upside Bias · Call Buying Preferred';
  } else if (score <= -4) {
    bias = 'BEARISH';
    signalTitle = 'Strong Bearish';
    actionHeadline = 'Favor Buying Puts on Rallies';
  } else if (score <= -2) {
    bias = 'BEARISH';
    signalTitle = 'Bearish';
    actionHeadline = 'Mild Downside Bias · Put Buying Preferred';
  }

  let regime = 'Sideways / Theta Decay';
  if (dayChangePerc >= 0.2 && netCallAdd < 0) {
    regime = 'Short Covering';
  } else if (dayChangePerc >= 0.2 && netPutAdd > netCallAdd) {
    regime = 'Long Buildup';
  } else if (dayChangePerc <= -0.2 && netPutAdd < 0) {
    regime = 'Long Unwinding';
  } else if (dayChangePerc <= -0.2 && netCallAdd > netPutAdd) {
    regime = 'Short Buildup';
  } else if (bias === 'BULLISH') {
    regime = 'Put Writing Support';
  } else if (bias === 'BEARISH') {
    regime = 'Call Writing Resistance';
  }

  const dominantAgreement =
    bias === 'BULLISH'
      ? bullishCount
      : bias === 'BEARISH'
        ? bearishCount
        : Math.max(neutralCount, 6 - Math.abs(bullishCount - bearishCount));
  const rawConf = 50 + Math.min(24, Math.abs(score) * 4.5) + dominantAgreement * 2.5;
  const confidence = Math.max(52, Math.min(88, Math.round(rawConf)));

  const predictedSpotTarget =
    bias === 'BULLISH'
      ? Math.round(Math.min(resistanceWall.strike, spotPrice + expectedMovePts * 0.65))
      : bias === 'BEARISH'
        ? Math.round(Math.max(supportWall.strike, spotPrice - expectedMovePts * 0.65))
        : maxPain;

  const summaryText =
    bias === 'BULLISH'
      ? `${bullishCount} of 6 live option metrics align bullish (${regime}). Heavy Put OI at ${supportWall.strike.toLocaleString('en-IN')} provides a floor while upside room extends toward ${resistanceWall.strike.toLocaleString('en-IN')}.`
      : bias === 'BEARISH'
        ? `${bearishCount} of 6 live option metrics align bearish (${regime}). Call writing at ${resistanceWall.strike.toLocaleString('en-IN')} caps upside with downside risk toward ${supportWall.strike.toLocaleString('en-IN')}.`
        : `Option writers are active on both sides (${regime}). Spot is anchored between ${supportWall.strike.toLocaleString('en-IN')} support and ${resistanceWall.strike.toLocaleString('en-IN')} resistance with Max Pain at ${maxPain.toLocaleString('en-IN')}.`;

  const setups: PredictedTradeSetup[] = [];
  const rowAtOffset = (stepsFromAtm: number): OptionChainRow => {
    const targetK = atmRow.strike + stepsFromAtm * strikeStep;
    return findNearestRow(sorted, targetK) ?? atmRow;
  };

  if (bias === 'BULLISH') {
    const primary = buildTradeSetup({
      id: `primary-ce-${atmRow.strike}`,
      tier: 'Primary Setup',
      title: 'Momentum Call Buy (ATM)',
      row: atmRow,
      type: 'CE',
      action: 'BUY',
      lotSize,
      slPct: 0.22,
      t1Pct: 0.36,
      t2Pct: 0.65,
      triggerNote: `Valid while ${symbol} holds above ${supportWall.strike.toLocaleString('en-IN')} Put OI wall`,
      rationale: `ATM Call offers balanced Delta (${atmRow.callDelta.toFixed(2)}) and high liquidity to capture an upward push toward ${resistanceWall.strike.toLocaleString('en-IN')}.`,
    });
    if (primary) setups.push(primary);

    const itmRow = rowAtOffset(-2);
    const conservative = buildTradeSetup({
      id: `conservative-ce-${itmRow.strike}`,
      tier: 'Conservative Setup',
      title: 'High-Delta ITM Call Buy',
      row: itmRow,
      type: 'CE',
      action: 'BUY',
      lotSize,
      slPct: 0.16,
      t1Pct: 0.28,
      t2Pct: 0.48,
      triggerNote: `Lower time decay risk · Tracks spot closely (Delta ${itmRow.callDelta.toFixed(2)})`,
      rationale: `In-the-money Call reduces theta drag if ${symbol} grinds higher slowly from ${spotPrice.toLocaleString('en-IN', { maximumFractionDigits: 0 })}.`,
    });
    if (conservative && conservative.strike !== primary?.strike) setups.push(conservative);

    const supportPutRow = supportRow.putLTP > 2 ? supportRow : rowAtOffset(-2);
    const wallSetup = buildTradeSetup({
      id: `wall-pe-sell-${supportPutRow.strike}`,
      tier: 'Wall / Breakout Setup',
      title: 'Support Wall Put Sell',
      row: supportPutRow,
      type: 'PE',
      action: 'SELL',
      lotSize,
      slPct: 0.35,
      t1Pct: 0.42,
      t2Pct: 0.68,
      triggerNote: `Backed by ${fmtCompactOi(supportPutRow.putOI)} Put OI floor at ${supportPutRow.strike.toLocaleString('en-IN')}`,
      rationale: `Selling Put at the strongest Put OI wall benefits from both bullish drift and time decay as long as ${supportPutRow.strike.toLocaleString('en-IN')} stays intact.`,
    });
    if (wallSetup) setups.push(wallSetup);
  } else if (bias === 'BEARISH') {
    const primary = buildTradeSetup({
      id: `primary-pe-${atmRow.strike}`,
      tier: 'Primary Setup',
      title: 'Momentum Put Buy (ATM)',
      row: atmRow,
      type: 'PE',
      action: 'BUY',
      lotSize,
      slPct: 0.22,
      t1Pct: 0.36,
      t2Pct: 0.65,
      triggerNote: `Valid while ${symbol} stays below ${resistanceWall.strike.toLocaleString('en-IN')} Call OI wall`,
      rationale: `ATM Put delivers responsive downside Delta (${atmRow.putDelta.toFixed(2)}) as overhead Call writing pressures spot toward ${supportWall.strike.toLocaleString('en-IN')}.`,
    });
    if (primary) setups.push(primary);

    const itmPutRow = rowAtOffset(2);
    const conservative = buildTradeSetup({
      id: `conservative-pe-${itmPutRow.strike}`,
      tier: 'Conservative Setup',
      title: 'High-Delta ITM Put Buy',
      row: itmPutRow,
      type: 'PE',
      action: 'BUY',
      lotSize,
      slPct: 0.16,
      t1Pct: 0.28,
      t2Pct: 0.48,
      triggerNote: `Lower theta decay · High sensitivity (Delta ${itmPutRow.putDelta.toFixed(2)})`,
      rationale: `Deeper ITM Put protects against slow intraday chop while capturing any breakdown toward ${supportWall.strike.toLocaleString('en-IN')}.`,
    });
    if (conservative && conservative.strike !== primary?.strike) setups.push(conservative);

    const resCallRow = resistanceRow.callLTP > 2 ? resistanceRow : rowAtOffset(2);
    const wallSetup = buildTradeSetup({
      id: `wall-ce-sell-${resCallRow.strike}`,
      tier: 'Wall / Breakout Setup',
      title: 'Resistance Wall Call Sell',
      row: resCallRow,
      type: 'CE',
      action: 'SELL',
      lotSize,
      slPct: 0.35,
      t1Pct: 0.42,
      t2Pct: 0.68,
      triggerNote: `Backed by ${fmtCompactOi(resCallRow.callOI)} Call OI ceiling at ${resCallRow.strike.toLocaleString('en-IN')}`,
      rationale: `Writing Calls at the primary Call OI wall harvests theta decay while overhead supply defends ${resCallRow.strike.toLocaleString('en-IN')}.`,
    });
    if (wallSetup) setups.push(wallSetup);
  } else {
    const preferCallWall = resistanceWall.oi >= supportWall.oi;
    const wallRow = preferCallWall
      ? (resistanceRow.callLTP > 2 ? resistanceRow : rowAtOffset(2))
      : (supportRow.putLTP > 2 ? supportRow : rowAtOffset(-2));

    const primary = buildTradeSetup({
      id: `range-sell-${preferCallWall ? 'ce' : 'pe'}-${wallRow.strike}`,
      tier: 'Primary Setup',
      title: preferCallWall ? 'Range Ceiling Call Sell' : 'Range Floor Put Sell',
      row: wallRow,
      type: preferCallWall ? 'CE' : 'PE',
      action: 'SELL',
      lotSize,
      slPct: 0.32,
      t1Pct: 0.4,
      t2Pct: 0.65,
      triggerNote: `Sideways regime · Max Pain pinned at ${maxPain.toLocaleString('en-IN')}`,
      rationale: preferCallWall
        ? `Heavy Call OI (${fmtCompactOi(wallRow.callOI)}) caps rallies near ${wallRow.strike.toLocaleString('en-IN')}, making Call writing attractive for range decay.`
        : `Heavy Put OI (${fmtCompactOi(wallRow.putOI)}) cushions dips near ${wallRow.strike.toLocaleString('en-IN')}, favoring Put writing in a flat market.`,
    });
    if (primary) setups.push(primary);

    const callBreakoutRow = rowAtOffset(1);
    const upBreakout = buildTradeSetup({
      id: `breakout-ce-${callBreakoutRow.strike}`,
      tier: 'Conservative Setup',
      title: 'Upside Breakout Call',
      row: callBreakoutRow,
      type: 'CE',
      action: 'BUY',
      lotSize,
      slPct: 0.22,
      t1Pct: 0.4,
      t2Pct: 0.72,
      triggerNote: `Trigger only if ${symbol} breaks above ${(atmRow.strike + strikeStep).toLocaleString('en-IN')}`,
      rationale: `Prepared directional Call setup if bulls squeeze Call writers above ${resistanceWall.strike.toLocaleString('en-IN')}.`,
    });
    if (upBreakout) setups.push(upBreakout);

    const putBreakoutRow = rowAtOffset(-1);
    const downBreakout = buildTradeSetup({
      id: `breakdown-pe-${putBreakoutRow.strike}`,
      tier: 'Wall / Breakout Setup',
      title: 'Downside Breakdown Put',
      row: putBreakoutRow,
      type: 'PE',
      action: 'BUY',
      lotSize,
      slPct: 0.22,
      t1Pct: 0.4,
      t2Pct: 0.72,
      triggerNote: `Trigger only if ${symbol} slips below ${(atmRow.strike - strikeStep).toLocaleString('en-IN')}`,
      rationale: `Prepared directional Put setup if sellers crack the ${supportWall.strike.toLocaleString('en-IN')} Put OI wall.`,
    });
    if (downBreakout) setups.push(downBreakout);
  }

  const strikeMarkers: Record<number, StrikeMarker[]> = {};
  const addMarker = (strike: number, marker: StrikeMarker) => {
    if (!strikeMarkers[strike]) strikeMarkers[strike] = [];
    if (!strikeMarkers[strike].some((m) => m.role === marker.role)) {
      strikeMarkers[strike].push(marker);
    }
  };

  if (setups[0]) {
    addMarker(setups[0].strike, {
      role: 'PICK',
      shortLabel: `${setups[0].action} ${setups[0].type}`,
      tooltip: `Top Predicted Setup: ${setups[0].action} ${setups[0].strike} ${setups[0].type} @ ₹${setups[0].entryLtp.toFixed(2)}`,
    });
  }
  addMarker(supportWall.strike, {
    role: 'SUPPORT',
    shortLabel: 'SUP',
    tooltip: `Put OI Support Wall (${fmtCompactOi(supportWall.oi)} Put OI)`,
  });
  addMarker(resistanceWall.strike, {
    role: 'RESISTANCE',
    shortLabel: 'RES',
    tooltip: `Call OI Resistance Wall (${fmtCompactOi(resistanceWall.oi)} Call OI)`,
  });
  if (maxPain > 0) {
    addMarker(maxPain, {
      role: 'MAX_PAIN',
      shortLabel: 'MP',
      tooltip: `Max Pain Equilibrium Strike (${maxPain.toLocaleString('en-IN')})`,
    });
  }

  return {
    symbol,
    spotPrice,
    atmStrike: atmRow.strike,
    strikeStep,
    bias,
    signalTitle,
    actionHeadline,
    regime,
    confidence,
    score,
    bullishCount,
    bearishCount,
    neutralCount,
    pcr,
    intradayOiFlowRatio,
    totalCallOI,
    totalPutOI,
    totalCallChangeOI,
    totalPutChangeOI,
    maxPain,
    maxPainDiffPts,
    maxPainDiffPct,
    atmStraddle,
    expectedMovePts,
    expectedMovePct,
    expectedRangeLow,
    expectedRangeHigh,
    predictedSpotTarget,
    avgCallIV,
    avgPutIV,
    ivSkew,
    supportWall,
    resistanceWall,
    activePutWritingStrike,
    activeCallWritingStrike,
    summaryText,
    factors,
    setups,
    strikeMarkers,
  };
}
