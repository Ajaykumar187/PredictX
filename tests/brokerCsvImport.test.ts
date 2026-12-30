import { describe, it, expect } from 'vitest';
import {
  parseBrokerHoldingsCsv,
  parseBrokerPastedHoldings,
  mergeImportedHoldings,
} from '../src/utils/brokerCsvImport';

describe('brokerCsvImport (Universal All-Brokers CSV & Copy-Paste)', () => {
  it('parses ticker-based broker holdings CSV with quoted values', () => {
    const csv = `Instrument,Qty.,Avg. cost,LTP,Cur. val,P&L
RELIANCE-EQ,10,"2,450.00","2,895.50","28,955.00","4,455.00"
HDFCBANK,20,1520.00,1685.00,33700.00,3300.00`;

    const res = parseBrokerHoldingsCsv(csv);
    expect(res.holdings).toHaveLength(2);
    expect(res.holdings[0]).toMatchObject({
      symbol: 'RELIANCE',
      market: 'NSE',
      quantity: 10,
      buyPrice: 2450,
      ltp: 2895.5,
      brokerPnl: 4455,
    });
    expect(res.holdings[1].symbol).toBe('HDFCBANK');
  });

  it('resolves company names and custom column headers from any broker CSV', () => {
    const csv = `Stock Name;Exchange;Hold Qty;Avg Rate;Close Price;Net P&L
Infosys Ltd;NSE;30;1450.00;1625.00;5250.00
State Bank of India;NSE;50;640.00;795.00;7750.00`;

    const res = parseBrokerHoldingsCsv(csv);
    expect(res.holdings).toHaveLength(2);
    expect(res.holdings[0].symbol).toBe('INFY');
    expect(res.holdings[0].quantity).toBe(30);
    expect(res.holdings[0].buyPrice).toBe(1450);
    expect(res.holdings[1].symbol).toBe('SBIN');
    expect(res.holdings[1].brokerPnl).toBe(7750);
  });

  it('supports manual column mapping override for non-standard exports', () => {
    const csv = `ColA,ColB,ColC
TCS,15,3500`;

    const autoRes = parseBrokerHoldingsCsv(csv);
    expect(autoRes.holdings).toHaveLength(0);

    const mappedRes = parseBrokerHoldingsCsv(csv, {
      symbolCol: 0,
      qtyCol: 1,
      avgCol: 2,
    });
    expect(mappedRes.holdings).toHaveLength(1);
    expect(mappedRes.holdings[0]).toMatchObject({
      symbol: 'TCS',
      quantity: 15,
      buyPrice: 3500,
    });
  });

  it('merges imported holdings with weighted average cost for duplicate symbols', () => {
    const merged = mergeImportedHoldings(
      [
        {
          id: '1',
          symbol: 'TCS',
          market: 'NSE',
          quantity: 10,
          buyPrice: 3000,
          dateAdded: '2025-01-01',
        },
      ],
      [
        {
          id: 'imp-1',
          symbol: 'TCS',
          rawName: 'TCS',
          market: 'NSE',
          quantity: 10,
          buyPrice: 4000,
          dateAdded: '2026-01-01',
        },
      ],
      'merge'
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].quantity).toBe(20);
    expect(merged[0].buyPrice).toBe(3500);
  });

  it('parses Angel One web multi-line DOM copy-paste with UI noise lines', () => {
    const pasted = `Holdings
7
Search for stock or company
SELECT & EXIT
RELIANCE
10 Qty • Avg ₹2,450.00
₹2,895.50
+1.25%
+₹4,455.00 (+18.18%)

3MINDIA
2
₹30,100.00
₹31,500.00
+₹2,800.00 (+4.65%)`;

    const res = parseBrokerPastedHoldings(pasted);
    expect(res.holdings).toHaveLength(2);
    expect(res.holdings[0]).toMatchObject({
      symbol: 'RELIANCE',
      quantity: 10,
      buyPrice: 2450,
      ltp: 2895.5,
      brokerPnl: 4455,
    });
    expect(res.holdings[1]).toMatchObject({
      symbol: '3MINDIA',
      quantity: 2,
      buyPrice: 30100,
      ltp: 31500,
      brokerPnl: 2800,
    });
  });

  it('parses headerless tab-separated and quick space-separated copy-paste rows', () => {
    const pasted = `INFY\t15\t1,450.00\t1,625.00
TCS 12 3480.25 3890.00
Tata Motors  25  680.50  745.00`;

    const res = parseBrokerPastedHoldings(pasted);
    expect(res.holdings).toHaveLength(3);
    expect(res.holdings[0]).toMatchObject({ symbol: 'INFY', quantity: 15, buyPrice: 1450, ltp: 1625 });
    expect(res.holdings[1]).toMatchObject({ symbol: 'TCS', quantity: 12, buyPrice: 3480.25, ltp: 3890 });
    expect(res.holdings[2]).toMatchObject({ symbol: 'TATAMOTORS', quantity: 25, buyPrice: 680.5, ltp: 745 });
  });
});
