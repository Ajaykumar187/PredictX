import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { userKey } from '../utils/storage';
import {
  trainReport,
  type IPOSample,
  type ValuationRating,
  type FinancialHealth,
  type OfferStructure,
  type SectorMomentum,
} from '../utils/ipoModel';
import { calculateIPOScore, type IPORatingResult } from '../utils/ipoPredictor';
import { IpoPostListingSparkline } from '../components/IpoPostListingSparkline';
import {
  Rocket,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Plus,
  Search,
  ShieldCheck,
  ShieldAlert,
  Shield,
  SlidersHorizontal,
  X,
  ChevronDown,
  Calendar,
  Layers,
  Briefcase,
  IndianRupee,
  Users,
  Sparkles,
  ExternalLink,
} from 'lucide-react';

type IPORiskRating = 'Low' | 'Medium' | 'High';

interface IPOAIGroundingSource {
  title: string;
  uri: string;
}

interface IPOAIPrediction {
  name: string;
  predictedGainPct: number;
  gainLowPct: number;
  gainHighPct: number;
  predictedListingPrice: number | null;
  confidencePct: number;
  verdict: 'Strong Apply' | 'Apply' | 'Neutral' | 'Avoid';
  fundamentalGrade: 'Strong' | 'Stable' | 'Weak';
  fundamentals: {
    revenueSummary: string;
    profitMarginSummary: string;
    debtRatioSummary: string;
  };
  rationale: string;
  sources: IPOAIGroundingSource[];
  model: string;
  generatedAt: string;
}

interface LiveIPO {
  name: string;
  sector?: string;
  status: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  category: 'Mainboard' | 'SME';
  hasAnchorBook?: boolean;
  financialProfile?: FinancialHealth;
  riskRating?: IPORiskRating;
  riskSummary?: string;
  priceLow: number | null;
  priceHigh: number | null;
  issueSizeCr: number | null;
  lotSize: number | null;
  dates: string;
  listingDate?: string;
  subscriptionX: number | null;
  qibSubX: number | null;
  niiSubX: number | null;
  retailSubX: number | null;
  sources: string[];
}

type StatusFilter = 'All' | 'Open' | 'Upcoming' | 'Listed' | 'Closed';
type RiskFilter = 'All' | IPORiskRating;

const TRAIN_BASE = 'predictx_ipo_training_v2';
const loadTrain = (): IPOSample[] => {
  try {
    return JSON.parse(localStorage.getItem(userKey(TRAIN_BASE)) || '[]');
  } catch {
    return [];
  }
};

function fmtPriceBand(low: number | null, high: number | null): string {
  if (!high && !low) return '—';
  if (low && high && low !== high) return `₹${low}–₹${high}`;
  return `₹${high || low}`;
}

function resolveRiskBadge(ipo: LiveIPO): { rating: IPORiskRating; summary: string } {
  if (ipo.riskRating) {
    return {
      rating: ipo.riskRating,
      summary: ipo.riskSummary || 'Based on company issue scale, anchor/QIB validation & segment risk',
    };
  }
  if (ipo.category === 'SME') {
    return { rating: 'High', summary: 'SME segment · Smaller scale & higher lot liquidity risk' };
  }
  if ((ipo.issueSizeCr ?? 0) >= 1000 && (ipo.qibSubX ?? 0) >= 3) {
    return { rating: 'Low', summary: 'Large Mainboard scale · Institutional QIB backing' };
  }
  return { rating: 'Medium', summary: 'Standard Mainboard issue profile' };
}

export const IPOPredictorPage: React.FC = () => {
  const [companyName, setCompanyName] = useState('');
  const [category, setCategory] = useState<'Mainboard' | 'SME'>('Mainboard');
  const [ipoStatus, setIpoStatus] = useState<LiveIPO['status']>('Open');
  const [priceLow, setPriceLow] = useState(0);
  const [priceHigh, setPriceHigh] = useState(0);
  const [issueSize, setIssueSize] = useState(0);
  const [lotSize, setLotSize] = useState(0);
  const [overallSub, setOverallSub] = useState(0);
  const [qibSub, setQibSub] = useState(0);
  const [niiSub, setNiiSub] = useState(0);
  const [retailSub, setRetailSub] = useState(0);
  const [valuation, setValuation] = useState<ValuationRating>('Fair');
  const [financials, setFinancials] = useState<FinancialHealth>('Stable');
  const [offerType, setOfferType] = useState<OfferStructure>('Mixed');
  const [sectorMomentum, setSectorMomentum] = useState<SectorMomentum>('Neutral');
  const [selectedLiveName, setSelectedLiveName] = useState<string | null>(null);
  const [expandedIpoKey, setExpandedIpoKey] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [sectorFilter, setSectorFilter] = useState<string>('All');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [train, setTrain] = useState<IPOSample[]>(loadTrain);
  const report = useMemo(() => trainReport(train), [train]);
  const [live, setLive] = useState<{
    ipos: LiveIPO[];
    sources: string[];
    errors: string[];
    fetchedAt?: string;
  } | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);

  const [tName, setTName] = useState('');
  const [tSub, setTSub] = useState('');
  const [tQib, setTQib] = useState('');
  const [tSize, setTSize] = useState('');
  const [tGain, setTGain] = useState('');

  const [aiPredictions, setAiPredictions] = useState<Record<string, IPOAIPrediction>>({});
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSingleBusy, setAiSingleBusy] = useState(false);
  const [aiSingleError, setAiSingleError] = useState<string | null>(null);
  const [customAiResult, setCustomAiResult] = useState<IPOAIPrediction | null>(null);

  const [revCrInput, setRevCrInput] = useState('');
  const [revGrowthInput, setRevGrowthInput] = useState('');
  const [profitMarginInput, setProfitMarginInput] = useState('');
  const [debtEquityInput, setDebtEquityInput] = useState('');

  const runBatchAiForecast = useCallback(async (ipos: LiveIPO[], force = false) => {
    if (!ipos.length) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ipo/ai-predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          force,
          ipos: ipos.slice(0, 25).map((i) => ({
            name: i.name,
            sector: i.sector,
            category: i.category,
            status: i.status,
            priceLow: i.priceLow,
            priceHigh: i.priceHigh,
            issueSizeCr: i.issueSizeCr,
            lotSize: i.lotSize,
            hasAnchorBook: i.hasAnchorBook,
            subscriptionX: i.subscriptionX,
            qibSubX: i.qibSubX,
            niiSubX: i.niiSubX,
            retailSubX: i.retailSubX,
          })),
        }),
      });
      const data = await res.json();
      if (data?.predictions && typeof data.predictions === 'object') {
        setAiPredictions((prev) => ({ ...prev, ...data.predictions }));
      }
      if (!res.ok || !data?.ok) {
        setAiError(data?.error || 'AI IPO forecast service returned an error.');
      }
    } catch (e: any) {
      setAiError(e?.message || 'Unable to reach AI IPO forecast service.');
    } finally {
      setAiBusy(false);
    }
  }, []);

  const refreshLive = useCallback(async (force = false) => {
    setLiveBusy(true);
    try {
      const r = await fetch(`/api/ipo/live${force ? '?force=1' : ''}`);
      const d = await r.json();
      const nextIpos: LiveIPO[] = d.ipos || [];
      setLive({
        ipos: nextIpos,
        sources: d.sources || [],
        errors: d.errors || [],
        fetchedAt: d.fetchedAt,
      });
      if (nextIpos.length > 0) {
        runBatchAiForecast(nextIpos, force);
      }
    } catch (e: any) {
      setLive({ ipos: [], sources: [], errors: [e?.message || 'Network error'] });
    } finally {
      setLiveBusy(false);
    }
  }, [runBatchAiForecast]);

  useEffect(() => {
    refreshLive();
    const t = setInterval(() => refreshLive(), 5 * 60_000);
    return () => clearInterval(t);
  }, [refreshLive]);

  const persistTrain = (rows: IPOSample[]) => {
    setTrain(rows);
    try {
      localStorage.setItem(userKey(TRAIN_BASE), JSON.stringify(rows));
    } catch {}
  };

  const compute = useCallback(
    () =>
      calculateIPOScore({
        companyName,
        category,
        status: ipoStatus,
        priceBandLow: priceLow || undefined,
        priceBandHigh: priceHigh || undefined,
        issueSizeCr: issueSize || undefined,
        lotSize: lotSize || undefined,
        overallSubX: overallSub,
        qibSubX: qibSub,
        niiSubX: niiSub,
        retailSubX: retailSub,
        valuation,
        financials,
        offerType,
        sectorMomentum,
        model: report,
      }),
    [
      companyName,
      category,
      ipoStatus,
      priceLow,
      priceHigh,
      issueSize,
      lotSize,
      overallSub,
      qibSub,
      niiSub,
      retailSub,
      valuation,
      financials,
      offerType,
      sectorMomentum,
      report,
    ]
  );

  const [result, setResult] = useState<IPORatingResult | null>(null);
  useEffect(() => {
    setResult(compute());
  }, [compute]);

  const handleAnalyze = (e: React.FormEvent) => {
    e.preventDefault();
    setResult(compute());
  };

  const runSingleAiForecast = useCallback(async () => {
    const trimmedName = companyName.trim();
    if (!trimmedName) {
      setAiSingleError('Enter or select a company / IPO name first.');
      return;
    }
    setAiSingleBusy(true);
    setAiSingleError(null);
    try {
      const res = await fetch('/api/ipo/ai-predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          force: true,
          ipo: {
            name: trimmedName,
            category,
            status: ipoStatus,
            priceLow: priceLow || null,
            priceHigh: priceHigh || null,
            issueSizeCr: issueSize || null,
            lotSize: lotSize || null,
            subscriptionX: overallSub || null,
            qibSubX: qibSub || null,
            niiSubX: niiSub || null,
            retailSubX: retailSub || null,
            revenueCr: revCrInput !== '' && Number.isFinite(Number(revCrInput)) ? Number(revCrInput) : null,
            revenueGrowthPct: revGrowthInput !== '' && Number.isFinite(Number(revGrowthInput)) ? Number(revGrowthInput) : null,
            profitMarginPct: profitMarginInput !== '' && Number.isFinite(Number(profitMarginInput)) ? Number(profitMarginInput) : null,
            debtToEquity: debtEquityInput !== '' && Number.isFinite(Number(debtEquityInput)) ? Number(debtEquityInput) : null,
          },
        }),
      });
      const data = await res.json();
      const pred: IPOAIPrediction | undefined =
        data?.predictions?.[trimmedName] || (Object.values(data?.predictions || {})[0] as IPOAIPrediction | undefined);
      if (!res.ok || !data?.ok || !pred) {
        setAiSingleError(data?.error || 'Unable to generate AI fundamental forecast.');
        return;
      }
      setCustomAiResult(pred);
      setAiPredictions((prev) => ({ ...prev, [trimmedName]: pred }));
      setFinancials(pred.fundamentalGrade);
    } catch (e: any) {
      setAiSingleError(e?.message || 'Network error calling AI forecast service.');
    } finally {
      setAiSingleBusy(false);
    }
  }, [
    companyName,
    category,
    ipoStatus,
    priceLow,
    priceHigh,
    issueSize,
    lotSize,
    overallSub,
    qibSub,
    niiSub,
    retailSub,
    revCrInput,
    revGrowthInput,
    profitMarginInput,
    debtEquityInput,
  ]);

  const useLive = (i: LiveIPO) => {
    const nextPriceHigh = i.priceHigh ?? 0;
    const nextPriceLow = i.priceLow ?? nextPriceHigh;
    const nextIssueSize = i.issueSizeCr ?? 0;
    const nextLotSize = i.lotSize ?? 0;
    const nextOverallSub = i.subscriptionX ?? 0;
    const nextQibSub = i.qibSubX ?? 0;
    const nextNiiSub = i.niiSubX ?? 0;
    const nextRetailSub = i.retailSubX ?? 0;
    const existingAi = aiPredictions[i.name] || null;

    setSelectedLiveName(i.name);
    setCompanyName(i.name);
    setCategory(i.category || 'Mainboard');
    setIpoStatus(i.status || 'Open');
    setPriceHigh(nextPriceHigh);
    setPriceLow(nextPriceLow);
    setIssueSize(nextIssueSize);
    setLotSize(nextLotSize);
    setOverallSub(nextOverallSub);
    setQibSub(nextQibSub);
    setNiiSub(nextNiiSub);
    setRetailSub(nextRetailSub);
    setCustomAiResult(existingAi);
    setAiSingleError(null);
    if (existingAi?.fundamentalGrade) {
      setFinancials(existingAi.fundamentalGrade);
    } else if (i.financialProfile) {
      setFinancials(i.financialProfile);
    }

    if (formRef.current) {
      formRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const availableSectors = useMemo(() => {
    const set = new Set<string>();
    for (const i of live?.ipos || []) {
      if (i.sector) set.add(i.sector);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [live]);

  const filteredIpos = useMemo(() => {
    const list = live?.ipos || [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((i) => {
      if (statusFilter !== 'All' && i.status !== statusFilter) return false;
      const itemSector = i.sector || 'Diversified Services';
      if (sectorFilter !== 'All' && itemSector !== sectorFilter) return false;
      const risk = resolveRiskBadge(i).rating;
      if (riskFilter !== 'All' && risk !== riskFilter) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        itemSector.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        risk.toLowerCase().includes(q)
      );
    });
  }, [live, statusFilter, sectorFilter, riskFilter, searchQuery]);

  const statusCounts = useMemo(() => {
    const list = live?.ipos || [];
    return {
      All: list.length,
      Open: list.filter((i) => i.status === 'Open').length,
      Upcoming: list.filter((i) => i.status === 'Upcoming').length,
      Listed: list.filter((i) => i.status === 'Listed').length,
      Closed: list.filter((i) => i.status === 'Closed').length,
    };
  }, [live]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'All' ||
    sectorFilter !== 'All' ||
    riskFilter !== 'All';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('All');
    setSectorFilter('All');
    setRiskFilter('All');
  };

  const addTrain = () => {
    const s = Number(tSub);
    const q = tQib !== '' ? Number(tQib) : undefined;
    const sz = tSize !== '' ? Number(tSize) : undefined;
    const a = Number(tGain);
    if (!tName.trim() || !Number.isFinite(s) || s <= 0 || !Number.isFinite(a) || tGain === '' || tSub === '') return;
    persistTrain([
      ...train,
      {
        name: tName.trim(),
        subX: s,
        qibX: Number.isFinite(q) ? q : undefined,
        issueSizeCr: Number.isFinite(sz) ? sz : undefined,
        actualGainPct: a,
      },
    ]);
    setTName('');
    setTSub('');
    setTQib('');
    setTSize('');
    setTGain('');
  };

  const verdictStyle = (rec: IPORatingResult['recommendation']) => {
    if (rec === 'STRONG APPLY') {
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/35';
    }
    if (rec.startsWith('APPLY')) {
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/35';
    }
    if (rec === 'AVOID') {
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/35';
    }
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/35';
  };

  const riskBadgeStyle = (rating: IPORiskRating) => {
    if (rating === 'Low') {
      return 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30';
    }
    if (rating === 'High') {
      return 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/30';
    }
    return 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/30';
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
        <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Rocket className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <span>AI IPO Fundamental Predictor &amp; Live List</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          AI-driven Day-1 listing gain forecasts analyzing company fundamentals (revenue growth, profit margins, and debt ratios), financial <strong>IPO Risk</strong> ratings, live subscription demand, and post-listing performance sparklines. Click any row for full fundamentals or click <strong>Predict</strong> to customize inputs.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Live IPO List</h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Includes AI fundamental Day-1 listing forecasts directly in the list · click any row to inspect revenue, margins, debt ratios &amp; sparkline
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => live?.ipos && runBatchAiForecast(live.ipos, true)}
              disabled={aiBusy || !live?.ipos.length}
              className="h-8 inline-flex items-center gap-1.5 text-xs font-semibold px-3 rounded-lg border border-blue-200 dark:border-blue-500/40 bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/20 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <Sparkles className={`w-3.5 h-3.5 ${aiBusy ? 'animate-pulse' : ''}`} />
              <span>{aiBusy ? 'Analyzing...' : 'AI Forecast'}</span>
            </button>
            <button
              type="button"
              onClick={() => refreshLive(true)}
              disabled={liveBusy}
              className="h-8 inline-flex items-center gap-1.5 text-xs font-semibold px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${liveBusy ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search IPOs by company name or sector (e.g. IT, Banking, Pharma, Engineering)..."
              aria-label="Search IPO list by company name or sector"
              className="w-full h-9 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <select
              aria-label="Filter IPOs by sector"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
            >
              <option value="All">All Sectors</option>
              {availableSectors.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter IPOs by risk rating"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as RiskFilter)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
            >
              <option value="All">All Risk</option>
              <option value="Low">Low Risk</option>
              <option value="Medium">Medium Risk</option>
              <option value="High">High Risk</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full">
            {(['All', 'Open', 'Upcoming', 'Listed', 'Closed'] as StatusFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab} ({statusCounts[tab]})
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              Showing {filteredIpos.length} of {live?.ipos.length || 0} IPOs
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {aiError && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{aiError}</span>
            </div>
            {live?.ipos && live.ipos.length > 0 && (
              <button
                type="button"
                onClick={() => runBatchAiForecast(live.ipos, true)}
                disabled={aiBusy}
                className="text-[11px] font-bold text-amber-900 dark:text-amber-100 underline cursor-pointer shrink-0 disabled:opacity-50"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {live && live.ipos.length === 0 && !liveBusy && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            Live IPO feed is temporarily unavailable{live.errors.length ? ` (${live.errors.join(' | ')})` : ''}. You can still predict any IPO manually using the prediction model below.
          </p>
        )}

        {filteredIpos.length > 0 && (
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <th className="py-2.5 px-2 font-semibold">IPO &amp; Sector</th>
                  <th className="px-2 font-semibold">IPO Risk</th>
                  <th className="px-2 font-semibold">
                    <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400">
                      <Sparkles className="w-3 h-3" />
                      <span>AI Day-1 Gain</span>
                    </span>
                  </th>
                  <th className="px-2 font-semibold">Price Band</th>
                  <th className="px-2 font-semibold hidden md:table-cell">Issue Size</th>
                  <th className="px-2 font-semibold hidden lg:table-cell">Lot / Min Inv.</th>
                  <th className="px-2 font-semibold hidden xl:table-cell">Issue Dates</th>
                  <th className="px-2 font-semibold">Total Sub</th>
                  <th className="px-2 font-semibold hidden sm:table-cell">QIB</th>
                  <th className="px-2 text-right font-semibold">Predict</th>
                </tr>
              </thead>
              <tbody>
                {filteredIpos.map((i, idx) => {
                  const rowKey = `${i.name}::${i.category}::${i.dates || idx}`;
                  const isExpanded = expandedIpoKey === rowKey;
                  const minInv = i.priceHigh && i.lotSize ? Math.round(i.priceHigh * i.lotSize) : null;
                  const riskInfo = resolveRiskBadge(i);
                  const sectorLabel = i.sector || 'Diversified Services';
                  const aiPred = aiPredictions[i.name];
                  const toggleExpand = () =>
                    setExpandedIpoKey((prev) => (prev === rowKey ? null : rowKey));

                  return (
                    <React.Fragment key={rowKey}>
                      <tr
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        onClick={toggleExpand}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleExpand();
                          }
                        }}
                        className={`border-b border-slate-50 dark:border-slate-800/60 transition-colors cursor-pointer select-none focus:outline-none focus-visible:bg-blue-50/70 dark:focus-visible:bg-blue-950/30 ${
                          isExpanded
                            ? 'bg-slate-50/90 dark:bg-slate-800/60 border-b-0'
                            : selectedLiveName === i.name
                              ? 'bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-start gap-2">
                            <ChevronDown
                              className={`w-4 h-4 mt-0.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                                isExpanded ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                                <span>{i.name}</span>
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                    i.status === 'Open'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                      : i.status === 'Upcoming'
                                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400'
                                        : i.status === 'Listed'
                                          ? 'bg-violet-500/15 text-violet-700 dark:text-violet-400'
                                          : 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  {i.status}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span>{sectorLabel}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[10px]">{i.category}</span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-2 whitespace-nowrap">
                          <span
                            title={riskInfo.summary}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${riskBadgeStyle(
                              riskInfo.rating
                            )}`}
                          >
                            {riskInfo.rating === 'Low' ? (
                              <ShieldCheck className="w-3 h-3 shrink-0" />
                            ) : riskInfo.rating === 'High' ? (
                              <ShieldAlert className="w-3 h-3 shrink-0" />
                            ) : (
                              <Shield className="w-3 h-3 shrink-0" />
                            )}
                            <span>{riskInfo.rating}</span>
                          </span>
                        </td>

                        <td className="px-2 whitespace-nowrap">
                          {aiPred ? (
                            <div title={aiPred.rationale} className="space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums font-extrabold ${
                                    aiPred.predictedGainPct >= 10
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                      : aiPred.predictedGainPct >= 0
                                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400'
                                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                                  }`}
                                >
                                  {aiPred.predictedGainPct >= 0 ? '+' : ''}
                                  {aiPred.predictedGainPct}%
                                </span>
                                {aiPred.predictedListingPrice && (
                                  <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    → ₹{aiPred.predictedListingPrice.toLocaleString('en-IN')}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                {aiPred.verdict} · {aiPred.confidencePct}%
                              </div>
                            </div>
                          ) : aiBusy ? (
                            <div className="space-y-1">
                              <div className="h-4 w-14 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                              <div className="h-2.5 w-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 font-mono" title={aiError || 'AI forecast pending'}>
                              —
                            </span>
                          )}
                        </td>

                        <td className="px-2 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {fmtPriceBand(i.priceLow, i.priceHigh)}
                        </td>
                        <td className="px-2 hidden md:table-cell font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {i.issueSizeCr ? `₹${i.issueSizeCr.toLocaleString('en-IN')} Cr` : '—'}
                        </td>
                        <td className="px-2 hidden lg:table-cell font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {i.lotSize ? `${i.lotSize} sh` : '—'}
                          {minInv ? ` · ₹${minInv.toLocaleString('en-IN')}` : ''}
                        </td>
                        <td className="px-2 hidden xl:table-cell text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {i.dates || '—'}
                        </td>
                        <td className="px-2 font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {i.subscriptionX != null ? `${i.subscriptionX}x` : '—'}
                        </td>
                        <td className="px-2 hidden sm:table-cell font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                          {i.qibSubX != null ? `${i.qibSubX}x` : '—'}
                        </td>
                        <td className="px-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              useLive(i);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer transition-colors whitespace-nowrap"
                          >
                            Predict
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                          <td colSpan={10} className="px-3 sm:px-4 pb-4 pt-2">
                            <div className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900/90 p-3.5 sm:p-4 space-y-3.5 shadow-xs">
                              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                                <div className="p-2.5 sm:p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                    <span>Issue Dates</span>
                                  </div>
                                  <div className="mt-1 text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                    {i.dates || 'To be announced'}
                                  </div>
                                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                    {i.listingDate ? `Listing: ${i.listingDate} · ${i.status}` : `Status: ${i.status}`}
                                  </div>
                                </div>

                                <div className="p-2.5 sm:p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    <IndianRupee className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span>Price Band</span>
                                  </div>
                                  <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                    {fmtPriceBand(i.priceLow, i.priceHigh) === '—'
                                      ? 'To be announced'
                                      : fmtPriceBand(i.priceLow, i.priceHigh)}
                                  </div>
                                  <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    {i.lotSize ? `Lot Size: ${i.lotSize.toLocaleString('en-IN')} shares` : 'Lot Size: TBA'}
                                  </div>
                                </div>

                                <div className="p-2.5 sm:p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    <Layers className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                                    <span>Issue Size</span>
                                  </div>
                                  <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                    {i.issueSizeCr ? `₹${i.issueSizeCr.toLocaleString('en-IN')} Cr` : 'Pending disclosure'}
                                  </div>
                                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                    {i.category} · {sectorLabel}
                                  </div>
                                </div>

                                <div className="p-2.5 sm:p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    <Briefcase className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                    <span>Min Lot Capital</span>
                                  </div>
                                  <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                    {minInv ? `₹${minInv.toLocaleString('en-IN')}` : 'To be announced'}
                                  </div>
                                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                    {i.hasAnchorBook ? 'Institutional Anchor Backed' : 'Anchor Book Pending'}
                                  </div>
                                </div>
                              </div>

                              <IpoPostListingSparkline
                                ipoName={i.name}
                                status={i.status}
                                issuePrice={i.priceHigh}
                                listingDate={i.listingDate}
                              />

                              <div className="p-3 rounded-lg border border-blue-200/70 dark:border-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                    <span>AI Fundamental Day-1 Listing Forecast</span>
                                  </div>
                                  {aiPred ? (
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span
                                        className={`text-xs font-mono tabular-nums font-extrabold px-2 py-0.5 rounded ${
                                          aiPred.predictedGainPct >= 10
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                            : aiPred.predictedGainPct >= 0
                                              ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400'
                                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                                        }`}
                                      >
                                        {aiPred.predictedGainPct >= 0 ? '+' : ''}
                                        {aiPred.predictedGainPct}% ({aiPred.gainLowPct}% to {aiPred.gainHighPct}%)
                                      </span>
                                      {aiPred.predictedListingPrice && (
                                        <span className="text-[11px] font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200">
                                          Est. ₹{aiPred.predictedListingPrice.toLocaleString('en-IN')}
                                        </span>
                                      )}
                                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                                        {aiPred.verdict} · Conf {aiPred.confidencePct}%
                                      </span>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => runBatchAiForecast([i], true)}
                                      disabled={aiBusy}
                                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
                                    >
                                      {aiBusy ? 'Analyzing fundamentals...' : 'Generate AI Forecast'}
                                    </button>
                                  )}
                                </div>

                                {aiPred ? (
                                  <>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                      <div className="p-2 rounded-md bg-white/90 dark:bg-slate-900/90 border border-slate-100 dark:border-slate-800">
                                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">
                                          Revenue &amp; Growth
                                        </span>
                                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                          {aiPred.fundamentals.revenueSummary}
                                        </span>
                                      </div>
                                      <div className="p-2 rounded-md bg-white/90 dark:bg-slate-900/90 border border-slate-100 dark:border-slate-800">
                                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">
                                          Profit Margins
                                        </span>
                                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                          {aiPred.fundamentals.profitMarginSummary}
                                        </span>
                                      </div>
                                      <div className="p-2 rounded-md bg-white/90 dark:bg-slate-900/90 border border-slate-100 dark:border-slate-800">
                                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">
                                          Debt Ratio &amp; Leverage
                                        </span>
                                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                          {aiPred.fundamentals.debtRatioSummary}
                                        </span>
                                      </div>
                                    </div>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                      {aiPred.rationale}
                                    </p>
                                    {aiPred.sources.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                        <span className="text-[10px] text-slate-400">Grounded sources:</span>
                                        {aiPred.sources.slice(0, 3).map((src, sIdx) => (
                                          <a
                                            key={sIdx}
                                            href={src.uri}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[10px] text-blue-600 dark:text-blue-400 hover:underline max-w-[180px] truncate"
                                          >
                                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                            <span className="truncate">{src.title}</span>
                                          </a>
                                        ))}
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {aiBusy
                                      ? 'Evaluating DRHP revenue, profit margins, and debt-to-equity ratios...'
                                      : aiError || 'Click Generate AI Forecast to analyze company revenue, profit margins, and debt ratios.'}
                                  </p>
                                )}
                              </div>

                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-2">
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                    <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                    <span>Subscription Demand Breakdown</span>
                                  </div>
                                  <div className="grid grid-cols-4 gap-2 text-center">
                                    <div className="px-2 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Total</span>
                                      <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                        {i.subscriptionX != null ? `${i.subscriptionX}x` : '—'}
                                      </span>
                                    </div>
                                    <div className="px-2 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">QIB</span>
                                      <span className="text-xs font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                                        {i.qibSubX != null ? `${i.qibSubX}x` : '—'}
                                      </span>
                                    </div>
                                    <div className="px-2 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">NII / HNI</span>
                                      <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                        {i.niiSubX != null ? `${i.niiSubX}x` : '—'}
                                      </span>
                                    </div>
                                    <div className="px-2 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Retail</span>
                                      <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                        {i.retailSubX != null ? `${i.retailSubX}x` : '—'}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                      Financial &amp; Risk Assessment
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      {i.financialProfile && (
                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                          Financials: {i.financialProfile}
                                        </span>
                                      )}
                                      <span
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold ${riskBadgeStyle(
                                          riskInfo.rating
                                        )}`}
                                      >
                                        {riskInfo.rating} Risk
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {riskInfo.summary}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-[10px] text-slate-400">
                                  Sources: {i.sources.length > 0 ? i.sources.join(' · ') : 'Live IPO feed'}
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedIpoKey(null)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors whitespace-nowrap"
                                  >
                                    Close details
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      window.dispatchEvent(
                                        new CustomEvent('predictx:research-company', {
                                          detail: { company: i.name },
                                        })
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 text-[11px] font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>Ask AI: Business &amp; Competitors</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => useLive(i)}
                                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
                                  >
                                    Predict Listing &amp; Return
                                  </button>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {live && live.ipos.length > 0 && filteredIpos.length === 0 && (
          <div className="py-8 text-center space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              No IPOs match your search or filter criteria.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Reset all filters
            </button>
          </div>
        )}

        {live && live.sources.length > 0 && (
          <p className="text-[10px] text-slate-400">
            Live IPO list synced automatically ({live.sources.join(' + ')}). Click any row to expand full issue details &amp; post-listing chart, or click <strong>Predict</strong> to run the model.
          </p>
        )}
      </div>

      <form
        ref={formRef}
        onSubmit={handleAnalyze}
        className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>IPO Prediction Model Inputs</span>
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Combines institutional &amp; retail demand with business fundamentals, valuation, offer type, and sector strength
            </p>
          </div>
          {selectedLiveName && (
            <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
              Loaded from IPO list: {selectedLiveName}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Company / IPO Name
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Select from list above or type IPO name"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Listing Segment
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as 'Mainboard' | 'SME')}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="Mainboard">Mainboard (NSE / BSE)</option>
              <option value="SME">SME Segment (Higher Risk)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Issue Size (₹ Crore)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={issueSize}
              onChange={(e) => setIssueSize(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Price Band Upper (₹)
            </label>
            <input
              type="number"
              min="0"
              value={priceHigh}
              onChange={(e) => setPriceHigh(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Lot Size (Shares)
            </label>
            <input
              type="number"
              min="0"
              value={lotSize}
              onChange={(e) => setLotSize(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Overall Subscription (x)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={overallSub}
              onChange={(e) => setOverallSub(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              QIB Institutional (x)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={qibSub}
              onChange={(e) => setQibSub(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-bold text-blue-600 dark:text-blue-400"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              NII / HNI Subscription (x)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={niiSub}
              onChange={(e) => setNiiSub(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Retail Subscription (x)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={retailSub}
              onChange={(e) => setRetailSub(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Financial Strength
            </label>
            <select
              value={financials}
              onChange={(e) => setFinancials(e.target.value as FinancialHealth)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="Strong">Strong Growth &amp; Profitable</option>
              <option value="Stable">Stable / Steady Margins</option>
              <option value="Weak">Loss-Making / High Debt</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Valuation vs Peers
            </label>
            <select
              value={valuation}
              onChange={(e) => setValuation(e.target.value as ValuationRating)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="Attractive">Attractive / Discounted P/E</option>
              <option value="Fair">Fairly Priced</option>
              <option value="Expensive">Expensive / Rich Valuation</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Offer Structure
            </label>
            <select
              value={offerType}
              onChange={(e) => setOfferType(e.target.value as OfferStructure)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="Fresh">Fresh Issue (Growth Capex)</option>
              <option value="Mixed">Mixed (Fresh + OFS)</option>
              <option value="OFS">Pure OFS (Promoter Exit)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Sector Momentum
            </label>
            <select
              value={sectorMomentum}
              onChange={(e) => setSectorMomentum(e.target.value as SectorMomentum)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="Hot">Hot / Strong Inflows</option>
              <option value="Neutral">Neutral</option>
              <option value="Weak">Weak / Headwinds</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Revenue (₹ Cr, optional)
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={revCrInput}
              onChange={(e) => setRevCrInput(e.target.value)}
              placeholder="e.g. 480"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Revenue Growth (% YoY)
            </label>
            <input
              type="number"
              step="0.1"
              value={revGrowthInput}
              onChange={(e) => setRevGrowthInput(e.target.value)}
              placeholder="e.g. 24"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Profit Margin (% PAT)
            </label>
            <input
              type="number"
              step="0.1"
              value={profitMarginInput}
              onChange={(e) => setProfitMarginInput(e.target.value)}
              placeholder="e.g. 12.5"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Debt-to-Equity Ratio (x)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={debtEquityInput}
              onChange={(e) => setDebtEquityInput(e.target.value)}
              placeholder="e.g. 0.45"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div className="sm:col-span-2 flex items-end gap-2.5">
            <button
              type="submit"
              className="flex-1 py-2.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-bold text-xs rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              Score Model
            </button>
            <button
              type="button"
              onClick={runSingleAiForecast}
              disabled={aiSingleBusy}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${aiSingleBusy ? 'animate-pulse' : ''}`} />
              <span>{aiSingleBusy ? 'Running AI...' : 'AI Fundamental Forecast'}</span>
            </button>
          </div>
        </div>

        {aiSingleError && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>{aiSingleError}</span>
          </div>
        )}
      </form>

      {result && (
        <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
          {customAiResult && (
            <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-500/35 bg-blue-50/50 dark:bg-blue-950/25 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    AI Fundamental Day-1 Forecast — {customAiResult.name}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-sm font-extrabold font-mono tabular-nums px-2.5 py-0.5 rounded-lg ${
                      customAiResult.predictedGainPct >= 10
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : customAiResult.predictedGainPct >= 0
                          ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {customAiResult.predictedGainPct >= 0 ? '+' : ''}
                    {customAiResult.predictedGainPct}% Day-1
                  </span>
                  {customAiResult.predictedListingPrice && (
                    <span className="text-xs font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100">
                      Est. Listing ₹{customAiResult.predictedListingPrice.toLocaleString('en-IN')}
                    </span>
                  )}
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                    {customAiResult.verdict} · Conf {customAiResult.confidencePct}%
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-100 dark:border-slate-800">
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">Revenue</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {customAiResult.fundamentals.revenueSummary}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-100 dark:border-slate-800">
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">Profit Margins</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {customAiResult.fundamentals.profitMarginSummary}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-100 dark:border-slate-800">
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">Debt Ratio</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {customAiResult.fundamentals.debtRatioSummary}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {customAiResult.rationale}
              </p>
            </div>
          )}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-5 border-b border-slate-100 dark:border-slate-800 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Prediction Verdict{companyName ? ` — ${companyName}` : ''}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`text-lg sm:text-xl font-extrabold px-4 py-1.5 rounded-xl tracking-wide ${verdictStyle(
                    result.recommendation
                  )}`}
                >
                  {result.recommendation}
                </span>
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${
                    result.riskLevel === 'Low'
                      ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                      : result.riskLevel === 'Moderate'
                        ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-400'
                        : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {result.riskLevel} Risk
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                {result.horizonAdvice}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
              <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Prediction Score</span>
                <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {result.score}
                  <span className="text-xs font-normal text-slate-400">/{result.maxScore}</span>
                </span>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Predicted Move</span>
                <span
                  className={`text-lg font-extrabold font-mono tabular-nums ${
                    result.estimatedListingGainPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {result.estimatedListingGainPct >= 0 ? '+' : ''}
                  {result.estimatedListingGainPct}%
                </span>
                <span className="text-[10px] font-mono text-slate-400 block">
                  {result.gainLowPct}% to {result.gainHighPct}%
                </span>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Predicted Listing</span>
                <span className="text-lg font-extrabold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  {result.predictedListingPrice
                    ? `₹${result.predictedListingPrice.toLocaleString('en-IN')}`
                    : '—'}
                </span>
                <span className="text-[10px] font-mono text-slate-400 block">
                  Conf. {result.confidencePct}%
                </span>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Min Lot Capital</span>
                <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {result.minInvestmentRs
                    ? `₹${result.minInvestmentRs.toLocaleString('en-IN')}`
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              6-Pillar Prediction Scorecard
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {result.factors.map((f) => {
                const pct = Math.round((f.score / f.maxScore) * 100);
                const barTone =
                  f.status === 'Positive'
                    ? 'bg-emerald-500'
                    : f.status === 'Caution'
                      ? 'bg-rose-500'
                      : 'bg-amber-500';
                const textTone =
                  f.status === 'Positive'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : f.status === 'Caution'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400';
                return (
                  <div
                    key={f.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">{f.label}</span>
                      <span className={`font-mono tabular-nums font-bold ${textTone}`}>
                        {f.score}/{f.maxScore}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barTone}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                      {f.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Key Prediction Signals
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {result.reasons.map((r, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Risk Factors to Watch
              </h4>
              {result.riskFlags.length === 0 ? (
                <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>No major red flags detected across current demand and fundamental parameters.</span>
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {result.riskFlags.map((flag, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      <span>{flag}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
          Model Calibration (Past IPO Outcomes)
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {report.trained
            ? `Model calibrated on ${report.n} recorded IPOs.`
            : 'Currently using the multi-factor institutional prior (QIB, subscription, issue size, fundamentals & valuation).'}
          {report.mae != null &&
            ` Leave-one-out error: ±${report.mae.toFixed(1)} pp (prior: ±${report.priorMae?.toFixed(1)} pp), direction accuracy: ${report.directionAcc?.toFixed(0)}%.`}{' '}
          Add actual post-listing outcomes to refine model weights over time.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <input
            placeholder="IPO name"
            value={tName}
            onChange={(e) => setTName(e.target.value)}
            className="col-span-2 sm:col-span-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2"
          />
          <input
            placeholder="Total Sub (x)"
            type="number"
            step="0.01"
            value={tSub}
            onChange={(e) => setTSub(e.target.value)}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2"
          />
          <input
            placeholder="QIB Sub (x)"
            type="number"
            step="0.01"
            value={tQib}
            onChange={(e) => setTQib(e.target.value)}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2"
          />
          <input
            placeholder="Size (₹ Cr)"
            type="number"
            step="1"
            value={tSize}
            onChange={(e) => setTSize(e.target.value)}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2"
          />
          <input
            placeholder="Actual gain %"
            type="number"
            step="0.1"
            value={tGain}
            onChange={(e) => setTGain(e.target.value)}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2"
          />
          <button
            type="button"
            onClick={addTrain}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold p-2 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </div>
        {train.length > 0 && (
          <ul className="text-xs divide-y divide-slate-100 dark:divide-slate-800">
            {train.map((t, i) => (
              <li key={i} className="flex items-center justify-between py-1.5 gap-2">
                <span className="font-semibold truncate">{t.name}</span>
                <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Sub {t.subX ?? 0}x{t.qibX ? ` · QIB ${t.qibX}x` : ''}
                  {t.issueSizeCr ? ` · ₹${t.issueSizeCr}Cr` : ''} →{' '}
                  <b className={(t.actualGainPct ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {(t.actualGainPct ?? 0) >= 0 ? '+' : ''}
                    {t.actualGainPct}%
                  </b>
                </span>
                <button
                  type="button"
                  aria-label="remove"
                  onClick={() => persistTrain(train.filter((_, j) => j !== i))}
                  className="cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-slate-400 hover:text-rose-500" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default IPOPredictorPage;
