import {
  ModelReport,
  trainReport,
  predictGain,
  type ValuationRating,
  type FinancialHealth,
  type OfferStructure,
  type SectorMomentum,
} from './ipoModel.js';

export interface IPORatingParams {
  companyName?: string;
  category?: 'Mainboard' | 'SME';
  status?: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  priceBandLow?: number;
  priceBandHigh?: number;
  issueSizeCr?: number;
  lotSize?: number;
  overallSubX?: number;
  qibSubX?: number;
  niiSubX?: number;
  retailSubX?: number;
  valuation?: ValuationRating;
  financials?: FinancialHealth;
  offerType?: OfferStructure;
  sectorMomentum?: SectorMomentum;
  model?: ModelReport;
}

export interface IPOFactorBreakdown {
  id: string;
  label: string;
  score: number;
  maxScore: number;
  status: 'Positive' | 'Neutral' | 'Caution';
  detail: string;
}

export type IPORecommendation =
  | 'STRONG APPLY'
  | 'APPLY (LISTING GAINS)'
  | 'APPLY (LONG TERM)'
  | 'WAIT / MONITOR DAY-3 QIB'
  | 'AVOID';

export interface IPORatingResult {
  recommendation: IPORecommendation;
  riskLevel: 'Low' | 'Moderate' | 'High';
  horizonAdvice: string;
  score: number;
  maxScore: number;
  confidencePct: number;
  estimatedListingGainPct: number;
  predictedListingPrice: number | null;
  gainLowPct: number;
  gainHighPct: number;
  minInvestmentRs: number | null;
  factors: IPOFactorBreakdown[];
  reasons: string[];
  riskFlags: string[];
}

export function calculateIPOScore(params: IPORatingParams): IPORatingResult {
  const category = params.category || 'Mainboard';
  const isSme = category === 'SME';
  const sub = Math.max(0, params.overallSubX ?? 0);
  const qib = Math.max(0, params.qibSubX ?? 0);
  const nii = Math.max(0, params.niiSubX ?? 0);
  const retail = Math.max(0, params.retailSubX ?? 0);
  const issueSize = Math.max(0, params.issueSizeCr ?? 0);
  const valuation: ValuationRating = params.valuation || 'Fair';
  const financials: FinancialHealth = params.financials || 'Stable';
  const offerType: OfferStructure = params.offerType || 'Mixed';
  const sector: SectorMomentum = params.sectorMomentum || 'Neutral';
  const hasDemandData = sub > 0 || qib > 0 || nii > 0 || retail > 0;

  const factors: IPOFactorBreakdown[] = [];
  const reasons: string[] = [];
  const riskFlags: string[] = [];

  let qibScore = 12;
  let qibStatus: IPOFactorBreakdown['status'] = 'Neutral';
  let qibDetail = 'No QIB bidding data yet — monitor final-day institutional book.';
  if (qib > 0) {
    if (qib >= 25) {
      qibScore = 25;
      qibStatus = 'Positive';
      qibDetail = `Very strong institutional conviction (${qib}x QIB) — funds & FIIs aggressively bidding.`;
      reasons.push(`QIB institutional book is heavily oversubscribed at ${qib}x, signaling high smart-money conviction.`);
    } else if (qib >= 10) {
      qibScore = 21;
      qibStatus = 'Positive';
      qibDetail = `Solid institutional demand (${qib}x QIB) supporting healthy listing stability.`;
      reasons.push(`Healthy QIB institutional demand at ${qib}x backs the issue valuation.`);
    } else if (qib >= 3) {
      qibScore = 16;
      qibStatus = 'Positive';
      qibDetail = `Constructive QIB participation (${qib}x).`;
      reasons.push(`QIB portion is comfortably covered at ${qib}x.`);
    } else if (qib >= 1) {
      qibScore = 11;
      qibStatus = 'Neutral';
      qibDetail = `Modest institutional demand (${qib}x QIB) — wait for stronger build-up if still open.`;
    } else {
      qibScore = 4;
      qibStatus = 'Caution';
      qibDetail = `Under-subscribed QIB book (${qib}x) — institutional caution.`;
      riskFlags.push(`Muted QIB subscription (${qib}x) indicates limited institutional appetite so far.`);
    }
  } else if (sub > 0) {
    qibScore = sub >= 10 ? 14 : 9;
    qibDetail = 'QIB split not reported separately — relying on total demand.';
  }
  factors.push({
    id: 'qib',
    label: 'QIB Institutional Demand',
    score: qibScore,
    maxScore: 25,
    status: qibStatus,
    detail: qibDetail,
  });

  let demandScore = 10;
  let demandStatus: IPOFactorBreakdown['status'] = 'Neutral';
  let demandDetail = 'Subscription book yet to open or build momentum.';
  if (sub > 0 || nii > 0 || retail > 0) {
    let pts = 0;
    if (sub >= 40) pts += 12;
    else if (sub >= 15) pts += 10;
    else if (sub >= 5) pts += 8;
    else if (sub >= 1.5) pts += 5;
    else if (sub > 0) pts += 2;

    if (nii >= 20) pts += 4;
    else if (nii >= 5) pts += 3;
    else if (nii >= 1) pts += 2;
    else if (nii === 0 && sub >= 5) pts += 2;

    if (retail >= 10) pts += 4;
    else if (retail >= 3) pts += 3;
    else if (retail >= 1) pts += 2;
    else if (retail === 0 && sub >= 3) pts += 2;

    demandScore = Math.min(20, pts);
    if (demandScore >= 15) {
      demandStatus = 'Positive';
      demandDetail = `Broad-based oversubscription (Total ${sub}x${nii ? ` · NII ${nii}x` : ''}${retail ? ` · Retail ${retail}x` : ''}).`;
      reasons.push(`Strong demand breadth across categories (Overall ${sub}x${nii ? `, NII ${nii}x` : ''}${retail ? `, Retail ${retail}x` : ''}).`);
    } else if (demandScore >= 9) {
      demandStatus = 'Neutral';
      demandDetail = `Moderate subscription coverage (Total ${sub}x).`;
    } else {
      demandStatus = 'Caution';
      demandDetail = `Weak overall subscription (${sub}x) raises post-listing drawdown risk.`;
      riskFlags.push(`Low overall subscription (${sub}x) increases the risk of a flat or discounted listing.`);
    }
  }
  factors.push({
    id: 'demand',
    label: 'Overall, NII & Retail Demand',
    score: demandScore,
    maxScore: 20,
    status: demandStatus,
    detail: demandDetail,
  });

  let finScore = 13;
  let finStatus: IPOFactorBreakdown['status'] = 'Neutral';
  let finDetail = 'Stable revenues and steady operating margins.';
  if (financials === 'Strong') {
    finScore = 20;
    finStatus = 'Positive';
    finDetail = 'Strong revenue & profit growth with healthy ROE/cash flows.';
    reasons.push('Consistent revenue expansion and healthy profitability support long-term compounding.');
  } else if (financials === 'Weak') {
    finScore = 4;
    finStatus = 'Caution';
    finDetail = 'Loss-making profile, inconsistent profits, or stretched leverage.';
    riskFlags.push('Weak profitability or high debt leaves little margin of safety after listing.');
  }
  factors.push({
    id: 'fundamentals',
    label: 'Business & Financial Strength',
    score: finScore,
    maxScore: 20,
    status: finStatus,
    detail: finDetail,
  });

  let valScore = 10;
  let valStatus: IPOFactorBreakdown['status'] = 'Neutral';
  let valDetail = 'Priced roughly in line with listed sector peers.';
  if (valuation === 'Attractive') {
    valScore = 15;
    valStatus = 'Positive';
    valDetail = 'Reasonable P/E & valuation leaves clear upside on the table for investors.';
    reasons.push('Attractive pricing relative to peers creates a favorable risk-reward buffer.');
  } else if (valuation === 'Expensive') {
    valScore = 3;
    valStatus = 'Caution';
    valDetail = 'Aggressive pricing leaves limited room for post-listing re-rating.';
    riskFlags.push('Expensive issue valuation can cap listing gains if broader market cools.');
  }
  factors.push({
    id: 'valuation',
    label: 'Valuation Comfort',
    score: valScore,
    maxScore: 15,
    status: valStatus,
    detail: valDetail,
  });

  let structScore = 6;
  let structStatus: IPOFactorBreakdown['status'] = 'Neutral';
  const structNotes: string[] = [];
  if (offerType === 'Fresh') {
    structScore += 3;
    structNotes.push('Fresh issue funds directly support business expansion / debt reduction');
    reasons.push('Fresh issue structure deploys capital into business growth rather than promoter exits.');
  } else if (offerType === 'OFS') {
    structScore -= 3;
    structNotes.push('100% OFS — proceeds go to existing shareholders');
    riskFlags.push('Pure Offer for Sale (OFS): no fresh growth capital enters the company.');
  } else {
    structNotes.push('Balanced mix of Fresh Issue & OFS');
  }

  if (issueSize > 0) {
    if (issueSize > 10000) {
      structScore -= 1;
      structNotes.push(`Mega issue (₹${issueSize.toLocaleString('en-IN')} Cr) requires sustained institutional absorption`);
    } else if (issueSize <= 1000 && issueSize >= 150) {
      structScore += 1;
      structNotes.push(`Optimal mid-size float (₹${issueSize.toLocaleString('en-IN')} Cr)`);
    }
  }
  structScore = Math.max(1, Math.min(10, structScore));
  structStatus = structScore >= 8 ? 'Positive' : structScore <= 4 ? 'Caution' : 'Neutral';
  factors.push({
    id: 'structure',
    label: 'Offer Structure & Issue Size',
    score: structScore,
    maxScore: 10,
    status: structStatus,
    detail: `${structNotes.join(' · ')}.`,
  });

  let secScore = 6;
  let secStatus: IPOFactorBreakdown['status'] = 'Neutral';
  let secDetail = 'Balanced industry outlook with steady capital flows.';
  if (sector === 'Hot') {
    secScore = 10;
    secStatus = 'Positive';
    secDetail = 'High institutional inflows and strong sector tailwinds.';
    reasons.push('Favorable sector momentum boosts post-listing demand and peer multiples.');
  } else if (sector === 'Weak') {
    secScore = 2;
    secStatus = 'Caution';
    secDetail = 'Sector facing margin pressure or subdued investor flows.';
    riskFlags.push('Subdued sector sentiment can weigh on listing-day follow-through.');
  }
  factors.push({
    id: 'sector',
    label: 'Sector Tailwinds',
    score: secScore,
    maxScore: 10,
    status: secStatus,
    detail: secDetail,
  });

  if (isSme) {
    riskFlags.push('SME segment IPOs require larger minimum capital and carry higher post-listing liquidity volatility.');
  }

  const totalScore = factors.reduce((sum, f) => sum + f.score, 0);
  const maxScore = 100;

  const model = params.model ?? trainReport([]);
  const pred = predictGain(
    {
      subX: sub || undefined,
      qibX: qib || undefined,
      niiX: nii || undefined,
      retailX: retail || undefined,
      issueSizeCr: issueSize || undefined,
      valuation,
      financials,
      offerType,
      sectorMomentum: sector,
      isSme,
    },
    model
  );

  let recommendation: IPORecommendation = 'AVOID';
  let horizonAdvice = 'Skip this issue — risk-reward is unfavorable at current parameters.';

  const strongFundamentals = financials === 'Strong' && valuation !== 'Expensive';
  const strongDemand = qib >= 10 || sub >= 15;
  const isWaitingForBids = !hasDemandData && params.status !== 'Closed' && params.status !== 'Listed';

  if (isWaitingForBids && totalScore >= 48 && totalScore < 72) {
    recommendation = 'WAIT / MONITOR DAY-3 QIB';
    horizonAdvice = 'Track institutional (QIB) demand on the final bidding day before committing capital.';
  } else if (totalScore >= 75 && (strongFundamentals || strongDemand)) {
    recommendation = 'STRONG APPLY';
    horizonAdvice = strongFundamentals
      ? 'High-conviction candidate for both listing gains and long-term portfolio holding.'
      : 'Strong institutional demand and momentum favor applying for listing gains.';
  } else if (totalScore >= 60) {
    if (strongFundamentals && !strongDemand) {
      recommendation = 'APPLY (LONG TERM)';
      horizonAdvice = 'Fundamentally sound business at fair pricing — suited for medium-to-long-term investors.';
    } else {
      recommendation = 'APPLY (LISTING GAINS)';
      horizonAdvice = 'Healthy demand and pricing setup — consider applying with a listing-day review.';
    }
  } else if (totalScore >= 46) {
    recommendation = 'WAIT / MONITOR DAY-3 QIB';
    horizonAdvice = 'Mixed signals — only consider applying if final-day QIB subscription crosses 5x.';
  } else {
    recommendation = 'AVOID';
    horizonAdvice = 'Weak fundamentals, rich valuation, or muted demand — better to skip and preserve capital.';
  }

  let riskPoints = 0;
  if (isSme) riskPoints += 2;
  if (financials === 'Weak') riskPoints += 2;
  if (valuation === 'Expensive') riskPoints += 2;
  if (offerType === 'OFS') riskPoints += 1;
  if (hasDemandData && sub < 1.5) riskPoints += 2;
  if (sector === 'Weak') riskPoints += 1;

  const riskLevel: 'Low' | 'Moderate' | 'High' =
    riskPoints >= 4 ? 'High' : riskPoints >= 2 ? 'Moderate' : 'Low';

  const dataCompletenessBonus = (hasDemandData ? 10 : 0) + (qib > 0 ? 6 : 0) + (issueSize > 0 ? 4 : 0);
  const trainBonus = model.trained ? Math.min(8, model.n) : 0;
  const confidencePct = Math.round(
    Math.min(94, Math.max(52, 54 + dataCompletenessBonus + trainBonus + (totalScore >= 75 || totalScore <= 35 ? 6 : 0)))
  );

  const estimatedListingGainPct = Math.round(pred.gain);
  const predictedListingPrice =
    params.priceBandHigh && params.priceBandHigh > 0
      ? Math.round(params.priceBandHigh * (1 + pred.gain / 100))
      : null;
  const minInvestmentRs =
    params.priceBandHigh && params.lotSize && params.priceBandHigh > 0 && params.lotSize > 0
      ? Math.round(params.priceBandHigh * params.lotSize)
      : null;

  reasons.push(
    `Multi-factor prediction model forecasts ${pred.gain >= 0 ? '+' : ''}${pred.gain.toFixed(1)}% listing move (range ${pred.low.toFixed(0)}% to ${pred.high.toFixed(0)}%)${
      predictedListingPrice ? ` — est. listing near ₹${predictedListingPrice.toLocaleString('en-IN')}` : ''
    }${
      model.trained ? ` · calibrated on ${model.n} past IPOs.` : ' · institutional multi-factor prior.'
    }`
  );

  return {
    recommendation,
    riskLevel,
    horizonAdvice,
    score: totalScore,
    maxScore,
    confidencePct,
    estimatedListingGainPct,
    predictedListingPrice,
    gainLowPct: Math.round(pred.low),
    gainHighPct: Math.round(pred.high),
    minInvestmentRs,
    factors,
    reasons,
    riskFlags,
  };
}
