import { formatIsoTimestamp } from './dates';
import type { DatabaseState, Habit, HabitLog, ISOTimestamp, SkipTag } from './types';

export interface SyncEntities {
  habits: Habit[];
  skip_tags: SkipTag[];
  habit_logs: HabitLog[];
}

function cloneHabit(habit: Habit): Habit {
  return {
    ...habit,
    weekdays: [...habit.weekdays],
  };
}

function cloneSkipTag(tag: SkipTag): SkipTag {
  return { ...tag };
}

function cloneHabitLog(log: HabitLog): HabitLog {
  return {
    ...log,
    skip_tag_ids: [...log.skip_tag_ids],
  };
}

/**
 * Сравнивает два UTC ISO-8601 timestamp.
 * Возвращает < 0 если a < b, 0 если равны, > 0 если a > b.
 * Сначала использует Date.parse(), чтобы корректно сравнивать форматы
 * с миллисекундами и без них; при равенстве или невалидной дате сравнивает строки.
 */
export function compareTimestamps(a: ISOTimestamp, b: ISOTimestamp): number {
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (!Number.isNaN(aMs) && !Number.isNaN(bMs)) {
    if (aMs < bMs) return -1;
    if (aMs > bMs) return 1;
    return 0;
  }
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * LWW-мердж массива сущностей по полю id:
 * - если incoming.updated_at > existing.updated_at, побеждает incoming;
 * - если updated_at равны, остаётся existing (строго по контракту SPEC раздел 5).
 * Исходные массивы и объекты не мутируются.
 */
export function mergeEntitiesById<T extends { id: string; updated_at: ISOTimestamp }>(
  existing: readonly T[],
  incoming: readonly T[],
  clone: (item: T) => T = (item) => ({ ...item })
): T[] {
  const map = new Map<string, T>();

  for (const item of existing) {
    const prev = map.get(item.id);
    if (!prev || compareTimestamps(item.updated_at, prev.updated_at) > 0) {
      map.set(item.id, clone(item));
    }
  }

  for (const item of incoming) {
    const prev = map.get(item.id);
    if (!prev || compareTimestamps(item.updated_at, prev.updated_at) > 0) {
      map.set(item.id, clone(item));
    }
  }

  return Array.from(map.values());
}

/**
 * Проверяет, побеждает ли лог candidate над current при коллизии по (habit_id, date).
 * Правило (SPEC раздел 5): больший updated_at; при равенстве — лексикографически больший id.
 */
export function isWinningLog(candidate: HabitLog, current: HabitLog): boolean {
  const cmp = compareTimestamps(candidate.updated_at, current.updated_at);
  if (cmp !== 0) {
    return cmp > 0;
  }
  return candidate.id > current.id;
}

/**
 * Разруливает коллизии активных (deleted_at === null) логов с одинаковой парой (habit_id, date).
 * Победителю оставляет deleted_at = null; проигравшим ставит deleted_at = now и updated_at = now.
 */
export function resolveHabitLogCollisions(
  logs: readonly HabitLog[],
  now: ISOTimestamp = formatIsoTimestamp()
): HabitLog[] {
  const cloned = logs.map(cloneHabitLog);
  const winnersByKey = new Map<string, number>();

  for (let i = 0; i < cloned.length; i += 1) {
    const log = cloned[i];
    if (log.deleted_at !== null) {
      continue;
    }
    const key = `${log.habit_id}\u0000${log.date}`;
    const existingWinnerIndex = winnersByKey.get(key);

    if (existingWinnerIndex === undefined) {
      winnersByKey.set(key, i);
      continue;
    }

    const existingWinner = cloned[existingWinnerIndex];
    if (isWinningLog(log, existingWinner)) {
      cloned[existingWinnerIndex] = {
        ...existingWinner,
        deleted_at: now,
        updated_at: now,
      };
      winnersByKey.set(key, i);
    } else {
      cloned[i] = {
        ...log,
        deleted_at: now,
        updated_at: now,
      };
    }
  }

  return cloned;
}

export function mergeHabits(
  existing: readonly Habit[],
  incoming: readonly Habit[]
): Habit[] {
  return mergeEntitiesById(existing, incoming, cloneHabit);
}

export function mergeSkipTags(
  existing: readonly SkipTag[],
  incoming: readonly SkipTag[]
): SkipTag[] {
  return mergeEntitiesById(existing, incoming, cloneSkipTag);
}

export function mergeHabitLogs(
  existing: readonly HabitLog[],
  incoming: readonly HabitLog[],
  now: ISOTimestamp = formatIsoTimestamp()
): HabitLog[] {
  const mergedById = mergeEntitiesById(existing, incoming, cloneHabitLog);
  return resolveHabitLogCollisions(mergedById, now);
}

/**
 * Клиентский LWW-мердж трёх таблиц синхронизации (habits, skip_tags, habit_logs),
 * включая разруливание коллизий по (habit_id, date) и томбстоунов deleted_at.
 */
export function mergeSyncEntities(
  existing: SyncEntities,
  incoming: SyncEntities,
  now: ISOTimestamp = formatIsoTimestamp()
): SyncEntities {
  return {
    habits: mergeHabits(existing.habits, incoming.habits),
    skip_tags: mergeSkipTags(existing.skip_tags, incoming.skip_tags),
    habit_logs: mergeHabitLogs(existing.habit_logs, incoming.habit_logs, now),
  };
}

/**
 * Мерджит локальную базу с ответом/снимком удалённого устройства.
 * Локальные настройки (settings.server_url) сохраняются; last_sync_at обновляется на syncTimestamp.
 */
export function mergeDatabaseState(
  local: DatabaseState,
  remote: SyncEntities,
  syncTimestamp: ISOTimestamp = formatIsoTimestamp()
): DatabaseState {
  const merged = mergeSyncEntities(local, remote, syncTimestamp);
  return {
    schema_version: local.schema_version,
    habits: merged.habits,
    skip_tags: merged.skip_tags,
    habit_logs: merged.habit_logs,
    settings: {
      ...local.settings,
      last_sync_at: syncTimestamp,
    },
  };
}
