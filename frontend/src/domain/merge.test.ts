import { describe, expect, it } from 'vitest';
import {
  compareTimestamps,
  createDefaultSkipTags,
  createEmptyDatabaseState,
  mergeDatabaseState,
  mergeHabitLogs,
  mergeHabits,
  mergeSkipTags,
  mergeSyncEntities,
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

function makeLog(overrides: Partial<HabitLog> & { id: string }): HabitLog {
  return {
    habit_id: 'h1',
    date: '2026-12-19',
    status: 'completed',
    actual_value: null,
    skip_tag_ids: [],
    comment: null,
    updated_at: '2026-12-19T08:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

function makeTag(overrides: Partial<SkipTag> & { id: string }): SkipTag {
  return {
    name: overrides.id,
    default_excused: false,
    updated_at: '2026-12-19T08:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

describe('SPEC 4.3 reference cases (cases 9–10)', () => {
  it('Case 9: LWW merge resolves (habit_id, date) collision — newer B survives, A gets tombstoned', () => {
    const now = '2026-12-19T12:00:00.000Z';
    const logA = makeLog({
      id: 'log-a',
      habit_id: 'h1',
      date: '2026-12-19',
      status: 'skipped',
      updated_at: '2026-12-19T10:00:00.000Z',
      deleted_at: null,
    });
    const logB = makeLog({
      id: 'log-b',
      habit_id: 'h1',
      date: '2026-12-19',
      status: 'completed',
      updated_at: '2026-12-19T10:05:00.000Z',
      deleted_at: null,
    });

    const merged = mergeHabitLogs([logA], [logB], now);
    expect(merged).toHaveLength(2);

    const outA = merged.find((l) => l.id === 'log-a')!;
    const outB = merged.find((l) => l.id === 'log-b')!;

    expect(outB.deleted_at).toBeNull();
    expect(outB.status).toBe('completed');
    expect(outB.updated_at).toBe('2026-12-19T10:05:00.000Z');

    expect(outA.deleted_at).toBe(now);
    expect(outA.updated_at).toBe(now);
  });

  it('Case 10: LWW merge keeps habit deleted when deletion T2 > live update T1', () => {
    const T1 = '2026-12-19T09:00:00.000Z';
    const T2 = '2026-12-19T10:00:00.000Z';

    const habitA = makeHabit({
      id: 'h1',
      title: 'Бег',
      updated_at: T2,
      deleted_at: T2,
    });
    const habitB = makeHabit({
      id: 'h1',
      title: 'Бег утром',
      updated_at: T1,
      deleted_at: null,
    });

    // Order 1: A merges B
    const mergedAB = mergeHabits([habitA], [habitB]);
    expect(mergedAB).toHaveLength(1);
    expect(mergedAB[0].deleted_at).toBe(T2);
    expect(mergedAB[0].updated_at).toBe(T2);
    expect(mergedAB[0].title).toBe('Бег');

    // Order 2: B merges A
    const mergedBA = mergeHabits([habitB], [habitA]);
    expect(mergedBA).toHaveLength(1);
    expect(mergedBA[0].deleted_at).toBe(T2);
    expect(mergedBA[0].updated_at).toBe(T2);
    expect(mergedBA[0].title).toBe('Бег');
  });
});

describe('merge edge cases', () => {
  it('breaks (habit_id, date) collision ties by lexicographically larger id', () => {
    const now = '2026-12-19T12:00:00.000Z';
    const sameTs = '2026-12-19T10:00:00.000Z';
    const log1 = makeLog({ id: 'aaa', updated_at: sameTs, status: 'skipped' });
    const log2 = makeLog({ id: 'zzz', updated_at: sameTs, status: 'completed' });

    const merged1 = mergeHabitLogs([log1], [log2], now);
    expect(merged1.find((l) => l.id === 'zzz')?.deleted_at).toBeNull();
    expect(merged1.find((l) => l.id === 'aaa')?.deleted_at).toBe(now);

    const merged2 = mergeHabitLogs([log2], [log1], now);
    expect(merged2.find((l) => l.id === 'zzz')?.deleted_at).toBeNull();
    expect(merged2.find((l) => l.id === 'aaa')?.deleted_at).toBe(now);
  });

  it('resolves 3-way collision leaving exactly one active log', () => {
    const now = '2026-12-19T12:00:00.000Z';
    const l1 = makeLog({ id: 'l1', updated_at: '2026-12-19T08:00:00.000Z' });
    const l2 = makeLog({ id: 'l2', updated_at: '2026-12-19T09:00:00.000Z' });
    const l3 = makeLog({ id: 'l3', updated_at: '2026-12-19T10:00:00.000Z' });

    const merged = mergeHabitLogs([l1, l2], [l3], now);
    const active = merged.filter((l) => l.deleted_at === null);
    const tombstoned = merged.filter((l) => l.deleted_at === now);
    expect(active.map((l) => l.id)).toEqual(['l3']);
    expect(tombstoned.map((l) => l.id).sort()).toEqual(['l1', 'l2']);
  });

  it('keeps existing record when merging same id with equal updated_at (SPEC 5)', () => {
    const ts = '2026-12-19T10:00:00.000Z';
    const existing = makeHabit({ id: 'h1', title: 'Existing', updated_at: ts });
    const incoming = makeHabit({ id: 'h1', title: 'Incoming', updated_at: ts });

    const merged = mergeHabits([existing], [incoming]);
    expect(merged[0].title).toBe('Existing');
  });

  it('does not let an already-deleted log collide with an active log on the same (habit_id, date)', () => {
    const now = '2026-12-19T12:00:00.000Z';
    const deletedLog = makeLog({
      id: 'log-old',
      updated_at: '2026-12-19T11:00:00.000Z',
      deleted_at: '2026-12-19T11:00:00.000Z',
    });
    const activeLog = makeLog({
      id: 'log-live',
      updated_at: '2026-12-19T09:00:00.000Z',
      deleted_at: null,
    });

    const merged = mergeHabitLogs([deletedLog], [activeLog], now);
    expect(merged.find((l) => l.id === 'log-live')?.deleted_at).toBeNull();
    expect(merged.find((l) => l.id === 'log-old')?.deleted_at).toBe('2026-12-19T11:00:00.000Z');
  });

  it('merges skip tags with tombstones and avoids duplicating default tags across two empty devices', () => {
    const deviceA = createDefaultSkipTags();
    const deviceB = createDefaultSkipTags();

    const mergedDefaults = mergeSkipTags(deviceA, deviceB);
    expect(mergedDefaults).toHaveLength(5);

    const editedTag = makeTag({
      id: 'tag-sleep',
      name: 'Плохой сон',
      updated_at: '2026-12-19T10:00:00.000Z',
    });
    const deletedTag = makeTag({
      id: 'tag-laziness',
      name: 'Лень',
      updated_at: '2026-12-19T10:05:00.000Z',
      deleted_at: '2026-12-19T10:05:00.000Z',
    });

    const merged = mergeSkipTags(deviceA, [editedTag, deletedTag]);
    expect(merged.find((t) => t.id === 'tag-sleep')?.name).toBe('Плохой сон');
    expect(merged.find((t) => t.id === 'tag-laziness')?.deleted_at).toBe(
      '2026-12-19T10:05:00.000Z'
    );
  });

  it('compares ISO timestamps accurately with and without milliseconds', () => {
    expect(
      compareTimestamps('2026-12-19T10:00:00Z', '2026-12-19T10:00:00.500Z')
    ).toBe(-1);
    expect(
      compareTimestamps('2026-12-19T10:00:00Z', '2026-12-19T10:00:00.000Z')
    ).toBe(0);
    expect(
      compareTimestamps('2026-12-19T10:00:01Z', '2026-12-19T10:00:00.999Z')
    ).toBe(1);
  });

  it('never mutates input arrays or nested fields and updates last_sync_at on mergeDatabaseState', () => {
    const habit = makeHabit({ id: 'h1', weekdays: [1, 3, 5] });
    const log = makeLog({ id: 'l1', skip_tag_ids: ['tag-sleep'] });

    const local = createEmptyDatabaseState('http://192.168.1.50:8765');
    local.habits = [habit];
    local.habit_logs = [log];

    const remoteLog = makeLog({
      id: 'l2',
      updated_at: '2026-12-19T09:00:00.000Z',
      skip_tag_ids: ['tag-sick'],
    });
    const remote = {
      habits: [makeHabit({ id: 'h2' })],
      skip_tags: [],
      habit_logs: [remoteLog],
    };

    const syncTs = '2026-12-19T11:00:00.000Z';
    const next = mergeDatabaseState(local, remote, syncTs);

    // Settings updated while preserving server_url
    expect(next.settings).toEqual({
      server_url: 'http://192.168.1.50:8765',
      last_sync_at: syncTs,
    });
    expect(local.settings.last_sync_at).toBeNull();

    // Mutating output must not mutate input
    next.habits[0].weekdays.push(7);
    expect(habit.weekdays).toEqual([1, 3, 5]);
    next.habit_logs[0].skip_tag_ids.push('tag-travel');
    expect(log.skip_tag_ids).toEqual(['tag-sleep']);

    // mergeSyncEntities keeps all three tables merged
    const synced = mergeSyncEntities(local, remote, syncTs);
    expect(synced.habits).toHaveLength(2);
    expect(synced.skip_tags).toHaveLength(5);
    expect(synced.habit_logs.find((l) => l.id === 'l2')?.deleted_at).toBeNull();
    expect(synced.habit_logs.find((l) => l.id === 'l1')?.deleted_at).toBe(syncTs);
  });
});
