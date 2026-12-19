import {
  compareLocalDates,
  getDateRangeInclusive,
  getIsoWeekBounds,
  getIsoWeekday,
  getIsoWeeksInRange,
  getRangeLengthDays,
  minLocalDate,
  type DateRange,
} from './dates';
import { isWinningLog } from './merge';
import type { Habit, HabitLog, LocalDate, SkipTag } from './types';

export type SkipStatusFilter = 'all' | 'skipped' | 'excused';

export interface HabitFilterOptions {
  /**
   * Список ID привычек:
   * - undefined / null — все не удалённые привычки;
   * - непустой массив — только указанные привычки;
   * - пустой массив [] — ни одной привычки.
   */
  habitIds?: readonly string[] | null;
}

export interface HabitPeriodStats {
  habitId: string;
  completed: number;     // Числитель (с учётом кэпа для weekly_target)
  denominator: number;   // Эффективный знаменатель
  skipped: number;       // Пропущенные обязательства (denominator - completed)
  excused: number;       // Уважительные дни/заморозки
  rawCompleted: number;  // Фактическое число логов completed (без кэпа weekly_target)
  productivity: number | null; // null = нейтральный период (denominator === 0)
}

export interface QuantitativeSeriesPoint {
  date: LocalDate;
  actualValue: number | null;
  status: HabitLog['status'] | null;
  targetValue: number | null;
}

export interface QuantitativeHabitStats extends HabitPeriodStats {
  targetValue: number | null;
  unit: string | null;
  totalValue: number;        // Сумма actual_value по выполненным дням
  avgValue: number | null;   // Среднее actual_value по выполненным дням (null если нет значений)
  series: QuantitativeSeriesPoint[];
}

export interface OverallPeriodStats {
  completed: number;
  denominator: number;
  skipped: number;
  excused: number;
  productivity: number | null;
  byHabit: HabitPeriodStats[];
}

export interface DailyProductivityPoint {
  date: LocalDate;
  completed: number;
  denominator: number;
  skipped: number;
  excused: number;
  productivity: number | null;
  isFuture: boolean;
}

export interface WeeklyTargetProgress {
  target: number;
  completed: number;
  excused: number;
  remaining: number;
  isClosed: boolean;
  weekStart: LocalDate;
  weekEnd: LocalDate;
  label: string; // Например "1/3"
}

export interface SkipLogFilterOptions extends HabitFilterOptions {
  status?: SkipStatusFilter;
  tagIds?: readonly string[] | null;
}

export interface SkipTagStat {
  tagId: string;
  name: string;
  defaultExcused: boolean;
  count: number;
  sharePercent: number;        // Доля от общего числа отфильтрованных пропусков (0..100)
  shareOfMentionsPercent: number; // Доля от всех упоминаний тегов (0..100)
}

export interface SkipTagAnalytics {
  totalSkips: number;
  skippedCount: number;
  excusedCount: number;
  untaggedCount: number;
  totalTagMentions: number;
  tags: SkipTagStat[];
}

export interface HabitsForDate {
  scheduled: Habit[];
  unscheduled: Habit[];
  weeklyTarget: Array<{ habit: Habit; progress: WeeklyTargetProgress }>;
}

function logKey(habitId: string, date: LocalDate): string {
  return `${habitId}\u0000${date}`;
}

export function getActiveHabits(habits: readonly Habit[]): Habit[] {
  return habits.filter((h) => h.deleted_at === null);
}

export function getActiveSkipTags(tags: readonly SkipTag[]): SkipTag[] {
  return tags.filter((t) => t.deleted_at === null);
}

export function getActiveLogs(logs: readonly HabitLog[]): HabitLog[] {
  return logs.filter((l) => l.deleted_at === null);
}

/**
 * Фильтрует не удалённые привычки по набору ID:
 * null / undefined = все, [] = пусто, [id1, id2] = выбранные.
 */
export function filterHabitsByIds(
  habits: readonly Habit[],
  habitIds?: readonly string[] | null
): Habit[] {
  const active = getActiveHabits(habits);
  if (habitIds === undefined || habitIds === null) {
    return active;
  }
  const allowed = new Set(habitIds);
  return active.filter((h) => allowed.has(h.id));
}

/**
 * Строит индекс активных логов по (habit_id, date).
 * Если во входных данных до мерджа есть дубли, побеждает запись по LWW-правилу.
 */
export function buildActiveLogMap(logs: readonly HabitLog[]): Map<string, HabitLog> {
  const map = new Map<string, HabitLog>();
  for (const log of logs) {
    if (log.deleted_at !== null) {
      continue;
    }
    const key = logKey(log.habit_id, log.date);
    const existing = map.get(key);
    if (!existing || isWinningLog(log, existing)) {
      map.set(key, log);
    }
  }
  return map;
}

export function computeProductivity(completed: number, denominator: number): number | null {
  return denominator > 0 ? (completed / denominator) * 100 : null;
}

/**
 * Проверяет, должна ли привычка отображаться в списке «Сегодня».
 * Удалённые и архивные привычки скрываются.
 */
export function isHabitVisibleOnToday(habit: Habit): boolean {
  return habit.deleted_at === null && !habit.archived;
}

/**
 * Возвращает true, если привычка с расписанием daily/weekdays запланирована на дату.
 * Для weekly_target возвращает false (нет жёсткого обязательства на конкретный день недели).
 */
export function isHabitScheduledOnDate(habit: Habit, date: LocalDate): boolean {
  if (habit.schedule_type === 'daily') {
    return true;
  }
  if (habit.schedule_type === 'weekdays') {
    const weekday = getIsoWeekday(date);
    return habit.weekdays.includes(weekday);
  }
  return false;
}

function getLogsForHabitInRange(
  logMap: Map<string, HabitLog>,
  habitId: string,
  from: LocalDate,
  to: LocalDate
): HabitLog[] {
  const dates = getDateRangeInclusive(from, to);
  const result: HabitLog[] = [];
  for (const d of dates) {
    const log = logMap.get(logKey(habitId, d));
    if (log) {
      result.push(log);
    }
  }
  return result;
}

/**
 * Считает прогресс weekly_target привычки за ISO-неделю (Пн–Вс), содержащую dateInWeek.
 * По умолчанию учитывает логи по всю неделю включительно (или до maxDate, если передана).
 */
export function getWeeklyTargetProgress(
  habit: Habit,
  logs: readonly HabitLog[],
  dateInWeek: LocalDate,
  maxDate?: LocalDate
): WeeklyTargetProgress {
  const logMap = buildActiveLogMap(logs);
  const { start, end } = getIsoWeekBounds(dateInWeek);
  const upperBound = maxDate ? minLocalDate(end, maxDate) : end;
  const target = Math.max(0, habit.weekly_target ?? 0);

  let completed = 0;
  let excused = 0;

  if (compareLocalDates(start, upperBound) <= 0) {
    const weekLogs = getLogsForHabitInRange(logMap, habit.id, start, upperBound);
    for (const log of weekLogs) {
      if (log.status === 'completed') {
        completed += 1;
      } else if (log.status === 'excused') {
        excused += 1;
      }
    }
  }

  return {
    target,
    completed,
    excused,
    remaining: Math.max(0, target - completed),
    isClosed: completed >= target,
    weekStart: start,
    weekEnd: end,
    label: `${completed}/${target}`,
  };
}

/**
 * Группирует активные (не архивные, не удалённые) привычки для экрана «Сегодня» / выбранной даты.
 */
export function getHabitsForDate(
  habits: readonly Habit[],
  logs: readonly HabitLog[],
  date: LocalDate
): HabitsForDate {
  const visible = habits.filter(isHabitVisibleOnToday);
  const scheduled: Habit[] = [];
  const unscheduled: Habit[] = [];
  const weeklyTarget: Array<{ habit: Habit; progress: WeeklyTargetProgress }> = [];

  for (const habit of visible) {
    if (habit.schedule_type === 'weekly_target') {
      scheduled.push(habit);
      weeklyTarget.push({
        habit,
        progress: getWeeklyTargetProgress(habit, logs, date),
      });
    } else if (isHabitScheduledOnDate(habit, date)) {
      scheduled.push(habit);
    } else {
      unscheduled.push(habit);
    }
  }

  return { scheduled, unscheduled, weeklyTarget };
}

function calculateHabitStatsWithMap(
  habit: Habit,
  logMap: Map<string, HabitLog>,
  range: DateRange,
  today: LocalDate
): HabitPeriodStats {
  const rangeLength = getRangeLengthDays(range);

  if (habit.deleted_at !== null) {
    return {
      habitId: habit.id,
      completed: 0,
      denominator: 0,
      skipped: 0,
      excused: 0,
      rawCompleted: 0,
      productivity: null,
    };
  }

  let completed = 0;
  let denominator = 0;
  let skipped = 0;
  let excused = 0;
  let rawCompleted = 0;

  if (habit.schedule_type === 'weekly_target') {
    const target = Math.max(0, habit.weekly_target ?? 0);

    if (rangeLength < 7) {
      const days = getDateRangeInclusive(range.from, range.to);
      for (const d of days) {
        if (compareLocalDates(d, today) > 0) {
          continue;
        }
        const log = logMap.get(logKey(habit.id, d));
        if (!log) {
          continue;
        }
        if (log.status === 'completed') {
          completed += 1;
          rawCompleted += 1;
          denominator += 1;
        } else if (log.status === 'excused') {
          excused += 1;
        }
      }
    } else {
      const weeks = getIsoWeeksInRange(range.from, range.to);
      for (const week of weeks) {
        if (compareLocalDates(week.start, today) > 0) {
          continue;
        }
        const weekUpper = minLocalDate(week.end, today);
        const weekLogs = getLogsForHabitInRange(logMap, habit.id, week.start, weekUpper);

        let completedInWeek = 0;
        let excusedInWeek = 0;
        for (const log of weekLogs) {
          if (log.status === 'completed') {
            completedInWeek += 1;
          } else if (log.status === 'excused') {
            excusedInWeek += 1;
          }
        }

        // Для архивной привычки учитываем только недели с явными логами, без надуманных штрафов
        if (habit.archived) {
          if (weekLogs.length === 0) {
            continue;
          }
          const cappedDenom = Math.max(0, target - excusedInWeek);
          const done = Math.min(completedInWeek, cappedDenom);
          completed += done;
          denominator += done;
          rawCompleted += completedInWeek;
          excused += excusedInWeek;
          continue;
        }

        // Неделя целиком старше created_at_date и без явных логов игнорируется
        if (
          compareLocalDates(week.end, habit.created_at_date) < 0 &&
          weekLogs.length === 0
        ) {
          continue;
        }

        rawCompleted += completedInWeek;
        excused += excusedInWeek;

        if (compareLocalDates(week.end, today) < 0) {
          // Завершённая неделя (weekEnd < today)
          const weekDenom = Math.max(0, target - excusedInWeek);
          const weekNum = Math.min(completedInWeek, weekDenom);
          denominator += weekDenom;
          completed += weekNum;
          skipped += weekDenom - weekNum;
        } else {
          // Текущая незавершённая неделя (weekStart <= today <= weekEnd)
          const done = Math.min(completedInWeek, target);
          denominator += done;
          completed += done;
        }
      }
    }
  } else {
    // daily и weekdays
    const days = getDateRangeInclusive(range.from, range.to);
    for (const d of days) {
      if (compareLocalDates(d, today) > 0) {
        continue;
      }

      const log = logMap.get(logKey(habit.id, d));

      // Схема Habit не хранит archived_at: для архивных привычек учитываем дни с явными логами,
      // чтобы не начислять ложные пропуски после архивации или редактирования метаданных.
      if (habit.archived) {
        if (!log) {
          continue;
        }
      } else if (compareLocalDates(d, habit.created_at_date) < 0 && !log) {
        continue;
      }

      const scheduled = isHabitScheduledOnDate(habit, d);
      if (scheduled) {
        if (log?.status === 'excused') {
          excused += 1;
        } else if (log?.status === 'completed') {
          completed += 1;
          rawCompleted += 1;
          denominator += 1;
        } else {
          // skipped или отсутствие лога в запланированный день
          denominator += 1;
          skipped += 1;
        }
      } else if (log) {
        if (log.status === 'completed') {
          // Выполнение вне графика: +1/+1 (не позволяет превысить 100%)
          completed += 1;
          rawCompleted += 1;
          denominator += 1;
        } else if (log.status === 'excused') {
          excused += 1;
        }
      }
    }
  }

  return {
    habitId: habit.id,
    completed,
    denominator,
    skipped,
    excused,
    rawCompleted,
    productivity: computeProductivity(completed, denominator),
  };
}

/**
 * Расчёт статистики одной привычки за диапазон [from, to] относительно today.
 */
export function calculateHabitStats(
  habit: Habit,
  logs: readonly HabitLog[],
  range: DateRange,
  today: LocalDate
): HabitPeriodStats {
  const logMap = buildActiveLogMap(logs);
  return calculateHabitStatsWithMap(habit, logMap, range, today);
}

/**
 * Детальная статистика количественной привычки:
 * - базовая продуктивность считается строго по status === 'completed';
 * - дополнительно totalValue (сумма actual_value) и avgValue (среднее по выполненным дням);
 * - хронологический ряд series для SVG-графика.
 */
export function calculateQuantitativeStats(
  habit: Habit,
  logs: readonly HabitLog[],
  range: DateRange,
  today: LocalDate
): QuantitativeHabitStats {
  const logMap = buildActiveLogMap(logs);
  const base = calculateHabitStatsWithMap(habit, logMap, range, today);
  const days = getDateRangeInclusive(range.from, range.to);

  let totalValue = 0;
  let valueCount = 0;
  const series: QuantitativeSeriesPoint[] = [];

  for (const d of days) {
    if (compareLocalDates(d, today) > 0) {
      continue;
    }
    const log = logMap.get(logKey(habit.id, d));
    const isCompleted = log?.status === 'completed';

    if (habit.deleted_at === null && isCompleted && log.actual_value !== null) {
      totalValue += log.actual_value;
      valueCount += 1;
    }

    series.push({
      date: d,
      actualValue: log?.actual_value ?? null,
      status: log?.status ?? null,
      targetValue: habit.target_value,
    });
  }

  return {
    ...base,
    targetValue: habit.target_value,
    unit: habit.unit,
    totalValue,
    avgValue: valueCount > 0 ? totalValue / valueCount : null,
    series,
  };
}

/**
 * Общая продуктивность по всем, одной или нескольким выбранным привычкам.
 */
export function calculateOverallStats(
  habits: readonly Habit[],
  logs: readonly HabitLog[],
  range: DateRange,
  today: LocalDate,
  options: HabitFilterOptions = {}
): OverallPeriodStats {
  getRangeLengthDays(range);
  const selectedHabits = filterHabitsByIds(habits, options.habitIds);
  const logMap = buildActiveLogMap(logs);

  let completed = 0;
  let denominator = 0;
  let skipped = 0;
  let excused = 0;
  const byHabit: HabitPeriodStats[] = [];

  for (const habit of selectedHabits) {
    const stats = calculateHabitStatsWithMap(habit, logMap, range, today);
    byHabit.push(stats);
    completed += stats.completed;
    denominator += stats.denominator;
    skipped += stats.skipped;
    excused += stats.excused;
  }

  return {
    completed,
    denominator,
    skipped,
    excused,
    productivity: computeProductivity(completed, denominator),
    byHabit,
  };
}

/**
 * Ежедневный ряд продуктивности для SVG-графика динамики и Heatmap.
 * Каждый день считается как диапазон длиной 1 день (< 7 для weekly_target).
 */
export function calculateDailyStatsSeries(
  habits: readonly Habit[],
  logs: readonly HabitLog[],
  range: DateRange,
  today: LocalDate,
  options: HabitFilterOptions = {}
): DailyProductivityPoint[] {
  getRangeLengthDays(range);
  const selectedHabits = filterHabitsByIds(habits, options.habitIds);
  const logMap = buildActiveLogMap(logs);
  const days = getDateRangeInclusive(range.from, range.to);
  const series: DailyProductivityPoint[] = [];

  for (const d of days) {
    const isFuture = compareLocalDates(d, today) > 0;
    if (isFuture) {
      series.push({
        date: d,
        completed: 0,
        denominator: 0,
        skipped: 0,
        excused: 0,
        productivity: null,
        isFuture: true,
      });
      continue;
    }

    const dayRange: DateRange = { from: d, to: d };
    let completed = 0;
    let denominator = 0;
    let skipped = 0;
    let excused = 0;

    for (const habit of selectedHabits) {
      const stats = calculateHabitStatsWithMap(habit, logMap, dayRange, today);
      completed += stats.completed;
      denominator += stats.denominator;
      skipped += stats.skipped;
      excused += stats.excused;
    }

    series.push({
      date: d,
      completed,
      denominator,
      skipped,
      excused,
      productivity: computeProductivity(completed, denominator),
      isFuture: false,
    });
  }

  return series;
}

/**
 * Возвращает активные логи пропусков/уважительных причин по фильтрам.
 * Отсортированы от самых свежих дат к старым (без использования ES2023 toSorted).
 */
export function filterSkipLogs(
  habits: readonly Habit[],
  logs: readonly HabitLog[],
  range: DateRange,
  options: SkipLogFilterOptions = {}
): HabitLog[] {
  getRangeLengthDays(range);
  const selectedHabitIds = new Set(filterHabitsByIds(habits, options.habitIds).map((h) => h.id));
  const statusFilter: SkipStatusFilter = options.status ?? 'all';
  const tagFilter =
    options.tagIds !== undefined && options.tagIds !== null
      ? new Set(options.tagIds)
      : null;

  const logMap = buildActiveLogMap(logs);
  const result: HabitLog[] = [];

  for (const log of logMap.values()) {
    if (!selectedHabitIds.has(log.habit_id)) {
      continue;
    }
    if (log.status !== 'skipped' && log.status !== 'excused') {
      continue;
    }
    if (statusFilter !== 'all' && log.status !== statusFilter) {
      continue;
    }
    if (
      compareLocalDates(log.date, range.from) < 0 ||
      compareLocalDates(log.date, range.to) > 0
    ) {
      continue;
    }
    if (tagFilter !== null) {
      const hasMatchingTag = log.skip_tag_ids.some((id) => tagFilter.has(id));
      if (!hasMatchingTag) {
        continue;
      }
    }
    result.push(log);
  }

  result.sort((a, b) => {
    const dateCmp = compareLocalDates(b.date, a.date);
    if (dateCmp !== 0) return dateCmp;
    if (b.updated_at !== a.updated_at) return b.updated_at > a.updated_at ? 1 : -1;
    if (b.id !== a.id) return b.id > a.id ? 1 : -1;
    return 0;
  });

  return result;
}

/**
 * Аналитика пропусков по тегам причин (топ тегов с количеством и долей в %).
 */
export function calculateSkipTagAnalytics(
  habits: readonly Habit[],
  skipTags: readonly SkipTag[],
  logs: readonly HabitLog[],
  range: DateRange,
  options: SkipLogFilterOptions = {}
): SkipTagAnalytics {
  const skipLogs = filterSkipLogs(habits, logs, range, options);
  const activeTags = getActiveSkipTags(skipTags);
  const tagById = new Map<string, SkipTag>();
  for (const tag of activeTags) {
    tagById.set(tag.id, tag);
  }

  let skippedCount = 0;
  let excusedCount = 0;
  let untaggedCount = 0;
  let totalTagMentions = 0;
  const counts = new Map<string, number>();

  for (const log of skipLogs) {
    if (log.status === 'skipped') {
      skippedCount += 1;
    } else if (log.status === 'excused') {
      excusedCount += 1;
    }

    // Дедуплицируем теги внутри одного лога, чтобы один тег не считался дважды на один пропуск
    const uniqueTagIds = new Set<string>();
    for (const tagId of log.skip_tag_ids) {
      if (tagById.has(tagId)) {
        uniqueTagIds.add(tagId);
      }
    }

    if (uniqueTagIds.size === 0) {
      untaggedCount += 1;
      continue;
    }

    for (const tagId of uniqueTagIds) {
      counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
      totalTagMentions += 1;
    }
  }

  const totalSkips = skipLogs.length;
  const tags: SkipTagStat[] = [];
  for (const [tagId, count] of counts.entries()) {
    const tag = tagById.get(tagId)!;
    tags.push({
      tagId,
      name: tag.name,
      defaultExcused: tag.default_excused,
      count,
      sharePercent: totalSkips > 0 ? (count / totalSkips) * 100 : 0,
      shareOfMentionsPercent: totalTagMentions > 0 ? (count / totalTagMentions) * 100 : 0,
    });
  }

  tags.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.name.localeCompare(b.name, 'ru');
  });

  return {
    totalSkips,
    skippedCount,
    excusedCount,
    untaggedCount,
    totalTagMentions,
    tags,
  };
}
