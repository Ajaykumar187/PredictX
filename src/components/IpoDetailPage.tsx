import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  RefreshCw,
  Calendar,
  Layers,
  Users,
  BarChart3,
  Scale,
  Building2,
  ThumbsUp,
  ThumbsDown,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Landmark,
  Briefcase,
  Target,
  Calculator,
  Clock,
  Globe,
  Phone,
  Mail,
} from 'lucide-react';
import { IpoPostListingSparkline } from './IpoPostListingSparkline';
import type { IPOCompanyDetailAnalysis } from './IpoCompanyDetailsPanel';
import type { IPOHorizonTag } from './IpoSectorDemandPanel';

export interface LiveIPOForDetailPage {
  name: string;
  slug?: string;
  sector?: string;
  status: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  category: 'Mainboard' | 'SME';
  hasAnchorBook?: boolean;
  riskRating?: 'Low' | 'Medium' | 'High';
  riskSummary?: string;
  horizonTag?: IPOHorizonTag;
  horizonReason?: string;
  priceLow: number | null;
  priceHigh: number | null;
  issueSizeCr: number | null;
  lotSize: number | null;
  dates: string;
  openDate?: string;
  closeDate?: string;
  listingDate?: string;
  detailUrl?: string;
  subscriptionX: number | null;
  qibSubX: number | null;
  niiSubX: number | null;
  retailSubX: number | null;
  sources: string[];
}

interface InvestorGainTableData {
  headers: string[];
  rows: string[][];
}

interface InvestorGainDetailPayload {
  ok: boolean;
  name: string;
  title: string;
  sourceSite: 'InvestorGain.com';
  sourceUrl: string;
  fetchedAt: string;
  lastUpdated?: string;
  summary?: string;
  liveFeedMatch?: LiveIPOForDetailPage | null;
  details: Array<{ label: string; value: string }>;
  timeline: Array<{ event: string; date: string; active: boolean }>;
  lotSizeNote?: string;
  lotSizes: Array<{ category: string; amount: string; lots: string; shares: string }>;
  reservationSummary?: string;
  reservation: InvestorGainTableData | null;
  about: {
    sector?: string;
    incorporated?: string;
    paragraphs: string[];
    strengths: string[];
  };
  objectives: InvestorGainTableData | null;
  financialsSummary?: string;
  financials: InvestorGainTableData | null;
  kpis: InvestorGainTableData | null;
  valuation: InvestorGainTableData | null;
  peers: Array<{
    company: string;
    isSubjectIpo: boolean;
    metrics: Array<{ label: string; value: string }>;
  }>;
  leadManagers: string[];
  registrar: {
    name: string;
    address: string;
    website?: string;
    phone?: string;
    email?: string;
  } | null;
  error?: string;
}

interface IpoDetailPageProps {
  ipo: LiveIPOForDetailPage | null;
  slug: string;
  aiDetails: IPOCompanyDetailAnalysis | null;
  aiLoading: boolean;
  aiError: string | null;
  quickPositives?: string[];
  quickNegatives?: string[];
  onLoadAiDetails: (target: LiveIPOForDetailPage, force?: boolean) => void;
  onBack: () => void;
  onPredict: (target: LiveIPOForDetailPage) => void;
}

function fmtPriceBand(low: number | null, high: number | null): string {
  if (!high && !low) return 'TBA';
  if (low && high && low !== high) return `₹${low.toLocaleString('en-IN')} – ₹${high.toLocaleString('en-IN')}`;
  return `₹${(high || low || 0).toLocaleString('en-IN')}`;
}

function buildFallbackLotRows(
  priceHigh: number | null,
  lotSize: number | null,
  category: 'Mainboard' | 'SME'
): Array<{ category: string; lots: string; shares: string; amount: string }> {
  if (!priceHigh || !lotSize || priceHigh <= 0 || lotSize <= 0) return [];
  const oneLotAmt = priceHigh * lotSize;
  const fmtAmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

  if (category === 'SME') {
    const retailLots = oneLotAmt < 150000 ? 2 : 1;
    const hniLots = retailLots + 1;
    return [
      {
        category: 'Retail (Min)',
        lots: String(retailLots),
        shares: (lotSize * retailLots).toLocaleString('en-IN'),
        amount: fmtAmt(oneLotAmt * retailLots),
      },
      {
        category: 'HNI (Min)',
        lots: String(hniLots),
        shares: (lotSize * hniLots).toLocaleString('en-IN'),
        amount: fmtAmt(oneLotAmt * hniLots),
      },
    ];
  }

  const retailMaxLots = Math.max(1, Math.floor(200000 / oneLotAmt));
  const shniMinLots = retailMaxLots + 1;
  const shniMaxLots = Math.max(shniMinLots, Math.floor(1000000 / oneLotAmt));
  const bhniMinLots = shniMaxLots + 1;

  return [
    {
      category: 'Retail (Min)',
      lots: '1',
      shares: lotSize.toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt),
    },
    {
      category: 'Retail (Max)',
      lots: String(retailMaxLots),
      shares: (lotSize * retailMaxLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * retailMaxLots),
    },
    {
      category: 'sHNI (Min)',
      lots: String(shniMinLots),
      shares: (lotSize * shniMinLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * shniMinLots),
    },
    {
      category: 'sHNI (Max)',
      lots: String(shniMaxLots),
      shares: (lotSize * shniMaxLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * shniMaxLots),
    },
    {
      category: 'bHNI (Min)',
      lots: String(bhniMinLots),
      shares: (lotSize * bhniMinLots).toLocaleString('en-IN'),
      amount: fmtAmt(oneLotAmt * bhniMinLots),
    },
  ];
}

const SECTION_LINKS = [
  { id: 'ig-details', label: 'IPO Details' },
  { id: 'ig-timeline', label: 'Timeline' },
  { id: 'ig-subscription', label: 'Subscription' },
  { id: 'ig-lotsize', label: 'Lot Size' },
  { id: 'ig-reservation', label: 'Reservation' },
  { id: 'ig-financials', label: 'Financials & KPIs' },
  { id: 'ig-peers', label: 'Peer Comparison' },
  { id: 'ig-objectives', label: 'Objectives' },
  { id: 'ig-analysis', label: 'Strengths & Bull/Bear' },
  { id: 'ig-postlisting', label: 'Post-Listing Chart' },
  { id: 'ig-registrar', label: 'Registrar & Lead Mgr' },
] as const;

export const IpoDetailPage: React.FC<IpoDetailPageProps> = ({
  ipo,
  slug,
  aiDetails,
  aiLoading,
  aiError,
  quickPositives,
  quickNegatives,
  onLoadAiDetails,
  onBack,
  onPredict,
}) => {
  const [igData, setIgData] = useState<InvestorGainDetailPayload | null>(null);
  const [igLoading, setIgLoading] = useState(true);
  const [igError, setIgError] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<string>('ig-details');
  const [argFilter, setArgFilter] = useState<'both' | 'bull' | 'bear'>('both');

  const resolvedIpo: LiveIPOForDetailPage = useMemo(() => {
    const base = ipo || igData?.liveFeedMatch;
    if (base) return base;
    const prettyName = slug
      .split('-')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    return {
      name: igData?.name || prettyName || 'IPO Details',
      slug,
      sector: igData?.about?.sector,
      status: 'Unknown',
      category: 'Mainboard',
      priceLow: null,
      priceHigh: null,
      issueSizeCr: null,
      lotSize: null,
      dates: '',
      detailUrl: igData?.sourceUrl,
      subscriptionX: null,
      qibSubX: null,
      niiSubX: null,
      retailSubX: null,
      sources: ['investorgain.com'],
    };
  }, [ipo, igData, slug]);

  const fetchLiveInvestorgain = async (force = false) => {
    setIgLoading(true);
    setIgError(null);
    try {
      const qs = new URLSearchParams();
      if (ipo?.name) qs.set('name', ipo.name);
      if (slug) qs.set('slug', slug);
      if (ipo?.detailUrl) qs.set('url', ipo.detailUrl);
      if (force) qs.set('force', '1');
      const res = await fetch(`/api/ipo/investorgain-detail?${qs.toString()}`);
      const json: InvestorGainDetailPayload = await res.json();
      setIgData(json);
      if (!json.ok && json.error) {
        setIgError(json.error);
      }
    } catch (e: any) {
      setIgError(e?.message || 'Unable to load live data from InvestorGain.com');
    } finally {
      setIgLoading(false);
    }
  };

  useEffect(() => {
    void fetchLiveInvestorgain(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, ipo?.detailUrl, ipo?.name]);

  useEffect(() => {
    if (resolvedIpo.name && resolvedIpo.name !== 'IPO Details' && !aiDetails && !aiLoading && !aiError) {
      onLoadAiDetails(resolvedIpo, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedIpo.name]);

  const jumpToSection = (id: string) => {
    setActiveNav(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const canonicalSourceUrl =
    igData?.sourceUrl ||
    resolvedIpo.detailUrl ||
    'https://www.investorgain.com/report/live-ipo-gmp/331/';

  const displayDetails = useMemo(() => {
    if (igData?.details && igData.details.length > 0) return igData.details;
    const rows: Array<{ label: string; value: string }> = [
      { label: 'IPO Category', value: `${resolvedIpo.category} IPO` },
      { label: 'Issue Price Band', value: fmtPriceBand(resolvedIpo.priceLow, resolvedIpo.priceHigh) },
      {
        label: 'Total Issue Size',
        value: resolvedIpo.issueSizeCr ? `₹${resolvedIpo.issueSizeCr.toLocaleString('en-IN')} Cr` : 'TBA',
      },
      {
        label: 'Market Lot Size',
        value: resolvedIpo.lotSize ? `${resolvedIpo.lotSize.toLocaleString('en-IN')} shares` : 'TBA',
      },
      { label: 'Issue Dates', value: resolvedIpo.dates || 'TBA' },
      { label: 'Listing Date', value: resolvedIpo.listingDate || 'TBA' },
    ];
    return rows;
  }, [igData, resolvedIpo]);

  const displayTimeline = useMemo(() => {
    if (igData?.timeline && igData.timeline.length > 0) return igData.timeline;
    return [
      { event: 'IPO Open Date', date: resolvedIpo.openDate || resolvedIpo.dates || 'TBA', active: resolvedIpo.status !== 'Upcoming' },
      { event: 'IPO Close Date', date: resolvedIpo.closeDate || 'TBA', active: resolvedIpo.status === 'Closed' || resolvedIpo.status === 'Listed' },
      { event: 'Basis of Allotment', date: aiDetails?.issueMetadata?.allotmentDate || 'TBA', active: resolvedIpo.status === 'Listed' },
      { event: 'Initiation of Refunds', date: aiDetails?.issueMetadata?.refundDate || 'TBA', active: resolvedIpo.status === 'Listed' },
      { event: 'Credit to Demat', date: aiDetails?.issueMetadata?.dematCreditDate || 'TBA', active: resolvedIpo.status === 'Listed' },
      { event: 'Listing Date', date: resolvedIpo.listingDate || 'TBA', active: resolvedIpo.status === 'Listed' },
    ];
  }, [igData, resolvedIpo, aiDetails]);

  const displayLotSizes = useMemo(() => {
    if (igData?.lotSizes && igData.lotSizes.length > 0) return igData.lotSizes;
    return buildFallbackLotRows(resolvedIpo.priceHigh, resolvedIpo.lotSize, resolvedIpo.category);
  }, [igData, resolvedIpo]);

  const peerMetricColumns = useMemo(() => {
    if (!igData?.peers || igData.peers.length === 0) return [];
    const cols: string[] = [];
    for (const p of igData.peers) {
      for (const m of p.metrics) {
        if (!cols.includes(m.label)) cols.push(m.label);
      }
    }
    return cols;
  }, [igData]);

  const minCapital =
    displayLotSizes[0]?.amount ||
    (resolvedIpo.priceHigh && resolvedIpo.lotSize
      ? `₹${Math.round(resolvedIpo.priceHigh * resolvedIpo.lotSize).toLocaleString('en-IN')}`
      : 'TBA');

  const subscriptionRows = [
    { label: 'QIB (Qualified Institutional Buyers)', value: resolvedIpo.qibSubX, color: 'bg-blue-600 dark:bg-blue-500' },
    { label: 'NII / HNI (Non-Institutional Investors)', value: resolvedIpo.niiSubX, color: 'bg-violet-600 dark:bg-violet-500' },
    { label: 'Retail (RII Individual Investors)', value: resolvedIpo.retailSubX, color: 'bg-emerald-600 dark:bg-emerald-500' },
    { label: 'Total Overall Subscription', value: resolvedIpo.subscriptionX, color: 'bg-slate-900 dark:bg-slate-200' },
  ];
  const maxSubVal = Math.max(
    1,
    ...subscriptionRows.map((r) => (typeof r.value === 'number' && r.value > 0 ? r.value : 0))
  );

  const sectorDisplay = igData?.about?.sector || resolvedIpo.sector || aiDetails?.sector || 'Indian Equities';

  const bullList = aiDetails?.bullCase || [];
  const bearList = aiDetails?.bearCase || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to All IPOs</span>
          </button>
          <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
            <button type="button" onClick={onBack} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              IPO Dashboard
            </button>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
              {resolvedIpo.name} IPO
            </span>
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <a
            href={canonicalSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Verify on InvestorGain.com</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <button
            type="button"
            onClick={() => {
              void fetchLiveInvestorgain(true);
              onLoadAiDetails(resolvedIpo, true);
            }}
            disabled={igLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${igLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Live</span>
          </button>
          <button
            type="button"
            onClick={() => onPredict(resolvedIpo)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Predict Listing</span>
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white text-balance">
              {igData?.title || `${resolvedIpo.name} ${resolvedIpo.category === 'SME' ? 'SME ' : ''}IPO Details`}
            </h1>
            <span
              className={`text-xs font-bold ${
                resolvedIpo.status === 'Open'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : resolvedIpo.status === 'Upcoming'
                    ? 'text-blue-700 dark:text-blue-400'
                    : resolvedIpo.status === 'Listed'
                      ? 'text-violet-700 dark:text-violet-400'
                      : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Status: {resolvedIpo.status}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">{sectorDisplay}</span>
            <span aria-hidden="true">·</span>
            <span>{resolvedIpo.category} IPO</span>
            {resolvedIpo.horizonTag && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-blue-700 dark:text-blue-400">
                  Horizon: {resolvedIpo.horizonTag === 'Both' ? 'Short-Term & Long-Term' : resolvedIpo.horizonTag}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>
              Source:{' '}
              <a
                href={canonicalSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                InvestorGain.com
              </a>
            </span>
            {igData?.lastUpdated && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Updated {igData.lastUpdated}</span>
              </>
            )}
          </div>
        </div>

        {igData?.summary && (
          <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
            {igData.summary}
          </p>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Issue Price Band</div>
            <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {fmtPriceBand(resolvedIpo.priceLow, resolvedIpo.priceHigh)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {displayDetails.find((d) => /face value/i.test(d.label))?.value || 'Per Equity Share'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Issue Size</div>
            <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {displayDetails.find((d) => /total issue size/i.test(d.label))?.value ||
                (resolvedIpo.issueSizeCr ? `₹${resolvedIpo.issueSizeCr.toLocaleString('en-IN')} Cr` : 'TBA')}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {displayDetails.find((d) => /fresh issue/i.test(d.label))?.value
                ? `Fresh: ${displayDetails.find((d) => /fresh issue/i.test(d.label))?.value}`
                : `${resolvedIpo.category} Segment`}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Min Retail Outlay</div>
            <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {minCapital}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {displayLotSizes[0]
                ? `${displayLotSizes[0].shares} sh (${displayLotSizes[0].lots} lot)`
                : resolvedIpo.lotSize
                  ? `${resolvedIpo.lotSize.toLocaleString('en-IN')} shares / lot`
                  : 'Lot TBA'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Live Subscription</div>
            <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {resolvedIpo.subscriptionX != null ? `${resolvedIpo.subscriptionX}x` : 'Awaiting Bids'}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {resolvedIpo.qibSubX != null
                ? `QIB ${resolvedIpo.qibSubX}x · Retail ${resolvedIpo.retailSubX ?? '—'}x`
                : resolvedIpo.dates || 'Dates TBA'}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-1.5 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {SECTION_LINKS.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => jumpToSection(link.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeNav === link.id
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {link.label}
            </button>
          ))}
        </div>
      </div>

      {igError && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl border border-amber-200 dark:border-amber-500/35 bg-amber-50/70 dark:bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Live InvestorGain page notice: {igError}. Showing verified feed &amp; DRHP details below.
            </span>
          </div>
          <a
            href={canonicalSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline whitespace-nowrap"
          >
            Open InvestorGain.com
          </a>
        </div>
      )}

      {igLoading && !igData && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5" aria-busy="true">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 animate-pulse">
            <div className="h-4 w-40 bg-slate-200 dark:bg-slate-700 rounded" />
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-7 bg-slate-100 dark:bg-slate-800 rounded" />
            ))}
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 animate-pulse">
            <div className="h-4 w-44 bg-slate-200 dark:bg-slate-700 rounded" />
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-7 bg-slate-100 dark:bg-slate-800 rounded" />
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section
          id="ig-details"
          className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 scroll-mt-20"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Landmark className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>{resolvedIpo.name} IPO Details</span>
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Source: InvestorGain.com</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {displayDetails.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 text-slate-500 dark:text-slate-400 font-medium w-[44%]">
                      {row.label}
                    </td>
                    <td className="py-2.5 text-slate-900 dark:text-slate-100 font-semibold font-mono tabular-nums">
                      {row.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          id="ig-timeline"
          className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 scroll-mt-20"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>IPO Tentative Timeline</span>
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">InvestorGain Calendar</span>
          </div>

          <ol className="space-y-3 pt-1">
            {displayTimeline.map((step, idx) => (
              <li key={idx} className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 last:pb-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold font-mono shrink-0 ${
                      step.active
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {step.event}
                  </span>
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-right shrink-0">
                  {step.date}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section
        id="ig-subscription"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 scroll-mt-20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Live IPO Subscription &amp; Category Demand</span>
          </h2>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>{resolvedIpo.hasAnchorBook ? 'Anchor Book Backed' : 'Anchor Status Pending'}</span>
            <span aria-hidden="true">·</span>
            <span>InvestorGain Live Subscription</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-8 space-y-3">
            {subscriptionRows.map((row) => {
              const hasVal = typeof row.value === 'number' && row.value >= 0;
              const pct = hasVal ? Math.min(100, Math.max(4, (row.value! / maxSubVal) * 100)) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">{row.label}</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                      {hasVal ? `${row.value}x` : 'Awaiting live bids'}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.color} transition-all duration-300`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Short-Term vs Long-Term Signal</span>
            </div>
            <div className="text-sm font-extrabold text-blue-700 dark:text-blue-400">
              {aiDetails?.horizonVerdict?.bestFor ||
                (resolvedIpo.horizonTag === 'Both'
                  ? 'Both Short-Term & Long-Term'
                  : resolvedIpo.horizonTag || 'Monitor Subscription')}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {resolvedIpo.horizonReason ||
                aiDetails?.horizonVerdict?.shortTermNote ||
                'Track Day-3 QIB institutional subscription and peer valuation parity before bidding.'}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section
          id="ig-lotsize"
          className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 scroll-mt-20"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>IPO Lot Size &amp; Investor Application</span>
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">InvestorGain Lot Table</span>
          </div>

          {igData?.lotSizeNote && (
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{igData.lotSizeNote}</p>
          )}

          {displayLotSizes.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    <th className="py-2 pr-3 font-semibold">Application Category</th>
                    <th className="py-2 px-2 text-right font-semibold">Lots</th>
                    <th className="py-2 px-2 text-right font-semibold">Shares</th>
                    <th className="py-2 pl-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {displayLotSizes.map((tier, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-semibold text-slate-800 dark:text-slate-100">
                        {tier.category}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {tier.lots}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {tier.shares}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                        {tier.amount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Lot size and minimum application amount will appear here once the price band is announced in the RHP.
            </p>
          )}
        </section>

        <section
          id="ig-reservation"
          className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 scroll-mt-20"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>IPO Issue Reservation</span>
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Share Quota Allocation</span>
          </div>

          {igData?.reservationSummary && (
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {igData.reservationSummary}
            </p>
          )}

          {igData?.reservation && igData.reservation.rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    {igData.reservation.headers.map((h, i) => (
                      <th key={i} className={`py-2 px-2 font-semibold ${i > 0 ? 'text-right' : 'pl-0'}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {igData.reservation.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`py-2.5 px-2 ${
                            cIdx === 0
                              ? 'pl-0 font-semibold text-slate-800 dark:text-slate-100'
                              : 'text-right font-mono tabular-nums text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {cell || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Standard SEBI allocation applies (Mainboard: up to 50% QIB, 15% NII, 35% Retail; SME: 50% NII, 50% Retail unless QIB tranche is included). Exact share quotas appear once published in the RHP on InvestorGain.com.
            </p>
          )}
        </section>
      </div>

      <section
        id="ig-financials"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5 scroll-mt-20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Company Financials (Restated Consolidated) &amp; Key Performance Indicators</span>
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Figures in ₹ Cr · Source: InvestorGain.com (DRHP / RHP)
          </span>
        </div>

        {igData?.financialsSummary && (
          <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
            {igData.financialsSummary}
          </p>
        )}

        {igData?.financials && igData.financials.rows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  {igData.financials.headers.map((h, i) => (
                    <th key={i} className={`py-2.5 px-2.5 font-semibold whitespace-nowrap ${i > 0 ? 'text-right font-mono tabular-nums' : 'pl-0'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {igData.financials.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`py-2.5 px-2.5 whitespace-nowrap ${
                          cIdx === 0
                            ? 'pl-0 font-semibold text-slate-800 dark:text-slate-100'
                            : 'text-right font-mono tabular-nums text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {cell || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : aiDetails?.financialSnapshot ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Revenue Trend</div>
              <div className="mt-1 font-medium text-slate-800 dark:text-slate-100">{aiDetails.financialSnapshot.revenueTrend}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Profitability</div>
              <div className="mt-1 font-medium text-slate-800 dark:text-slate-100">{aiDetails.financialSnapshot.profitability}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Debt &amp; Cash Flow</div>
              <div className="mt-1 font-medium text-slate-800 dark:text-slate-100">{aiDetails.financialSnapshot.debtAndCashFlow}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Valuation Context</div>
              <div className="mt-1 font-medium text-slate-800 dark:text-slate-100">{aiDetails.financialSnapshot.valuationNote}</div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Restated financial statements are not yet published on InvestorGain for this issue.
          </p>
        )}

        {(igData?.kpis || igData?.valuation) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-3 border-t border-slate-100 dark:border-slate-800">
            {igData.kpis && igData.kpis.rows.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Key Performance Indicators (KPIs)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                        {igData.kpis.headers.map((h, i) => (
                          <th key={i} className={`py-2 px-2 font-semibold ${i > 0 ? 'text-right' : 'pl-0'}`}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {igData.kpis.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`py-2 px-2 ${
                                cIdx === 0
                                  ? 'pl-0 font-medium text-slate-700 dark:text-slate-200'
                                  : 'text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white'
                              }`}
                            >
                              {cell || '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {igData.valuation && igData.valuation.rows.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Pre-IPO vs Post-IPO Valuation
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                        {igData.valuation.headers.map((h, i) => (
                          <th key={i} className={`py-2 px-2 font-semibold ${i > 0 ? 'text-right' : 'pl-0'}`}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {igData.valuation.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`py-2 px-2 ${
                                cIdx === 0
                                  ? 'pl-0 font-medium text-slate-700 dark:text-slate-200'
                                  : 'text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white'
                              }`}
                            >
                              {cell || '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section
        id="ig-peers"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 scroll-mt-20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{resolvedIpo.name} Peer Comparison</span>
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {igData?.peers && igData.peers.length > 0
              ? 'From DRHP / RHP via InvestorGain.com'
              : 'Listed NSE/BSE Industry Peers'}
          </span>
        </div>

        {igData?.peers && igData.peers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <th className="py-2.5 pr-4 font-semibold">Company</th>
                  {peerMetricColumns.map((col) => (
                    <th key={col} className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {igData.peers.map((peer, pIdx) => (
                  <tr
                    key={pIdx}
                    className={
                      peer.isSubjectIpo
                        ? 'bg-blue-50/60 dark:bg-blue-950/25 font-semibold'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-2.5 pr-4 text-slate-900 dark:text-white">
                      <span>{peer.company}</span>
                      {peer.isSubjectIpo && (
                        <span className="ml-2 text-[10px] font-bold text-blue-700 dark:text-blue-400">
                          (Subject IPO)
                        </span>
                      )}
                    </td>
                    {peerMetricColumns.map((col) => {
                      const val = peer.metrics.find((m) => m.label === col)?.value || '—';
                      return (
                        <td
                          key={col}
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : aiDetails?.peerComparison && aiDetails.peerComparison.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <th className="py-2.5 pr-3 font-semibold">Company</th>
                  <th className="py-2.5 px-2 text-right font-semibold">P/E</th>
                  <th className="py-2.5 px-2 text-right font-semibold">ROE / RoNW</th>
                  <th className="py-2.5 px-2 text-right font-semibold">Revenue</th>
                  <th className="py-2.5 px-2 text-right font-semibold">PAT Margin</th>
                  <th className="py-2.5 pl-3 font-semibold">Valuation Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {aiDetails.peerComparison.map((peer, idx) => (
                  <tr
                    key={idx}
                    className={
                      peer.isSubjectIpo
                        ? 'bg-blue-50/60 dark:bg-blue-950/25 font-semibold'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-2.5 pr-3 text-slate-900 dark:text-white">
                      {peer.company}
                      {peer.isSubjectIpo && (
                        <span className="ml-2 text-[10px] font-bold text-blue-700 dark:text-blue-400">
                          (Subject IPO)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">{peer.peRatio}</td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">{peer.roePct}</td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">{peer.revenueCr}</td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">{peer.patMarginPct}</td>
                    <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-300">{peer.valuationRemark}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {aiLoading
              ? 'Loading listed peer comparison...'
              : 'DRHP peer comparison table is not yet disclosed on InvestorGain for this issue.'}
          </p>
        )}
      </section>

      <section
        id="ig-objectives"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 scroll-mt-20"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Objects of the Issue</span>
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Use of Net Proceeds</span>
        </div>

        {igData?.objectives && igData.objectives.rows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  {igData.objectives.headers.map((h, i) => (
                    <th
                      key={i}
                      className={`py-2 px-2 font-semibold ${
                        i === igData.objectives!.headers.length - 1 ? 'text-right' : i === 0 ? 'pl-0' : ''
                      }`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {igData.objectives.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`py-2.5 px-2 ${
                          cIdx === row.length - 1
                            ? 'text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white'
                            : cIdx === 0
                              ? 'pl-0 font-mono text-slate-500 dark:text-slate-400'
                              : 'text-slate-800 dark:text-slate-100 font-medium'
                        }`}
                      >
                        {cell || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : aiDetails?.ipoObjectives && aiDetails.ipoObjectives.length > 0 ? (
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200 list-disc pl-5">
            {aiDetails.ipoObjectives.map((obj, idx) => (
              <li key={idx}>{obj}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Detailed utilization of issue proceeds will be shown once updated in the RHP.
          </p>
        )}
      </section>

      <section
        id="ig-analysis"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5 scroll-mt-20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>About Company, Key Positives / Negatives &amp; Bull vs Bear Case</span>
          </h2>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            {igData?.about?.incorporated && <span>Incorporated {igData.about.incorporated}</span>}
            {igData?.about?.incorporated && <span aria-hidden="true">·</span>}
            <span>{sectorDisplay}</span>
          </div>
        </div>

        {igData?.about?.paragraphs && igData.about.paragraphs.length > 0 ? (
          <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {igData.about.paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>
        ) : aiDetails?.businessOverview ? (
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {aiDetails.businessOverview}
          </p>
        ) : null}

        {aiLoading && !aiDetails ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
            <div className="h-36 rounded-xl bg-slate-100 dark:bg-slate-800" />
            <div className="h-36 rounded-xl bg-slate-100 dark:bg-slate-800" />
          </div>
        ) : aiDetails ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/15 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <ThumbsUp className="w-3.5 h-3.5" />
                  <span>Key Positives (Company Strengths)</span>
                </div>
                <ul className="space-y-2">
                  {aiDetails.positives.map((pt, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{pt.title}</div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{pt.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-xl border border-rose-200/80 dark:border-rose-500/30 bg-rose-50/40 dark:bg-rose-950/15 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 dark:text-rose-300">
                  <ThumbsDown className="w-3.5 h-3.5" />
                  <span>Key Negatives (Risks &amp; Weaknesses)</span>
                </div>
                <ul className="space-y-2">
                  {aiDetails.negatives.map((pt, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs">
                      <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{pt.title}</div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{pt.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {(bullList.length > 0 || bearList.length > 0) && (
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    Bull vs Bear Case (Competitive Advantages vs Industry Threats)
                  </h3>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                    {(['both', 'bull', 'bear'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setArgFilter(mode)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          argFilter === mode
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {mode === 'both' ? 'Side-by-Side' : mode === 'bull' ? 'Bull Case' : 'Bear Case'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={`grid grid-cols-1 ${argFilter === 'both' ? 'md:grid-cols-2' : ''} gap-4`}>
                  {argFilter !== 'bear' && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        <TrendingUp className="w-3.5 h-3.5" />
                        <span>Bull Arguments (Competitive Moats)</span>
                      </div>
                      <ul className="space-y-2">
                        {bullList.map((arg, idx) => (
                          <li
                            key={idx}
                            className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-white">{arg.thesis}</span>
                              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                                {arg.impact} Impact
                              </span>
                            </div>
                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{arg.evidence}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {argFilter !== 'bull' && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-400">
                        <TrendingDown className="w-3.5 h-3.5" />
                        <span>Bear Arguments (Industry Threats)</span>
                      </div>
                      <ul className="space-y-2">
                        {bearList.map((arg, idx) => (
                          <li
                            key={idx}
                            className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-white">{arg.thesis}</span>
                              <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-400 shrink-0">
                                {arg.impact} Impact
                              </span>
                            </div>
                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{arg.evidence}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}

            {aiDetails.investorTakeaway && (
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                <span className="font-bold text-slate-900 dark:text-white">Investor Takeaway: </span>
                {aiDetails.investorTakeaway}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {(quickPositives?.length || quickNegatives?.length) ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-xl border border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50/30 dark:bg-emerald-950/10 space-y-1.5">
                  <div className="font-bold text-emerald-800 dark:text-emerald-300">Quick Positives</div>
                  <ul className="space-y-1 list-disc pl-4 text-slate-700 dark:text-slate-200">
                    {(quickPositives || []).map((p, i) => <li key={i}>{p}</li>)}
                  </ul>
                </div>
                <div className="p-3.5 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/30 dark:bg-rose-950/10 space-y-1.5">
                  <div className="font-bold text-rose-800 dark:text-rose-300">Quick Negatives</div>
                  <ul className="space-y-1 list-disc pl-4 text-slate-700 dark:text-slate-200">
                    {(quickNegatives || []).map((n, i) => <li key={i}>{n}</li>)}
                  </ul>
                </div>
              </div>
            ) : null}

            {aiError && (
              <div className="flex items-center justify-between gap-2 text-xs text-amber-700 dark:text-amber-300">
                <span>AI Positives/Negatives analysis unavailable: {aiError}</span>
                <button
                  type="button"
                  onClick={() => onLoadAiDetails(resolvedIpo, true)}
                  className="font-semibold underline cursor-pointer"
                >
                  Retry Analysis
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <section
        id="ig-postlisting"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 scroll-mt-20"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Post-Listing Price Performance (Listing Date to Today)
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Live NSE / BSE Market History</span>
        </div>
        <IpoPostListingSparkline
          ipoName={resolvedIpo.name}
          status={resolvedIpo.status}
          issuePrice={resolvedIpo.priceHigh}
          listingDate={resolvedIpo.listingDate}
          embedded
        />
      </section>

      <section
        id="ig-registrar"
        className="grid grid-cols-1 md:grid-cols-2 gap-5 scroll-mt-20"
      >
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
            Book Running Lead Managers
          </h2>
          {igData?.leadManagers && igData.leadManagers.length > 0 ? (
            <ol className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200 list-decimal pl-5">
              {igData.leadManagers.map((lm, idx) => (
                <li key={idx} className="font-medium">{lm}</li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {displayDetails.find((d) => /lead manager/i.test(d.label))?.value ||
                aiDetails?.issueMetadata?.leadManagers ||
                'To be announced in RHP'}
            </p>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
            IPO Registrar &amp; Allotment Contact
          </h2>
          {igData?.registrar ? (
            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
              <div className="font-bold text-slate-900 dark:text-white">{igData.registrar.name}</div>
              {igData.registrar.address && <p>{igData.registrar.address}</p>}
              <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
                {igData.registrar.website && (
                  <a
                    href={igData.registrar.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Allotment Portal</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {igData.registrar.phone && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{igData.registrar.phone}</span>
                  </span>
                )}
                {igData.registrar.email && (
                  <span className="inline-flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{igData.registrar.email}</span>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {displayDetails.find((d) => /registrar/i.test(d.label))?.value ||
                aiDetails?.issueMetadata?.registrar ||
                'To be announced in RHP'}
            </p>
          )}
        </div>
      </section>

      {/* Explicit Website Source Attribution Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-xs text-slate-600 dark:text-slate-400">
        <div>
          Official IPO specifications, timeline, lot sizes, share reservation, restated financials, KPIs, DRHP peer comparison, and registrar details are sourced live from{' '}
          <a
            href={canonicalSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-slate-900 dark:text-white underline decoration-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-400"
          >
            InvestorGain.com
          </a>
          .
        </div>
        <a
          href={canonicalSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
        >
          <span>View Original InvestorGain Page</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </footer>
    </div>
  );
};
