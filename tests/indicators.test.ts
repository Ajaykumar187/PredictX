import { describe, it, expect } from 'vitest';
import { calculateIndicators } from '../src/utils/indicators';
import type { PriceBar } from '../src/types';

function bars(closes: number[]): PriceBar[] {
  return closes.map((c, i) => ({
    date: `2024-01-${String(i + 1).padStart(2, '0')}`,
    open: c,
    high: c + 1,
    low: c - 1,
    close: c,
    volume: 1000,
  }));
}

describe('calculateIndicators', () => {
  it('returns one row per input bar and keeps OHLCV', () => {
    const out = calculateIndicators(bars([10, 11, 12]));
    expect(out).toHaveLength(3);
    expect(out[1].close).toBe(11);
  });

  it('SMA20 is undefined before 20 bars and correct after', () => {
    const closes = Array.from({ length: 30 }, (_, i) => i + 1);
    const out = calculateIndicators(bars(closes));
    expect(out[18].sma20).toBeUndefined();
    expect(out[19].sma20).toBe(10.5);
    expect(out[29].sma20).toBe(20.5);
  });

  it('RSI is 100 for a strictly rising series and near 0 for a falling one', () => {
    const up = calculateIndicators(bars(Array.from({ length: 40 }, (_, i) => 100 + i)));
    const down = calculateIndicators(bars(Array.from({ length: 40 }, (_, i) => 200 - i)));
    expect(up[39].rsi14).toBe(100);
    expect(down[39].rsi14!).toBeLessThan(1);
  });

  it('RSI stays within 0..100 and is ~50 for alternating prices', () => {
    const closes = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 100 : 101));
    const out = calculateIndicators(bars(closes));
    for (const r of out) if (r.rsi14 !== undefined) {
      expect(r.rsi14).toBeGreaterThanOrEqual(0);
      expect(r.rsi14).toBeLessThanOrEqual(100);
    }
    expect(out[59].rsi14!).toBeGreaterThan(40);
    expect(out[59].rsi14!).toBeLessThan(60);
  });

  it('RSI has a value from the 15th bar (index 14) using Wilder seed', () => {
    const closes = Array.from({ length: 20 }, (_, i) => 100 + (i % 3 === 0 ? -1 : 2));
    const out = calculateIndicators(bars(closes));
    expect(out[13].rsi14).toBeUndefined();
    expect(out[14].rsi14).toBeDefined();
  });

  it('Bollinger bands collapse to the price on a flat series', () => {
    const out = calculateIndicators(bars(Array(25).fill(50)));
    const last = out[24];
    expect(last.bbMiddle).toBe(50);
    expect(last.bbUpper).toBe(50);
    expect(last.bbLower).toBe(50);
  });

  it('Bollinger upper > middle > lower on a volatile series', () => {
    const closes = Array.from({ length: 30 }, (_, i) => 100 + (i % 2 ? 5 : -5));
    const last = calculateIndicators(bars(closes))[29];
    expect(last.bbUpper!).toBeGreaterThan(last.bbMiddle!);
    expect(last.bbMiddle!).toBeGreaterThan(last.bbLower!);
  });

  it('MACD histogram equals macd - signal', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 4) * 10);
    const last = calculateIndicators(bars(closes))[59];
    expect(last.macdHist!).toBeCloseTo(last.macd! - last.macdSignal!, 1);
  });

  it('classic pivots use the previous bar', () => {
    const out = calculateIndicators([
      { date: 'd1', open: 10, high: 12, low: 8, close: 10, volume: 1 },
      { date: 'd2', open: 10, high: 11, low: 9, close: 10, volume: 1 },
    ]);
    expect(out[1].pivotP).toBe(10);
    expect(out[1].pivotR1).toBe(12);
    expect(out[1].pivotS1).toBe(8);
  });

  it('fibonacci levels span the 60-bar window low..high', () => {
    const out = calculateIndicators(bars(Array.from({ length: 10 }, (_, i) => 100 + i)));
    const last = out[9];
    expect(last.fib0).toBe(99); // min low
    expect(last.fib100).toBe(110); // max high
    expect(last.fib500).toBe(104.5);
  });
});

describe('RSI against an independent Wilder reference', () => {
  function referenceRsi(closes: number[], period = 14): Array<number | undefined> {
    const out: Array<number | undefined> = Array(closes.length).fill(undefined);
    let g = 0, l = 0;
    for (let i = 1; i <= period; i++) {
      const d = closes[i] - closes[i - 1];
      if (d >= 0) g += d; else l -= d;
    }
    let ag = g / period, al = l / period;
    out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    for (let i = period + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      ag = (ag * (period - 1) + Math.max(d, 0)) / period;
      al = (al * (period - 1) + Math.max(-d, 0)) / period;
      out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    }
    return out;
  }

  it('matches on a pseudo-random walk', () => {
    let x = 100, seed = 42;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const closes = Array.from({ length: 80 }, () => (x += (rnd() - 0.5) * 4));
    const got = calculateIndicators(bars(closes)).map(b => b.rsi14);
    const want = referenceRsi(closes);
    for (let i = 14; i < closes.length; i++) expect(got[i]!).toBeCloseTo(want[i]!, 1);
  });
});

describe('ATR and Supertrend', () => {
  const trend = (up: boolean, n = 60) =>
    bars(Array.from({ length: n }, (_, i) => (up ? 100 + i * 2 : 300 - i * 2)));

  it('ATR(14) equals the constant true range on a constant-range series', () => {
    const out = calculateIndicators(bars(Array(40).fill(100)));
    expect(out[39].atr14).toBe(2);
    expect(out[20].atr14).toBe(2);
  });

  it('ATR is always positive and defined from the 2nd bar', () => {
    const out = calculateIndicators(bars([10, 12, 11, 15, 14]));
    expect(out[0].atr14).toBeUndefined();
    for (let i = 1; i < out.length; i++) expect(out[i].atr14!).toBeGreaterThan(0);
  });

  it('Supertrend is bullish and below price in an uptrend', () => {
    const last = calculateIndicators(trend(true))[59];
    expect(last.trendDir).toBe('up');
    expect(last.supertrend!).toBeLessThan(last.close);
  });

  it('Supertrend is bearish and above price in a downtrend', () => {
    const last = calculateIndicators(trend(false))[59];
    expect(last.trendDir).toBe('down');
    expect(last.supertrend!).toBeGreaterThan(last.close);
  });

  it('the bullish Supertrend line never moves down while the trend stays up', () => {
    const out = calculateIndicators(trend(true));
    let prev = -Infinity;
    for (const r of out) {
      if (r.trendDir !== 'up') { prev = -Infinity; continue; }
      expect(r.supertrend!).toBeGreaterThanOrEqual(prev);
      prev = r.supertrend!;
    }
  });

  it('flips direction after a sharp reversal', () => {
    const closes = [...Array.from({ length: 40 }, (_, i) => 100 + i * 2), ...Array.from({ length: 25 }, (_, i) => 178 - i * 6)];
    const out = calculateIndicators(bars(closes));
    expect(out[39].trendDir).toBe('up');
    expect(out[out.length - 1].trendDir).toBe('down');
  });
});
