import type { ISOTimestamp, LocalDate } from './types';

export type PeriodPreset = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom';

export interface DateRange {
  from: LocalDate;
  to: LocalDate;
}

export interface IsoWeekRange {
  start: LocalDate; // Понедельник (ISO weekday 1)
  end: LocalDate;   // Воскресенье (ISO weekday 7)
}

export interface ResolvePeriodOptions {
  selectedDay?: LocalDate;
  customFrom?: LocalDate;
  customTo?: LocalDate;
}

const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function pad4(value: number): string {
  if (value < 10) return `000${value}`;
  if (value < 100) return `00${value}`;
  if (value < 1000) return `0${value}`;
  return String(value);
}

/**
 * Разбирает строку "YYYY-MM-DD" на календарные числа (year, month 1..12, day 1..31).
 * Бросает ошибку при невалидном формате или несуществующей дате (например, 2026-02-30).
 */
export function parseLocalDateParts(dateStr: LocalDate): {
  year: number;
  month: number;
  day: number;
} {
  const match = LOCAL_DATE_PATTERN.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid LocalDate format: "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`Invalid LocalDate value: "${dateStr}".`);
  }

  // Проверка валидности календарной даты (учитывает високосные годы)
  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day
  ) {
    throw new Error(`Non-existent calendar date: "${dateStr}".`);
  }

  return { year, month, day };
}

export function isValidLocalDate(value: string): value is LocalDate {
  try {
    parseLocalDateParts(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Форматирует локальные поля объекта Date в "YYYY-MM-DD".
 * НЕ использует toISOString(), чтобы исключить сдвиг суток из-за UTC.
 */
export function toLocalDateString(date: Date): LocalDate {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Возвращает текущую дату в локальном часовом поясе устройства ("YYYY-MM-DD").
 */
export function getTodayLocalDate(now: Date = new Date()): LocalDate {
  return toLocalDateString(now);
}

/**
 * Форматирует UTC ISO-8601 строку с миллисекундами (для updated_at / deleted_at).
 */
export function formatIsoTimestamp(date: Date = new Date()): ISOTimestamp {
  return date.toISOString();
}

/**
 * Возвращает локальный объект Date (00:00:00.000 локального времени) для строки "YYYY-MM-DD".
 */
export function parseLocalDate(dateStr: LocalDate): Date {
  const { year, month, day } = parseLocalDateParts(dateStr);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

function toUtcEpochMs(dateStr: LocalDate): number {
  const { year, month, day } = parseLocalDateParts(dateStr);
  return Date.UTC(year, month - 1, day);
}

function fromUtcEpochMs(ms: number): LocalDate {
  const d = new Date(ms);
  return `${pad4(d.getUTCFullYear())}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/**
 * Сдвигает календарную дату на заданное целое число дней.
 * Арифметика выполняется по календарным дням без влияния DST (летнее/зимнее время).
 */
export function addDays(dateStr: LocalDate, days: number): LocalDate {
  if (!Number.isInteger(days)) {
    throw new Error(`days must be an integer, received ${days}`);
  }
  const baseMs = toUtcEpochMs(dateStr);
  return fromUtcEpochMs(baseMs + days * MS_PER_DAY);
}

/**
 * Разница в календарных днях: to - from.
 * Например, diffDays('2026-12-01', '2026-12-07') === 6.
 */
export function diffDays(from: LocalDate, to: LocalDate): number {
  return Math.round((toUtcEpochMs(to) - toUtcEpochMs(from)) / MS_PER_DAY);
}

/**
 * Возвращает длину диапазона [from, to] включительно в календарных днях.
 */
export function getRangeLengthDays(range: DateRange): number {
  if (compareLocalDates(range.from, range.to) > 0) {
    throw new Error(`Invalid DateRange: from "${range.from}" is after to "${range.to}".`);
  }
  return diffDays(range.from, range.to) + 1;
}

/**
 * Сравнивает две строки LocalDate: < 0 если a < b, 0 если равны, > 0 если a > b.
 */
export function compareLocalDates(a: LocalDate, b: LocalDate): number {
  parseLocalDateParts(a);
  parseLocalDateParts(b);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Возвращает массив всех дат диапазона [from, to] включительно в хронологическом порядке.
 */
export function getDateRangeInclusive(from: LocalDate, to: LocalDate): LocalDate[] {
  if (compareLocalDates(from, to) > 0) {
    return [];
  }
  const count = diffDays(from, to) + 1;
  const startMs = toUtcEpochMs(from);
  const result: LocalDate[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(fromUtcEpochMs(startMs + i * MS_PER_DAY));
  }
  return result;
}

/**
 * Возвращает ISO день недели: 1 = Пн, 2 = Вт, ..., 7 = Вс.
 */
export function getIsoWeekday(dateStr: LocalDate): number {
  const ms = toUtcEpochMs(dateStr);
  const utcDay = new Date(ms).getUTCDay(); // 0 = Вс, 1 = Пн, ..., 6 = Сб
  return utcDay === 0 ? 7 : utcDay;
}

/**
 * Возвращает границы ISO-недели (Пн–Вс), содержащей заданную дату.
 */
export function getIsoWeekBounds(dateStr: LocalDate): IsoWeekRange {
  const weekday = getIsoWeekday(dateStr);
  const start = addDays(dateStr, -(weekday - 1));
  const end = addDays(start, 6);
  return { start, end };
}

/**
 * Возвращает все ISO-недели (Пн–Вс), пересекающиеся с диапазоном [from, to],
 * в хронологическом порядке без дубликатов.
 */
export function getIsoWeeksInRange(from: LocalDate, to: LocalDate): IsoWeekRange[] {
  if (compareLocalDates(from, to) > 0) {
    return [];
  }
  const firstWeek = getIsoWeekBounds(from);
  const lastWeek = getIsoWeekBounds(to);
  const weeks: IsoWeekRange[] = [];

  let cursor = firstWeek.start;
  while (compareLocalDates(cursor, lastWeek.start) <= 0) {
    weeks.push({
      start: cursor,
      end: addDays(cursor, 6),
    });
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

/**
 * Разрешает один из 6 пресетов периода (SPEC раздел 4.4) в диапазон [from, to].
 */
export function resolvePeriodRange(
  preset: PeriodPreset,
  today: LocalDate,
  options: ResolvePeriodOptions = {}
): DateRange {
  parseLocalDateParts(today);

  switch (preset) {
    case 'day': {
      const targetDay = options.selectedDay ?? today;
      parseLocalDateParts(targetDay);
      return { from: targetDay, to: targetDay };
    }
    case 'week':
      return { from: addDays(today, -6), to: today };
    case 'month':
      return { from: addDays(today, -29), to: today };
    case 'quarter':
      return { from: addDays(today, -89), to: today };
    case 'year':
      return { from: addDays(today, -364), to: today };
    case 'custom': {
      if (!options.customFrom || !options.customTo) {
        throw new Error('Custom period requires both customFrom and customTo.');
      }
      if (compareLocalDates(options.customFrom, options.customTo) > 0) {
        throw new Error(
          `Custom period invalid: from "${options.customFrom}" must be <= to "${options.customTo}".`
        );
      }
      return { from: options.customFrom, to: options.customTo };
    }
    default: {
      const _exhaustive: never = preset;
      throw new Error(`Unsupported period preset: ${String(_exhaustive)}`);
    }
  }
}

export function maxLocalDate(a: LocalDate, b: LocalDate): LocalDate {
  return compareLocalDates(a, b) >= 0 ? a : b;
}

export function minLocalDate(a: LocalDate, b: LocalDate): LocalDate {
  return compareLocalDates(a, b) <= 0 ? a : b;
}
