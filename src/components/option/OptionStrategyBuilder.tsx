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
} from 'recharts';
import {
  Plus,
  Trash2,
  TrendingUp,
  Layers,
  Target,
  Activity,
  Zap,
  CheckCircle2,
} from 'lucide-react';
import type { OptionChainRow } from '../../utils/greeks';
import {
  STRATEGY_PRESETS,
  buildStrategyPreset,
  evaluateOptionsStrategy,
  lookupOptionQuote,
  type OptionStrategyPresetId,
  type StrategyBuilderLeg,
} from '../../utils/optionsStrategy';
import { placeOrders } from '../../utils/paperTrades';

interface OptionStrategyBuilderProps {
  symbol: string;
  spotPrice: number;
  chain: OptionChainRow[];
  expiry: string;
  lotSize: number;
  onOrdersPlaced?: (message: string) => void;
}

const fmtInr = (val: number): string => {
  const abs = Math.abs(Math.round(val)).toLocaleString('en-IN');
  return `${val < 0 ? '-' : val > 0 ? '+' : ''}₹${abs}`;
};

const fmtCompact = (val: number | 'Unlimited'): string => {
  if (val === 'Unlimited') return 'Unlimited';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : val > 0 ? '+' : '';
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)}L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
};

export const OptionStrategyBuilder: React.FC<OptionStrategyBuilderProps> = ({
  symbol,
  spotPrice,
  chain,
  expiry,
  lotSize,
  onOrdersPlaced,
}) => {
  const [selectedPreset, setSelectedPreset] = useState<OptionStrategyPresetId>('iron-condor');
  const [daysToExpiry, setDaysToExpiry] = useState<number>(() => {
    if (!expiry) return 7;
    const ms = Date.parse(/^\d{4}-\d{2}-\d{2}/.test(expiry) ? `${expiry.slice(0, 10)}T15:30:00` : expiry) - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return 5;
    return Math.min(45, Math.max(1, Math.ceil(ms / 86400000)));
  });
  const [legs, setLegs] = useState<StrategyBuilderLeg[]>(() =>
    buildStrategyPreset('iron-condor', spotPrice || 24000, chain, 7)
  );
  const [deployedMsg, setDeployedMsg] = useState<string | null>(null);

  // Re-build preset when underlying symbol changes
  useEffect(() => {
    if (spotPrice > 0) {
      setLegs(buildStrategyPreset(selectedPreset, spotPrice, chain, daysToExpiry));
      setDeployedMsg(null);
    }
    // Only reset automatically when symbol or spot jumps cleanly on symbol switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  const availableStrikes = useMemo(
    () => Array.from(new Set(chain.map((r) => r.strike))).sort((a, b) => a - b),
    [chain]
  );

  const handleSelectPreset = (preset: OptionStrategyPresetId) => {
    setSelectedPreset(preset);
    setLegs(buildStrategyPreset(preset, spotPrice || 24000, chain, daysToExpiry));
    setDeployedMsg(null);
  };

  const updateLeg = (id: string, patch: Partial<StrategyBuilderLeg>) => {
    setLegs((prev) =>
      prev.map((leg) => {
        if (leg.id !== id) return leg;
        const next = { ...leg, ...patch };
        if (
          (patch.strike !== undefined || patch.type !== undefined) &&
          patch.premium === undefined
        ) {
          const q = lookupOptionQuote(chain, next.strike, next.type, spotPrice, daysToExpiry);
          next.premium = q.premium;
          next.ivPct = q.ivPct;
        }
        return next;
      })
    );
  };

  const handleAddLeg = () => {
    const atm = availableStrikes.length
      ? availableStrikes.reduce((best, s) =>
          Math.abs(s - spotPrice) < Math.abs(best - spotPrice) ? s : best
        )
      : Math.round(spotPrice / 50) * 50;
    const q = lookupOptionQuote(chain, atm, 'CE', spotPrice, daysToExpiry);
    setLegs((prev) => [
      ...prev,
      {
        id: `leg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        enabled: true,
        action: 'BUY',
        type: 'CE',
        strike: atm,
        lots: 1,
        premium: q.premium,
        ivPct: q.ivPct,
      },
    ]);
  };

  const handleRemoveLeg = (id: string) => {
    setLegs((prev) => prev.filter((l) => l.id !== id));
  };

  const evalResult = useMemo(
    () => evaluateOptionsStrategy(legs, spotPrice || 24000, lotSize, daysToExpiry),
    [legs, spotPrice, lotSize, daysToExpiry]
  );

  const presetInfo = STRATEGY_PRESETS.find((p) => p.id === selectedPreset);

  const handleDeployPaper = () => {
    const enabled = legs.filter((l) => l.enabled && l.lots > 0 && l.premium > 0);
    if (enabled.length === 0) return;
    placeOrders(
      enabled.map((l) => ({
        underlying: symbol,
        expiry: expiry || 'CURRENT',
        strike: l.strike,
        type: l.type,
        action: l.action,
        qty: l.lots * lotSize,
        price: l.premium,
        spotAtEntry: spotPrice,
        ivAtEntry: l.ivPct,
      }))
    );
    const msg = `Placed ${enabled.length} ${presetInfo?.name || 'Custom Strategy'} leg(s) on ${symbol} into Paper Trading.`;
    setDeployedMsg(msg);
    onOrdersPlaced?.(msg);
  };

  const activeLegCount = legs.filter((l) => l.enabled).length;

  return (
    <div className="p-4 sm:p-5 space-y-5 bg-slate-50/40 dark:bg-slate-950/60">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              Options Strategy Builder · {symbol}
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {presetInfo?.summary || 'Build multi-leg option payoffs using live chain premiums & IV.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
            <span className="text-slate-500 font-semibold">DTE</span>
            <input
              type="range"
              min={1}
              max={45}
              value={daysToExpiry}
              onChange={(e) => setDaysToExpiry(Number(e.target.value))}
              className="w-20 accent-blue-600 cursor-pointer"
            />
            <span className="font-mono font-bold text-slate-900 dark:text-white w-9 text-right">
              {daysToExpiry}d
            </span>
          </div>

          <button
            type="button"
            onClick={handleDeployPaper}
            disabled={activeLegCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Paper Trade ({activeLegCount} Legs)</span>
          </button>
        </div>
      </div>

      {deployedMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{deployedMsg}</span>
        </div>
      )}

      {/* Strategy Preset Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {STRATEGY_PRESETS.map((preset) => {
          const active = selectedPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset.id)}
              className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                active
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 shadow-xs'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className={`text-xs font-bold truncate ${active ? 'text-blue-700 dark:text-blue-300' : 'text-slate-800 dark:text-slate-100'}`}>
                {preset.name}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {preset.outlook}
              </div>
            </button>
          );
        })}
      </div>

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Max Profit</div>
          <div className="text-lg font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
            {fmtCompact(evalResult.maxProfit)}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Max Loss</div>
          <div className="text-lg font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
            {fmtCompact(evalResult.maxLoss)}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Target className="w-3 h-3 text-blue-500" />
            <span>Breakeven(s)</span>
          </div>
          <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1 truncate" title={evalResult.breakevens.join(', ')}>
            {evalResult.breakevens.length > 0
              ? evalResult.breakevens.map((b) => b.toLocaleString('en-IN')).join(' / ')
              : '—'}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Net {evalResult.netPremiumType === 'CREDIT' ? 'Credit' : evalResult.netPremiumType === 'DEBIT' ? 'Debit' : 'Premium'}
          </div>
          <div
            className={`text-lg font-black font-mono tabular-nums mt-0.5 ${
              evalResult.netPremium >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {fmtInr(evalResult.netPremium)}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Prob. of Profit</div>
          <div className="text-lg font-black font-mono tabular-nums text-cyan-600 dark:text-cyan-400 mt-0.5">
            {evalResult.probOfProfitPct.toFixed(1)}%
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Reward : Risk</div>
          <div className="text-lg font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {evalResult.riskRewardRatio !== null ? `${evalResult.riskRewardRatio}:1` : 'Open'}
          </div>
        </div>
      </div>

      {/* Chart + Legs Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Payoff Chart */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-500" />
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Expiry Payoff &amp; T+0 Curve
              </h4>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 bg-emerald-500 inline-block" /> On Expiry
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 bg-blue-500 border-b border-dashed inline-block" /> Today (T+0)
              </span>
              <span className="inline-flex items-center gap-1 font-mono">
                Spot: <b className="text-slate-800 dark:text-slate-200">{spotPrice.toLocaleString('en-IN')}</b>
              </span>
            </div>
          </div>

          <div className="h-72 sm:h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={evalResult.payoffCurve} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                <defs>
                  <linearGradient id="optProfitFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.38} />
                    <stop offset="100%" stopColor="#10b981" stopOpacity={0.04} />
                  </linearGradient>
                  <linearGradient id="optLossFill" x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0%" stopColor="#ef4444" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#ef4444" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" strokeOpacity={0.18} />
                <XAxis
                  dataKey="spot"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v) => Number(v).toLocaleString('en-IN')}
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                />
                <YAxis
                  tickFormatter={(v) =>
                    Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
                  }
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  width={48}
                />
                <Tooltip
                  formatter={(value: any, name: string) => [fmtInr(Number(value) || 0), name]}
                  labelFormatter={(label) => `Spot @ Expiry: ${Number(label).toLocaleString('en-IN')}`}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                />
                <ReferenceLine y={0} stroke="#64748b" strokeWidth={1.2} />
                {spotPrice > 0 && (
                  <ReferenceLine
                    x={spotPrice}
                    stroke="#f59e0b"
                    strokeDasharray="4 3"
                    label={{ value: 'Spot', position: 'top', fill: '#f59e0b', fontSize: 10 }}
                  />
                )}
                {evalResult.breakevens.map((be) => (
                  <ReferenceLine
                    key={be}
                    x={be}
                    stroke="#06b6d4"
                    strokeDasharray="3 3"
                    label={{ value: `BE ${be}`, position: 'insideBottomRight', fill: '#06b6d4', fontSize: 9 }}
                  />
                ))}
                <Area
                  type="linear"
                  dataKey="profitPos"
                  stroke="none"
                  fill="url(#optProfitFill)"
                  name="Profit Zone"
                  isAnimationActive={false}
                />
                <Area
                  type="linear"
                  dataKey="lossNeg"
                  stroke="none"
                  fill="url(#optLossFill)"
                  name="Loss Zone"
                  isAnimationActive={false}
                />
                <Line
                  type="linear"
                  dataKey="expiryPnl"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={false}
                  name="Expiry P&L"
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="t0Pnl"
                  stroke="#3b82f6"
                  strokeWidth={1.8}
                  strokeDasharray="4 4"
                  dot={false}
                  name="Today (T+0)"
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Net Portfolio Greeks */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
              <Activity className="w-3.5 h-3.5 text-purple-500" />
              Net Position Greeks:
            </span>
            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
              <span>
                Delta: <b className={evalResult.netGreeks.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{evalResult.netGreeks.delta}</b>
              </span>
              <span>
                Theta/day: <b className={evalResult.netGreeks.theta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{evalResult.netGreeks.theta}</b>
              </span>
              <span>
                Gamma: <b className="text-slate-800 dark:text-slate-200">{evalResult.netGreeks.gamma}</b>
              </span>
              <span>
                Vega: <b className="text-slate-800 dark:text-slate-200">{evalResult.netGreeks.vega}</b>
              </span>
            </div>
          </div>
        </div>

        {/* Editable Legs Panel */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Strategy Legs ({legs.length})
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                1 Lot = {lotSize} qty · Adjust strike, side, lots, or premium
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddLeg}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Leg</span>
            </button>
          </div>

          <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
            {legs.map((leg) => (
              <div
                key={leg.id}
                className={`p-2.5 rounded-xl border transition-opacity ${
                  leg.enabled
                    ? 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
                    : 'border-slate-200/60 dark:border-slate-800 opacity-55'
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={leg.enabled}
                    onChange={(e) => updateLeg(leg.id, { enabled: e.target.checked })}
                    aria-label="Toggle leg"
                    className="rounded accent-blue-600 cursor-pointer"
                  />

                  <button
                    type="button"
                    onClick={() => updateLeg(leg.id, { action: leg.action === 'BUY' ? 'SELL' : 'BUY' })}
                    className={`px-2 py-1 rounded-md text-[11px] font-black cursor-pointer ${
                      leg.action === 'BUY'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-rose-600 text-white'
                    }`}
                  >
                    {leg.action}
                  </button>

                  <button
                    type="button"
                    onClick={() => updateLeg(leg.id, { type: leg.type === 'CE' ? 'PE' : 'CE' })}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold border cursor-pointer ${
                      leg.type === 'CE'
                        ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300'
                    }`}
                  >
                    {leg.type}
                  </button>

                  {availableStrikes.length > 0 ? (
                    <select
                      value={availableStrikes.includes(leg.strike) ? leg.strike : ''}
                      onChange={(e) => updateLeg(leg.id, { strike: Number(e.target.value) })}
                      className="flex-1 min-w-[82px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-1 text-xs font-mono font-bold"
                    >
                      {!availableStrikes.includes(leg.strike) && (
                        <option value={leg.strike}>{leg.strike}</option>
                      )}
                      {availableStrikes.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="number"
                      value={leg.strike}
                      onChange={(e) => updateLeg(leg.id, { strike: Number(e.target.value) || 0 })}
                      className="w-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-xs font-mono font-bold"
                    />
                  )}

                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">Lots</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={leg.lots}
                      onChange={(e) => updateLeg(leg.id, { lots: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-1 text-xs font-mono font-bold text-center"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">₹</span>
                    <input
                      type="number"
                      min={0.05}
                      step={0.5}
                      value={leg.premium}
                      onChange={(e) => updateLeg(leg.id, { premium: Math.max(0.05, Number(e.target.value) || 0.05) })}
                      className="w-16 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-1 text-xs font-mono font-bold text-right"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveLeg(leg.id)}
                    aria-label="Remove leg"
                    className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}

            {legs.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                Select a preset above or click &ldquo;Add Leg&rdquo; to begin building a strategy.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
