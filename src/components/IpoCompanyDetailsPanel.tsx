import React, { useMemo, useState } from 'react';
import {
  Building2,
  ThumbsUp,
  ThumbsDown,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Target,
  Briefcase,
  Scale,
  CheckCircle2,
  XCircle,
  TrendingUp,
  TrendingDown,
  Calendar,
  Users,
  BarChart3,
  Clock,
  Landmark,
  FileSpreadsheet,
} from 'lucide-react';
import { IpoPostListingSparkline } from './IpoPostListingSparkline';

export interface IPOCompanyPoint {
  title: string;
  detail: string;
  category?: string;
}

export interface IPOBullBearArgument {
  thesis: string;
  evidence: string;
  impact: 'High' | 'Medium';
}

export interface IPOIssueMetadata {
  faceValue: string;
  issueType: string;
  freshIssueSummary: string;
  ofsSummary: string;
  listingExchanges: string;
  registrar: string;
  leadManagers: string;
  allotmentDate: string;
  refundDate: string;
  dematCreditDate: string;
}

export interface IPOPeerComparisonRow {
  company: string;
  isSubjectIpo: boolean;
  peRatio: string;
  roePct: string;
  revenueCr: string;
  patMarginPct: string;
  valuationRemark: string;
}

export interface IPOHorizonVerdict {
  bestFor: 'Short Term (Listing Gains)' | 'Long Term (Wealth Creation)' | 'Both Short & Long Term' | 'Monitor / Avoid';
  shortTermRating: 'Strong' | 'Moderate' | 'Weak';
  longTermRating: 'Strong' | 'Moderate' | 'Weak';
  shortTermNote: string;
  longTermNote: string;
}

export type IPOSuitabilityLabel =
  | 'Listing Gains & Long Term'
  | 'Long-Term Focus'
  | 'Listing Gains Only'
  | 'Monitor Closely'
  | 'High Risk / Avoid';

export interface IPOCompanyDetailAnalysis {
  name: string;
  sector: string;
  tagline: string;
  businessOverview: string;
  businessModel: string;
  keyProductsOrServices: string[];
  ipoObjectives: string[];
  financialSnapshot: {
    revenueTrend: string;
    profitability: string;
    debtAndCashFlow: string;
    valuationNote: string;
  };
  issueMetadata?: IPOIssueMetadata;
  peerComparison?: IPOPeerComparisonRow[];
  horizonVerdict?: IPOHorizonVerdict;
  positives: IPOCompanyPoint[];
  negatives: IPOCompanyPoint[];
  bullCase?: IPOBullBearArgument[];
  bearCase?: IPOBullBearArgument[];
  keyPeers: string[];
  investorTakeaway: string;
  suitability: IPOSuitabilityLabel;
  sources: Array<{ title: string; uri: string }>;
  model: string;
  generatedAt: string;
}

interface IpoCompanyDetailsPanelProps {
  companyName: string;
  details?: IPOCompanyDetailAnalysis | null;
  loading?: boolean;
  error?: string | null;
  quickPositives?: string[];
  quickNegatives?: string[];
  status?: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  category?: 'Mainboard' | 'SME';
  priceLow?: number | null;
  issuePrice?: number | null;
  issueSizeCr?: number | null;
  lotSize?: number | null;
  dates?: string;
  openDate?: string;
  closeDate?: string;
  listingDate?: string;
  hasAnchorBook?: boolean;
  subscriptionX?: number | null;
  qibSubX?: number | null;
  niiSubX?: number | null;
  retailSubX?: number | null;
  detailUrl?: string;
  onLoadDetails: (force?: boolean) => void;
}

type DetailTab = 'all' | 'issue' | 'subscription' | 'peers' | 'proscons';

interface LotTierRow {
  application: string;
  lots: number;
  shares: number;
  amount: number;
}

function suitabilityTone(suitability: IPOSuitabilityLabel): string {
  switch (suitability) {
    case 'Listing Gains & Long Term':
    case 'Long-Term Focus':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Listing Gains Only':
      return 'text-blue-700 dark:text-blue-400';
    case 'High Risk / Avoid':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-amber-700 dark:text-amber-400';
  }
}

function ratingTone(rating: 'Strong' | 'Moderate' | 'Weak'): string {
  if (rating === 'Strong') return 'text-emerald-700 dark:text-emerald-400';
  if (rating === 'Weak') return 'text-rose-700 dark:text-rose-400';
  return 'text-amber-700 dark:text-amber-400';
}

function buildLotCalculatorRows(
  priceHigh: number | null,
  lotSize: number | null,
  category: 'Mainboard' | 'SME'
): LotTierRow[] {
  if (!priceHigh || !lotSize || priceHigh <= 0 || lotSize <= 0) return [];
  const oneLotAmt = priceHigh * lotSize;
  if (category === 'SME') {
    const retailLots = oneLotAmt < 200_000 ? Math.max(1, Math.floor(200_000 / oneLotAmt)) : 1;
    const hniMinLots = Math.max(2, Math.floor(200_000 / oneLotAmt) + 1);
    return [
      { application: 'Retail (Min / Max)', lots: retailLots, shares: retailLots * lotSize, amount: Math.round(retailLots * oneLotAmt) },
      { application: 'HNI (Min)', lots: hniMinLots, shares: hniMinLots * lotSize, amount: Math.round(hniMinLots * oneLotAmt) },
    ];
  }

  const retailMaxLots = Math.max(1, Math.floor(200_000 / oneLotAmt));
  const shniMinLots = retailMaxLots + 1;
  const shniMaxLots = Math.max(shniMinLots, Math.floor(1_000_000 / oneLotAmt));
  const bhniMinLots = shniMaxLots + 1;

  return [
    { application: 'Retail (Min)', lots: 1, shares: lotSize, amount: Math.round(oneLotAmt) },
    { application: 'Retail (Max ≤ ₹2L)', lots: retailMaxLots, shares: retailMaxLots * lotSize, amount: Math.round(retailMaxLots * oneLotAmt) },
    { application: 'sHNI (Min > ₹2L)', lots: shniMinLots, shares: shniMinLots * lotSize, amount: Math.round(shniMinLots * oneLotAmt) },
    { application: 'sHNI (Max ≤ ₹10L)', lots: shniMaxLots, shares: shniMaxLots * lotSize, amount: Math.round(shniMaxLots * oneLotAmt) },
    { application: 'bHNI (Min > ₹10L)', lots: bhniMinLots, shares: bhniMinLots * lotSize, amount: Math.round(bhniMinLots * oneLotAmt) },
  ];
}

export const IpoCompanyDetailsPanel: React.FC<IpoCompanyDetailsPanelProps> = ({
  companyName,
  details,
  loading = false,
  error = null,
  quickPositives = [],
  quickNegatives = [],
  status = 'Unknown',
  category = 'Mainboard',
  priceLow = null,
  issuePrice = null,
  issueSizeCr = null,
  lotSize = null,
  dates,
  openDate,
  closeDate,
  listingDate,
  hasAnchorBook = false,
  subscriptionX = null,
  qibSubX = null,
  niiSubX = null,
  retailSubX = null,
  detailUrl,
  onLoadDetails,
}) => {
  const [activeTab, setActiveTab] = useState<DetailTab>('all');
  const [debateView, setDebateView] = useState<'both' | 'bull' | 'bear'>('both');

  const hasQuick = quickPositives.length > 0 || quickNegatives.length > 0;
  const bullArgs = details?.bullCase ?? [];
  const bearArgs = details?.bearCase ?? [];
  const peerRows = details?.peerComparison ?? [];
  const issueMeta = details?.issueMetadata;
  const horizonVerdict = details?.horizonVerdict;

  const lotRows = useMemo(
    () => buildLotCalculatorRows(issuePrice, lotSize, category),
    [issuePrice, lotSize, category]
  );

  const subBars = useMemo(() => {
    const items = [
      { label: 'QIB (Institutional)', value: qibSubX, tone: 'bg-blue-500', textTone: 'text-blue-700 dark:text-blue-400' },
      { label: 'NII / HNI', value: niiSubX, tone: 'bg-violet-500', textTone: 'text-violet-700 dark:text-violet-400' },
      { label: 'Retail (RII)', value: retailSubX, tone: 'bg-emerald-500', textTone: 'text-emerald-700 dark:text-emerald-400' },
      { label: 'Total Subscription', value: subscriptionX, tone: 'bg-slate-800 dark:bg-slate-200', textTone: 'text-slate-900 dark:text-white' },
    ];
    const maxVal = Math.max(...items.map((x) => x.value ?? 0), 1);
    return items.map((item) => ({
      ...item,
      pct: item.value != null && item.value > 0 ? Math.max(6, Math.round((item.value / maxVal) * 100)) : 0,
    }));
  }, [qibSubX, niiSubX, retailSubX, subscriptionX]);

  const parsedDates = useMemo(() => {
    if (openDate || closeDate) {
      return { open: openDate || 'TBA', close: closeDate || 'TBA' };
    }
    if (dates && dates.includes('-')) {
      const [o, c] = dates.split('-').map((s) => s.trim());
      return { open: o || 'TBA', close: c || 'TBA' };
    }
    return { open: dates || 'TBA', close: 'TBA' };
  }, [openDate, closeDate, dates]);

  const showSection = (tab: Exclude<DetailTab, 'all'>) => activeTab === 'all' || activeTab === tab;

  const priceBandDisplay =
    issuePrice && priceLow && priceLow !== issuePrice
      ? `₹${priceLow} – ₹${issuePrice}`
      : issuePrice
        ? `₹${issuePrice}`
        : 'TBA';

  return (
    <section
      aria-label={`Complete IPO Dossier for ${companyName}`}
      className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
            <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate">
              Complete IPO Dossier — {details?.name || companyName}
            </span>
          </div>
          {details ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{details.sector}</span>
              <span aria-hidden="true">·</span>
              <span>{category}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${suitabilityTone(details.suitability)}`}>
                {horizonVerdict?.bestFor || details.suitability}
              </span>
              {details.tagline && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600 dark:text-slate-300">{details.tagline}</span>
                </>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Full IPO issue details, SEBI lot size table, subscription demand, peer comparison, Bull/Bear debate &amp; positives/negatives
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {detailUrl && (
            <a
              href={detailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 inline-flex items-center gap-1 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3 h-3 shrink-0" />
              <span>InvestorGain</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => onLoadDetails(Boolean(details))}
            disabled={loading}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Researching...' : details ? 'Refresh Dossier' : 'Load Full Dossier'}</span>
          </button>
        </div>
      </div>

      {/* Section Navigation Tabs */}
      <div
        role="tablist"
        aria-label="IPO dossier sections"
        className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full"
      >
        {(
          [
            { id: 'all', label: 'All Details' },
            { id: 'issue', label: 'Issue, Dates & Lots' },
            { id: 'subscription', label: 'Subscription & Demand' },
            { id: 'peers', label: `Peer Comparison${peerRows.length ? ` (${peerRows.length})` : ''}` },
            { id: 'proscons', label: 'Positives & Bull/Bear' },
          ] as Array<{ id: DetailTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => onLoadDetails(true)}
            disabled={loading}
            className="text-xs font-bold text-amber-900 dark:text-amber-100 underline cursor-pointer shrink-0 disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      )}

      {/* Visual Post-Listing Price Performance Chart (Listing Date to Today) */}
      {activeTab === 'all' && (
        <IpoPostListingSparkline
          ipoName={details?.name || companyName}
          status={status}
          issuePrice={issuePrice}
          listingDate={listingDate}
          embedded
        />
      )}

      {/* Short-Term vs Long-Term Horizon Verdict */}
      {details && horizonVerdict && activeTab === 'all' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Short-Term (Listing Gains)</span>
              </span>
              <span className={`text-xs font-bold ${ratingTone(horizonVerdict.shortTermRating)}`}>
                {horizonVerdict.shortTermRating}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {horizonVerdict.shortTermNote}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Long-Term (Wealth Creation)</span>
              </span>
              <span className={`text-xs font-bold ${ratingTone(horizonVerdict.longTermRating)}`}>
                {horizonVerdict.longTermRating}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {horizonVerdict.longTermNote}
            </p>
          </div>
        </div>
      )}

      {/* InvestorGain-Style IPO Issue Details, Schedule & SEBI Lot Size Calculator */}
      {showSection('issue') && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h5 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>IPO Details, Timetable &amp; Lot Size Calculator</span>
            </h5>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {issueMeta?.listingExchanges || (category === 'SME' ? 'NSE SME / BSE SME' : 'NSE, BSE')}
            </span>
          </div>

          {/* Structured Issue Details Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                Issue Specifications
              </div>
              <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {[
                  { label: 'Price Band', val: priceBandDisplay, mono: true },
                  { label: 'Total Issue Size', val: issueSizeCr ? `₹${issueSizeCr.toLocaleString('en-IN')} Cr` : 'TBA', mono: true },
                  { label: 'Fresh Issue', val: issueMeta?.freshIssueSummary || 'Pending RHP split', mono: false },
                  { label: 'Offer for Sale (OFS)', val: issueMeta?.ofsSummary || 'Pending RHP split', mono: false },
                  { label: 'Face Value', val: issueMeta?.faceValue || '₹10 per share', mono: true },
                  { label: 'Issue Type', val: issueMeta?.issueType || 'Book Built Issue IPO', mono: false },
                  { label: 'Market Lot', val: lotSize ? `${lotSize.toLocaleString('en-IN')} shares` : 'TBA', mono: true },
                  { label: 'Registrar', val: issueMeta?.registrar || 'TBA', mono: false },
                  { label: 'Lead Managers', val: issueMeta?.leadManagers || 'TBA', mono: false },
                ].map((row) => (
                  <div key={row.label} className="px-3.5 py-2 flex items-start justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">{row.label}</dt>
                    <dd
                      className={`text-right font-semibold text-slate-900 dark:text-slate-100 ${
                        row.mono ? 'font-mono tabular-nums' : ''
                      }`}
                    >
                      {row.val}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="space-y-4">
              {/* IPO Timetable */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>IPO Tentative Timetable</span>
                </div>
                <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {[
                    { label: 'IPO Open Date', val: parsedDates.open },
                    { label: 'IPO Close Date', val: parsedDates.close },
                    { label: 'Basis of Allotment', val: issueMeta?.allotmentDate || 'TBA' },
                    { label: 'Initiation of Refunds', val: issueMeta?.refundDate || 'TBA' },
                    { label: 'Credit of Shares to Demat', val: issueMeta?.dematCreditDate || 'TBA' },
                    { label: 'Listing Date', val: listingDate || 'TBA' },
                  ].map((row) => (
                    <div key={row.label} className="px-3.5 py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">{row.label}</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {row.val}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {/* SEBI Lot Size & Application Table */}
              {lotRows.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Lot Size &amp; Investor Application Table
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-[10.5px] text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                          <th className="py-2 px-3 font-semibold">Application</th>
                          <th className="py-2 px-2 text-right font-semibold">Lots</th>
                          <th className="py-2 px-2 text-right font-semibold">Shares</th>
                          <th className="py-2 px-3 text-right font-semibold">Amount (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                        {lotRows.map((row) => (
                          <tr key={row.application}>
                            <td className="py-1.5 px-3 font-sans font-semibold text-slate-800 dark:text-slate-200">
                              {row.application}
                            </td>
                            <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                              {row.lots}
                            </td>
                            <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                              {row.shares.toLocaleString('en-IN')}
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold text-slate-900 dark:text-white">
                              ₹{row.amount.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Subscription & Category Demand Breakdown */}
      {showSection('subscription') && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Live Subscription &amp; Category Demand</span>
            </h5>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {hasAnchorBook ? 'Anchor Book: Confirmed' : 'Anchor Book: Pending'} · Status: {status}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {subBars.map((bar) => (
              <div
                key={bar.label}
                className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {bar.label}
                  </span>
                  <span className={`text-sm font-extrabold font-mono tabular-nums ${bar.textTone}`}>
                    {bar.value != null ? `${bar.value}x` : '—'}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${bar.tone}`}
                    style={{ width: `${bar.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Structured Peer Comparison Table */}
      {showSection('peers') && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h5 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Peer Comparison — Valuation &amp; Financials vs Listed Rivals</span>
              </h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Benchmarking {details?.name || companyName} against comparable listed Indian peers on P/E, ROE, revenue scale &amp; PAT margin
              </p>
            </div>
            {details?.financialSnapshot.valuationNote && (
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {details.financialSnapshot.valuationNote}
              </span>
            )}
          </div>

          {peerRows.length > 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800">
                    <th className="py-2.5 px-3 font-semibold">Company</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">P/E Ratio</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">ROE / RoNW</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">Revenue</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">PAT Margin</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Positioning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {peerRows.map((row, idx) => (
                    <tr
                      key={`${row.company}-${idx}`}
                      className={
                        row.isSubjectIpo
                          ? 'bg-blue-50/60 dark:bg-blue-950/30 font-semibold'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/35'
                      }
                    >
                      <td className="py-2.5 px-3 text-slate-900 dark:text-white">
                        <span className="font-bold">{row.company}</span>
                        {row.isSubjectIpo && (
                          <span className="ml-1.5 text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                            · This IPO
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {row.peRatio}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {row.roePct}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {row.revenueCr}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {row.patMarginPct}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[11px] text-slate-600 dark:text-slate-300">
                        {row.valuationRemark}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : loading ? (
            <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-xs text-slate-600 dark:text-slate-300">
              <span>Peer comparison table loads automatically with the company dossier.</span>
              <button
                type="button"
                onClick={() => onLoadDetails(true)}
                disabled={loading}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
              >
                Load Peer Comparison
              </button>
            </div>
          )}
        </div>
      )}

      {loading && !details && showSection('proscons') && (
        <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800" aria-busy="true" aria-label="Loading company details">
          <div className="space-y-2">
            <div className="h-3.5 w-40 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/80 animate-pulse" />
            <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800/80 animate-pulse" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="h-4 w-36 rounded bg-emerald-100 dark:bg-emerald-950/60 animate-pulse" />
              <div className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
            </div>
            <div className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="h-4 w-36 rounded bg-rose-100 dark:bg-rose-950/60 animate-pulse" />
              <div className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
            </div>
          </div>
        </div>
      )}

      {!details && !loading && hasQuick && showSection('proscons') && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="rounded-xl border border-emerald-200/70 dark:border-emerald-500/25 bg-emerald-50/40 dark:bg-emerald-950/15 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
              <ThumbsUp className="w-3.5 h-3.5 shrink-0" />
              <span>Quick Positives</span>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {quickPositives.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-rose-200/70 dark:border-rose-500/25 bg-rose-50/40 dark:bg-rose-950/15 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 dark:text-rose-300">
              <ThumbsDown className="w-3.5 h-3.5 shrink-0" />
              <span>Quick Negatives &amp; Risks</span>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {quickNegatives.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {details && showSection('proscons') && (
        <div className="space-y-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          {/* Business Overview & Model */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-2.5">
              <div>
                <h5 className="text-xs font-bold text-slate-900 dark:text-white mb-1">
                  About the Company
                </h5>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {details.businessOverview}
                </p>
              </div>
              {details.businessModel && (
                <div>
                  <h6 className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                    Business &amp; Revenue Model
                  </h6>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {details.businessModel}
                  </p>
                </div>
              )}
              {details.keyProductsOrServices.length > 0 && (
                <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Core Offerings: </span>
                  <span>{details.keyProductsOrServices.join(' · ')}</span>
                </div>
              )}
              {details.keyPeers.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Listed Peers: </span>
                  <span>{details.keyPeers.join(' · ')}</span>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                <Target className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>IPO Objectives (Use of Funds)</span>
              </div>
              {details.ipoObjectives.length > 0 ? (
                <ul className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {details.ipoObjectives.map((obj, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="font-mono text-[10px] font-bold text-slate-400 mt-0.5 shrink-0">
                        0{idx + 1}.
                      </span>
                      <span>{obj}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Detailed object-of-issue breakdown pending final RHP filing.
                </p>
              )}
            </div>
          </div>

          {/* 4-Column Financial Snapshot */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
            <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                Revenue Trajectory
              </span>
              <p className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-snug">
                {details.financialSnapshot.revenueTrend}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                Profitability &amp; Margins
              </span>
              <p className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-snug">
                {details.financialSnapshot.profitability}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                Debt &amp; Cash Flow
              </span>
              <p className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-snug">
                {details.financialSnapshot.debtAndCashFlow}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                Valuation vs Peers
              </span>
              <p className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-snug">
                {details.financialSnapshot.valuationNote}
              </p>
            </div>
          </div>

          {/* Core Positives vs Negatives Side-by-Side Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-500/30 bg-emerald-50/35 dark:bg-emerald-950/15 p-4 flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-emerald-200/60 dark:border-emerald-500/20">
                <div className="flex items-center gap-2">
                  <ThumbsUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <h5 className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-300">
                    Positives — Key Strengths
                  </h5>
                </div>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  {details.positives.length} Points
                </span>
              </div>

              {details.positives.length > 0 ? (
                <ul className="space-y-3 flex-1">
                  {details.positives.map((pt, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {pt.title}
                          </span>
                          {pt.category && (
                            <span className="text-[10px] font-medium text-emerald-700/80 dark:text-emerald-400/80">
                              · {pt.category}
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {pt.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No positive highlights extracted yet. Click Refresh Dossier to re-run analysis.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-rose-200/80 dark:border-rose-500/30 bg-rose-50/35 dark:bg-rose-950/15 p-4 flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-rose-200/60 dark:border-rose-500/20">
                <div className="flex items-center gap-2">
                  <ThumbsDown className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <h5 className="text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-300">
                    Negatives — Key Risks &amp; Concerns
                  </h5>
                </div>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400">
                  {details.negatives.length} Points
                </span>
              </div>

              {details.negatives.length > 0 ? (
                <ul className="space-y-3 flex-1">
                  {details.negatives.map((pt, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {pt.title}
                          </span>
                          {pt.category && (
                            <span className="text-[10px] font-medium text-rose-700/80 dark:text-rose-400/80">
                              · {pt.category}
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {pt.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No risk highlights extracted yet. Click Refresh Dossier to re-run analysis.
                </p>
              )}
            </div>
          </div>

          {/* Dynamic Bull vs Bear Arguments: Competitive Advantages vs Industry Threats */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h5 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Bull vs Bear Arguments</span>
                </h5>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Competitive advantages &amp; moats weighed against external industry threats
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Filter Bull or Bear arguments"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
              >
                {(
                  [
                    { id: 'both', label: 'Side-by-Side' },
                    { id: 'bull', label: `Bull (${bullArgs.length})` },
                    { id: 'bear', label: `Bear (${bearArgs.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={debateView === tab.id}
                    onClick={() => setDebateView(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      debateView === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {bullArgs.length === 0 && bearArgs.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 text-xs text-slate-600 dark:text-slate-300">
                <span>Bull &amp; Bear competitive arguments have not been generated for this dossier yet.</span>
                <button
                  type="button"
                  onClick={() => onLoadDetails(true)}
                  disabled={loading}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Generate Bull / Bear Case
                </button>
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 ${
                  debateView === 'both' ? 'lg:grid-cols-2' : ''
                } gap-4 items-stretch`}
              >
                {(debateView === 'both' || debateView === 'bull') && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/25 p-4 flex flex-col">
                    <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-slate-200/70 dark:border-slate-700/70">
                      <div className="flex items-center gap-2 min-w-0">
                        <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <h6 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          Bull Case · Competitive Advantages
                        </h6>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                        {bullArgs.length} {bullArgs.length === 1 ? 'Thesis' : 'Theses'}
                      </span>
                    </div>

                    <ol className="space-y-3 flex-1">
                      {bullArgs.map((arg, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="font-mono tabular-nums text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0">
                            0{idx + 1}.
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                {arg.thesis}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                · {arg.impact} Impact
                              </span>
                            </div>
                            <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                              {arg.evidence}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {(debateView === 'both' || debateView === 'bear') && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/25 p-4 flex flex-col">
                    <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-slate-200/70 dark:border-slate-700/70">
                      <div className="flex items-center gap-2 min-w-0">
                        <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        <h6 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          Bear Case · Industry Threats
                        </h6>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-rose-700 dark:text-rose-400 shrink-0">
                        {bearArgs.length} {bearArgs.length === 1 ? 'Threat' : 'Threats'}
                      </span>
                    </div>

                    <ol className="space-y-3 flex-1">
                      {bearArgs.map((arg, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="font-mono tabular-nums text-[11px] font-bold text-rose-700 dark:text-rose-400 mt-0.5 shrink-0">
                            0{idx + 1}.
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                {arg.thesis}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                · {arg.impact} Impact
                              </span>
                            </div>
                            <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                              {arg.evidence}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Investor Takeaway & Sources */}
          {(details.investorTakeaway || details.sources.length > 0) && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              {details.investorTakeaway && (
                <div className="flex items-start gap-2.5">
                  <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    <span className="font-bold text-slate-900 dark:text-white">Investor Takeaway: </span>
                    <span>{details.investorTakeaway}</span>
                  </div>
                </div>
              )}

              {details.sources.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="w-3 h-3 shrink-0" />
                    <span>Verified Sources:</span>
                  </span>
                  {details.sources.slice(0, 4).map((src, sIdx) => (
                    <a
                      key={sIdx}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[200px] truncate"
                    >
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{src.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
