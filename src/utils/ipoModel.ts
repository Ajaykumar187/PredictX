export type ValuationRating = 'Attractive' | 'Fair' | 'Expensive';
export type FinancialHealth = 'Strong' | 'Stable' | 'Weak';
export type OfferStructure = 'Fresh' | 'Mixed' | 'OFS';
export type SectorMomentum = 'Hot' | 'Neutral' | 'Weak';

export interface IPOSample {
  name?: string;
  subX?: number;
  qibX?: number;
  niiX?: number;
  retailX?: number;
  issueSizeCr?: number;
  valuation?: ValuationRating;
  financials?: FinancialHealth;
  offerType?: OfferStructure;
  sectorMomentum?: SectorMomentum;
  isSme?: boolean;
  actualGainPct?: number;
}

export const FEATURES = [
  'bias',
  'lnSub',
  'lnQib',
  'lnNii',
  'lnRetail',
  'lnSize',
  'valuation',
  'financials',
  'offerType',
  'sector',
  'sme',
] as const;

export const PRIOR_W = [-3.5, 3.0, 4.0, 1.2, 0.4, -0.8, 5.0, 3.5, 2.0, 2.5, -8.5];

const REF_SUB = Math.log(4);
const REF_QIB = Math.log(4);
const REF_NII = Math.log(4);
const REF_RETAIL = Math.log(3);
const REF_SIZE = Math.log(1000);

export function featurize(s: IPOSample): number[] {
  const valScore = s.valuation === 'Attractive' ? 1 : s.valuation === 'Expensive' ? -1 : 0;
  const finScore = s.financials === 'Strong' ? 1 : s.financials === 'Weak' ? -1 : 0;
  const offerScore = s.offerType === 'Fresh' ? 1 : s.offerType === 'OFS' ? -1 : 0;
  const secScore = s.sectorMomentum === 'Hot' ? 1 : s.sectorMomentum === 'Weak' ? -1 : 0;
  const hasQib = s.qibX != null && s.qibX > 0;
  const hasSub = s.subX != null && s.subX > 0;
  const qibFeature = hasQib
    ? Math.log(1 + s.qibX!) - REF_QIB
    : hasSub
      ? -REF_QIB * 0.65
      : 0;

  return [
    1,
    hasSub ? Math.log(1 + s.subX!) - REF_SUB : 0,
    qibFeature,
    s.niiX && s.niiX > 0 ? Math.log(1 + s.niiX) - REF_NII : 0,
    s.retailX && s.retailX > 0 ? Math.log(1 + s.retailX) - REF_RETAIL : 0,
    s.issueSizeCr && s.issueSizeCr > 0 ? Math.log(s.issueSizeCr) - REF_SIZE : 0,
    valScore,
    finScore,
    offerScore,
    secScore,
    s.isSme ? 1 : 0,
  ];
}

const dot = (a: number[], b: number[]) => a.reduce((t, v, i) => t + v * b[i], 0);

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-9;
    for (let k = c; k <= n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r) => r[n]);
}

export function fit(samples: IPOSample[], lambda = 15): number[] {
  const rows = samples.filter(
    (s) => Number.isFinite(s.actualGainPct) && ((s.subX ?? 0) > 0 || (s.qibX ?? 0) > 0)
  );
  if (!rows.length) return [...PRIOR_W];
  const p = PRIOR_W.length;
  const A = Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (_, j) => (i === j ? lambda : 0))
  );
  const b = PRIOR_W.map((w) => lambda * w);
  for (const s of rows) {
    const x = featurize(s);
    for (let i = 0; i < p; i++) {
      b[i] += x[i] * s.actualGainPct!;
      for (let j = 0; j < p; j++) A[i][j] += x[i] * x[j];
    }
  }
  return solve(A, b);
}

export interface ModelReport {
  weights: number[];
  n: number;
  trained: boolean;
  mae: number | null;
  priorMae: number | null;
  directionAcc: number | null;
  sigma: number;
  sigmaMainboard: number;
  sigmaSme: number;
  bias: number | null;
}

const DEFAULT_SIGMA_MAINBOARD = 9;
const DEFAULT_SIGMA_SME = 18;

export function trainReport(samples: IPOSample[]): ModelReport {
  const rows = samples.filter(
    (s) => Number.isFinite(s.actualGainPct) && ((s.subX ?? 0) > 0 || (s.qibX ?? 0) > 0)
  );
  const weights = fit(rows);
  if (rows.length < 3) {
    return {
      weights,
      n: rows.length,
      trained: rows.length > 0,
      mae: null,
      priorMae: null,
      directionAcc: null,
      sigma: DEFAULT_SIGMA_MAINBOARD,
      sigmaMainboard: DEFAULT_SIGMA_MAINBOARD,
      sigmaSme: DEFAULT_SIGMA_SME,
      bias: null,
    };
  }
  let err = 0;
  let perr = 0;
  let biasSum = 0;
  let hit = 0;
  let mbErr = 0;
  let mbCount = 0;
  let smeErr = 0;
  let smeCount = 0;

  rows.forEach((s, i) => {
    const w = fit(rows.filter((_, j) => j !== i));
    const pred = Math.max(-35, Math.min(100, dot(w, featurize(s))));
    const signedErr = s.actualGainPct! - pred;
    const absErr = Math.abs(signedErr);
    err += absErr;
    biasSum += signedErr;
    perr += Math.abs(dot(PRIOR_W, featurize(s)) - s.actualGainPct!);
    if (s.isSme) {
      smeErr += absErr;
      smeCount++;
    } else {
      mbErr += absErr;
      mbCount++;
    }
    if (
      Math.sign(pred) === Math.sign(s.actualGainPct!) ||
      (Math.abs(pred) < 1 && Math.abs(s.actualGainPct!) < 1) ||
      (Math.abs(s.actualGainPct!) < 1 && Math.abs(pred) <= 5)
    ) {
      hit++;
    }
  });
  const mae = err / rows.length;
  const sigmaMainboard =
    mbCount >= 3
      ? Math.max(7, Math.min(22, (mbErr / mbCount) * 1.4))
      : Math.max(8, Math.min(20, mae * 1.2));
  const sigmaSme =
    smeCount >= 3
      ? Math.max(14, Math.min(35, (smeErr / smeCount) * 1.45))
      : Math.max(DEFAULT_SIGMA_SME, sigmaMainboard * 1.6);

  return {
    weights,
    n: rows.length,
    trained: true,
    mae,
    priorMae: perr / rows.length,
    directionAcc: (hit / rows.length) * 100,
    sigma: Math.max(5, mae * 1.25),
    sigmaMainboard,
    sigmaSme,
    bias: biasSum / rows.length,
  };
}

export function predictGain(s: IPOSample, report: ModelReport) {
  const raw = dot(report.weights, featurize(s));
  const gain = Math.max(-35, Math.min(100, raw));
  const baseSigma = s.isSme
    ? (report.sigmaSme ?? Math.max(DEFAULT_SIGMA_SME, report.sigma * 1.6))
    : (report.sigmaMainboard ?? report.sigma);
  const missingQibPenalty = (s.subX ?? 0) > 0 && !(s.qibX && s.qibX > 0) ? 3 : 0;
  const effectiveSigma = baseSigma + missingQibPenalty;

  return {
    gain,
    low: Math.max(-45, gain - effectiveSigma),
    high: Math.min(125, gain + effectiveSigma),
  };
}
