import React, { useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import type {
  SmartMoneyParticipantOiRow,
  SmartMoneyParticipantOiHistory,
  SmartMoneyParticipantVolumeRow,
} from '../../utils/stockApi';

const fmtInt = (n: number) => Math.round(n).toLocaleString('en-IN');
const fmtSignedInt = (n: number | null) => {
  if (n === null || n === undefined) return '—';
  return `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('en-IN')}`;
};
const fmtCompact = (n: number) => {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs)}`;
};
const tone = (v: number | null) =>
  v === null || v === 0
    ? 'text-slate-500 dark:text-slate-400'
    : v > 0
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-rose-600 dark:text-rose-400';

interface Props {
  asOf: string;
  prevDate: string | null;
  rows: SmartMoneyParticipantOiRow[];
  history: SmartMoneyParticipantOiHistory[];
  volume?: { date: string; rows: SmartMoneyParticipantVolumeRow[] } | null;
}

export const ParticipantOiPanel: React.FC<Props> = ({
  asOf,
  prevDate,
  rows,
  history,
  volume,
}) => {
  const [oiView, setOiView] = useState<'net' | 'change' | 'gross'>('net');

  const fii = rows.find((r) => r.clientType === 'FII');
  const dii = rows.find((r) => r.clientType === 'DII');
  const pro = rows.find((r) => r.clientType === 'Pro');
  const client = rows.find((r) => r.clientType === 'Client');

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
        NSE Participant-wise Open Interest archive is not available yet for today&apos;s session. Check back after NSE EOD publication (~6:30 PM IST).
      </div>
    );
  }

  const longPct = fii?.futureIndexLongPct ?? 50;
  const fiiZone =
    longPct < 22
      ? { label: 'Extreme Short (Short-Covering Zone)', cls: 'text-amber-600 dark:text-amber-400' }
      : longPct < 42
        ? { label: 'Bearish Positioning', cls: 'text-rose-600 dark:text-rose-400' }
        : longPct <= 58
          ? { label: 'Balanced / Neutral', cls: 'text-slate-700 dark:text-slate-300' }
          : longPct <= 72
            ? { label: 'Bullish Positioning', cls: 'text-emerald-600 dark:text-emerald-400' }
            : { label: 'Overbought Longs (Distribution Risk)', cls: 'text-amber-600 dark:text-amber-400' };

  const divergencePairs = [
    {
      title: 'Index Futures Net OI',
      fiiVal: fii?.futureIndexNet ?? 0,
      clientVal: client?.futureIndexNet ?? 0,
      proVal: pro?.futureIndexNet ?? 0,
    },
    {
      title: 'Index Call Options Net OI',
      fiiVal: fii?.optionIndexCallNet ?? 0,
      clientVal: client?.optionIndexCallNet ?? 0,
      proVal: pro?.optionIndexCallNet ?? 0,
    },
    {
      title: 'Index Put Options Net OI',
      fiiVal: fii?.optionIndexPutNet ?? 0,
      clientVal: client?.optionIndexPutNet ?? 0,
      proVal: pro?.optionIndexPutNet ?? 0,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              FII Index Futures Positioning · {asOf}
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                {longPct.toFixed(1)}% <span className="text-sm font-semibold text-slate-400">Long</span>
              </div>
              <div className={`text-xs font-bold ${fiiZone.cls}`}>{fiiZone.label}</div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="h-3 w-full rounded-full bg-rose-500/80 overflow-hidden flex">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${Math.max(2, Math.min(98, longPct))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                Long: {fmtInt(fii?.futureIndexLong ?? 0)}
              </span>
              <span className="text-rose-600 dark:text-rose-400 font-bold">
                Short: {fmtInt(fii?.futureIndexShort ?? 0)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Index Fut Net OI</div>
              <div className={`font-mono tabular-nums font-extrabold text-sm mt-0.5 ${tone(fii?.futureIndexNet ?? 0)}`}>
                {fmtSignedInt(fii?.futureIndexNet ?? 0)}
              </div>
              {fii?.changeFutureIndexNet !== null && fii?.changeFutureIndexNet !== undefined && (
                <div className={`text-[11px] font-mono tabular-nums ${tone(fii.changeFutureIndexNet)}`}>
                  1D: {fmtSignedInt(fii.changeFutureIndexNet)}
                </div>
              )}
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Stock Fut Net OI</div>
              <div className={`font-mono tabular-nums font-extrabold text-sm mt-0.5 ${tone(fii?.futureStockNet ?? 0)}`}>
                {fmtSignedInt(fii?.futureStockNet ?? 0)}
              </div>
              {fii?.changeFutureStockNet !== null && fii?.changeFutureStockNet !== undefined && (
                <div className={`text-[11px] font-mono tabular-nums ${tone(fii.changeFutureStockNet)}`}>
                  1D: {fmtSignedInt(fii.changeFutureStockNet)}
                </div>
              )}
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Index Call Net OI</div>
              <div className={`font-mono tabular-nums font-extrabold text-sm mt-0.5 ${tone(fii?.optionIndexCallNet ?? 0)}`}>
                {fmtSignedInt(fii?.optionIndexCallNet ?? 0)}
              </div>
              {fii?.changeOptionIndexCallNet !== null && fii?.changeOptionIndexCallNet !== undefined && (
                <div className={`text-[11px] font-mono tabular-nums ${tone(fii.changeOptionIndexCallNet)}`}>
                  1D: {fmtSignedInt(fii.changeOptionIndexCallNet)}
                </div>
              )}
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Index Put Net OI</div>
              <div className={`font-mono tabular-nums font-extrabold text-sm mt-0.5 ${tone(-(fii?.optionIndexPutNet ?? 0))}`}>
                {fmtSignedInt(fii?.optionIndexPutNet ?? 0)}
              </div>
              {fii?.changeOptionIndexPutNet !== null && fii?.changeOptionIndexPutNet !== undefined && (
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  1D: {fmtSignedInt(fii.changeOptionIndexPutNet)}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col justify-between space-y-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              FII Index Futures Long % Trend ({history.length} NSE Sessions)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tracks institutional conviction in Nifty/BankNifty futures — below 25% marks heavy short crowding; above 60% marks trend strength.
            </p>
          </div>

          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history} margin={{ top: 10, right: 14, left: 0, bottom: 2 }}>
                <defs>
                  <linearGradient id="fiiLongPctGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="currentColor"
                  className="text-slate-200/70 dark:text-slate-800"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <ReferenceLine y={50} stroke="#64748b" strokeDasharray="3 3" />
                <ReferenceLine y={25} stroke="#f59e0b" strokeDasharray="4 4" />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const p = payload[0].payload as SmartMoneyParticipantOiHistory;
                    return (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-lg px-3 py-2 text-xs font-mono tabular-nums space-y-1">
                        <div className="font-sans font-bold text-slate-900 dark:text-white">{p.date}</div>
                        <div className="text-blue-600 dark:text-blue-400 font-bold">
                          FII Long Ratio: {p.fiiIdxFutLongPct.toFixed(1)}%
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          FII Net Idx Fut: {fmtSignedInt(p.fiiIdxFutNet)}
                        </div>
                        <div className="text-slate-500">
                          Client Net Idx Fut: {fmtSignedInt(p.clientIdxFutNet)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="fiiIdxFutLongPct"
                  stroke="#2563eb"
                  strokeWidth={2.2}
                  fill="url(#fiiLongPctGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {divergencePairs.map((pair) => {
          const maxAbs = Math.max(1, Math.abs(pair.fiiVal), Math.abs(pair.clientVal), Math.abs(pair.proVal));
          const items = [
            { name: 'FII (Smart Money)', val: pair.fiiVal },
            { name: 'Pro (Prop Desks)', val: pair.proVal },
            { name: 'Client (Retail/HNI)', val: pair.clientVal },
          ];
          return (
            <div
              key={pair.title}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {pair.title}
              </div>
              <div className="space-y-2.5">
                {items.map((it) => {
                  const pctW = Math.max(4, Math.min(100, (Math.abs(it.val) / maxAbs) * 100));
                  return (
                    <div key={it.name} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">{it.name}</span>
                        <span className={`font-mono tabular-nums font-bold ${tone(it.val)}`}>
                          {fmtSignedInt(it.val)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${it.val >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                          style={{ width: `${pctW}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              NSE Participant-wise Open Interest Matrix (Contracts)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Official NSE Derivatives OI as of {asOf}{prevDate ? ` · 1D change vs ${prevDate}` : ''}
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
            {(
              [
                { id: 'net', label: 'Net OI' },
                { id: 'change', label: '1D OI Change' },
                { id: 'gross', label: 'Gross Long / Short' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setOiView(t.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  oiView === t.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left whitespace-nowrap">
            <thead className="bg-slate-50/60 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 font-semibold">Participant</th>
                <th className="py-2.5 px-3 text-right font-semibold">Index Futures</th>
                <th className="py-2.5 px-3 text-right font-semibold">Stock Futures</th>
                <th className="py-2.5 px-3 text-right font-semibold">Index Calls</th>
                <th className="py-2.5 px-3 text-right font-semibold">Index Puts</th>
                <th className="py-2.5 px-3 text-right font-semibold">Stock Calls</th>
                <th className="py-2.5 px-3 text-right font-semibold">Stock Puts</th>
                <th className="py-2.5 px-3 text-right font-semibold">Total Net</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {rows
                .filter((r) => oiView !== 'change' || r.clientType !== 'TOTAL')
                .map((r) => {
                  const isFii = r.clientType === 'FII';
                  const isTotal = r.clientType === 'TOTAL';
                  return (
                    <tr
                      key={r.clientType}
                      className={
                        isTotal
                          ? 'bg-slate-50/80 dark:bg-slate-800/40 font-bold'
                          : isFii
                            ? 'bg-blue-50/35 dark:bg-blue-950/20'
                            : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                      }
                    >
                      <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                        {r.clientType}
                        {isFii && (
                          <span className="ml-1.5 text-[10px] font-mono text-blue-600 dark:text-blue-400">
                            ({r.futureIndexLongPct.toFixed(0)}% L)
                          </span>
                        )}
                      </td>

                      {oiView === 'net' && (
                        <>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.futureIndexNet)}`}>
                            {fmtSignedInt(r.futureIndexNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.futureStockNet)}`}>
                            {fmtSignedInt(r.futureStockNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.optionIndexCallNet)}`}>
                            {fmtSignedInt(r.optionIndexCallNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.optionIndexPutNet)}`}>
                            {fmtSignedInt(r.optionIndexPutNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right ${tone(r.optionStockCallNet)}`}>
                            {fmtSignedInt(r.optionStockCallNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right ${tone(r.optionStockPutNet)}`}>
                            {fmtSignedInt(r.optionStockPutNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-extrabold ${tone(r.totalNet)}`}>
                            {fmtSignedInt(r.totalNet)}
                          </td>
                        </>
                      )}

                      {oiView === 'change' && (
                        <>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.changeFutureIndexNet)}`}>
                            {fmtSignedInt(r.changeFutureIndexNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.changeFutureStockNet)}`}>
                            {fmtSignedInt(r.changeFutureStockNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.changeOptionIndexCallNet)}`}>
                            {fmtSignedInt(r.changeOptionIndexCallNet)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${tone(r.changeOptionIndexPutNet)}`}>
                            {fmtSignedInt(r.changeOptionIndexPutNet)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-400">
                            {fmtCompact(r.optionStockCallLong)} L
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-400">
                            {fmtCompact(r.optionStockPutLong)} L
                          </td>
                          <td className={`py-2.5 px-3 text-right font-extrabold ${tone(r.changeTotalNet)}`}>
                            {fmtSignedInt(r.changeTotalNet)}
                          </td>
                        </>
                      )}

                      {oiView === 'gross' && (
                        <>
                          <td className="py-2.5 px-3 text-right">
                            <span className="text-emerald-600 dark:text-emerald-400">{fmtCompact(r.futureIndexLong)}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{fmtCompact(r.futureIndexShort)}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="text-emerald-600 dark:text-emerald-400">{fmtCompact(r.futureStockLong)}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{fmtCompact(r.futureStockShort)}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="text-emerald-600 dark:text-emerald-400">{fmtCompact(r.optionIndexCallLong)}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{fmtCompact(r.optionIndexCallShort)}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="text-emerald-600 dark:text-emerald-400">{fmtCompact(r.optionIndexPutLong)}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{fmtCompact(r.optionIndexPutShort)}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="text-emerald-600 dark:text-emerald-400">{fmtCompact(r.optionStockCallLong)}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{fmtCompact(r.optionStockCallShort)}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="text-emerald-600 dark:text-emerald-400">{fmtCompact(r.optionStockPutLong)}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{fmtCompact(r.optionStockPutShort)}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="text-emerald-600 dark:text-emerald-400">{fmtCompact(r.totalLong)}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-rose-600 dark:text-rose-400">{fmtCompact(r.totalShort)}</span>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {volume && volume.rows.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                NSE F&amp;O Intraday Trading Volume Share ({volume.date})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Who drove today&apos;s derivatives turnover across Index Options, Futures, and Stock F&amp;O.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {volume.rows.map((v) => (
              <div
                key={v.clientType}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {v.clientType}
                  </span>
                  <span className="text-sm font-extrabold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                    {v.sharePct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-blue-600"
                    style={{ width: `${Math.max(2, Math.min(100, v.sharePct))}%` }}
                  />
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 space-y-0.5">
                  <div>Total: {fmtCompact(v.totalVol)}</div>
                  <div>Idx Opt Share: {v.optionIndexSharePct.toFixed(1)}%</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {dii && null}
    </div>
  );
};
