import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { liveStats, type LoggedPrediction } from '../src/utils/accuracy';
import { formatSourceLabel, getLastKnownSnapshot, recordQuoteSnapshot } from '../src/server/marketFeedFallback';

let server: http.Server;
let base = '';
let tmp = '';
const originalCwd = process.cwd();

const H = { 'content-type': 'application/json', 'x-requested-with': 'PredictX' };

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'predictx-enh-'));
  process.chdir(tmp);
  process.env.AUTH_SECRET = 'test-secret-test-secret-test-secret-123456';
  process.env.NODE_ENV = 'test';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
  const { default: app } = await import('../src/server/app');
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('track record Buy & Hold benchmarks', () => {
  it('computes hit-rate, MAE, MAPE, and model vs Buy & Hold alpha accurately', () => {
    const sample: LoggedPrediction[] = [
      {
        id: '1',
        symbol: 'RELIANCE',
        market: 'NSE',
        date: '2026-01-01',
        price: 1000,
        signal: 'BUY',
        score: 42,
        horizon: 7,
        target: 1050,
        lo: 990,
        hi: 1080,
        currencySymbol: '₹',
        result: {
          resolvedOn: '2026-01-10',
          actual: 1060,
          directionCorrect: true,
          errorPct: (10 / 1060) * 100,
          absError: 10,
          inBand: true,
          modelReturnPct: 6,
          buyHoldReturnPct: 6,
          beatBuyHold: true,
        },
      },
      {
        id: '2',
        symbol: 'TCS',
        market: 'NSE',
        date: '2026-01-02',
        price: 2000,
        signal: 'SELL',
        score: -35,
        horizon: 7,
        target: 1900,
        lo: 1850,
        hi: 1980,
        currencySymbol: '₹',
        result: {
          resolvedOn: '2026-01-11',
          actual: 1900,
          directionCorrect: true,
          errorPct: 0,
          absError: 0,
          inBand: true,
          modelReturnPct: 5,
          buyHoldReturnPct: -5,
          beatBuyHold: true,
        },
      },
    ];

    const stats = liveStats(sample);
    expect(stats.resolved).toBe(2);
    expect(stats.directionalCalls).toBe(2);
    expect(stats.directionalCorrect).toBe(2);
    expect(stats.directionalPct).toBe(100);
    expect(stats.maeAmount).toBe(5);
    expect(stats.modelAvgReturnPct).toBeCloseTo(5.5, 4);
    expect(stats.buyHoldAvgReturnPct).toBeCloseTo(0.5, 4);
    expect(stats.alphaPct).toBeCloseTo(5.0, 4);
    expect(stats.beatBuyHold).toBe(true);
    expect(stats.beatBuyHoldCount).toBe(2);
  });
});

describe('market feed fallback snapshots & labels', () => {
  it('stores and retrieves last-known-good quote snapshots', () => {
    const key = 'TESTSNAP.NS|NSE';
    recordQuoteSnapshot(key, {
      success: true,
      symbol: 'TESTSNAP.NS',
      displaySymbol: 'TESTSNAP',
      name: 'Test Snap Ltd',
      currency: 'INR',
      currencySymbol: '₹',
      market: 'NSE',
      latestPrice: 1234.5,
      change: 34.5,
      changePct: 2.88,
      fiftyTwoWeekHigh: 1300,
      fiftyTwoWeekLow: 900,
      regularMarketDayHigh: 1245,
      regularMarketDayLow: 1210,
      regularMarketVolume: 100000,
      bars: [],
      fetchedAt: new Date().toISOString(),
      source: 'nse-official',
    });
    const snap = getLastKnownSnapshot([key]);
    expect(snap).not.toBeNull();
    expect(snap?.latestPrice).toBe(1234.5);
    expect(snap?.source).toBe('stale-cache');
    expect(snap?.isStale).toBe(true);
    expect(formatSourceLabel('nse-official')).toBe('NSE India Official');
    expect(formatSourceLabel('stale-cache')).toBe('Saved Snapshot Cache');
  });
});

describe('cloud sync, predictions DB & alerts endpoints', () => {
  it('blocks unauthenticated access to cloud sync and user alerts', async () => {
    expect((await fetch(base + '/api/cloud/state')).status).toBe(401);
    expect((await fetch(base + '/api/alerts')).status).toBe(401);
  });

  it('persists predictions, cloud paper trading/journal, and server alerts for signed-in users', async () => {
    const reg = await fetch(base + '/api/auth/register', {
      method: 'POST',
      headers: H,
      body: JSON.stringify({
        username: 'sync_tester',
        email: 'sync_tester@example.com',
        password: 'strong-password-99',
      }),
    });
    expect(reg.status).toBe(201);
    const regJson = await reg.json();
    const authHeaders = {
      ...H,
      Authorization: `Bearer ${regJson.sessionToken}`,
    };

    // Save a prediction
    const pRes = await fetch(base + '/api/predictions', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        symbol: 'INFY',
        market: 'NSE',
        date: '2026-01-05',
        price: 1500,
        signal: 'BUY',
        score: 38,
        horizon: 7,
        target: 1575,
        lo: 1470,
        hi: 1620,
        currencySymbol: '₹',
      }),
    });
    expect(pRes.status).toBe(201);

    const pList = await (await fetch(base + '/api/predictions', { headers: authHeaders })).json();
    expect(pList.ok).toBe(true);
    expect(pList.records.length).toBe(1);
    expect(pList.records[0].symbol).toBe('INFY');

    // Sync paper trading + journal state
    const syncRes = await fetch(base + '/api/cloud/sync', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        paperAccount: { cash: 950000, initialCash: 1000000, positions: {}, history: [] },
        journalTrades: [{ id: 'j1', symbol: 'INFY', market: 'NSE', type: 'BUY', status: 'OPEN', entryPrice: 1500, quantity: 10 }],
      }),
    });
    expect(syncRes.status).toBe(200);
    const syncJson = await syncRes.json();
    expect(syncJson.state.paperAccount.cash).toBe(950000);
    expect(syncJson.state.journalTrades.length).toBe(1);

    // Sync alerts
    const alRes = await fetch(base + '/api/alerts/sync', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        telegramChatId: '987654321',
        alerts: [
          {
            id: 'al-1',
            symbol: 'INFY',
            market: 'NSE',
            alertType: 'price',
            direction: 'above',
            targetPrice: 1600,
            triggered: false,
            notifyEmail: true,
            notifyTelegram: true,
          },
        ],
      }),
    });
    expect(alRes.status).toBe(200);

    const alGet = await (await fetch(base + '/api/alerts', { headers: authHeaders })).json();
    expect(alGet.ok).toBe(true);
    expect(alGet.alerts.length).toBe(1);
    expect(alGet.channels.telegramChatId).toBe('987654321');
  });
});
