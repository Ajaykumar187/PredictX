import React, { useState } from 'react';
import {
  Newspaper,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ArrowUpRight,
} from 'lucide-react';
import type { ActiveStockNewsSummary, NewsSummaryPoint } from '../utils/chatbotAiService';

interface ChatNewsSummaryCardProps {
  summary: ActiveStockNewsSummary;
  compact?: boolean;
  onRefresh?: () => void;
  onOpenNewsPage?: () => void;
  onFollowUpPrompt?: (prompt: string) => void;
}

function getToneClasses(tone: ActiveStockNewsSummary['overallTone']): string {
  switch (tone) {
    case 'Positive':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Cautious':
      return 'text-rose-700 dark:text-rose-400';
    case 'Mixed':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

function getImpactClasses(impact: NewsSummaryPoint['impact']): string {
  switch (impact) {
    case 'Positive':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Negative':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

export const ChatNewsSummaryCard: React.FC<ChatNewsSummaryCardProps> = ({
  summary,
  compact = false,
  onRefresh,
  onOpenNewsPage,
  onFollowUpPrompt,
}) => {
  const [showHeadlines, setShowHeadlines] = useState(false);

  return (
    <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/90 overflow-hidden text-slate-800 dark:text-slate-100">
      <div
        className={`${compact ? 'px-3 py-2.5' : 'px-4 py-3'} border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Newspaper className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
            <h4 className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-slate-900 dark:text-white truncate`}>
              {summary.companyName} — 3-Point News Summary
            </h4>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
              {summary.symbol}
            </span>
            <span aria-hidden="true">·</span>
            <span>{summary.market}</span>
            <span aria-hidden="true">·</span>
            <span className={`font-semibold ${getToneClasses(summary.overallTone)}`}>
              {summary.overallTone} tone
            </span>
            {summary.headlineCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {summary.headlineCount} {summary.headlineCount === 1 ? 'headline' : 'headlines'}
                </span>
              </>
            )}
          </div>
        </div>

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded-md text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title="Refresh latest news summary"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <ol className={`${compact ? 'px-3 py-2' : 'px-4 py-3'} divide-y divide-slate-100 dark:divide-slate-800`}>
        {summary.points.slice(0, 3).map((pt, idx) => (
          <li key={idx} className="py-2.5 first:pt-1 last:pb-1 flex items-start gap-2.5">
            <span className="mt-0.5 w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[10px] font-mono font-bold tabular-nums text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
              {idx + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className={`${compact ? 'text-[11px]' : 'text-xs'} font-semibold text-slate-900 dark:text-white leading-snug`}>
                  {pt.headline}
                </span>
                <span className={`text-[10px] font-semibold shrink-0 ${getImpactClasses(pt.impact)}`}>
                  {pt.impact}
                </span>
              </div>
              <p className={`${compact ? 'text-[11px]' : 'text-xs'} mt-1 leading-relaxed text-slate-600 dark:text-slate-300`}>
                {pt.summary}
              </p>
              {(pt.sourcePublisher || pt.sourceUrl) && (
                <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                  {pt.sourceUrl ? (
                    <a
                      href={pt.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 dark:text-cyan-400 hover:underline truncate max-w-[240px]"
                    >
                      <span className="truncate">{pt.sourcePublisher || 'Read article'}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                  ) : (
                    <span>{pt.sourcePublisher}</span>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {summary.headlinesUsed.length > 0 && (
        <div className="border-t border-slate-200/70 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowHeadlines((s) => !s)}
            className={`${compact ? 'px-3 py-1.5' : 'px-4 py-2'} w-full flex items-center justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer`}
          >
            <span>Latest Headlines Analyzed ({summary.headlinesUsed.length})</span>
            {showHeadlines ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {showHeadlines && (
            <ul className={`${compact ? 'px-3 pb-2.5' : 'px-4 pb-3'} space-y-1.5 text-[10px]`}>
              {summary.headlinesUsed.map((h, i) => (
                <li key={i} className="flex items-start justify-between gap-2 text-slate-600 dark:text-slate-300">
                  <div className="min-w-0">
                    {h.link ? (
                      <a
                        href={h.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-blue-600 dark:hover:text-cyan-400 hover:underline leading-snug"
                      >
                        {h.title}
                      </a>
                    ) : (
                      <span className="leading-snug">{h.title}</span>
                    )}
                    <span className="ml-1.5 text-slate-400">· {h.publisher}</span>
                  </div>
                  {h.link && (
                    <a
                      href={h.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-slate-400 hover:text-cyan-500 shrink-0 mt-0.5"
                      title="Open article"
                    >
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className={`${compact ? 'px-3 py-2' : 'px-4 py-2.5'} bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-200/70 dark:border-slate-800 space-y-2`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {onFollowUpPrompt && (
            <button
              type="button"
              onClick={() =>
                onFollowUpPrompt(
                  `How might these recent developments impact ${summary.companyName}'s near-term earnings and stock outlook?`
                )
              }
              className="px-2.5 py-1 rounded-md text-[10px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              Impact on Outlook
            </button>
          )}
          {onOpenNewsPage && (
            <button
              type="button"
              onClick={onOpenNewsPage}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500 hover:text-cyan-600 dark:hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Full News Feed</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {summary.sources.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="font-semibold">Sources:</span>
            {summary.sources.slice(0, 3).map((src, idx) => (
              <a
                key={`${src.uri}-${idx}`}
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 dark:text-cyan-400 hover:underline max-w-[170px] truncate"
                title={src.title}
              >
                <span className="truncate">{src.title}</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            ))}
          </div>
        )}

        {summary.model && (
          <div className="text-[10px] text-slate-400 dark:text-slate-500">
            Data engine: {summary.model}
          </div>
        )}
      </div>
    </div>
  );
};
