import { getIsoWeekday, parseLocalDateParts, type LocalDate } from '../domain';

const WEEKDAY_SHORT_RU: Record<number, string> = {
  1: 'Пн',
  2: 'Вт',
  3: 'Ср',
  4: 'Чт',
  5: 'Пт',
  6: 'Сб',
  7: 'Вс',
};

const WEEKDAY_FULL_RU: Record<number, string> = {
  1: 'Понедельник',
  2: 'Вторник',
  3: 'Среда',
  4: 'Четверг',
  5: 'Пятница',
  6: 'Суббота',
  7: 'Воскресенье',
};

const MONTH_SHORT_RU: Record<number, string> = {
  1: 'янв',
  2: 'фев',
  3: 'мар',
  4: 'апр',
  5: 'май',
  6: 'июн',
  7: 'июл',
  8: 'авг',
  9: 'сен',
  10: 'окт',
  11: 'ноя',
  12: 'дек',
};

const MONTH_GENITIVE_RU: Record<number, string> = {
  1: 'января',
  2: 'февраля',
  3: 'марта',
  4: 'апреля',
  5: 'мая',
  6: 'июня',
  7: 'июля',
  8: 'августа',
  9: 'сентября',
  10: 'октября',
  11: 'ноября',
  12: 'декабря',
};

export const ISO_WEEKDAYS_RU: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 7, label: 'Вс' },
];

export const HABIT_COLORS: readonly string[] = [
  '#10b981', // emerald
  '#0ea5e9', // sky
  '#6366f1', // indigo
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#f59e0b', // amber
  '#ef4444', // red
  '#14b8a6', // teal
];

export function formatWeekdayShort(dateStr: LocalDate): string {
  return WEEKDAY_SHORT_RU[getIsoWeekday(dateStr)] ?? '';
}

export function formatDayNumber(dateStr: LocalDate): number {
  return parseLocalDateParts(dateStr).day;
}

export function formatShortDateRu(dateStr: LocalDate): string {
  const { day, month } = parseLocalDateParts(dateStr);
  return `${day} ${MONTH_SHORT_RU[month] ?? ''}`;
}

export function formatFullDateRu(dateStr: LocalDate): string {
  const { day, month, year } = parseLocalDateParts(dateStr);
  return `${day} ${MONTH_SHORT_RU[month] ?? ''} ${year}`;
}

export function formatLongWeekdayDateRu(dateStr: LocalDate): string {
  const { day, month } = parseLocalDateParts(dateStr);
  const weekday = WEEKDAY_FULL_RU[getIsoWeekday(dateStr)] ?? '';
  return `${weekday}, ${day} ${MONTH_GENITIVE_RU[month] ?? ''}`;
}

export function formatPercent(value: number | null): string {
  if (value === null || Number.isNaN(value)) {
    return '—';
  }
  const rounded = Math.round(value * 100) / 100;
  return `${rounded}%`;
}

export function formatNumber(value: number | null): string {
  if (value === null || Number.isNaN(value)) {
    return '—';
  }
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

export function formatTimeAgoIso(iso: string | null): string {
  if (!iso) {
    return 'Ещё не было';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mo} в ${hh}:${mm}`;
}

export function formatScheduleSummary(
  scheduleType: 'daily' | 'weekdays' | 'weekly_target',
  weekdays: number[],
  weeklyTarget: number | null
): string {
  if (scheduleType === 'daily') {
    return 'Ежедневно';
  }
  if (scheduleType === 'weekdays') {
    if (weekdays.length === 0) return 'По дням недели';
    const sorted = [...weekdays].sort((a, b) => a - b);
    return sorted.map((d) => WEEKDAY_SHORT_RU[d] ?? String(d)).join(', ');
  }
  return `${weeklyTarget ?? 1}× в нед`;
}
