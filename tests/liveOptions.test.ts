import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  canonicalOptionSymbol,
  nseExpiryToIso,
  isoToNseExpiry,
  fetchNseOptionChain,
  fetchGrowwOptionChain,
  fetchBestLiveExchangeOptionChain,
} from '../src/server/liveOptions';

describe('liveOptions helpers & live exchange normalization', () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('normalizes index aliases and NSE expiry formats', () => {
    expect(canonicalOptionSymbol('^NSEI')).toBe('NIFTY');
    expect(canonicalOptionSymbol('NIFTY 50')).toBe('NIFTY');
    expect(canonicalOptionSymbol('BANKNIFTY.NS')).toBe('BANKNIFTY');
    expect(canonicalOptionSymbol('BSE SENSEX')).toBe('SENSEX');
    expect(nseExpiryToIso('22-Dec-2026')).toBe('2026-12-22');
    expect(isoToNseExpiry('2026-12-22')).toBe('22-Dec-2026');
  });

  it('parses NSE v3 option chain into 50-pt strikes centered on ATM with real OI change and IV', async () => {
    const strikes = [25500, 25550, 25600, 25650, 25700, 25750, 25800];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/option-chain-contract-info')) {
        return new Response(
          JSON.stringify({ expiryDates: ['22-Dec-2026', '29-Dec-2026'] }),
          { status: 200 }
        );
      }
      if (url.includes('/api/allIndices')) {
        return new Response(
          JSON.stringify({
            data: [{ index: 'NIFTY 50', last: 25666.7, variation: -233.9, percentChange: -0.9 }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/option-chain-v3')) {
        return new Response(
          JSON.stringify({
            records: {
              underlyingValue: 25666.7,
              data: strikes.map((k) => ({
                strikePrice: k,
                CE: {
                  strikePrice: k,
                  underlyingValue: 25666.7,
                  openInterest: 10000 + (k - 25500),
                  changeinOpenInterest: 1200,
                  pchangeinOpenInterest: 12.5,
                  totalTradedVolume: 45000,
                  lastPrice: Math.max(10, 25700 - k + 180),
                  change: -45.2,
                  pChange: -18.4,
                  impliedVolatility: 13.8,
                },
                PE: {
                  strikePrice: k,
                  underlyingValue: 25666.7,
                  openInterest: 12000 + (25800 - k),
                  changeinOpenInterest: 1500,
                  pchangeinOpenInterest: 14.2,
                  totalTradedVolume: 52000,
                  lastPrice: Math.max(10, k - 25600 + 140),
                  change: 38.5,
                  pChange: 32.1,
                  impliedVolatility: 14.2,
                },
              })),
            },
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 200 });
    }) as unknown as typeof fetch;

    const payload = await fetchNseOptionChain('NIFTY', '', 2);
    expect(payload.success).toBe(true);
    expect(payload.isLiveFeed).toBe(true);
    expect(payload.source).toBe('NSE India Official Feed');
    expect(payload.currentExpiry).toBe('2026-12-22');
    expect(payload.spotPrice).toBe(25666.7);
    expect(payload.dayChange).toBe(-233.9);
    expect(payload.atmStrike).toBe(25650);
    expect(payload.strikeStep).toBe(50);
    expect(payload.chain.map((r) => r.strike)).toEqual([25550, 25600, 25650, 25700, 25750]);
    const atmRow = payload.chain.find((r) => r.strike === 25650)!;
    expect(atmRow.isATM).toBe(true);
    expect(atmRow.callHasOiChange).toBe(true);
    expect(atmRow.putHasOiChange).toBe(true);
    expect(atmRow.callIV).toBe(13.8);
    expect(atmRow.putIV).toBe(14.2);
    expect(payload.oiChangeReady).toBe(true);
  });

  it('fetches SENSEX from Groww BFO endpoint cleanly when NSE does not list it', async () => {
    const strikes = [83300, 83400, 83500, 83600, 83700];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('latest_indices_ohlc/SENSEX')) {
        return new Response(
          JSON.stringify({ value: 83537.32, dayChange: -922.59, dayChangePerc: -1.09 }),
          { status: 200 }
        );
      }
      if (url.includes('sp-bse-sensex')) {
        return new Response(
          JSON.stringify({
            optionChain: {
              expiryDetailsDto: {
                expiryDates: ['2026-12-17', '2026-12-24'],
                currentExpiry: '2026-12-17',
                expiryLotSize: 25,
              },
              optionChains: strikes.map((k) => ({
                strikePrice: k * 100,
                callOption: {
                  ltp: Math.max(50, 83600 - k + 250),
                  dayChange: -120,
                  dayChangePerc: -25,
                  openInterest: 5000,
                  prevOpenInterest: 4200,
                  volume: 500000,
                  marketLot: 25,
                },
                putOption: {
                  ltp: Math.max(50, k - 83500 + 220),
                  dayChange: 95,
                  dayChangePerc: 40,
                  openInterest: 6200,
                  prevOpenInterest: 5500,
                  volume: 610000,
                  marketLot: 25,
                },
              })),
            },
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const res = await fetchBestLiveExchangeOptionChain('SENSEX', '', 2);
    expect(res.symbol).toBe('SENSEX');
    expect(res.isLiveFeed).toBe(true);
    expect(res.expiryLotSize).toBe(25);
    expect(res.atmStrike).toBe(83500);
    expect(res.strikeStep).toBe(100);
    expect(res.chain[0].callOI).toBe(5000 * 25);
    expect(res.chain[0].callChangeOI).toBe(800 * 25);
    expect(res.chain[0].callVol).toBe(500000);
  });

  it('falls back to Groww when NSE endpoint rejects/times out', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('nseindia.com')) {
        return new Response('Access Denied', { status: 403 });
      }
      if (url.includes('latest_indices_ohlc/NIFTY')) {
        return new Response(
          JSON.stringify({ value: 25666.7, dayChange: -233.9, dayChangePerc: -0.9 }),
          { status: 200 }
        );
      }
      if (url.includes('option_chain/nifty')) {
        return new Response(
          JSON.stringify({
            optionChain: {
              expiryDetailsDto: {
                expiryDates: ['2026-12-22', '2026-12-29'],
                currentExpiry: '2026-12-22',
                expiryLotSize: 65,
              },
              optionChains: [25600, 25650, 25700].map((k) => ({
                strikePrice: k * 100,
                callOption: { ltp: 200, dayChange: -50, dayChangePerc: -20, openInterest: 1000, prevOpenInterest: 800, volume: 650000, marketLot: 65 },
                putOption: { ltp: 150, dayChange: 60, dayChangePerc: 40, openInterest: 1200, prevOpenInterest: 1000, volume: 780000, marketLot: 65 },
              })),
            },
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    const res = await fetchBestLiveExchangeOptionChain('NIFTY', '', 5);
    expect(res.isLiveFeed).toBe(true);
    expect(res.currentExpiry).toBe('2026-12-22');
    expect(res.strikeStep).toBe(50);
    expect(res.chain.map((r) => r.strike)).toEqual([25600, 25650, 25700]);
  });

  it('supports Groww expiry switching via derivatives URL', async () => {
    let seenUrl = '';
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('latest_indices_ohlc/NIFTY')) {
        return new Response(JSON.stringify({ value: 25666.7, dayChange: -233.9, dayChangePerc: -0.9 }), { status: 200 });
      }
      if (url.includes('option_chain/derivatives/nifty')) {
        seenUrl = url;
        return new Response(
          JSON.stringify({
            optionChain: {
              expiryDetailsDto: { expiryDates: ['2026-12-22', '2026-12-29'], currentExpiry: '2026-12-29', expiryLotSize: 65 },
              optionChains: [{ strikePrice: 2565000, callOption: { ltp: 280, openInterest: 500, prevOpenInterest: 400, volume: 10000 }, putOption: { ltp: 210, openInterest: 600, prevOpenInterest: 500, volume: 12000 } }],
            },
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    const res = await fetchGrowwOptionChain('NIFTY', '2026-12-29', 5);
    expect(seenUrl).toContain('expiry=2026-12-29');
    expect(res.currentExpiry).toBe('2026-12-29');
  });
});
