import React, { useMemo, useState } from 'react';
import { AnalysisResult } from '../types';
import {
  backtestSMACrossover,
  backtestRSIStrategy,
  backtestMACDStrategy,
  backtestBollingerStrategy,
  backtestSupertrendStrategy,
  BACKTEST_COST_PRESETS,
  type BacktestCostConfig,
  type BacktestCostPresetId,
} from '../utils/backtester';
import { storage } from '../utils/storage';
import { formatCurrencyValue } from '../utils/marketData';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface StrategyLabPageProps {
  data: AnalysisResult;
  theme: 'Light' | 'Dark';
}

type StrategyId = 'SMA' | 'RSI' | 'MACD' | 'BB' | 'SUPERTREND';

const STRATEGY_META: Array<{ id: StrategyId; label: string; hint: string }> = [
  { id: 'SMA', label: 'SMA Crossover', hint: 'Trend-following fast/slow moving average cross' },
  { id: 'RSI', label: 'RSI Mean-Reversion', hint: 'Buy oversold dips, sell overbought rallies' },
  { id: 'MACD', label: 'MACD Signal', hint: 'Momentum crossover between MACD & signal EMA' },
  { id: 'BB', label: 'Bollinger Bands', hint: 'Buy lower-band stretch, exit at upper band' },
  { id: 'SUPERTREND', label: 'Supertrend', hint: 'ATR volatility trailing trend flip system' },
];

export const StrategyLabPage: React.FC<StrategyLabPageProps> = ({ data, theme }) => {
  if (data && typeof data.currencyFmt !== 'function') {
    data.currencyFmt = (v: number) => formatCurrencyValue(v, data.market);
  }
  const [tab, setTab] = useState<'Backtester' | 'PaperTrading'>('Backtester');
  const isDark = theme === 'Dark';

  const [strategyType, setStrategyType] = useState<StrategyId>('SMA');
  const [initialCapital, setInitialCapital] = useState(100000);

  // SMA params
  const [fastPeriod, setFastPeriod] = useState(20);
  const [slowPeriod, setSlowPeriod] = useState(50);
  // RSI params
  const [rsiOversold, setRsiOversold] = useState(30);
  const [rsiOverbought, setRsiOverbought] = useState(70);
  // MACD params
  const [macdFast, setMacdFast] = useState(12);
  const [macdSlow, setMacdSlow] = useState(26);
  const [macdSignal, setMacdSignal] = useState(9);
  // Bollinger params
  const [bbPeriod, setBbPeriod] = useState(20);
  const [bbStdDev, setBbStdDev] = useState(2);
  // Supertrend params
  const [stAtrPeriod, setStAtrPeriod] = useState(10);
  const [stMultiplier, setStMultiplier] = useState(3);

  // Transaction cost params (default realistic Indian equity delivery or US if US market)
  const [costPreset, setCostPreset] = useState<BacktestCostPresetId>(() =>
    data.market === 'US' ? 'us' : 'delivery'
  );
  const [costs, setCosts] = useState<Required<BacktestCostConfig>>(() =>
    data.market === 'US' ? BACKTEST_COST_PRESETS.us.config : BACKTEST_COST_PRESETS.delivery.config
  );

  const [paperAcc, setPaperAcc] = useState(storage.getPaperAccount());
  const [orderQty, setOrderQty] = useState(10);
  const [orderMsg, setOrderMsg] = useState<string | null>(null);

  const applyCostPreset = (preset: Exclude<BacktestCostPresetId, 'custom'>) => {
    setCostPreset(preset);
    setCosts({ ...BACKTEST_COST_PRESETS[preset].config });
  };

  const updateCostField = <K extends keyof Required<BacktestCostConfig>>(
    field: K,
    value: Required<BacktestCostConfig>[K]
  ) => {
    setCostPreset('custom');
    setCosts((prev) => ({ ...prev, [field]: value }));
  };

  const backtestResult = useMemo(() => {
    switch (strategyType) {
      case 'SMA':
        return backtestSMACrossover(data.df, fastPeriod, slowPeriod, initialCapital, costs);
      case 'RSI':
        return backtestRSIStrategy(data.df, rsiOversold, rsiOverbought, initialCapital, costs);
      case 'MACD':
        return backtestMACDStrategy(data.df, macdFast, macdSlow, macdSignal, initialCapital, costs);
      case 'BB':
        return backtestBollingerStrategy(data.df, bbPeriod, bbStdDev, initialCapital, costs);
      case 'SUPERTREND':
        return backtestSupertrendStrategy(data.df, stAtrPeriod, stMultiplier, initialCapital, costs);
    }
  }, [
    data.df,
    strategyType,
    fastPeriod,
    slowPeriod,
    rsiOversold,
    rsiOverbought,
    macdFast,
    macdSlow,
    macdSignal,
    bbPeriod,
    bbStdDev,
    stAtrPeriod,
    stMultiplier,
    initialCapital,
    costs,
  ]);

  const handlePaperBuy = () => {
    const cost = orderQty * data.latestPrice;
    if (paperAcc.cash < cost) {
      setOrderMsg('Insufficient virtual cash balance for this order.');
      return;
    }
    const currentPos = paperAcc.positions[data.displaySymbol] || { quantity: 0, avgPrice: 0, market: data.market };
    const newQty = currentPos.quantity + orderQty;
    const newAvg = (currentPos.quantity * currentPos.avgPrice + cost) / newQty;

    const nextAcc = {
      ...paperAcc,
      cash: paperAcc.cash - cost,
      positions: {
        ...paperAcc.positions,
        [data.displaySymbol]: { quantity: newQty, avgPrice: newAvg, market: data.market },
      },
      history: [
        {
          id: `tx-${Date.now()}`,
          date: new Date().toISOString().split('T')[0],
          type: 'BUY' as const,
          symbol: data.displaySymbol,
          shares: orderQty,
          price: data.latestPrice,
          total: cost,
        },
        ...paperAcc.history,
      ],
    };

    setPaperAcc(nextAcc);
    storage.savePaperAccount(nextAcc);
    setOrderMsg(`Successfully bought ${orderQty} shares of ${data.displaySymbol} at ${data.currencyFmt(data.latestPrice)}.`);
  };

  const handlePaperSell = () => {
    const currentPos = paperAcc.positions[data.displaySymbol];
    if (!currentPos || currentPos.quantity < orderQty) {
      setOrderMsg(`Insufficient position in ${data.displaySymbol} to sell ${orderQty} shares.`);
      return;
    }
    const proceed = orderQty * data.latestPrice;
    const remaining = currentPos.quantity - orderQty;
    const nextPositions = { ...paperAcc.positions };
    if (remaining === 0) delete nextPositions[data.displaySymbol];
    else nextPositions[data.displaySymbol] = { ...currentPos, quantity: remaining };

    const nextAcc = {
      ...paperAcc,
      cash: paperAcc.cash + proceed,
      positions: nextPositions,
      history: [
        {
          id: `tx-${Date.now()}`,
          date: new Date().toISOString().split('T')[0],
          type: 'SELL' as const,
          symbol: data.displaySymbol,
          shares: orderQty,
          price: data.latestPrice,
          total: proceed,
        },
        ...paperAcc.history,
      ],
    };

    setPaperAcc(nextAcc);
    storage.savePaperAccount(nextAcc);
    setOrderMsg(`Successfully sold ${orderQty} shares of ${data.displaySymbol} at ${data.currencyFmt(data.latestPrice)}.`);
  };

  const handleResetPaper = () => {
    const fresh = {
      cash: 1000000,
      initialCash: 1000000,
      positions: {},
      history: [],
    };
    setPaperAcc(fresh);
    storage.savePaperAccount(fresh);
    setOrderMsg('Virtual paper account balance reset to ₹10,00,000.');
  };

  const activeMeta = STRATEGY_META.find((s) => s.id === strategyType)!;

  return (
    <div className="space-y-6">
      <div className="flex space-x-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          onClick={() => setTab('Backtester')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            tab === 'Backtester'
              ? 'bg-blue-600 text-white shadow-md'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Quantitative Backtester
        </button>
        <button
          onClick={() => setTab('PaperTrading')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            tab === 'PaperTrading'
              ? 'bg-blue-600 text-white shadow-md'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Paper Trading Simulator
        </button>
      </div>

      {tab === 'Backtester' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Strategy Configuration ({data.displaySymbol})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeMeta.hint} · Realistic fills after brokerage, STT &amp; slippage
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {STRATEGY_META.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStrategyType(s.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      strategyType === s.id
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div>
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                  Starting Capital
                </label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={initialCapital}
                  onChange={(e) => setInitialCapital(Math.max(1000, Number(e.target.value) || 100000))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                />
              </div>

              {strategyType === 'SMA' && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Fast SMA Period</label>
                    <input
                      type="number"
                      min={2}
                      value={fastPeriod}
                      onChange={(e) => setFastPeriod(Math.max(2, Number(e.target.value) || 20))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Slow SMA Period</label>
                    <input
                      type="number"
                      min={5}
                      value={slowPeriod}
                      onChange={(e) => setSlowPeriod(Math.max(5, Number(e.target.value) || 50))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                </>
              )}

              {strategyType === 'RSI' && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Buy Below (RSI)</label>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={rsiOversold}
                      onChange={(e) => setRsiOversold(Number(e.target.value) || 30)}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Sell Above (RSI)</label>
                    <input
                      type="number"
                      min={40}
                      max={95}
                      value={rsiOverbought}
                      onChange={(e) => setRsiOverbought(Number(e.target.value) || 70)}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                </>
              )}

              {strategyType === 'MACD' && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Fast EMA</label>
                    <input
                      type="number"
                      min={2}
                      value={macdFast}
                      onChange={(e) => setMacdFast(Math.max(2, Number(e.target.value) || 12))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Slow EMA</label>
                    <input
                      type="number"
                      min={5}
                      value={macdSlow}
                      onChange={(e) => setMacdSlow(Math.max(5, Number(e.target.value) || 26))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Signal Period</label>
                    <input
                      type="number"
                      min={2}
                      value={macdSignal}
                      onChange={(e) => setMacdSignal(Math.max(2, Number(e.target.value) || 9))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                </>
              )}

              {strategyType === 'BB' && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Band Period (SMA)</label>
                    <input
                      type="number"
                      min={5}
                      value={bbPeriod}
                      onChange={(e) => setBbPeriod(Math.max(5, Number(e.target.value) || 20))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Std Deviation (σ)</label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.1}
                      value={bbStdDev}
                      onChange={(e) => setBbStdDev(Math.max(0.5, Number(e.target.value) || 2))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                </>
              )}

              {strategyType === 'SUPERTREND' && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">ATR Period</label>
                    <input
                      type="number"
                      min={3}
                      value={stAtrPeriod}
                      onChange={(e) => setStAtrPeriod(Math.max(3, Number(e.target.value) || 10))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Multiplier</label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={stMultiplier}
                      onChange={(e) => setStMultiplier(Math.max(0.5, Number(e.target.value) || 3))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Realistic Execution Costs (Brokerage, STT &amp; Slippage)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(BACKTEST_COST_PRESETS) as Array<Exclude<BacktestCostPresetId, 'custom'>>).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyCostPreset(key)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        costPreset === key
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                      title={BACKTEST_COST_PRESETS[key].description}
                    >
                      {BACKTEST_COST_PRESETS[key].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                    Brokerage (% / side)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={costs.brokeragePct}
                    onChange={(e) => updateCostField('brokeragePct', Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                    Flat Fee / Order
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    value={costs.flatPerOrder}
                    onChange={(e) => updateCostField('flatPerOrder', Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                    STT / Regulatory (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={costs.sttPct}
                    onChange={(e) => updateCostField('sttPct', Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                    Slippage (% / fill)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={costs.slippagePct}
                    onChange={(e) => updateCostField('slippagePct', Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                    Exchange + Stamp (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.005}
                    value={costs.exchangeAndStampPct}
                    onChange={(e) => updateCostField('exchangeAndStampPct', Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block font-semibold">Net Return (After Costs)</span>
              <span className={`text-xl font-black font-mono tabular-nums ${backtestResult.totalReturnPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                {backtestResult.totalReturnPct >= 0 ? '+' : ''}{backtestResult.totalReturnPct}%
              </span>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block font-semibold">Gross Return (Ideal)</span>
              <span className={`text-xl font-black font-mono tabular-nums ${backtestResult.grossTotalReturnPct >= 0 ? 'text-blue-600 dark:text-blue-400' : 'text-rose-500'}`}>
                {backtestResult.grossTotalReturnPct >= 0 ? '+' : ''}{backtestResult.grossTotalReturnPct}%
              </span>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block font-semibold">Buy &amp; Hold Return</span>
              <span className={`text-xl font-black font-mono tabular-nums ${backtestResult.buyHoldReturnPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                {backtestResult.buyHoldReturnPct >= 0 ? '+' : ''}{backtestResult.buyHoldReturnPct}%
              </span>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block font-semibold">Cost &amp; Slippage Drag</span>
              <span className="text-xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400">
                -{data.currencyFmt(backtestResult.totalCostsPaid)}
              </span>
              <span className="text-[10px] text-slate-400 block font-mono">
                -{backtestResult.costDragPct}% impact
              </span>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block font-semibold">Max Drawdown</span>
              <span className="text-xl font-black font-mono tabular-nums text-rose-500">-{backtestResult.maxDrawdownPct}%</span>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[11px] text-slate-500 block font-semibold">Trades / Win Rate</span>
              <span className="text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                {backtestResult.numTrades} <span className="text-sm text-cyan-600 dark:text-cyan-400">({backtestResult.winRatePct}%)</span>
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Net vs Gross Strategy Equity vs Buy &amp; Hold
              </h4>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Final Net Equity: <b className="text-slate-900 dark:text-white">{data.currencyFmt(backtestResult.finalEquity)}</b>
              </span>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={backtestResult.equityCurve}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#334155' : '#e2e8f0'} />
                  <XAxis dataKey="date" stroke={isDark ? '#94a3b8' : '#64748b'} tick={{ fontSize: 10 }} />
                  <YAxis domain={['auto', 'auto']} stroke={isDark ? '#94a3b8' : '#64748b'} tick={{ fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#0f172a' : '#ffffff',
                      borderColor: isDark ? '#334155' : '#cbd5e1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  <Line type="monotone" dataKey="equity" stroke="#2563eb" name="Net Equity (After Costs)" strokeWidth={2.5} dot={false} />
                  <Line type="monotone" dataKey="grossEquity" stroke="#10b981" name="Gross Equity (Ideal)" strokeWidth={1.6} strokeDasharray="3 3" dot={false} />
                  <Line type="monotone" dataKey="buyHold" stroke="#94a3b8" name="Buy & Hold" strokeWidth={1.5} strokeDasharray="5 5" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-x-auto space-y-3">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Trade Execution Log</h4>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-2 px-3">Entry Date</th>
                  <th className="py-2 px-3">Exit Date</th>
                  <th className="py-2 px-3">Entry Fill</th>
                  <th className="py-2 px-3">Exit Fill</th>
                  <th className="py-2 px-3 text-right">Fees &amp; Slippage</th>
                  <th className="py-2 px-3 text-right">Gross %</th>
                  <th className="py-2 px-3 text-right">Net Return %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {backtestResult.trades.map((t, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-sans font-semibold">{t.entryDate}</td>
                    <td className="py-2 px-3 font-sans font-semibold">{t.exitDate}</td>
                    <td className="py-2 px-3">{t.entryPrice}</td>
                    <td className="py-2 px-3">{t.exitPrice}</td>
                    <td className="py-2 px-3 text-right text-amber-600 dark:text-amber-400">
                      {data.currencyFmt(t.feesPaid ?? 0)}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                      {(t.grossReturnPct ?? t.returnPct) >= 0 ? '+' : ''}{t.grossReturnPct ?? t.returnPct}%
                    </td>
                    <td className={`py-2 px-3 text-right font-bold ${t.returnPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {t.returnPct >= 0 ? '+' : ''}{t.returnPct}%
                    </td>
                  </tr>
                ))}
                {backtestResult.trades.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center font-sans text-slate-400">
                      No trades triggered under current parameters and loaded price history.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'PaperTrading' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-xs text-slate-500 block font-semibold">Virtual Cash Available</span>
              <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                ₹{paperAcc.cash.toLocaleString()}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-xs text-slate-500 block font-semibold">Current Stock Selected</span>
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                {data.displaySymbol} ({data.currencyFmt(data.latestPrice)})
              </span>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 block font-semibold">Holdings in {data.displaySymbol}</span>
                <span className="text-2xl font-black text-slate-900 dark:text-white">
                  {paperAcc.positions[data.displaySymbol]?.quantity || 0} shares
                </span>
              </div>
              <button
                onClick={handleResetPaper}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
                title="Reset virtual balance"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {orderMsg && (
            <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-300">
              {orderMsg}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Place Virtual Market Order</h3>
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div className="w-full sm:w-48">
                <label className="text-[11px] font-semibold text-slate-500 block mb-1">Number of Shares</label>
                <input
                  type="number"
                  min="1"
                  value={orderQty}
                  onChange={(e) => setOrderQty(Math.max(1, Number(e.target.value)))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs font-bold"
                />
              </div>

              <div className="w-full sm:w-48">
                <label className="text-[11px] font-semibold text-slate-500 block mb-1">Estimated Total</label>
                <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold">
                  {data.currencyFmt(orderQty * data.latestPrice)}
                </div>
              </div>

              <div className="flex gap-2 w-full sm:w-auto pt-4 sm:pt-0">
                <button
                  onClick={handlePaperBuy}
                  className="flex-1 sm:flex-initial px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition-all active:scale-[0.98]"
                >
                  BUY (Market)
                </button>
                <button
                  onClick={handlePaperSell}
                  className="flex-1 sm:flex-initial px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md transition-all active:scale-[0.98]"
                >
                  SELL (Market)
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-x-auto space-y-3">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Paper Trading Transactions History</h4>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Symbol</th>
                  <th className="py-2 px-3">Shares</th>
                  <th className="py-2 px-3">Executed Price</th>
                  <th className="py-2 px-3 text-right">Total (₹/$)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paperAcc.history.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3">{tx.date}</td>
                    <td className="py-2 px-3 font-bold">
                      <span className={tx.type === 'BUY' ? 'text-emerald-500' : 'text-rose-500'}>
                        {tx.type}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-bold">{tx.symbol}</td>
                    <td className="py-2 px-3">{tx.shares}</td>
                    <td className="py-2 px-3">₹/{tx.price.toLocaleString()}</td>
                    <td className="py-2 px-3 text-right font-mono font-bold">₹/{tx.total.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default StrategyLabPage;
