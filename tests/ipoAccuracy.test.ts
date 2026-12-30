import { describe, it, expect } from 'vitest';
import {
  evaluateIpoAccuracy,
  buildTrainingSamplesFromAccuracy,
  type IPOAccuracyInput,
} from '../src/utils/ipoAccuracy';

const sampleInputs: IPOAccuracyInput[] = [
  {
    name: 'Alpha Tech',
    symbol: 'ALPHATECH.NS',
    displaySymbol: 'ALPHATECH',
    exchange: 'NSE',
    category: 'Mainboard',
    sector: 'IT & Technology',
    listingDate: '2026-12-24',
    issuePrice: 400,
    priceLow: 380,
    issueSizeCr: 1000,
    lotSize: 37,
    financialProfile: 'Strong',
    subscriptionX: 60,
    qibSubX: 120,
    niiSubX: 50,
    retailSubX: 25,
    listingOpen: 500, // +25%
    listingClose: 488,
    currentPrice: 520, // +30%
  },
  {
    name: 'Beta Infra',
    symbol: 'BETAINFRA.NS',
    displaySymbol: 'BETAINFRA',
    exchange: 'NSE',
    category: 'Mainboard',
    sector: 'Infrastructure & Realty',
    listingDate: '2026-12-22',
    issuePrice: 200,
    priceLow: 190,
    issueSizeCr: 600,
    lotSize: 75,
    financialProfile: 'Weak',
    subscriptionX: 1.1,
    qibSubX: 0.4,
    niiSubX: 0.8,
    retailSubX: 1.2,
    listingOpen: 176, // -12%
    listingClose: 170,
    currentPrice: 160, // -20%
  },
  {
    name: 'Gamma Packaging',
    symbol: 'GAMMA-SM.NS',
    displaySymbol: 'GAMMA-SM',
    exchange: 'NSE',
    category: 'SME',
    sector: 'Packaging & Materials',
    listingDate: '2026-12-20',
    issuePrice: 100,
    priceLow: 100,
    issueSizeCr: 30,
    lotSize: 1200,
    financialProfile: 'Stable',
    subscriptionX: 2.0,
    qibSubX: null,
    niiSubX: 1.5,
    retailSubX: 2.4,
    listingOpen: 105, // +5%
    listingClose: 103,
    currentPrice: 92, // -8%
  },
];

describe('ipoAccuracy', () => {
  it('computes accurate summary KPIs, MAE, RMSE, bias, and segment buckets on listing_open basis', () => {
    const res = evaluateIpoAccuracy(sampleInputs, undefined, 'listing_open');
    expect(res.rows).toHaveLength(3);
    // Most recent listing sorted first
    expect(res.rows[0].input.name).toBe('Alpha Tech');
    expect(res.rows[0].actualListingGainPct).toBe(25);
    expect(res.rows[0].actualCurrentGainPct).toBe(30);
    expect(res.rows[0].postListingDriftPct).toBe(4);
    expect(res.rows[0].directionHit).toBe(true);

    expect(res.summary.count).toBe(3);
    expect(res.summary.basis).toBe('listing_open');
    expect(res.summary.positiveListings).toBe(2);
    expect(res.summary.negativeListings).toBe(1);
    expect(res.summary.maePp).not.toBeNull();
    expect(res.summary.rmsePp).not.toBeNull();
    expect(res.summary.rmsePp!).toBeGreaterThanOrEqual(res.summary.maePp!);
    expect(res.summary.byCategory.map((b) => b.label)).toEqual(['Mainboard', 'SME']);
    expect(res.summary.byCategory[0].count).toBe(2);
    expect(res.summary.byCategory[1].count).toBe(1);
    expect(res.summary.byVerdict.map((b) => b.label)).toEqual(['Apply', 'Monitor', 'Avoid']);
  });

  it('switches actual gain and direction accuracy when evaluated on current post-listing basis', () => {
    const openEval = evaluateIpoAccuracy(sampleInputs, undefined, 'listing_open');
    const curEval = evaluateIpoAccuracy(sampleInputs, undefined, 'current');
    expect(curEval.summary.basis).toBe('current');

    const gammaOpen = openEval.rows.find((r) => r.input.name === 'Gamma Packaging')!;
    const gammaCur = curEval.rows.find((r) => r.input.name === 'Gamma Packaging')!;
    expect(gammaOpen.actualGainPct).toBe(5);
    expect(gammaCur.actualGainPct).toBe(-8);
    expect(curEval.summary.avgActualCurrentGainPct).toBe(curEval.summary.avgActualListingGainPct === openEval.summary.avgActualListingGainPct ? Number(((30 - 20 - 8) / 3).toFixed(2)) : 0);
  });

  it('handles empty or invalid price inputs gracefully', () => {
    const res = evaluateIpoAccuracy(
      [
        {
          ...sampleInputs[0],
          issuePrice: 0,
        },
      ],
      undefined,
      'listing_open'
    );
    expect(res.rows).toHaveLength(0);
    expect(res.summary.count).toBe(0);
    expect(res.summary.rating).toBe('No Data');
    expect(res.summary.directionAccuracyPct).toBeNull();
  });

  it('builds valid calibration training samples from verified rows', () => {
    const res = evaluateIpoAccuracy(sampleInputs, undefined, 'listing_open');
    const samples = buildTrainingSamplesFromAccuracy(res.rows);
    expect(samples).toHaveLength(3);
    expect(samples.find((s) => s.name === 'Alpha Tech')?.actualGainPct).toBe(25);
    expect(samples.find((s) => s.name === 'Gamma Packaging')?.isSme).toBe(true);
  });
});
