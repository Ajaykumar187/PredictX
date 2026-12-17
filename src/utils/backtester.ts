import { IndicatorData } from '../types';

export interface BacktestCostConfig {
  brokeragePct?: number;
  sttPct?: number;
  sttSellOnly?: boolean;
  slippagePct?: number;
  exchangeAndStampPct?: number;
  flatPerOrder?: number;
}

export type BacktestCostPresetId = 'delivery' | 'intraday' | 'us' | 'zero' | 'custom';

export const BACKTEST_COST_PRESETS: Record<
  Exclude<BacktestCostPresetId, 'custom'>,
  { label: string; description: string; config: Required<BacktestCostConfig> }
> = {
  delivery: {
    label: 'Indian Equity Delivery',
    description: '0% brokerage, 0.10% STT (buy+sell), 0.05% slippage, 0.015% stamp/exchange',
    config: {
      brokeragePct: 0,
      sttPct: 0.1,
      sttSellOnly: false,
      slippagePct: 0.05,
      exchangeAndStampPct: 0.015,
      flatPerOrder: 0,
    },
  },
  intraday: {
    label: 'Indian Intraday / Active',
    description: '0.03% brokerage (cap ₹20), 0.025% STT sell-side, 0.05% slippage, 0.01% fees',
    config: {
      brokeragePct: 0.03,
      sttPct: 0.025,
      sttSellOnly: true,
      slippagePct: 0.05,
      exchangeAndStampPct: 0.01,
      flatPerOrder: 20,
    },
  },
  us: {
    label: 'US Equity',
    description: '0% commission, 0.002% regulatory sell fee, 0.05% slippage',
    config: {
      brokeragePct: 0,
      sttPct: 0.002,
      sttSellOnly: true,
      slippagePct: 0.05,
      exchangeAndStampPct: 0,
      flatPerOrder: 0,
    },
  },
  zero: {
    label: 'Zero Cost (Ideal)',
    description: 'No brokerage, taxes, or slippage',
    config: {
      brokeragePct: 0,
      sttPct: 0,
      sttSellOnly: false,
      slippagePct: 0,
      exchangeAndStampPct: 0,
      flatPerOrder: 0,
    },
  },
};

export interface BacktestTrade {
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  returnPct: number;
  grossReturnPct?: number;
  feesPaid?: number;
  netPnlAmount?: number;
  type: 'LONG';
}

export interface BacktestResult {
  equityCurve: Array<{ date: string; equity: number; grossEquity: number; buyHold: number }>;
  trades: BacktestTrade[];
  totalReturnPct: number;
  grossTotalReturnPct: number;
  buyHoldReturnPct: number;
  maxDrawdownPct: number;
  numTrades: number;
  winRatePct: number;
  finalEquity: number;
  grossFinalEquity: number;
  totalCostsPaid: number;
  costDragPct: number;
}

function normalizeCosts(costs?: BacktestCostConfig): Required<BacktestCostConfig> {
  return {
    brokeragePct: Math.max(0, Number(costs?.brokeragePct) || 0),
    sttPct: Math.max(0, Number(costs?.sttPct) || 0),
    sttSellOnly: Boolean(costs?.sttSellOnly),
    slippagePct: Math.max(0, Number(costs?.slippagePct) || 0),
    exchangeAndStampPct: Math.max(0, Number(costs?.exchangeAndStampPct) || 0),
    flatPerOrder: Math.max(0, Number(costs?.flatPerOrder) || 0),
  };
}

function computeSideFee(notional: number, side: 'BUY' | 'SELL', c: Required<BacktestCostConfig>): { fee: number; slippageCost: number } {
  const pctBrokerage = (notional * c.brokeragePct) / 100;
  const brokerage =
    c.flatPerOrder > 0 && c.brokeragePct > 0
      ? Math.min(c.flatPerOrder, pctBrokerage)
      : c.flatPerOrder > 0
        ? Math.min(c.flatPerOrder, notional * 0.25)
        : pctBrokerage;
  const applyStt = side === 'SELL' || !c.sttSellOnly;
  const stt = applyStt ? (notional * c.sttPct) / 100 : 0;
  const exch = (notional * c.exchangeAndStampPct) / 100;
  const slippageCost = (notional * c.slippagePct) / 100;
  return { fee: brokerage + stt + exch, slippageCost };
}

function runSignalBacktest(
  df: IndicatorData[],
  initialCapital: number,
  costs: BacktestCostConfig | undefined,
  wantsLongAt: (index: number) => boolean
): BacktestResult {
  const n = df.length;
  if (n === 0) {
    return {
      equityCurve: [],
      trades: [],
      totalReturnPct: 0,
      grossTotalReturnPct: 0,
      buyHoldReturnPct: 0,
      maxDrawdownPct: 0,
      numTrades: 0,
      winRatePct: 0,
      finalEquity: initialCapital,
      grossFinalEquity: initialCapital,
      totalCostsPaid: 0,
      costDragPct: 0,
    };
  }

  const c = normalizeCosts(costs);
  const startPrice = df[0].close > 0 ? df[0].close : 1;

  // Net portfolio (with transaction costs + slippage)
  let cash = initialCapital;
  let shares = 0;
  let entryRawPrice = 0;
  let entryExecPrice = 0;
  let entryDate = '';
  let entryCapitalDeployed = 0;
  let entryFeesPaid = 0;
  let totalCostsPaid = 0;

  // Gross portfolio (zero costs baseline for exact cost-drag comparison)
  let grossCash = initialCapital;
  let grossShares = 0;

  const trades: BacktestTrade[] = [];
  const equityCurve: Array<{ date: string; equity: number; grossEquity: number; buyHold: number }> = [];

  for (let i = 0; i < n; i++) {
    const cur = df[i];
    const wantLong = wantsLongAt(i);
    const price = cur.close > 0 ? cur.close : startPrice;

    if (wantLong && shares === 0 && cash > 0) {
      const slippageRate = c.slippagePct / 100;
      const execPrice = price * (1 + slippageRate);
      // Estimate fee from full cash allocation, then deduct before buying shares
      const est = computeSideFee(cash, 'BUY', c);
      const buyNotional = Math.max(0, cash - est.fee);
      const actualBuyFee = est.fee;
      const slipCost = buyNotional - buyNotional / (1 + slippageRate);

      shares = buyNotional / execPrice;
      entryCapitalDeployed = cash;
      entryFeesPaid = actualBuyFee + slipCost;
      totalCostsPaid += actualBuyFee + slipCost;
      cash = 0;
      entryRawPrice = price;
      entryExecPrice = execPrice;
      entryDate = cur.date;

      grossShares = grossCash / price;
      grossCash = 0;
    } else if (!wantLong && shares > 0) {
      const slippageRate = c.slippagePct / 100;
      const execPrice = price * (1 - slippageRate);
      const rawProceeds = shares * price;
      const execProceeds = shares * execPrice;
      const slipCost = Math.max(0, rawProceeds - execProceeds);
      const { fee: exitFee } = computeSideFee(execProceeds, 'SELL', c);
      const netProceeds = Math.max(0, execProceeds - exitFee);
      const tradeFees = entryFeesPaid + exitFee + slipCost;
      totalCostsPaid += exitFee + slipCost;

      const netPnlAmount = netProceeds - entryCapitalDeployed;
      const netRetPct =
        entryCapitalDeployed > 0 ? (netPnlAmount / entryCapitalDeployed) * 100 : 0;
      const grossRetPct =
        entryRawPrice > 0 ? ((price - entryRawPrice) / entryRawPrice) * 100 : 0;

      cash = netProceeds;
      trades.push({
        entryDate,
        exitDate: cur.date,
        entryPrice: parseFloat(entryExecPrice.toFixed(2)),
        exitPrice: parseFloat(execPrice.toFixed(2)),
        returnPct: parseFloat(netRetPct.toFixed(2)),
        grossReturnPct: parseFloat(grossRetPct.toFixed(2)),
        feesPaid: parseFloat(tradeFees.toFixed(2)),
        netPnlAmount: parseFloat(netPnlAmount.toFixed(2)),
        type: 'LONG',
      });
      shares = 0;
      entryFeesPaid = 0;

      grossCash = grossShares * price;
      grossShares = 0;
    }

    const currentEquity = cash + shares * price;
    const currentGrossEquity = grossCash + grossShares * price;
    const currentBuyHold = (price / startPrice) * initialCapital;
    equityCurve.push({
      date: cur.date,
      equity: parseFloat(currentEquity.toFixed(2)),
      grossEquity: parseFloat(currentGrossEquity.toFixed(2)),
      buyHold: parseFloat(currentBuyHold.toFixed(2)),
    });
  }

  if (shares > 0) {
    const lastBar = df[n - 1];
    const price = lastBar.close > 0 ? lastBar.close : startPrice;
    const execPrice = price * (1 - c.slippagePct / 100);
    const grossProceeds = shares * execPrice;
    const netRetPct =
      entryCapitalDeployed > 0
        ? ((grossProceeds - entryCapitalDeployed) / entryCapitalDeployed) * 100
        : 0;
    const grossRetPct =
      entryRawPrice > 0 ? ((price - entryRawPrice) / entryRawPrice) * 100 : 0;
    trades.push({
      entryDate,
      exitDate: lastBar.date,
      entryPrice: parseFloat(entryExecPrice.toFixed(2)),
      exitPrice: parseFloat(execPrice.toFixed(2)),
      returnPct: parseFloat(netRetPct.toFixed(2)),
      grossReturnPct: parseFloat(grossRetPct.toFixed(2)),
      feesPaid: parseFloat(entryFeesPaid.toFixed(2)),
      netPnlAmount: parseFloat((grossProceeds - entryCapitalDeployed).toFixed(2)),
      type: 'LONG',
    });
  }

  const finalEquity = equityCurve[equityCurve.length - 1]?.equity ?? initialCapital;
  const grossFinalEquity = equityCurve[equityCurve.length - 1]?.grossEquity ?? initialCapital;
  const totalReturnPct = parseFloat((((finalEquity - initialCapital) / initialCapital) * 100).toFixed(2));
  const grossTotalReturnPct = parseFloat((((grossFinalEquity - initialCapital) / initialCapital) * 100).toFixed(2));
  const buyHoldReturnPct = parseFloat((((df[n - 1].close - startPrice) / startPrice) * 100).toFixed(2));
  const costDragPct = parseFloat((grossTotalReturnPct - totalReturnPct).toFixed(2));

  let peak = initialCapital;
  let maxDd = 0;
  for (const pt of equityCurve) {
    if (pt.equity > peak) peak = pt.equity;
    const dd = (pt.equity - peak) / peak;
    if (dd < maxDd) maxDd = dd;
  }
  const maxDrawdownPct = parseFloat((Math.abs(maxDd) * 100).toFixed(2));

  const wins = trades.filter((t) => t.returnPct > 0);
  const winRatePct = trades.length > 0 ? parseFloat(((wins.length / trades.length) * 100).toFixed(1)) : 0;

  return {
    equityCurve,
    trades,
    totalReturnPct,
    grossTotalReturnPct,
    buyHoldReturnPct,
    maxDrawdownPct,
    numTrades: trades.length,
    winRatePct,
    finalEquity: parseFloat(finalEquity.toFixed(2)),
    grossFinalEquity: parseFloat(grossFinalEquity.toFixed(2)),
    totalCostsPaid: parseFloat(totalCostsPaid.toFixed(2)),
    costDragPct,
  };
}

function computeSmaSeries(closes: number[], period: number): Array<number | undefined> {
  const p = Math.max(1, Math.round(period));
  const out: Array<number | undefined> = new Array(closes.length).fill(undefined);
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= p) sum -= closes[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

function computeEmaSeries(values: number[], period: number): number[] {
  const p = Math.max(1, Math.round(period));
  const k = 2 / (p + 1);
  const out: number[] = new Array(values.length);
  let ema = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function backtestSMACrossover(
  df: IndicatorData[],
  fastPeriod: number = 20,
  slowPeriod: number = 50,
  initialCapital: number = 100000,
  costs?: BacktestCostConfig
): BacktestResult {
  const closes = df.map((b) => b.close);
  const usePrecomputed = fastPeriod === 20 && slowPeriod === 50;
  const fastSeries = usePrecomputed ? null : computeSmaSeries(closes, fastPeriod);
  const slowSeries = usePrecomputed ? null : computeSmaSeries(closes, slowPeriod);

  return runSignalBacktest(df, initialCapital, costs, (i) => {
    const cur = df[i];
    const fastSMA = (fastSeries ? fastSeries[i] : cur.sma20) ?? cur.close;
    const slowSMA = (slowSeries ? slowSeries[i] : cur.sma50) ?? cur.close;
    return fastSMA > slowSMA;
  });
}

export function backtestRSIStrategy(
  df: IndicatorData[],
  oversold: number = 30,
  overbought: number = 70,
  initialCapital: number = 100000,
  costs?: BacktestCostConfig
): BacktestResult {
  let holding = false;
  return runSignalBacktest(df, initialCapital, costs, (i) => {
    const rsi = df[i].rsi14 ?? 50;
    if (!holding && rsi < oversold) holding = true;
    else if (holding && rsi > overbought) holding = false;
    return holding;
  });
}

export function backtestMACDStrategy(
  df: IndicatorData[],
  fastPeriod: number = 12,
  slowPeriod: number = 26,
  signalPeriod: number = 9,
  initialCapital: number = 100000,
  costs?: BacktestCostConfig
): BacktestResult {
  if (df.length === 0) return runSignalBacktest(df, initialCapital, costs, () => false);
  const closes = df.map((b) => b.close);
  const fastEma = computeEmaSeries(closes, Math.max(2, fastPeriod));
  const slowEma = computeEmaSeries(closes, Math.max(fastPeriod + 1, slowPeriod));
  const macdLine = fastEma.map((f, i) => f - slowEma[i]);
  const sigK = 2 / (Math.max(2, signalPeriod) + 1);
  const signalLine = new Array<number>(df.length).fill(0);
  const warmup = Math.max(2, slowPeriod);
  let sig = 0;
  for (let i = 0; i < df.length; i++) {
    if (i <= warmup) {
      sig = macdLine[i];
    } else {
      sig = macdLine[i] * sigK + sig * (1 - sigK);
    }
    signalLine[i] = sig;
  }

  let holding = false;
  return runSignalBacktest(df, initialCapital, costs, (i) => {
    if (i < warmup) return false;
    const bull = macdLine[i] > signalLine[i];
    const bear = macdLine[i] < signalLine[i];
    if (!holding && bull) holding = true;
    else if (holding && bear) holding = false;
    return holding;
  });
}

export function backtestBollingerStrategy(
  df: IndicatorData[],
  period: number = 20,
  stdDevMult: number = 2,
  initialCapital: number = 100000,
  costs?: BacktestCostConfig
): BacktestResult {
  const p = Math.max(5, Math.round(period));
  const mult = Math.max(0.5, stdDevMult);
  const upper = new Array<number | undefined>(df.length).fill(undefined);
  const lower = new Array<number | undefined>(df.length).fill(undefined);

  for (let i = p - 1; i < df.length; i++) {
    let sum = 0;
    for (let j = i - p + 1; j <= i; j++) sum += df[j].close;
    const mean = sum / p;
    let variance = 0;
    for (let j = i - p + 1; j <= i; j++) variance += Math.pow(df[j].close - mean, 2);
    const sd = Math.sqrt(variance / p);
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }

  let holding = false;
  return runSignalBacktest(df, initialCapital, costs, (i) => {
    const lo = lower[i];
    const up = upper[i];
    if (lo === undefined || up === undefined) return false;
    const close = df[i].close;
    // Mean-reversion: buy on lower-band dip, exit on upper-band touch
    if (!holding && close <= lo) holding = true;
    else if (holding && close >= up) holding = false;
    return holding;
  });
}

export function backtestSupertrendStrategy(
  df: IndicatorData[],
  atrPeriod: number = 10,
  multiplier: number = 3,
  initialCapital: number = 100000,
  costs?: BacktestCostConfig
): BacktestResult {
  const n = df.length;
  if (n === 0) return runSignalBacktest(df, initialCapital, costs, () => false);
  const p = Math.max(3, Math.round(atrPeriod));
  const mult = Math.max(0.5, multiplier);

  const tr = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    tr[i] = Math.max(
      df[i].high - df[i].low,
      Math.abs(df[i].high - df[i - 1].close),
      Math.abs(df[i].low - df[i - 1].close)
    );
  }

  const atr = new Array<number | undefined>(n).fill(undefined);
  let acc = 0;
  for (let i = 1; i < n; i++) {
    if (i < p) {
      acc += tr[i];
    } else if (i === p) {
      acc = (acc + tr[i]) / p;
      atr[i] = acc;
    } else {
      acc = (acc * (p - 1) + tr[i]) / p;
      atr[i] = acc;
    }
  }

  const trendUp = new Array<boolean>(n).fill(false);
  let finalUpper = 0;
  let finalLower = 0;
  let dirUp = true;
  for (let i = 1; i < n; i++) {
    const a = atr[i];
    if (a === undefined) continue;
    const hl2 = (df[i].high + df[i].low) / 2;
    const basicUpper = hl2 + mult * a;
    const basicLower = hl2 - mult * a;
    if (atr[i - 1] === undefined) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      dirUp = df[i].close >= hl2;
    } else {
      const prevClose = df[i - 1].close;
      finalUpper = basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper;
      finalLower = basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower;
      if (dirUp && df[i].close < finalLower) dirUp = false;
      else if (!dirUp && df[i].close > finalUpper) dirUp = true;
    }
    trendUp[i] = dirUp;
  }

  return runSignalBacktest(df, initialCapital, costs, (i) => trendUp[i]);
}
