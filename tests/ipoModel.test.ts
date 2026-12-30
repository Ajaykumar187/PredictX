import { describe, it, expect } from 'vitest';
import { featurize, fit, trainReport, predictGain, PRIOR_W, FEATURES, type IPOSample } from '../src/utils/ipoModel';
import { calibrateAiPrediction } from '../src/server/ipoAiPredictor';

const hot: IPOSample = { subX: 120, qibX: 150, niiX: 200, retailX: 40, issueSizeCr: 800, valuation: 'Attractive', financials: 'Strong', offerType: 'Fresh', sectorMomentum: 'Hot' };
const cold: IPOSample = { subX: 0.8, qibX: 0.5, niiX: 0.6, retailX: 1.1, issueSizeCr: 8000, valuation: 'Expensive', financials: 'Weak', offerType: 'OFS', sectorMomentum: 'Weak' };

describe('ipoModel', () => {
  it('featurize length matches weights and features', () => {
    expect(featurize(hot)).toHaveLength(PRIOR_W.length);
    expect(FEATURES.length).toBe(PRIOR_W.length);
    expect(featurize(hot).every(Number.isFinite)).toBe(true);
  });
  it('featurize tolerates empty samples', () => {
    expect(featurize({}).every(Number.isFinite)).toBe(true);
  });
  it('fit with no usable data returns the prior', () => {
    expect(fit([])).toEqual(PRIOR_W);
    expect(fit([{ ...hot }])).toEqual(PRIOR_W); // no actualGainPct
  });
  it('prior model ranks a hot IPO above a cold one', () => {
    const rep = trainReport([]);
    expect(predictGain(hot, rep).gain).toBeGreaterThan(predictGain(cold, rep).gain);
  });
  it('applies a negative SME discount compared to an otherwise identical Mainboard IPO', () => {
    const rep = trainReport([]);
    const mb = predictGain({ subX: 12, qibX: 8, issueSizeCr: 200, isSme: false }, rep);
    const sme = predictGain({ subX: 12, qibX: 8, issueSizeCr: 200, isSme: true }, rep);
    expect(sme.gain).toBeLessThan(mb.gain);
    expect(sme.high - sme.low).toBeGreaterThan(mb.high - mb.low);
  });
  it('penalizes subscribed issues missing QIB institutional disclosure', () => {
    const rep = trainReport([]);
    const withQib = predictGain({ subX: 40, qibX: 10, issueSizeCr: 80, isSme: true }, rep);
    const missingQib = predictGain({ subX: 40, qibX: undefined, issueSizeCr: 80, isSme: true }, rep);
    expect(missingQib.gain).toBeLessThan(withQib.gain);
    expect(missingQib.high - missingQib.low).toBeGreaterThan(withQib.high - withQib.low);
  });
  it('predictions are clamped and the interval brackets the point estimate', () => {
    const rep = trainReport([]);
    const p = predictGain({ ...hot, subX: 1e6, qibX: 1e6 }, rep);
    expect(p.gain).toBeLessThanOrEqual(120);
    expect(p.low).toBeLessThanOrEqual(p.gain);
    expect(p.high).toBeGreaterThanOrEqual(p.gain);
  });
  it('trainReport reports leave-one-out metrics, bias, and segment-aware sigmas once n >= 3', () => {
    const data: IPOSample[] = [
      { ...hot, isSme: false, actualGainPct: 32 },
      { ...hot, subX: 80, isSme: false, actualGainPct: 24 },
      { ...cold, isSme: false, actualGainPct: -8 },
      { subX: 45, qibX: undefined, issueSizeCr: 40, isSme: true, actualGainPct: -18 },
      { subX: 18, qibX: 2, issueSizeCr: 55, isSme: true, actualGainPct: 14 },
    ];
    const r = trainReport(data);
    expect(r.n).toBe(5);
    expect(r.trained).toBe(true);
    expect(r.mae).not.toBeNull();
    expect(r.bias).not.toBeNull();
    expect(r.directionAcc!).toBeGreaterThanOrEqual(0);
    expect(r.directionAcc!).toBeLessThanOrEqual(100);
    expect(r.sigma).toBeGreaterThanOrEqual(5);
    expect(r.sigmaMainboard).toBeGreaterThanOrEqual(7);
    expect(r.sigmaSme).toBeGreaterThanOrEqual(14);
  });
  it('calibrateAiPrediction shrinks overly bullish SME/missing-QIB forecasts and caps confidence', () => {
    const rep = trainReport([]);
    const calibrated = calibrateAiPrediction(
      {
        name: 'Retail Hype SME',
        category: 'SME',
        issueSizeCr: 40,
        subscriptionX: 55,
        qibSubX: null,
      },
      45, // overly bullish raw AI gain
      40,
      50,
      88, // overconfident raw AI confidence
      'Stable',
      rep
    );
    expect(calibrated.gain).toBeLessThan(45);
    expect(calibrated.confidencePct).toBeLessThanOrEqual(68);
    expect(calibrated.high - calibrated.low).toBeGreaterThanOrEqual(rep.sigmaSme * 1.4);
  });
});
