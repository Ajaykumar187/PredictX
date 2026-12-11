import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';
import type { SmartMoneyDailyFlow } from '../../utils/stockApi';

const fmtCr = (n: number, decimals = 0) =>
  `${n >= 0 ? '+' : '-'}₹${Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} Cr`;

const fmtAxisCr = (v: number) => {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  return `${sign}${Math.round(abs)}`;
};

interface CashFlowChartProps {
  dailyFlows: SmartMoneyDailyFlow[];
}

export const FiiDiiCashFlowChart: React.FC<CashFlowChartProps> = ({ dailyFlows }) => {
  const [range, setRange] = useState<5 | 10 | 20 | 30>(20);
  const [chartMode, setChartMode] = useState<'daily' | 'cumulative'>('daily');
  const [showNifty, setShowNifty] = useState<boolean>(true);

  const series = useMemo(() => {
    const chronological = [...dailyFlows].slice(0, range).reverse();
    let cumFii = 0;
    let cumDii = 0;
    let cumComb = 0;
    return chronological.map((d) => {
      cumFii += d.fiiCashNet;
      cumDii += d.diiCashNet;
      cumComb += d.combinedCashNet;
      return {
        label: d.label,
        fullDate: d.fullDate,
        fiiCashNet: Number(d.fiiCashNet.toFixed(2)),
        diiCashNet: Number(d.diiCashNet.toFixed(2)),
        combinedCashNet: Number(d.combinedCashNet.toFixed(2)),
        cumFii: Number(cumFii.toFixed(2)),
        cumDii: Number(cumDii.toFixed(2)),
        cumComb: Number(cumComb.toFixed(2)),
        niftyClose: d.niftyClose,
        niftyChangePct: d.niftyChangePct,
      };
    });
  }, [dailyFlows, range]);

  const niftyDomain = useMemo<[number, number]>(() => {
    const vals = series.map((s) => s.niftyClose).filter((v): v is number => typeof v === 'number' && v > 0);
    if (vals.length === 0) return [20000, 26000];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = Math.max(120, (max - min) * 0.14);
    return [Math.floor(min - pad), Math.ceil(max + pad)];
  }, [series]);

  if (series.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            FII vs DII Cash Flows &amp; Nifty 50 Correlation
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {chartMode === 'daily'
              ? `Daily net institutional cash market flows (₹ Cr) over the last ${series.length} sessions`
              : `Cumulative FII, DII, and Combined cash flow trajectory (₹ Cr) over ${series.length} sessions`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
            {(
              [
                { id: 'daily', label: 'Daily Bars' },
                { id: 'cumulative', label: 'Cumulative' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setChartMode(m.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  chartMode === m.id
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
            {([5, 10, 20, 30] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRange(n)}
                className={`px-2 py-1 rounded-md text-xs font-mono font-bold transition-colors cursor-pointer ${
                  range === n
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {n}D
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowNifty((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              showNifty
                ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Nifty 50 Overlay
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
          <span>FII Cash Net</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
          <span>DII Cash Net</span>
        </span>
        {chartMode === 'cumulative' && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-500 dark:bg-slate-300 inline-block" />
            <span>Combined Net</span>
          </span>
        )}
        {showNifty && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-500 inline-block" />
            <span>Nifty 50 Close</span>
          </span>
        )}
      </div>

      <div className="h-[300px] sm:h-[340px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={series} margin={{ top: 10, right: showNifty ? 12 : 16, left: 4, bottom: 4 }}>
            <defs>
              <linearGradient id="cumFiiGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2563eb" stopOpacity={0.2} />
                <stop offset="95%" stopColor="#2563eb" stopOpacity={0.01} />
              </linearGradient>
              <linearGradient id="cumDiiGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0.01} />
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
              minTickGap={16}
            />
            <YAxis
              yAxisId="left"
              tick={{ fontSize: 10, fill: '#94a3b8' }}
              tickLine={false}
              axisLine={false}
              width={54}
              tickFormatter={(v: number) => `₹${fmtAxisCr(v)}`}
            />
            {showNifty && (
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={niftyDomain}
                tick={{ fontSize: 10, fill: '#f59e0b' }}
                tickLine={false}
                axisLine={false}
                width={54}
                tickFormatter={(v: number) => Math.round(v).toLocaleString('en-IN')}
              />
            )}
            <ReferenceLine yAxisId="left" y={0} stroke="#64748b" strokeWidth={1} />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const d = payload[0].payload;
                return (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-lg px-3 py-2.5 text-xs space-y-1 font-mono tabular-nums">
                    <div className="font-sans font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
                      {d.fullDate}
                    </div>
                    <div className="flex items-center justify-between gap-5">
                      <span className="font-sans text-slate-500">
                        {chartMode === 'daily' ? 'FII Cash' : 'Cum. FII'}
                      </span>
                      <span className={d[chartMode === 'daily' ? 'fiiCashNet' : 'cumFii'] >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold'}>
                        {fmtCr(chartMode === 'daily' ? d.fiiCashNet : d.cumFii)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-5">
                      <span className="font-sans text-slate-500">
                        {chartMode === 'daily' ? 'DII Cash' : 'Cum. DII'}
                      </span>
                      <span className={d[chartMode === 'daily' ? 'diiCashNet' : 'cumDii'] >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold'}>
                        {fmtCr(chartMode === 'daily' ? d.diiCashNet : d.cumDii)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-5 pt-1 border-t border-slate-100 dark:border-slate-800">
                      <span className="font-sans text-slate-500">
                        {chartMode === 'daily' ? 'Combined' : 'Cum. Combined'}
                      </span>
                      <span className={d[chartMode === 'daily' ? 'combinedCashNet' : 'cumComb'] >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold'}>
                        {fmtCr(chartMode === 'daily' ? d.combinedCashNet : d.cumComb)}
                      </span>
                    </div>
                    {d.niftyClose && (
                      <div className="flex items-center justify-between gap-5 text-amber-600 dark:text-amber-400">
                        <span className="font-sans">Nifty 50</span>
                        <span className="font-bold">
                          {d.niftyClose.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                          {d.niftyChangePct !== null ? ` (${d.niftyChangePct >= 0 ? '+' : ''}${d.niftyChangePct.toFixed(2)}%)` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                );
              }}
            />

            {chartMode === 'daily' ? (
              <>
                <Bar yAxisId="left" dataKey="fiiCashNet" fill="#2563eb" radius={[3, 3, 0, 0]} maxBarSize={18} />
                <Bar yAxisId="left" dataKey="diiCashNet" fill="#10b981" radius={[3, 3, 0, 0]} maxBarSize={18} />
              </>
            ) : (
              <>
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="cumFii"
                  stroke="#2563eb"
                  strokeWidth={2}
                  fill="url(#cumFiiGrad)"
                  isAnimationActive={false}
                />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="cumDii"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill="url(#cumDiiGrad)"
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="cumComb"
                  stroke="#64748b"
                  strokeWidth={1.75}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
              </>
            )}

            {showNifty && (
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="niftyClose"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

interface FiiFnoSegmentChartProps {
  dailyFlows: SmartMoneyDailyFlow[];
}

export const FiiFnoSegmentChart: React.FC<FiiFnoSegmentChartProps> = ({ dailyFlows }) => {
  const [segment, setSegment] = useState<'fiiIdxFut' | 'fiiIdxOpt' | 'fiiStkFut' | 'fiiStkOpt'>('fiiIdxFut');

  const meta = {
    fiiIdxFut: { title: 'FII Index Futures Net Flow', subtitle: 'Nifty & BankNifty futures daily institutional flow (₹ Cr)' },
    fiiIdxOpt: { title: 'FII Index Options Net Flow', subtitle: 'Daily net option buying/selling value across index contracts (₹ Cr)' },
    fiiStkFut: { title: 'FII Stock Futures Net Flow', subtitle: 'Single-stock futures institutional accumulation/unwinding (₹ Cr)' },
    fiiStkOpt: { title: 'FII Stock Options Net Flow', subtitle: 'Single-stock options daily FII net flow (₹ Cr)' },
  }[segment];

  const data = useMemo(() => {
    return [...dailyFlows]
      .slice(0, 20)
      .reverse()
      .map((d) => ({
        label: d.label,
        fullDate: d.fullDate,
        val: d[segment],
        niftyChangePct: d.niftyChangePct,
      }));
  }, [dailyFlows, segment]);

  const total20 = useMemo(() => data.reduce((s, d) => s + d.val, 0), [data]);

  if (data.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {meta.title}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {meta.subtitle} · 20D Net:{' '}
            <span className={`font-mono font-bold tabular-nums ${total20 >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {fmtCr(total20)}
            </span>
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
          {(
            [
              { id: 'fiiIdxFut', label: 'Index Fut' },
              { id: 'fiiIdxOpt', label: 'Index Opt' },
              { id: 'fiiStkFut', label: 'Stock Fut' },
              { id: 'fiiStkOpt', label: 'Stock Opt' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSegment(s.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                segment === s.id
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="h-[250px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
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
              minTickGap={16}
            />
            <YAxis
              tick={{ fontSize: 10, fill: '#94a3b8' }}
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(v: number) => `₹${fmtAxisCr(v)}`}
            />
            <ReferenceLine y={0} stroke="#64748b" strokeWidth={1} />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const d = payload[0].payload;
                return (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-lg px-3 py-2 text-xs font-mono tabular-nums space-y-1">
                    <div className="font-sans font-bold text-slate-900 dark:text-white">{d.fullDate}</div>
                    <div className={d.val >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold'}>
                      {fmtCr(d.val, 2)}
                    </div>
                    {d.niftyChangePct !== null && (
                      <div className="text-[11px] text-slate-500">
                        Nifty 50: {d.niftyChangePct >= 0 ? '+' : ''}
                        {d.niftyChangePct.toFixed(2)}%
                      </div>
                    )}
                  </div>
                );
              }}
            />
            <Bar dataKey="val" radius={[3, 3, 0, 0]} maxBarSize={22}>
              {data.map((entry, idx) => (
                <Cell key={idx} fill={entry.val >= 0 ? '#10b981' : '#f43f5e'} />
              ))}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
