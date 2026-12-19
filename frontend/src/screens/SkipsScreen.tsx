import { useEffect, useMemo, useState } from 'react';
import {
  calculateSkipTagAnalytics,
  filterSkipLogs,
  getActiveHabits,
  getActiveSkipTags,
  getTodayLocalDate,
  resolvePeriodRange,
  type DatabaseState,
  type HabitLog,
  type LocalDate,
  type PeriodPreset,
  type SkipStatusFilter,
  type SkipTag,
} from '../domain';
import { EditIcon, TrashIcon } from '../components/Icons';
import { PeriodSelector } from '../components/PeriodSelector';
import { SkipModal } from '../components/SkipModal';
import { formatPercent, formatShortDateRu } from '../utils/format';

interface SkipsScreenProps {
  state: DatabaseState;
  preselectedHabitId?: string | null;
  onClearPreselectedHabit?: () => void;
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
}

export function SkipsScreen({
  state,
  preselectedHabitId,
  onClearPreselectedHabit,
  onSaveSkip,
  onDeleteLog,
  onCreateSkipTag,
}: SkipsScreenProps) {
  const today = getTodayLocalDate();
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [customFrom, setCustomFrom] = useState<LocalDate>(today);
  const [customTo, setCustomTo] = useState<LocalDate>(today);
  const [statusFilter, setStatusFilter] = useState<SkipStatusFilter>('all');
  const [selectedHabitIds, setSelectedHabitIds] = useState<string[] | null>(null);
  const [editingLog, setEditingLog] = useState<HabitLog | null>(null);

  useEffect(() => {
    if (preselectedHabitId) {
      setSelectedHabitIds([preselectedHabitId]);
      onClearPreselectedHabit?.();
    }
  }, [preselectedHabitId, onClearPreselectedHabit]);

  const activeHabits = useMemo(
    () => getActiveHabits(state.habits),
    [state.habits]
  );
  const habitById = useMemo(() => {
    const map = new Map<string, (typeof activeHabits)[number]>();
    for (const h of activeHabits) {
      map.set(h.id, h);
    }
    return map;
  }, [activeHabits]);

  const activeTags = useMemo(
    () => getActiveSkipTags(state.skip_tags),
    [state.skip_tags]
  );
  const tagById = useMemo(() => {
    const map = new Map<string, SkipTag>();
    for (const t of activeTags) {
      map.set(t.id, t);
    }
    return map;
  }, [activeTags]);

  const range = useMemo(() => {
    try {
      return resolvePeriodRange(preset, today, {
        selectedDay: today,
        customFrom,
        customTo,
      });
    } catch {
      return { from: today, to: today };
    }
  }, [preset, today, customFrom, customTo]);

  const analytics = useMemo(
    () =>
      calculateSkipTagAnalytics(state.habits, state.skip_tags, state.habit_logs, range, {
        habitIds: selectedHabitIds,
        status: statusFilter,
      }),
    [state.habits, state.skip_tags, state.habit_logs, range, selectedHabitIds, statusFilter]
  );

  const skipLogs = useMemo(
    () =>
      filterSkipLogs(state.habits, state.habit_logs, range, {
        habitIds: selectedHabitIds,
        status: statusFilter,
      }),
    [state.habits, state.habit_logs, range, selectedHabitIds, statusFilter]
  );

  const toggleHabitSelection = (habitId: string) => {
    if (selectedHabitIds === null) {
      setSelectedHabitIds([habitId]);
      return;
    }
    if (selectedHabitIds.includes(habitId)) {
      const next = selectedHabitIds.filter((id) => id !== habitId);
      setSelectedHabitIds(next.length === 0 ? null : next);
    } else {
      setSelectedHabitIds([...selectedHabitIds, habitId]);
    }
  };

  return (
    <div className="space-y-4 lg:space-y-6">
      <div className="hidden lg:block">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
          Пропуски
        </h1>
        <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
          Аналитика причин и журнал пропусков · {formatShortDateRu(range.from)} —{' '}
          {formatShortDateRu(range.to)}
        </p>
      </div>

      <div className="space-y-4 lg:grid lg:grid-cols-12 lg:gap-6 lg:space-y-0 lg:items-start">
        {/* Левая панель (sticky): фильтры + топ тегов */}
        <aside className="lg:col-span-4 lg:sticky lg:top-6 space-y-4">
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3.5 shadow-sm space-y-3">
            <PeriodSelector
              preset={preset}
              onPresetChange={setPreset}
              customFrom={customFrom}
              customTo={customTo}
              onCustomFromChange={setCustomFrom}
              onCustomToChange={setCustomTo}
              testIdPrefix="skips-period"
              compact
            />

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: 'Все' },
                  { id: 'skipped', label: 'Обычные' },
                  { id: 'excused', label: 'Уваж.' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`skips-status-${item.id}`}
                  onClick={() => setStatusFilter(item.id)}
                  className={`touch-target px-2 py-2 rounded-xl text-xs font-medium border ${
                    statusFilter === item.id
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 dark:hover:bg-zinc-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                Привычки
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="skips-habit-filter-all"
                  onClick={() => setSelectedHabitIds(null)}
                  className={`touch-target px-3 py-1.5 rounded-xl text-xs font-medium border ${
                    selectedHabitIds === null
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                  }`}
                >
                  Все привычки
                </button>
                {activeHabits.map((h) => {
                  const selected =
                    selectedHabitIds !== null && selectedHabitIds.includes(h.id);
                  return (
                    <button
                      key={h.id}
                      type="button"
                      data-testid={`skips-habit-filter-${h.title}`}
                      onClick={() => toggleHabitSelection(h.id)}
                      className={`touch-target px-3 py-1.5 rounded-xl text-xs font-medium border ${
                        selected
                          ? 'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 dark:hover:bg-zinc-700'
                      }`}
                    >
                      {h.title}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Топ причин
              </h2>
              <span
                className="text-xs font-medium text-slate-500 dark:text-zinc-400"
                data-testid="skips-total-count"
              >
                Всего: {analytics.totalSkips}
              </span>
            </div>

            {analytics.tags.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-zinc-500">
                {analytics.totalSkips > 0
                  ? 'Пропуски есть, но теги не указаны'
                  : 'За выбранный период пропусков нет'}
              </p>
            ) : (
              <div className="space-y-2.5" data-testid="skips-top-tags">
                {analytics.tags.map((stat) => (
                  <div key={stat.tagId} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                        {stat.name}
                        {stat.defaultExcused ? ' • уваж.' : ''}
                      </span>
                      <span className="text-slate-600 dark:text-zinc-400 shrink-0">
                        {stat.count} ({formatPercent(stat.sharePercent)})
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          stat.defaultExcused ? 'bg-sky-500' : 'bg-amber-500'
                        }`}
                        style={{ width: `${Math.max(4, Math.min(100, stat.sharePercent))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>

        {/* Правая колонка: хронологическая лента пропусков строго в 1 колонку */}
        <section className="lg:col-span-8 space-y-2.5" data-testid="skips-feed">
          {skipLogs.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-dashed border-slate-300 dark:border-zinc-700 p-8 text-center text-xs text-slate-400 dark:text-zinc-500">
              Нет пропусков по выбранным фильтрам
            </div>
          ) : (
            skipLogs.map((log) => {
              const habit = habitById.get(log.habit_id);
              return (
                <article
                  key={log.id}
                  data-testid={`skip-log-item-${log.id}`}
                  className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3.5 lg:p-4 shadow-sm space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {habit && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: habit.color }}
                          />
                        )}
                        <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {habit?.title ?? 'Привычка'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            log.status === 'excused'
                              ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                          }`}
                        >
                          {log.status === 'excused' ? 'Уважительная' : 'Обычный'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        {formatShortDateRu(log.date)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label="Редактировать пропуск"
                        onClick={() => setEditingLog(log)}
                        className="touch-target flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                      >
                        <EditIcon />
                      </button>
                      <button
                        type="button"
                        aria-label="Удалить пропуск"
                        onClick={() => onDeleteLog(log.id)}
                        className="touch-target flex items-center justify-center rounded-xl text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </div>

                  {log.skip_tag_ids.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {log.skip_tag_ids.map((tid) => {
                        const tag = tagById.get(tid);
                        if (!tag) return null;
                        return (
                          <span
                            key={tid}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-xs text-slate-700 dark:text-zinc-300"
                          >
                            {tag.name}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {log.comment && (
                    <p className="text-xs lg:text-sm text-slate-600 dark:text-zinc-400 break-words">
                      {log.comment}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </section>
      </div>

      {editingLog && habitById.get(editingLog.habit_id) && (
        <SkipModal
          habit={habitById.get(editingLog.habit_id)!}
          date={editingLog.date}
          initialLog={editingLog}
          skipTags={activeTags}
          onCreateTag={onCreateSkipTag}
          onSave={(status, tagIds, comment) => {
            onSaveSkip(
              editingLog.habit_id,
              editingLog.date,
              status,
              tagIds,
              comment,
              editingLog.actual_value
            );
            setEditingLog(null);
          }}
          onDelete={() => {
            onDeleteLog(editingLog.id);
            setEditingLog(null);
          }}
          onClose={() => setEditingLog(null)}
        />
      )}
    </div>
  );
}
