import React, { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowUpRight,
  ArrowDownRight,
  SlidersHorizontal,
  Zap,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ShieldAlert,
  Target,
  CheckCircle2,
  AlertCircle,
  Wallet,
} from 'lucide-react';
import type {
  OptionChainPrediction,
  PredictedTradeSetup,
  FactorDirection,
} from '../../utils/optionChainPredictor';
import type { QuickOptionTicketTarget } from './OptionPaperTradePanel';
import { placeOrders, PaperOrder, PaperPosition } from '../../utils/paperTrades';
import { saveTradeForecast, directionFromSignal } from '../../utils/tradeAccuracy';

const fmtInr = (n: number, decimals = 0) =>
  `₹${Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;

const fmtOi = (val: number) => {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs).toLocaleString('en-IN')}`;
};

function biasTextClass(bias: OptionChainPrediction['bias']): string {
  if (bias === 'BULLISH') return 'text-emerald-700 dark:text-emerald-400';
  if (bias === 'BEARISH') return 'text-rose-700 dark:text-rose-400';
  return 'text-amber-700 dark:text-amber-400';
}

function factorTextClass(dir: FactorDirection): string {
  if (dir === 'BULLISH') return 'text-emerald-700 dark:text-emerald-400';
  if (dir === 'BEARISH') return 'text-rose-700 dark:text-rose-400';
  return 'text-slate-500 dark:text-slate-400';
}

function setupToTicket(setup: PredictedTradeSetup, lots: number): QuickOptionTicketTarget {
  return {
    strike: setup.strike,
    type: setup.type,
    action: setup.action,
    price: setup.entryLtp,
    suggestedStopLoss: setup.stopLoss,
    suggestedTarget: setup.target1,
    suggestedLots: lots,
    setupLabel: `${setup.tier}: ${setup.title}`,
    setupNote: setup.triggerNote,
  };
}

interface OptionPredictionBannerProps {
  prediction: OptionChainPrediction | null;
  lotSize: number;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onOpenTicket: (target: QuickOptionTicketTarget) => void;
  onOpenFullPrediction: () => void;
}

export const OptionPredictionBanner: React.FC<OptionPredictionBannerProps> = ({
  prediction,
  lotSize,
  isCollapsed,
  onToggleCollapse,
  onOpenTicket,
  onOpenFullPrediction,
}) => {
  if (!prediction) return null;
  const topSetup = prediction.setups[0];

  const BiasIcon =
    prediction.bias === 'BULLISH'
      ? TrendingUp
      : prediction.bias === 'BEARISH'
        ? TrendingDown
        : Minus;

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 px-3 sm:px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <div className={`inline-flex items-center gap-1.5 text-xs font-extrabold ${biasTextClass(prediction.bias)}`}>
            <BiasIcon className="w-4 h-4 shrink-0" />
            <span>{prediction.signalTitle}</span>
          </div>

          <span className="text-slate-300 dark:text-slate-700">·</span>

          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 font-mono tabular-nums">
            {prediction.confidence}% Confidence
          </span>

          <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">·</span>

          <span className="text-[11px] text-slate-600 dark:text-slate-400 font-medium hidden sm:inline">
            {prediction.regime}
          </span>

          <span className="text-slate-300 dark:text-slate-700 hidden lg:inline">·</span>

          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums hidden lg:inline">
            Sup <b className="text-emerald-700 dark:text-emerald-400">{prediction.supportWall.strike.toLocaleString('en-IN')}</b>
            {' · '}
            Res <b className="text-rose-700 dark:text-rose-400">{prediction.resistanceWall.strike.toLocaleString('en-IN')}</b>
            {' · '}
            Move <b className="text-slate-800 dark:text-slate-200">±{prediction.expectedMovePts}</b>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {topSetup && (
            <button
              type="button"
              onClick={() => onOpenTicket(setupToTicket(topSetup, 1))}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold text-white transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer ${
                topSetup.action === 'BUY'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
              title={`Open pre-filled paper trade ticket for ${topSetup.action} ${topSetup.strike} ${topSetup.type} (1 lot = ${lotSize} qty)`}
            >
              <Zap className="w-3 h-3" />
              <span>
                Paper {topSetup.action} {topSetup.strike} {topSetup.type}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenFullPrediction}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-blue-700 dark:text-blue-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Predict &amp; Trade</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand prediction strip' : 'Collapse prediction strip'}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
          >
            {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!isCollapsed && topSetup && (
        <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Top Idea:
            </span>
            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
              {topSetup.action} {topSetup.strike.toLocaleString('en-IN')} {topSetup.type} @ ₹{topSetup.entryLtp.toFixed(2)}
            </span>
            <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400 font-semibold">
              SL ₹{topSetup.stopLoss.toFixed(2)}
            </span>
            <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
              Tgt ₹{topSetup.target1.toFixed(2)}
            </span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              R:R 1:{topSetup.rrRatio.toFixed(1)}
            </span>
          </div>
          <span className="text-slate-500 dark:text-slate-400 truncate max-w-full">
            {topSetup.triggerNote}
          </span>
        </div>
      )}
    </div>
  );
};

interface OptionPredictionTabProps {
  prediction: OptionChainPrediction | null;
  symbol: string;
  expiry: string;
  expiryLabel: string;
  lotSize: number;
  availableCash: number;
  openPositions: PaperPosition[];
  onOpenTicket: (target: QuickOptionTicketTarget) => void;
  onOrderPlaced: (summary: string, placedOrder?: PaperOrder, openChart?: boolean) => void;
  onGoToPaperTrading: () => void;
}

export const OptionPredictionTab: React.FC<OptionPredictionTabProps> = ({
  prediction,
  symbol,
  expiry,
  expiryLabel,
  lotSize,
  availableCash,
  openPositions,
  onOpenTicket,
  onOrderPlaced,
  onGoToPaperTrading,
}) => {
  const [selectedLots, setSelectedLots] = useState<number>(1);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [lastPlacedId, setLastPlacedId] = useState<string | null>(null);

  if (!prediction) {
    return (
      <div className="p-8 text-center space-y-2">
        <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
          Option Chain Prediction Unavailable
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Waiting for live option chain strikes and premiums to load for {symbol}.
        </p>
      </div>
    );
  }

  const BiasIcon =
    prediction.bias === 'BULLISH'
      ? TrendingUp
      : prediction.bias === 'BEARISH'
        ? TrendingDown
        : Minus;

  const minLevel = Math.min(prediction.supportWall.strike, prediction.spotPrice, prediction.maxPain) - prediction.strikeStep;
  const maxLevel = Math.max(prediction.resistanceWall.strike, prediction.spotPrice, prediction.maxPain) + prediction.strikeStep;
  const span = Math.max(1, maxLevel - minLevel);
  const pctOf = (v: number) => Math.max(2, Math.min(98, ((v - minLevel) / span) * 100));

  const supportPct = pctOf(prediction.supportWall.strike);
  const resistancePct = pctOf(prediction.resistanceWall.strike);
  const spotPct = pctOf(prediction.spotPrice);
  const maxPainPct = pctOf(prediction.maxPain);

  const handleInstantPaperTrade = (setup: PredictedTradeSetup) => {
    setQuickError(null);
    const totalQty = selectedLots * lotSize;
    const requiredCap = setup.entryLtp * totalQty;

    if (!(setup.entryLtp > 0)) {
      setQuickError('Live premium is unavailable for this contract right now.');
      return;
    }
    if (requiredCap > availableCash) {
      setQuickError(
        `Insufficient virtual cash for ${selectedLots}L (${fmtInr(requiredCap)} needed, ${fmtInr(availableCash)} available). Lower lot size or reset paper wallet.`
      );
      return;
    }

    const created = placeOrders([
      {
        underlying: symbol,
        expiry,
        strike: setup.strike,
        type: setup.type,
        action: setup.action,
        qty: totalQty,
        price: setup.entryLtp,
        stopLoss: setup.stopLoss,
        target: setup.target1,
        spotAtEntry: prediction.spotPrice > 0 ? prediction.spotPrice : undefined,
      },
    ]);

    const optInstrument = `${symbol} ${setup.strike.toLocaleString('en-IN')} ${setup.type}`;
    const isBullishOptionTrade =
      (setup.action === 'BUY' && setup.type === 'CE') ||
      (setup.action === 'SELL' && setup.type === 'PE');
    const preSignal = isBullishOptionTrade ? 'BUY CALL' : 'BUY PUT';
    const isLong = setup.action === 'BUY';
    const expectedMovePct = Number(
      (((setup.target1 - setup.entryLtp) / setup.entryLtp) * 100 * (isLong ? 1 : -1)).toFixed(2)
    );

    saveTradeForecast({
      segment: 'Options',
      instrument: optInstrument,
      symbol,
      tradeSide: isLong ? 'LONG' : 'SHORT',
      entryPrice: setup.entryLtp,
      openedAt: new Date().toISOString(),
      predictedSignal: preSignal,
      predictedDirection: directionFromSignal(preSignal),
      predictedTarget: setup.target1,
      predictedMovePct: expectedMovePct,
      userStopLoss: setup.stopLoss,
      userTarget: setup.target1,
      summary: `Option Chain Prediction (${setup.title}): ${setup.action} ${optInstrument} @ ₹${setup.entryLtp.toFixed(2)} · SL ₹${setup.stopLoss.toFixed(2)} · Target ₹${setup.target1.toFixed(2)}`,
      source: 'option-signal',
    });

    setLastPlacedId(setup.id);
    onOrderPlaced(
      `Predicted setup executed: ${setup.action} ${selectedLots}L (${totalQty} qty) ${symbol} ${setup.strike} ${setup.type} @ ₹${setup.entryLtp.toFixed(2)} · SL ₹${setup.stopLoss.toFixed(2)} · Target ₹${setup.target1.toFixed(2)}`,
      created[0],
      true
    );
  };

  return (
    <div className="p-4 sm:p-5 space-y-6 bg-white dark:bg-slate-950">
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
        <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className={`inline-flex items-center gap-1.5 text-base sm:text-lg font-extrabold tracking-tight ${biasTextClass(prediction.bias)}`}>
                <BiasIcon className="w-5 h-5 shrink-0" />
                <span>{prediction.signalTitle}</span>
              </div>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {prediction.actionHeadline}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
              {prediction.summaryText}
            </p>
          </div>

          <div className="flex items-center gap-6 shrink-0 font-mono tabular-nums border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                Confidence
              </div>
              <div className={`text-xl font-extrabold ${biasTextClass(prediction.bias)}`}>
                {prediction.confidence}%
              </div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                {prediction.bullishCount}B · {prediction.neutralCount}N · {prediction.bearishCount}S
              </div>
            </div>

            <div className="h-9 w-px bg-slate-200 dark:bg-slate-800" />

            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                OI Regime
              </div>
              <div className="text-sm font-bold font-sans text-slate-900 dark:text-white mt-0.5">
                {prediction.regime}
              </div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                Expiry {expiryLabel}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
          <div className="p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Put OI Support Wall
            </div>
            <div className="mt-1 text-base font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {prediction.supportWall.strike.toLocaleString('en-IN')}
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              OI {fmtOi(prediction.supportWall.oi)} · {Math.round(prediction.supportWall.distancePts)} pts below
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Call OI Resistance Wall
            </div>
            <div className="mt-1 text-base font-extrabold font-mono tabular-nums text-rose-700 dark:text-rose-400">
              {prediction.resistanceWall.strike.toLocaleString('en-IN')}
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              OI {fmtOi(prediction.resistanceWall.oi)} · {Math.round(prediction.resistanceWall.distancePts)} pts above
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Predicted Spot Target
            </div>
            <div className="mt-1 text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {prediction.predictedSpotTarget.toLocaleString('en-IN')}
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Max Pain {prediction.maxPain.toLocaleString('en-IN')} ({prediction.maxPainDiffPts >= 0 ? '+' : ''}{Math.round(prediction.maxPainDiffPts)})
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              ATM Straddle Implied Range
            </div>
            <div className="mt-1 text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              ±{prediction.expectedMovePts} pts
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {prediction.expectedRangeLow.toLocaleString('en-IN')} – {prediction.expectedRangeHigh.toLocaleString('en-IN')} (±{prediction.expectedMovePct}%)
            </div>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between text-[11px] mb-2">
            <span className="font-semibold text-slate-600 dark:text-slate-400">
              Spot Position Between OI Walls
            </span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Spot <b className="text-slate-900 dark:text-white">{prediction.spotPrice.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b>
              {prediction.atmStraddle > 0 && ` · ATM Straddle ₹${prediction.atmStraddle.toFixed(1)}`}
            </span>
          </div>
          <div className="relative h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-visible">
            <div
              className="absolute top-0 bottom-0 rounded-full bg-slate-300/80 dark:bg-slate-700/90"
              style={{
                left: `${Math.min(supportPct, resistancePct)}%`,
                width: `${Math.max(2, Math.abs(resistancePct - supportPct))}%`,
              }}
            />
            <div
              className="absolute -top-1 w-1 h-4.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
              style={{ left: `${supportPct}%` }}
              title={`Support Wall: ${prediction.supportWall.strike}`}
            />
            <div
              className="absolute -top-1 w-1 h-4.5 rounded-full bg-rose-600 dark:bg-rose-400"
              style={{ left: `${resistancePct}%` }}
              title={`Resistance Wall: ${prediction.resistanceWall.strike}`}
            />
            <div
              className="absolute -top-0.5 w-1 h-3.5 rounded-full bg-amber-500"
              style={{ left: `${maxPainPct}%` }}
              title={`Max Pain: ${prediction.maxPain}`}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-blue-600 border-2 border-white dark:border-slate-900 shadow-xs"
              style={{ left: `${spotPct}%` }}
              title={`Current Spot: ${prediction.spotPrice}`}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              Support {prediction.supportWall.strike.toLocaleString('en-IN')}
            </span>
            <span className="text-amber-700 dark:text-amber-400 font-semibold">
              Max Pain {prediction.maxPain.toLocaleString('en-IN')}
            </span>
            <span className="text-rose-700 dark:text-rose-400 font-semibold">
              Resistance {prediction.resistanceWall.strike.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Predicted Paper Trade Setups
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Live strikes with auto-calculated Stop Loss and Targets. Place directly into your virtual F&amp;O account with auto square-off.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Lots:</span>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-900">
                {[1, 2, 5].map((lots) => (
                  <button
                    key={lots}
                    type="button"
                    onClick={() => {
                      setSelectedLots(lots);
                      setQuickError(null);
                    }}
                    className={`px-2.5 py-1 text-xs font-bold font-mono transition-colors cursor-pointer whitespace-nowrap ${
                      selectedLots === lots
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {lots}L
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                ({selectedLots * lotSize} qty)
              </span>
            </div>

            <button
              type="button"
              onClick={onGoToPaperTrading}
              className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wallet className="w-3.5 h-3.5 text-slate-400" />
              <span>Cash {fmtInr(availableCash)}</span>
              {openPositions.length > 0 && (
                <span className="font-sans font-bold text-blue-600 dark:text-blue-400">
                  · {openPositions.length} Open
                </span>
              )}
            </button>
          </div>
        </div>

        {quickError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{quickError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {prediction.setups.map((setup) => {
            const totalRisk = setup.riskPerLot * selectedLots;
            const totalReward1 = setup.reward1PerLot * selectedLots;
            const totalCap = setup.capitalPerLot * selectedLots;
            const isBuy = setup.action === 'BUY';
            const isPlaced = lastPlacedId === setup.id;
            const existingPos = openPositions.find(
              (p) =>
                p.underlying === symbol &&
                p.strike === setup.strike &&
                p.type === setup.type &&
                (!expiry || !p.expiry || p.expiry === expiry)
            );

            return (
              <div
                key={setup.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div>
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {setup.tier}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-0.5 text-xs font-extrabold ${
                            isBuy
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {isBuy ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                          {setup.action}
                        </span>
                        <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                          {setup.strike.toLocaleString('en-IN')} {setup.type}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400 mt-0.5">
                        {setup.title}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Live LTP
                      </div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                        ₹{setup.entryLtp.toFixed(2)}
                      </div>
                      {existingPos && (
                        <div className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 font-mono">
                          Open: {existingPos.qty > 0 ? '+' : ''}{existingPos.qty}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-slate-100 dark:divide-slate-800 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 font-mono tabular-nums">
                    <div className="px-3 py-2.5">
                      <div className="text-[10px] font-sans font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3 shrink-0" />
                        <span>Stop Loss</span>
                      </div>
                      <div className="mt-0.5 text-xs font-extrabold text-slate-900 dark:text-white">
                        ₹{setup.stopLoss.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-rose-600 dark:text-rose-400">
                        -{fmtInr(totalRisk)}
                      </div>
                    </div>

                    <div className="px-3 py-2.5">
                      <div className="text-[10px] font-sans font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <Target className="w-3 h-3 shrink-0" />
                        <span>Target 1</span>
                      </div>
                      <div className="mt-0.5 text-xs font-extrabold text-slate-900 dark:text-white">
                        ₹{setup.target1.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                        +{fmtInr(totalReward1)}
                      </div>
                    </div>

                    <div className="px-3 py-2.5">
                      <div className="text-[10px] font-sans font-semibold text-slate-500 dark:text-slate-400">
                        Target 2
                      </div>
                      <div className="mt-0.5 text-xs font-extrabold text-slate-900 dark:text-white">
                        ₹{setup.target2.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        R:R 1:{setup.rrRatio.toFixed(1)}
                      </div>
                    </div>
                  </div>

                  <div className="px-4 py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <span>Δ {setup.delta.toFixed(2)} · IV {setup.iv}% · θ {setup.theta.toFixed(1)}</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Req. {fmtInr(totalCap)}
                      </span>
                    </div>

                    <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      {setup.triggerNote}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {setup.rationale}
                    </p>
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/50 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleInstantPaperTrade(setup)}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold text-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      isBuy
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    {isPlaced ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Placed ({selectedLots}L)</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5 shrink-0" />
                        <span>Quick {setup.action} ({selectedLots}L)</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenTicket(setupToTicket(setup, selectedLots))}
                    className="py-2 px-3 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    title="Edit lots, Stop Loss, and Target before placing paper trade"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Edit Ticket</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-900/60">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Live Option Chain Factor Breakdown
          </h3>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            PCR {prediction.pcr.toFixed(2)} · Total PE OI {fmtOi(prediction.totalPutOI)} · Total CE OI {fmtOi(prediction.totalCallOI)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/30 dark:bg-slate-900/30">
                <th className="py-2.5 px-4 text-left">Factor</th>
                <th className="py-2.5 px-4 text-right">Live Reading</th>
                <th className="py-2.5 px-4 text-center">Signal</th>
                <th className="py-2.5 px-4 text-left">Interpretation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {prediction.factors.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {f.label}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                    {f.reading}
                  </td>
                  <td className={`py-2.5 px-4 text-center font-bold text-[11px] whitespace-nowrap ${factorTextClass(f.direction)}`}>
                    {f.direction === 'BULLISH' ? 'Bullish' : f.direction === 'BEARISH' ? 'Bearish' : 'Neutral'}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                    {f.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        Predictions update automatically with each live option chain refresh using OI walls, intraday ΔOI buildup, PCR, Max Pain, ATM straddle pricing, and IV skew. Designed for simulated paper trading and market study only — not investment advice.
      </p>
    </div>
  );
};
