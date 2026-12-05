import React from 'react';
import { Building2, ExternalLink, ArrowUpRight, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { CompanyBusinessProfile } from '../utils/chatbotAiService';

interface ChatCompanyProfileCardProps {
  profile: CompanyBusinessProfile;
  compact?: boolean;
  onInspectCompany?: (companyName: string) => void;
  onFollowUpPrompt?: (prompt: string) => void;
}

export const ChatCompanyProfileCard: React.FC<ChatCompanyProfileCardProps> = ({
  profile,
  compact = false,
  onInspectCompany,
  onFollowUpPrompt,
}) => {
  return (
    <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/90 overflow-hidden text-slate-800 dark:text-slate-100">
      <div className={`${compact ? 'px-3 py-2.5' : 'px-4 py-3.5'} border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-3`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
            <h4 className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-slate-900 dark:text-white truncate`}>
              {profile.companyName}
            </h4>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{profile.ticker}</span>
            <span aria-hidden="true">·</span>
            <span>{profile.sector}</span>
            {profile.headquarters && profile.headquarters !== 'Not disclosed' && (
              <>
                <span aria-hidden="true">·</span>
                <span>{profile.headquarters}</span>
              </>
            )}
          </div>
          {profile.foundedAndLeadership && profile.foundedAndLeadership !== 'Not disclosed' && (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {profile.foundedAndLeadership}
            </p>
          )}
        </div>
      </div>

      <div className={`${compact ? 'px-3 py-2.5 space-y-2.5' : 'px-4 py-3.5 space-y-3.5'} border-b border-slate-200/80 dark:border-slate-800`}>
        <div>
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
            What They Make &amp; Deliver
          </div>
          <p className={`${compact ? 'text-[11px]' : 'text-xs'} leading-relaxed text-slate-800 dark:text-slate-200`}>
            {profile.whatTheyMake}
          </p>
        </div>

        <div>
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
            Business Model Summary
          </div>
          <p className={`${compact ? 'text-[11px]' : 'text-xs'} leading-relaxed text-slate-700 dark:text-slate-300`}>
            {profile.businessModelSummary}
          </p>
        </div>

        {profile.revenueSegments.length > 0 && (
          <div className="pt-1">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
              Revenue Segments
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800/80">
              {profile.revenueSegments.map((seg, idx) => (
                <div key={idx} className="py-1.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 text-[11px]">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-white">{seg.segment}</span>
                    {seg.description && (
                      <span className="text-slate-600 dark:text-slate-300"> — {seg.description}</span>
                    )}
                  </div>
                  {seg.shareApprox && (
                    <span className="font-mono tabular-nums text-[10px] font-medium text-cyan-700 dark:text-cyan-400 whitespace-nowrap shrink-0">
                      {seg.shareApprox}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {profile.keyMetrics.length > 0 && (
        <div className={`${compact ? 'px-3 py-2.5' : 'px-4 py-3.5'} border-b border-slate-200/80 dark:border-slate-800`}>
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
            Key Business Metrics
          </div>
          <div className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'} gap-2`}>
            {profile.keyMetrics.map((metric, idx) => (
              <div
                key={idx}
                className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 px-2.5 py-2"
              >
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {metric.label}
                </div>
                <div className="mt-0.5 text-xs sm:text-[13px] font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {metric.value}
                </div>
                {metric.note && (
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 truncate" title={metric.note}>
                    {metric.note}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {profile.majorCompetitors.length > 0 && (
        <div className={`${compact ? 'px-3 py-2.5' : 'px-4 py-3.5'} border-b border-slate-200/80 dark:border-slate-800`}>
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
            Major Competitors
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {profile.majorCompetitors.map((comp, idx) => (
              <div key={idx} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">{comp.name}</span>
                    {comp.ticker && (
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {comp.ticker}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                    {comp.positioning}
                  </p>
                </div>
                {onInspectCompany && (
                  <button
                    type="button"
                    onClick={() => onInspectCompany(comp.name)}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold text-blue-600 dark:text-cyan-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    title={`Research ${comp.name} business profile`}
                  >
                    <span>Research</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {(profile.keyStrengths.length > 0 || profile.keyRisks.length > 0) && (
        <div className={`${compact ? 'px-3 py-2.5' : 'px-4 py-3.5'} border-b border-slate-200/80 dark:border-slate-800 grid grid-cols-1 ${compact ? '' : 'sm:grid-cols-2'} gap-3`}>
          {profile.keyStrengths.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mb-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Key Strengths</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 list-disc pl-4">
                {profile.keyStrengths.map((s, idx) => (
                  <li key={idx} className="leading-snug">{s}</li>
                ))}
              </ul>
            </div>
          )}
          {profile.keyRisks.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 mb-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Key Risks</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 list-disc pl-4">
                {profile.keyRisks.map((r, idx) => (
                  <li key={idx} className="leading-snug">{r}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className={`${compact ? 'px-3 py-2' : 'px-4 py-2.5'} bg-slate-50/70 dark:bg-slate-950/40 space-y-2`}>
        {onFollowUpPrompt && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onFollowUpPrompt(
                  `Compare ${profile.companyName} with ${profile.majorCompetitors[0]?.name || 'its top competitors'} on margins, growth, and market share.`
                )
              }
              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              Compare vs Top Rival
            </button>
            <button
              type="button"
              onClick={() =>
                onFollowUpPrompt(
                  `What are the biggest growth drivers, expansion plans, and recent developments for ${profile.companyName}?`
                )
              }
              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              Growth Drivers
            </button>
            <button
              type="button"
              onClick={() =>
                onFollowUpPrompt(
                  `Explain ${profile.companyName}'s revenue, profit margin trend, and debt health in simple terms.`
                )
              }
              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              Financial Deep-Dive
            </button>
          </div>
        )}

        {profile.sources.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="font-semibold">Sources:</span>
            {profile.sources.slice(0, 4).map((src, idx) => (
              <a
                key={`${src.uri}-${idx}`}
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 dark:text-cyan-400 hover:underline max-w-[180px] truncate"
                title={src.title}
              >
                <span className="truncate">{src.title}</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            ))}
          </div>
        )}

        {profile.model && (
          <div className="text-[10px] text-slate-400 dark:text-slate-500">
            Data engine: {profile.model}
          </div>
        )}
      </div>
    </div>
  );
};
