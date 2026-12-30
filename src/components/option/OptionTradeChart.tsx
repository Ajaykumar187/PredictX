import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
  ReferenceDot,
} from 'recharts';
import {
  Activity,
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  Target,
  Pencil,
  X,
  RefreshCw,
  BarChart3,
  Clock,
  Layers,
} from 'lucide-react';
import type { MarketType } from '../../types';
import { calculateBlackScholes, type OptionChainRow } from '../../utils/greeks';
import {
  type PaperOrder,
  type PaperPosition,
  optionContractKey,
  getOptionTicks,
} from '../../utils/paperTrades';
import { TradingViewCandleChart, type CandleBar } from './TradingViewCandleChart';

export interface OptionTradeChartTarget {
  id: string;
  mode: 'position' | 'order';
  underlying: string;
  expiry: string;
  strike: number;
  type: 'CE' | 'PE';
  side: 'LONG' | 'SHORT';
  qty: number;
  entryPrice: number;
  entryTime?: string;
  exitPrice?: number;
  exitTime?: string;
  exitReason?: 'SL' | 'TARGET' | 'MANUAL';
  stopLoss?: number;
  target?: number;
  spotAtEntry?: number;
  ivAtEntry?: number;
  positionRef?: PaperPosition;
}

export function tradeTargetFromPosition(
  pos: PaperPosition,
  orders: PaperOrder[]
): OptionTradeChartTarget {
  const matching = orders.filter(
    (o) =>
      o.underlying === pos.underlying &&
      o.expiry === pos.expiry &&
      o.strike === pos.strike &&
      o.type === pos.type
  );
  const side: 'LONG' | 'SHORT' = pos.qty >= 0 ? 'LONG' : 'SHORT';
  const entryAction = side === 'LONG' ? 'BUY' : 'SELL';
  const latestEntry = [...matching].reverse().find((o) => o.action === entryAction) || matching[matching.length - 1];

  return {
    id: pos.key,
    mode: 'position',
    underlying: pos.underlying,
    expiry: pos.expiry,
    strike: pos.strike,
    type: pos.type,
    side,
    qty: Math.abs(pos.qty),
    entryPrice: pos.avg,
    entryTime: latestEntry?.time,
    stopLoss: pos.stopLoss,
    target: pos.target,
    spotAtEntry: latestEntry?.spotAtEntry,
    ivAtEntry: latestEntry?.ivAtEntry,
    positionRef: pos,
  };
}

export function tradeTargetFromOrder(
  order: PaperOrder,
  openPositions: PaperPosition[],
  allOrders: PaperOrder[]
): OptionTradeChartTarget {
  const key = optionContractKey(order.underlying, order.expiry, order.strike, order.type);
  const openPos = openPositions.find((p) => p.key === key);

  if (openPos && !order.exitReason) {
    return tradeTargetFromPosition(openPos, allOrders);
  }

  if (order.exitReason) {
    const entryAction = order.action === 'SELL' ? 'BUY' : 'SELL';
    const orderIdx = allOrders.findIndex((o) => o.id === order.id);
    const prior = (orderIdx >= 0 ? allOrders.slice(0, orderIdx) : allOrders)
      .reverse()
      .find(
        (o) =>
          o.underlying === order.underlying &&
          o.expiry === order.expiry &&
          o.strike === order.strike &&
          o.type === order.type &&
          o.action === entryAction
      );

    if (prior) {
      return {
        id: order.id,
        mode: 'order',
        underlying: order.underlying,
        expiry: order.expiry,
        strike: order.strike,
        type: order.type,
        side: prior.action === 'BUY' ? 'LONG' : 'SHORT',
        qty: order.qty,
        entryPrice: prior.price,
        entryTime: prior.time,
        exitPrice: order.price,
        exitTime: order.time,
        exitReason: order.exitReason,
        stopLoss: prior.stopLoss,
        target: prior.target,
        spotAtEntry: prior.spotAtEntry,
        ivAtEntry: prior.ivAtEntry,
      };
    }
  }

  return {
    id: order.id,
    mode: 'order',
    underlying: order.underlying,
    expiry: order.expiry,
    strike: order.strike,
    type: order.type,
    side: order.action === 'BUY' ? 'LONG' : 'SHORT',
    qty: order.qty,
    entryPrice: order.price,
    entryTime: order.time,
    stopLoss: order.stopLoss,
    target: order.target,
    spotAtEntry: order.spotAtEntry,
    ivAtEntry: order.ivAtEntry,
  };
}

const INDEX_NAMES = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX'];
const COMMODITY_NAMES = ['GOLD', 'SILVER', 'CRUDEOIL', 'BRENT', 'NATURALGAS', 'COPPER'];

function marketForSymbol(sym: string): MarketType {
  const u = sym.toUpperCase();
  if (INDEX_NAMES.includes(u)) return 'INDEX';
  if (COMMODITY_NAMES.includes(u)) return 'US';
  return 'NSE';
}

function parseDteYears(expiry: string): number {
  if (!expiry) return 5 / 365;
  const d = /^\d{4}-\d{2}-\d{2}/.test(expiry)
    ? new Date(`${expiry.slice(0, 10)}T15:30:00+05:30`)
    : new Date(expiry);
  if (isNaN(d.getTime())) return 5 / 365;
  const diffDays = (d.getTime() - Date.now()) / (1000 * 3600 * 24);
  return Math.max(1 / 365, Math.min(90 / 365, diffDays / 365));
}

function formatExpiryShort(exp: string): string {
  if (!exp) return 'Current';
  const d = /^\d{4}-\d{2}-\d{2}/.test(exp) ? new Date(`${exp.slice(0, 10)}T00:00:00`) : new Date(exp);
  if (isNaN(d.getTime())) return exp;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

function formatTimeLabel(tsMs: number, includeDate = false): string {
  const d = new Date(tsMs);
  if (includeDate) {
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

const fmtInr = (n: number, decimals = 2) =>
  `₹${Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;

const fmtSignedInr = (n: number, decimals = 2) =>
  `${n >= 0 ? '+' : '-'}${fmtInr(n, decimals)}`;

type ChartViewMode = 'premium' | 'payoff' | 'underlying';
type PremiumTimeframe = '1m' | '5m' | '15m' | '1h' | 'ticks';

interface PremiumPoint {
  ts: number;
  label: string;
  fullTime: string;
  premium: number;
  spot: number;
  pnl: number;
  pnlPct: number;
  isEntry?: boolean;
  isExit?: boolean;
}

interface PayoffPoint {
  spot: number;
  expiryPnl: number;
  livePnl: number;
}

export interface OptionTradeChartProps {
  trade: OptionTradeChartTarget;
  symbol: string;
  expiry: string;
  spotPrice: number;
  chain: OptionChainRow[];
  extraQuotes?: Record<string, OptionChainRow>;
  lotSize: number;
  openPositions: PaperPosition[];
  orders: PaperOrder[];
  onSelectTrade?: (target: OptionTradeChartTarget) => void;
  onEditRisk?: (pos: PaperPosition) => void;
  onSquareOff?: (pos: PaperPosition) => void;
  onClose?: () => void;
}

export const OptionTradeChart: React.FC<OptionTradeChartProps> = ({
  trade,
  symbol,
  expiry,
  spotPrice,
  chain,
  extraQuotes,
  lotSize,
  openPositions,
  orders,
  onSelectTrade,
  onEditRisk,
  onSquareOff,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<ChartViewMode>('premium');
  const [timeframe, setTimeframe] = useState<PremiumTimeframe>('5m');
  const [candles, setCandles] = useState<CandleBar[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  const liveRow = useMemo(() => {
    if (trade.underlying !== symbol) return null;
    if (expiry && trade.expiry && trade.expiry !== expiry) return null;
    return chain.find((r) => r.strike === trade.strike) ?? extraQuotes?.[String(trade.strike)] ?? null;
  }, [chain, extraQuotes, symbol, expiry, trade.underlying, trade.expiry, trade.strike]);

  const liveLtp = useMemo(() => {
    if (!liveRow) return null;
    const px = trade.type === 'CE' ? liveRow.callLTP : liveRow.putLTP;
    return px > 0 ? px : null;
  }, [liveRow, trade.type]);

  const liveIV = useMemo(() => {
    if (liveRow) {
      const iv = trade.type === 'CE' ? liveRow.callIV : liveRow.putIV;
      if (iv > 0) return iv;
    }
    if (trade.ivAtEntry && trade.ivAtEntry > 0) return trade.ivAtEntry;
    return 16;
  }, [liveRow, trade.type, trade.ivAtEntry]);

  const liveDelta = useMemo(() => {
    if (liveRow) return trade.type === 'CE' ? liveRow.callDelta : liveRow.putDelta;
    const estSpot = trade.underlying === symbol && spotPrice > 0 ? spotPrice : trade.spotAtEntry || trade.strike;
    const bs = calculateBlackScholes(estSpot, trade.strike, parseDteYears(trade.expiry), 0.07, liveIV / 100);
    return trade.type === 'CE' ? bs.callDelta : bs.putDelta;
  }, [liveRow, trade, symbol, spotPrice, liveIV]);

  const liveTheta = useMemo(() => {
    if (liveRow) return trade.type === 'CE' ? liveRow.callTheta : liveRow.putTheta;
    const estSpot = trade.underlying === symbol && spotPrice > 0 ? spotPrice : trade.spotAtEntry || trade.strike;
    const bs = calculateBlackScholes(estSpot, trade.strike, parseDteYears(trade.expiry), 0.07, liveIV / 100);
    return bs.theta;
  }, [liveRow, trade, symbol, spotPrice, liveIV]);

  const contractKey = optionContractKey(trade.underlying, trade.expiry, trade.strike, trade.type);
  const liveTicks = useMemo(
    () => getOptionTicks(contractKey),
    [contractKey, chain, orders, refreshNonce]
  );

  useEffect(() => {
    if (timeframe === 'ticks' || viewMode === 'underlying') return;
    let alive = true;
    setLoading(true);
    setFetchErr(null);

    const mkt = marketForSymbol(trade.underlying);
    const params = new URLSearchParams({ interval: timeframe, market: mkt });

    fetch(`/api/stock/candles/${encodeURIComponent(trade.underlying)}?${params.toString()}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive) return;
        if (data && Array.isArray(data.candles) && data.candles.length > 0) {
          setCandles(data.candles as CandleBar[]);
          setFetchErr(null);
        } else {
          setCandles([]);
          setFetchErr('Live intraday candles unavailable — showing recorded trade ticks.');
        }
      })
      .catch(() => {
        if (!alive) return;
        setCandles([]);
        setFetchErr('Could not fetch underlying candles — showing recorded trade ticks.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [trade.underlying, timeframe, viewMode, refreshNonce]);

  const isLong = trade.side === 'LONG';
  const currentPrice = trade.exitPrice ?? liveLtp ?? (liveTicks.length > 0 ? liveTicks[liveTicks.length - 1].ltp : trade.entryPrice);
  const activeSpot =
    trade.underlying === symbol && spotPrice > 0
      ? spotPrice
      : candles.length > 0
        ? candles[candles.length - 1].close
        : trade.spotAtEntry || trade.strike;

  const pnlAmount = (isLong ? currentPrice - trade.entryPrice : trade.entryPrice - currentPrice) * trade.qty;
  const pnlPct =
    trade.entryPrice > 0
      ? ((isLong ? currentPrice - trade.entryPrice : trade.entryPrice - currentPrice) / trade.entryPrice) * 100
      : 0;

  const breakeven =
    trade.type === 'CE'
      ? trade.strike + trade.entryPrice
      : Math.max(0, trade.strike - trade.entryPrice);

  const rrRatio = useMemo(() => {
    if (!trade.stopLoss || !trade.target) return null;
    const risk = Math.abs(trade.entryPrice - trade.stopLoss);
    const reward = Math.abs(trade.target - trade.entryPrice);
    if (risk <= 0 || reward <= 0) return null;
    return reward / risk;
  }, [trade.entryPrice, trade.stopLoss, trade.target]);

  const { premiumSeries, entryPoint, exitPoint } = useMemo<{
    premiumSeries: PremiumPoint[];
    entryPoint: PremiumPoint | null;
    exitPoint: PremiumPoint | null;
  }>(() => {
    const calcPnl = (prem: number) => {
      const diff = isLong ? prem - trade.entryPrice : trade.entryPrice - prem;
      return {
        pnl: Number((diff * trade.qty).toFixed(2)),
        pnlPct: trade.entryPrice > 0 ? Number(((diff / trade.entryPrice) * 100).toFixed(2)) : 0,
      };
    };

    const entryMs = trade.entryTime ? new Date(trade.entryTime).getTime() : null;
    const exitMs = trade.exitTime ? new Date(trade.exitTime).getTime() : null;

    if (timeframe === 'ticks' || candles.length === 0) {
      const pts: PremiumPoint[] = [];
      const rawTicks = [...liveTicks];

      if (entryMs && Number.isFinite(entryMs)) {
        const hasNearEntry = rawTicks.some((t) => Math.abs(t.time - entryMs) < 5000);
        if (!hasNearEntry) {
          rawTicks.push({ time: entryMs, ltp: trade.entryPrice, spot: trade.spotAtEntry || activeSpot });
        }
      }

      if (trade.exitPrice && exitMs && Number.isFinite(exitMs)) {
        rawTicks.push({ time: exitMs, ltp: trade.exitPrice, spot: activeSpot });
      } else if (liveLtp && liveLtp > 0) {
        const nowMs = Date.now();
        const last = rawTicks[rawTicks.length - 1];
        if (!last || nowMs - last.time > 3000 || Math.abs(last.ltp - liveLtp) >= 0.01) {
          rawTicks.push({ time: nowMs, ltp: liveLtp, spot: activeSpot });
        }
      }

      rawTicks.sort((a, b) => a.time - b.time);

      if (rawTicks.length === 1) {
        const single = rawTicks[0];
        rawTicks.unshift({
          time: single.time - 60_000,
          ltp: single.ltp,
          spot: single.spot,
        });
      }

      for (const t of rawTicks) {
        const { pnl, pnlPct: pct } = calcPnl(t.ltp);
        pts.push({
          ts: t.time,
          label: formatTimeLabel(t.time, false),
          fullTime: formatTimeLabel(t.time, true),
          premium: Number(t.ltp.toFixed(2)),
          spot: Number((t.spot ?? activeSpot).toFixed(2)),
          pnl,
          pnlPct: pct,
        });
      }

      let foundEntry: PremiumPoint | null = null;
      let foundExit: PremiumPoint | null = null;
      if (pts.length > 0) {
        if (entryMs) {
          foundEntry = pts.reduce((best, p) =>
            Math.abs(p.ts - entryMs) < Math.abs(best.ts - entryMs) ? p : best
          );
          foundEntry.isEntry = true;
          foundEntry.premium = Number(trade.entryPrice.toFixed(2));
        } else {
          foundEntry = pts[0];
          foundEntry.isEntry = true;
        }
        if (trade.exitPrice && exitMs) {
          foundExit = pts.reduce((best, p) =>
            Math.abs(p.ts - exitMs) < Math.abs(best.ts - exitMs) ? p : best
          );
          foundExit.isExit = true;
          foundExit.premium = Number(trade.exitPrice.toFixed(2));
        }
      }

      return { premiumSeries: pts, entryPoint: foundEntry, exitPoint: foundExit };
    }

    const recent = candles.slice(-72);
    const dteYears = parseDteYears(trade.expiry);
    const sigma = Math.max(0.08, Math.min(1.5, liveIV / 100));

    const lastCandle = recent[recent.length - 1];
    const anchorSpot = activeSpot > 0 ? activeSpot : lastCandle.close;
    const anchorTargetPrem = liveLtp ?? trade.exitPrice ?? trade.entryPrice;
    const anchorBs = calculateBlackScholes(anchorSpot, trade.strike, dteYears, 0.07, sigma);
    const anchorModelPrem = trade.type === 'CE' ? anchorBs.callPrice : anchorBs.putPrice;
    const ratio = anchorModelPrem > 0.5 ? anchorTargetPrem / anchorModelPrem : 1;
    const clampedRatio = Math.max(0.45, Math.min(2.2, ratio));
    const additiveAdj = anchorTargetPrem - anchorModelPrem * clampedRatio;

    const multiDay =
      recent.length > 1 &&
      new Date(recent[0].time * 1000).toDateString() !==
        new Date(recent[recent.length - 1].time * 1000).toDateString();

    const pts: PremiumPoint[] = recent.map((bar, idx) => {
      const tsMs = bar.time * 1000;
      const fracRemaining = (recent.length - 1 - idx) / Math.max(1, recent.length);
      const barDte = Math.max(1 / 365, dteYears + fracRemaining * (0.35 / 365));
      const bs = calculateBlackScholes(bar.close, trade.strike, barDte, 0.07, sigma);
      const rawPrem = trade.type === 'CE' ? bs.callPrice : bs.putPrice;
      const calibrated = Math.max(0.05, Number((rawPrem * clampedRatio + additiveAdj).toFixed(2)));
      const { pnl, pnlPct: pct } = calcPnl(calibrated);
      return {
        ts: tsMs,
        label: formatTimeLabel(tsMs, multiDay && idx % 12 === 0),
        fullTime: formatTimeLabel(tsMs, true),
        premium: calibrated,
        spot: Number(bar.close.toFixed(2)),
        pnl,
        pnlPct: pct,
      };
    });

    const lastCandleTs = pts.length > 0 ? pts[pts.length - 1].ts : 0;
    const newerTicks = liveTicks.filter((t) => t.time > lastCandleTs + 15_000);
    for (const t of newerTicks) {
      const { pnl, pnlPct: pct } = calcPnl(t.ltp);
      pts.push({
        ts: t.time,
        label: formatTimeLabel(t.time, false),
        fullTime: formatTimeLabel(t.time, true),
        premium: Number(t.ltp.toFixed(2)),
        spot: Number((t.spot ?? activeSpot).toFixed(2)),
        pnl,
        pnlPct: pct,
      });
    }

    if (pts.length > 0 && liveLtp && !trade.exitPrice) {
      const lastPt = pts[pts.length - 1];
      const { pnl, pnlPct: pct } = calcPnl(liveLtp);
      lastPt.premium = Number(liveLtp.toFixed(2));
      lastPt.pnl = pnl;
      lastPt.pnlPct = pct;
    }

    let foundEntry: PremiumPoint | null = null;
    if (pts.length > 0) {
      if (entryMs && Number.isFinite(entryMs)) {
        const firstTs = pts[0].ts;
        const lastTs = pts[pts.length - 1].ts;
        if (entryMs >= firstTs - 30 * 60_000 && entryMs <= lastTs + 30 * 60_000) {
          foundEntry = pts.reduce((best, p) =>
            Math.abs(p.ts - entryMs) < Math.abs(best.ts - entryMs) ? p : best
          );
        } else {
          const entryPt: PremiumPoint = {
            ts: entryMs,
            label: formatTimeLabel(entryMs, false),
            fullTime: formatTimeLabel(entryMs, true),
            premium: Number(trade.entryPrice.toFixed(2)),
            spot: Number((trade.spotAtEntry || activeSpot).toFixed(2)),
            pnl: 0,
            pnlPct: 0,
            isEntry: true,
          };
          if (entryMs > lastTs) {
            pts.push(entryPt);
            if (liveLtp && Math.abs(liveLtp - trade.entryPrice) >= 0.01 && !trade.exitPrice) {
              const nowMs = Math.max(Date.now(), entryMs + 10_000);
              const { pnl, pnlPct: pct } = calcPnl(liveLtp);
              pts.push({
                ts: nowMs,
                label: 'Now',
                fullTime: formatTimeLabel(nowMs, true),
                premium: Number(liveLtp.toFixed(2)),
                spot: Number(activeSpot.toFixed(2)),
                pnl,
                pnlPct: pct,
              });
            }
            foundEntry = entryPt;
          } else {
            foundEntry = pts[0];
          }
        }
      } else {
        foundEntry = pts[pts.length - 1];
      }

      if (foundEntry) {
        foundEntry.isEntry = true;
      }
    }

    let foundExit: PremiumPoint | null = null;
    if (trade.exitPrice && pts.length > 0) {
      if (exitMs && Number.isFinite(exitMs)) {
        foundExit = pts.reduce((best, p) =>
          Math.abs(p.ts - exitMs) < Math.abs(best.ts - exitMs) ? p : best
        );
      } else {
        foundExit = pts[pts.length - 1];
      }
      if (foundExit) {
        foundExit.isExit = true;
        foundExit.premium = Number(trade.exitPrice.toFixed(2));
        const { pnl, pnlPct: pct } = calcPnl(trade.exitPrice);
        foundExit.pnl = pnl;
        foundExit.pnlPct = pct;
      }
    }

    return { premiumSeries: pts, entryPoint: foundEntry, exitPoint: foundExit };
  }, [
    candles,
    liveTicks,
    timeframe,
    trade,
    liveLtp,
    liveIV,
    activeSpot,
    isLong,
  ]);

  const yDomain = useMemo<[number, number]>(() => {
    const vals: number[] = premiumSeries.map((p) => p.premium);
    vals.push(trade.entryPrice);
    if (currentPrice > 0) vals.push(currentPrice);
    if (trade.stopLoss && trade.stopLoss > 0) vals.push(trade.stopLoss);
    if (trade.target && trade.target > 0) vals.push(trade.target);
    if (trade.exitPrice && trade.exitPrice > 0) vals.push(trade.exitPrice);

    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const pad = Math.max((maxV - minV) * 0.14, Math.max(1, trade.entryPrice * 0.04));
    return [Math.max(0, Number((minV - pad).toFixed(2))), Number((maxV + pad).toFixed(2))];
  }, [premiumSeries, trade.entryPrice, trade.stopLoss, trade.target, trade.exitPrice, currentPrice]);

  const { payoffSeries, maxProfitLabel, maxLossLabel } = useMemo<{
    payoffSeries: PayoffPoint[];
    maxProfitLabel: string;
    maxLossLabel: string;
  }>(() => {
    const center = activeSpot > 0 ? activeSpot : trade.strike;
    const span = Math.max(center * 0.06, Math.abs(center - trade.strike) * 2.2, trade.entryPrice * 4, 200);
    const low = Math.max(1, Math.floor(center - span));
    const high = Math.ceil(center + span);
    const steps = 60;
    const stepSize = (high - low) / steps;
    const dteYears = parseDteYears(trade.expiry);
    const sigma = Math.max(0.08, Math.min(1.5, liveIV / 100));

    const pts: PayoffPoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const s = Number((low + i * stepSize).toFixed(1));
      const intrinsic = trade.type === 'CE' ? Math.max(0, s - trade.strike) : Math.max(0, trade.strike - s);
      const expiryPnl = (isLong ? intrinsic - trade.entryPrice : trade.entryPrice - intrinsic) * trade.qty;

      const bs = calculateBlackScholes(s, trade.strike, dteYears, 0.07, sigma);
      const theo = trade.type === 'CE' ? bs.callPrice : bs.putPrice;
      const livePnl = (isLong ? theo - trade.entryPrice : trade.entryPrice - theo) * trade.qty;

      pts.push({
        spot: s,
        expiryPnl: Math.round(expiryPnl),
        livePnl: Math.round(livePnl),
      });
    }

    const totalCost = trade.entryPrice * trade.qty;
    let maxProfit = 'Unlimited';
    let maxLoss = 'Unlimited';

    if (isLong) {
      maxLoss = fmtInr(totalCost, 0);
      if (trade.type === 'PE') {
        maxProfit = fmtInr(Math.max(0, trade.strike - trade.entryPrice) * trade.qty, 0);
      } else {
        maxProfit = 'Unlimited';
      }
    } else {
      maxProfit = fmtInr(totalCost, 0);
      if (trade.type === 'PE') {
        maxLoss = fmtInr(Math.max(0, trade.strike - trade.entryPrice) * trade.qty, 0);
      } else {
        maxLoss = 'Unlimited';
      }
    }

    return { payoffSeries: pts, maxProfitLabel: maxProfit, maxLossLabel: maxLoss };
  }, [activeSpot, trade, liveIV, isLong]);

  const switcherItems = useMemo(() => {
    const items: OptionTradeChartTarget[] = openPositions.map((p) =>
      tradeTargetFromPosition(p, orders)
    );
    const seen = new Set(items.map((i) => i.id));
    if (!seen.has(trade.id)) {
      items.unshift(trade);
      seen.add(trade.id);
    }
    const recentClosed = [...orders]
      .reverse()
      .filter((o) => Boolean(o.exitReason))
      .slice(0, 4);
    for (const o of recentClosed) {
      const target = tradeTargetFromOrder(o, openPositions, orders);
      if (!seen.has(target.id)) {
        items.push(target);
        seen.add(target.id);
      }
    }
    return items;
  }, [openPositions, orders, trade]);

  const strokeColor =
    pnlAmount > 0 ? '#10b981' : pnlAmount < 0 ? '#f43f5e' : '#2563eb';
  const lotsCount = lotSize > 0 ? Number((trade.qty / lotSize).toFixed(2)) : 1;

  const profitBand =
    trade.target && trade.target > 0
      ? {
          y1: Math.min(trade.entryPrice, trade.target),
          y2: Math.max(trade.entryPrice, trade.target),
        }
      : null;

  const riskBand =
    trade.stopLoss && trade.stopLoss > 0
      ? {
          y1: Math.min(trade.entryPrice, trade.stopLoss),
          y2: Math.max(trade.entryPrice, trade.stopLoss),
        }
      : null;

  const moneyness = useMemo(() => {
    const diff = activeSpot - trade.strike;
    if (Math.abs(diff) <= Math.max(25, activeSpot * 0.002)) return 'ATM';
    if (trade.type === 'CE') return diff > 0 ? 'ITM' : 'OTM';
    return diff < 0 ? 'ITM' : 'OTM';
  }, [activeSpot, trade.strike, trade.type]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden font-sans">
      {switcherItems.length > 1 && onSelectTrade && (
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0 mr-1">
            Placed Trades
          </span>
          {switcherItems.map((item) => {
            const active = item.id === trade.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTrade(item)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                }`}
              >
                <span
                  className={`font-bold ${
                    active
                      ? 'text-white'
                      : item.side === 'LONG'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {item.side === 'LONG' ? 'B' : 'S'}
                </span>
                <span className="font-mono tabular-nums">
                  {item.underlying} {item.strike.toLocaleString('en-IN')} {item.type}
                </span>
                {item.exitReason && (
                  <span className={`text-[9px] uppercase ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                    · Closed
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
              {trade.underlying} {trade.strike.toLocaleString('en-IN')} {trade.type}
            </h3>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span
              className={`text-xs font-extrabold ${
                isLong
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {trade.side} {trade.qty.toLocaleString('en-IN')} qty ({lotsCount}L)
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Exp {formatExpiryShort(trade.expiry)}
            </span>
            {trade.exitReason && (
              <>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Exited ({trade.exitReason})
                </span>
              </>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
            <span>{moneyness} Contract</span>
            <span>·</span>
            <span className="font-mono tabular-nums">
              Spot {activeSpot.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {trade.entryTime && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Placed {formatTimeLabel(new Date(trade.entryTime).getTime(), true)}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {trade.positionRef && onEditRisk && (
            <button
              type="button"
              onClick={() => onEditRisk(trade.positionRef!)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-slate-400" />
              <span>SL / Target</span>
            </button>
          )}
          {trade.positionRef && onSquareOff && (
            <button
              type="button"
              onClick={() => onSquareOff(trade.positionRef!)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
            >
              Square Off
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close trade chart"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Entry Avg
          </div>
          <div className="mt-0.5 text-sm font-extrabold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            ₹{trade.entryPrice.toFixed(2)}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-400">
            Val {fmtInr(trade.entryPrice * trade.qty, 0)}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {trade.exitPrice ? 'Exit Price' : 'Live LTP'}
          </div>
          <div className="mt-0.5 text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            ₹{currentPrice.toFixed(2)}
          </div>
          <div
            className={`text-[10px] font-mono tabular-nums font-semibold ${
              pnlPct > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : pnlPct < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-400'
            }`}
          >
            {pnlPct >= 0 ? '+' : ''}
            {pnlPct.toFixed(2)}% vs entry
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {trade.exitPrice ? 'Realised P&L' : 'MTM P&L'}
          </div>
          <div
            className={`mt-0.5 text-sm font-extrabold font-mono tabular-nums ${
              pnlAmount > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : pnlAmount < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {fmtSignedInr(pnlAmount)}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-400">
            {isLong ? 'Long' : 'Short'} {trade.qty} qty
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Risk Levels
          </div>
          <div className="mt-0.5 text-xs font-bold font-mono tabular-nums flex items-center gap-1.5">
            <span className="text-rose-600 dark:text-rose-400">
              {trade.stopLoss ? `SL ₹${trade.stopLoss.toFixed(1)}` : 'SL —'}
            </span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="text-emerald-600 dark:text-emerald-400">
              {trade.target ? `Tgt ₹${trade.target.toFixed(1)}` : 'Tgt —'}
            </span>
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-400">
            {rrRatio ? `R:R 1:${rrRatio.toFixed(1)}` : 'No auto bracket'}
          </div>
        </div>

        <div className="px-3.5 py-2.5 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Breakeven &amp; Greeks
          </div>
          <div className="mt-0.5 text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            {breakeven.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-400">
            Δ {liveDelta.toFixed(2)} · θ {liveTheta.toFixed(1)} · IV {liveIV.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
          {(
            [
              { id: 'premium', label: 'Contract Premium', icon: Activity },
              { id: 'payoff', label: 'Payoff & P&L', icon: BarChart3 },
              { id: 'underlying', label: `${trade.underlying} Spot`, icon: Layers },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {viewMode === 'premium' && (
          <div className="flex items-center gap-1.5">
            {(['1m', '5m', '15m', '1h', 'ticks'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tf === 'ticks' ? `Live (${liveTicks.length})` : tf}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              title="Refresh chart data"
              className="p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      <div className="p-4">
        {viewMode === 'premium' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span className="w-2.5 h-0.5 bg-blue-600 inline-block" />
                  <strong className="text-slate-700 dark:text-slate-200">Entry ₹{trade.entryPrice.toFixed(2)}</strong>
                </span>
                {trade.target && (
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    <Target className="w-3 h-3" />
                    <strong>Target ₹{trade.target.toFixed(2)}</strong>
                  </span>
                )}
                {trade.stopLoss && (
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-rose-600 dark:text-rose-400">
                    <ShieldAlert className="w-3 h-3" />
                    <strong>SL ₹{trade.stopLoss.toFixed(2)}</strong>
                  </span>
                )}
                {trade.exitPrice && (
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                    <span className="w-2.5 h-0.5 bg-indigo-500 inline-block" />
                    <strong>Exit ₹{trade.exitPrice.toFixed(2)}</strong>
                  </span>
                )}
              </div>
              <span className="text-[10px] text-slate-400">
                {timeframe === 'ticks' || candles.length === 0
                  ? 'Live recorded option chain ticks'
                  : 'Intraday option premium anchored to live LTP & underlying candles'}
              </span>
            </div>

            {fetchErr && timeframe !== 'ticks' && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60 rounded-lg px-3 py-1.5">
                {fetchErr}
              </div>
            )}

            <div className="h-[300px] sm:h-[340px] w-full">
              {loading && premiumSeries.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Loading option contract chart…
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={premiumSeries}
                    margin={{ top: 14, right: 20, left: 4, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="optTradePremGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={strokeColor} stopOpacity={0.22} />
                        <stop offset="95%" stopColor={strokeColor} stopOpacity={0.01} />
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
                      minTickGap={28}
                    />
                    <YAxis
                      domain={yDomain}
                      orientation="right"
                      tick={{ fontSize: 10, fill: '#94a3b8' }}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      tickFormatter={(v: number) => `₹${v.toFixed(v >= 100 ? 0 : 1)}`}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0].payload as PremiumPoint;
                        return (
                          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-lg px-3 py-2 text-xs space-y-1">
                            <div className="font-semibold text-slate-500 dark:text-slate-400 text-[10px]">
                              {pt.fullTime}
                              {pt.isEntry ? ' · TRADE ENTRY' : ''}
                              {pt.isExit ? ' · TRADE EXIT' : ''}
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 dark:text-slate-400">Premium</span>
                              <span className="font-extrabold text-slate-900 dark:text-white">
                                ₹{pt.premium.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 dark:text-slate-400">{trade.underlying} Spot</span>
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {pt.spot.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                            </div>
                            <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 dark:text-slate-400">Trade P&amp;L</span>
                              <span
                                className={`font-extrabold ${
                                  pt.pnl > 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : pt.pnl < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {fmtSignedInr(pt.pnl)} ({pt.pnlPct >= 0 ? '+' : ''}
                                {pt.pnlPct.toFixed(1)}%)
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />

                    {profitBand && (
                      <ReferenceArea
                        y1={profitBand.y1}
                        y2={profitBand.y2}
                        fill="#10b981"
                        fillOpacity={0.07}
                      />
                    )}
                    {riskBand && (
                      <ReferenceArea
                        y1={riskBand.y1}
                        y2={riskBand.y2}
                        fill="#f43f5e"
                        fillOpacity={0.07}
                      />
                    )}

                    {/* Target Line */}
                    {trade.target && trade.target > 0 && (
                      <ReferenceLine
                        y={trade.target}
                        stroke="#10b981"
                        strokeDasharray="5 4"
                        strokeWidth={1.5}
                        label={{
                          value: `Tgt ₹${trade.target.toFixed(1)}`,
                          position: 'insideTopLeft',
                          fill: '#059669',
                          fontSize: 10,
                          fontWeight: 700,
                        }}
                      />
                    )}

                    {trade.stopLoss && trade.stopLoss > 0 && (
                      <ReferenceLine
                        y={trade.stopLoss}
                        stroke="#f43f5e"
                        strokeDasharray="5 4"
                        strokeWidth={1.5}
                        label={{
                          value: `SL ₹${trade.stopLoss.toFixed(1)}`,
                          position: 'insideBottomLeft',
                          fill: '#e11d48',
                          fontSize: 10,
                          fontWeight: 700,
                        }}
                      />
                    )}

                    <ReferenceLine
                      y={trade.entryPrice}
                      stroke="#2563eb"
                      strokeDasharray="3 3"
                      strokeWidth={1.6}
                      label={{
                        value: `Entry ₹${trade.entryPrice.toFixed(2)}`,
                        position: 'insideTopRight',
                        fill: '#2563eb',
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />

                    {trade.exitPrice && trade.exitPrice > 0 && (
                      <ReferenceLine
                        y={trade.exitPrice}
                        stroke="#6366f1"
                        strokeDasharray="2 2"
                        strokeWidth={1.5}
                        label={{
                          value: `Exit ₹${trade.exitPrice.toFixed(2)}`,
                          position: 'insideBottomRight',
                          fill: '#4f46e5',
                          fontSize: 10,
                          fontWeight: 700,
                        }}
                      />
                    )}

                    <Area
                      type="monotone"
                      dataKey="premium"
                      stroke={strokeColor}
                      strokeWidth={2}
                      fill="url(#optTradePremGrad)"
                      isAnimationActive={false}
                      dot={false}
                      activeDot={{ r: 4, strokeWidth: 2 }}
                    />

                    {entryPoint && (
                      <ReferenceDot
                        x={entryPoint.label}
                        y={entryPoint.premium}
                        r={5}
                        fill="#2563eb"
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    )}

                    {exitPoint && (
                      <ReferenceDot
                        x={exitPoint.label}
                        y={exitPoint.premium}
                        r={5}
                        fill="#6366f1"
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        )}

        {viewMode === 'payoff' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-blue-600 inline-block" />
                  <strong className="text-slate-700 dark:text-slate-200">Expiry Payoff (₹)</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-emerald-500 inline-block" />
                  <strong className="text-slate-700 dark:text-slate-200">Live T+0 Curve (₹)</strong>
                </span>
              </div>
              <span className="font-mono tabular-nums">
                Strike {trade.strike.toLocaleString('en-IN')} · Breakeven {breakeven.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
              </span>
            </div>

            <div className="h-[300px] sm:h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={payoffSeries}
                  margin={{ top: 14, right: 20, left: 8, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id="optPayoffFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.16} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="currentColor"
                    className="text-slate-200/70 dark:text-slate-800"
                  />
                  <XAxis
                    dataKey="spot"
                    type="number"
                    domain={['dataMin', 'dataMax']}
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => Math.round(v).toLocaleString('en-IN')}
                  />
                  <YAxis
                    orientation="right"
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    tickLine={false}
                    axisLine={false}
                    width={64}
                    tickFormatter={(v: number) =>
                      `${v >= 0 ? '+' : '-'}₹${Math.abs(v) >= 1000 ? `${(Math.abs(v) / 1000).toFixed(1)}k` : Math.abs(v)}`
                    }
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const pt = payload[0].payload as PayoffPoint;
                      return (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-lg px-3 py-2 text-xs space-y-1 font-mono tabular-nums">
                          <div className="font-sans font-bold text-slate-900 dark:text-white">
                            {trade.underlying} Spot: {pt.spot.toLocaleString('en-IN')}
                          </div>
                          <div className="flex items-center justify-between gap-4">
                            <span className="font-sans text-slate-500">At Expiry</span>
                            <span
                              className={`font-bold ${
                                pt.expiryPnl >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {fmtSignedInr(pt.expiryPnl, 0)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-4">
                            <span className="font-sans text-slate-500">Live T+0 Est.</span>
                            <span
                              className={`font-bold ${
                                pt.livePnl >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {fmtSignedInr(pt.livePnl, 0)}
                            </span>
                          </div>
                        </div>
                      );
                    }}
                  />

                  <ReferenceLine y={0} stroke="#64748b" strokeWidth={1.2} />
                  <ReferenceLine
                    x={activeSpot}
                    stroke="#0ea5e9"
                    strokeDasharray="4 3"
                    label={{
                      value: `Spot ${Math.round(activeSpot)}`,
                      position: 'top',
                      fill: '#0284c7',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                  <ReferenceLine
                    x={breakeven}
                    stroke="#f59e0b"
                    strokeDasharray="3 3"
                    label={{
                      value: `BE ${Math.round(breakeven)}`,
                      position: 'insideTopRight',
                      fill: '#d97706',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />

                  <Area
                    type="monotone"
                    dataKey="expiryPnl"
                    stroke="#2563eb"
                    strokeWidth={2}
                    fill="url(#optPayoffFill)"
                    isAnimationActive={false}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="livePnl"
                    stroke="#10b981"
                    strokeWidth={2}
                    strokeDasharray="4 2"
                    isAnimationActive={false}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Max Profit</div>
                <div className="text-xs font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {maxProfitLabel}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Max Loss</div>
                <div className="text-xs font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                  {maxLossLabel}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Breakeven</div>
                <div className="text-xs font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {breakeven.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Distance to BE</div>
                <div className="text-xs font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5 flex items-center gap-1">
                  {activeSpot >= breakeven ? (
                    <TrendingUp className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <TrendingDown className="w-3 h-3 text-rose-500" />
                  )}
                  <span>
                    {activeSpot > 0
                      ? `${(((breakeven - activeSpot) / activeSpot) * 100 >= 0 ? '+' : '')}${(((breakeven - activeSpot) / activeSpot) * 100).toFixed(2)}%`
                      : '—'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {viewMode === 'underlying' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Underlying Spot Reference for {trade.underlying} {trade.strike.toLocaleString('en-IN')} {trade.type}
              </span>
              <div className="flex flex-wrap items-center gap-x-3 font-mono tabular-nums text-[11px]">
                <span className="text-slate-600 dark:text-slate-300">
                  Strike <strong>{trade.strike.toLocaleString('en-IN')}</strong>
                </span>
                <span className="text-amber-600 dark:text-amber-400">
                  Breakeven <strong>{breakeven.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</strong>
                </span>
                {trade.spotAtEntry && (
                  <span className="text-blue-600 dark:text-blue-400">
                    Entry Spot <strong>{trade.spotAtEntry.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</strong>
                  </span>
                )}
              </div>
            </div>
            <TradingViewCandleChart
              symbol={trade.underlying}
              market={marketForSymbol(trade.underlying)}
              spotPrice={activeSpot}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export const OptionTradeChartModal: React.FC<OptionTradeChartProps> = (props) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={props.onClose}
    >
      <div
        className="w-full max-w-4xl my-auto shadow-2xl rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <OptionTradeChart {...props} />
      </div>
    </div>
  );
};
