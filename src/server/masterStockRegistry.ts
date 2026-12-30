import fs from 'node:fs';
import path from 'node:path';
import angelMapFallback from './angelMap.js';
import angelOptionsMap from './angelOptionsMap.js';
import { INDEX_CONSTITUENTS } from './constituents.js';

export interface MasterStockRecord {
  symbol: string;
  name: string;
  token: string;
  market: 'NSE' | 'BSE';
  ticker: string;
  isFno: boolean;
  segment: string;
  priorityTier: 1 | 2 | 3;
}

export interface MasterRegistrySnapshot {
  sourceFile: string;
  loadedFromDisk: boolean;
  loadedAt: string;
  totalNse: number;
  totalBse: number;
  totalEquities: number;
  totalFno: number;
  segmentCounts: Record<string, number>;
  equities: MasterStockRecord[];
  byNseSymbol: Map<string, MasterStockRecord>;
  byAnySymbol: Map<string, MasterStockRecord>;
  activeQuarterlyUniverse: MasterStockRecord[];
}

interface RawMasterMap {
  NSE?: Record<string, [string, string]>;
  BSE?: Record<string, [string, string]>;
  INDEX?: Record<string, [string, string]>;
}

const INDEX_UNDERLYINGS = new Set([
  'NIFTY',
  'BANKNIFTY',
  'FINNIFTY',
  'MIDCPNIFTY',
  'NIFTYNXT50',
  'SENSEX',
  'BANKEX',
]);

const NIFTY_SET = new Set((INDEX_CONSTITUENTS.NIFTY || []).map((s) => s.trim().toUpperCase()));
const BANKNIFTY_SET = new Set((INDEX_CONSTITUENTS.BANKNIFTY || []).map((s) => s.trim().toUpperCase()));
const FINNIFTY_SET = new Set((INDEX_CONSTITUENTS.FINNIFTY || []).map((s) => s.trim().toUpperCase()));
const MIDCAP_SET = new Set((INDEX_CONSTITUENTS.MIDCPNIFTY || []).map((s) => s.trim().toUpperCase()));
const FNO_SET = new Set(
  Object.keys(angelOptionsMap || {})
    .map((k) => k.trim().toUpperCase())
    .filter((k) => !INDEX_UNDERLYINGS.has(k))
);

function isCleanMasterEquity(sym: string, exchange: 'NSE' | 'BSE'): boolean {
  if (!sym || sym.length > 20) return false;
  if (/NSETEST|TEST|MOCK|DUMMY/i.test(sym)) return false;
  if (INDEX_UNDERLYINGS.has(sym)) return false;
  if (/(BEES|LIQUID|GILT|ETF|IETF|SGB)$/i.test(sym)) return false;
  if (/^\d/.test(sym)) return false;
  if (exchange === 'BSE' && /\d{2,}$/.test(sym)) return false;
  return /^[A-Z][A-Z0-9&-]*$/.test(sym);
}

function classifySegment(sym: string, exchange: 'NSE' | 'BSE'): string {
  if (exchange === 'BSE') return 'BSE Equity';
  if (BANKNIFTY_SET.has(sym)) return 'Bank Nifty';
  if (NIFTY_SET.has(sym)) return 'Nifty 50';
  if (FINNIFTY_SET.has(sym)) return 'FinNifty';
  if (MIDCAP_SET.has(sym)) return 'Midcap Nifty';
  if (FNO_SET.has(sym)) return 'NSE F&O';
  return 'NSE Equity';
}

function resolvePriorityTier(sym: string, exchange: 'NSE' | 'BSE'): 1 | 2 | 3 {
  if (exchange !== 'NSE') return 3;
  if (NIFTY_SET.has(sym) || BANKNIFTY_SET.has(sym) || FINNIFTY_SET.has(sym) || MIDCAP_SET.has(sym)) {
    return 1;
  }
  if (FNO_SET.has(sym)) return 2;
  return 3;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const MASTER_JSON_PATH = path.resolve(DATA_DIR, 'angel-map.json');

let cachedSnapshot: MasterRegistrySnapshot | null = null;
let cachedMtimeMs = -1;

function loadRawMasterJson(): { raw: RawMasterMap; loadedFromDisk: boolean; mtimeMs: number } {
  if (MASTER_JSON_PATH.startsWith(DATA_DIR + path.sep)) {
    try {
      const stat = fs.statSync(MASTER_JSON_PATH);
      if (cachedSnapshot && stat.mtimeMs === cachedMtimeMs) {
        return { raw: {}, loadedFromDisk: true, mtimeMs: stat.mtimeMs };
      }
      const text = fs.readFileSync(MASTER_JSON_PATH, 'utf8');
      const parsed = JSON.parse(text) as RawMasterMap;
      if (parsed && typeof parsed === 'object' && parsed.NSE && typeof parsed.NSE === 'object') {
        return { raw: parsed, loadedFromDisk: true, mtimeMs: stat.mtimeMs };
      }
    } catch {
    }
  }
  return { raw: angelMapFallback as RawMasterMap, loadedFromDisk: false, mtimeMs: 0 };
}

export function getMasterRegistry(): MasterRegistrySnapshot {
  const { raw, loadedFromDisk, mtimeMs } = loadRawMasterJson();
  if (cachedSnapshot && ((loadedFromDisk && mtimeMs === cachedMtimeMs) || (!loadedFromDisk && cachedMtimeMs === 0))) {
    return cachedSnapshot;
  }

  const equities: MasterStockRecord[] = [];
  const byNseSymbol = new Map<string, MasterStockRecord>();
  const byAnySymbol = new Map<string, MasterStockRecord>();
  const segmentCounts: Record<string, number> = {};

  let totalNse = 0;
  let totalBse = 0;
  let totalFno = 0;

  for (const [rawSym, pair] of Object.entries(raw.NSE || {})) {
    const sym = rawSym.trim().toUpperCase();
    if (!isCleanMasterEquity(sym, 'NSE')) continue;
    const token = String(pair?.[0] || '').trim();
    const label = String(pair?.[1] || sym).trim();
    const isFno = FNO_SET.has(sym);
    const segment = classifySegment(sym, 'NSE');
    const rec: MasterStockRecord = {
      symbol: sym,
      name: label,
      token,
      market: 'NSE',
      ticker: `${sym}.NS`,
      isFno,
      segment,
      priorityTier: resolvePriorityTier(sym, 'NSE'),
    };
    equities.push(rec);
    byNseSymbol.set(sym, rec);
    byAnySymbol.set(sym, rec);
    totalNse += 1;
    if (isFno) totalFno += 1;
    segmentCounts[segment] = (segmentCounts[segment] || 0) + 1;
  }

  for (const [rawSym, pair] of Object.entries(raw.BSE || {})) {
    const sym = rawSym.trim().toUpperCase();
    if (byNseSymbol.has(sym) || !isCleanMasterEquity(sym, 'BSE')) continue;
    const token = String(pair?.[0] || '').trim();
    const label = String(pair?.[1] || sym).trim();
    const rec: MasterStockRecord = {
      symbol: sym,
      name: label,
      token,
      market: 'BSE',
      ticker: `${sym}.BO`,
      isFno: false,
      segment: 'BSE Equity',
      priorityTier: 3,
    };
    equities.push(rec);
    byAnySymbol.set(sym, rec);
    totalBse += 1;
    segmentCounts['BSE Equity'] = (segmentCounts['BSE Equity'] || 0) + 1;
  }

  equities.sort((a, b) => {
    if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
    if (a.market !== b.market) return a.market === 'NSE' ? -1 : 1;
    return a.symbol.localeCompare(b.symbol);
  });

  const activeQuarterlyUniverse = equities.filter((e) => e.market === 'NSE' && e.priorityTier <= 2);

  cachedMtimeMs = mtimeMs;
  cachedSnapshot = {
    sourceFile: 'data/angel-map.json',
    loadedFromDisk,
    loadedAt: new Date().toISOString(),
    totalNse,
    totalBse,
    totalEquities: equities.length,
    totalFno,
    segmentCounts,
    equities,
    byNseSymbol,
    byAnySymbol,
    activeQuarterlyUniverse,
  };

  return cachedSnapshot;
}

export function lookupMasterStock(symbol: string, marketHint?: string): MasterStockRecord | null {
  const clean = symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
  if (!clean) return null;
  const reg = getMasterRegistry();
  const hint = (marketHint || '').trim().toUpperCase();
  if (hint === 'NSE') {
    return reg.byNseSymbol.get(clean) || reg.byAnySymbol.get(clean) || null;
  }
  return reg.byAnySymbol.get(clean) || null;
}

export function searchMasterRegistry(
  query: string,
  options?: { market?: 'ALL' | 'NSE' | 'BSE'; segment?: string; limit?: number }
): { totalMasterNse: number; totalMasterEquities: number; sourceFile: string; results: MasterStockRecord[] } {
  const reg = getMasterRegistry();
  const q = query.trim().toUpperCase();
  const market = options?.market || 'ALL';
  const segment = (options?.segment || 'ALL').trim();
  const limit = Math.max(1, Math.min(50, options?.limit ?? 10));

  if (q.length < 2 || q.length > 40) {
    return {
      totalMasterNse: reg.totalNse,
      totalMasterEquities: reg.totalEquities,
      sourceFile: reg.sourceFile,
      results: [],
    };
  }

  const exact: MasterStockRecord[] = [];
  const prefix: MasterStockRecord[] = [];
  const contains: MasterStockRecord[] = [];

  for (const entry of reg.equities) {
    if (market !== 'ALL' && entry.market !== market) continue;
    if (segment !== 'ALL' && entry.segment !== segment) continue;
    const upperName = entry.name.toUpperCase();
    if (entry.symbol === q) {
      exact.push(entry);
    } else if (entry.symbol.startsWith(q) || upperName.startsWith(q)) {
      prefix.push(entry);
    } else if (entry.symbol.includes(q) || upperName.includes(q)) {
      contains.push(entry);
    }
  }

  const rankSort = (a: MasterStockRecord, b: MasterStockRecord) => {
    if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
    if (a.market !== b.market) return a.market === 'NSE' ? -1 : 1;
    return a.symbol.length - b.symbol.length;
  };
  prefix.sort(rankSort);
  contains.sort(rankSort);

  return {
    totalMasterNse: reg.totalNse,
    totalMasterEquities: reg.totalEquities,
    sourceFile: reg.sourceFile,
    results: [...exact, ...prefix, ...contains].slice(0, limit),
  };
}

export function getMasterDirectoryPage(params: {
  market?: 'ALL' | 'NSE' | 'BSE';
  segment?: string;
  q?: string;
  letter?: string;
  page?: number;
  pageSize?: number;
}) {
  const reg = getMasterRegistry();
  const market = params.market || 'NSE';
  const segment = (params.segment || 'ALL').trim();
  const q = (params.q || '').trim().toUpperCase();
  const letter = (params.letter || '').trim().toUpperCase();
  const pageSize = Math.max(10, Math.min(50, params.pageSize ?? 24));
  const page = Math.max(1, Math.min(500, params.page ?? 1));

  const filtered = reg.equities.filter((entry) => {
    if (market !== 'ALL' && entry.market !== market) return false;
    if (segment !== 'ALL' && entry.segment !== segment) return false;
    if (letter && /^[A-Z]$/.test(letter) && !entry.symbol.startsWith(letter)) return false;
    if (q) {
      return entry.symbol.includes(q) || entry.name.toUpperCase().includes(q);
    }
    return true;
  });

  const totalMatched = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    sourceFile: reg.sourceFile,
    loadedFromDisk: reg.loadedFromDisk,
    loadedAt: reg.loadedAt,
    totalNse: reg.totalNse,
    totalBse: reg.totalBse,
    totalEquities: reg.totalEquities,
    totalFno: reg.totalFno,
    activeQuarterlyTracked: reg.activeQuarterlyUniverse.length,
    segmentCounts: reg.segmentCounts,
    totalMatched,
    page: safePage,
    pageSize,
    totalPages,
    items,
  };
}
