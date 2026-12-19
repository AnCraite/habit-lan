import { useEffect, useState } from 'react';
import type { Habit, HabitLog } from '../domain';
import { formatShortDateRu } from '../utils/format';
import { CloseIcon } from './Icons';

interface QuantitativeModalProps {
  habit: Habit;
  date: string;
  initialLog?: HabitLog | null;
  onSave: (actualValue: number, markCompleted: boolean) => void;
  onClose: () => void;
}

export function QuantitativeModal({
  habit,
  date,
  initialLog,
  onSave,
  onClose,
}: QuantitativeModalProps) {
  const defaultVal =
    initialLog?.actual_value !== null && initialLog?.actual_value !== undefined
      ? String(initialLog.actual_value)
      : habit.target_value !== null
        ? String(habit.target_value)
        : '';

  const [valueStr, setValueStr] = useState(defaultVal);
  const [markCompleted, setMarkCompleted] = useState(
    initialLog ? initialLog.status === 'completed' : true
  );
  const [userToggled, setUserToggled] = useState(false);

  useEffect(() => {
    setValueStr(defaultVal);
    setMarkCompleted(initialLog ? initialLog.status === 'completed' : true);
    setUserToggled(false);
  }, [defaultVal, initialLog, habit.id, date]);

  const handleValueChange = (raw: string) => {
    setValueStr(raw);
    if (!userToggled) {
      const parsed = Number(raw.replace(',', '.'));
      if (!Number.isNaN(parsed)) {
        setMarkCompleted(parsed > 0);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(valueStr.replace(',', '.'));
    if (Number.isNaN(parsed) || parsed < 0) return;
    onSave(parsed, markCompleted);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 dark:bg-black/70 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Ввод значения привычки"
      data-testid="quantitative-modal"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 dark:border-zinc-800 safe-bottom"
      >
        <div className="flex items-start justify-between gap-2 px-4 py-3.5 border-b border-slate-100 dark:border-zinc-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 truncate">
              {habit.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {formatShortDateRu(date)}
              {habit.target_value !== null
                ? ` · Цель: ${habit.target_value}${habit.unit ? ' ' + habit.unit : ''}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="touch-target flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Фактическое значение{habit.unit ? ` (${habit.unit})` : ''}
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              required
              data-testid="quantitative-value-input"
              value={valueStr}
              onChange={(e) => handleValueChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2.5 text-lg font-semibold text-slate-900 dark:text-zinc-100"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700 cursor-pointer touch-target">
            <span className="text-sm font-medium text-slate-800 dark:text-zinc-200">
              Засчитать выполнение
            </span>
            <input
              type="checkbox"
              data-testid="quantitative-completed-toggle"
              checked={markCompleted}
              onChange={(e) => {
                setMarkCompleted(e.target.checked);
                setUserToggled(true);
              }}
              className="w-5 h-5 accent-emerald-600"
            />
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="touch-target flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-zinc-800"
            >
              Отмена
            </button>
            <button
              type="submit"
              data-testid="quantitative-save-btn"
              className="touch-target flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
            >
              Сохранить
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
