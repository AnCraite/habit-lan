import { describe, expect, it } from 'vitest';
import {
  addDays,
  compareLocalDates,
  diffDays,
  formatIsoTimestamp,
  getDateRangeInclusive,
  getIsoWeekBounds,
  getIsoWeekday,
  getIsoWeeksInRange,
  getRangeLengthDays,
  getTodayLocalDate,
  isValidLocalDate,
  maxLocalDate,
  minLocalDate,
  parseLocalDate,
  resolvePeriodRange,
  toLocalDateString,
} from './dates';

describe('dates — local YYYY-MM-DD utilities', () => {
  it('formats local Date without UTC shift near midnight', () => {
    const earlyMorning = new Date(2026, 11, 19, 0, 5, 0, 0);
    const lateNight = new Date(2026, 11, 19, 23, 59, 59, 999);

    expect(toLocalDateString(earlyMorning)).toBe('2026-12-19');
    expect(toLocalDateString(lateNight)).toBe('2026-12-19');
    expect(getTodayLocalDate(earlyMorning)).toBe('2026-12-19');
  });

  it('uses local calendar fields even when UTC ISO string is a different day', () => {
    // Fake Date-like scenario where local getFullYear/getMonth/getDate differ from toISOString()
    const tzDate = new Date(2026, 11, 19, 1, 0, 0, 0);
    // Verify toLocalDateString always matches local getters, never UTC slice
    const expected = [
      String(tzDate.getFullYear()).padStart(4, '0'),
      String(tzDate.getMonth() + 1).padStart(2, '0'),
      String(tzDate.getDate()).padStart(2, '0'),
    ].join('-');
    expect(toLocalDateString(tzDate)).toBe(expected);
  });

  it('validates real and leap-year dates strictly', () => {
    expect(isValidLocalDate('2024-02-29')).toBe(true);
    expect(isValidLocalDate('2026-12-19')).toBe(true);
    expect(isValidLocalDate('2026-02-29')).toBe(false);
    expect(isValidLocalDate('2026-02-30')).toBe(false);
    expect(isValidLocalDate('2026-13-01')).toBe(false);
    expect(isValidLocalDate('2026-00-10')).toBe(false);
    expect(isValidLocalDate('2026-1-1')).toBe(false);
    expect(isValidLocalDate('not-a-date')).toBe(false);
  });

  it('parses LocalDate to local midnight Date object', () => {
    const parsed = parseLocalDate('2026-12-19');
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(11);
    expect(parsed.getDate()).toBe(19);
    expect(parsed.getHours()).toBe(0);
    expect(parsed.getMinutes()).toBe(0);
    expect(toLocalDateString(parsed)).toBe('2026-12-19');
  });

  it('handles leap years, year rollover, and DST transition dates in addDays/diffDays', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');

    // Spring-forward / fall-back weeks (must always be exact calendar day count)
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2);
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2);
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(diffDays('2026-10-24', '2026-10-26')).toBe(2);
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(diffDays('2026-12-01', '2026-12-01')).toBe(0);
    expect(diffDays('2026-12-07', '2026-12-01')).toBe(-6);
  });

  it('rejects non-integer days and invalid ranges', () => {
    expect(() => addDays('2026-12-19', 1.5)).toThrow();
    expect(() => getRangeLengthDays({ from: '2026-12-20', to: '2026-12-19' })).toThrow();
  });

  it('computes ISO weekdays (1=Mon .. 7=Sun) and week bounds across year boundary', () => {
    // 2026-12-14 is Monday, 2026-12-20 is Sunday
    expect(getIsoWeekday('2026-12-14')).toBe(1);
    expect(getIsoWeekday('2026-12-15')).toBe(2);
    expect(getIsoWeekday('2026-12-16')).toBe(3);
    expect(getIsoWeekday('2026-12-17')).toBe(4);
    expect(getIsoWeekday('2026-12-18')).toBe(5);
    expect(getIsoWeekday('2026-12-19')).toBe(6);
    expect(getIsoWeekday('2026-12-20')).toBe(7);

    expect(getIsoWeekBounds('2026-12-19')).toEqual({
      start: '2026-12-14',
      end: '2026-12-20',
    });
    expect(getIsoWeekBounds('2026-12-14')).toEqual({
      start: '2026-12-14',
      end: '2026-12-20',
    });
    expect(getIsoWeekBounds('2026-12-20')).toEqual({
      start: '2026-12-14',
      end: '2026-12-20',
    });

    // Cross-year ISO week: 2026-12-28 (Mon) .. 2027-01-03 (Sun)
    expect(getIsoWeekBounds('2026-12-31')).toEqual({
      start: '2026-12-28',
      end: '2027-01-03',
    });
    expect(getIsoWeekBounds('2027-01-01')).toEqual({
      start: '2026-12-28',
      end: '2027-01-03',
    });
  });

  it('lists ISO weeks overlapping a range without duplicates', () => {
    expect(getIsoWeeksInRange('2026-12-10', '2026-12-16')).toEqual([
      { start: '2026-12-07', end: '2026-12-13' },
      { start: '2026-12-14', end: '2026-12-20' },
    ]);
    expect(getIsoWeeksInRange('2026-12-30', '2027-01-02')).toEqual([
      { start: '2026-12-28', end: '2027-01-03' },
    ]);
    expect(getIsoWeeksInRange('2026-12-20', '2026-12-10')).toEqual([]);
  });

  it('resolves all 6 period presets accurately per SPEC 4.4', () => {
    const today = '2026-12-19';

    expect(resolvePeriodRange('day', today)).toEqual({ from: today, to: today });
    expect(resolvePeriodRange('day', today, { selectedDay: '2026-12-01' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-01',
    });

    const week = resolvePeriodRange('week', today);
    expect(week).toEqual({ from: '2026-12-13', to: '2026-12-19' });
    expect(getRangeLengthDays(week)).toBe(7);

    const month = resolvePeriodRange('month', today);
    expect(month).toEqual({ from: '2026-11-20', to: '2026-12-19' });
    expect(getRangeLengthDays(month)).toBe(30);

    const quarter = resolvePeriodRange('quarter', today);
    expect(quarter).toEqual({ from: '2026-09-21', to: '2026-12-19' });
    expect(getRangeLengthDays(quarter)).toBe(90);

    const year = resolvePeriodRange('year', today);
    expect(year).toEqual({ from: '2025-12-20', to: '2026-12-19' });
    expect(getRangeLengthDays(year)).toBe(365);

    expect(
      resolvePeriodRange('custom', today, {
        customFrom: '2026-10-01',
        customTo: '2026-10-15',
      })
    ).toEqual({ from: '2026-10-01', to: '2026-10-15' });

    expect(() =>
      resolvePeriodRange('custom', today, {
        customFrom: '2026-10-20',
        customTo: '2026-10-15',
      })
    ).toThrow();
    expect(() => resolvePeriodRange('custom', today)).toThrow();
  });

  it('builds inclusive date ranges and compares/clamps local dates', () => {
    expect(getDateRangeInclusive('2026-12-18', '2026-12-20')).toEqual([
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(getDateRangeInclusive('2026-12-20', '2026-12-18')).toEqual([]);
    expect(compareLocalDates('2026-12-18', '2026-12-19')).toBe(-1);
    expect(compareLocalDates('2026-12-19', '2026-12-19')).toBe(0);
    expect(compareLocalDates('2026-12-20', '2026-12-19')).toBe(1);
    expect(maxLocalDate('2026-12-18', '2026-12-19')).toBe('2026-12-19');
    expect(minLocalDate('2026-12-18', '2026-12-19')).toBe('2026-12-18');
  });

  it('formats UTC ISO-8601 timestamps with milliseconds', () => {
    const sample = new Date('2026-12-19T08:15:30.123Z');
    expect(formatIsoTimestamp(sample)).toBe('2026-12-19T08:15:30.123Z');
  });
});
