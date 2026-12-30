import React, { useMemo } from 'react';
import { Flame, Clock, Landmark, Layers, ArrowUpRight, Filter } from 'lucide-react';

export type IPOHorizonTag = 'Short Term' | 'Long Term' | 'Both' | 'Monitor';
export type HorizonFilter = 'All' | 'Short Term' | 'Long Term' | 'Both';

export interface SectorDemandIPOItem {
  name: string;
  sector?: string;
  status: 'Upcoming' | 'Open' | 'Listed' | 'Closed' | 'Unknown';
  category: 'Mainboard' | 'SME';
  hasAnchorBook?: boolean;
  riskRating?: 'Low' | 'Medium' | 'High';
  horizonTag?: IPOHorizonTag;
  horizonReason?: string;
  issueSizeCr: number | null;
  subscriptionX: number | null;
  qibSubX: number | null;
}

interface IpoSectorDemandPanelProps {
  ipos: SectorDemandIPOItem[];
  selectedSector: string;
  onSelectSector: (sector: string) => void;
  horizonFilter: HorizonFilter;
  onSelectHorizon: (horizon: HorizonFilter) => void;
  onInspectIpo: (ipoName: string) => void;
}

interface SectorStat {
  sector: string;
  count: number;
  activeCount: number;
  avgSubX: number;
  maxSubX: number;
  maxQibX: number;
  shortTermCount: number;
  longTermCount: number;
  demandScore: number;
  demandLabel: 'High Demand' | 'Active' | 'Steady';
}

function resolveHorizon(ipo: SectorDemandIPOItem): IPOHorizonTag {
  if (ipo.horizonTag) return ipo.horizonTag;
  const qib = ipo.qibSubX ?? 0;
  const sub = ipo.subscriptionX ?? 0;
  const isShort = qib >= 8 || sub >= 12;
  const isLong = ipo.category === 'Mainboard' && ipo.riskRating !== 'High' && (ipo.hasAnchorBook || (ipo.issueSizeCr ?? 0) >= 400);
  if (isShort && isLong) return 'Both';
  if (isShort) return 'Short Term';
  if (isLong) return 'Long Term';
  return 'Monitor';
}

export const IpoSectorDemandPanel: React.FC<IpoSectorDemandPanelProps> = ({
  ipos,
  selectedSector,
  onSelectSector,
  horizonFilter,
  onSelectHorizon,
  onInspectIpo,
}) => {
  const { sectorStats, horizonCounts, topShortTerm, topLongTerm } = useMemo(() => {
    const map = new Map<string, SectorDemandIPOItem[]>();
    const counts = { All: ipos.length, 'Short Term': 0, 'Long Term': 0, Both: 0 };

    const shortCandidates: Array<{ ipo: SectorDemandIPOItem; score: number }> = [];
    const longCandidates: Array<{ ipo: SectorDemandIPOItem; score: number }> = [];

    for (const ipo of ipos) {
      const sec = ipo.sector || 'Diversified Services';
      const arr = map.get(sec) || [];
      arr.push(ipo);
      map.set(sec, arr);

      const tag = resolveHorizon(ipo);
      if (tag === 'Both') {
        counts.Both += 1;
        counts['Short Term'] += 1;
        counts['Long Term'] += 1;
      } else if (tag === 'Short Term') {
        counts['Short Term'] += 1;
      } else if (tag === 'Long Term') {
        counts['Long Term'] += 1;
      }

      if (tag === 'Short Term' || tag === 'Both') {
        const sScore = (ipo.qibSubX ?? 0) * 2 + (ipo.subscriptionX ?? 0) + (ipo.status === 'Open' ? 25 : 0);
        shortCandidates.push({ ipo, score: sScore });
      }
      if (tag === 'Long Term' || tag === 'Both') {
        const lScore =
          (ipo.issueSizeCr ? Math.min(ipo.issueSizeCr / 100, 40) : 0) +
          (ipo.hasAnchorBook ? 20 : 0) +
          (ipo.riskRating === 'Low' ? 25 : ipo.riskRating === 'Medium' ? 10 : 0) +
          (ipo.qibSubX ?? 0);
        longCandidates.push({ ipo, score: lScore });
      }
    }

    const stats: SectorStat[] = [];
    for (const [sector, list] of map.entries()) {
      const subs = list.map((x) => x.subscriptionX).filter((v): v is number => v != null && v > 0);
      const qibs = list.map((x) => x.qibSubX).filter((v): v is number => v != null && v > 0);
      const avgSubX = subs.length ? subs.reduce((a, b) => a + b, 0) / subs.length : 0;
      const maxSubX = subs.length ? Math.max(...subs) : 0;
      const maxQibX = qibs.length ? Math.max(...qibs) : 0;
      const activeCount = list.filter((x) => x.status === 'Open' || x.status === 'Upcoming').length;
      const shortTermCount = list.filter((x) => {
        const t = resolveHorizon(x);
        return t === 'Short Term' || t === 'Both';
      }).length;
      const longTermCount = list.filter((x) => {
        const t = resolveHorizon(x);
        return t === 'Long Term' || t === 'Both';
      }).length;

      const demandScore = avgSubX * 1.4 + maxQibX * 1.2 + activeCount * 6 + list.length * 3;
      const demandLabel: SectorStat['demandLabel'] =
        avgSubX >= 15 || maxQibX >= 10 ? 'High Demand' : avgSubX >= 3 || activeCount >= 2 ? 'Active' : 'Steady';

      stats.push({
        sector,
        count: list.length,
        activeCount,
        avgSubX: Number(avgSubX.toFixed(1)),
        maxSubX: Number(maxSubX.toFixed(1)),
        maxQibX: Number(maxQibX.toFixed(1)),
        shortTermCount,
        longTermCount,
        demandScore,
        demandLabel,
      });
    }

    stats.sort((a, b) => b.demandScore - a.demandScore);

    return {
      sectorStats: stats.slice(0, 8),
      horizonCounts: counts,
      topShortTerm: shortCandidates.sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.ipo),
      topLongTerm: longCandidates.sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.ipo),
    };
  }, [ipos]);

  if (ipos.length === 0) return null;

  const maxScore = Math.max(...sectorStats.map((s) => s.demandScore), 1);

  return (
    <section
      aria-label="Sector Demand and Short-Term vs Long-Term IPO Selector"
      className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-0.5">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Flame className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Sector Demand &amp; Short-Term vs Long-Term IPO Picker</span>
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Select an investment horizon or click any high-demand sector to filter the live IPO table below
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filter IPOs by investment horizon"
          className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full"
        >
          {(
            [
              { id: 'All', label: `All (${horizonCounts.All})` },
              { id: 'Short Term', label: `Short-Term (${horizonCounts['Short Term']})` },
              { id: 'Long Term', label: `Long-Term (${horizonCounts['Long Term']})` },
              { id: 'Both', label: `Both (${horizonCounts.Both})` },
            ] as Array<{ id: HorizonFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={horizonFilter === tab.id}
              onClick={() => onSelectHorizon(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                horizonFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Live IPO Demand by Sector</span>
          </span>
          {selectedSector !== 'All' && (
            <button
              type="button"
              onClick={() => onSelectSector('All')}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer inline-flex items-center gap-1"
            >
              <Filter className="w-3 h-3" />
              <span>Clear Sector ({selectedSector})</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {sectorStats.map((sec) => {
            const isSelected = selectedSector === sec.sector;
            const barPct = Math.max(10, Math.round((sec.demandScore / maxScore) * 100));
            return (
              <button
                key={sec.sector}
                type="button"
                onClick={() => onSelectSector(isSelected ? 'All' : sec.sector)}
                className={`text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/35'
                    : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white leading-snug truncate">
                    {sec.sector}
                  </span>
                  <span
                    className={`text-[10px] font-semibold whitespace-nowrap shrink-0 ${
                      sec.demandLabel === 'High Demand'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : sec.demandLabel === 'Active'
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {sec.demandLabel}
                  </span>
                </div>

                <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-700/70 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      sec.demandLabel === 'High Demand'
                        ? 'bg-emerald-500'
                        : sec.demandLabel === 'Active'
                          ? 'bg-blue-500'
                          : 'bg-slate-400'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    {sec.count} {sec.count === 1 ? 'IPO' : 'IPOs'}
                    {sec.avgSubX > 0 ? ` · Avg ${sec.avgSubX}x` : ''}
                  </span>
                  <span>
                    ST {sec.shortTermCount} / LT {sec.longTermCount}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {(topShortTerm.length > 0 || topLongTerm.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 items-stretch">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/25 p-3.5 space-y-2.5 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h5 className="text-xs font-bold text-slate-900 dark:text-white">
                  Short-Term Picks · Listing Gains &amp; High Demand
                </h5>
              </div>
              <button
                type="button"
                onClick={() => onSelectHorizon('Short Term')}
                className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                View all
              </button>
            </div>

            {topShortTerm.length > 0 ? (
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800 flex-1">
                {topShortTerm.map((ipo) => (
                  <button
                    key={ipo.name}
                    type="button"
                    onClick={() => onInspectIpo(ipo.name)}
                    className="w-full py-2 flex items-center justify-between gap-3 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/60 rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {ipo.name}
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                        {ipo.sector || 'Diversified'} · {ipo.status}
                        {ipo.horizonReason ? ` · ${ipo.horizonReason}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {ipo.subscriptionX != null ? `${ipo.subscriptionX}x` : ipo.qibSubX != null ? `QIB ${ipo.qibSubX}x` : 'Active'}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                No high-oversubscription short-term candidates in the current feed yet.
              </p>
            )}
          </div>

          {/* Long-Term Fundamental Compounder Picks */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/25 p-3.5 space-y-2.5 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <h5 className="text-xs font-bold text-slate-900 dark:text-white">
                  Long-Term Picks · Anchor-Backed &amp; Core Sectors
                </h5>
              </div>
              <button
                type="button"
                onClick={() => onSelectHorizon('Long Term')}
                className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                View all
              </button>
            </div>

            {topLongTerm.length > 0 ? (
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800 flex-1">
                {topLongTerm.map((ipo) => (
                  <button
                    key={ipo.name}
                    type="button"
                    onClick={() => onInspectIpo(ipo.name)}
                    className="w-full py-2 flex items-center justify-between gap-3 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/60 rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {ipo.name}
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                        {ipo.sector || 'Diversified'} · {ipo.category}
                        {ipo.hasAnchorBook ? ' · Anchor Backed' : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400">
                        {ipo.issueSizeCr ? `₹${Math.round(ipo.issueSizeCr).toLocaleString('en-IN')} Cr` : ipo.riskRating || 'Mainboard'}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                No anchor-backed Mainboard long-term picks in the current feed yet.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
