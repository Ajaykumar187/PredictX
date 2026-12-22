import { describe, it, expect } from 'vitest';
import {
  calculateEMI,
  calculateCAGR,
  calculateXIRR,
  calculateBrokerage,
  calculateCapitalGainsTax,
  calculateGoalSIP,
  calculateRetirementCorpus,
  calculatePositionSize,
} from '../src/utils/calculators';

describe('calculateEMI', () => {
  it('matches the standard EMI formula (10L, 10%, 120 months)', () => {
    const r = calculateEMI(1_000_000, 10, 120);
    expect(r.emi).toBeCloseTo(13215.07, 1);
    expect(r.totalPayment).toBeCloseTo(r.emi * 120, 0);
    expect(r.totalInterest).toBeCloseTo(r.totalPayment - 1_000_000, 0);
  });
  it('handles 0% interest', () => {
    expect(calculateEMI(120_000, 0, 12).emi).toBe(10_000);
  });
  it('returns zeros for invalid input', () => {
    expect(calculateEMI(0, 10, 12)).toEqual({ emi: 0, totalPayment: 0, totalInterest: 0 });
    expect(calculateEMI(1000, 10, 0).emi).toBe(0);
    expect(calculateEMI(NaN, 10, 12).emi).toBe(0);
  });
});

describe('calculateCAGR', () => {
  it('doubling in 5 years is ~14.87%', () => {
    expect(calculateCAGR(100, 200, 5)).toBeCloseTo(14.87, 2);
  });
  it('is 0 for invalid begin value or period', () => {
    expect(calculateCAGR(0, 100, 5)).toBe(0);
    expect(calculateCAGR(100, 200, 0)).toBe(0);
  });
  it('is negative for a loss', () => {
    expect(calculateCAGR(100, 50, 1)).toBe(-50);
  });
});

describe('calculateXIRR', () => {
  it('computes ~10% for 1000 -> 1100 over one year', () => {
    const x = calculateXIRR([
      { date: '2020-01-01', amount: -1000 },
      { date: '2021-01-01', amount: 1100 },
    ]);
    expect(x).toBeGreaterThan(9.8);
    expect(x).toBeLessThan(10.2);
  });
  it('handles multiple cashflows (SIP style)', () => {
    const x = calculateXIRR([
      { date: '2023-01-01', amount: -1000 },
      { date: '2023-07-01', amount: -1000 },
      { date: '2024-01-01', amount: 2300 },
    ]);
    expect(x).toBeGreaterThan(0);
  });
  it('returns 0 with fewer than two cashflows', () => {
    expect(calculateXIRR([{ date: '2020-01-01', amount: -1000 }])).toBe(0);
  });
});

describe('calculateBrokerage (delivery equity)', () => {
  it('charges STT of 0.1% on BOTH buy and sell for delivery', () => {
    // buy 100 @ 1000 = 1,00,000 ; sell 100 @ 1100 = 1,10,000
    const r = calculateBrokerage(1000, 1100, 100);
    expect(r.stt).toBe(Math.round(210_000 * 0.001)); // 210
  });
  it('totals charges and net P&L consistently', () => {
    const r = calculateBrokerage(1000, 1100, 100);
    const sum = r.brokerage + r.stt + r.exchangeCharges + r.gst + r.sebiCharges + r.stampDuty;
    expect(r.totalCharges).toBeCloseTo(sum, 1);
    expect(r.grossPnL).toBe(10_000);
    expect(r.netPnL).toBeCloseTo(r.grossPnL - r.totalCharges, 1);
  });
  it('stamp duty applies to buy side only (0.015%)', () => {
    const r = calculateBrokerage(1000, 1100, 100);
    expect(r.stampDuty).toBeCloseTo(100_000 * 0.00015, 2);
  });
  it('returns zeros for invalid quantity', () => {
    expect(calculateBrokerage(100, 110, 0).totalCharges).toBe(0);
  });
});

describe('calculateCapitalGainsTax (Budget 2024 rules)', () => {
  it('STCG is 20% flat', () => {
    const t = calculateCapitalGainsTax(100, 200, 1000, 200);
    expect(t.isLTCG).toBe(false);
    expect(t.taxRatePct).toBe(20);
    expect(t.taxPayable).toBe(20_000);
  });
  it('exactly 365 days is still short term; 366 is long term', () => {
    expect(calculateCapitalGainsTax(100, 200, 10, 365).isLTCG).toBe(false);
    expect(calculateCapitalGainsTax(100, 200, 10, 366).isLTCG).toBe(true);
  });
  it('LTCG is 12.5% above the 1.25L exemption', () => {
    const t = calculateCapitalGainsTax(100, 325, 1000, 400); // gain 2,25,000
    expect(t.taxableGain).toBe(100_000);
    expect(t.taxPayable).toBe(12_500);
  });
  it('LTCG under exemption is tax free', () => {
    expect(calculateCapitalGainsTax(100, 150, 1000, 400).taxPayable).toBe(0);
  });
  it('losses produce zero tax and keep negative gain', () => {
    const t = calculateCapitalGainsTax(200, 100, 10, 10);
    expect(t.gain).toBe(-1000);
    expect(t.taxPayable).toBe(0);
  });
});

describe('SIP / retirement planners', () => {
  it('goal SIP: 12% for 10y to reach 1Cr is ~43k/month', () => {
    const { monthlySip, lumpSum } = calculateGoalSIP(10_000_000, 10, 12);
    expect(monthlySip).toBeGreaterThan(42_000);
    expect(monthlySip).toBeLessThan(45_000);
    expect(lumpSum).toBeCloseTo(10_000_000 / Math.pow(1.12, 10), -2);
  });
  it('goal SIP returns zeros on invalid input', () => {
    expect(calculateGoalSIP(0, 10)).toEqual({ monthlySip: 0, lumpSum: 0 });
  });
  it('retirement corpus grows with expenses and is zero when already retired', () => {
    const a = calculateRetirementCorpus(30, 60, 50_000);
    const b = calculateRetirementCorpus(30, 60, 100_000);
    expect(b.corpusRequired).toBeGreaterThan(a.corpusRequired);
    expect(calculateRetirementCorpus(60, 60, 50_000).corpusRequired).toBe(0);
  });
  it('retirement corpus does not blow up when return == inflation', () => {
    const r = calculateRetirementCorpus(30, 60, 50_000, 6, 6);
    expect(Number.isFinite(r.corpusRequired)).toBe(true);
  });
});

describe('calculatePositionSize', () => {
  it('sizes by risk: 1L capital, 1% risk, entry 100, SL 95 -> 200 shares', () => {
    const r = calculatePositionSize(100_000, 1, 100, 95, 110);
    expect(r.valid).toBe(true);
    expect(r.quantity).toBe(200);
    expect(r.rewardRisk).toBe(2);
    expect(r.cappedByCapital).toBe(false);
  });
  it('caps by available capital', () => {
    const r = calculatePositionSize(10_000, 5, 1000, 999);
    expect(r.cappedByCapital).toBe(true);
    expect(r.quantity).toBe(10);
  });
  it('rejects zero risk per share and non-positive inputs', () => {
    expect(calculatePositionSize(1000, 1, 100, 100).valid).toBe(false);
    expect(calculatePositionSize(0, 1, 100, 95).valid).toBe(false);
  });
});
