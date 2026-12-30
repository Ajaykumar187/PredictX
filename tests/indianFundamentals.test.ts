import { describe, it, expect } from 'vitest';
import {
  formatQuarterLabel,
  pctGrowth,
  computeEpsSurprisePct,
  findPriorYearQuarter,
  computeTtmEps,
  parseScreenerQuartersHtml,
  parseScreenerTopRatios,
} from '../src/server/indianFundamentals.js';

describe('indianFundamentals helpers', () => {
  it('formats quarter labels cleanly', () => {
    expect(formatQuarterLabel('2025-12-31')).toBe('Dec 2025');
    expect(formatQuarterLabel('2024-02-29')).toBe('Feb 2024');
    expect(formatQuarterLabel('invalid')).toBe('invalid');
  });

  it('computes YoY percentage growth safely', () => {
    expect(pctGrowth(109.35, 100)).toBe(9.35);
    expect(pctGrowth(90, 100)).toBe(-10);
    expect(pctGrowth(50, -100)).toBe(150);
    expect(pctGrowth(100, 0)).toBeNull();
    expect(pctGrowth(null, 100)).toBeNull();
  });

  it('keeps EPS surprise % mathematically consistent with actual and estimate', () => {
    // TCS Dec 2025 regression: previously showed +1.1% despite actual 29.45 < estimate 36.19
    expect(computeEpsSurprisePct(29.45, 36.19, 1.1)).toBe(-18.62);
    // SBIN regression: actual 27.47 vs estimate 22.49 => +22.14%, not +37.97%
    expect(computeEpsSurprisePct(27.47, 22.49, 37.97)).toBe(22.14);
    // Falls back only when estimate or actual is missing
    expect(computeEpsSurprisePct(30, null, 2.5)).toBe(2.5);
    expect(computeEpsSurprisePct(null, null, null)).toBeNull();
  });

  it('matches prior-year quarter across leap-year Feb 29 dates', () => {
    const rows = [
      { asOfDate: '2023-02-28', eps: 10 },
      { asOfDate: '2023-05-31', eps: 11 },
      { asOfDate: '2023-08-31', eps: 12 },
      { asOfDate: '2023-11-30', eps: 13 },
      { asOfDate: '2024-02-29', eps: 14 },
    ];
    expect(findPriorYearQuarter(rows, 4)?.asOfDate).toBe('2023-02-28');
    expect(findPriorYearQuarter(rows, 1)).toBeNull();
  });

  it('computes TTM EPS from the latest 4 complete quarters', () => {
    expect(computeTtmEps([{ eps: 10 }, { eps: 12 }, { eps: 11 }])).toBeNull();
    expect(
      computeTtmEps([{ eps: 9 }, { eps: 10.1 }, { eps: 12.2 }, { eps: 11.3 }, { eps: 14.4 }])
    ).toBe(48);
    expect(
      computeTtmEps([{ eps: 10 }, { eps: null }, { eps: 11 }, { eps: 14 }])
    ).toBeNull();
  });
});

describe('parseScreenerQuartersHtml', () => {
  it('parses standard company quarters including leap-year Feb dates', () => {
    const html = `
      <section id="quarters">
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Feb 2024</th>
              <th>Mar 2025</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Sales&nbsp;+</td><td>60,000</td><td>64,479</td></tr>
            <tr><td>Operating Profit</td><td>15,000</td><td>16,120</td></tr>
            <tr><td>Net Profit&nbsp;+</td><td>11,000</td><td>12,224</td></tr>
            <tr><td>EPS in Rs</td><td>30.20</td><td>33.79</td></tr>
          </tbody>
        </table>
      </section>
    `;
    const rows = parseScreenerQuartersHtml(html);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      asOfDate: '2024-02-29',
      revenue: 60000e7,
      operatingIncome: 15000e7,
      netProfit: 11000e7,
      eps: 30.2,
    });
    expect(rows[1].asOfDate).toBe('2025-03-31');
    expect(rows[1].eps).toBe(33.79);
  });

  it('computes bank Operating Income as Financing Profit + Other Income', () => {
    const html = `
      <section id="quarters">
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Dec 2024</th>
              <th>Dec 2025</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Revenue&nbsp;+</td><td>87,000</td><td>95,135</td></tr>
            <tr><td>Financing Profit</td><td>-4,800</td><td>-5,565</td></tr>
            <tr><td>Other Income&nbsp;+</td><td>30,000</td><td>34,227</td></tr>
            <tr><td>Profit before tax</td><td>22,000</td><td>24,000</td></tr>
            <tr><td>Net Profit&nbsp;+</td><td>17,657</td><td>18,674</td></tr>
            <tr><td>EPS in Rs</td><td>23.10</td><td>24.40</td></tr>
          </tbody>
        </table>
      </section>
    `;
    const rows = parseScreenerQuartersHtml(html);
    expect(rows).toHaveLength(2);
    expect(rows[1].isBanking).toBe(true);
    expect(rows[1].operatingIncome).toBe(Math.round((-5565 + 34227) * 1e7));
    expect(rows[1].operatingIncome).toBeGreaterThan(0);
  });

  it('falls back to Profit before tax when bank Other Income is absent', () => {
    const html = `
      <section id="quarters">
        <table>
          <thead><tr><th></th><th>Mar 2025</th><th>Jun 2025</th></tr></thead>
          <tbody>
            <tr><td>Revenue</td><td>48,000</td><td>50,000</td></tr>
            <tr><td>Financing Profit</td><td>-1,800</td><td>-2,000</td></tr>
            <tr><td>Profit before tax</td><td>11,800</td><td>12,500</td></tr>
            <tr><td>Net Profit</td><td>8,700</td><td>9,200</td></tr>
            <tr><td>EPS in Rs</td><td>9.9</td><td>10.5</td></tr>
          </tbody>
        </table>
      </section>
    `;
    const rows = parseScreenerQuartersHtml(html);
    expect(rows).toHaveLength(2);
    expect(rows[1].isBanking).toBe(true);
    expect(rows[1].operatingIncome).toBe(12500e7);
  });
});

describe('parseScreenerTopRatios', () => {
  it('extracts top valuation and profitability ratios from Screener markup', () => {
    const html = `
      <ul id="top-ratios">
        <li><span>Market Cap</span> <span>₹ 13,45,678 Cr.</span></li>
        <li><span>Current Price</span> <span>₹ 3,720</span></li>
        <li><span>High / Low</span> <span>₹ 4,592 / 3,311</span></li>
        <li><span>Stock P/E</span> <span>27.4</span></li>
        <li><span>Book Value</span> <span>₹ 262</span></li>
        <li><span>Dividend Yield</span> <span>1.55 %</span></li>
        <li><span>ROCE</span> <span>64.3 %</span></li>
        <li><span>ROE</span> <span>51.2 %</span></li>
        <li><span>Face Value</span> <span>₹ 1.00</span></li>
      </ul>
    `;
    expect(parseScreenerTopRatios(html)).toEqual({
      marketCapCr: 1345678,
      currentPrice: 3720,
      high52: 4592,
      low52: 3311,
      stockPE: 27.4,
      bookValue: 262,
      dividendYieldPct: 1.55,
      rocePct: 64.3,
      roePct: 51.2,
      faceValue: 1,
    });
  });

  it('returns nulls cleanly when #top-ratios is missing', () => {
    const res = parseScreenerTopRatios('<html><body></body></html>');
    expect(res.marketCapCr).toBeNull();
    expect(res.stockPE).toBeNull();
    expect(res.roePct).toBeNull();
  });
});
