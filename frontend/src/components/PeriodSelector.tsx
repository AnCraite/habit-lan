import type { LocalDate, PeriodPreset } from '../domain';

interface PeriodSelectorProps {
  preset: PeriodPreset;
  onPresetChange: (preset: PeriodPreset) => void;
  customFrom: LocalDate;
  customTo: LocalDate;
  onCustomFromChange: (date: LocalDate) => void;
  onCustomToChange: (date: LocalDate) => void;
  testIdPrefix?: string;
  compact?: boolean;
}

const PRESETS: ReadonlyArray<{ id: PeriodPreset; label: string }> = [
  { id: 'day', label: 'День' },
  { id: 'week', label: 'Неделя' },
  { id: 'month', label: 'Месяц' },
  { id: 'quarter', label: '3 мес' },
  { id: 'year', label: 'Год' },
  { id: 'custom', label: 'Кастом' },
];

export function PeriodSelector({
  preset,
  onPresetChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
  testIdPrefix = 'period',
  compact = false,
}: PeriodSelectorProps) {
  return (
    <div className="space-y-2">
      <div className={compact ? 'grid grid-cols-3 gap-1.5' : 'grid grid-cols-3 sm:grid-cols-6 gap-1.5'}>
        {PRESETS.map((item) => {
          const active = preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`${testIdPrefix}-${item.id}`}
              onClick={() => onPresetChange(item.id)}
              className={`touch-target px-2.5 py-2 rounded-xl text-xs font-medium transition-colors border whitespace-nowrap ${
                active
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-700 dark:hover:bg-zinc-800'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {preset === 'custom' && (
        <div className={`grid gap-2 pt-1 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-zinc-400 min-w-0">
            <span>С даты</span>
            <input
              type="date"
              data-testid={`${testIdPrefix}-custom-from`}
              value={customFrom}
              max={customTo}
              onChange={(e) => {
                if (e.target.value) onCustomFromChange(e.target.value);
              }}
              className="w-full min-w-0 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-zinc-400 min-w-0">
            <span>По дату</span>
            <input
              type="date"
              data-testid={`${testIdPrefix}-custom-to`}
              value={customTo}
              min={customFrom}
              onChange={(e) => {
                if (e.target.value) onCustomToChange(e.target.value);
              }}
              className="w-full min-w-0 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
            />
          </label>
        </div>
      )}
    </div>
  );
}
