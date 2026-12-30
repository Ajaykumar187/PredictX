import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';
import { Search, ArrowUpRight } from 'lucide-react';
import type { MarketType } from '../../types';
import type { SmartMoneyFpiSector, SmartMoneyLargeDeal } from '../../utils/stockApi';

const fmtCr = (n: number, dec = 0) =>
  `${n >= 0 ? '+' : '-'}₹${Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })} Cr`;

const tone = (v: number) =>
  v > 0
    ? 'text-emerald-600 dark:text-emerald-400'
    : v < 0
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-slate-500 dark:text-slate-400';

export const FpiSectorPanel: React.FC<{ sectors: SmartMoneyFpiSector[] }> = ({ sectors }) => {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'cumulative' | 'latest' | 'name'>('cumulative');

  const activeSectors = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? sectors.filter((s) => s.sector.toLowerCase().includes(q))
      : sectors;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') return a.sector.localeCompare(b.sector);
      if (sortBy === 'latest') return b.latestValue - a.latestValue;
      return b.cumulativeValue - a.cumulativeValue;
    });
  }, [sectors, query, sortBy]);

  const chartData = useMemo(() => {
    const nonZero = sectors.filter((s) => s.cumulativeValue !== 0);
    const base = nonZero.length > 0 ? nonZero : sectors;
    const topBuy = [...base].sort((a, b) => b.cumulativeValue - a.cumulativeValue).slice(0, 6);
    const topSell = [...base]
      .sort((a, b) => a.cumulativeValue - b.cumulativeValue)
      .filter((s) => s.cumulativeValue < 0)
      .slice(0, 6);
    const seen = new Set<string>();
    const combined: Array<{ name: string; fullName: string; value: number }> = [];
    for (const s of [...topBuy, ...topSell.reverse()]) {
      if (seen.has(s.sector)) continue;
      seen.add(s.sector);
      combined.push({
        name: s.sector.length > 24 ? `${s.sector.slice(0, 22)}…` : s.sector,
        fullName: s.sector,
        value: s.cumulativeValue,
      });
    }
    return combined.sort((a, b) => b.value - a.value);
  }, [sectors]);

  const periodHeaders = useMemo(() => {
    const first = sectors.find((s) => s.periods.length > 0);
    return first ? first.periods.map((p) => p.fdate) : [];
  }, [sectors]);

  if (sectors.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
        FPI Fortnightly Sectoral flow data is currently unavailable.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {chartData.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              FPI Sector Rotation — Cumulative Net Inflow vs Outflow (₹ Cr)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Top foreign institutional accumulation and distribution sectors across recent NSDL fortnightly filings.
            </p>
          </div>

          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 6, right: 24, left: 10, bottom: 6 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="currentColor"
                  className="text-slate-200/70 dark:text-slate-800"
                />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) => `₹${v >= 1000 || v <= -1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={155}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                />
                <ReferenceLine x={0} stroke="#64748b" strokeWidth={1} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const item = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-lg px-3 py-2 text-xs space-y-0.5">
                        <div className="font-bold text-slate-900 dark:text-white">{item.fullName}</div>
                        <div className={`font-mono tabular-nums font-extrabold ${tone(item.value)}`}>
                          {fmtCr(item.value)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={18}>
                  {chartData.map((d, i) => (
                    <Cell key={i} fill={d.value >= 0 ? '#10b981' : '#f43f5e'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              FPI Fortnightly Sector-wise Flows ({activeSectors.length} Sectors)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Values in ₹ Crore · Positive indicates net FPI equity buying
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter sector…"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 w-44"
              />
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
              {(
                [
                  { id: 'cumulative', label: 'Cumulative' },
                  { id: 'latest', label: 'Latest' },
                  { id: 'name', label: 'A–Z' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(s.id)}
                  className={`px-2 py-1 rounded-md text-xs font-bold cursor-pointer ${
                    sortBy === s.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left whitespace-nowrap">
            <thead className="bg-slate-50/60 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 font-semibold">Sector</th>
                {periodHeaders.map((ph) => (
                  <th key={ph} className="py-2.5 px-2.5 text-right font-semibold">
                    {ph}
                  </th>
                ))}
                <th className="py-2.5 px-3 text-right font-semibold">Period Net</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {activeSectors.map((sec) => (
                <tr key={sec.sector} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-3 font-sans font-semibold text-slate-900 dark:text-white max-w-[230px] truncate">
                    {sec.sector}
                  </td>
                  {periodHeaders.map((ph, idx) => {
                    const p = sec.periods[idx];
                    const v = p?.value ?? 0;
                    return (
                      <td
                        key={ph}
                        className={`py-2.5 px-2.5 text-right ${v === 0 ? 'text-slate-400' : tone(v)}`}
                      >
                        {v === 0 ? '—' : `${v > 0 ? '+' : ''}${Math.round(v).toLocaleString('en-IN')}`}
                      </td>
                    );
                  })}
                  <td className={`py-2.5 px-3 text-right font-extrabold ${tone(sec.cumulativeValue)}`}>
                    {sec.cumulativeValue === 0 ? '—' : fmtCr(sec.cumulativeValue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface LargeDealsPanelProps {
  date: string;
  items: SmartMoneyLargeDeal[];
  blockCount: number;
  bulkCount: number;
  institutionalCount: number;
  onSelectStock?: (symbol: string, market: MarketType) => void;
}

export const LargeDealsPanel: React.FC<LargeDealsPanelProps> = ({
  date,
  items,
  blockCount,
  bulkCount,
  institutionalCount,
  onSelectStock,
}) => {
  const [dealFilter, setDealFilter] = useState<'ALL' | 'BLOCK' | 'BULK' | 'INST'>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((d) => {
      if (dealFilter === 'BLOCK' && d.dealType !== 'BLOCK') return false;
      if (dealFilter === 'BULK' && d.dealType !== 'BULK') return false;
      if (dealFilter === 'INST' && !d.isInstitutional) return false;
      if (sideFilter !== 'ALL' && d.side !== sideFilter) return false;
      if (q) {
        return (
          d.symbol.toLowerCase().includes(q) ||
          d.securityName.toLowerCase().includes(q) ||
          d.clientName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, dealFilter, sideFilter, query]);

  const totalBuyCr = useMemo(
    () => filtered.filter((d) => d.side === 'BUY').reduce((s, d) => s + d.valueCr, 0),
    [filtered]
  );
  const totalSellCr = useMemo(
    () => filtered.filter((d) => d.side === 'SELL').reduce((s, d) => s + d.valueCr, 0),
    [filtered]
  );

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
        No NSE Bulk or Block deals published yet for the current session.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              NSE Live Bulk &amp; Block Deals {date ? `· ${date}` : ''}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {filtered.length} deals shown · Buy ₹{totalBuyCr.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr · Sell ₹{totalSellCr.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search stock or fund…"
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 w-56"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
            {(
              [
                { id: 'ALL', label: `All (${items.length})` },
                { id: 'INST', label: `Institutional (${institutionalCount})` },
                { id: 'BLOCK', label: `Block (${blockCount})` },
                { id: 'BULK', label: `Bulk (${bulkCount})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDealFilter(f.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  dealFilter === f.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
            {(['ALL', 'BUY', 'SELL'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSideFilter(s)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                  sideFilter === s
                    ? s === 'BUY'
                      ? 'bg-emerald-600 text-white'
                      : s === 'SELL'
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-900 dark:bg-slate-700 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {s === 'ALL' ? 'Buy & Sell' : s}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto max-h-[520px]">
        <table className="w-full text-xs text-left whitespace-nowrap">
          <thead className="bg-slate-50/90 dark:bg-slate-900/90 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
            <tr>
              <th className="py-2.5 px-3 font-semibold">Stock</th>
              <th className="py-2.5 px-3 font-semibold">Client / Institution</th>
              <th className="py-2.5 px-3 font-semibold">Type</th>
              <th className="py-2.5 px-3 font-semibold">Side</th>
              <th className="py-2.5 px-3 text-right font-semibold">Qty</th>
              <th className="py-2.5 px-3 text-right font-semibold">Avg Price</th>
              <th className="py-2.5 px-3 text-right font-semibold">Deal Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((d, idx) => (
              <tr
                key={`${d.symbol}-${d.clientName}-${idx}`}
                className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
              >
                <td className="py-2.5 px-3">
                  {onSelectStock ? (
                    <button
                      type="button"
                      onClick={() => onSelectStock(d.symbol, 'NSE')}
                      className="text-left group cursor-pointer"
                    >
                      <div className="font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 inline-flex items-center gap-1">
                        <span>{d.symbol}</span>
                        <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                      <div className="text-[10px] text-slate-400 max-w-[160px] truncate">
                        {d.securityName}
                      </div>
                    </button>
                  ) : (
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{d.symbol}</div>
                      <div className="text-[10px] text-slate-400 max-w-[160px] truncate">
                        {d.securityName}
                      </div>
                    </div>
                  )}
                </td>
                <td className="py-2.5 px-3 max-w-[260px]">
                  <div className="font-semibold text-slate-800 dark:text-slate-200 truncate" title={d.clientName}>
                    {d.clientName}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {d.isInstitutional ? 'Institutional / Fund' : 'HNI / Corporate'} · {d.date}
                  </div>
                </td>
                <td className="py-2.5 px-3 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {d.dealType}
                </td>
                <td className="py-2.5 px-3">
                  <span
                    className={`font-extrabold ${
                      d.side === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {d.side}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {d.quantity.toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  ₹{d.price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900 dark:text-white">
                  ₹{d.valueCr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Cr
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400">
                  No deals match your current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
