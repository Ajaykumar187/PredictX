import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { GroundingSource } from '../utils/chatbotAiService';

interface ChatMarkdownProps {
  text: string;
  isUser?: boolean;
  sources?: GroundingSource[];
  compact?: boolean;
}

function renderInline(line: string, isUser: boolean): React.ReactNode[] {
  const tokens = line.split(/(\*\*.*?\*\*|`[^`]+`|\*[^*\n]+?\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g);
  return tokens.map((tok, i) => {
    if (!tok) return null;
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong
          key={i}
          className={isUser ? 'font-bold text-white' : 'font-semibold text-slate-900 dark:text-white'}
        >
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className={
            isUser
              ? 'px-1 py-0.5 rounded bg-white/15 font-mono text-[11px] text-white'
              : 'px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700/80 font-mono text-[11px] text-slate-900 dark:text-cyan-200'
          }
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return (
        <em
          key={i}
          className={isUser ? 'italic text-blue-100' : 'italic text-slate-600 dark:text-slate-300'}
        >
          {tok.slice(1, -1)}
        </em>
      );
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={i}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className={
            isUser
              ? 'underline text-white hover:text-blue-100'
              : 'underline text-blue-600 dark:text-cyan-400 hover:opacity-80'
          }
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export const ChatMarkdown: React.FC<ChatMarkdownProps> = ({
  text,
  isUser = false,
  sources,
  compact = false,
}) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const raw = lines[idx];
    const trimmed = raw.trim();

    if (!trimmed) {
      blocks.push(<div key={`sp-${idx}`} className={compact ? 'h-1' : 'h-1.5'} />);
      idx++;
      continue;
    }

    if (
      trimmed.includes('|') &&
      idx + 1 < lines.length &&
      isTableSeparator(lines[idx + 1])
    ) {
      const headers = splitTableRow(trimmed);
      idx += 2;
      const rows: string[][] = [];
      while (idx < lines.length && lines[idx].trim().includes('|') && !lines[idx].trim().startsWith('#')) {
        rows.push(splitTableRow(lines[idx]));
        idx++;
      }
      blocks.push(
        <div
          key={`tbl-${idx}`}
          className="my-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/80"
        >
          <table className="w-full text-left border-collapse text-[11px] sm:text-xs">
            <thead>
              <tr className="bg-slate-100/90 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-700/80">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    {renderInline(h, isUser)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="bg-white/70 dark:bg-slate-900/30">
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300 tabular-nums align-top"
                    >
                      {renderInline(r[cIdx] || '—', isUser)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      blocks.push(
        <div
          key={`h-${idx}`}
          className={`font-bold tracking-tight ${
            isUser ? 'text-white' : 'text-slate-900 dark:text-white'
          } ${
            level <= 2
              ? compact
                ? 'text-xs mt-2 mb-0.5'
                : 'text-sm mt-2.5 mb-1'
              : compact
              ? 'text-[11px] mt-1.5 mb-0.5'
              : 'text-xs mt-2 mb-0.5'
          }`}
        >
          {renderInline(content, isUser)}
        </div>
      );
      idx++;
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      const items: string[] = [];
      while (idx < lines.length) {
        const m = lines[idx].trim().match(/^[-*•]\s+(.+)$/);
        if (!m) break;
        items.push(m[1]);
        idx++;
      }
      blocks.push(
        <ul key={`ul-${idx}`} className="space-y-1 pl-4 list-disc marker:text-cyan-500">
          {items.map((item, i) => (
            <li key={i} className="leading-relaxed">
              {renderInline(item, isUser)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    const numMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (numMatch) {
      const items: string[] = [];
      while (idx < lines.length) {
        const m = lines[idx].trim().match(/^\d+\.\s+(.+)$/);
        if (!m) break;
        items.push(m[1]);
        idx++;
      }
      blocks.push(
        <ol key={`ol-${idx}`} className="space-y-1 pl-4 list-decimal marker:text-slate-400">
          {items.map((item, i) => (
            <li key={i} className="leading-relaxed">
              {renderInline(item, isUser)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInline(raw, isUser)}
      </p>
    );
    idx++;
  }

  return (
    <div className={compact ? 'space-y-1 text-[11px] sm:text-xs' : 'space-y-1.5 text-xs sm:text-[13px]'}>
      {blocks}

      {!isUser && sources && sources.length > 0 && (
        <div className="pt-2 mt-2 border-t border-slate-200/70 dark:border-slate-700/60">
          <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
            Sources
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
            {sources.slice(0, 5).map((src, sIdx) => (
              <a
                key={`${src.uri}-${sIdx}`}
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 dark:text-cyan-400 hover:underline max-w-[220px] truncate"
                title={src.title}
              >
                <span className="truncate">{src.title}</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
