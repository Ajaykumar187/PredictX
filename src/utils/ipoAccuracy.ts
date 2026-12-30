import type { FinancialHealth, IPOSample, ModelReport } from './ipoModel.js';
import { calculateIPOScore, type IPORecommendation } from './ipoPredictor.js';

export type IPOAccuracyBasis = 'listing_open' | 'current';

export interface IPOAccuracyInput {
  name: string;
  slug?: string;
  symbol: string;
  displaySymbol: string;
  exchange: string;
  category: 'Mainboard' | 'SME';
  sector?: string;
  listingDate: string;
  issuePrice: number;
  priceLow?: number | null;
  issueSizeCr?: number | null;
  lotSize?: number | null;
  hasAnchorBook?: boolean;
  financialProfile?: FinancialHealth;
  subscriptionX?: number | null;
  qibSubX?: number | null;
  niiSubX?: number | null;
  retailSubX?: number | null;
  listingOpen: number;
  listingClose?: number | null;
  currentPrice: number;
  highSinceListing?: number | null;
  lowSinceListing?: number | null;
  changeSinceListingPct?: number | null;
}

export interface IPOAccuracyRow {
  input: IPOAccuracyInput;
  predictedGainPct: number;
  gainLowPct: number;
  gainHighPct: number;
  predictedListingPrice: number | null;
  score: number;
  confidencePct: number;
  recommendation: IPORecommendation;
  actualListingGainPct: number;
  actualCurrentGainPct: number;
  actualGainPct: number;
  actualPrice: number;
  postListingDriftPct: number;
  errorPp: number;
  absErrorPp: number;
  directionHit: boolean;
  withinBandHit: boolean;
  verdictOutcome: 'HIT' | 'MISS' | 'NEUTRAL';
  rowAccuracyPct: number;
  daysSinceListing: number;
}

export interface IPOAccuracyBucket {
  label: string;
  count: number;
  directionAccuracyPct: number | null;
  maePp: number | null;
  avgPredictedGainPct: number | null;
  avgActualGainPct: number | null;
}

export interface IPOAccuracySummary {
  basis: IPOAccuracyBasis;
  count: number;
  directionHits: number;
  directionAccuracyPct: number | null;
  withinBandHits: number;
  withinBandRatePct: number | null;
  verdictEvaluated: number;
  verdictHits: number;
  verdictWinRatePct: number | null;
  maePp: number | null;
  rmsePp: number | null;
  biasPp: number | null;
  avgPredictedGainPct: number | null;
  avgActualListingGainPct: number | null;
  avgActualCurrentGainPct: number | null;
  avgPostListingDriftPct: number | null;
  positiveListings: number;
  negativeListings: number;
  rating: 'High' | 'Moderate' | 'Calibrating' | 'No Data';
  byCategory: IPOAccuracyBucket[];
  byVerdict: IPOAccuracyBucket[];
}

export interface IPOAccuracyEvaluation {
  rows: IPOAccuracyRow[];
  summary: IPOAccuracySummary;
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function isDirectionHit(pred: number, actual: number): boolean {
  if (Math.abs(pred) < 1 && Math.abs(actual) < 1) return true;
  if (Math.abs(actual) < 1) return Math.abs(pred) <= 5;
  return Math.sign(pred) === Math.sign(actual);
}

function verdictGroup(rec: IPORecommendation): 'Apply' | 'Monitor' | 'Avoid' {
  if (rec === 'STRONG APPLY' || rec === 'APPLY (LISTING GAINS)' || rec === 'APPLY (LONG TERM)') {
    return 'Apply';
  }
  if (rec === 'AVOID') return 'Avoid';
  return 'Monitor';
}

function computeVerdictOutcome(rec: IPORecommendation, actualGainPct: number): 'HIT' | 'MISS' | 'NEUTRAL' {
  const grp = verdictGroup(rec);
  if (grp === 'Apply') return actualGainPct > 0 ? 'HIT' : 'MISS';
  if (grp === 'Avoid') return actualGainPct <= 0 ? 'HIT' : 'MISS';
  return 'NEUTRAL';
}

function computeDaysSince(dateStr: string): number {
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / 86_400_000));
}

function buildBucket(label: string, rows: IPOAccuracyRow[]): IPOAccuracyBucket {
  if (rows.length === 0) {
    return {
      label,
      count: 0,
      directionAccuracyPct: null,
      maePp: null,
      avgPredictedGainPct: null,
      avgActualGainPct: null,
    };
  }
  const hits = rows.filter((r) => r.directionHit).length;
  const mae = rows.reduce((s, r) => s + r.absErrorPp, 0) / rows.length;
  const avgPred = rows.reduce((s, r) => s + r.predictedGainPct, 0) / rows.length;
  const avgAct = rows.reduce((s, r) => s + r.actualGainPct, 0) / rows.length;
  return {
    label,
    count: rows.length,
    directionAccuracyPct: round2((hits / rows.length) * 100),
    maePp: round2(mae),
    avgPredictedGainPct: round2(avgPred),
    avgActualGainPct: round2(avgAct),
  };
}

export function evaluateIpoAccuracy(
  inputs: IPOAccuracyInput[],
  model?: ModelReport,
  basis: IPOAccuracyBasis = 'listing_open'
): IPOAccuracyEvaluation {
  const rows: IPOAccuracyRow[] = [];

  for (const input of inputs) {
    if (!(input.issuePrice > 0) || !(input.listingOpen > 0) || !(input.currentPrice > 0)) {
      continue;
    }

    const pred = calculateIPOScore({
      companyName: input.name,
      category: input.category,
      status: 'Listed',
      priceBandLow: input.priceLow ?? input.issuePrice,
      priceBandHigh: input.issuePrice,
      issueSizeCr: input.issueSizeCr ?? undefined,
      lotSize: input.lotSize ?? undefined,
      overallSubX: input.subscriptionX ?? undefined,
      qibSubX: input.qibSubX ?? undefined,
      niiSubX: input.niiSubX ?? undefined,
      retailSubX: input.retailSubX ?? undefined,
      financials: input.financialProfile || 'Stable',
      valuation: 'Fair',
      offerType: 'Mixed',
      sectorMomentum: 'Neutral',
      model,
    });

    const actualListingGainPct = round2(((input.listingOpen - input.issuePrice) / input.issuePrice) * 100);
    const actualCurrentGainPct = round2(((input.currentPrice - input.issuePrice) / input.issuePrice) * 100);
    const actualGainPct = basis === 'current' ? actualCurrentGainPct : actualListingGainPct;
    const actualPrice = basis === 'current' ? input.currentPrice : input.listingOpen;
    const postListingDriftPct =
      input.changeSinceListingPct != null && Number.isFinite(input.changeSinceListingPct)
        ? round2(input.changeSinceListingPct)
        : round2(((input.currentPrice - input.listingOpen) / input.listingOpen) * 100);

    const errorPp = round2(actualGainPct - pred.estimatedListingGainPct);
    const absErrorPp = round2(Math.abs(errorPp));
    const directionHit = isDirectionHit(pred.estimatedListingGainPct, actualGainPct);
    const withinBandHit = actualGainPct >= pred.gainLowPct && actualGainPct <= pred.gainHighPct;
    const verdictOutcome = computeVerdictOutcome(pred.recommendation, actualGainPct);
    const rowAccuracyPct = Math.max(0, Math.min(100, Math.round(100 - absErrorPp * 2)));

    rows.push({
      input,
      predictedGainPct: pred.estimatedListingGainPct,
      gainLowPct: pred.gainLowPct,
      gainHighPct: pred.gainHighPct,
      predictedListingPrice: pred.predictedListingPrice,
      score: pred.score,
      confidencePct: pred.confidencePct,
      recommendation: pred.recommendation,
      actualListingGainPct,
      actualCurrentGainPct,
      actualGainPct,
      actualPrice,
      postListingDriftPct,
      errorPp,
      absErrorPp,
      directionHit,
      withinBandHit,
      verdictOutcome,
      rowAccuracyPct,
      daysSinceListing: computeDaysSince(input.listingDate),
    });
  }

  rows.sort((a, b) => b.input.listingDate.localeCompare(a.input.listingDate));

  if (rows.length === 0) {
    return {
      rows: [],
      summary: {
        basis,
        count: 0,
        directionHits: 0,
        directionAccuracyPct: null,
        withinBandHits: 0,
        withinBandRatePct: null,
        verdictEvaluated: 0,
        verdictHits: 0,
        verdictWinRatePct: null,
        maePp: null,
        rmsePp: null,
        biasPp: null,
        avgPredictedGainPct: null,
        avgActualListingGainPct: null,
        avgActualCurrentGainPct: null,
        avgPostListingDriftPct: null,
        positiveListings: 0,
        negativeListings: 0,
        rating: 'No Data',
        byCategory: [],
        byVerdict: [],
      },
    };
  }

  const n = rows.length;
  const directionHits = rows.filter((r) => r.directionHit).length;
  const withinBandHits = rows.filter((r) => r.withinBandHit).length;
  const verdictEvalRows = rows.filter((r) => r.verdictOutcome !== 'NEUTRAL');
  const verdictHits = verdictEvalRows.filter((r) => r.verdictOutcome === 'HIT').length;

  const maePp = round2(rows.reduce((s, r) => s + r.absErrorPp, 0) / n);
  const rmsePp = round2(Math.sqrt(rows.reduce((s, r) => s + r.errorPp * r.errorPp, 0) / n));
  const biasPp = round2(rows.reduce((s, r) => s + r.errorPp, 0) / n);
  const avgPredictedGainPct = round2(rows.reduce((s, r) => s + r.predictedGainPct, 0) / n);
  const avgActualListingGainPct = round2(rows.reduce((s, r) => s + r.actualListingGainPct, 0) / n);
  const avgActualCurrentGainPct = round2(rows.reduce((s, r) => s + r.actualCurrentGainPct, 0) / n);
  const avgPostListingDriftPct = round2(rows.reduce((s, r) => s + r.postListingDriftPct, 0) / n);
  const positiveListings = rows.filter((r) => r.actualGainPct > 0).length;
  const negativeListings = rows.filter((r) => r.actualGainPct < 0).length;
  const directionAccuracyPct = round2((directionHits / n) * 100);
  const withinBandRatePct = round2((withinBandHits / n) * 100);
  const verdictWinRatePct =
    verdictEvalRows.length > 0 ? round2((verdictHits / verdictEvalRows.length) * 100) : null;

  let rating: IPOAccuracySummary['rating'] = 'Calibrating';
  if (n >= 5) {
    if (directionAccuracyPct >= 70 && maePp <= 15) rating = 'High';
    else if (directionAccuracyPct >= 55 && maePp <= 25) rating = 'Moderate';
  }

  const byCategory: IPOAccuracyBucket[] = [
    buildBucket('Mainboard', rows.filter((r) => r.input.category === 'Mainboard')),
    buildBucket('SME', rows.filter((r) => r.input.category === 'SME')),
  ];

  const byVerdict: IPOAccuracyBucket[] = [
    buildBucket('Apply', rows.filter((r) => verdictGroup(r.recommendation) === 'Apply')),
    buildBucket('Monitor', rows.filter((r) => verdictGroup(r.recommendation) === 'Monitor')),
    buildBucket('Avoid', rows.filter((r) => verdictGroup(r.recommendation) === 'Avoid')),
  ];

  return {
    rows,
    summary: {
      basis,
      count: n,
      directionHits,
      directionAccuracyPct,
      withinBandHits,
      withinBandRatePct,
      verdictEvaluated: verdictEvalRows.length,
      verdictHits,
      verdictWinRatePct,
      maePp,
      rmsePp,
      biasPp,
      avgPredictedGainPct,
      avgActualListingGainPct,
      avgActualCurrentGainPct,
      avgPostListingDriftPct,
      positiveListings,
      negativeListings,
      rating,
      byCategory,
      byVerdict,
    },
  };
}

export function buildTrainingSamplesFromInputs(inputs: IPOAccuracyInput[]): IPOSample[] {
  return inputs
    .filter(
      (i) =>
        i.issuePrice > 0 &&
        i.listingOpen > 0 &&
        ((i.subscriptionX ?? 0) > 0 || (i.qibSubX ?? 0) > 0)
    )
    .map((i) => ({
      name: i.name,
      subX: i.subscriptionX ?? undefined,
      qibX: i.qibSubX ?? undefined,
      niiX: i.niiSubX ?? undefined,
      retailX: i.retailSubX ?? undefined,
      issueSizeCr: i.issueSizeCr ?? undefined,
      valuation: 'Fair',
      financials: i.financialProfile || 'Stable',
      offerType: 'Mixed',
      sectorMomentum: 'Neutral',
      isSme: i.category === 'SME',
      actualGainPct: round2(((i.listingOpen - i.issuePrice) / i.issuePrice) * 100),
    }));
}

export function buildTrainingSamplesFromAccuracy(rows: IPOAccuracyRow[]): IPOSample[] {
  return buildTrainingSamplesFromInputs(rows.map((r) => r.input));
}
