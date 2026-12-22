import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

vi.mock('../src/server/angel.js', () => ({
  authedPost: vi.fn(async (path: string) => {
    if (path.includes('/market/v1/quote/')) return { fetched: [] };
    return [];
  }),
  fetchAngelQuote: vi.fn(async () => ({ ltp: 26000, netChange: 10, percentChange: 0.04 })),
  resolveInstrument: vi.fn(() => ({ exchange: 'NSE', token: '99926000', name: 'NIFTY', isIndex: true, symbol: 'NIFTY' })),
}));

describe('fetchAngelOptionChain', () => {
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T05:00:00Z'));
    globalThis.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
    vi.useRealTimers();
  });

  it('answers from the bundled snapshot without waiting for the master download', async () => {
    const { fetchAngelOptionChain } = await import('../src/server/angelOptions');
    const t0 = performance.now();
    const r = await Promise.race([
      fetchAngelOptionChain('NIFTY', '', 5),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('blocked on master download')), 3000)),
    ]);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(r.symbol).toBe('NIFTY');
    expect(r.spotPrice).toBe(26000);
    expect(r.expiry >= '2026-12-16').toBe(true);
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.length).toBeLessThanOrEqual(11);
  });

  it('rejects unknown underlyings with a clear message', async () => {
    const { fetchAngelOptionChain } = await import('../src/server/angelOptions');
    await expect(fetchAngelOptionChain('NOTASTOCK', '', 5)).rejects.toThrow(/No F&O contracts/);
  }, 20000); 
});
