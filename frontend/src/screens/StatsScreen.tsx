import { useMemo, useState } from 'react';
import {
  calculateDailyStatsSeries,
  calculateOverallStats,
  calculateQuantitativeStats,
  getActiveHabits,
  getTodayLocalDate,
  resolvePeriodRange,
  type DatabaseState,
  type LocalDate,
  type PeriodPreset,
} from '../domain';
import { HabitHeatmap } from '../components/HabitHeatmap';
import { CloseIcon } from '../components/Icons';
import { PeriodSelector } from '../components/PeriodSelector';
import { ProductivityChart } from '../components/ProductivityChart';
import { QuantitativeChart } from '../components/QuantitativeChart';
import {
  formatNumber,
  formatPercent,
  formatScheduleSummary,
  formatShortDateRu,
} from '../utils/format';

interface StatsScreenProps {
  state: DatabaseState;
  isDark?: boolean;
  onOpenHabitSkips: (habitId: string) => void;
}

export function StatsScreen({ state, isDark = false, onOpenHabitSkips }: StatsScreenProps) {
  const today = getTodayLocalDate();
  const [preset, setPreset] = useState<PeriodPreset>('week');
  const [customFrom, setCustomFrom] = useState<LocalDate>(today);
  const [customTo, setCustomTo] = useState<LocalDate>(today);
  const [heatmapHabitId, setHeatmapHabitId] = useState<string>('all');
  const [detailHabitId, setDetailHabitId] = useState<string | null>(null);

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

  const activeHabits = useMemo(
    () => getActiveHabits(state.habits),
    [state.habits]
  );

  const overallStats = useMemo(
    () => calculateOverallStats(state.habits, state.habit_logs, range, today),
    [state.habits, state.habit_logs, range, today]
  );

  const dailySeries = useMemo(
    () => calculateDailyStatsSeries(state.habits, state.habit_logs, range, today),
    [state.habits, state.habit_logs, range, today]
  );

  const heatmapSeries = useMemo(() => {
    if (heatmapHabitId === 'all') {
      return dailySeries;
    }
    return calculateDailyStatsSeries(state.habits, state.habit_logs, range, today, {
      habitIds: [heatmapHabitId],
    });
  }, [heatmapHabitId, dailySeries, state.habits, state.habit_logs, range, today]);

  const habitStatsById = useMemo(() => {
    const map = new Map<string, (typeof overallStats.byHabit)[number]>();
    for (const s of overallStats.byHabit) {
      map.set(s.habitId, s);
    }
    return map;
  }, [overallStats.byHabit]);

  const detailHabit = useMemo(
    () => (detailHabitId ? activeHabits.find((h) => h.id === detailHabitId) ?? null : null),
    [detailHabitId, activeHabits]
  );

  const detailQuantStats = useMemo(() => {
    if (!detailHabit || detailHabit.type !== 'quantitative') {
      return null;
    }
    return calculateQuantitativeStats(detailHabit, state.habit_logs, range, today);
  }, [detailHabit, state.habit_logs, range, today]);

  const detailBaseStats = detailHabit ? habitStatsById.get(detailHabit.id) : undefined;
  const wideHeatmap = preset === 'year' || preset === 'quarter';

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Заголовок + 6 периодов в одной строке на десктопе */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div className="hidden lg:block">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
            Статистика
          </h1>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {formatShortDateRu(range.from)} — {formatShortDateRu(range.to)}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3 shadow-sm lg:min-w-[460px]">
          <PeriodSelector
            preset={preset}
            onPresetChange={setPreset}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={setCustomFrom}
            onCustomToChange={setCustomTo}
            testIdPrefix="stats-period"
          />
          <p className="lg:hidden text-[11px] text-slate-500 dark:text-zinc-400 text-right mt-2">
            {formatShortDateRu(range.from)} — {formatShortDateRu(range.to)}
          </p>
        </div>
      </div>

      {/* KPI-карточки: 4 в ряд на lg */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 lg:gap-4">
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3.5 lg:p-4 shadow-sm">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Продуктивность
          </div>
          <div
            className="text-2xl lg:text-3xl font-bold text-slate-900 dark:text-zinc-100 mt-1"
            data-testid="stats-kpi-productivity"
          >
            {formatPercent(overallStats.productivity)}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3.5 lg:p-4 shadow-sm">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Выполнено
          </div>
          <div
            className="text-2xl lg:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1"
            data-testid="stats-kpi-completed"
          >
            {overallStats.completed}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3.5 lg:p-4 shadow-sm">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Пропущено
          </div>
          <div
            className="text-2xl lg:text-3xl font-bold text-amber-600 dark:text-amber-400 mt-1"
            data-testid="stats-kpi-skipped"
          >
            {overallStats.skipped}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-3.5 lg:p-4 shadow-sm">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Уважительных
          </div>
          <div
            className="text-2xl lg:text-3xl font-bold text-sky-600 dark:text-sky-400 mt-1"
            data-testid="stats-kpi-excused"
          >
            {overallStats.excused}
          </div>
        </div>
      </div>

      {/* График динамики + Heatmap */}
      <div className="space-y-4 lg:grid lg:grid-cols-12 lg:gap-6 lg:space-y-0">
        <section
          className={`rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-2.5 ${
            wideHeatmap ? 'lg:col-span-12' : 'lg:col-span-7'
          }`}
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Динамика продуктивности
          </h2>
          <ProductivityChart series={dailySeries} isDark={isDark} />
        </section>

        <section
          className={`rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3 ${
            wideHeatmap ? 'lg:col-span-12' : 'lg:col-span-5'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Тепловая карта
            </h2>
            <select
              data-testid="heatmap-habit-select"
              value={heatmapHabitId}
              onChange={(e) => setHeatmapHabitId(e.target.value)}
              className="min-h-[40px] max-w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 px-2.5 py-1.5 text-xs text-slate-800 dark:text-zinc-200"
            >
              <option value="all">Все привычки</option>
              {activeHabits.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title}
                </option>
              ))}
            </select>
          </div>
          <HabitHeatmap series={heatmapSeries} isDark={isDark} />
        </section>
      </div>

      {/* Список привычек с горизонтальными прогресс-барами */}
      <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
          По привычкам
        </h2>
        {activeHabits.length === 0 ? (
          <p className="text-xs text-slate-400 dark:text-zinc-500">Нет активных привычек</p>
        ) : (
          <div className="space-y-2">
            {activeHabits.map((habit) => {
              const stat = habitStatsById.get(habit.id);
              const pct = stat?.productivity ?? null;
              return (
                <button
                  key={habit.id}
                  type="button"
                  data-testid={`stats-habit-row-${habit.title}`}
                  onClick={() => setDetailHabitId(habit.id)}
                  className="touch-target w-full text-left rounded-xl border border-slate-200/90 dark:border-zinc-800 p-3 hover:bg-slate-50 dark:hover:bg-zinc-800/70 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                    <div className="flex items-center gap-2.5 sm:w-56 shrink-0 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: habit.color }}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {habit.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                          {formatScheduleSummary(
                            habit.schedule_type,
                            habit.weekdays,
                            habit.weekly_target
                          )}
                          {habit.archived ? ' · архив' : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden min-w-0">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct !== null ? Math.max(0, Math.min(100, pct)) : 0}%`,
                          backgroundColor: habit.color,
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 sm:w-28 shrink-0">
                      <span className="text-xs text-slate-500 dark:text-zinc-400">
                        {stat?.completed ?? 0}/{stat?.denominator ?? 0}
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-zinc-100 w-14 text-right">
                        {formatPercent(pct)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Детальная карточка привычки */}
      {detailHabit && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 dark:bg-black/70 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          data-testid="habit-detail-modal"
        >
          <div className="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 dark:border-zinc-800 max-h-[90vh] overflow-y-auto safe-bottom">
            <div className="flex items-start justify-between gap-2 px-4 py-3.5 border-b border-slate-100 dark:border-zinc-800">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {detailHabit.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {formatScheduleSummary(
                    detailHabit.schedule_type,
                    detailHabit.weekdays,
                    detailHabit.weekly_target
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailHabitId(null)}
                aria-label="Закрыть"
                className="touch-target flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
              >
                <CloseIcon />
              </button>
            </div>

            <div className="p-4 space-y-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 dark:bg-zinc-800 p-2.5">
                  <div className="text-base font-bold text-slate-900 dark:text-zinc-100">
                    {formatPercent(detailBaseStats?.productivity ?? null)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Успех</div>
                </div>
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-2.5">
                  <div className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                    {detailBaseStats?.completed ?? 0}/{detailBaseStats?.denominator ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Выполнено</div>
                </div>
                <div className="rounded-xl bg-sky-50 dark:bg-sky-950/40 p-2.5">
                  <div className="text-base font-bold text-sky-700 dark:text-sky-400">
                    {detailBaseStats?.excused ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Уважит.</div>
                </div>
              </div>

              {detailQuantStats && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl border border-slate-200 dark:border-zinc-700 p-2.5">
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Сумма за период
                      </div>
                      <div
                        className="text-lg font-bold text-slate-900 dark:text-zinc-100"
                        data-testid="detail-total-value"
                      >
                        {formatNumber(detailQuantStats.totalValue)}
                        {detailHabit.unit ? ` ${detailHabit.unit}` : ''}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-zinc-700 p-2.5">
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Среднее за день
                      </div>
                      <div
                        className="text-lg font-bold text-slate-900 dark:text-zinc-100"
                        data-testid="detail-avg-value"
                      >
                        {formatNumber(detailQuantStats.avgValue)}
                        {detailHabit.unit && detailQuantStats.avgValue !== null
                          ? ` ${detailHabit.unit}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <QuantitativeChart
                    series={detailQuantStats.series}
                    targetValue={detailHabit.target_value}
                    color={detailHabit.color}
                    unit={detailHabit.unit}
                    isDark={isDark}
                  />
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="detail-open-skips-btn"
                  onClick={() => {
                    const id = detailHabit.id;
                    setDetailHabitId(null);
                    onOpenHabitSkips(id);
                  }}
                  className="touch-target flex-1 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-sm font-medium hover:bg-amber-100 dark:hover:bg-amber-950/60"
                >
                  Посмотреть пропуски
                </button>
                <button
                  type="button"
                  onClick={() => setDetailHabitId(null)}
                  className="touch-target px-4 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-sm font-medium"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
