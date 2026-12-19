export type ISOTimestamp = string; // UTC ISO-8601 с миллисекундами
export type LocalDate = string;    // "YYYY-MM-DD" в локальном часовом поясе
export type HabitType = 'binary' | 'quantitative';
export type ScheduleType = 'daily' | 'weekdays' | 'weekly_target';
export type LogStatus = 'completed' | 'skipped' | 'excused';

export interface Habit {
  id: string;                      // UUID v4
  title: string;
  color: string;                   // HEX, например "#22c55e"
  type: HabitType;
  target_value: number | null;     // Для quantitative, например 20; иначе null
  unit: string | null;             // Для quantitative, например "мин"; иначе null
  schedule_type: ScheduleType;
  weekdays: number[];              // ISO дни недели: 1=Пн .. 7=Вс (для weekdays)
  weekly_target: number | null;    // 1..7 (для weekly_target), иначе null
  reminder_enabled: boolean;
  reminder_time: string | null;    // "HH:MM" (24ч), иначе null
  archived: boolean;
  created_at: ISOTimestamp;
  created_at_date: LocalDate;      // Локальная дата создания (для нижней границы статистики)
  updated_at: ISOTimestamp;
  deleted_at: ISOTimestamp | null;
}

export interface SkipTag {
  id: string;                      // UUID v4 (или стабильный ID для дефолтных)
  name: string;
  default_excused: boolean;        // Если true — авто-включает статус 'excused'
  updated_at: ISOTimestamp;
  deleted_at: ISOTimestamp | null;
}

export interface HabitLog {
  id: string;                      // UUID v4
  habit_id: string;
  date: LocalDate;                 // Логический уникальный ключ: (habit_id, date) среди активных
  status: LogStatus;
  actual_value: number | null;     // Фактическое число для quantitative (например 15 при цели 20)
  skip_tag_ids: string[];          // Список ID из SkipTag
  comment: string | null;
  updated_at: ISOTimestamp;
  deleted_at: ISOTimestamp | null;
}

export interface DatabaseSettings {
  server_url: string;
  last_sync_at: ISOTimestamp | null;
}

export interface DatabaseState {
  schema_version: 1;
  habits: Habit[];
  skip_tags: SkipTag[];
  habit_logs: HabitLog[];
  settings: DatabaseSettings;
}

export interface DefaultSkipTagSeed {
  id: string;
  name: string;
  default_excused: boolean;
}

/**
 * Детерминированный начальный набор тегов пропусков (SPEC раздел 3).
 * Использует стабильные ID, чтобы не возникало дубликатов при синке двух пустых устройств.
 */
export const DEFAULT_SKIP_TAGS: readonly DefaultSkipTagSeed[] = [
  { id: 'tag-sleep', name: 'Недосып', default_excused: false },
  { id: 'tag-sick', name: 'Болезнь', default_excused: true },
  { id: 'tag-overload', name: 'Завал', default_excused: false },
  { id: 'tag-laziness', name: 'Лень', default_excused: false },
  { id: 'tag-travel', name: 'Дорога', default_excused: false },
] as const;

/**
 * Детерминированный базовый timestamp для дефолтных тегов,
 * чтобы два пустых устройства не перетирали пользовательские правки.
 */
export const DEFAULT_SEED_TIMESTAMP: ISOTimestamp = '1970-01-01T00:00:00.000Z';

export function createDefaultSkipTags(
  updatedAt: ISOTimestamp = DEFAULT_SEED_TIMESTAMP
): SkipTag[] {
  return DEFAULT_SKIP_TAGS.map((seed) => ({
    id: seed.id,
    name: seed.name,
    default_excused: seed.default_excused,
    updated_at: updatedAt,
    deleted_at: null,
  }));
}

export function createEmptyDatabaseState(
  serverUrl = '',
  seedTimestamp: ISOTimestamp = DEFAULT_SEED_TIMESTAMP
): DatabaseState {
  return {
    schema_version: 1,
    habits: [],
    skip_tags: createDefaultSkipTags(seedTimestamp),
    habit_logs: [],
    settings: {
      server_url: serverUrl,
      last_sync_at: null,
    },
  };
}
