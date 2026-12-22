import React, { useEffect, useMemo, useState } from 'react';
import type { OptionChainRow } from '../../utils/greeks';
import { fetchLiveQuote, fetchConstituents, fetchStockInfo, LiveQuoteResponse, BatchQuote } from '../../utils/stockApi';
import type { StockInfo, MarketType } from '../../types';
import { OptionOiChart } from '../OptionOiChart';
import { OptionChangeOiChart } from '../OptionChangeOiChart';
import { TradingViewCandleChart } from './TradingViewCandleChart';
import type { PaperOrder, PaperPosition } from '../../utils/paperTrades';
import {
  OptionTradeChart,
  OptionTradeChartTarget,
  tradeTargetFromOrder,
  tradeTargetFromPosition,
} from './OptionTradeChart';

export interface ChainSummary {
  pcr: number; maxPain: number;
  totalCallOI: number; totalPutOI: number; totalCallChangeOI: number; totalPutChangeOI: number;
  aiSignal?: { signal: string; confidence: number; reason: string };
  source?: string;
}

const INDEX_NAMES = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX'];
const COMMODITY_NAMES = ['GOLD', 'SILVER', 'CRUDEOIL', 'BRENT', 'NATURALGAS', 'COPPER'];
const marketFor = (sym: string): MarketType => {
  const u = sym.toUpperCase();
  if (INDEX_NAMES.includes(u)) return 'INDEX';
  if (COMMODITY_NAMES.includes(u)) return 'US';
  return 'NSE';
};
const fmt = (n: number, d = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const lakh = (n: number) => (Math.abs(n) >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : Math.abs(n) >= 1e5 ? `${(n / 1e5).toFixed(2)} L` : n.toLocaleString('en-IN'));
const tone = (n: number) => (n > 0 ? 'text-emerald-600 dark:text-emerald-400' : n < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500');

function useUnderlying(symbol: string) {
  const [q, setQ] = useState<LiveQuoteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setQ(null);
    fetchLiveQuote(symbol, marketFor(symbol)).then((r) => {
      if (alive) { setQ(r); setLoading(false); }
    });
    return () => { alive = false; };
  }, [symbol]);
  return { q, loading };
}

const Card: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode }> = ({ label, value, sub }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
    <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</div>
    <div className="mt-1 text-sm font-black font-mono text-slate-900 dark:text-white">{value}</div>
    {sub && <div className="text-[10px] text-slate-500 mt-0.5">{sub}</div>}
  </div>
);

export const ChartTab: React.FC<{
  symbol: string;
  spotPrice: number;
  chain: OptionChainRow[];
  atmStrike: number;
  expiry?: string;
  lotSize?: number;
  openPositions?: PaperPosition[];
  orders?: PaperOrder[];
  selectedTrade?: OptionTradeChartTarget | null;
  onSelectTrade?: (t: OptionTradeChartTarget) => void;
  onEditRisk?: (pos: PaperPosition) => void;
  onSquareOff?: (pos: PaperPosition) => void;
}> = ({
  symbol,
  spotPrice,
  chain,
  atmStrike,
  expiry = '',
  lotSize = 25,
  openPositions = [],
  orders = [],
  selectedTrade = null,
  onSelectTrade,
  onEditRisk,
  onSquareOff,
}) => {
  const hasPlacedTrades = openPositions.length > 0 || orders.length > 0;
  const [chartScope, setChartScope] = useState<'trade' | 'underlying'>(
    hasPlacedTrades ? 'trade' : 'underlying'
  );
  const [localTrade, setLocalTrade] = useState<OptionTradeChartTarget | null>(selectedTrade);

  useEffect(() => {
    if (selectedTrade) {
      setLocalTrade(selectedTrade);
      setChartScope('trade');
    }
  }, [selectedTrade]);

  const activeTrade = useMemo(() => {
    const candidate = selectedTrade ?? localTrade;
    if (candidate) {
      const freshPos = openPositions.find((p) => p.key === candidate.id);
      if (freshPos) return tradeTargetFromPosition(freshPos, orders);
      return candidate;
    }
    if (openPositions.length > 0) return tradeTargetFromPosition(openPositions[0], orders);
    if (orders.length > 0) return tradeTargetFromOrder(orders[orders.length - 1], openPositions, orders);
    return null;
  }, [selectedTrade, localTrade, openPositions, orders]);

  const handlePickTrade = (t: OptionTradeChartTarget) => {
    setLocalTrade(t);
    onSelectTrade?.(t);
  };

  return (
    <div className="p-3 sm:p-4 space-y-4">
      {hasPlacedTrades && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setChartScope('trade')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                chartScope === 'trade'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Placed Trade Chart ({openPositions.length > 0 ? `${openPositions.length} Open` : `${orders.length} Orders`})
            </button>
            <button
              type="button"
              onClick={() => setChartScope('underlying')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                chartScope === 'underlying'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {symbol} Spot &amp; OI Charts
            </button>
          </div>
        </div>
      )}

      {chartScope === 'trade' && activeTrade ? (
        <OptionTradeChart
          trade={activeTrade}
          symbol={symbol}
          expiry={expiry}
          spotPrice={spotPrice}
          chain={chain}
          lotSize={lotSize}
          openPositions={openPositions}
          orders={orders}
          onSelectTrade={handlePickTrade}
          onEditRisk={onEditRisk}
          onSquareOff={onSquareOff}
        />
      ) : (
        <>
          <TradingViewCandleChart
            symbol={symbol}
            market={marketFor(symbol)}
            spotPrice={spotPrice}
          />
          <OptionOiChart chain={chain} atmStrike={atmStrike} spotPrice={spotPrice} indexName={symbol} />
          <OptionChangeOiChart chain={chain} atmStrike={atmStrike} spotPrice={spotPrice} indexName={symbol} />
        </>
      )}
    </div>
  );
};

export const OverviewTab: React.FC<{
  symbol: string; spotPrice: number; dayChange: number; dayChangePerc: number; chain: OptionChainRow[]; atmStrike: number;
  summary: ChainSummary; expiry: string; lotSize: number; isLiveFeed: boolean;
}> = ({ symbol, spotPrice, dayChange, dayChangePerc, chain, atmStrike, summary, expiry, lotSize, isLiveFeed }) => {
  const { q } = useUnderlying(symbol);
  const atm = chain.find((r) => r.strike === atmStrike);
  const straddle = atm ? atm.callLTP + atm.putLTP : 0;
  const topCall = chain.reduce((b, r) => (r.callOI > b.callOI ? r : b), chain[0]);
  const topPut = chain.reduce((b, r) => (r.putOI > b.putOI ? r : b), chain[0]);
  const bias = summary.pcr > 1.25 ? 'Bullish' : summary.pcr > 0 && summary.pcr < 0.8 ? 'Bearish' : 'Neutral';
  const sig = summary.aiSignal;

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Card label="Spot" value={fmt(spotPrice)} sub={<span className={tone(dayChange)}>{dayChange >= 0 ? '+' : ''}{fmt(dayChange)} ({dayChangePerc >= 0 ? '+' : ''}{fmt(dayChangePerc)}%)</span>} />
        <Card label="Day High / Low" value={q ? `${fmt(q.regularMarketDayHigh)} / ${fmt(q.regularMarketDayLow)}` : '—'} />
        <Card label="52W High / Low" value={q ? `${fmt(q.fiftyTwoWeekHigh)} / ${fmt(q.fiftyTwoWeekLow)}` : '—'} />
        <Card label="Volume" value={q?.regularMarketVolume ? lakh(q.regularMarketVolume) : '—'} />
        <Card label="PCR (shown strikes)" value={summary.pcr > 0 ? summary.pcr.toFixed(2) : '—'} sub={`Bias: ${bias}`} />
        <Card label="Max Pain" value={fmt(summary.maxPain, 0)} />
        <Card label="Resistance (max Call OI)" value={topCall ? fmt(topCall.strike, 0) : '—'} sub={topCall ? `OI ${lakh(topCall.callOI)}` : ''} />
        <Card label="Support (max Put OI)" value={topPut ? fmt(topPut.strike, 0) : '—'} sub={topPut ? `OI ${lakh(topPut.putOI)}` : ''} />
        <Card label="Total Call OI" value={lakh(summary.totalCallOI)} sub={<span className={tone(-summary.totalCallChangeOI)}>Chg {lakh(summary.totalCallChangeOI)}</span>} />
        <Card label="Total Put OI" value={lakh(summary.totalPutOI)} sub={<span className={tone(summary.totalPutChangeOI)}>Chg {lakh(summary.totalPutChangeOI)}</span>} />
        <Card label="ATM Straddle" value={straddle > 0 ? `₹${fmt(straddle)}` : '—'} sub={straddle > 0 && spotPrice > 0 ? `Implied move ±${((straddle / spotPrice) * 100).toFixed(2)}%` : ''} />
        <Card label="Lot Size / Expiry" value={`${lotSize} · ${expiry || '—'}`} sub={isLiveFeed ? (summary.source || 'Live feed') : 'Estimated model'} />
      </div>
      {sig && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase text-slate-400">PCR-based view</span>
            <span className={`px-2 py-0.5 rounded font-black text-[10px] ${sig.signal === 'BUY CALL' ? 'bg-emerald-500/15 text-emerald-600' : sig.signal === 'BUY PUT' ? 'bg-rose-500/15 text-rose-600' : 'bg-slate-500/15 text-slate-500'}`}>{sig.signal}</span>
            {sig.confidence > 0 && <span className="text-slate-400">{sig.confidence}%</span>}
          </div>
          <p className="text-slate-600 dark:text-slate-300">{sig.reason}</p>
          <p className="text-[10px] text-slate-400">Indicator is based solely on OI/PCR data — not financial or trading advice.</p>
        </div>
      )}
    </div>
  );
};

type SortKey = 'symbol' | 'price' | 'changePct';
export const CompositionTab: React.FC<{ symbol: string }> = ({ symbol }) => {
  const [loading, setLoading] = useState(true);
  const [isIndex, setIsIndex] = useState(false);
  const [rows, setRows] = useState<BatchQuote[]>([]);
  const [total, setTotal] = useState(0);
  const [info, setInfo] = useState<StockInfo | null>(null);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'changePct', dir: -1 });

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      const c = await fetchConstituents(symbol);
      if (!alive) return;
      setIsIndex(c.isIndex); setRows(c.quotes); setTotal(c.total);
      if (!c.isIndex) setInfo(await fetchStockInfo(symbol, 'NSE'));
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, [symbol]);

  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const x = sort.k === 'symbol' ? a.symbol.localeCompare(b.symbol) : (a[sort.k] as number) - (b[sort.k] as number);
    return x * sort.dir;
  }), [rows, sort]);
  const adv = rows.filter((r) => r.changePct > 0).length;
  const dec = rows.filter((r) => r.changePct < 0).length;
  const head = (k: SortKey, label: string, right = false) => (
    <th className={`py-2 px-3 cursor-pointer select-none ${right ? 'text-right' : 'text-left'}`} onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : -1 }))}>
      {label}{sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </th>
  );

  if (loading) return <div className="p-10 text-center text-xs text-slate-400">Loading composition…</div>;

  if (!isIndex) {
    return (
      <div className="p-3 sm:p-4 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <Card label="Sector" value={info?.sector || '—'} />
          <Card label="Industry" value={info?.industry || '—'} />
          <Card label="Market Cap" value={info?.marketCap ? lakh(info.marketCap) : '—'} />
          <Card label="Trailing P/E" value={info?.trailingPE ? fmt(info.trailingPE) : '—'} />
          <Card label="Dividend Yield" value={info?.dividendYield ? `${fmt(info.dividendYield)}%` : '—'} />
          <Card label="Beta" value={info?.beta ? fmt(info.beta) : '—'} />
          <Card label="EPS (TTM)" value={info?.trailingEps ? fmt(info.trailingEps) : '—'} />
          <Card label="52W High / Low" value={info?.fiftyTwoWeekHigh ? `${fmt(info.fiftyTwoWeekHigh)} / ${fmt(info.fiftyTwoWeekLow)}` : '—'} />
        </div>
        {info?.longBusinessSummary ? (
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{info.longBusinessSummary}</p>
        ) : (
          <p className="text-xs text-slate-400">{symbol} is an individual stock — index composition does not apply. Company profile could not be loaded from Yahoo.</p>
        )}
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-black text-slate-900 dark:text-white">{symbol} constituents</span>
        <span className="text-emerald-600 font-bold">▲ {adv} advancing</span>
        <span className="text-rose-600 font-bold">▼ {dec} declining</span>
        <span className="text-slate-400">{rows.length}/{total} quotes loaded</span>
      </div>
      <div className="h-2 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 flex">
        <div className="bg-emerald-500" style={{ width: `${rows.length ? (adv / rows.length) * 100 : 0}%` }} />
        <div className="bg-rose-500" style={{ width: `${rows.length ? (dec / rows.length) * 100 : 0}%` }} />
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full text-xs whitespace-nowrap">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500">
            <tr>{head('symbol', 'Stock')}{head('price', 'LTP', true)}<th className="py-2 px-3 text-right">Chg</th>{head('changePct', 'Chg %', true)}<th className="py-2 px-3 text-right hidden sm:table-cell">Day Low – High</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
            {sorted.map((r) => (
              <tr key={r.symbol}>
                <td className="py-2 px-3 font-sans font-black text-slate-900 dark:text-white">{r.symbol}</td>
                <td className="py-2 px-3 text-right font-bold">{fmt(r.price)}</td>
                <td className={`py-2 px-3 text-right ${tone(r.change)}`}>{r.change >= 0 ? '+' : ''}{fmt(r.change)}</td>
                <td className={`py-2 px-3 text-right font-bold ${tone(r.changePct)}`}>{r.changePct >= 0 ? '+' : ''}{fmt(r.changePct)}%</td>
                <td className="py-2 px-3 text-right text-slate-500 hidden sm:table-cell">{r.low ? `${fmt(r.low)} – ${fmt(r.high)}` : '—'}</td>
              </tr>
            ))}
            {sorted.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-400 font-sans">Could not load constituent quotes (check Angel One / Yahoo feed).</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] text-slate-400">Index weights are not provided by the feed API, so only live prices and changes are shown. Constituent list is static while prices are live.</p>
    </div>
  );
};
