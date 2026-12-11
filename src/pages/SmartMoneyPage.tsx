import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Landmark,
  RefreshCw,
  Download,
  TrendingUp,
  TrendingDown,
  Minus,
  Layers,
  Building2,
  BarChart3,
  Briefcase,
  ArrowUpRight,
  Search,
} from 'lucide-react';
import type { AnalysisResult, MarketType } from '../types';
import type { PageId } from '../components/Sidebar';
import {
  HoldersResponse,
  SmartMoneyAdvancedResponse,
  fetchHolders,
  fetchSmartMoneyAdvanced,
} from '../utils/stockApi';
import { FiiDiiCashFlowChart, FiiFnoSegmentChart } from '../components/smartmoney/FiiDiiFlowcharts';
import { ParticipantOiPanel } from '../components/smartmoney/ParticipantOiPanel';
import { FpiSectorPanel, LargeDealsPanel } from '../components/smartmoney/FpiSectorAndDealsPanels';

interface Props {
  data?: AnalysisResult | null;
  onSelectStock?: (symbol: string, market: MarketType) => void;
  onNavigate?: (page: PageId) => void;
}

type SmartTab = 'cash' | 'fno' | 'sectors' | 'deals' | 'ownership';
type WindowKey = 'day1' | 'day5' | 'day10' | 'day30' | 'mtd';

const fmtCr = (v: number, decimals = 0) =>
  `${v >= 0 ? '+' : '-'}₹${Math.abs(v).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} Cr`;

const fmtPlainCr = (v: number) =>
  v > 0 ? `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '—';

const netCls = (v: number) =>
  v > 0
    ? 'text-emerald-600 dark:text-emerald-400'
    : v < 0
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-slate-600 dark:text-slate-400';

const pct = (v?: number | null) =>
  v === null || v === undefined ? '—' : `${(v * 100).toFixed(2)}%`;

const QUICK_OWNERSHIP_STOCKS = ['RELIANCE', 'HDFCBANK', 'TCS', 'INFY', 'ICICIBANK', 'SBIN', 'LT', 'BAJFINANCE'];

export const SmartMoneyPage: React.FC<Props> = ({ data, onSelectStock, onNavigate }) => {
  const [activeTab, setActiveTab] = useState<SmartTab>('cash');
  const [windowKey, setWindowKey] = useState<WindowKey>('day1');
  const [adv, setAdv] = useState<{
    loading: boolean;
    refreshing: boolean;
    res: SmartMoneyAdvancedResponse | null;
  }>({ loading: true, refreshing: false, res: null });

  const [ownershipSym, setOwnershipSym] = useState<string>(data?.displaySymbol || 'RELIANCE');
  const [ownershipMarket, setOwnershipMarket] = useState<MarketType>(data?.market || 'NSE');
  const [customOwnerInput, setCustomOwnerInput] = useState<string>('');
  const [holders, setHolders] = useState<{ loading: boolean; res?: HoldersResponse }>({
    loading: false,
  });

  useEffect(() => {
    if (data?.displaySymbol) {
      setOwnershipSym(data.displaySymbol);
      setOwnershipMarket(data.market);
    }
  }, [data?.displaySymbol, data?.market]);

  const loadAdvanced = useCallback(async (force = false) => {
    setAdv((p) => ({
      ...p,
      loading: !p.res,
      refreshing: Boolean(p.res),
    }));
    const res = await fetchSmartMoneyAdvanced(force);
    setAdv({ loading: false, refreshing: false, res });
  }, []);

  useEffect(() => {
    loadAdvanced(false);
  }, [loadAdvanced]);

  useEffect(() => {
    if (!ownershipSym) return;
    let alive = true;
    setHolders({ loading: true });
    fetchHolders(ownershipSym, ownershipMarket).then((res) => {
      if (alive) setHolders({ loading: false, res });
    });
    return () => {
      alive = false;
    };
  }, [ownershipSym, ownershipMarket]);

  const payload = adv.res;
  const summary = payload?.summary;
  const activeTotals = summary ? summary[windowKey] : null;
  const latestDay = payload?.dailyFlows?.[0] || null;
  const fiiOiRow = payload?.participantOi?.rows?.find((r) => r.clientType === 'FII') || null;
  const posture = payload?.posture;

  const exportCsv = () => {
    if (!payload?.dailyFlows?.length) return;
    const headers = [
      'Date',
      'FII Buy (Cr)',
      'FII Sell (Cr)',
      'FII Cash Net (Cr)',
      'DII Buy (Cr)',
      'DII Sell (Cr)',
      'DII Cash Net (Cr)',
      'Combined Cash Net (Cr)',
      'FII Index Fut (Cr)',
      'FII Index Opt (Cr)',
      'FII Stock Fut (Cr)',
      'FII Stock Opt (Cr)',
      'Nifty Close',
      'Nifty Change %',
    ];
    const rows = payload.dailyFlows.map((d) => [
      d.date,
      d.fiiBuy,
      d.fiiSell,
      d.fiiCashNet,
      d.diiBuy,
      d.diiSell,
      d.diiCashNet,
      d.combinedCashNet,
      d.fiiIdxFut,
      d.fiiIdxOpt,
      d.fiiStkFut,
      d.fiiStkOpt,
      d.niftyClose ?? '',
      d.niftyChangePct ?? '',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `predictx_fii_dii_flows_${summary?.latestIsoDate || 'latest'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const windowLabels: Array<{ id: WindowKey; label: string }> = [
    { id: 'day1', label: 'Latest Day' },
    { id: 'day5', label: '5D' },
    { id: 'day10', label: '10D' },
    { id: 'mtd', label: 'MTD' },
    { id: 'day30', label: '30D' },
  ];

  const postureTone = useMemo(() => {
    if (!posture) return 'text-slate-700 dark:text-slate-300';
    if (posture.regime === 'BULLISH' || posture.regime === 'CAUTIOUSLY_BULLISH') {
      return 'text-emerald-700 dark:text-emerald-400';
    }
    if (posture.regime === 'BEARISH' || posture.regime === 'CAUTIOUSLY_BEARISH') {
      return 'text-rose-700 dark:text-rose-400';
    }
    return 'text-amber-700 dark:text-amber-400';
  }, [posture]);

  const PostureIcon =
    posture?.regime === 'BULLISH' || posture?.regime === 'CAUTIOUSLY_BULLISH'
      ? TrendingUp
      : posture?.regime === 'BEARISH' || posture?.regime === 'CAUTIOUSLY_BEARISH'
        ? TrendingDown
        : Minus;

  const h = holders.res;

  return (
    <div className="space-y-5 font-sans">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Landmark className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Smart Money &amp; FII/DII Intelligence</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>Complete FII/DII Cash, F&amp;O Flows, NSE Participant OI, FPI Sector Rotation &amp; Bulk/Block Deals</span>
            {summary?.latestDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 font-semibold">
                  Latest: {summary.latestDate}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('options')}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Option Chain</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => loadAdvanced(true)}
            disabled={adv.refreshing}
            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${adv.refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh Live Data</span>
          </button>
        </div>
      </div>

      {adv.loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 animate-pulse space-y-2"
              >
                <div className="h-3 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-6 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-2.5 w-24 bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
            ))}
          </div>
          <div className="h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        </div>
      )}

      {!adv.loading && (!payload || !payload.success) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            Could not load live FII/DII institutional feeds
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {payload?.error || 'Exchange archive endpoints timed out. Try refreshing in a few seconds.'}
          </p>
          <button
            type="button"
            onClick={() => loadAdvanced(true)}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            Retry Now
          </button>
        </div>
      )}

      {!adv.loading && payload && payload.success && (
        <>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Institutional Flow Summary
                {summary && (
                  <>
                    <span className="mx-1.5">·</span>
                    <span className={summary.fiiStreak.direction === 'BUYING' ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                      FII {summary.fiiStreak.days}D {summary.fiiStreak.direction.toLowerCase()}
                    </span>
                    <span className="mx-1.5">·</span>
                    <span className={summary.diiStreak.direction === 'BUYING' ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                      DII {summary.diiStreak.days}D {summary.diiStreak.direction.toLowerCase()}
                    </span>
                  </>
                )}
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
                {windowLabels.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setWindowKey(w.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      windowKey === w.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            {activeTotals && (
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    FII / FPI Cash Net
                  </div>
                  <div className={`mt-1 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${netCls(activeTotals.fiiCashNet)}`}>
                    {fmtCr(activeTotals.fiiCashNet)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                    {windowKey === 'day1' && latestDay
                      ? `B ${fmtPlainCr(latestDay.fiiBuy)} · S ${fmtPlainCr(latestDay.fiiSell)}`
                      : `${activeTotals.daysCount} sessions cumulative`}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    DII Cash Net
                  </div>
                  <div className={`mt-1 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${netCls(activeTotals.diiCashNet)}`}>
                    {fmtCr(activeTotals.diiCashNet)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                    {windowKey === 'day1' && latestDay
                      ? `B ${fmtPlainCr(latestDay.diiBuy)} · S ${fmtPlainCr(latestDay.diiSell)}`
                      : `${activeTotals.daysCount} sessions cumulative`}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Combined Cash Liquidity
                  </div>
                  <div className={`mt-1 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${netCls(activeTotals.combinedCashNet)}`}>
                    {fmtCr(activeTotals.combinedCashNet)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                    {latestDay?.niftyClose
                      ? `Nifty ${latestDay.niftyClose.toLocaleString('en-IN', { maximumFractionDigits: 1 })} (${(latestDay.niftyChangePct ?? 0) >= 0 ? '+' : ''}${(latestDay.niftyChangePct ?? 0).toFixed(2)}%)`
                      : 'Net FII + DII equity flow'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    FII Index Futures
                  </div>
                  <div className={`mt-1 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${netCls(activeTotals.fiiIdxFut)}`}>
                    {fmtCr(activeTotals.fiiIdxFut)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                    {fiiOiRow
                      ? `Long Ratio ${fiiOiRow.futureIndexLongPct.toFixed(1)}% · Net ${fiiOiRow.futureIndexNet.toLocaleString('en-IN')}`
                      : 'Nifty & BankNifty futures'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 col-span-2 lg:col-span-1">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    FII Stock Fut / Idx Opt
                  </div>
                  <div className={`mt-1 text-lg sm:text-xl font-extrabold font-mono tabular-nums ${netCls(activeTotals.fiiStkFut)}`}>
                    {fmtCr(activeTotals.fiiStkFut)}
                  </div>
                  <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                    Idx Opt: <span className={netCls(activeTotals.fiiIdxOpt)}>{fmtCr(activeTotals.fiiIdxOpt)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {posture && posture.signals.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className={`inline-flex items-center gap-2 text-sm font-extrabold ${postureTone}`}>
                  <PostureIcon className="w-4 h-4 shrink-0" />
                  <span>Institutional Desk Read: {posture.headline}</span>
                </div>
                <span className="text-[11px] text-slate-400">
                  Derived directly from live FII/DII Cash &amp; NSE Participant OI data
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                {posture.signals.slice(0, 6).map((sig, idx) => (
                  <div key={idx} className="text-xs space-y-0.5">
                    <div
                      className={`font-bold ${
                        sig.sentiment === 'BULLISH'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : sig.sentiment === 'BEARISH'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {sig.label}
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{sig.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 overflow-x-auto">
            {(
              [
                { id: 'cash', label: 'Cash & Daily Ledger', icon: BarChart3 },
                { id: 'fno', label: 'F&O & Participant OI', icon: Layers },
                { id: 'sectors', label: `FPI Sectors (${payload.fpiSectors.length})`, icon: Building2 },
                {
                  id: 'deals',
                  label: `Bulk & Block Deals (${payload.largeDeals?.totalCount ?? 0})`,
                  icon: Briefcase,
                },
                { id: 'ownership', label: 'Stock Ownership', icon: Landmark },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {activeTab === 'cash' && (
            <div className="space-y-5">
              <FiiDiiCashFlowChart dailyFlows={payload.dailyFlows} />

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      30-Session FII &amp; DII Cash + Derivatives Master Ledger (₹ Cr)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Complete daily breakdown across Cash Equities, Index Futures, Index Options, Stock Futures &amp; Nifty 50 close
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={exportCsv}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                </div>

                <div className="overflow-x-auto max-h-[480px]">
                  <table className="w-full text-xs text-left whitespace-nowrap">
                    <thead className="bg-slate-50/95 dark:bg-slate-900/95 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Date</th>
                        <th className="py-2.5 px-3 text-right font-semibold">FII Cash Net</th>
                        <th className="py-2.5 px-3 text-right font-semibold hidden md:table-cell">FII Buy / Sell</th>
                        <th className="py-2.5 px-3 text-right font-semibold">DII Cash Net</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Combined</th>
                        <th className="py-2.5 px-3 text-right font-semibold">FII Idx Fut</th>
                        <th className="py-2.5 px-3 text-right font-semibold">FII Idx Opt</th>
                        <th className="py-2.5 px-3 text-right font-semibold">FII Stk Fut</th>
                        <th className="py-2.5 px-3 text-right font-semibold">Nifty 50</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {payload.dailyFlows.map((d) => (
                        <tr
                          key={d.date}
                          className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-2.5 px-3 font-sans font-semibold text-slate-900 dark:text-white">
                            {d.label}
                            <span className="text-[10px] text-slate-400 ml-1.5 hidden sm:inline">
                              {d.date.slice(0, 4)}
                            </span>
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${netCls(d.fiiCashNet)}`}>
                            {fmtCr(d.fiiCashNet, 1)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[11px] text-slate-500 dark:text-slate-400 hidden md:table-cell">
                            {fmtPlainCr(d.fiiBuy)} / {fmtPlainCr(d.fiiSell)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${netCls(d.diiCashNet)}`}>
                            {fmtCr(d.diiCashNet, 1)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-extrabold ${netCls(d.combinedCashNet)}`}>
                            {fmtCr(d.combinedCashNet, 1)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-semibold ${netCls(d.fiiIdxFut)}`}>
                            {fmtCr(d.fiiIdxFut)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-semibold ${netCls(d.fiiIdxOpt)}`}>
                            {fmtCr(d.fiiIdxOpt)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-semibold ${netCls(d.fiiStkFut)}`}>
                            {fmtCr(d.fiiStkFut)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {d.niftyClose ? (
                              <span>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {d.niftyClose.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                                </span>
                                {d.niftyChangePct !== null && (
                                  <span className={`ml-1.5 text-[11px] font-bold ${netCls(d.niftyChangePct)}`}>
                                    {d.niftyChangePct >= 0 ? '+' : ''}
                                    {d.niftyChangePct.toFixed(2)}%
                                  </span>
                                )}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'fno' && (
            <div className="space-y-5">
              <ParticipantOiPanel
                asOf={payload.participantOi?.asOf || ''}
                prevDate={payload.participantOi?.prevDate || null}
                rows={payload.participantOi?.rows || []}
                history={payload.participantOi?.history || []}
                volume={payload.participantVolume}
              />
              <FiiFnoSegmentChart dailyFlows={payload.dailyFlows} />
            </div>
          )}

          {activeTab === 'sectors' && <FpiSectorPanel sectors={payload.fpiSectors} />}

          {activeTab === 'deals' && (
            <LargeDealsPanel
              date={payload.largeDeals?.date || ''}
              items={payload.largeDeals?.items || []}
              blockCount={payload.largeDeals?.blockCount ?? 0}
              bulkCount={payload.largeDeals?.bulkCount ?? 0}
              institutionalCount={payload.largeDeals?.institutionalCount ?? 0}
              onSelectStock={onSelectStock}
            />
          )}

          {activeTab === 'ownership' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    {ownershipSym} — Institutional Ownership &amp; Insider Activity
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Promoter/insider holdings, top global &amp; domestic institutional funds, and recent insider filings.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = customOwnerInput.trim().toUpperCase();
                    if (clean) {
                      setOwnershipSym(clean);
                      setOwnershipMarket('NSE');
                      setCustomOwnerInput('');
                    }
                  }}
                  className="flex items-center gap-2"
                >
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={customOwnerInput}
                      onChange={(e) => setCustomOwnerInput(e.target.value)}
                      placeholder="Inspect NSE symbol…"
                      className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 w-44"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Load
                  </button>
                </form>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_OWNERSHIP_STOCKS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => {
                      setOwnershipSym(sym);
                      setOwnershipMarket('NSE');
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                      ownershipSym === sym
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>

              {holders.loading && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              )}

              {!holders.loading && h && !h.success && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ownership breakdown is unavailable for {ownershipSym}
                  {h.error ? ` (${h.error})` : ''}. Try a large-cap NSE constituent above.
                </p>
              )}

              {!holders.loading && h && h.success && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {[
                      ['Insiders / Promoters', pct(h.insidersPct)],
                      ['Institutions (FII + DII)', pct(h.institutionsPct)],
                      ['Next Earnings', h.nextEarnings || '—'],
                      ['Ex-Dividend Date', h.exDividendDate || '—'],
                    ].map(([label, val]) => (
                      <div
                        key={label}
                        className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800"
                      >
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {label}
                        </div>
                        <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                          {val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {h.topInstitutions && h.topInstitutions.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Top Institutional Holders ({h.topInstitutions.length})
                      </h4>
                      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-xs text-left whitespace-nowrap">
                          <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] text-slate-500 dark:text-slate-400">
                            <tr>
                              <th className="py-2 px-3">Institution / Fund</th>
                              <th className="py-2 px-3 text-right">Stake %</th>
                              <th className="py-2 px-3 text-right">Shares Held</th>
                              <th className="py-2 px-3 text-right">Reported</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {h.topInstitutions.map((o, i) => (
                              <tr key={i}>
                                <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-200">
                                  {o.name}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                                  {pct(o.pct)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                  {o.shares ? o.shares.toLocaleString('en-IN') : '—'}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">
                                  {o.reportDate || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {h.insiderTransactions && h.insiderTransactions.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Recent Insider Filings
                      </h4>
                      <ul className="text-xs divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                        {h.insiderTransactions.map((t, i) => (
                          <li key={i} className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white">{t.name}</span>
                              {t.relation && <span className="text-slate-400"> · {t.relation}</span>}
                              <span className="text-slate-500"> — {t.text || 'Transaction'}</span>
                            </div>
                            <div className="font-mono tabular-nums text-slate-500">
                              {t.shares ? `${t.shares.toLocaleString('en-IN')} sh · ` : ''}
                              {t.date || ''}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-400">
                    Source: {h.source}. Promoter pledge details are published quarterly in NSE/BSE shareholding filings.
                  </p>
                </div>
              )}
            </div>
          )}

          {payload.sources && payload.sources.length > 0 && (
            <p className="text-[11px] text-slate-400">
              Live Sources: {payload.sources.join(' · ')}
            </p>
          )}
        </>
      )}
    </div>
  );
};

export default SmartMoneyPage;
