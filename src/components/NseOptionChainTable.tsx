import React, { useState, useMemo, useEffect } from 'react';
import { OptionChainRow } from '../utils/greeks';
import { ChartTab, OverviewTab, CompositionTab, ChainSummary } from './option/OptionTabs';
import { WatchlistPanel, PositionsPanel, OrdersPanel, DepthPanel } from './option/OptionDrawers';
import {
  QuickOptionOrderModal,
  EditOptionRiskModal,
  StrikeRiskProgressBar,
  OptionPaperTradingTab,
  QuickOptionTicketTarget,
} from './option/OptionPaperTradePanel';
import {
  OptionPredictionBanner,
  OptionPredictionTab,
} from './option/OptionPredictionPanel';
import { computeOptionChainPrediction } from '../utils/optionChainPredictor';
import { OptionStrategyBuilder } from './option/OptionStrategyBuilder';
import {
  OptionTradeChartModal,
  OptionTradeChartTarget,
  tradeTargetFromOrder,
  tradeTargetFromPosition,
} from './option/OptionTradeChart';
import {
  placeOrders,
  getOrders,
  subscribeOrders,
  computeOptionPaperMetrics,
  checkOptionRiskTrigger,
  optionContractKey,
  recordOptionTicks,
  PaperOrder,
  PaperPosition,
} from '../utils/paperTrades';
import {
  Search,
  ChevronDown,
  Layers,
  Plus,
  Check,
  Maximize2,
  Minimize2,
  TrendingUp,
  TrendingDown,
  Bookmark,
  Briefcase,
  ShoppingCart,
  Activity,
  MoreHorizontal,
  X,
  SlidersHorizontal,
  Zap,
  Info,
  Wallet,
  CheckCircle2,
  LineChart,
} from 'lucide-react';

export interface NseOptionChainTableProps {
  symbol: string;
  exchange?: string;
  spotPrice: number;
  dayChange: number;
  dayChangePerc: number;
  chain: OptionChainRow[];
  atmStrike: number;
  expiries?: string[];
  currentExpiry?: string;
  onSelectExpiry?: (exp: string) => void;
  onSelectSymbol?: (sym: string) => void;
  availableSymbols?: Array<{ symbol: string; name: string }>;
  isLiveFeed?: boolean;
  lotSize?: number;
  pcr?: number;
  maxPain?: number;
  summary?: ChainSummary;
  strikes?: number;
  onChangeStrikes?: (n: number) => void;
  extraQuotes?: Record<string, OptionChainRow>;
}

export function formatExpiry(exp: string): string {
  if (!exp) return '—';
  const d = /^\d{4}-\d{2}-\d{2}/.test(exp) ? new Date(`${exp.slice(0, 10)}T00:00:00`) : new Date(exp);
  if (isNaN(d.getTime())) return exp;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

const fmtPrice = (v: number) => (v > 0 ? `₹${v.toFixed(2)}` : '—');
const fmtPct = (v?: number) => (typeof v === 'number' && v !== 0 ? `(${v > 0 ? '+' : ''}${v.toFixed(2)}%)` : '');

export function formatIndianOI(val: number): string {
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e7) {
    return `${(val / 1e7).toFixed(2)} Cr`;
  }
  if (abs >= 1e5) {
    return `${(val / 1e5).toFixed(2)} L`;
  }
  if (abs >= 1e3) {
    return `${(val / 1e3).toFixed(1)}K`;
  }
  return val.toLocaleString('en-IN');
}

export function formatIndianVolume(val: number): string {
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e7) {
    return `${(val / 1e7).toFixed(2)}Cr`;
  }
  if (abs >= 1e5) {
    return `${(val / 1e5).toFixed(2)}L`;
  }
  if (abs >= 1e3) {
    return `${(val / 1e3).toFixed(1)}K`;
  }
  return val.toLocaleString('en-IN');
}

export function formatIndianChangeOI(val: number, pct?: number, hasOiChange?: boolean): string {
  if (hasOiChange === false) return '—';
  if (val === 0 && (!pct || pct === 0)) return '0 (0.00%)';
  const sign = val > 0 ? '+' : '';
  const pctSign = pct !== undefined && pct > 0 ? '+' : '';
  const pctStr = pct !== undefined ? ` (${pctSign}${pct.toFixed(2)}%)` : '';
  const abs = Math.abs(val);

  if (abs >= 1e7) {
    return `${sign}${(val / 1e7).toFixed(2)} Cr${pctStr}`;
  }
  if (abs >= 1e5) {
    return `${sign}${val.toLocaleString('en-IN')}${pctStr}`;
  }
  if (abs >= 1e3) {
    return `${sign}${(val / 1e3).toFixed(1)}K${pctStr}`;
  }
  return `${sign}${val.toLocaleString('en-IN')}${pctStr}`;
}

const RAIL = [
  { id: 'watchlist', label: 'Watchlist', icon: Bookmark },
  { id: 'positions', label: 'Positions', icon: Briefcase },
  { id: 'orders', label: 'Orders', icon: ShoppingCart },
  { id: 'depth', label: 'Depth', icon: Activity },
] as const;

interface StrategyLeg {
  id: string;
  strike: number;
  type: 'CE' | 'PE';
  action: 'BUY' | 'SELL';
  price: number;
  qty: number;
}

export const NseOptionChainTable: React.FC<NseOptionChainTableProps> = ({
  symbol = 'NIFTY',
  exchange = 'NSE',
  spotPrice,
  dayChange = 0,
  dayChangePerc = 0,
  chain = [],
  atmStrike,
  expiries = [],
  currentExpiry = '',
  onSelectExpiry,
  onSelectSymbol,
  availableSymbols = [
    { symbol: 'NIFTY', name: 'NIFTY 50' },
    { symbol: 'BANKNIFTY', name: 'BANK NIFTY' },
    { symbol: 'FINNIFTY', name: 'FIN NIFTY' },
    { symbol: 'RELIANCE', name: 'Reliance Industries' },
    { symbol: 'TCS', name: 'Tata Consultancy' },
    { symbol: 'INFY', name: 'Infosys' },
  ],
  isLiveFeed = true,
  lotSize = 25,
  pcr,
  maxPain,
  summary,
  strikes = 10,
  onChangeStrikes,
  extraQuotes,
}) => {
  const [activeTab, setActiveTab] = useState<'Chart' | 'Overview' | 'Option Chain' | 'Strategy Builder' | 'Predict & Trade' | 'Paper Trading' | 'Stock Composition'>('Option Chain');
  const [predictBannerCollapsed, setPredictBannerCollapsed] = useState<boolean>(false);
  const [basketMode, setBasketMode] = useState<boolean>(false);
  const [paperTradeMode, setPaperTradeMode] = useState<boolean>(true);
  const [quickTicket, setQuickTicket] = useState<QuickOptionTicketTarget | null>(null);
  const [editingRiskPos, setEditingRiskPos] = useState<PaperPosition | null>(null);
  const [paperNotice, setPaperNotice] = useState<string | null>(null);
  const [paperOrders, setPaperOrders] = useState<PaperOrder[]>(() => getOrders());
  const [searchQuery, setSearchQuery] = useState<string>('');
  const selectedExpiry = currentExpiry;
  const [isExpiryDropdownOpen, setIsExpiryDropdownOpen] = useState<boolean>(false);
  const [isSymbolDropdownOpen, setIsSymbolDropdownOpen] = useState<boolean>(false);
  const [viewGreeks, setViewGreeks] = useState<boolean>(false);
  const [activeRightDrawer, setActiveRightDrawer] = useState<'none' | 'watchlist' | 'positions' | 'orders' | 'depth'>('none');
  const [isStrategyModalOpen, setIsStrategyModalOpen] = useState<boolean>(false);
  const [selectedLegs, setSelectedLegs] = useState<StrategyLeg[]>([]);
  const [depthTarget, setDepthTarget] = useState<{ strike: number; side: 'CE' | 'PE' } | null>(null);
  const [selectedTradeChart, setSelectedTradeChart] = useState<OptionTradeChartTarget | null>(null);
  const [modalTradeChart, setModalTradeChart] = useState<OptionTradeChartTarget | null>(null);

  useEffect(() => subscribeOrders(() => setPaperOrders(getOrders())), []);

  const findStrikeRow = (strike: number) =>
    chain.find((r) => r.strike === strike) ?? extraQuotes?.[String(strike)];

  const paperMetrics = useMemo(
    () =>
      computeOptionPaperMetrics(paperOrders, (p) => {
        if (p.underlying !== symbol) return null;
        if (selectedExpiry && p.expiry && p.expiry !== selectedExpiry) return null;
        const row = findStrikeRow(p.strike);
        if (!row) return null;
        const px = p.type === 'CE' ? row.callLTP : row.putLTP;
        return px > 0 ? px : null;
      }),
    [paperOrders, symbol, selectedExpiry, chain, extraQuotes]
  );

  const openPosByStrikeSide = useMemo(() => {
    const m = new Map<string, PaperPosition>();
    for (const p of paperMetrics.openPositions) {
      if (p.underlying !== symbol) continue;
      if (selectedExpiry && p.expiry && p.expiry !== selectedExpiry) continue;
      m.set(`${p.strike}|${p.type}`, p);
    }
    return m;
  }, [paperMetrics.openPositions, symbol, selectedExpiry]);

  useEffect(() => {
    if (chain.length === 0 || paperMetrics.openPositions.length === 0) return;
    const toClose: Array<{
      pos: PaperPosition;
      ltp: number;
      reason: 'SL' | 'TARGET';
    }> = [];

    for (const pos of paperMetrics.openPositions) {
      if (pos.underlying !== symbol) continue;
      if (selectedExpiry && pos.expiry && pos.expiry !== selectedExpiry) continue;
      if (!pos.stopLoss && !pos.target) continue;
      const row = findStrikeRow(pos.strike);
      if (!row) continue;
      const ltp = pos.type === 'CE' ? row.callLTP : row.putLTP;
      if (!(ltp > 0)) continue;
      const hit = checkOptionRiskTrigger(pos, ltp);
      if (hit) {
        toClose.push({ pos, ltp, reason: hit });
      }
    }

    if (toClose.length > 0) {
      placeOrders(
        toClose.map(({ pos, ltp, reason }) => ({
          underlying: pos.underlying,
          expiry: pos.expiry,
          strike: pos.strike,
          type: pos.type,
          action: pos.qty > 0 ? 'SELL' : 'BUY',
          qty: Math.abs(pos.qty),
          price: ltp,
          exitReason: reason,
        }))
      );
      const first = toClose[0];
      setPaperNotice(
        `${first.reason === 'TARGET' ? 'Target hit' : 'Stop Loss triggered'}: Auto squared-off ${first.pos.underlying} ${first.pos.strike} ${first.pos.type} @ ₹${first.ltp.toFixed(2)}${toClose.length > 1 ? ` (+${toClose.length - 1} more)` : ''}`
      );
    }
  }, [chain, extraQuotes, paperMetrics.openPositions, symbol, selectedExpiry]);

  useEffect(() => {
    if (chain.length === 0) return;
    const keysToTrack = new Set<string>();
    paperMetrics.openPositions.forEach((p) => {
      if (p.underlying === symbol && (!selectedExpiry || !p.expiry || p.expiry === selectedExpiry)) {
        keysToTrack.add(`${p.strike}|${p.type}|${p.expiry}`);
      }
    });
    if (modalTradeChart && modalTradeChart.underlying === symbol) {
      keysToTrack.add(`${modalTradeChart.strike}|${modalTradeChart.type}|${modalTradeChart.expiry}`);
    }
    if (selectedTradeChart && selectedTradeChart.underlying === symbol) {
      keysToTrack.add(`${selectedTradeChart.strike}|${selectedTradeChart.type}|${selectedTradeChart.expiry}`);
    }
    if (keysToTrack.size === 0) return;

    const ticks: Array<{ key: string; ltp: number; spot?: number }> = [];
    keysToTrack.forEach((entry) => {
      const [strikeStr, side, exp] = entry.split('|');
      const strikeNum = Number(strikeStr);
      const row = findStrikeRow(strikeNum);
      if (!row) return;
      const px = side === 'CE' ? row.callLTP : row.putLTP;
      if (px > 0) {
        ticks.push({
          key: optionContractKey(symbol, exp, strikeNum, side as 'CE' | 'PE'),
          ltp: px,
          spot: spotPrice > 0 ? spotPrice : undefined,
        });
      }
    });
    if (ticks.length > 0) {
      recordOptionTicks(ticks);
    }
  }, [chain, extraQuotes, spotPrice, symbol, selectedExpiry, paperMetrics.openPositions, modalTradeChart, selectedTradeChart]);

  const openPositionChart = (pos: PaperPosition) => {
    const target = tradeTargetFromPosition(pos, paperOrders);
    setSelectedTradeChart(target);
    setModalTradeChart(target);
  };

  const openOrderChart = (order: PaperOrder) => {
    const target = tradeTargetFromOrder(order, paperMetrics.openPositions, paperOrders);
    setSelectedTradeChart(target);
    setModalTradeChart(target);
  };

  const handleOptionOrderPlaced = (
    msg: string,
    placedOrder?: PaperOrder,
    openChart?: boolean
  ) => {
    setPaperNotice(msg);
    if (placedOrder) {
      const latestOrders = getOrders();
      const latestMetrics = computeOptionPaperMetrics(latestOrders, (p) => {
        if (p.underlying !== symbol) return null;
        if (selectedExpiry && p.expiry && p.expiry !== selectedExpiry) return null;
        const row = chain.find((r) => r.strike === p.strike);
        if (!row) return null;
        const px = p.type === 'CE' ? row.callLTP : row.putLTP;
        return px > 0 ? px : null;
      });
      const target = tradeTargetFromOrder(
        placedOrder,
        latestMetrics.openPositions,
        latestOrders
      );
      setSelectedTradeChart(target);
      if (openChart) {
        setModalTradeChart(target);
      }
    }
  };

  const squareOffFromChart = (pos: PaperPosition) => {
    const row =
      pos.underlying === symbol && (!selectedExpiry || !pos.expiry || pos.expiry === selectedExpiry)
        ? findStrikeRow(pos.strike)
        : undefined;
    const livePx = row ? (pos.type === 'CE' ? row.callLTP : row.putLTP) : 0;
    const exitPrice = livePx > 0 ? livePx : pos.avg;
    const created = placeOrders([
      {
        underlying: pos.underlying,
        expiry: pos.expiry,
        strike: pos.strike,
        type: pos.type,
        action: pos.qty > 0 ? 'SELL' : 'BUY',
        qty: Math.abs(pos.qty),
        price: exitPrice,
        exitReason: 'MANUAL',
        spotAtEntry: spotPrice > 0 ? spotPrice : undefined,
      },
    ]);
    setPaperNotice(
      `Squared off ${pos.underlying} ${pos.strike} ${pos.type} (${Math.abs(pos.qty)} qty) @ ₹${exitPrice.toFixed(2)}`
    );
    if (created[0]) {
      const updatedOrders = getOrders();
      const closedTarget = tradeTargetFromOrder(created[0], [], updatedOrders);
      setSelectedTradeChart(closedTarget);
      if (modalTradeChart?.id === pos.key) {
        setModalTradeChart(closedTarget);
      }
    }
  };

  const openPaperCount = paperMetrics.openPositions.length;

  const chainSummary: ChainSummary = summary ?? {
    pcr: pcr ?? 0, maxPain: maxPain ?? 0,
    totalCallOI: chain.reduce((a, r) => a + r.callOI, 0), totalPutOI: chain.reduce((a, r) => a + r.putOI, 0),
    totalCallChangeOI: chain.reduce((a, r) => a + r.callChangeOI, 0), totalPutChangeOI: chain.reduce((a, r) => a + r.putChangeOI, 0),
  };

  const prediction = useMemo(
    () =>
      computeOptionChainPrediction({
        symbol,
        spotPrice,
        dayChange,
        dayChangePerc,
        chain,
        atmStrike,
        lotSize,
        pcr,
        maxPain,
        summary: chainSummary,
      }),
    [symbol, spotPrice, dayChange, dayChangePerc, chain, atmStrike, lotSize, pcr, maxPain, chainSummary]
  );
  const openDepth = (strike: number, side: 'CE' | 'PE') => {
    setDepthTarget({ strike, side });
    setActiveRightDrawer('depth');
  };

  const filteredChain = useMemo(() => {
    if (!searchQuery.trim()) return chain;
    const queryNum = parseInt(searchQuery.trim().replace(/,/g, ''), 10);
    if (!isNaN(queryNum)) {
      return chain.filter((row) => Math.abs(row.strike - queryNum) <= 400 || row.strike.toString().includes(searchQuery.trim()));
    }
    return chain;
  }, [chain, searchQuery]);

  const spotIndex = useMemo(() => {
    for (let i = 0; i < filteredChain.length; i++) {
      if (filteredChain[i].strike >= spotPrice) {
        return i;
      }
    }
    return -1;
  }, [filteredChain, spotPrice]);

  const handleExpiryChange = (exp: string) => {
    setIsExpiryDropdownOpen(false);
    if (onSelectExpiry) onSelectExpiry(exp);
  };

  const handleSymbolChange = (sym: string) => {
    setIsSymbolDropdownOpen(false);
    if (onSelectSymbol) onSelectSymbol(sym);
  };

  const toggleLeg = (strike: number, type: 'CE' | 'PE', action: 'BUY' | 'SELL', price: number) => {
    const id = `${strike}_${type}_${action}`;
    const exists = selectedLegs.find((leg) => leg.id === id);
    if (exists) {
      setSelectedLegs(selectedLegs.filter((leg) => leg.id !== id));
    } else {
      setSelectedLegs([...selectedLegs, { id, strike, type, action, price, qty: lotSize }]);
    }
  };

  const isLegSelected = (strike: number, type: 'CE' | 'PE', action: 'BUY' | 'SELL') => {
    return selectedLegs.some((leg) => leg.strike === strike && leg.type === type && leg.action === action);
  };

  const isPositiveChange = dayChange >= 0;

  return (
    <div className="bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col font-sans">
      <div className="border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 flex flex-wrap items-center justify-between bg-white dark:bg-slate-900 text-xs select-none">
        <div className="flex items-center space-x-4 sm:space-x-6 overflow-x-auto max-w-full">
          {(['Chart', 'Overview', 'Option Chain', 'Strategy Builder', 'Predict & Trade', 'Paper Trading', 'Stock Composition'] as const).map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`py-3 font-semibold transition-colors relative whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400 font-bold'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span>{tab}</span>
                {tab === 'Predict & Trade' && prediction && (
                  <span
                    className={`text-[10px] font-bold font-mono ${
                      prediction.bias === 'BULLISH'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : prediction.bias === 'BEARISH'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {prediction.bias === 'BULLISH' ? '▲' : prediction.bias === 'BEARISH' ? '▼' : '●'}
                  </span>
                )}
                {tab === 'Paper Trading' && openPaperCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-blue-600 text-white text-[10px] font-bold font-mono tabular-nums">
                    {openPaperCount}
                  </span>
                )}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-t" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 py-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              const next = !paperTradeMode;
              setPaperTradeMode(next);
              if (next) setBasketMode(false);
            }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors flex items-center gap-1.5 cursor-pointer ${
              paperTradeMode && !basketMode
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
            title="Show direct Buy / Sell paper trade buttons on every strike"
          >
            <Wallet className="w-3 h-3" />
            <span>Paper Trade</span>
          </button>

          <label className="flex items-center gap-2 cursor-pointer text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-white">
            <span className="flex items-center gap-1.5">
              <ShoppingCart className="w-3.5 h-3.5" />
              <span className="whitespace-nowrap">Basket mode</span>
            </span>
            <div
              onClick={() => {
                const next = !basketMode;
                setBasketMode(next);
                if (next) setPaperTradeMode(false);
              }}
              className={`w-9 h-5 rounded-full p-0.5 transition-colors relative cursor-pointer ${
                basketMode ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                  basketMode ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </div>
          </label>

          <button
            type="button"
            onClick={() => setViewGreeks(!viewGreeks)}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors flex items-center gap-1 cursor-pointer ${
              viewGreeks
                ? 'bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border-purple-300 dark:border-purple-700'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>{viewGreeks ? 'Greeks Active' : 'Show Greeks'}</span>
          </button>
        </div>
      </div>

      <div className="px-3 sm:px-4 py-2.5 bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center flex-wrap gap-2.5">
          <div className="relative">
            <button
              onClick={() => setIsSymbolDropdownOpen(!isSymbolDropdownOpen)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs hover:border-blue-400 transition-colors"
            >
              <span className="font-black text-slate-900 dark:text-white tracking-wide">{symbol}</span>
              <span className="text-[10px] font-bold px-1 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400">
                {exchange}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-0.5" />
            </button>

            {isSymbolDropdownOpen && (
              <div className="absolute top-full left-0 mt-1 w-48 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg z-30 py-1">
                {availableSymbols.map((item) => (
                  <button
                    key={item.symbol}
                    onClick={() => handleSymbolChange(item.symbol)}
                    className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors ${
                      item.symbol === symbol ? 'font-bold text-blue-600 dark:text-blue-400' : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span>{item.symbol}</span>
                    <span className="text-[10px] text-slate-400">{item.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-mono">
            <span className={`text-base font-black ${isPositiveChange ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {spotPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className={`text-[11px] font-bold flex items-center ${isPositiveChange ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {isPositiveChange ? '▲' : '▼'} {isPositiveChange ? '+' : ''}{dayChange.toFixed(2)} ({isPositiveChange ? '+' : ''}{dayChangePerc.toFixed(2)}%)
            </span>
          </div>

          <div className="relative sm:ml-2">
            <button
              onClick={() => expiries.length > 0 && setIsExpiryDropdownOpen(!isExpiryDropdownOpen)}
              className="flex items-center gap-2 px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs hover:border-blue-400 text-slate-800 dark:text-slate-200 font-semibold"
            >
              <span>{formatExpiry(selectedExpiry)}</span>
              {(() => {
                const idx = expiries.indexOf(selectedExpiry);
                const ed = new Date(/^\d{4}-/.test(selectedExpiry) ? selectedExpiry.slice(0, 10) : selectedExpiry);
                const isWeekly =
                  idx >= 0 &&
                  !isNaN(ed.getTime()) &&
                  expiries.some((o, j) => {
                    if (j <= idx) return false;
                    const od = new Date(/^\d{4}-/.test(o) ? o.slice(0, 10) : o);
                    return od.getMonth() === ed.getMonth() && od.getFullYear() === ed.getFullYear();
                  });
                return (
                  <span
                    className={`text-[9px] font-black px-1 rounded border ${
                      isWeekly
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    }`}
                  >
                    {isWeekly ? 'W' : 'M'}
                  </span>
                );
              })()}
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {isExpiryDropdownOpen && expiries.length > 0 && (
              <div className="absolute top-full left-0 mt-1 w-48 max-h-64 overflow-y-auto bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg z-30 py-1">
                {expiries.map((exp, idx) => {
                  const ed = new Date(/^\d{4}-/.test(exp) ? exp.slice(0, 10) : exp);
                  const isWeekly = expiries.some((o, j) => {
                    if (j <= idx) return false;
                    const od = new Date(/^\d{4}-/.test(o) ? o.slice(0, 10) : o);
                    return od.getMonth() === ed.getMonth() && od.getFullYear() === ed.getFullYear();
                  });
                  return (
                    <button
                      key={exp}
                      onClick={() => handleExpiryChange(exp)}
                      className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors ${
                        exp === selectedExpiry ? 'font-bold text-blue-600 dark:text-blue-400' : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span>{formatExpiry(exp)}</span>
                      <span className={`text-[9px] font-bold px-1 rounded ${
                        isWeekly
                          ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                          : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                      }`}>
                        {isWeekly ? 'W' : 'M'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
        <label className="flex items-center gap-1 text-[11px] text-slate-500">
          <span className="hidden sm:inline">Strikes</span>
          <select
            value={strikes}
            onChange={(e) => onChangeStrikes?.(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold px-1.5 py-1"
          >
            {[5, 8, 10, 15, 20].map((n) => (
              <option key={n} value={n}>±{n}</option>
            ))}
          </select>
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search Strike"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 pr-3 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-blue-500 w-36 sm:w-44 shadow-xs"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        </div>
      </div>

      <div className="px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {typeof pcr === 'number' && <span>PCR: <b className="text-slate-800 dark:text-slate-200 font-mono">{pcr > 0 ? pcr.toFixed(2) : '—'}</b></span>}
          {typeof maxPain === 'number' && maxPain > 0 && <span>Max Pain: <b className="text-slate-800 dark:text-slate-200 font-mono">{maxPain.toLocaleString('en-IN')}</b></span>}
          <span>Lot size: <b className="text-slate-800 dark:text-slate-200 font-mono">{lotSize}</b></span>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('Paper Trading')}
          className="inline-flex items-center gap-2 text-[11px] font-mono hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
          title="Open Option Paper Trading Desk"
        >
          <span className="font-sans text-slate-500 dark:text-slate-400">Paper Cash:</span>
          <b className="text-slate-900 dark:text-white">
            ₹{Math.max(0, Math.round(paperMetrics.availableCash)).toLocaleString('en-IN')}
          </b>
          {(paperMetrics.unrealizedPnL !== 0 || paperMetrics.realizedPnL !== 0) && (
            <span
              className={`font-bold ${
                paperMetrics.unrealizedPnL + paperMetrics.realizedPnL >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              P/L {paperMetrics.unrealizedPnL + paperMetrics.realizedPnL >= 0 ? '+' : '-'}₹
              {Math.abs(Math.round(paperMetrics.unrealizedPnL + paperMetrics.realizedPnL)).toLocaleString('en-IN')}
            </span>
          )}
        </button>
      </div>

      {paperNotice && (
        <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800/80 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="truncate">{paperNotice}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {selectedTradeChart && (
              <button
                type="button"
                onClick={() => setModalTradeChart(selectedTradeChart)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
              >
                <LineChart className="w-3 h-3" />
                <span>View Trade Chart</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveTab('Paper Trading');
                setPaperNotice(null);
              }}
              className="underline font-bold cursor-pointer"
            >
              View Positions
            </button>
            <button
              type="button"
              onClick={() => setPaperNotice(null)}
              className="hover:opacity-75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="md:hidden flex items-center justify-around border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 py-1.5">
        {RAIL.map((r) => (
          <button key={r.id} onClick={() => setActiveRightDrawer(activeRightDrawer === r.id ? 'none' : r.id)}
            className={`flex flex-col items-center gap-0.5 text-[10px] ${activeRightDrawer === r.id ? 'text-blue-600 dark:text-blue-400 font-bold' : 'text-slate-500'}`}>
            <r.icon className="w-4 h-4" /><span>{r.label}</span>
          </button>
        ))}
      </div>

      <div className={`flex-1 flex overflow-hidden relative ${activeRightDrawer !== 'none' ? 'min-h-[460px]' : ''}`}>
        <div className="flex-1 min-w-0 overflow-x-auto">
          {activeTab === 'Chart' && (
            <ChartTab
              symbol={symbol}
              spotPrice={spotPrice}
              chain={chain}
              atmStrike={atmStrike}
              expiry={selectedExpiry}
              lotSize={lotSize}
              openPositions={paperMetrics.openPositions}
              orders={paperOrders}
              selectedTrade={selectedTradeChart}
              onSelectTrade={setSelectedTradeChart}
              onEditRisk={setEditingRiskPos}
              onSquareOff={squareOffFromChart}
            />
          )}
          {activeTab === 'Overview' && (
            <OverviewTab symbol={symbol} spotPrice={spotPrice} dayChange={dayChange} dayChangePerc={dayChangePerc} chain={chain}
              atmStrike={atmStrike} summary={chainSummary} expiry={formatExpiry(selectedExpiry)} lotSize={lotSize} isLiveFeed={isLiveFeed} />
          )}
          {activeTab === 'Predict & Trade' && (
            <OptionPredictionTab
              prediction={prediction}
              symbol={symbol}
              expiry={selectedExpiry}
              expiryLabel={formatExpiry(selectedExpiry)}
              lotSize={lotSize}
              availableCash={paperMetrics.availableCash}
              openPositions={paperMetrics.openPositions}
              onOpenTicket={setQuickTicket}
              onOrderPlaced={handleOptionOrderPlaced}
              onGoToPaperTrading={() => setActiveTab('Paper Trading')}
            />
          )}
          {activeTab === 'Paper Trading' && (
            <OptionPaperTradingTab
              symbol={symbol}
              expiry={selectedExpiry}
              spotPrice={spotPrice}
              chain={chain}
              extraQuotes={extraQuotes}
              lotSize={lotSize}
              initialTrade={selectedTradeChart}
              onGoToChain={() => setActiveTab('Option Chain')}
            />
          )}
          {activeTab === 'Stock Composition' && <CompositionTab symbol={symbol} />}
          {activeTab === 'Strategy Builder' && (
            <OptionStrategyBuilder
              symbol={symbol}
              spotPrice={spotPrice}
              chain={chain}
              expiry={selectedExpiry}
              lotSize={lotSize}
              onOrdersPlaced={(msg) => setPaperNotice(msg)}
            />
          )}
          {activeTab === 'Option Chain' && (
          <>
          <OptionPredictionBanner
            prediction={prediction}
            lotSize={lotSize}
            isCollapsed={predictBannerCollapsed}
            onToggleCollapse={() => setPredictBannerCollapsed((prev) => !prev)}
            onOpenTicket={setQuickTicket}
            onOpenFullPrediction={() => setActiveTab('Predict & Trade')}
          />
          <table className="w-full text-[11px] sm:text-xs border-collapse [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
            <thead className="sticky top-0 z-20 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shadow-xs">
              <tr className="hidden md:table-row border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase tracking-wider">
                <th
                  colSpan={viewGreeks ? 7 : 4}
                  className="py-2.5 text-center text-slate-700 dark:text-slate-300 border-r border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60"
                >
                  CALL
                </th>
                <th
                  className="py-2.5 text-center text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800 font-black min-w-[90px]"
                >
                  STRIKE
                </th>
                <th
                  colSpan={viewGreeks ? 7 : 4}
                  className="py-2.5 text-center text-slate-700 dark:text-slate-300 border-l border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60"
                >
                  PUT
                </th>
              </tr>

              <tr className="text-[10px] text-slate-500 font-bold uppercase tracking-tight bg-slate-50/40 dark:bg-slate-900/40">
                <th className="hidden md:table-cell py-2 px-2.5 text-right font-medium">Volume</th>
                <th className="hidden md:table-cell py-2 px-2.5 text-right font-medium">OI Change (Change%)</th>
                {viewGreeks && (
                  <>
                    <th className="py-2 px-1 text-center font-medium">IV%</th>
                    <th className="py-2 px-1 text-center font-medium">Delta</th>
                    <th className="py-2 px-1 text-center font-medium">Theta</th>
                  </>
                )}
                <th className="py-2 px-2.5 text-right font-medium text-rose-600 dark:text-rose-400">OI</th>
                <th className="py-2 px-3 text-right font-bold text-slate-800 dark:text-slate-200 border-r border-slate-200 dark:border-slate-800">
                  <span className="md:hidden">CE </span>LTP<span className="hidden md:inline"> (LTP Change%)</span>
                </th>

                <th className="py-2 px-3 text-center font-black bg-slate-100/80 dark:bg-slate-800 text-slate-900 dark:text-white">
                  Strike
                </th>

                <th className="py-2 px-3 text-left font-bold text-slate-800 dark:text-slate-200 border-l border-slate-200 dark:border-slate-800">
                  <span className="md:hidden">PE </span>LTP<span className="hidden md:inline"> (LTP Change%)</span>
                </th>
                <th className="py-2 px-2.5 text-left font-medium text-teal-600 dark:text-teal-400">OI</th>
                {viewGreeks && (
                  <>
                    <th className="py-2 px-1 text-center font-medium">Theta</th>
                    <th className="py-2 px-1 text-center font-medium">Delta</th>
                    <th className="py-2 px-1 text-center font-medium">IV%</th>
                  </>
                )}
                <th className="hidden md:table-cell py-2 px-2.5 text-left font-medium">OI Change (Change%)</th>
                <th className="hidden md:table-cell py-2 px-2.5 text-left font-medium">Volume</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono text-[11px]">
              {filteredChain.map((row, idx) => {
                const isCallITM = row.strike < spotPrice;
                const isPutITM = row.strike > spotPrice;
                const isPrevRowBeforeSpot = idx > 0 && filteredChain[idx - 1].strike < spotPrice && row.strike >= spotPrice;

                const callLTPPositive = (row.callLTPChange ?? 0) >= 0;
                const callLTPFlat = (row.callLTPChange ?? 0) === 0 && !row.callLTPChangePct;
                const callLTPChangePctStr = fmtPct(row.callLTPChangePct);

                const putLTPPositive = (row.putLTPChange ?? 0) >= 0;
                const putLTPFlat = (row.putLTPChange ?? 0) === 0 && !row.putLTPChangePct;
                const putLTPChangePctStr = fmtPct(row.putLTPChangePct);

                const callBg = isCallITM
                  ? 'bg-[#fffbf0] dark:bg-amber-950/20'
                  : 'bg-white dark:bg-slate-900';

                const putBg = isPutITM
                  ? 'bg-[#fffbf0] dark:bg-amber-950/20'
                  : 'bg-white dark:bg-slate-900';

                const strikeBg = 'bg-[#f8f9fa] dark:bg-slate-800/60';
                const openCallPos = openPosByStrikeSide.get(`${row.strike}|CE`);
                const openPutPos = openPosByStrikeSide.get(`${row.strike}|PE`);

                return (
                  <React.Fragment key={row.strike}>
                    {isPrevRowBeforeSpot && (
                      <tr className="border-y-2 border-teal-500/80 bg-teal-50/40 dark:bg-teal-950/30">
                        <td colSpan={20} className="py-1 text-center text-[10px] font-sans font-bold text-teal-700 dark:text-teal-400">
                          <span className="inline-block px-2.5 py-0.5 rounded text-[11px] font-mono font-black bg-[#e0f2f1] text-[#00695c] border border-[#80cbc4] dark:bg-teal-950 dark:text-teal-300 dark:border-teal-700">
                            Spot {spotPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                          <span className="ml-2">{isPositiveChange ? '▲' : '▼'} {isPositiveChange ? '+' : ''}{dayChange.toFixed(2)} ({isPositiveChange ? '+' : ''}{dayChangePerc.toFixed(2)}%)</span>
                        </td>
                      </tr>
                    )}

                    <tr className="hover:brightness-95 transition-all">
                      <td className={`hidden md:table-cell py-2 px-2.5 text-right text-slate-700 dark:text-slate-300 font-medium ${callBg}`}>
                        {formatIndianVolume(row.callVol)}
                      </td>

                      <td className={`hidden md:table-cell py-2 px-2.5 text-right font-medium ${
                        row.callChangeOI >= 0 ? 'text-slate-700 dark:text-slate-300' : 'text-slate-500 dark:text-slate-400'
                      } ${callBg}`}>
                        {formatIndianChangeOI(row.callChangeOI, row.callChangeOIPct, row.callHasOiChange)}
                      </td>

                      {viewGreeks && (
                        <>
                          <td className={`py-2 px-1 text-center text-slate-500 ${callBg}`}>{row.callIV}%</td>
                          <td className={`py-2 px-1 text-center font-bold text-emerald-600 ${callBg}`}>
                            {row.callDelta.toFixed(2)}
                          </td>
                          <td className={`py-2 px-1 text-center text-slate-500 ${callBg}`}>
                            {row.callTheta.toFixed(1)}
                          </td>
                        </>
                      )}

                      <td className={`py-2 px-2.5 text-right font-semibold text-[#d9383a] dark:text-rose-400 ${callBg}`}>
                        {formatIndianOI(row.callOI)}
                      </td>

                      <td className={`py-2 px-3 text-right border-r border-slate-200 dark:border-slate-800 ${callBg}`}>
                        <div className="flex items-center justify-end gap-1.5">
                          {basketMode && (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleLeg(row.strike, 'CE', 'BUY', row.callLTP)}
                                className={`text-[9px] px-1 py-0.5 rounded font-bold cursor-pointer ${
                                  isLegSelected(row.strike, 'CE', 'BUY')
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 hover:bg-blue-200'
                                }`}
                              >
                                B
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleLeg(row.strike, 'CE', 'SELL', row.callLTP)}
                                className={`text-[9px] px-1 py-0.5 rounded font-bold cursor-pointer ${
                                  isLegSelected(row.strike, 'CE', 'SELL')
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 hover:bg-rose-200'
                                }`}
                              >
                                S
                              </button>
                            </>
                          )}
                          {!basketMode && paperTradeMode && row.callLTP > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setQuickTicket({
                                    strike: row.strike,
                                    type: 'CE',
                                    action: 'BUY',
                                    price: row.callLTP,
                                  })
                                }
                                title={`Paper Buy ${symbol} ${row.strike} CE`}
                                className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer"
                              >
                                B
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setQuickTicket({
                                    strike: row.strike,
                                    type: 'CE',
                                    action: 'SELL',
                                    price: row.callLTP,
                                  })
                                }
                                title={`Paper Sell ${symbol} ${row.strike} CE`}
                                className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                              >
                                S
                              </button>
                            </>
                          )}
                          <span onClick={() => !basketMode && isLiveFeed && openDepth(row.strike, 'CE')} title="Market depth" className={`font-bold ${!basketMode && isLiveFeed ? 'cursor-pointer hover:underline' : ''} ${
                            callLTPFlat ? 'text-slate-800 dark:text-slate-200' : callLTPPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}>
                            {fmtPrice(row.callLTP)}
                          </span>
                          <span className={`text-[10px] ${
                            callLTPPositive ? 'text-emerald-600/90 dark:text-emerald-400/90' : 'text-rose-600/90 dark:text-rose-400/90'
                          }`}>
                            {callLTPChangePctStr}
                          </span>
                        </div>
                        {openCallPos && (
                          <StrikeRiskProgressBar
                            position={openCallPos}
                            liveLtp={row.callLTP}
                            align="right"
                            onEdit={setEditingRiskPos}
                            onViewChart={openPositionChart}
                          />
                        )}
                      </td>

                      <td className={`py-2 px-3 text-center font-black text-slate-900 dark:text-white ${strikeBg}`}>
                        <div className="flex flex-col items-center leading-tight">
                          <span>{row.strike.toLocaleString('en-IN')}</span>
                          {prediction?.strikeMarkers[row.strike] && prediction.strikeMarkers[row.strike].length > 0 && (
                            <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[9px] font-sans font-bold tracking-tight">
                              {prediction.strikeMarkers[row.strike].slice(0, 2).map((m) => (
                                <span
                                  key={m.role}
                                  title={m.tooltip}
                                  className={
                                    m.role === 'PICK'
                                      ? 'text-blue-600 dark:text-blue-400'
                                      : m.role === 'SUPPORT'
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : m.role === 'RESISTANCE'
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-amber-700 dark:text-amber-400'
                                  }
                                >
                                  {m.shortLabel}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className={`py-2 px-3 text-left border-l border-slate-200 dark:border-slate-800 ${putBg}`}>
                        <div className="flex items-center justify-start gap-1.5">
                          <span onClick={() => !basketMode && isLiveFeed && openDepth(row.strike, 'PE')} title="Market depth" className={`font-bold ${!basketMode && isLiveFeed ? 'cursor-pointer hover:underline' : ''} ${
                            putLTPFlat ? 'text-slate-800 dark:text-slate-200' : putLTPPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}>
                            {fmtPrice(row.putLTP)}
                          </span>
                          <span className={`text-[10px] ${
                            putLTPPositive ? 'text-emerald-600/90 dark:text-emerald-400/90' : 'text-rose-600/90 dark:text-rose-400/90'
                          }`}>
                            {putLTPChangePctStr}
                          </span>
                          {basketMode && (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleLeg(row.strike, 'PE', 'BUY', row.putLTP)}
                                className={`text-[9px] px-1 py-0.5 rounded font-bold cursor-pointer ${
                                  isLegSelected(row.strike, 'PE', 'BUY')
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 hover:bg-blue-200'
                                }`}
                              >
                                B
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleLeg(row.strike, 'PE', 'SELL', row.putLTP)}
                                className={`text-[9px] px-1 py-0.5 rounded font-bold cursor-pointer ${
                                  isLegSelected(row.strike, 'PE', 'SELL')
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 hover:bg-rose-200'
                                }`}
                              >
                                S
                              </button>
                            </>
                          )}
                          {!basketMode && paperTradeMode && row.putLTP > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setQuickTicket({
                                    strike: row.strike,
                                    type: 'PE',
                                    action: 'BUY',
                                    price: row.putLTP,
                                  })
                                }
                                title={`Paper Buy ${symbol} ${row.strike} PE`}
                                className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer"
                              >
                                B
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setQuickTicket({
                                    strike: row.strike,
                                    type: 'PE',
                                    action: 'SELL',
                                    price: row.putLTP,
                                  })
                                }
                                title={`Paper Sell ${symbol} ${row.strike} PE`}
                                className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                              >
                                S
                              </button>
                            </>
                          )}
                        </div>
                        {openPutPos && (
                          <StrikeRiskProgressBar
                            position={openPutPos}
                            liveLtp={row.putLTP}
                            align="left"
                            onEdit={setEditingRiskPos}
                            onViewChart={openPositionChart}
                          />
                        )}
                      </td>

                      <td className={`py-2 px-2.5 text-left font-semibold text-[#00897b] dark:text-teal-400 ${putBg}`}>
                        {formatIndianOI(row.putOI)}
                      </td>

                      {viewGreeks && (
                        <>
                          <td className={`py-2 px-1 text-center text-slate-500 ${putBg}`}>
                            {row.putTheta.toFixed(1)}
                          </td>
                          <td className={`py-2 px-1 text-center font-bold text-rose-600 ${putBg}`}>
                            {row.putDelta.toFixed(2)}
                          </td>
                          <td className={`py-2 px-1 text-center text-slate-500 ${putBg}`}>{row.putIV}%</td>
                        </>
                      )}

                      <td className={`hidden md:table-cell py-2 px-2.5 text-left font-medium ${
                        row.putChangeOI >= 0 ? 'text-slate-700 dark:text-slate-300' : 'text-slate-500 dark:text-slate-400'
                      } ${putBg}`}>
                        {formatIndianChangeOI(row.putChangeOI, row.putChangeOIPct, row.putHasOiChange)}
                      </td>

                      <td className={`hidden md:table-cell py-2 px-2.5 text-left text-slate-700 dark:text-slate-300 font-medium ${putBg}`}>
                        {formatIndianVolume(row.putVol)}
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          </>
          )}
        </div>

        {activeRightDrawer !== 'none' && (
          <div className="absolute inset-y-0 right-0 md:right-14 z-30 w-[min(21rem,100%)] border-l border-slate-200 dark:border-slate-800 shadow-2xl">
            {activeRightDrawer === 'watchlist' && (
              <WatchlistPanel currentSymbol={symbol} onClose={() => setActiveRightDrawer('none')}
                onPick={(sym) => { if (availableSymbols.some((a) => a.symbol === sym)) { handleSymbolChange(sym); } }} />
            )}
            {activeRightDrawer === 'positions' && (
              <PositionsPanel
                symbol={symbol}
                expiry={selectedExpiry}
                chain={chain}
                lotSize={lotSize}
                isLiveFeed={isLiveFeed}
                onClose={() => setActiveRightDrawer('none')}
                onViewChart={openPositionChart}
              />
            )}
            {activeRightDrawer === 'orders' && (
              <OrdersPanel
                onClose={() => setActiveRightDrawer('none')}
                onViewOrderChart={openOrderChart}
              />
            )}
            {activeRightDrawer === 'depth' && (
              <DepthPanel chain={chain} atmStrike={atmStrike} isLiveFeed={isLiveFeed} target={depthTarget} onClose={() => setActiveRightDrawer('none')} />
            )}
          </div>
        )}

        <div className="hidden md:flex w-14 border-l border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex-col items-center py-3 gap-5 select-none text-[10px] text-slate-500 dark:text-slate-400">
          {RAIL.map((r) => (
            <button key={r.id} onClick={() => setActiveRightDrawer(activeRightDrawer === r.id ? 'none' : r.id)}
              className={`flex flex-col items-center gap-1 transition-colors ${activeRightDrawer === r.id ? 'text-blue-600 dark:text-blue-400 font-bold' : 'hover:text-slate-900 dark:hover:text-white'}`}>
              <r.icon className="w-4 h-4" />
              <span className="scale-90 font-medium text-center leading-tight">{r.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="p-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-[#fffbf0] border border-amber-300 inline-block" />
            <span>In The Money (ITM)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-white border border-slate-200 inline-block" />
            <span>Out The Money (OTM)</span>
          </span>
          <span className="text-[11px] text-slate-400">
            • Expiry: {formatExpiry(selectedExpiry)} • Data Feed: {isLiveFeed ? 'Live Derivatives Feed' : 'Estimated Model (not exchange prices)'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {basketMode && selectedLegs.length > 0 && (
            <div className="flex items-center gap-2 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-3 py-1.5 rounded-lg text-xs font-bold border border-blue-200 dark:border-blue-800">
              <span>{selectedLegs.length} Legs Selected</span>
              <button
                onClick={() => setSelectedLegs([])}
                className="text-blue-500 hover:text-blue-700 underline text-[11px]"
              >
                Clear
              </button>
            </div>
          )}

          <button
            onClick={() => setIsStrategyModalOpen(true)}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2 rounded-lg shadow-md hover:shadow-lg transition-all flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>CREATE STRATEGY</span>
          </button>
        </div>
      </div>

      {isStrategyModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-5 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Strategy Builder & Payoff Simulator
                </h3>
              </div>
              <button
                onClick={() => setIsStrategyModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Choose a pre-built options structure or combine selected legs for <strong>{symbol} ({selectedExpiry})</strong>:
              </p>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { name: 'Bull Call Spread', desc: 'Buy ATM Call + Sell OTM Call', bias: 'Bullish' },
                  { name: 'Bear Put Spread', desc: 'Buy ATM Put + Sell OTM Put', bias: 'Bearish' },
                  { name: 'Short Straddle', desc: 'Sell ATM Call + Sell ATM Put', bias: 'Neutral' },
                  { name: 'Iron Condor', desc: 'Sell OTM Strangle + Buy wings', bias: 'Rangebound' },
                ].map((s) => (
                  <button
                    key={s.name}
                    onClick={() => {
                      const strikes = chain.map((r) => r.strike);
                      const nearest = (t: number) => strikes.reduce((b, x) => (Math.abs(x - t) < Math.abs(b - t) ? x : b), strikes[0]);
                      const gap = strikes.length > 1 ? (strikes[strikes.length - 1] - strikes[0]) / (strikes.length - 1) : 100;
                      const row = (k: number) => chain.find((r) => r.strike === k);
                      const leg = (k: number, type: 'CE' | 'PE', action: 'BUY' | 'SELL'): StrategyLeg => ({
                        id: `${k}_${type}_${action}`, strike: k, type, action,
                        price: type === 'CE' ? row(k)?.callLTP ?? 0 : row(k)?.putLTP ?? 0, qty: lotSize,
                      });
                      const atm = nearest(atmStrike);
                      const up = nearest(atm + gap * 2);
                      const dn = nearest(atm - gap * 2);
                      if (s.name === 'Bull Call Spread') setSelectedLegs([leg(atm, 'CE', 'BUY'), leg(up, 'CE', 'SELL')]);
                      else if (s.name === 'Bear Put Spread') setSelectedLegs([leg(atm, 'PE', 'BUY'), leg(dn, 'PE', 'SELL')]);
                      else if (s.name === 'Iron Condor') setSelectedLegs([leg(up, 'CE', 'SELL'), leg(nearest(up + gap * 2), 'CE', 'BUY'), leg(dn, 'PE', 'SELL'), leg(nearest(dn - gap * 2), 'PE', 'BUY')]);
                      else setSelectedLegs([leg(atm, 'CE', 'SELL'), leg(atm, 'PE', 'SELL')]);
                    }}
                    className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-left hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-all"
                  >
                    <div className="font-bold text-slate-800 dark:text-slate-200">{s.name}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{s.desc}</div>
                    <div className="mt-1">
                      <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {s.bias}
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {selectedLegs.length > 0 && (
                <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between">
                    <span>Active Legs ({selectedLegs.length}):</span>
                    <span className="text-blue-600 font-mono">Lot Size: {lotSize}</span>
                  </div>
                  <div className="space-y-1">
                    {selectedLegs.map((leg) => (
                      <div key={leg.id} className="flex items-center justify-between text-[11px] font-mono">
                        <span className={leg.action === 'BUY' ? 'text-blue-600 font-bold' : 'text-rose-600 font-bold'}>
                          {leg.action} {leg.strike} {leg.type}
                        </span>
                        <span>₹{leg.price.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between font-bold text-slate-900 dark:text-white">
                    <span>Net premium (1 lot):</span>
                    <span className={selectedLegs.reduce((a, l) => a + (l.action === 'SELL' ? l.price : -l.price) * l.qty, 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                      {(() => {
                        const v = selectedLegs.reduce((a, l) => a + (l.action === 'SELL' ? l.price : -l.price) * l.qty, 0);
                        return `${v >= 0 ? 'Credit' : 'Debit'} ₹${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
                      })()}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setIsStrategyModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="button"
                disabled={selectedLegs.length === 0 || selectedLegs.some((l) => !(l.price > 0))}
                onClick={() => {
                  const created = placeOrders(selectedLegs.map((l) => ({
                    underlying: symbol,
                    expiry: selectedExpiry,
                    strike: l.strike,
                    type: l.type,
                    action: l.action,
                    qty: l.qty,
                    price: l.price,
                    spotAtEntry: spotPrice > 0 ? spotPrice : undefined,
                  })));
                  handleOptionOrderPlaced(
                    `Placed ${selectedLegs.length}-leg paper strategy on ${symbol}.`,
                    created[0],
                    true
                  );
                  setSelectedLegs([]);
                  setIsStrategyModalOpen(false);
                }}
                title={selectedLegs.length === 0 ? 'Select option legs first' : 'Place paper trade'}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Place Paper Trade
              </button>
            </div>
          </div>
        </div>
      )}

      {quickTicket && (
        <QuickOptionOrderModal
          symbol={symbol}
          expiry={selectedExpiry}
          expiryLabel={formatExpiry(selectedExpiry)}
          lotSize={lotSize}
          spotPrice={spotPrice}
          iv={(() => {
            const row = chain.find((r) => r.strike === quickTicket.strike);
            if (!row) return undefined;
            return quickTicket.type === 'CE' ? row.callIV : row.putIV;
          })()}
          target={quickTicket}
          availableCash={paperMetrics.availableCash}
          onClose={() => setQuickTicket(null)}
          onOrderPlaced={(msg, placedOrder, openChart) =>
            handleOptionOrderPlaced(`Order filled: ${msg}`, placedOrder, openChart)
          }
        />
      )}

      {modalTradeChart && (
        <OptionTradeChartModal
          trade={(() => {
            const freshPos = paperMetrics.openPositions.find((p) => p.key === modalTradeChart.id);
            return freshPos ? tradeTargetFromPosition(freshPos, paperOrders) : modalTradeChart;
          })()}
          symbol={symbol}
          expiry={selectedExpiry}
          spotPrice={spotPrice}
          chain={chain}
          extraQuotes={extraQuotes}
          lotSize={lotSize}
          openPositions={paperMetrics.openPositions}
          orders={paperOrders}
          onSelectTrade={(next) => {
            setSelectedTradeChart(next);
            setModalTradeChart(next);
          }}
          onEditRisk={(pos) => setEditingRiskPos(pos)}
          onSquareOff={squareOffFromChart}
          onClose={() => setModalTradeChart(null)}
        />
      )}

      {editingRiskPos && (
        <EditOptionRiskModal
          position={editingRiskPos}
          liveLtp={(() => {
            const r = findStrikeRow(editingRiskPos.strike);
            if (!r) return null;
            const px = editingRiskPos.type === 'CE' ? r.callLTP : r.putLTP;
            return px > 0 ? px : null;
          })()}
          onClose={() => setEditingRiskPos(null)}
          onSaved={(msg) => setPaperNotice(msg)}
        />
      )}
    </div>
  );
};
