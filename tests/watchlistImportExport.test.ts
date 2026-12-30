import { describe, it, expect } from 'vitest';
import {
  buildWatchlistCsv,
  mergeImportedWatchlist,
  parseWatchlistInput,
} from '../src/utils/watchlistImportExport';

describe('watchlistImportExport', () => {
  it('exports CSV and round-trips cleanly back into parseWatchlistInput', () => {
    const csv = buildWatchlistCsv({
      smartMode: true,
      rows: [
        {
          symbol: 'RELIANCE',
          market: 'NSE',
          price: 2895.5,
          change: 34.2,
          changePct: 1.2,
          rsi: 68.4,
          sentimentLabel: 'Bullish',
          sentimentScore: 0.45,
          smartStatus: 'Neutral',
          low: 2850,
          high: 2910,
          low52: 2220,
          high52: 3217,
          volume: 4520000,
        },
        {
          symbol: 'NVDA',
          market: 'US',
          price: 138.25,
          change: -1.1,
          changePct: -0.79,
        },
      ],
    });

    const parsed = parseWatchlistInput(csv);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({ symbol: 'RELIANCE', market: 'NSE' });
    expect(parsed.items[1]).toMatchObject({ symbol: 'NVDA', market: 'US' });
  });

  it('parses comma-separated, TradingView exchange-prefixed, and company name pastes', () => {
    const pasted = `Watchlist
RELIANCE, TCS, INFY, RELIANCE
NASDAQ:AAPL
500325.BO
Tata Motors
NIFTY 50`;

    const parsed = parseWatchlistInput(pasted);
    expect(parsed.items.map((x) => `${x.symbol}|${x.market}`)).toEqual([
      'RELIANCE|NSE',
      'TCS|NSE',
      'INFY|NSE',
      'AAPL|US',
      '500325|BSE',
      'TATAMOTORS|NSE',
      'NIFTY|INDEX',
    ]);
  });

  it('ignores broker prices/percentages when pasting from Angel One / Groww watchlist', () => {
    const pasted = `My Watchlist
RELIANCE NSE
₹2,895.50
+1.25%
HDFCBANK 1685.00
+₹12.40 (+0.74%)`;

    const parsed = parseWatchlistInput(pasted);
    expect(parsed.items.map((x) => `${x.symbol}|${x.market}`)).toEqual([
      'RELIANCE|NSE',
      'HDFCBANK|NSE',
    ]);
  });

  it('merges imported watchlist items without duplicates and supports replace mode', () => {
    const existing = [
      { symbol: 'RELIANCE', market: 'NSE' as const },
      { symbol: 'AAPL', market: 'US' as const },
    ];
    const imported = [
      { symbol: 'reliance', market: 'NSE' as const },
      { symbol: 'TCS', market: 'NSE' as const },
    ];

    expect(mergeImportedWatchlist(existing, imported, 'merge')).toEqual([
      { symbol: 'RELIANCE', market: 'NSE' },
      { symbol: 'AAPL', market: 'US' },
      { symbol: 'TCS', market: 'NSE' },
    ]);

    expect(mergeImportedWatchlist(existing, imported, 'replace')).toEqual([
      { symbol: 'RELIANCE', market: 'NSE' },
      { symbol: 'TCS', market: 'NSE' },
    ]);
  });
});
