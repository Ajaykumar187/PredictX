import { describe, it, expect } from 'vitest';
import {
  buildStrategyPreset,
  evaluateOptionsStrategy,
  type StrategyBuilderLeg,
} from '../src/utils/optionsStrategy';
import { generateOptionChain } from '../src/utils/greeks';

describe('optionsStrategy builder & payoff engine', () => {
  const { chain } = generateOptionChain(24000, 'NIFTY', 10);
  const lotSize = 75;

  it('evaluates a Long Straddle with capped max loss and unlimited upside', () => {
    const legs: StrategyBuilderLeg[] = [
      { id: '1', enabled: true, action: 'BUY', type: 'CE', strike: 24000, lots: 1, premium: 180, ivPct: 15 },
      { id: '2', enabled: true, action: 'BUY', type: 'PE', strike: 24000, lots: 1, premium: 160, ivPct: 15 },
    ];
    const res = evaluateOptionsStrategy(legs, 24000, lotSize, 7);
    expect(res.netPremiumType).toBe('DEBIT');
    expect(res.netPremium).toBe(-340 * lotSize);
    expect(res.maxLoss).toBe(-340 * lotSize);
    expect(res.maxProfit).toBe('Unlimited');
    expect(res.breakevens).toEqual([23660, 24340]);
  });

  it('evaluates a Short Strangle with capped max profit and unlimited upside risk', () => {
    const legs: StrategyBuilderLeg[] = [
      { id: '1', enabled: true, action: 'SELL', type: 'CE', strike: 24300, lots: 1, premium: 90, ivPct: 15 },
      { id: '2', enabled: true, action: 'SELL', type: 'PE', strike: 23700, lots: 1, premium: 85, ivPct: 15 },
    ];
    const res = evaluateOptionsStrategy(legs, 24000, lotSize, 7);
    expect(res.netPremiumType).toBe('CREDIT');
    expect(res.maxProfit).toBe(175 * lotSize);
    expect(res.maxLoss).toBe('Unlimited');
    expect(res.breakevens).toEqual([23525, 24475]);
  });

  it('evaluates an Iron Condor with both defined max profit and defined max loss', () => {
    const legs: StrategyBuilderLeg[] = [
      { id: '1', enabled: true, action: 'BUY', type: 'PE', strike: 23500, lots: 1, premium: 30, ivPct: 16 },
      { id: '2', enabled: true, action: 'SELL', type: 'PE', strike: 23700, lots: 1, premium: 80, ivPct: 15 },
      { id: '3', enabled: true, action: 'SELL', type: 'CE', strike: 24300, lots: 1, premium: 85, ivPct: 15 },
      { id: '4', enabled: true, action: 'BUY', type: 'CE', strike: 24500, lots: 1, premium: 35, ivPct: 16 },
    ];
    // Net credit = (80 - 30) + (85 - 35) = 100 pts; wing width = 200 pts -> max loss = -100 pts
    const res = evaluateOptionsStrategy(legs, 24000, lotSize, 7);
    expect(res.netPremium).toBe(100 * lotSize);
    expect(res.maxProfit).toBe(100 * lotSize);
    expect(res.maxLoss).toBe(-100 * lotSize);
    expect(res.breakevens).toEqual([23600, 24400]);
    expect(res.riskRewardRatio).toBe(1);
  });

  it('builds Iron Condor preset cleanly from live option chain', () => {
    const legs = buildStrategyPreset('iron-condor', 24000, chain, 5);
    expect(legs).toHaveLength(4);
    expect(legs.filter((l) => l.action === 'BUY')).toHaveLength(2);
    expect(legs.filter((l) => l.action === 'SELL')).toHaveLength(2);
  });
});
