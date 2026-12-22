import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { generateOptionChain } from '../utils/greeks';
import * as stockApi from '../utils/stockApi';
import { fetchLiveQuote, fetchLiveOptionChain } from '../utils/stockApi';
import type { LiveOptionChainResponse } from '../utils/stockApi';
import type { MarketType } from '../types';
import { derivePositions, getOrders, subscribeOrders } from '../utils/paperTrades';
import { NseOptionChainTable } from '../components/NseOptionChainTable';
import {
  Layers,
  RefreshCw,
  AlertTriangle,
  Pause,
  Play,
} from 'lucide-react';

interface InstrumentMeta {
  ticker: string;
  name: string;
  market: MarketType;
  exchange: 'NSE' | 'BSE' | 'COMMODITY';
  lotSize: number;
  step: number;
}

const INSTRUMENT_CONFIG: Record<string, InstrumentMeta> = {
  NIFTY: { ticker: '^NSEI', name: 'NIFTY 50', market: 'INDEX', exchange: 'NSE', lotSize: 65, step: 50 },
  BANKNIFTY: { ticker: '^NSEBANK', name: 'BANK NIFTY', market: 'INDEX', exchange: 'NSE', lotSize: 30, step: 100 },
  FINNIFTY: { ticker: 'NIFTY_FIN_SERVICE.NS', name: 'FIN NIFTY', market: 'INDEX', exchange: 'NSE', lotSize: 60, step: 50 },
  MIDCPNIFTY: { ticker: 'MIDCPNIFTY', name: 'MIDCAP NIFTY', market: 'INDEX', exchange: 'NSE', lotSize: 120, step: 25 },
  SENSEX: { ticker: '^BSESN', name: 'BSE SENSEX', market: 'INDEX', exchange: 'BSE', lotSize: 25, step: 100 },
  RELIANCE: { ticker: 'RELIANCE.NS', name: 'Reliance Industries', market: 'NSE', exchange: 'NSE', lotSize: 500, step: 20 },
  TCS: { ticker: 'TCS.NS', name: 'Tata Consultancy', market: 'NSE', exchange: 'NSE', lotSize: 225, step: 50 },
  INFY: { ticker: 'INFY.NS', name: 'Infosys Limited', market: 'NSE', exchange: 'NSE', lotSize: 400, step: 20 },
  GOLD: { ticker: 'GC=F', name: 'Gold Futures', market: 'US', exchange: 'COMMODITY', lotSize: 100, step: 25 },
  SILVER: { ticker: 'SI=F', name: 'Silver Futures', market: 'US', exchange: 'COMMODITY', lotSize: 30, step: 0.5 },
  CRUDEOIL: { ticker: 'CL=F', name: 'Crude Oil Futures', market: 'US', exchange: 'COMMODITY', lotSize: 100, step: 1 },
  NATURALGAS: { ticker: 'NG=F', name: 'Natural Gas Futures', market: 'US', exchange: 'COMMODITY', lotSize: 1250, step: 0.1 },
};

const AVAILABLE_SYMBOLS = Object.entries(INSTRUMENT_CONFIG).map(([symbol, meta]) => ({
  symbol,
  name: meta.name,
}));

const REFRESH_MS = 3_000;

const nowTime = () =>
  new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const OptionAnalyzerPage: React.FC = () => {
  const [indexName, setIndexName] = useState<string>('NIFTY');
  const [spot, setSpot] = useState<number>(0);
  const [spotChange, setSpotChange] = useState<number>(0);
  const [spotChangePct, setSpotChangePct] = useState<number>(0);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLiveActive, setIsLiveActive] = useState<boolean>(true);
  const [liveChainData, setLiveChainData] = useState<LiveOptionChainResponse | null>(null);
  const [selectedExpiry, setSelectedExpiry] = useState<string>('');
  const [loadFailed, setLoadFailed] = useState<boolean>(false);
  const [failReason, setFailReason] = useState<string>('');
  const [strikes, setStrikes] = useState<number>(10);
  const [openStrikes, setOpenStrikes] = useState<number[]>(() =>
    Array.from(
      new Set(
        derivePositions(getOrders())
          .filter((p) => p.qty !== 0 && p.underlying === 'NIFTY')
          .map((p) => p.strike)
      )
    )
  );

  const config = INSTRUMENT_CONFIG[indexName] || INSTRUMENT_CONFIG.NIFTY;
  const requestId = useRef(0);
  const inFlightRef = useRef(false);
  const selectedExpiryRef = useRef(selectedExpiry);
  selectedExpiryRef.current = selectedExpiry;
  const openStrikesRef = useRef<number[]>(openStrikes);
  openStrikesRef.current = openStrikes;

  useEffect(() => {
    const syncOpenStrikes = () => {
      const next = Array.from(
        new Set(
          derivePositions(getOrders())
            .filter((p) => p.qty !== 0 && p.underlying.toUpperCase() === indexName.toUpperCase())
            .map((p) => p.strike)
        )
      );
      openStrikesRef.current = next;
      setOpenStrikes(next);
    };
    syncOpenStrikes();
    return subscribeOrders(syncOpenStrikes);
  }, [indexName]);

  const loadLive = useCallback(
    async (opts?: { force?: boolean; expiryOverride?: string; silent?: boolean }) => {
      const force = Boolean(opts?.force);
      const silent = Boolean(opts?.silent);
      if (silent && inFlightRef.current) return;

      const myId = ++requestId.current;
      const targetExpiry =
        opts?.expiryOverride !== undefined ? opts.expiryOverride : selectedExpiryRef.current;

      inFlightRef.current = true;
      if (!silent) setIsLoading(true);
      try {
        const chainRes = await fetchLiveOptionChain(
          indexName,
          targetExpiry || undefined,
          strikes,
          force,
          openStrikesRef.current
        );

        if (myId !== requestId.current) return;

        if (chainRes && chainRes.chain && chainRes.chain.length > 0 && chainRes.spotPrice > 0) {
          setLiveChainData(chainRes);
          setSpot(chainRes.spotPrice);
          setSpotChange(Number.isFinite(chainRes.dayChange) ? chainRes.dayChange : 0);
          setSpotChangePct(Number.isFinite(chainRes.dayChangePerc) ? chainRes.dayChangePerc : 0);
          if (chainRes.currentExpiry && chainRes.currentExpiry !== selectedExpiryRef.current) {
            selectedExpiryRef.current = chainRes.currentExpiry;
            setSelectedExpiry(chainRes.currentExpiry);
          }
          setLastUpdated(nowTime());
          setLoadFailed(false);
          setFailReason('');
          return;
        }

        // Fallback: fetch live underlying quote directly if option chain endpoint returned empty
        setFailReason(stockApi.lastOptionChainError || 'Option chain feed temporarily unavailable');
        const liveData = await fetchLiveQuote(config.ticker, config.market);
        if (myId !== requestId.current) return;

        if (liveData && liveData.latestPrice && liveData.latestPrice > 0) {
          setSpot(liveData.latestPrice);
          setSpotChange(typeof liveData.change === 'number' ? liveData.change : 0);
          setSpotChangePct(typeof liveData.changePct === 'number' ? liveData.changePct : 0);
          setLastUpdated(nowTime());
          setLoadFailed(false);
        } else {
          setLoadFailed(true);
        }
      } catch (e) {
        if (myId !== requestId.current) return;
        console.warn('[OptionAnalyzer] Failed to fetch live option chain:', e);
        setLoadFailed(true);
        setFailReason('Could not reach live option chain API.');
      } finally {
        if (myId === requestId.current) {
          inFlightRef.current = false;
          if (!silent) setIsLoading(false);
        }
      }
    },
    [indexName, strikes, config.ticker, config.market]
  );

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const clearTimer = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (cancelled || !isLiveActive) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      timer = window.setTimeout(runPoll, REFRESH_MS);
    };

    const runPoll = async () => {
      if (cancelled || !isLiveActive) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      await loadLive({ force: false, silent: true });
      scheduleNext();
    };

    void loadLive({ force: false }).then(() => {
      scheduleNext();
    });

    const handleVisibilityOrFocus = () => {
      if (cancelled || !isLiveActive) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        clearTimer();
        return;
      }
      clearTimer();
      void loadLive({ force: true, silent: true }).then(() => {
        scheduleNext();
      });
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [isLiveActive, loadLive]);

  const handleSelectSymbol = (sym: string) => {
    if (sym === indexName) return;
    requestId.current += 1;
    inFlightRef.current = false;
    selectedExpiryRef.current = '';
    setSelectedExpiry('');
    setLiveChainData(null);
    setSpot(0);
    setSpotChange(0);
    setSpotChangePct(0);
    setLoadFailed(false);
    setFailReason('');
    setIndexName(sym);
  };

  const handleSelectExpiry = (exp: string) => {
    selectedExpiryRef.current = exp;
    setSelectedExpiry(exp);
    loadLive({ force: true, expiryOverride: exp });
  };

  const optionData = useMemo(() => {
    if (
      liveChainData &&
      liveChainData.symbol.toUpperCase() === indexName.toUpperCase() &&
      liveChainData.chain &&
      liveChainData.chain.length > 0
    ) {
      const isActuallyLive = Boolean(
        liveChainData.isLiveFeed === true ||
          (liveChainData.source &&
            /(Angel One|NSE India|Derivatives Live|Yahoo Finance Live)/.test(liveChainData.source))
      );
      return {
        chain: liveChainData.chain,
        atmStrike: liveChainData.atmStrike,
        pcr: liveChainData.pcr,
        maxPain: liveChainData.maxPain,
        summary: {
          pcr: liveChainData.pcr,
          maxPain: liveChainData.maxPain,
          totalCallOI: liveChainData.totalCallOI,
          totalPutOI: liveChainData.totalPutOI,
          totalCallChangeOI: liveChainData.totalCallChangeOI,
          totalPutChangeOI: liveChainData.totalPutChangeOI,
          aiSignal: liveChainData.aiSignal,
          source: liveChainData.source,
        },
        isLiveFeed: isActuallyLive,
      };
    }
    if (spot > 0) {
      const m = generateOptionChain(spot, indexName, strikes);
      return {
        chain: m.chain,
        atmStrike: m.atmStrike,
        pcr: m.pcr,
        maxPain: m.maxPain,
        isLiveFeed: false,
        summary: {
          pcr: m.pcr,
          maxPain: m.maxPain,
          totalCallOI: m.totalCallOI,
          totalPutOI: m.totalPutOI,
          totalCallChangeOI: m.totalCallChangeOI,
          totalPutChangeOI: m.totalPutChangeOI,
          aiSignal: m.aiSignal,
          source: 'Live Spot Model',
        },
      };
    }
    return null;
  }, [liveChainData, spot, indexName, strikes]);

  const feedLabel = liveChainData?.source || (config.exchange === 'COMMODITY' ? 'Commodity Futures Feed' : 'Live NSE Feed');

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                Live Option Chain ({config.exchange === 'COMMODITY' ? 'Commodities' : `${config.exchange} Derivatives`})
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span
                  className={`font-medium ${
                    optionData?.isLiveFeed === false
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {feedLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>NSE Indices, F&amp;O Stocks &amp; Commodities</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs shrink-0">
            <div className="text-right">
              <div className="text-[11px] text-slate-400">Last Synced</div>
              <div className="font-mono tabular-nums font-bold text-slate-700 dark:text-slate-300">
                {lastUpdated || 'Connecting...'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsLiveActive((prev) => !prev)}
              className={`px-2.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                isLiveActive
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isLiveActive ? 'Pause 3s auto-refresh' : 'Resume 3s auto-refresh'}
            >
              {isLiveActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isLiveActive ? 'Auto 3s' : 'Paused'}</span>
            </button>

            <button
              type="button"
              onClick={() => loadLive({ force: true })}
              disabled={isLoading}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
              title="Force Refresh Live Data"
              aria-label="Force refresh live option chain"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {(loadFailed || (optionData && !optionData.isLiveFeed)) && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {loadFailed
                ? failReason || 'Live option chain feed temporarily delayed.'
                : 'Live exchange option chain unavailable for this instrument — displaying Black-Scholes model estimate (not real exchange OI/prices).'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => loadLive({ force: true })}
            className="font-semibold underline whitespace-nowrap cursor-pointer"
          >
            Retry now
          </button>
        </div>
      )}

      {optionData ? (
        <NseOptionChainTable
          symbol={indexName}
          exchange={config.exchange}
          spotPrice={spot}
          dayChange={spotChange}
          dayChangePerc={spotChangePct}
          chain={optionData.chain}
          atmStrike={optionData.atmStrike}
          expiries={liveChainData?.expiries || []}
          currentExpiry={selectedExpiry || liveChainData?.currentExpiry || ''}
          onSelectExpiry={handleSelectExpiry}
          onSelectSymbol={handleSelectSymbol}
          availableSymbols={AVAILABLE_SYMBOLS}
          isLiveFeed={optionData.isLiveFeed}
          lotSize={liveChainData?.expiryLotSize || config.lotSize}
          pcr={optionData.pcr}
          maxPain={optionData.maxPain}
          summary={optionData.summary}
          strikes={strikes}
          onChangeStrikes={setStrikes}
          extraQuotes={liveChainData?.extraQuotes}
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {isLoading ? `Syncing live ${config.name} option chain...` : `Could not load ${config.name} option chain.`}
          </div>
          {!isLoading && (
            <button
              type="button"
              onClick={() => loadLive({ force: true })}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
            >
              Retry Live Sync
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default OptionAnalyzerPage;
