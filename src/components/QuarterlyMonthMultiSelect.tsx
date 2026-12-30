import React from 'react';
import { CalendarRange, CheckSquare, Square, Loader2, X, Layers } from 'lucide-react';
import { QuarterlyMonthSummary } from '../utils/stockApi';

const MONTH_META: ReadonlyArray<{ num: number; shortName: string; fullName: string }> = [
  { num: 1, shortName: 'Jan', fullName: 'January' },
  { num: 2, shortName: 'Feb', fullName: 'February' },
  { num: 3, shortName: 'Mar', fullName: 'March' },
  { num: 4, shortName: 'Apr', fullName: 'April' },
  { num: 5, shortName: 'May', fullName: 'May' },
  { num: 6, shortName: 'Jun', fullName: 'June' },
  { num: 7, shortName: 'Jul', fullName: 'July' },
  { num: 8, shortName: 'Aug', fullName: 'August' },
  { num: 9, shortName: 'Sep', fullName: 'September' },
  { num: 10, shortName: 'Oct', fullName: 'October' },
  { num: 11, shortName: 'Nov', fullName: 'November' },
  { num: 12, shortName: 'Dec', fullName: 'December' },
];

const QUARTER_PRESETS: ReadonlyArray<{ id: string; label: string; months: number[] }> = [
  { id: 'Q1', label: 'Q1 (1–3)', months: [1, 2, 3] },
  { id: 'Q2', label: 'Q2 (4–6)', months: [4, 5, 6] },
  { id: 'Q3', label: 'Q3 (7–9)', months: [7, 8, 9] },
  { id: 'Q4', label: 'Q4 (10–12)', months: [10, 11, 12] },
];

export interface QuarterlyMonthMultiSelectProps {
  year: number;
  availableYears: number[];
  onChangeYear: (year: number) => void;
  selectedMonths: number[];
  onChangeSelectedMonths: (months: number[]) => void;
  currentMonthKey: string;
  monthSummaries?: QuarterlyMonthSummary[];
  matchingCountByMonth?: Record<string, number>;
  hasActiveFilters?: boolean;
  loading?: boolean;
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
}

export const QuarterlyMonthMultiSelect: React.FC<QuarterlyMonthMultiSelectProps> = ({
  year,
  availableYears,
  onChangeYear,
  selectedMonths,
  onChangeSelectedMonths,
  currentMonthKey,
  monthSummaries,
  matchingCountByMonth,
  hasActiveFilters = false,
  loading = false,
  onExpandAll,
  onCollapseAll,
}) => {
  const selectedSet = new Set(selectedMonths);
  const summaryByIndex = new Map<number, QuarterlyMonthSummary>();
  if (Array.isArray(monthSummaries)) {
    for (const s of monthSummaries) {
      summaryByIndex.set(s.monthIndex, s);
    }
  }

  const currentYearNum = Number(currentMonthKey.slice(0, 4));
  const currentMonthNum = Number(currentMonthKey.slice(5, 7));

  const toggleMonth = (mNum: number) => {
    if (selectedSet.has(mNum)) {
      onChangeSelectedMonths(selectedMonths.filter((m) => m !== mNum));
    } else {
      onChangeSelectedMonths([...selectedMonths, mNum].sort((a, b) => a - b));
    }
  };

  const toggleQuarter = (qMonths: number[]) => {
    const allSelected = qMonths.every((m) => selectedSet.has(m));
    if (allSelected) {
      const removeSet = new Set(qMonths);
      onChangeSelectedMonths(selectedMonths.filter((m) => !removeSet.has(m)));
    } else {
      const merged = new Set([...selectedMonths, ...qMonths]);
      onChangeSelectedMonths(Array.from(merged).sort((a, b) => a - b));
    }
  };

  const selectAllTwelve = () => {
    onChangeSelectedMonths([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  };

  const selectCurrentMonthOnly = () => {
    const targetMonth = currentMonthNum >= 1 && currentMonthNum <= 12 ? currentMonthNum : 1;
    onChangeSelectedMonths([targetMonth]);
  };

  const clearSelection = () => {
    onChangeSelectedMonths([]);
  };

  return (
    <div
      className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3"
      role="region"
      aria-label={`Monthly multi-select filter for ${year}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
            <CalendarRange className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Manual Month Multi-Select (1–12)
          </span>

          <span
            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
              selectedMonths.length > 0
                ? 'bg-blue-600/12 text-blue-700 dark:text-blue-300 border border-blue-500/25'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {selectedMonths.length} of 12 selected
          </span>

          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            {availableYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => onChangeYear(yr)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                  year === yr
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>

          {loading && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Fetching selected months...
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-0.5">
            <Layers className="w-3 h-3" /> Quarters:
          </span>
          {QUARTER_PRESETS.map((q) => {
            const allIn = q.months.every((m) => selectedSet.has(m));
            const someIn = !allIn && q.months.some((m) => selectedSet.has(m));
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => toggleQuarter(q.months)}
                aria-pressed={allIn}
                className={`px-2 py-1 rounded-md font-bold cursor-pointer transition-colors border ${
                  allIn
                    ? 'bg-blue-600 text-white border-blue-600'
                    : someIn
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-transparent hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {q.label}
              </button>
            );
          })}

          <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">|</span>

          <button
            type="button"
            onClick={selectCurrentMonthOnly}
            className="px-2.5 py-1 rounded-md font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-colors"
          >
            Current Month
          </button>

          <button
            type="button"
            onClick={selectAllTwelve}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer transition-colors"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            All 12 Months
          </button>

          {selectedMonths.length > 0 && (
            <>
              {onExpandAll && (
                <button
                  type="button"
                  onClick={onExpandAll}
                  className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer px-1"
                >
                  Expand Open
                </button>
              )}
              {onCollapseAll && (
                <button
                  type="button"
                  onClick={onCollapseAll}
                  className="font-bold text-slate-500 dark:text-slate-400 hover:underline cursor-pointer px-1"
                >
                  Collapse Open
                </button>
              )}
              <button
                type="button"
                onClick={clearSelection}
                className="px-2 py-1 rounded-md font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer transition-colors"
              >
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-12 gap-1.5">
        {MONTH_META.map((m) => {
          const monthKey = `${year}-${String(m.num).padStart(2, '0')}`;
          const isSelected = selectedSet.has(m.num);
          const isCurrentMonth = year === currentYearNum && m.num === currentMonthNum;
          const summary = summaryByIndex.get(m.num);
          const matchCount = matchingCountByMonth?.[monthKey];
          const displayCount =
            hasActiveFilters && typeof matchCount === 'number'
              ? matchCount
              : summary
              ? summary.count
              : null;

          return (
            <button
              key={monthKey}
              type="button"
              onClick={() => toggleMonth(m.num)}
              aria-pressed={isSelected}
              title={`Toggle Month ${m.num} (${m.fullName} ${year})`}
              className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                isSelected
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm ring-1 ring-blue-500/40'
                  : isCurrentMonth
                  ? 'bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-400/75 dark:border-emerald-600/60 hover:border-blue-400'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 hover:border-blue-400'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`text-[10px] font-mono font-extrabold ${
                    isSelected
                      ? 'text-blue-100'
                      : isCurrentMonth
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {String(m.num).padStart(2, '0')}
                </span>
                {isSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-white shrink-0" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </div>

              <div
                className={`text-xs font-extrabold mt-0.5 flex items-center justify-between gap-1 ${
                  isSelected ? 'text-white' : 'text-slate-900 dark:text-white'
                }`}
              >
                <span>{m.shortName}</span>
                {displayCount !== null && (
                  <span
                    className={`text-[11px] font-black font-mono ${
                      isSelected ? 'text-white' : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {displayCount}
                  </span>
                )}
              </div>

              <div
                className={`text-[9px] font-semibold mt-0.5 truncate ${
                  isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {summary ? (
                  summary.beatCount > 0 || summary.missCount > 0 ? (
                    <span className="inline-flex items-center gap-1">
                      <span className={isSelected ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}>
                        ↑{summary.beatCount}
                      </span>
                      <span className={isSelected ? 'text-blue-100' : 'text-rose-600 dark:text-rose-400'}>
                        ↓{summary.missCount}
                      </span>
                    </span>
                  ) : summary.upcomingCount > 0 ? (
                    <span>{summary.upcomingCount} sched</span>
                  ) : summary.count === 0 ? (
                    <span>No filings</span>
                  ) : (
                    <span>Filed</span>
                  )
                ) : isSelected ? (
                  <span>Selected</span>
                ) : isCurrentMonth ? (
                  <span className="text-emerald-600 dark:text-emerald-400">Current</span>
                ) : (
                  <span>Tap to load</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {selectedMonths.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-semibold text-slate-500 dark:text-slate-400">Active Periods:</span>
          {selectedMonths.map((mNum) => {
            const meta = MONTH_META[mNum - 1];
            return (
              <span
                key={`chip-${year}-${mNum}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-bold"
              >
                <span className="font-mono text-[10px] opacity-75">{String(mNum).padStart(2, '0')}</span>
                <span>{meta?.shortName} {year}</span>
                <button
                  type="button"
                  onClick={() => toggleMonth(mNum)}
                  className="hover:text-rose-500 cursor-pointer ml-0.5"
                  aria-label={`Remove ${meta?.fullName} ${year}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};
