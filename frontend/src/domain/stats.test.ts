import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SKIP_TAGS,
  calculateDailyStatsSeries,
  calculateHabitStats,
  calculateOverallStats,
  calculateQuantitativeStats,
  calculateSkipTagAnalytics,
  createDefaultSkipTags,
  createEmptyDatabaseState,
  filterSkipLogs,
  getHabitsForDate,
  getWeeklyTargetProgress,
  isHabitVisibleOnToday,
  type Habit,
  type HabitLog,
  type SkipTag,
} from './index';

function makeHabit(overrides: Partial<Habit> & { id: string }): Habit {
  return {
    title: overrides.id,
    color: '#22c55e',
    type: 'binary',
    target_value: null,
    unit: null,
    schedule_type: 'daily',
    weekdays: [],
    weekly_target: null,
    reminder_enabled: false,
    reminder_time: null,
    archived: false,
    created_at: '2026-12-01T08:00:00.000Z',
    created_at_date: '2026-12-01',
    updated_at: '2026-12-01T08:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

function makeLog(
  overrides: Partial<HabitLog> & {
    id: string;
    habit_id: string;
    date: string;
    status: HabitLog['status'];
  }
): HabitLog {
  return {
    actual_value: null,
    skip_tag_ids: [],
    comment: null,
    updated_at: '2026-12-19T08:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

describe('default skip tags and empty database state', () => {
  it('defines deterministic default skip tags matching SPEC section 3', () => {
    expect(DEFAULT_SKIP_TAGS).toEqual([
      { id: 'tag-sleep', name: 'Недосып', default_excused: false },
      { id: 'tag-sick', name: 'Болезнь', default_excused: true },
      { id: 'tag-overload', name: 'Завал', default_excused: false },
      { id: 'tag-laziness', name: 'Лень', default_excused: false },
      { id: 'tag-travel', name: 'Дорога', default_excused: false },
    ]);

    const tags = createDefaultSkipTags();
    expect(tags).toHaveLength(5);
    expect(tags.every((t) => t.deleted_at === null)).toBe(true);

    const db = createEmptyDatabaseState('http://192.168.1.50:8765');
    expect(db.schema_version).toBe(1);
    expect(db.habits).toEqual([]);
    expect(db.habit_logs).toEqual([]);
    expect(db.skip_tags).toHaveLength(5);
    expect(db.settings).toEqual({
      server_url: 'http://192.168.1.50:8765',
      last_sync_at: null,
    });
  });
});

describe('SPEC 4.3 reference cases (cases 1–8)', () => {
  it('Case 1: Day with 4 daily habits (2 completed, 1 skipped, 1 excused)', () => {
    const today = '2026-12-19';
    const habits = [
      makeHabit({ id: 'h1' }),
      makeHabit({ id: 'h2' }),
      makeHabit({ id: 'h3' }),
      makeHabit({ id: 'h4' }),
    ];
    const logs = [
      makeLog({ id: 'l1', habit_id: 'h1', date: today, status: 'completed' }),
      makeLog({ id: 'l2', habit_id: 'h2', date: today, status: 'completed' }),
      makeLog({ id: 'l3', habit_id: 'h3', date: today, status: 'skipped' }),
      makeLog({ id: 'l4', habit_id: 'h4', date: today, status: 'excused' }),
    ];

    const res = calculateOverallStats(habits, logs, { from: today, to: today }, today);
    expect(res.completed).toBe(2);
    expect(res.denominator).toBe(3);
    expect(res.skipped).toBe(1);
    expect(res.excused).toBe(1);
    expect(res.productivity).toBeCloseTo(66.67, 2);
  });

  it('Case 2: Day with 3 daily habits, all excused -> neutral day (null)', () => {
    const today = '2026-12-19';
    const habits = [
      makeHabit({ id: 'h1' }),
      makeHabit({ id: 'h2' }),
      makeHabit({ id: 'h3' }),
    ];
    const logs = [
      makeLog({ id: 'l1', habit_id: 'h1', date: today, status: 'excused' }),
      makeLog({ id: 'l2', habit_id: 'h2', date: today, status: 'excused' }),
      makeLog({ id: 'l3', habit_id: 'h3', date: today, status: 'excused' }),
    ];

    const res = calculateOverallStats(habits, logs, { from: today, to: today }, today);
    expect(res.completed).toBe(0);
    expect(res.denominator).toBe(0);
    expect(res.excused).toBe(3);
    expect(res.productivity).toBeNull();
  });

  it('Case 3: Quantitative habit (target 20 min) over 3 days: 20, 15 (completed), 1 skip', () => {
    const habit = makeHabit({
      id: 'meditation',
      title: 'Медитация',
      type: 'quantitative',
      target_value: 20,
      unit: 'мин',
      created_at_date: '2026-12-17',
    });
    const logs = [
      makeLog({
        id: 'l1',
        habit_id: 'meditation',
        date: '2026-12-17',
        status: 'completed',
        actual_value: 20,
      }),
      makeLog({
        id: 'l2',
        habit_id: 'meditation',
        date: '2026-12-18',
        status: 'completed',
        actual_value: 15,
      }),
      makeLog({
        id: 'l3',
        habit_id: 'meditation',
        date: '2026-12-19',
        status: 'skipped',
      }),
    ];

    const res = calculateQuantitativeStats(
      habit,
      logs,
      { from: '2026-12-17', to: '2026-12-19' },
      '2026-12-19'
    );
    expect(res.completed).toBe(2);
    expect(res.denominator).toBe(3);
    expect(res.productivity).toBeCloseTo(66.67, 2);
    expect(res.totalValue).toBe(35);
    expect(res.avgValue).toBe(17.5);
    expect(res.series).toHaveLength(3);
  });

  it('Case 4: weekdays [1,3,5] over full week: done Mon & Wed, skipped Fri', () => {
    // 2026-12-07 (Mon) .. 2026-12-13 (Sun)
    const habit = makeHabit({
      id: 'run',
      schedule_type: 'weekdays',
      weekdays: [1, 3, 5],
      created_at_date: '2026-12-07',
    });
    const logs = [
      makeLog({ id: 'l1', habit_id: 'run', date: '2026-12-07', status: 'completed' }), // Mon
      makeLog({ id: 'l2', habit_id: 'run', date: '2026-12-09', status: 'completed' }), // Wed
      makeLog({ id: 'l3', habit_id: 'run', date: '2026-12-11', status: 'skipped' }),   // Fri
    ];

    const res = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-07', to: '2026-12-13' },
      '2026-12-19'
    );
    expect(res.completed).toBe(2);
    expect(res.denominator).toBe(3);
    expect(res.skipped).toBe(1);
    expect(res.productivity).toBeCloseTo(66.67, 2);
  });

  it('Case 5: weekly_target = 3, completed past week, 2 completed, 1 excused -> 100%', () => {
    // Past week: 2026-12-07 (Mon) .. 2026-12-13 (Sun), today: 2026-12-19
    const habit = makeHabit({
      id: 'gym',
      schedule_type: 'weekly_target',
      weekly_target: 3,
      created_at_date: '2026-12-01',
    });
    const logs = [
      makeLog({ id: 'l1', habit_id: 'gym', date: '2026-12-07', status: 'completed' }),
      makeLog({ id: 'l2', habit_id: 'gym', date: '2026-12-09', status: 'completed' }),
      makeLog({ id: 'l3', habit_id: 'gym', date: '2026-12-11', status: 'excused' }),
    ];

    const res = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-07', to: '2026-12-13' },
      '2026-12-19'
    );
    expect(res.denominator).toBe(2);
    expect(res.completed).toBe(2);
    expect(res.excused).toBe(1);
    expect(res.skipped).toBe(0);
    expect(res.productivity).toBe(100);
  });

  it('Case 6: weekly_target = 3, completed past week, 4 completed, 0 excused -> capped at 100%', () => {
    const habit = makeHabit({
      id: 'gym',
      schedule_type: 'weekly_target',
      weekly_target: 3,
      created_at_date: '2026-12-01',
    });
    const logs = [
      makeLog({ id: 'l1', habit_id: 'gym', date: '2026-12-07', status: 'completed' }),
      makeLog({ id: 'l2', habit_id: 'gym', date: '2026-12-08', status: 'completed' }),
      makeLog({ id: 'l3', habit_id: 'gym', date: '2026-12-10', status: 'completed' }),
      makeLog({ id: 'l4', habit_id: 'gym', date: '2026-12-12', status: 'completed' }),
    ];

    const res = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-07', to: '2026-12-13' },
      '2026-12-19'
    );
    expect(res.denominator).toBe(3);
    expect(res.completed).toBe(3);
    expect(res.rawCompleted).toBe(4);
    expect(res.productivity).toBe(100);
  });

  it('Case 7: weekly_target = 3, current incomplete week (Tuesday), 0 completed -> null', () => {
    // 2026-12-14 (Mon) .. 2026-12-20 (Sun), today is Tuesday 2026-12-15
    const habit = makeHabit({
      id: 'gym',
      schedule_type: 'weekly_target',
      weekly_target: 3,
      created_at_date: '2026-12-14',
    });

    const res = calculateHabitStats(
      habit,
      [],
      { from: '2026-12-14', to: '2026-12-20' },
      '2026-12-15'
    );
    expect(res.denominator).toBe(0);
    expect(res.completed).toBe(0);
    expect(res.skipped).toBe(0);
    expect(res.productivity).toBeNull();
  });

  it('Case 8: weekly_target = 3, current incomplete week (Wednesday), 1 completed -> 100%, 1/3', () => {
    // 2026-12-14 (Mon) .. 2026-12-20 (Sun), today is Wednesday 2026-12-16
    const habit = makeHabit({
      id: 'gym',
      schedule_type: 'weekly_target',
      weekly_target: 3,
      created_at_date: '2026-12-14',
    });
    const logs = [
      makeLog({ id: 'l1', habit_id: 'gym', date: '2026-12-15', status: 'completed' }),
    ];

    const res = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-14', to: '2026-12-20' },
      '2026-12-16'
    );
    expect(res.denominator).toBe(1);
    expect(res.completed).toBe(1);
    expect(res.skipped).toBe(0);
    expect(res.productivity).toBe(100);

    const progress = getWeeklyTargetProgress(habit, logs, '2026-12-16');
    expect(progress.completed).toBe(1);
    expect(progress.target).toBe(3);
    expect(progress.label).toBe('1/3');
    expect(progress.isClosed).toBe(false);
    expect(progress.remaining).toBe(2);
  });
});

describe('edge cases: archived, deleted, created_at_date, extra credit, weekly_target', () => {
  it('ignores deleted habits and handles archived habits without fabricating misses', () => {
    const deleted = makeHabit({
      id: 'deleted',
      deleted_at: '2026-12-10T10:00:00.000Z',
    });
    const archived = makeHabit({
      id: 'archived',
      archived: true,
      created_at_date: '2026-12-01',
    });
    const logs = [
      makeLog({ id: 'ld', habit_id: 'deleted', date: '2026-12-05', status: 'completed' }),
      makeLog({ id: 'la1', habit_id: 'archived', date: '2026-12-05', status: 'completed' }),
      makeLog({ id: 'la2', habit_id: 'archived', date: '2026-12-06', status: 'skipped' }),
    ];

    expect(isHabitVisibleOnToday(deleted)).toBe(false);
    expect(isHabitVisibleOnToday(archived)).toBe(false);

    const deletedStats = calculateHabitStats(
      deleted,
      logs,
      { from: '2026-12-01', to: '2026-12-19' },
      '2026-12-19'
    );
    expect(deletedStats.denominator).toBe(0);
    expect(deletedStats.productivity).toBeNull();

    const archivedStats = calculateHabitStats(
      archived,
      logs,
      { from: '2026-12-01', to: '2026-12-19' },
      '2026-12-19'
    );
    expect(archivedStats.completed).toBe(1);
    expect(archivedStats.denominator).toBe(2);
    expect(archivedStats.productivity).toBe(50);

    const overall = calculateOverallStats(
      [deleted, archived],
      logs,
      { from: '2026-12-01', to: '2026-12-19' },
      '2026-12-19'
    );
    expect(overall.byHabit).toHaveLength(1);
    expect(overall.completed).toBe(1);
    expect(overall.denominator).toBe(2);
  });

  it('respects created_at_date lower bound but includes explicit logs earlier than created_at_date', () => {
    const habit = makeHabit({ id: 'h1', created_at_date: '2026-12-18' });
    const logs = [
      // Backfilled explicit log before created_at_date
      makeLog({ id: 'l0', habit_id: 'h1', date: '2026-12-15', status: 'completed' }),
      // 2026-12-16 and 2026-12-17 have no logs and are before created_at_date -> ignored
      makeLog({ id: 'l1', habit_id: 'h1', date: '2026-12-18', status: 'completed' }),
      // 2026-12-19 missing -> counted as skipped
    ];

    const res = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-14', to: '2026-12-19' },
      '2026-12-19'
    );
    expect(res.completed).toBe(2);
    expect(res.denominator).toBe(3);
    expect(res.skipped).toBe(1);
  });

  it('awards +1/+1 for weekdays habit completed off-schedule and does not penalize unscheduled skips', () => {
    // 2026-12-07 (Mon) .. 2026-12-13 (Sun)
    const habit = makeHabit({
      id: 'w',
      schedule_type: 'weekdays',
      weekdays: [1, 3, 5],
      created_at_date: '2026-12-07',
    });
    const logs = [
      makeLog({ id: 'l1', habit_id: 'w', date: '2026-12-07', status: 'completed' }), // Mon (sched)
      makeLog({ id: 'l2', habit_id: 'w', date: '2026-12-08', status: 'completed' }), // Tue (extra!)
      makeLog({ id: 'l3', habit_id: 'w', date: '2026-12-09', status: 'completed' }), // Wed (sched)
      makeLog({ id: 'l4', habit_id: 'w', date: '2026-12-10', status: 'skipped' }),   // Thu (unsched)
      makeLog({ id: 'l5', habit_id: 'w', date: '2026-12-11', status: 'skipped' }),   // Fri (sched)
    ];

    const res = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-07', to: '2026-12-13' },
      '2026-12-19'
    );
    // Mon(+1/+1), Tue(+1/+1), Wed(+1/+1), Fri(+0/+1) => 3/4 = 75%
    expect(res.completed).toBe(3);
    expect(res.denominator).toBe(4);
    expect(res.productivity).toBe(75);
  });

  it('handles weekly_target on < 7 day ranges, full-week overlap, and excused >= target', () => {
    const habit = makeHabit({
      id: 'wt',
      schedule_type: 'weekly_target',
      weekly_target: 2,
      created_at_date: '2026-12-01',
    });
    const logs = [
      // Past week 2026-12-07..2026-12-13: 2 completed before range Thu..Sun
      makeLog({ id: 'l1', habit_id: 'wt', date: '2026-12-07', status: 'completed' }),
      makeLog({ id: 'l2', habit_id: 'wt', date: '2026-12-08', status: 'completed' }),
      // Current week 2026-12-14..2026-12-20: 1 completed
      makeLog({ id: 'l3', habit_id: 'wt', date: '2026-12-15', status: 'completed' }),
    ];

    // Single day with no log -> neutral (does not add weekly quota)
    const dayEmpty = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-16', to: '2026-12-16' },
      '2026-12-16'
    );
    expect(dayEmpty.denominator).toBe(0);
    expect(dayEmpty.productivity).toBeNull();

    // Single day with completion -> +1/+1
    const dayDone = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-15', to: '2026-12-15' },
      '2026-12-16'
    );
    expect(dayDone.completed).toBe(1);
    expect(dayDone.denominator).toBe(1);
    expect(dayDone.productivity).toBe(100);

    // 7-day range overlapping both weeks: 2026-12-10 (Thu) .. 2026-12-16 (Wed)
    const sevenDays = calculateHabitStats(
      habit,
      logs,
      { from: '2026-12-10', to: '2026-12-16' },
      '2026-12-16'
    );
    // Past week: 2/2 (logs on Mon/Tue of that ISO week), current week: 1/1 => 3/3 = 100%
    expect(sevenDays.completed).toBe(3);
    expect(sevenDays.denominator).toBe(3);
    expect(sevenDays.productivity).toBe(100);

    // Excused >= target -> denominator clamped to 0, productivity null
    const excusedLogs = [
      makeLog({ id: 'e1', habit_id: 'wt', date: '2026-12-07', status: 'excused' }),
      makeLog({ id: 'e2', habit_id: 'wt', date: '2026-12-08', status: 'excused' }),
      makeLog({ id: 'e3', habit_id: 'wt', date: '2026-12-09', status: 'excused' }),
    ];
    const allExcused = calculateHabitStats(
      habit,
      excusedLogs,
      { from: '2026-12-07', to: '2026-12-13' },
      '2026-12-19'
    );
    expect(allExcused.denominator).toBe(0);
    expect(allExcused.completed).toBe(0);
    expect(allExcused.excused).toBe(3);
    expect(allExcused.productivity).toBeNull();
  });

  it('marks weekly_target closed when completed >= target', () => {
    const habit = makeHabit({
      id: 'wt',
      schedule_type: 'weekly_target',
      weekly_target: 2,
      created_at_date: '2026-12-14',
    });
    const logs = [
      makeLog({ id: 'l1', habit_id: 'wt', date: '2026-12-14', status: 'completed' }),
      makeLog({ id: 'l2', habit_id: 'wt', date: '2026-12-15', status: 'completed' }),
      makeLog({ id: 'l3', habit_id: 'wt', date: '2026-12-16', status: 'completed' }),
    ];

    const grouped = getHabitsForDate([habit], logs, '2026-12-17');
    expect(grouped.scheduled).toHaveLength(1);
    expect(grouped.unscheduled).toHaveLength(0);
    expect(grouped.weeklyTarget[0].progress).toMatchObject({
      target: 2,
      completed: 3,
      remaining: 0,
      isClosed: true,
      label: '3/2',
    });
  });

  it('handles daily series including future dates and multi-habit filters', () => {
    const h1 = makeHabit({ id: 'h1', created_at_date: '2026-12-18' });
    const h2 = makeHabit({ id: 'h2', created_at_date: '2026-12-18' });
    const logs = [
      makeLog({ id: 'l1', habit_id: 'h1', date: '2026-12-18', status: 'completed' }),
      makeLog({ id: 'l2', habit_id: 'h2', date: '2026-12-18', status: 'skipped' }),
      makeLog({ id: 'l3', habit_id: 'h1', date: '2026-12-19', status: 'completed' }),
      makeLog({ id: 'l4', habit_id: 'h2', date: '2026-12-19', status: 'completed' }),
    ];

    const series = calculateDailyStatsSeries(
      [h1, h2],
      logs,
      { from: '2026-12-18', to: '2026-12-20' },
      '2026-12-19'
    );
    expect(series).toEqual([
      {
        date: '2026-12-18',
        completed: 1,
        denominator: 2,
        skipped: 1,
        excused: 0,
        productivity: 50,
        isFuture: false,
      },
      {
        date: '2026-12-19',
        completed: 2,
        denominator: 2,
        skipped: 0,
        excused: 0,
        productivity: 100,
        isFuture: false,
      },
      {
        date: '2026-12-20',
        completed: 0,
        denominator: 0,
        skipped: 0,
        excused: 0,
        productivity: null,
        isFuture: true,
      },
    ]);

    // Filter to single habit h1
    const onlyH1 = calculateOverallStats(
      [h1, h2],
      logs,
      { from: '2026-12-18', to: '2026-12-19' },
      '2026-12-19',
      { habitIds: ['h1'] }
    );
    expect(onlyH1.productivity).toBe(100);
    expect(onlyH1.completed).toBe(2);

    // Filter to empty array -> neutral
    const none = calculateOverallStats(
      [h1, h2],
      logs,
      { from: '2026-12-18', to: '2026-12-19' },
      '2026-12-19',
      { habitIds: [] }
    );
    expect(none.productivity).toBeNull();
    expect(none.byHabit).toEqual([]);
  });

  it('computes quantitative stats with null/zero actual_value edge cases', () => {
    const habit = makeHabit({
      id: 'read',
      type: 'quantitative',
      target_value: 30,
      unit: 'стр',
      created_at_date: '2026-12-16',
    });
    const logs = [
      makeLog({
        id: 'l1',
        habit_id: 'read',
        date: '2026-12-16',
        status: 'completed',
        actual_value: null,
      }),
      makeLog({
        id: 'l2',
        habit_id: 'read',
        date: '2026-12-17',
        status: 'skipped',
        actual_value: 10, // must NOT count toward completed total/avg
      }),
    ];
    const empty = calculateQuantitativeStats(
      habit,
      logs,
      { from: '2026-12-16', to: '2026-12-17' },
      '2026-12-17'
    );
    expect(empty.completed).toBe(1);
    expect(empty.denominator).toBe(2);
    expect(empty.totalValue).toBe(0);
    expect(empty.avgValue).toBeNull();
  });

  it('computes skip tag analytics and filters by habits, status, and tags', () => {
    const habits = [
      makeHabit({ id: 'h1' }),
      makeHabit({ id: 'h2' }),
      makeHabit({ id: 'h3', deleted_at: '2026-12-19T00:00:00.000Z' }),
    ];
    const tags: SkipTag[] = [
      ...createDefaultSkipTags(),
      {
        id: 'tag-deleted',
        name: 'Удалённый тег',
        default_excused: false,
        updated_at: '2026-12-10T00:00:00.000Z',
        deleted_at: '2026-12-12T00:00:00.000Z',
      },
    ];
    const logs = [
      makeLog({
        id: 's1',
        habit_id: 'h1',
        date: '2026-12-15',
        status: 'skipped',
        skip_tag_ids: ['tag-sleep', 'tag-sleep', 'tag-overload'], // duplicate tag-sleep
      }),
      makeLog({
        id: 's2',
        habit_id: 'h1',
        date: '2026-12-16',
        status: 'excused',
        skip_tag_ids: ['tag-sick'],
      }),
      makeLog({
        id: 's3',
        habit_id: 'h2',
        date: '2026-12-17',
        status: 'skipped',
        skip_tag_ids: ['tag-sleep'],
      }),
      makeLog({
        id: 's4',
        habit_id: 'h2',
        date: '2026-12-18',
        status: 'skipped',
        skip_tag_ids: ['tag-deleted'], // only deleted tag -> untagged
      }),
      makeLog({
        id: 's5',
        habit_id: 'h3',
        date: '2026-12-18',
        status: 'skipped',
        skip_tag_ids: ['tag-sleep'], // deleted habit -> ignored
      }),
      makeLog({
        id: 'c1',
        habit_id: 'h1',
        date: '2026-12-19',
        status: 'completed',
      }),
    ];

    const range = { from: '2026-12-01', to: '2026-12-19' };

    const allAnalytics = calculateSkipTagAnalytics(habits, tags, logs, range);
    expect(allAnalytics.totalSkips).toBe(4);
    expect(allAnalytics.skippedCount).toBe(3);
    expect(allAnalytics.excusedCount).toBe(1);
    expect(allAnalytics.untaggedCount).toBe(1);
    expect(allAnalytics.totalTagMentions).toBe(4); // sleep(2) + sick(1) + overload(1)
    expect(allAnalytics.tags[0]).toMatchObject({
      tagId: 'tag-sleep',
      name: 'Недосып',
      count: 2,
      sharePercent: 50,
      shareOfMentionsPercent: 50,
    });

    // Multi-habit subset filter: only h1
    const h1Only = calculateSkipTagAnalytics(habits, tags, logs, range, {
      habitIds: ['h1'],
    });
    expect(h1Only.totalSkips).toBe(2);
    expect(h1Only.skippedCount).toBe(1);
    expect(h1Only.excusedCount).toBe(1);

    // Status filter: excused only
    const excusedOnly = filterSkipLogs(habits, logs, range, { status: 'excused' });
    expect(excusedOnly.map((l) => l.id)).toEqual(['s2']);

    // Tag filter: tag-overload
    const overloadLogs = filterSkipLogs(habits, logs, range, { tagIds: ['tag-overload'] });
    expect(overloadLogs.map((l) => l.id)).toEqual(['s1']);

    // Chronological descending order
    const allFiltered = filterSkipLogs(habits, logs, range);
    expect(allFiltered.map((l) => l.id)).toEqual(['s4', 's3', 's2', 's1']);
  });
});
