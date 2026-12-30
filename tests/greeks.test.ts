import { describe, it, expect } from 'vitest';
import { calculateBlackScholes } from '../src/utils/greeks';

describe('calculateBlackScholes', () => {
  // Textbook case: S=K=100, T=1, r=5%, sigma=20% -> call 10.4506, put 5.5735
  const g = calculateBlackScholes(100, 100, 1, 0.05, 0.2);

  it('matches textbook call/put prices', () => {
    expect(g.callPrice).toBeCloseTo(10.45, 1);
    expect(g.putPrice).toBeCloseTo(5.57, 1);
  });
  it('satisfies put-call parity: C - P = S - K*e^(-rT)', () => {
    const parity = 100 - 100 * Math.exp(-0.05);
    expect(g.callPrice - g.putPrice).toBeCloseTo(parity, 1);
  });
  it('has call delta ~0.637 and put delta = call delta - 1', () => {
    expect(g.callDelta).toBeCloseTo(0.637, 2);
    expect(g.putDelta).toBeCloseTo(g.callDelta - 1, 3);
  });
  it('gamma and vega are positive, theta is negative', () => {
    expect(g.gamma).toBeGreaterThan(0);
    expect(g.vega).toBeGreaterThan(0);
    expect(g.theta).toBeLessThan(0);
  });
  it('deep ITM call delta approaches 1, deep OTM approaches 0', () => {
    expect(calculateBlackScholes(150, 100, 0.25).callDelta).toBeGreaterThan(0.95);
    expect(calculateBlackScholes(50, 100, 0.25).callDelta).toBeLessThan(0.05);
  });
  it('higher volatility raises option price', () => {
    const lo = calculateBlackScholes(100, 100, 0.5, 0.07, 0.1);
    const hi = calculateBlackScholes(100, 100, 0.5, 0.07, 0.4);
    expect(hi.callPrice).toBeGreaterThan(lo.callPrice);
  });
  it('does not return NaN at expiry (T=0) or zero volatility', () => {
    const e = calculateBlackScholes(100, 100, 0, 0.07, 0);
    for (const v of Object.values(e)) expect(Number.isFinite(v)).toBe(true);
  });
});
