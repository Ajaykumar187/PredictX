import { describe, it, expect } from 'vitest';
import {
  backtestSMACrossover,
  backtestRSIStrategy,
  backtestMACDStrategy,
  backtestBollingerStrategy,
  backtestSupertrendStrategy,
  BACKTEST_COST_PRESETS,
} from '../src/utils/backtester';
import { calculateIndicators } from '../src/utils/indicators';
import type { PriceBar } from '../src/types';

function mk(closes: number[]): PriceBar[] {
  return closes.map((c, i) => ({
    date: new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10),
    open: c, high: c + 1, low: c - 1, close: c, volume: 1000,
  }));
}

describe('backtesters', () => {
  const wave = Array.from({ length: 300 }, (_, i) => 100 + 20 * Math.sin(i / 12) + i * 0.05);
  const df = calculateIndicators(mk(wave));

  it('SMA crossover: result is internally consistent', () => {
    const r = backtestSMACrossover(df);
    expect(r.equityCurve).toHaveLength(df.length);
    expect(r.numTrades).toBe(r.trades.length);
    expect(r.winRatePct).toBeGreaterThanOrEqual(0);
    expect(r.winRatePct).toBeLessThanOrEqual(100);
    expect(r.maxDrawdownPct).toBeGreaterThanOrEqual(0);
    expect(r.finalEquity).toBeGreaterThan(0);
    const expectedReturn = ((r.finalEquity - 100000) / 100000) * 100;
    expect(r.totalReturnPct).toBeCloseTo(expectedReturn, 0);
  });

  it('buy & hold return equals last/first close - 1', () => {
    const r = backtestSMACrossover(df);
    const bh = ((df[df.length - 1].close - df[0].close) / df[0].close) * 100;
    expect(r.buyHoldReturnPct).toBeCloseTo(bh, 1);
  });

  it('RSI strategy trades are long, ordered, and have valid prices', () => {
    const r = backtestRSIStrategy(df, 40, 60);
    for (const t of r.trades) {
      expect(t.type).toBe('LONG');
      expect(t.exitDate >= t.entryDate).toBe(true);
      expect(t.entryPrice).toBeGreaterThan(0);
      expect(t.exitPrice).toBeGreaterThan(0);
    }
  });

  it('flat market produces no trades and no drawdown', () => {
    const flat = calculateIndicators(mk(Array(120).fill(100)));
    const r = backtestRSIStrategy(flat);
    expect(r.numTrades).toBe(0);
    expect(r.maxDrawdownPct).toBe(0);
    expect(r.finalEquity).toBe(100000);
  });

  it('MACD, Bollinger Bands, and Supertrend execute valid trades and honor transaction costs', () => {
    const deliveryCosts = BACKTEST_COST_PRESETS.delivery.config;
    const macdIdeal = backtestMACDStrategy(df, 12, 26, 9, 100000);
    const macdNet = backtestMACDStrategy(df, 12, 26, 9, 100000, deliveryCosts);
    const bbNet = backtestBollingerStrategy(df, 20, 2, 100000, deliveryCosts);
    const stNet = backtestSupertrendStrategy(df, 10, 3, 100000, deliveryCosts);

    expect(macdIdeal.numTrades).toBeGreaterThan(0);
    expect(macdNet.totalCostsPaid).toBeGreaterThan(0);
    expect(macdNet.finalEquity).toBeLessThan(macdIdeal.finalEquity);
    expect(macdNet.costDragPct).toBeGreaterThan(0);

    expect(bbNet.equityCurve).toHaveLength(df.length);
    expect(bbNet.numTrades).toBeGreaterThan(0);

    expect(stNet.equityCurve).toHaveLength(df.length);
    expect(stNet.numTrades).toBeGreaterThan(0);
    expect(stNet.totalCostsPaid).toBeGreaterThan(0);
  });
});
