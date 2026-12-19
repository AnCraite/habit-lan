import { useEffect, useState } from 'react';
import type { Habit, HabitType, ScheduleType } from '../domain';
import type { HabitFormInput } from '../hooks/useHabitStore';
import { HABIT_COLORS, ISO_WEEKDAYS_RU } from '../utils/format';
import { CloseIcon } from './Icons';

interface HabitFormModalProps {
  habit?: Habit | null;
  onSave: (input: HabitFormInput) => void;
  onClose: () => void;
}

export function HabitFormModal({ habit, onSave, onClose }: HabitFormModalProps) {
  const [title, setTitle] = useState(habit?.title ?? '');
  const [color, setColor] = useState(habit?.color ?? HABIT_COLORS[0]);
  const [type, setType] = useState<HabitType>(habit?.type ?? 'binary');
  const [targetValue, setTargetValue] = useState(
    habit?.target_value !== null && habit?.target_value !== undefined
      ? String(habit.target_value)
      : '20'
  );
  const [unit, setUnit] = useState(habit?.unit ?? 'мин');
  const [scheduleType, setScheduleType] = useState<ScheduleType>(
    habit?.schedule_type ?? 'daily'
  );
  const [weekdays, setWeekdays] = useState<number[]>(
    habit?.weekdays && habit.weekdays.length > 0 ? [...habit.weekdays] : [1, 3, 5]
  );
  const [weeklyTarget, setWeeklyTarget] = useState(
    habit?.weekly_target !== null && habit?.weekly_target !== undefined
      ? habit.weekly_target
      : 3
  );
  const [reminderEnabled, setReminderEnabled] = useState(habit?.reminder_enabled ?? false);
  const [reminderTime, setReminderTime] = useState(habit?.reminder_time ?? '09:00');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [title, type, scheduleType, weekdays, targetValue]);

  const toggleWeekday = (day: number) => {
    setWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Введите название привычки');
      return;
    }

    let parsedTarget: number | null = null;
    if (type === 'quantitative') {
      parsedTarget = Number(targetValue.replace(',', '.'));
      if (Number.isNaN(parsedTarget) || parsedTarget <= 0) {
        setError('Укажите корректную положительную цель');
        return;
      }
    }

    if (scheduleType === 'weekdays' && weekdays.length === 0) {
      setError('Выберите хотя бы один день недели');
      return;
    }

    onSave({
      title: trimmedTitle,
      color,
      type,
      target_value: parsedTarget,
      unit: type === 'quantitative' ? unit.trim() || null : null,
      schedule_type: scheduleType,
      weekdays: scheduleType === 'weekdays' ? weekdays : [],
      weekly_target: scheduleType === 'weekly_target' ? weeklyTarget : null,
      reminder_enabled: reminderEnabled,
      reminder_time: reminderEnabled ? reminderTime : null,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 dark:bg-black/70 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={habit ? 'Редактировать привычку' : 'Новая привычка'}
      data-testid="habit-form-modal"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 dark:border-zinc-800 max-h-[92vh] overflow-y-auto safe-bottom"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-100 dark:border-zinc-800 sticky top-0 bg-white dark:bg-zinc-900 z-10">
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            {habit ? 'Редактировать привычку' : 'Новая привычка'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="touch-target flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Название
            </span>
            <input
              type="text"
              data-testid="habit-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например, Медитация"
              className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2.5 text-sm text-slate-900 dark:text-zinc-100"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">Цвет</span>
            <div className="flex flex-wrap gap-2">
              {HABIT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Цвет ${hex}`}
                  onClick={() => setColor(hex)}
                  className={`touch-target rounded-full flex items-center justify-center border-2 ${
                    color === hex
                      ? 'border-slate-900 dark:border-zinc-100'
                      : 'border-transparent'
                  }`}
                >
                  <span
                    className="w-7 h-7 rounded-full block"
                    style={{ backgroundColor: hex }}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">Тип</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="habit-type-binary"
                onClick={() => setType('binary')}
                className={`touch-target px-3 py-2 rounded-xl text-xs font-semibold border ${
                  type === 'binary'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                }`}
              >
                Да / Нет
              </button>
              <button
                type="button"
                data-testid="habit-type-quantitative"
                onClick={() => setType('quantitative')}
                className={`touch-target px-3 py-2 rounded-xl text-xs font-semibold border ${
                  type === 'quantitative'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                }`}
              >
                Количественная
              </button>
            </div>
          </div>

          {type === 'quantitative' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  Цель
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0.1"
                  data-testid="habit-target-input"
                  value={targetValue}
                  onChange={(e) => setTargetValue(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  Единица
                </span>
                <input
                  type="text"
                  data-testid="habit-unit-input"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="мин"
                  className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
                />
              </label>
            </div>
          )}

          <div className="space-y-2">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Расписание
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="habit-schedule-daily"
                onClick={() => setScheduleType('daily')}
                className={`touch-target px-2 py-2 rounded-xl text-xs font-medium border ${
                  scheduleType === 'daily'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                }`}
              >
                Каждый день
              </button>
              <button
                type="button"
                data-testid="habit-schedule-weekdays"
                onClick={() => setScheduleType('weekdays')}
                className={`touch-target px-2 py-2 rounded-xl text-xs font-medium border ${
                  scheduleType === 'weekdays'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                }`}
              >
                По дням
              </button>
              <button
                type="button"
                data-testid="habit-schedule-weekly_target"
                onClick={() => setScheduleType('weekly_target')}
                className={`touch-target px-2 py-2 rounded-xl text-xs font-medium border ${
                  scheduleType === 'weekly_target'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                }`}
              >
                N в неделю
              </button>
            </div>

            {scheduleType === 'weekdays' && (
              <div className="grid grid-cols-7 gap-1 pt-1">
                {ISO_WEEKDAYS_RU.map((wd) => {
                  const active = weekdays.includes(wd.value);
                  return (
                    <button
                      key={wd.value}
                      type="button"
                      data-testid={`habit-weekday-${wd.value}`}
                      onClick={() => toggleWeekday(wd.value)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold border ${
                        active
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-400 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700'
                          : 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700'
                      }`}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            )}

            {scheduleType === 'weekly_target' && (
              <div className="flex items-center gap-3 pt-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">
                  Раз в неделю (Пн–Вс):
                </span>
                <select
                  data-testid="habit-weekly-target-select"
                  value={weeklyTarget}
                  onChange={(e) => setWeeklyTarget(Number(e.target.value))}
                  className="rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 min-h-[40px]"
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700 p-3">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                Напоминание
              </span>
              <input
                type="checkbox"
                data-testid="habit-reminder-toggle"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
                className="w-5 h-5 accent-emerald-600"
              />
            </label>
            {reminderEnabled && (
              <input
                type="time"
                data-testid="habit-reminder-time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 min-h-[40px]"
              />
            )}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="touch-target flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-zinc-800"
            >
              Отмена
            </button>
            <button
              type="submit"
              data-testid="habit-save-btn"
              className="touch-target flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
            >
              {habit ? 'Сохранить' : 'Создать'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
