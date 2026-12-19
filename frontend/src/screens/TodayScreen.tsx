import { useMemo, useState } from 'react';
import {
  addDays,
  buildActiveLogMap,
  calculateOverallStats,
  getHabitsForDate,
  getTodayLocalDate,
  type DatabaseState,
  type Habit,
  type HabitLog,
  type LocalDate,
  type SkipTag,
} from '../domain';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
} from '../components/Icons';
import { QuantitativeModal } from '../components/QuantitativeModal';
import { SkipModal } from '../components/SkipModal';
import {
  formatDayNumber,
  formatLongWeekdayDateRu,
  formatNumber,
  formatPercent,
  formatScheduleSummary,
  formatShortDateRu,
  formatWeekdayShort,
} from '../utils/format';

interface TodayScreenProps {
  state: DatabaseState;
  onToggleComplete: (habit: Habit, date: LocalDate) => void;
  onSaveQuantitative: (
    habit: Habit,
    date: LocalDate,
    actualValue: number,
    completed: boolean
  ) => void;
  onSaveSkip: (
    habitId: string,
    date: LocalDate,
    status: 'skipped' | 'excused',
    tagIds: string[],
    comment: string | null,
    actualValue?: number | null
  ) => void;
  onDeleteLog: (logId: string) => void;
  onCreateSkipTag: (name: string, defaultExcused?: boolean) => SkipTag | null;
  onOpenNewHabit: () => void;
}

export function TodayScreen({
  state,
  onToggleComplete,
  onSaveQuantitative,
  onSaveSkip,
  onDeleteLog,
  onCreateSkipTag,
  onOpenNewHabit,
}: TodayScreenProps) {
  const today = getTodayLocalDate();
  const [selectedDate, setSelectedDate] = useState<LocalDate>(today);
  const [stripEndDate, setStripEndDate] = useState<LocalDate>(today);
  const [showUnscheduled, setShowUnscheduled] = useState(false);
  const [skipModalHabit, setSkipModalHabit] = useState<Habit | null>(null);
  const [quantModalHabit, setQuantModalHabit] = useState<Habit | null>(null);

  const activeTags = useMemo(
    () => state.skip_tags.filter((t) => t.deleted_at === null),
    [state.skip_tags]
  );

  const tagNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const tag of activeTags) {
      map.set(tag.id, tag.name);
    }
    return map;
  }, [activeTags]);

  const logMap = useMemo(
    () => buildActiveLogMap(state.habit_logs),
    [state.habit_logs]
  );

  const stripDates = useMemo(() => {
    const result: LocalDate[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      result.push(addDays(stripEndDate, -i));
    }
    return result;
  }, [stripEndDate]);

  const grouped = useMemo(
    () => getHabitsForDate(state.habits, state.habit_logs, selectedDate),
    [state.habits, state.habit_logs, selectedDate]
  );

  const weeklyProgressById = useMemo(() => {
    const map = new Map<string, (typeof grouped.weeklyTarget)[number]['progress']>();
    for (const item of grouped.weeklyTarget) {
      map.set(item.habit.id, item.progress);
    }
    return map;
  }, [grouped.weeklyTarget]);

  const dayStats = useMemo(
    () =>
      calculateOverallStats(
        state.habits,
        state.habit_logs,
        { from: selectedDate, to: selectedDate },
        today
      ),
    [state.habits, state.habit_logs, selectedDate, today]
  );

  const getLog = (habitId: string): HabitLog | undefined =>
    logMap.get(`${habitId}\u0000${selectedDate}`);

  const shiftWeek = (delta: number) => {
    const nextEnd = addDays(stripEndDate, delta);
    setStripEndDate(nextEnd);
    setSelectedDate(addDays(selectedDate, delta));
  };

  const jumpToToday = () => {
    setSelectedDate(today);
    setStripEndDate(today);
  };

  const progressBarWidth =
    dayStats.productivity !== null ? Math.max(0, Math.min(100, dayStats.productivity)) : 0;

  const renderHabitRow = (habit: Habit, isUnscheduled: boolean) => {
    const log = getLog(habit.id);
    const isCompleted = log?.status === 'completed';
    const isSkipped = log?.status === 'skipped';
    const isExcused = log?.status === 'excused';
    const weeklyProgress = weeklyProgressById.get(habit.id);

    return (
      <div
        key={habit.id}
        data-testid={`today-habit-${habit.title}`}
        className={`rounded-2xl bg-white dark:bg-zinc-900 border p-3 lg:px-4 lg:py-3.5 shadow-sm transition-colors ${
          isCompleted
            ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20'
            : isExcused
              ? 'border-sky-200 dark:border-sky-900/70 bg-sky-50/40 dark:bg-sky-950/20'
              : isSkipped
                ? 'border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20'
                : 'border-slate-200/90 dark:border-zinc-800'
        }`}
      >
        <div className="flex items-start lg:items-center gap-3">
          <button
            type="button"
            data-testid={`toggle-complete-${habit.title}`}
            aria-label={isCompleted ? `Снять отметку ${habit.title}` : `Отметить ${habit.title}`}
            onClick={() => onToggleComplete(habit, selectedDate)}
            className={`touch-target rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors ${
              isCompleted
                ? 'text-white border-transparent shadow-sm'
                : 'bg-white dark:bg-zinc-800 border-slate-300 dark:border-zinc-600 text-transparent hover:border-slate-400 dark:hover:border-zinc-500'
            }`}
            style={isCompleted ? { backgroundColor: habit.color } : undefined}
          >
            <CheckIcon className="w-5 h-5" />
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: habit.color }}
                  />
                  <p className="text-sm lg:text-[15px] font-semibold text-slate-900 dark:text-zinc-100 leading-snug break-words">
                    {habit.title}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {formatScheduleSummary(
                      habit.schedule_type,
                      habit.weekdays,
                      habit.weekly_target
                    )}
                  </span>

                  {weeklyProgress && (
                    <span
                      data-testid={`weekly-badge-${habit.title}`}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        weeklyProgress.isClosed
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {weeklyProgress.completed}/{weeklyProgress.target} на этой неделе
                      {weeklyProgress.isClosed ? ' · закрыто' : ''}
                    </span>
                  )}

                  {isUnscheduled && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                      вне графика
                    </span>
                  )}

                  {isExcused && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300">
                      Уважительно
                    </span>
                  )}
                  {isSkipped && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      Пропуск
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {habit.type === 'quantitative' && (
                  <button
                    type="button"
                    data-testid={`quant-value-btn-${habit.title}`}
                    onClick={() => setQuantModalHabit(habit)}
                    className="touch-target px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700 border border-slate-200 dark:border-zinc-700 whitespace-nowrap"
                  >
                    {log?.actual_value !== null && log?.actual_value !== undefined
                      ? `${formatNumber(log.actual_value)} / ${formatNumber(habit.target_value)}`
                      : `0 / ${formatNumber(habit.target_value)}`}
                    {habit.unit ? ` ${habit.unit}` : ''}
                  </button>
                )}

                <button
                  type="button"
                  data-testid={`skip-btn-${habit.title}`}
                  onClick={() => setSkipModalHabit(habit)}
                  className={`touch-target px-3 py-1.5 rounded-xl text-xs font-medium border shrink-0 transition-colors ${
                    isSkipped || isExcused
                      ? 'bg-white dark:bg-zinc-800 border-slate-300 dark:border-zinc-600 text-slate-700 dark:text-zinc-200'
                      : 'bg-slate-50 dark:bg-zinc-800/70 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-700'
                  }`}
                >
                  {isSkipped || isExcused ? 'Причина' : 'Пропуск'}
                </button>
              </div>
            </div>

            {log && (isSkipped || isExcused) && (log.skip_tag_ids.length > 0 || log.comment) && (
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center gap-1.5">
                {log.skip_tag_ids.map((tid) => {
                  const name = tagNameById.get(tid);
                  if (!name) return null;
                  return (
                    <span
                      key={tid}
                      className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                    >
                      {name}
                    </span>
                  );
                })}
                {log.comment && (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 break-words">
                    {log.comment}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col lg:grid lg:grid-cols-12 gap-4 lg:gap-6 lg:items-start">
      {/* Правая боковая панель на десктопе (на мобильном — сверху через order-1) */}
      <aside className="order-1 lg:order-2 lg:col-span-4 lg:sticky lg:top-6 space-y-4">
        {/* Компактный переключатель дат */}
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3.5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="date-prev-btn"
              aria-label="Предыдущая неделя"
              onClick={() => shiftWeek(-7)}
              className="touch-target flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 shrink-0"
            >
              <ChevronLeftIcon />
            </button>

            <div className="text-center min-w-0">
              <p
                className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate"
                data-testid="selected-date-label"
              >
                {selectedDate === today ? 'Сегодня' : formatShortDateRu(selectedDate)}
              </p>
              {selectedDate !== today && (
                <button
                  type="button"
                  data-testid="jump-today-btn"
                  onClick={jumpToToday}
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Вернуться к сегодня
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="date-next-btn"
              aria-label="Следующая неделя"
              onClick={() => shiftWeek(7)}
              className="touch-target flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 shrink-0"
            >
              <ChevronRightIcon />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {stripDates.map((dateStr) => {
              const isSelected = dateStr === selectedDate;
              const isCurrent = dateStr === today;
              return (
                <button
                  key={dateStr}
                  type="button"
                  data-testid={`date-chip-${dateStr}`}
                  onClick={() => setSelectedDate(dateStr)}
                  className={`min-h-[48px] min-w-0 rounded-xl flex flex-col items-center justify-center gap-0.5 text-xs transition-colors border ${
                    isSelected
                      ? 'bg-emerald-600 text-white border-emerald-600 font-semibold shadow-sm'
                      : isCurrent
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 font-medium dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-slate-50 text-slate-700 border-transparent hover:bg-slate-100 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:bg-zinc-700'
                  }`}
                >
                  <span className="text-[10px] opacity-80">{formatWeekdayShort(dateStr)}</span>
                  <span className="text-sm leading-none">{formatDayNumber(dateStr)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Карточка итогов дня */}
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                Продуктивность дня
              </div>
              <div
                className="text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-100 mt-0.5"
                data-testid="today-productivity"
              >
                {formatPercent(dayStats.productivity)}
              </div>
            </div>
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {selectedDate === today ? 'Сегодня' : formatShortDateRu(selectedDate)}
            </span>
          </div>

          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${progressBarWidth}%` }}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50 p-2 text-center">
              <div
                className="text-base font-bold text-emerald-700 dark:text-emerald-400"
                data-testid="today-completed-count"
              >
                {dayStats.completed}/{dayStats.denominator}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-zinc-400 mt-0.5">
                Выполнено
              </div>
            </div>
            <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 p-2 text-center">
              <div
                className="text-base font-bold text-amber-700 dark:text-amber-400"
                data-testid="today-skipped-count"
              >
                {dayStats.skipped}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-zinc-400 mt-0.5">
                Пропущено
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/50 p-2 text-center">
              <div
                className="text-base font-bold text-sky-700 dark:text-sky-400"
                data-testid="today-excused-count"
              >
                {dayStats.excused}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-zinc-400 mt-0.5">
                Уважит.
              </div>
            </div>
          </div>
        </div>

        {/* Прогресс недельных целей (показывается, если есть weekly_target привычки) */}
        {grouped.weeklyTarget.length > 0 && (
          <div className="hidden lg:block rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Цели на неделю
            </h2>
            <div className="space-y-3">
              {grouped.weeklyTarget.map(({ habit, progress }) => {
                const ratio =
                  progress.target > 0
                    ? Math.min(100, (progress.completed / progress.target) * 100)
                    : 0;
                return (
                  <div key={habit.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                        {habit.title}
                      </span>
                      <span
                        className={`font-semibold shrink-0 ${
                          progress.isClosed
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-600 dark:text-zinc-400'
                        }`}
                      >
                        {progress.completed}/{progress.target}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${ratio}%`,
                          backgroundColor: progress.isClosed ? '#10b981' : habit.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </aside>

      {/* Левая основная колонка: заголовок даты + список строго в 1 колонку */}
      <section className="order-2 lg:order-1 lg:col-span-8 space-y-4 min-w-0">
        <div className="hidden lg:flex lg:items-end lg:justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              {selectedDate === today ? 'Сегодня' : 'Выбранный день'}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-100 mt-0.5">
              {formatLongWeekdayDateRu(selectedDate)}
            </h1>
          </div>
          <span className="text-xs text-slate-500 dark:text-zinc-400">
            Привычек на день: {grouped.scheduled.length}
          </span>
        </div>

        {grouped.scheduled.length === 0 && grouped.unscheduled.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-dashed border-slate-300 dark:border-zinc-700 p-8 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-zinc-400">Привычек пока нет</p>
            <button
              type="button"
              onClick={onOpenNewHabit}
              className="touch-target inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
            >
              <PlusIcon className="w-4 h-4" />
              <span>Создать первую привычку</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {grouped.scheduled.map((habit) => renderHabitRow(habit, false))}
          </div>
        )}

        {grouped.unscheduled.length > 0 && (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 overflow-hidden shadow-sm">
            <button
              type="button"
              data-testid="unscheduled-toggle"
              onClick={() => setShowUnscheduled((v) => !v)}
              className="touch-target w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800/60"
            >
              <span>Не по расписанию сегодня ({grouped.unscheduled.length})</span>
              <span>{showUnscheduled ? 'Скрыть' : 'Показать'}</span>
            </button>
            {showUnscheduled && (
              <div className="p-3 pt-0 space-y-2">
                {grouped.unscheduled.map((habit) => renderHabitRow(habit, true))}
              </div>
            )}
          </div>
        )}
      </section>

      {skipModalHabit && (
        <SkipModal
          habit={skipModalHabit}
          date={selectedDate}
          initialLog={getLog(skipModalHabit.id)}
          skipTags={activeTags}
          onCreateTag={onCreateSkipTag}
          onSave={(status, tagIds, comment) => {
            const existing = getLog(skipModalHabit.id);
            onSaveSkip(
              skipModalHabit.id,
              selectedDate,
              status,
              tagIds,
              comment,
              existing?.actual_value ?? null
            );
            setSkipModalHabit(null);
          }}
          onDelete={() => {
            const existing = getLog(skipModalHabit.id);
            if (existing) onDeleteLog(existing.id);
            setSkipModalHabit(null);
          }}
          onClose={() => setSkipModalHabit(null)}
        />
      )}

      {quantModalHabit && (
        <QuantitativeModal
          habit={quantModalHabit}
          date={selectedDate}
          initialLog={getLog(quantModalHabit.id)}
          onSave={(val, completed) => {
            onSaveQuantitative(quantModalHabit, selectedDate, val, completed);
            setQuantModalHabit(null);
          }}
          onClose={() => setQuantModalHabit(null)}
        />
      )}
    </div>
  );
}
