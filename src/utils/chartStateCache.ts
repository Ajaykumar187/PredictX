import type { AnalysisResult, MarketType } from '../types';
import { ensureCurrencyFmt } from './marketData';

export type ChartTimeframe = 'Daily' | 'Weekly' | 'Monthly';
export type ChartDisplayType = 'Candlestick' | 'Line';
export type ChartOscillatorType = 'RSI' | 'MACD';

export interface SavedChartViewState {
  timeframe: ChartTimeframe;
  chartType: ChartDisplayType;
  overlays: string[];
  oscillator: ChartOscillatorType;
  scrollY: number;
  pinnedDate?: string | null;
}

export interface ChartRedirectExplainPayload {
  userQuery: string;
  targetSymbol?: string;
  targetMarket?: MarketType;
  language?: string;
  mode?: 'overview' | 'patterns';
  promptOverride?: string;
  ts: number;
}

export const CHART_REDIRECT_EXPLAIN_EVENT = 'predictx:chart-redirect-explain';

const CHART_STATE_STORAGE_KEY = 'predictx_chart_view_state_v1';

export const DEFAULT_CHART_VIEW_STATE: SavedChartViewState = {
  timeframe: 'Daily',
  chartType: 'Candlestick',
  overlays: ['SMA20', 'SMA50', 'Bollinger Bands'],
  oscillator: 'RSI',
  scrollY: 0,
  pinnedDate: null,
};

interface StoredChartMap {
  last?: SavedChartViewState;
  byStock: Record<string, SavedChartViewState>;
}

const memoryChartStore: StoredChartMap = {
  byStock: {},
};

const analysisMemoryCache = new Map<string, AnalysisResult>();
const MAX_CACHED_ANALYSES = 12;

function makeStockKey(symbol?: string, market?: string): string {
  const sym = (symbol || '').trim().toUpperCase();
  const mkt = (market || 'NSE').trim().toUpperCase();
  return sym ? `${sym}:${mkt}` : '__default__';
}

function readStoredChartMap(): StoredChartMap {
  if (typeof sessionStorage === 'undefined') return memoryChartStore;
  try {
    const raw = sessionStorage.getItem(CHART_STATE_STORAGE_KEY);
    if (!raw) return memoryChartStore;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        last: parsed.last || memoryChartStore.last,
        byStock: { ...(parsed.byStock || {}), ...memoryChartStore.byStock },
      };
    }
  } catch {
  }
  return memoryChartStore;
}

function writeStoredChartMap(map: StoredChartMap): void {
  memoryChartStore.last = map.last;
  memoryChartStore.byStock = map.byStock;
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(CHART_STATE_STORAGE_KEY, JSON.stringify(map));
  } catch {
  }
}

export function getChartViewState(symbol?: string, market?: string): SavedChartViewState {
  const map = readStoredChartMap();
  const key = makeStockKey(symbol, market);
  const found = map.byStock[key] || map.last;
  if (!found) {
    return { ...DEFAULT_CHART_VIEW_STATE, overlays: [...DEFAULT_CHART_VIEW_STATE.overlays] };
  }
  return {
    timeframe: found.timeframe === 'Weekly' || found.timeframe === 'Monthly' ? found.timeframe : 'Daily',
    chartType: found.chartType === 'Line' ? 'Line' : 'Candlestick',
    overlays: Array.isArray(found.overlays) ? [...found.overlays] : [...DEFAULT_CHART_VIEW_STATE.overlays],
    oscillator: found.oscillator === 'MACD' ? 'MACD' : 'RSI',
    scrollY: typeof found.scrollY === 'number' && Number.isFinite(found.scrollY) ? Math.max(0, found.scrollY) : 0,
    pinnedDate: typeof found.pinnedDate === 'string' ? found.pinnedDate : null,
  };
}

export function saveChartViewState(
  symbol: string | undefined,
  market: string | undefined,
  patch: Partial<SavedChartViewState>
): SavedChartViewState {
  const map = readStoredChartMap();
  const key = makeStockKey(symbol, market);
  const prev = getChartViewState(symbol, market);
  const next: SavedChartViewState = {
    ...prev,
    ...patch,
    overlays: patch.overlays ? [...patch.overlays] : prev.overlays,
  };
  map.byStock[key] = next;
  map.last = next;

  const keys = Object.keys(map.byStock);
  if (keys.length > 20) {
    for (const oldKey of keys.slice(0, keys.length - 20)) {
      if (oldKey !== key) delete map.byStock[oldKey];
    }
  }

  writeStoredChartMap(map);
  return next;
}

export function cacheStockAnalysis(result: AnalysisResult | null | undefined): void {
  if (!result || !result.displaySymbol) return;
  const key = makeStockKey(result.displaySymbol, result.market);
  if (analysisMemoryCache.has(key)) {
    analysisMemoryCache.delete(key);
  }
  analysisMemoryCache.set(key, result);
  if (analysisMemoryCache.size > MAX_CACHED_ANALYSES) {
    const oldest = analysisMemoryCache.keys().next().value;
    if (oldest) analysisMemoryCache.delete(oldest);
  }
}

export function getCachedStockAnalysis(symbol: string, market: MarketType): AnalysisResult | null {
  const key = makeStockKey(symbol, market);
  const hit = analysisMemoryCache.get(key);
  return hit ? ensureCurrencyFmt(hit) : null;
}

export function dispatchChartRedirectExplain(payload: Omit<ChartRedirectExplainPayload, 'ts'>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ChartRedirectExplainPayload>(CHART_REDIRECT_EXPLAIN_EVENT, {
      detail: { ...payload, ts: Date.now() },
    })
  );
}
