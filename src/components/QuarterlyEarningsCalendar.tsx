import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Clock,
  TrendingUp,
  TrendingDown,
  Search,
  ArrowUpRight,
  AlertCircle,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Target,
  Plus,
  Loader2,
  Globe,
  CheckSquare,
  Database,
} from 'lucide-react';
import { MarketType } from '../types';
import type { StockSearchResult } from '../utils/marketData';
import {
  fetchQuarterlyCalendar,
  fetchQuarterlyYearly,
  fetchQuarterlyCompanyYear,
  fetchMasterStockDirectory,
  fetchMasterBatchQuarterly,
  searchMasterQuarterlyStocks,
  searchStocksApi,
  type EstimatePerformanceStatus,
  type MasterRegistryPageResponse,
  type QuarterlyCalendarItem,
  type QuarterlyCalendarResponse,
  type QuarterlyYearlyResponse,
} from '../utils/stockApi';
import { QuarterlyMonthMultiSelect } from './QuarterlyMonthMultiSelect';

interface QuarterlyEarningsCalendarProps {
  activeSymbol?: string;
  activeMarket?: MarketType;
  onSelectStock?: (symbol: string, market: MarketType) => void;
}

type TimeScope = 'year' | 'today' | 'week' | 'month' | 'master' | 'all';
type VerdictFilter = 'all' | 'good' | 'mixed' | 'weak' | 'upcoming';
type EstimateFilter = 'all' | EstimatePerformanceStatus;
type SortKey = 'default' | 'surprise' | 'score' | 'profit' | 'revenue' | 'date';
type SortDir = 'asc' | 'desc';

function shiftMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'TBA';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function formatSignedPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`;
}

function formatCompactMoney(val: number | null | undefined, currency: string, currencySymbol: string): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (currency === 'INR') {
    const cr = abs / 1e7;
    if (cr >= 100000) return `${sign}${currencySymbol}${(cr / 100000).toFixed(2)}L Cr`;
    if (cr >= 1) return `${sign}${currencySymbol}${cr.toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
  }
  if (abs >= 1e12) return `${sign}${currencySymbol}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${currencySymbol}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${currencySymbol}${(abs / 1e6).toFixed(1)}M`;
  return `${sign}${currencySymbol}${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function daysBetweenIso(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 9999;
  return Math.round((ta - tb) / 86400000);
}

function getEstimateStatus(item: QuarterlyCalendarItem): EstimatePerformanceStatus {
  if (item.estimateStatus) return item.estimateStatus;
  if (item.epsSurprisePct !== null && Number.isFinite(item.epsSurprisePct)) {
    if (item.epsSurprisePct > 0.5) return 'beat';
    if (item.epsSurprisePct < -0.5) return 'miss';
    return 'inline';
  }
  if (item.epsActual !== null && item.epsEstimate !== null) {
    if (item.epsActual > item.epsEstimate) return 'beat';
    if (item.epsActual < item.epsEstimate) return 'miss';
    return 'inline';
  }
  return 'no-estimate';
}

function compareNullableNum(a: number | null, b: number | null, dir: SortDir): number {
  const aValid = a !== null && Number.isFinite(a);
  const bValid = b !== null && Number.isFinite(b);
  if (aValid && !bValid) return -1;
  if (!aValid && bValid) return 1;
  if (!aValid && !bValid) return 0;
  return dir === 'desc' ? (b as number) - (a as number) : (a as number) - (b as number);
}

export const QuarterlyEarningsCalendar: React.FC<QuarterlyEarningsCalendarProps> = ({
  activeSymbol,
  activeMarket,
  onSelectStock,
}) => {
  const initialToday = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const initialMonth = initialToday.slice(0, 7);
  const initialYear = Number(initialToday.slice(0, 4)) || new Date().getUTCFullYear();

  const [selectedYear, setSelectedYear] = useState<number>(initialYear);
  const [selectedMonthNums, setSelectedMonthNums] = useState<number[]>([]);
  const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});
  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [selectedDay, setSelectedDay] = useState<string>('');
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'NSE' | 'US'>('ALL');
  const [scope, setScope] = useState<TimeScope>('month');
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('all');
  const [estimateFilter, setEstimateFilter] = useState<EstimateFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('default');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [searchText, setSearchText] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [customTracked, setCustomTracked] = useState<Array<{ symbol: string; market: 'NSE' | 'BSE' | 'US'; name?: string }>>(() => {
    try {
      const raw = localStorage.getItem('predictx_custom_quarterly_companies');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 25) : [];
    } catch {
      return [];
    }
  });
  const [customItemsByCompany, setCustomItemsByCompany] = useState<Record<string, QuarterlyCalendarItem[]>>({});
  const [globalMatches, setGlobalMatches] = useState<StockSearchResult[]>([]);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [addingCompanyKey, setAddingCompanyKey] = useState<string | null>(null);
  const [addFeedback, setAddFeedback] = useState<string | null>(null);

  const [calendarState, setCalendarState] = useState<{
    loading: boolean;
    res: QuarterlyCalendarResponse | null;
  }>({ loading: true, res: null });

  const [yearlyState, setYearlyState] = useState<{
    loading: boolean;
    res: QuarterlyYearlyResponse | null;
  }>({ loading: false, res: null });

  const selectedMonthsKey = selectedMonthNums.join(',');

  useEffect(() => {
    if (selectedMonthNums.length === 0) {
      setYearlyState((prev) => ({
        loading: false,
        res: prev.res && prev.res.year === selectedYear ? { ...prev.res, months: [], totalReleases: 0, beatCount: 0, missCount: 0, inlineCount: 0, goodCount: 0, weakCount: 0 } : null,
      }));
      return;
    }
    let alive = true;
    setYearlyState((prev) => ({ loading: true, res: prev.res }));
    const timer = setTimeout(() => {
      fetchQuarterlyYearly(selectedYear, marketFilter, selectedMonthNums).then((res) => {
        if (!alive) return;
        setYearlyState({ loading: false, res });
      });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [selectedMonthsKey, selectedYear, marketFilter, reloadTick]);

  useEffect(() => {
    let alive = true;
    setCalendarState((prev) => ({ loading: true, res: prev.res }));
    fetchQuarterlyCalendar(selectedMonth, marketFilter).then((res) => {
      if (!alive) return;
      setCalendarState({ loading: false, res });
    });
    return () => {
      alive = false;
    };
  }, [selectedMonth, marketFilter, reloadTick]);

  useEffect(() => {
    if (customTracked.length === 0) {
      setCustomItemsByCompany({});
      return;
    }
    let alive = true;
    Promise.all(
      customTracked.map(async (c) => {
        const res = await fetchQuarterlyCompanyYear(c.symbol, c.market, selectedYear);
        return { key: `${c.market === 'US' ? 'US' : 'NSE'}:${c.symbol}`, items: res.success ? res.items : [] };
      })
    ).then((results) => {
      if (!alive) return;
      const next: Record<string, QuarterlyCalendarItem[]> = {};
      for (const r of results) next[r.key] = r.items;
      setCustomItemsByCompany(next);
    });
    return () => {
      alive = false;
    };
  }, [customTracked, selectedYear, reloadTick]);

  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      setGlobalMatches([]);
      setGlobalSearching(false);
      return;
    }
    let alive = true;
    setGlobalSearching(true);
    const timer = setTimeout(() => {
      Promise.all([
        searchMasterQuarterlyStocks(q, 8).catch(() => ({ totalMasterNse: 0, results: [] as StockSearchResult[] })),
        searchStocksApi(q).catch(() => [] as StockSearchResult[]),
      ]).then(([masterRes, liveList]) => {
        if (!alive) return;
        const merged: StockSearchResult[] = [];
        const seen = new Set<string>();
        for (const item of [...(liveList || []), ...(masterRes.results || [])]) {
          const cleanSym = item.symbol.toUpperCase().replace(/\.(NS|BO)$/i, '');
          const normMkt = item.market === 'US' ? 'US' : 'NSE';
          const key = `${normMkt}:${cleanSym}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(item);
          if (merged.length >= 8) break;
        }
        setGlobalMatches(merged);
        setGlobalSearching(false);
      });
    }, 240);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [searchText]);

  const [masterMarket, setMasterMarket] = useState<'ALL' | 'NSE' | 'BSE'>('NSE');
  const [masterSegment, setMasterSegment] = useState<string>('ALL');
  const [masterLetter, setMasterLetter] = useState<string>('');
  const [masterPage, setMasterPage] = useState<number>(1);
  const [masterDirState, setMasterDirState] = useState<{
    loading: boolean;
    res: MasterRegistryPageResponse | null;
  }>({ loading: false, res: null });
  const [masterBatchState, setMasterBatchState] = useState<{
    loading: boolean;
    items: QuarterlyCalendarItem[];
    error: string | null;
  }>({ loading: false, items: [], error: null });

  const calRes = calendarState.res;
  const yrRes = yearlyState.res;
  const isYearMode = scope === 'year' && !selectedDay;
  const isMasterMode = scope === 'master' && !selectedDay;
  const isLoading = isYearMode
    ? yearlyState.loading
    : isMasterMode
    ? masterDirState.loading || masterBatchState.loading
    : calendarState.loading;
  const masterStockCount =
    masterDirState.res?.totalNse || yrRes?.masterStockCount || calRes?.masterStockCount || 0;

  useEffect(() => {
    setMasterPage(1);
  }, [searchText]);

  useEffect(() => {
    if (!isMasterMode) return;
    let alive = true;
    setMasterDirState((prev) => ({ loading: true, res: prev.res }));
    setMasterBatchState((prev) => ({ loading: true, items: prev.items, error: null }));

    const timer = setTimeout(() => {
      fetchMasterStockDirectory({
        market: masterMarket,
        segment: masterSegment,
        q: searchText.trim(),
        letter: masterLetter,
        page: masterPage,
        pageSize: 16,
      }).then(async (dir) => {
        if (!alive) return;
        setMasterDirState({ loading: false, res: dir });
        if (!dir.success || dir.items.length === 0) {
          setMasterBatchState({ loading: false, items: [], error: dir.error || null });
          return;
        }
        const batch = await fetchMasterBatchQuarterly(
          dir.items.map((it) => it.symbol),
          selectedYear
        );
        if (!alive) return;
        setMasterBatchState({
          loading: false,
          items: batch.success ? batch.items : [],
          error: batch.success ? null : batch.error || 'Could not load quarterly results for this page.',
        });
      });
    }, searchText.trim() ? 220 : 0);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [isMasterMode, masterMarket, masterSegment, masterLetter, masterPage, searchText, selectedYear, reloadTick]);

  const todayIso = yrRes?.today || calRes?.today || initialToday;
  const baseCalItems = calRes?.items || [];
  const baseYearMonths = yrRes?.months || [];
  const availableYears = yrRes?.availableYears || [initialYear + 1, initialYear, initialYear - 1, initialYear - 2];

  const loadedSymbolKeys = useMemo(() => {
    const set = new Set<string>();
    for (const mb of baseYearMonths) {
      for (const it of mb.items) set.add(`${it.market}:${it.symbol.toUpperCase()}`);
    }
    for (const it of baseCalItems) set.add(`${it.market}:${it.symbol.toUpperCase()}`);
    for (const c of customTracked) set.add(`${c.market === 'US' ? 'US' : 'NSE'}:${c.symbol.toUpperCase()}`);
    return set;
  }, [baseYearMonths, baseCalItems, customTracked]);

  const yearMonths = useMemo(() => {
    const extraList = Object.values(customItemsByCompany).flat();
    if (extraList.length === 0) return baseYearMonths;
    return baseYearMonths.map((mb) => {
      const existingKeys = new Set(mb.items.map((i) => `${i.market}:${i.symbol.toUpperCase()}`));
      const additions = extraList.filter((it) => {
        if (marketFilter !== 'ALL' && it.market !== marketFilter) return false;
        const mKey = it.releaseMonth || (it.resultDate ? it.resultDate.slice(0, 7) : '');
        return mKey === mb.month && !existingKeys.has(`${it.market}:${it.symbol.toUpperCase()}`);
      });
      if (additions.length === 0) return mb;
      const mergedItems = [...mb.items, ...additions].sort((a, b) => {
        if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
        return (a.resultDate || '').localeCompare(b.resultDate || '');
      });
      return {
        ...mb,
        items: mergedItems,
        count: mergedItems.length,
        beatCount: mergedItems.filter((i) => getEstimateStatus(i) === 'beat').length,
        missCount: mergedItems.filter((i) => getEstimateStatus(i) === 'miss').length,
        inlineCount: mergedItems.filter((i) => getEstimateStatus(i) === 'inline').length,
        goodCount: mergedItems.filter((i) => i.isGoodResult === true).length,
        weakCount: mergedItems.filter((i) => i.isGoodResult === false).length,
        upcomingCount: mergedItems.filter((i) => i.status === 'upcoming').length,
        todayCount: mergedItems.filter((i) => i.isToday).length,
      };
    });
  }, [baseYearMonths, customItemsByCompany, marketFilter]);

  const calItems = useMemo(() => {
    const extraList = Object.values(customItemsByCompany).flat();
    if (extraList.length === 0) return baseCalItems;
    const existing = new Set(baseCalItems.map((i) => `${i.market}:${i.symbol.toUpperCase()}`));
    const latestBySym = new Map<string, QuarterlyCalendarItem>();
    for (const it of extraList) {
      if (marketFilter !== 'ALL' && it.market !== marketFilter) continue;
      const k = `${it.market}:${it.symbol.toUpperCase()}`;
      if (existing.has(k)) continue;
      const prev = latestBySym.get(k);
      if (!prev || (it.resultDate || '') > (prev.resultDate || '')) {
        latestBySym.set(k, {
          ...it,
          inSelectedMonth: !!(it.resultDate && it.resultDate.startsWith(selectedMonth)),
        });
      }
    }
    return latestBySym.size > 0 ? [...Array.from(latestBySym.values()), ...baseCalItems] : baseCalItems;
  }, [baseCalItems, customItemsByCompany, marketFilter, selectedMonth]);

  const handleAddAnyCompany = async (stock: StockSearchResult) => {
    const cleanSym = stock.symbol.toUpperCase().replace(/\.(NS|BO)$/i, '');
    const mkt: 'NSE' | 'BSE' | 'US' =
      stock.market === 'US' ? 'US' : stock.market === 'BSE' ? 'BSE' : 'NSE';
    const normMkt: 'NSE' | 'US' = mkt === 'US' ? 'US' : 'NSE';
    const key = `${normMkt}:${cleanSym}`;

    setAddingCompanyKey(key);
    setAddFeedback(null);
    const res = await fetchQuarterlyCompanyYear(cleanSym, mkt, selectedYear);
    setAddingCompanyKey(null);

    if (res.success && res.items.length > 0) {
      setCustomItemsByCompany((prev) => ({ ...prev, [key]: res.items }));
      setCustomTracked((prev) => {
        if (prev.some((c) => `${c.market === 'US' ? 'US' : 'NSE'}:${c.symbol}` === key)) return prev;
        const next = [{ symbol: cleanSym, market: mkt, name: res.name || stock.longName }, ...prev].slice(0, 25);
        try {
          localStorage.setItem('predictx_custom_quarterly_companies', JSON.stringify(next));
        } catch {
        }
        return next;
      });
      setAddFeedback(`Added ${res.name} (${cleanSym}) — ${res.items.length} quarterly ${res.items.length === 1 ? 'release' : 'releases'} loaded for ${selectedYear}.`);
      setSearchText(cleanSym);
      onSelectStock?.(cleanSym, mkt);
    } else {
      setAddFeedback(`No dated ${selectedYear} releases found for ${cleanSym} — opening its full quarterly financial statement below.`);
      onSelectStock?.(cleanSym, mkt);
    }
  };

  const handleRemoveCustomCompany = (symbol: string, market: 'NSE' | 'BSE' | 'US') => {
    const normKey = `${market === 'US' ? 'US' : 'NSE'}:${symbol.toUpperCase()}`;
    setCustomTracked((prev) => {
      const next = prev.filter((c) => `${c.market === 'US' ? 'US' : 'NSE'}:${c.symbol.toUpperCase()}` !== normKey);
      try {
        localStorage.setItem('predictx_custom_quarterly_companies', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setCustomItemsByCompany((prev) => {
      const copy = { ...prev };
      delete copy[normKey];
      return copy;
    });
  };

  const unloadedGlobalMatches = useMemo(() => {
    return globalMatches.filter((m) => {
      const cleanSym = m.symbol.toUpperCase().replace(/\.(NS|BO)$/i, '');
      const normMkt = m.market === 'US' ? 'US' : 'NSE';
      return !loadedSymbolKeys.has(`${normMkt}:${cleanSym}`);
    });
  }, [globalMatches, loadedSymbolKeys]);

  const selectedYearMonths = useMemo(
    () => selectedMonthNums.map((m) => `${selectedYear}-${String(m).padStart(2, '0')}`),
    [selectedYear, selectedMonthNums]
  );

  const selectedYearMonthSet = useMemo(() => new Set(selectedYearMonths), [selectedYearMonths]);

  const totalYearReleases = useMemo(
    () => yearMonths.reduce((acc, m) => acc + m.count, 0),
    [yearMonths]
  );

  const allYearItems = useMemo(() => {
    const out: QuarterlyCalendarItem[] = [];
    for (const mb of yearMonths) {
      if (!selectedYearMonthSet.has(mb.month)) continue;
      for (const it of mb.items) out.push(it);
    }
    return out;
  }, [yearMonths, selectedYearMonthSet]);

  const activeTodayCount = Math.max(calRes?.todayCount ?? 0, yrRes?.todayCount ?? 0);

  const weekCount = useMemo(
    () =>
      calItems.filter((i) => i.resultDate && Math.abs(daysBetweenIso(i.resultDate, todayIso)) <= 7).length,
    [calItems, todayIso]
  );

  const activeDatesInMonth = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of calItems) {
      if (item.resultDate && item.resultDate.startsWith(selectedMonth)) {
        counts.set(item.resultDate, (counts.get(item.resultDate) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => ({ date, count }));
  }, [calItems, selectedMonth]);

  const scopedItems = useMemo(() => {
    if (isYearMode) return allYearItems;
    if (isMasterMode) return masterBatchState.items;
    return calItems.filter((item) => {
      if (selectedDay) {
        return item.resultDate === selectedDay;
      }
      if (scope === 'today') return item.isToday;
      if (scope === 'week') {
        return !!(item.resultDate && Math.abs(daysBetweenIso(item.resultDate, todayIso)) <= 7);
      }
      if (scope === 'month') return item.inSelectedMonth;
      return true;
    });
  }, [isYearMode, isMasterMode, allYearItems, masterBatchState.items, calItems, selectedDay, scope, todayIso]);

  const scopeEstimateCounts = useMemo(() => {
    let beat = 0;
    let miss = 0;
    let inline = 0;
    let noEst = 0;
    for (const item of scopedItems) {
      const st = getEstimateStatus(item);
      if (st === 'beat') beat += 1;
      else if (st === 'miss') miss += 1;
      else if (st === 'inline') inline += 1;
      else noEst += 1;
    }
    return { beat, miss, inline, noEst };
  }, [scopedItems]);

  const matchesActiveFilters = (item: QuarterlyCalendarItem): boolean => {
    if (estimateFilter !== 'all' && getEstimateStatus(item) !== estimateFilter) {
      return false;
    }
    if (verdictFilter === 'good' && item.isGoodResult !== true) return false;
    if (verdictFilter === 'weak' && item.isGoodResult !== false) return false;
    if (verdictFilter === 'mixed' && item.verdict !== 'Mixed') return false;
    if (verdictFilter === 'upcoming' && item.verdict !== 'Upcoming') return false;

    const q = searchText.trim().toLowerCase();
    if (q) {
      const hay = `${item.symbol} ${item.name} ${item.sector} ${item.latestQuarterLabel || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const sortItemsList = (list: QuarterlyCalendarItem[]): QuarterlyCalendarItem[] => {
    if (sortBy === 'default') return list;
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'surprise') {
        cmp = compareNullableNum(a.epsSurprisePct, b.epsSurprisePct, sortDir);
      } else if (sortBy === 'score') {
        cmp = compareNullableNum(a.qualityScore, b.qualityScore, sortDir);
      } else if (sortBy === 'profit') {
        cmp = compareNullableNum(a.earningsGrowthYoYPct, b.earningsGrowthYoYPct, sortDir);
      } else if (sortBy === 'revenue') {
        cmp = compareNullableNum(a.revenueGrowthYoYPct, b.revenueGrowthYoYPct, sortDir);
      } else if (sortBy === 'date') {
        const da = a.resultDate || '';
        const db = b.resultDate || '';
        if (da && !db) cmp = -1;
        else if (!da && db) cmp = 1;
        else if (!da && !db) cmp = 0;
        else cmp = sortDir === 'asc' ? da.localeCompare(db) : db.localeCompare(da);
      }
      return cmp !== 0 ? cmp : b.qualityScore - a.qualityScore;
    });
  };

  const filteredAndSortedItems = useMemo(() => {
    const filtered = scopedItems.filter(matchesActiveFilters);
    return sortItemsList(filtered);
  }, [scopedItems, estimateFilter, verdictFilter, searchText, sortBy, sortDir]);

  const filteredYearMonths = useMemo(() => {
    return yearMonths
      .filter((mb) => selectedYearMonthSet.has(mb.month))
      .map((mb) => {
        const items = sortItemsList(mb.items.filter(matchesActiveFilters));
        return {
          ...mb,
          filteredItems: items,
          filteredBeat: items.filter((i) => getEstimateStatus(i) === 'beat').length,
          filteredMiss: items.filter((i) => getEstimateStatus(i) === 'miss').length,
          filteredGood: items.filter((i) => i.isGoodResult === true).length,
        };
      });
  }, [yearMonths, selectedYearMonthSet, estimateFilter, verdictFilter, searchText, sortBy, sortDir]);

  const matchingCountByMonth = useMemo(() => {
    const map: Record<string, number> = {};
    for (const mb of yearMonths) {
      map[mb.month] = mb.items.filter(matchesActiveFilters).length;
    }
    return map;
  }, [yearMonths, estimateFilter, verdictFilter, searchText]);

  const totalFilteredYearReleases = useMemo(
    () => filteredYearMonths.reduce((acc, m) => acc + m.filteredItems.length, 0),
    [filteredYearMonths]
  );

  const handleSortPresetChange = (value: string) => {
    switch (value) {
      case 'surprise_desc':
        setSortBy('surprise');
        setSortDir('desc');
        break;
      case 'surprise_asc':
        setSortBy('surprise');
        setSortDir('asc');
        break;
      case 'score_desc':
        setSortBy('score');
        setSortDir('desc');
        break;
      case 'score_asc':
        setSortBy('score');
        setSortDir('asc');
        break;
      case 'profit_desc':
        setSortBy('profit');
        setSortDir('desc');
        break;
      case 'revenue_desc':
        setSortBy('revenue');
        setSortDir('desc');
        break;
      case 'date_asc':
        setSortBy('date');
        setSortDir('asc');
        break;
      case 'date_desc':
        setSortBy('date');
        setSortDir('desc');
        break;
      default:
        setSortBy('default');
        setSortDir('desc');
        break;
    }
  };

  const currentSortPreset = sortBy === 'default' ? 'default' : `${sortBy}_${sortDir}`;

  const toggleColumnSort = (key: Exclude<SortKey, 'default'>, defaultDir: SortDir = 'desc') => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(key);
      setSortDir(defaultDir);
    }
  };

  const renderSortIcon = (key: Exclude<SortKey, 'default'>) => {
    if (sortBy !== key) return <ArrowUpDown className="w-3 h-3 opacity-45" />;
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-600 dark:text-blue-400" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-600 dark:text-blue-400" />
    );
  };

  const handleChangeMonth = (nextMonth: string) => {
    setSelectedMonth(nextMonth);
    setSelectedDay('');
    setScope('month');
  };

  const handlePickDate = (iso: string) => {
    if (!iso) {
      setSelectedDay('');
      return;
    }
    const ym = iso.slice(0, 7);
    if (ym !== selectedMonth) {
      setSelectedMonth(ym);
    }
    setSelectedDay(iso);
    setScope('month');
  };

  const enterYearPicker = (yearOverride?: number) => {
    if (yearOverride !== undefined && yearOverride !== selectedYear) {
      setSelectedYear(yearOverride);
      setCollapsedMonths({});
    }
    setSelectedDay('');
    setScope('year');
  };

  const handleChangeSelectedMonths = (nextMonths: number[]) => {
    const clean = Array.from(
      new Set(nextMonths.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))
    ).sort((a, b) => a - b);
    setSelectedMonthNums(clean);
    setCollapsedMonths((prev) => {
      const next = { ...prev };
      for (const m of clean) {
        next[`${selectedYear}-${String(m).padStart(2, '0')}`] = false;
      }
      return next;
    });
  };

  const selectAllTwelveMonths = () => {
    handleChangeSelectedMonths([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  };

  const toggleMonthCollapse = (monthKey: string) => {
    setCollapsedMonths((prev) => ({ ...prev, [monthKey]: !prev[monthKey] }));
  };

  const setAllMonthsCollapsed = (collapsed: boolean) => {
    const next: Record<string, boolean> = {};
    for (const m of selectedYearMonths) next[m] = collapsed;
    setCollapsedMonths(next);
  };

  const renderVerdictBadge = (item: QuarterlyCalendarItem) => {
    if (item.verdict === 'Strong Beat') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Good · Strong Beat
        </span>
      );
    }
    if (item.verdict === 'Good') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Good Result
        </span>
      );
    }
    if (item.verdict === 'Weak') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
          <XCircle className="w-3.5 h-3.5" />
          Not Good · Weak
        </span>
      );
    }
    if (item.verdict === 'Upcoming') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-blue-500/25">
          <Clock className="w-3.5 h-3.5" />
          Upcoming{item.isGoodResult === true ? ' · Prior Good' : item.isGoodResult === false ? ' · Prior Weak' : ''}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
        <MinusCircle className="w-3.5 h-3.5" />
        Mixed Result
      </span>
    );
  };

  const renderEstimateBadge = (item: QuarterlyCalendarItem) => {
    const status = getEstimateStatus(item);
    if (status === 'beat') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          Exceeded {formatSignedPct(item.epsSurprisePct)}
        </span>
      );
    }
    if (status === 'miss') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
          Missed {formatSignedPct(item.epsSurprisePct)}
        </span>
      );
    }
    if (status === 'inline') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
          In-Line {formatSignedPct(item.epsSurprisePct)}
        </span>
      );
    }
    return <span className="text-[11px] text-slate-400">No Estimate</span>;
  };

  const renderResultsTable = (rows: QuarterlyCalendarItem[], keyPrefix: string) => (
    <div className="overflow-x-auto -mx-2 px-2">
      <table className="w-full text-left border-collapse min-w-[820px]">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <th className="py-2.5 pr-3">
              <button
                type="button"
                onClick={() => toggleColumnSort('date', 'asc')}
                className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer uppercase"
              >
                <span>Release Date</span>
                {renderSortIcon('date')}
              </button>
            </th>
            <th className="py-2.5 px-3">Company</th>
            <th className="py-2.5 px-3">
              <button
                type="button"
                onClick={() => toggleColumnSort('score', 'desc')}
                className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer uppercase"
              >
                <span>Result Verdict</span>
                {renderSortIcon('score')}
              </button>
            </th>
            <th className="py-2.5 px-3 text-right">
              <button
                type="button"
                onClick={() => toggleColumnSort('surprise', 'desc')}
                className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer uppercase ml-auto"
              >
                <span>vs Analyst Estimate</span>
                {renderSortIcon('surprise')}
              </button>
            </th>
            <th className="py-2.5 px-3 text-right">
              <button
                type="button"
                onClick={() => toggleColumnSort('profit', 'desc')}
                className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer uppercase ml-auto"
              >
                <span>Profit</span>
                {renderSortIcon('profit')}
              </button>
            </th>
            <th className="py-2.5 px-3 text-right">
              <button
                type="button"
                onClick={() => toggleColumnSort('revenue', 'desc')}
                className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer uppercase ml-auto"
              >
                <span>Revenue</span>
                {renderSortIcon('revenue')}
              </button>
            </th>
            <th className="py-2.5 px-3 text-right">Live Price</th>
            <th className="py-2.5 pl-3 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
          {rows.map((item, idx) => {
            const isSelected =
              activeSymbol &&
              activeSymbol.toUpperCase() === item.symbol.toUpperCase() &&
              (!activeMarket || activeMarket === item.market);

            return (
              <tr
                key={`${keyPrefix}-${item.market}-${item.symbol}-${item.resultDate || idx}`}
                className={`transition-colors ${
                  isSelected
                    ? 'bg-blue-50/70 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <td className="py-3 pr-3 align-top whitespace-nowrap">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>{formatShortDate(item.resultDate)}</span>
                    {item.isToday && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black uppercase">
                        Today
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span>
                      {item.status === 'upcoming'
                        ? 'Scheduled'
                        : item.latestQuarterLabel
                        ? item.latestQuarterLabel
                        : 'Reported'}
                    </span>
                    {item.reportTime && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                        {item.reportTime}
                      </span>
                    )}
                  </div>
                </td>

                <td className="py-3 px-3 align-top max-w-[260px]">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {item.symbol}
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {item.market}
                    </span>
                    <span className="text-[10px] text-slate-400">{item.sector}</span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                    {item.name}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                    {item.verdictSummary}
                  </p>
                </td>

                <td className="py-3 px-3 align-top whitespace-nowrap">
                  <div>{renderVerdictBadge(item)}</div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          item.qualityScore >= 60
                            ? 'bg-emerald-500'
                            : item.qualityScore <= 43
                            ? 'bg-rose-500'
                            : 'bg-amber-500'
                        }`}
                        style={{ width: `${item.qualityScore}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">
                      {item.qualityScore}/100
                    </span>
                  </div>
                </td>

                <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                  <div>{renderEstimateBadge(item)}</div>
                  {(item.epsActual !== null || item.epsEstimate !== null) && (
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                      {item.epsActual !== null ? `Act: ${item.currencySymbol}${item.epsActual}` : ''}
                      {item.epsActual !== null && item.epsEstimate !== null ? ' · ' : ''}
                      {item.epsEstimate !== null ? `Est: ${item.currencySymbol}${item.epsEstimate}` : ''}
                    </div>
                  )}
                </td>

                <td className="py-3 px-3 align-top text-right font-mono whitespace-nowrap">
                  {item.earningsGrowthYoYPct !== null ? (
                    <div
                      className={`font-bold ${
                        item.earningsGrowthYoYPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedPct(item.earningsGrowthYoYPct)}
                    </div>
                  ) : item.quarterProfit !== null && item.quarterProfit !== undefined ? (
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {formatCompactMoney(item.quarterProfit, item.currency, item.currencySymbol)}
                    </div>
                  ) : (
                    <div className="text-slate-400">—</div>
                  )}
                  {item.earningsGrowthYoYPct !== null &&
                    item.quarterProfit !== null &&
                    item.quarterProfit !== undefined && (
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {formatCompactMoney(item.quarterProfit, item.currency, item.currencySymbol)}
                      </div>
                    )}
                </td>

                <td className="py-3 px-3 align-top text-right font-mono whitespace-nowrap">
                  {item.revenueGrowthYoYPct !== null ? (
                    <div
                      className={`font-bold ${
                        item.revenueGrowthYoYPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedPct(item.revenueGrowthYoYPct)}
                    </div>
                  ) : item.quarterRevenue !== null && item.quarterRevenue !== undefined ? (
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      {formatCompactMoney(item.quarterRevenue, item.currency, item.currencySymbol)}
                    </div>
                  ) : (
                    <div className="text-slate-400">—</div>
                  )}
                  {item.revenueGrowthYoYPct !== null &&
                    item.quarterRevenue !== null &&
                    item.quarterRevenue !== undefined && (
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {formatCompactMoney(item.quarterRevenue, item.currency, item.currencySymbol)}
                      </div>
                    )}
                </td>

                <td className="py-3 px-3 align-top text-right font-mono whitespace-nowrap">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {item.price !== null
                      ? `${item.currencySymbol}${item.price.toLocaleString(
                          item.currency === 'INR' ? 'en-IN' : 'en-US',
                          { maximumFractionDigits: 2 }
                        )}`
                      : '—'}
                  </div>
                  {item.changePct !== null && (
                    <div
                      className={`inline-flex items-center gap-0.5 text-[10px] font-bold mt-0.5 ${
                        item.changePct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {item.changePct >= 0 ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {formatSignedPct(item.changePct)}
                    </div>
                  )}
                </td>

                <td className="py-3 pl-3 align-top text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onSelectStock?.(item.symbol, item.market)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-600 text-white'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    <span>{isSelected ? 'Viewing' : 'Choose Stock'}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const hasActiveFilters =
    verdictFilter !== 'all' ||
    estimateFilter !== 'all' ||
    !!searchText ||
    !!selectedDay ||
    sortBy !== 'default';

  const kpiBeatCount = isYearMode
    ? yrRes?.beatCount ?? 0
    : isMasterMode
    ? scopeEstimateCounts.beat
    : calRes?.beatCount ?? 0;
  const kpiMissCount = isYearMode
    ? yrRes?.missCount ?? 0
    : isMasterMode
    ? scopeEstimateCounts.miss
    : calRes?.missCount ?? 0;
  const kpiGoodCount = isYearMode
    ? yrRes?.goodCount ?? 0
    : isMasterMode
    ? masterBatchState.items.filter((i) => i.isGoodResult === true).length
    : calRes?.goodCount ?? 0;
  const kpiWeakCount = isYearMode
    ? yrRes?.weakCount ?? 0
    : isMasterMode
    ? masterBatchState.items.filter((i) => i.isGoodResult === false).length
    : calRes?.weakCount ?? 0;

  return (
    <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
            {isYearMode ? <CalendarRange className="w-5 h-5" /> : <Calendar className="w-5 h-5" />}
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              Quarterly Results Release Schedule
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Powered by the{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                Master Stock Directory{masterStockCount > 0 ? ` (${masterStockCount.toLocaleString()}+ NSE stocks)` : ''}
              </strong>
              . Check <strong className="text-blue-600 dark:text-blue-400">this month</strong> or{' '}
              <strong className="text-blue-600 dark:text-blue-400">today</strong>, or opt in to pick any of the{' '}
              <strong className="text-slate-800 dark:text-slate-200">12 months</strong> on demand.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            {availableYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => enterYearPicker(yr)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                  selectedYear === yr && isYearMode
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>

          {!isYearMode && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => handleChangeMonth(shiftMonth(selectedMonth, -1))}
                className="p-1.5 rounded-md hover:bg-white dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Previous month"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 min-w-[114px] text-center">
                {formatMonthLabel(selectedMonth)}
              </span>
              <button
                type="button"
                onClick={() => handleChangeMonth(shiftMonth(selectedMonth, 1))}
                className="p-1.5 rounded-md hover:bg-white dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                title="Next month"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <input
            type="date"
            value={selectedDay}
            onChange={(e) => handlePickDate(e.target.value)}
            aria-label="Filter by specific date"
            title="Pick a specific date to see companies reporting on that day"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <button
            type="button"
            onClick={() => setReloadTick((t) => t + 1)}
            disabled={isLoading}
            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-50 cursor-pointer transition-colors"
            title="Refresh live earnings schedule"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-blue-500' : ''}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setVerdictFilter('all');
            setEstimateFilter('all');
            enterYearPicker();
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            isYearMode && estimateFilter === 'all' && verdictFilter === 'all'
              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-500/60'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:border-blue-400/60'
          }`}
        >
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block truncate">
            Multi-Month Filter ({selectedYear})
          </span>
          <span className="text-xl font-black text-slate-900 dark:text-white mt-0.5 block">
            {selectedMonthNums.length > 0 ? `${totalYearReleases} (${selectedMonthNums.length}/12)` : 'Pick 1–12'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedDay('');
            setScope('today');
            setVerdictFilter('all');
            setEstimateFilter('all');
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            scope === 'today' && !selectedDay && estimateFilter === 'all' && verdictFilter === 'all'
              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-500/60'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:border-blue-400/60'
          }`}
        >
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
            Today ({formatShortDate(todayIso)})
          </span>
          <span className="text-xl font-black text-slate-900 dark:text-white mt-0.5 block">
            {activeTodayCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedDay('');
            setVerdictFilter('all');
            setEstimateFilter('beat');
            setSortBy('surprise');
            setSortDir('desc');
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            estimateFilter === 'beat'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-500/60'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:border-emerald-400/60'
          }`}
        >
          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 block">
            Exceeded Estimates
          </span>
          <span className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-0.5 block">
            {kpiBeatCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedDay('');
            setVerdictFilter('all');
            setEstimateFilter('miss');
            setSortBy('surprise');
            setSortDir('asc');
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            estimateFilter === 'miss'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-400 dark:border-rose-500/60'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:border-rose-400/60'
          }`}
        >
          <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 block">
            Missed Estimates
          </span>
          <span className="text-xl font-black text-rose-700 dark:text-rose-300 mt-0.5 block">
            {kpiMissCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedDay('');
            setEstimateFilter('all');
            setVerdictFilter('good');
            setSortBy('score');
            setSortDir('desc');
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            verdictFilter === 'good'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-500/60'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:border-emerald-400/60'
          }`}
        >
          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 block">
            Good Results
          </span>
          <span className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-0.5 block">
            {kpiGoodCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedDay('');
            setEstimateFilter('all');
            setVerdictFilter('weak');
            setSortBy('score');
            setSortDir('asc');
          }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
            verdictFilter === 'weak'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-400 dark:border-rose-500/60'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:border-rose-400/60'
          }`}
        >
          <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 block">
            Weak Results
          </span>
          <span className="text-xl font-black text-rose-700 dark:text-rose-300 mt-0.5 block">
            {kpiWeakCount}
          </span>
        </button>
      </div>

      <div className="space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'month', label: `This Month (${calRes?.monthCount ?? 0})` },
                { id: 'today', label: `Released Today (${activeTodayCount})` },
                { id: 'week', label: `±7 Days (${weekCount})` },
                {
                  id: 'master',
                  label: `Master JSON (${masterStockCount > 0 ? `${masterStockCount.toLocaleString()}+` : 'All Stocks'})`,
                },
                {
                  id: 'year',
                  label:
                    selectedMonthNums.length > 0
                      ? `Filter Months (${selectedMonthNums.length}/12)`
                      : `Filter Months (1–12)`,
                },
                { id: 'all', label: `All Tracked (${calItems.length})` },
              ] as Array<{ id: TimeScope; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'year') {
                    enterYearPicker();
                  } else {
                    setSelectedDay('');
                    setScope(tab.id);
                    if (tab.id === 'master') setMasterPage(1);
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  scope === tab.id && !selectedDay
                    ? tab.id === 'master'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-blue-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}

            {selectedDay && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-cyan-600 text-white">
                Day: {formatShortDate(selectedDay)}
                <button
                  type="button"
                  onClick={() => setSelectedDay('')}
                  className="hover:opacity-80 cursor-pointer font-black"
                  aria-label="Clear selected day"
                >
                  ×
                </button>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <label htmlFor="quarterly-sort-select" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Sort:
              </label>
              <select
                id="quarterly-sort-select"
                value={currentSortPreset}
                onChange={(e) => handleSortPresetChange(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer pr-1"
              >
                <option value="default" className="dark:bg-slate-900">Default (Release Date &amp; Score)</option>
                <option value="surprise_desc" className="dark:bg-slate-900">EPS Surprise: Highest Beat First</option>
                <option value="surprise_asc" className="dark:bg-slate-900">EPS Surprise: Biggest Miss First</option>
                <option value="score_desc" className="dark:bg-slate-900">Result Score: Best to Worst</option>
                <option value="score_asc" className="dark:bg-slate-900">Result Score: Worst to Best</option>
                <option value="profit_desc" className="dark:bg-slate-900">Profit Growth (YoY): High to Low</option>
                <option value="revenue_desc" className="dark:bg-slate-900">Revenue Growth (YoY): High to Low</option>
                <option value="date_asc" className="dark:bg-slate-900">Release Date: Earliest First</option>
                <option value="date_desc" className="dark:bg-slate-900">Release Date: Latest First</option>
              </select>
            </div>

            <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
              {(['ALL', 'NSE', 'US'] as const).map((mkt) => (
                <button
                  key={mkt}
                  type="button"
                  onClick={() => setMarketFilter(mkt)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                    marketFilter === mkt
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {mkt === 'ALL' ? 'All Markets' : mkt}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  if (addFeedback) setAddFeedback(null);
                }}
                placeholder="Search ANY NSE, BSE or US company..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 w-56 sm:w-64"
              />
            </div>
          </div>
        </div>

        {(searchText.trim().length >= 2 && (globalSearching || unloadedGlobalMatches.length > 0)) && (
          <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-800/60 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-blue-700 dark:text-blue-300">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" />
                Master Stock File &amp; Live Exchange Search ({masterStockCount > 0 ? `${masterStockCount.toLocaleString()}+ NSE` : 'All NSE'}, BSE &amp; US)
              </span>
              {globalSearching && (
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-semibold">
                  <Loader2 className="w-3 h-3 animate-spin" /> Searching master file...
                </span>
              )}
            </div>
            {unloadedGlobalMatches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {unloadedGlobalMatches.map((m) => {
                  const cleanSym = m.symbol.toUpperCase().replace(/\.(NS|BO)$/i, '');
                  const normMkt = m.market === 'US' ? 'US' : 'NSE';
                  const key = `${normMkt}:${cleanSym}`;
                  const isAdding = addingCompanyKey === key;
                  return (
                    <button
                      key={`${m.market}-${m.symbol}`}
                      type="button"
                      disabled={isAdding}
                      onClick={() => handleAddAnyCompany(m)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 hover:border-blue-500 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-xs cursor-pointer disabled:opacity-60 transition-colors"
                    >
                      {isAdding ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                      ) : (
                        <Plus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      )}
                      <span className="font-extrabold">{cleanSym}</span>
                      <span className="text-[10px] px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                        {m.market}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[160px] truncate">
                        {m.longName}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {addFeedback && (
          <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span>{addFeedback}</span>
            <button
              type="button"
              onClick={() => setAddFeedback(null)}
              className="text-emerald-600 dark:text-emerald-400 font-black hover:opacity-80 cursor-pointer"
              aria-label="Dismiss notice"
            >
              ×
            </button>
          </div>
        )}

        {customTracked.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-semibold text-slate-500 dark:text-slate-400">Your Added Companies:</span>
            {customTracked.map((c) => (
              <span
                key={`${c.market}-${c.symbol}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-bold"
              >
                <button
                  type="button"
                  onClick={() => setSearchText(c.symbol)}
                  className="hover:underline cursor-pointer"
                >
                  {c.symbol}
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveCustomCompany(c.symbol, c.market)}
                  className="hover:text-rose-500 cursor-pointer font-black ml-0.5"
                  aria-label={`Remove ${c.symbol}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {isYearMode && (
          <QuarterlyMonthMultiSelect
            year={selectedYear}
            availableYears={availableYears}
            onChangeYear={(yr) => enterYearPicker(yr)}
            selectedMonths={selectedMonthNums}
            onChangeSelectedMonths={handleChangeSelectedMonths}
            currentMonthKey={todayIso.slice(0, 7)}
            monthSummaries={yrRes && yrRes.year === selectedYear ? yrRes.monthSummaries : undefined}
            matchingCountByMonth={matchingCountByMonth}
            hasActiveFilters={hasActiveFilters}
            loading={yearlyState.loading}
            onExpandAll={() => setAllMonthsCollapsed(false)}
            onCollapseAll={() => setAllMonthsCollapsed(true)}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
              <Target className="w-3.5 h-3.5 text-blue-500" /> Analyst Estimates:
            </span>
            {(
              [
                { id: 'all', label: `All (${scopedItems.length})` },
                { id: 'beat', label: `Exceeded Estimates (${scopeEstimateCounts.beat})` },
                { id: 'miss', label: `Missed Estimates (${scopeEstimateCounts.miss})` },
                { id: 'inline', label: `In-Line (${scopeEstimateCounts.inline})` },
                { id: 'no-estimate', label: `No Estimate (${scopeEstimateCounts.noEst})` },
              ] as Array<{ id: EstimateFilter; label: string }>
            ).map((ef) => (
              <button
                key={ef.id}
                type="button"
                onClick={() => {
                  setEstimateFilter(ef.id);
                  if (ef.id === 'beat') {
                    setSortBy('surprise');
                    setSortDir('desc');
                  } else if (ef.id === 'miss') {
                    setSortBy('surprise');
                    setSortDir('asc');
                  }
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  estimateFilter === ef.id
                    ? ef.id === 'beat'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : ef.id === 'miss'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : ef.id === 'inline'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {ef.label}
              </button>
            ))}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSelectedDay('');
                setVerdictFilter('all');
                setEstimateFilter('all');
                setSearchText('');
                setSortBy('default');
                setSortDir('desc');
              }}
              className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Reset All Filters
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
            <Filter className="w-3.5 h-3.5" /> Result Quality:
          </span>
          {(
            [
              { id: 'all', label: 'All Verdicts' },
              { id: 'good', label: 'Good Results Only' },
              { id: 'mixed', label: 'Mixed' },
              { id: 'weak', label: 'Not Good (Weak)' },
              { id: 'upcoming', label: 'Upcoming' },
            ] as Array<{ id: VerdictFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setVerdictFilter(f.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                verdictFilter === f.id
                  ? f.id === 'good'
                    ? 'bg-emerald-600 text-white'
                    : f.id === 'weak'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {isMasterMode && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                  <Database className="w-3.5 h-3.5" />
                  Centralized Master JSON ({masterDirState.res?.sourceFile || 'data/angel-map.json'})
                </span>
                {masterDirState.res && (
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {masterDirState.res.totalNse.toLocaleString()} NSE · {masterDirState.res.totalBse.toLocaleString()} BSE ·{' '}
                    {masterDirState.res.totalMatched.toLocaleString()} matched
                  </span>
                )}
              </div>

              <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
                {(['NSE', 'BSE', 'ALL'] as const).map((mkt) => (
                  <button
                    key={mkt}
                    type="button"
                    onClick={() => {
                      setMasterMarket(mkt);
                      setMasterSegment('ALL');
                      setMasterPage(1);
                    }}
                    className={`px-2 py-0.5 rounded-md font-bold cursor-pointer transition-colors ${
                      masterMarket === mkt
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {mkt === 'ALL' ? 'All Exchanges' : mkt}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'ALL', label: 'All Master Stocks' },
                { id: 'Bank Nifty', label: 'Bank Nifty (incl. CANBK)' },
                { id: 'Nifty 50', label: 'Nifty 50' },
                { id: 'FinNifty', label: 'FinNifty' },
                { id: 'Midcap Nifty', label: 'Midcap Nifty' },
                { id: 'NSE F&O', label: 'NSE F&O' },
                { id: 'NSE Equity', label: 'All Other NSE' },
              ].map((seg) => {
                const count = seg.id === 'ALL' ? masterDirState.res?.totalEquities : masterDirState.res?.segmentCounts?.[seg.id];
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => {
                      setMasterSegment(seg.id);
                      if (seg.id !== 'ALL') setMasterMarket('NSE');
                      setMasterPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                      masterSegment === seg.id
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {seg.label}
                    {typeof count === 'number' && count > 0 ? ` (${count.toLocaleString()})` : ''}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMasterLetter('');
                    setMasterPage(1);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                    masterLetter === ''
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  All
                </button>
                {'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setMasterLetter(masterLetter === ch ? '' : ch);
                      setMasterPage(1);
                    }}
                    className={`w-6 h-5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                      masterLetter === ch
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>

              {masterDirState.res && masterDirState.res.totalPages > 1 && (
                <div className="inline-flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    disabled={masterPage <= 1 || isLoading}
                    onClick={() => setMasterPage((p) => Math.max(1, p - 1))}
                    className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="font-mono font-bold text-slate-600 dark:text-slate-300 px-1">
                    Page {masterDirState.res.page} / {masterDirState.res.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={masterPage >= masterDirState.res.totalPages || isLoading}
                    onClick={() => setMasterPage((p) => Math.min(masterDirState.res!.totalPages, p + 1))}
                    className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {!isYearMode && !isMasterMode && activeDatesInMonth.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 mr-1">
              Active Days in {formatMonthLabel(selectedMonth).split(' ')[0]}:
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedDay('');
                setScope('month');
              }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold shrink-0 cursor-pointer transition-colors ${
                !selectedDay && scope === 'month'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              All Month
            </button>
            {activeDatesInMonth.map((d) => {
              const isSelected = selectedDay === d.date;
              const isTodayChip = d.date === todayIso;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setSelectedDay(isSelected ? '' : d.date)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold shrink-0 cursor-pointer border transition-colors ${
                    isSelected
                      ? 'bg-cyan-600 text-white border-cyan-500'
                      : isTodayChip
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                  }`}
                >
                  {formatShortDate(d.date)} {isTodayChip ? '· Today' : ''} ({d.count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {isLoading &&
        ((isYearMode && yearMonths.length === 0) ||
          (isMasterMode && masterBatchState.items.length === 0) ||
          (!isYearMode && !isMasterMode && calItems.length === 0)) && (
        <div className="space-y-2.5" aria-busy="true">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
          ))}
        </div>
      )}

      {!isLoading && isYearMode && yrRes && !yrRes.success && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 flex items-center gap-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{yrRes.error || 'Could not load full-year quarterly results schedule right now.'}</span>
        </div>
      )}

      {!isLoading && !isYearMode && calRes && !calRes.success && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 flex items-center gap-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{calRes.error || 'Could not load quarterly results calendar right now.'}</span>
        </div>
      )}

      {isYearMode && !isLoading && selectedMonthNums.length === 0 && (
        <div className="p-6 sm:p-7 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/12 text-blue-600 dark:text-blue-400 mx-auto flex items-center justify-center">
            <CalendarRange className="w-5 h-5" />
          </div>
          <p className="text-sm font-extrabold text-slate-900 dark:text-white">
            Toggle Specific Months (1–12) of {selectedYear} to Fetch Results
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            No months are loaded automatically. Click any individual month (01 Jan – 12 Dec) or quarter preset above to fetch quarterly results strictly for those periods, or use a quick option below.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                const currM = Number(todayIso.slice(5, 7)) || 1;
                handleChangeSelectedMonths([currM]);
              }}
              className="px-4 py-2 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
            >
              Fetch {formatMonthLabel(todayIso.slice(0, 7))} Only
            </button>
            <button
              type="button"
              onClick={() => handleChangeSelectedMonths([10, 11, 12])}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              Fetch Q4 (Oct–Dec {selectedYear})
            </button>
            <button
              type="button"
              onClick={selectAllTwelveMonths}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer shadow-xs"
            >
              <CheckSquare className="w-4 h-4" />
              Fetch All 12 Months ({selectedYear})
            </button>
          </div>
        </div>
      )}

      {isYearMode && selectedMonthNums.length > 0 && yrRes?.success && (!isLoading || yearMonths.length > 0) && (
        <div className="space-y-4">
          {totalFilteredYearReleases === 0 ? (
            <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 text-center space-y-2.5">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                No quarterly releases matched your filters in the {selectedYearMonths.length} selected {selectedYearMonths.length === 1 ? 'month' : 'months'} of {selectedYear}.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {unloadedGlobalMatches.length > 0
                  ? 'Click any listed company below from the Master Stock File to load its live quarterly results:'
                  : `Try selecting additional months above, clearing active filters, or searching any stock symbol from the Master Stock File.`}
              </p>
              {unloadedGlobalMatches.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {unloadedGlobalMatches.map((m) => {
                    const cleanSym = m.symbol.toUpperCase().replace(/\.(NS|BO)$/i, '');
                    const normMkt = m.market === 'US' ? 'US' : 'NSE';
                    const key = `${normMkt}:${cleanSym}`;
                    const isAdding = addingCompanyKey === key;
                    return (
                      <button
                        key={`empty-${m.market}-${m.symbol}`}
                        type="button"
                        disabled={isAdding}
                        onClick={() => handleAddAnyCompany(m)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {isAdding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                        Load {cleanSym} ({m.market}) — {m.longName}
                      </button>
                    );
                  })}
                </div>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setVerdictFilter('all');
                    setEstimateFilter('all');
                    setSearchText('');
                    setSortBy('default');
                    setSortDir('desc');
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  Reset All Filters
                </button>
              )}
            </div>
          ) : (
            filteredYearMonths.map((mb) => {
              if (mb.filteredItems.length === 0 && (hasActiveFilters || mb.count === 0)) {
                return (
                  <div
                    key={mb.month}
                    className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 px-4 py-2.5 flex items-center justify-between text-xs text-slate-400"
                  >
                    <span className="font-bold text-slate-600 dark:text-slate-300">{mb.monthName}</span>
                    <span>
                      {mb.count === 0
                        ? 'No tracked quarterly releases in this month'
                        : `0 of ${mb.count} matched active filters`}
                    </span>
                  </div>
                );
              }

              const isCollapsed = !!collapsedMonths[mb.month];
              const isCurrentMonth = mb.month === todayIso.slice(0, 7);

              return (
                <div
                  key={mb.month}
                  className={`rounded-xl border overflow-hidden ${
                    isCurrentMonth
                      ? 'border-emerald-300/80 dark:border-emerald-700/60'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleMonthCollapse(mb.month)}
                    className={`w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left transition-colors cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-800 ${
                      isCurrentMonth
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'bg-slate-50 dark:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-sm font-black text-slate-900 dark:text-white">
                        {mb.monthName}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-600/12 text-blue-700 dark:text-blue-300">
                        {mb.filteredItems.length} {mb.filteredItems.length === 1 ? 'Release' : 'Releases'}
                      </span>
                      {mb.todayCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-600 text-white">
                          {mb.todayCount} Today
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-[11px] font-bold">
                      {mb.filteredBeat > 0 && (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Exceeded: {mb.filteredBeat}
                        </span>
                      )}
                      {mb.filteredMiss > 0 && (
                        <span className="text-rose-600 dark:text-rose-400">
                          Missed: {mb.filteredMiss}
                        </span>
                      )}
                      {mb.filteredGood > 0 && (
                        <span className="hidden sm:inline text-slate-600 dark:text-slate-300">
                          Good: {mb.filteredGood}
                        </span>
                      )}
                      <span className="text-slate-400">
                        {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                      </span>
                    </div>
                  </button>

                  {!isCollapsed && mb.filteredItems.length > 0 && (
                    <div className="px-3 sm:px-4 pb-2 bg-white dark:bg-slate-900">
                      {renderResultsTable(mb.filteredItems, mb.month)}
                    </div>
                  )}

                  {!isCollapsed && mb.filteredItems.length === 0 && (
                    <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900">
                      No quarterly releases matched your filters in {mb.monthName}.
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {isMasterMode && !isLoading && masterBatchState.error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 flex items-center gap-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{masterBatchState.error}</span>
        </div>
      )}

      {!isYearMode && !isLoading && (isMasterMode ? !masterBatchState.error : calRes?.success) && filteredAndSortedItems.length === 0 && (
        <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 text-center space-y-2.5">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
            {isMasterMode
              ? 'No companies on this Master JSON page matched your active filters.'
              : estimateFilter === 'beat'
              ? 'No companies in this time window exceeded analyst estimates.'
              : estimateFilter === 'miss'
              ? 'No companies in this time window missed analyst estimates.'
              : selectedDay
              ? `No tracked companies have quarterly results scheduled on ${formatShortDate(selectedDay)}.`
              : scope === 'today'
              ? `No tracked companies have quarterly results scheduled today (${formatShortDate(todayIso)}).`
              : scope === 'month'
              ? `No tracked companies matched your filters in ${formatMonthLabel(selectedMonth)}.`
              : 'No companies match your current filters.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isMasterMode
              ? 'Try switching segments, picking another letter or page above, or resetting active estimate/quality filters.'
              : `Use the 12-Month Picker (${selectedYear}) to choose specific months, or open the Master JSON tab to browse all ${masterStockCount.toLocaleString()}+ stocks.`}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {!isMasterMode && (
              <button
                type="button"
                onClick={() => enterYearPicker()}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Choose Months ({selectedYear})
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDay('');
                  setVerdictFilter('all');
                  setEstimateFilter('all');
                  setSearchText('');
                  setSortBy('default');
                  setSortDir('desc');
                }}
                className="px-3.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>
      )}

      {!isYearMode && filteredAndSortedItems.length > 0 && renderResultsTable(filteredAndSortedItems, scope)}

      {(isYearMode ? yrRes?.source : isMasterMode ? masterDirState.res?.sourceFile : calRes?.source) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
          <span>
            Source:{' '}
            {isYearMode
              ? yrRes?.source
              : isMasterMode
              ? `Centralized Master JSON (${masterDirState.res?.sourceFile || 'data/angel-map.json'}) + Yahoo Finance Live`
              : calRes?.source}
          </span>
          <span>
            {isYearMode
              ? `Showing ${totalFilteredYearReleases} quarterly releases across ${selectedYearMonths.length} selected ${
                  selectedYearMonths.length === 1 ? 'month' : 'months'
                } of ${selectedYear} (${yrRes?.uniqueCompanies ?? 0} companies)`
              : isMasterMode && masterDirState.res
              ? `Page ${masterDirState.res.page} of ${masterDirState.res.totalPages} · ${filteredAndSortedItems.length} live results (${masterDirState.res.totalMatched.toLocaleString()} matched in Master JSON)`
              : `Showing ${filteredAndSortedItems.length} of ${calItems.length} tracked companies`}
          </span>
        </div>
      )}
    </div>
  );
};

export default QuarterlyEarningsCalendar;
