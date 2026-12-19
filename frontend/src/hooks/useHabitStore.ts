import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatIsoTimestamp,
  getTodayLocalDate,
  mergeDatabaseState,
  type DatabaseState,
  type Habit,
  type HabitLog,
  type HabitType,
  type LocalDate,
  type LogStatus,
  type ScheduleType,
  type SkipTag,
} from '../domain';
import {
  createStorageAdapter,
  getDefaultServerUrl,
  isNativeEnvironment,
  normalizeDatabaseState,
  syncNativeNotifications,
  triggerNativeUIUpdate,
  type StorageAdapter,
} from '../storage';
import { normalizeServerUrl, syncWithServer } from '../sync';
import { generateId } from '../utils/uuid';

export type SyncStatus = 'idle' | 'syncing' | 'ok' | 'offline' | 'error' | 'unconfigured';

export interface HabitFormInput {
  title: string;
  color: string;
  type: HabitType;
  target_value: number | null;
  unit: string | null;
  schedule_type: ScheduleType;
  weekdays: number[];
  weekly_target: number | null;
  reminder_enabled: boolean;
  reminder_time: string | null;
}

export function useHabitStore() {
  const adapterRef = useRef<StorageAdapter | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const stateRef = useRef<DatabaseState | null>(null);
  const syncingRef = useRef(false);

  const [state, setState] = useState<DatabaseState | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [isNative, setIsNative] = useState(false);

  const enqueueSave = useCallback((next: DatabaseState): Promise<void> => {
    const adapter = adapterRef.current;
    if (!adapter) {
      return Promise.resolve();
    }
    const run = saveChainRef.current.then(() => adapter.save(next));
    saveChainRef.current = run.catch(() => {
      // ошибки записи не должны ломать последующие сохранения
    });
    return run;
  }, []);

  const commit = useCallback(
    (
      updater: (prev: DatabaseState) => DatabaseState,
      options: { syncNotifications?: boolean } = {}
    ): DatabaseState | null => {
      const current = stateRef.current;
      if (!current) {
        return null;
      }
      const next = updater(current);
      stateRef.current = next;
      setState(next);
      void enqueueSave(next);
      if (options.syncNotifications) {
        void syncNativeNotifications(next.habits);
      }
      return next;
    },
    [enqueueSave]
  );

  const runSync = useCallback(
    async (explicitBase?: DatabaseState): Promise<void> => {
      const base = explicitBase ?? stateRef.current;
      if (!base || syncingRef.current) {
        return;
      }
      const url = normalizeServerUrl(base.settings.server_url);
      if (!url) {
        setSyncStatus('unconfigured');
        setSyncMessage('Адрес сервера не задан');
        return;
      }

      syncingRef.current = true;
      setSyncStatus('syncing');
      setSyncMessage(null);

      try {
        const result = await syncWithServer(base, 3000);
        if (!result.ok) {
          setSyncStatus(result.status);
          setSyncMessage(result.error);
          return;
        }

        // Повторно мерджим с самым свежим stateRef.current, чтобы не потерять локальные правки во время запроса
        const latest = stateRef.current ?? base;
        const merged = mergeDatabaseState(
          latest,
          {
            habits: result.state.habits,
            skip_tags: result.state.skip_tags,
            habit_logs: result.state.habit_logs,
          },
          result.syncedAt
        );
        stateRef.current = merged;
        setState(merged);
        await enqueueSave(merged);
        void syncNativeNotifications(merged.habits);

        setSyncStatus('ok');
        setSyncMessage('Синхронизировано');
      } finally {
        syncingRef.current = false;
      }
    },
    [enqueueSave]
  );

  useEffect(() => {
    let cancelled = false;
    const adapter = createStorageAdapter();
    adapterRef.current = adapter;
    setIsNative(isNativeEnvironment());

    void (async () => {
      const loaded = await adapter.load();
      if (cancelled) {
        return;
      }
      stateRef.current = loaded;
      setState(loaded);
      setIsLoaded(true);
      void syncNativeNotifications(loaded.habits);
      if (normalizeServerUrl(loaded.settings.server_url)) {
        void runSync(loaded);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [runSync]);

  // Автосинк при возврате в приложение (visibilitychange)
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && stateRef.current) {
        if (normalizeServerUrl(stateRef.current.settings.server_url)) {
          void runSync();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [runSync]);

  const createHabit = useCallback(
    (input: HabitFormInput): Habit | null => {
      const now = formatIsoTimestamp();
      const today = getTodayLocalDate();
      const habit: Habit = {
        id: generateId(),
        title: input.title.trim(),
        color: input.color,
        type: input.type,
        target_value: input.type === 'quantitative' ? input.target_value : null,
        unit: input.type === 'quantitative' ? (input.unit?.trim() || null) : null,
        schedule_type: input.schedule_type,
        weekdays: input.schedule_type === 'weekdays' ? [...input.weekdays].sort((a, b) => a - b) : [],
        weekly_target: input.schedule_type === 'weekly_target' ? input.weekly_target : null,
        reminder_enabled: input.reminder_enabled,
        reminder_time: input.reminder_enabled ? input.reminder_time : null,
        archived: false,
        created_at: now,
        created_at_date: today,
        updated_at: now,
        deleted_at: null,
      };
      commit(
        (prev) => ({
          ...prev,
          habits: [...prev.habits, habit],
        }),
        { syncNotifications: true }
      );
      return habit;
    },
    [commit]
  );

  const updateHabit = useCallback(
    (habitId: string, input: HabitFormInput) => {
      const now = formatIsoTimestamp();
      commit(
        (prev) => ({
          ...prev,
          habits: prev.habits.map((h) => {
            if (h.id !== habitId) return h;
            return {
              ...h,
              title: input.title.trim(),
              color: input.color,
              type: input.type,
              target_value: input.type === 'quantitative' ? input.target_value : null,
              unit: input.type === 'quantitative' ? (input.unit?.trim() || null) : null,
              schedule_type: input.schedule_type,
              weekdays:
                input.schedule_type === 'weekdays'
                  ? [...input.weekdays].sort((a, b) => a - b)
                  : [],
              weekly_target: input.schedule_type === 'weekly_target' ? input.weekly_target : null,
              reminder_enabled: input.reminder_enabled,
              reminder_time: input.reminder_enabled ? input.reminder_time : null,
              updated_at: now,
            };
          }),
        }),
        { syncNotifications: true }
      );
    },
    [commit]
  );

  const toggleArchiveHabit = useCallback(
    (habitId: string) => {
      const now = formatIsoTimestamp();
      commit(
        (prev) => ({
          ...prev,
          habits: prev.habits.map((h) =>
            h.id === habitId ? { ...h, archived: !h.archived, updated_at: now } : h
          ),
        }),
        { syncNotifications: true }
      );
    },
    [commit]
  );

  const deleteHabit = useCallback(
    (habitId: string) => {
      const now = formatIsoTimestamp();
      commit(
        (prev) => ({
          ...prev,
          habits: prev.habits.map((h) =>
            h.id === habitId ? { ...h, deleted_at: now, updated_at: now } : h
          ),
        }),
        { syncNotifications: true }
      );
    },
    [commit]
  );

  const upsertLog = useCallback(
    (
      habitId: string,
      date: LocalDate,
      status: LogStatus,
      actualValue: number | null,
      skipTagIds: string[],
      comment: string | null
    ) => {
      const now = formatIsoTimestamp();
      commit((prev) => {
        const existingIndex = prev.habit_logs.findIndex(
          (l) => l.deleted_at === null && l.habit_id === habitId && l.date === date
        );
        if (existingIndex >= 0) {
          const nextLogs = [...prev.habit_logs];
          nextLogs[existingIndex] = {
            ...nextLogs[existingIndex],
            status,
            actual_value: actualValue,
            skip_tag_ids: [...skipTagIds],
            comment,
            updated_at: now,
            deleted_at: null,
          };
          return { ...prev, habit_logs: nextLogs };
        }
        const newLog: HabitLog = {
          id: generateId(),
          habit_id: habitId,
          date,
          status,
          actual_value: actualValue,
          skip_tag_ids: [...skipTagIds],
          comment,
          updated_at: now,
          deleted_at: null,
        };
        return { ...prev, habit_logs: [...prev.habit_logs, newLog] };
      });
    },
    [commit]
  );

  const deleteLog = useCallback(
    (logId: string) => {
      const now = formatIsoTimestamp();
      commit((prev) => ({
        ...prev,
        habit_logs: prev.habit_logs.map((l) =>
          l.id === logId ? { ...l, deleted_at: now, updated_at: now } : l
        ),
      }));
    },
    [commit]
  );

  const toggleCompleteHabit = useCallback(
    (habit: Habit, date: LocalDate) => {
      const current = stateRef.current;
      if (!current) return;
      const existing = current.habit_logs.find(
        (l) => l.deleted_at === null && l.habit_id === habit.id && l.date === date
      );
      if (existing && existing.status === 'completed') {
        deleteLog(existing.id);
        return;
      }
      const value = habit.type === 'quantitative' ? habit.target_value : null;
      upsertLog(habit.id, date, 'completed', value, [], null);
    },
    [deleteLog, upsertLog]
  );

  const saveQuantitativeLog = useCallback(
    (habit: Habit, date: LocalDate, actualValue: number, completed: boolean) => {
      upsertLog(
        habit.id,
        date,
        completed ? 'completed' : 'skipped',
        actualValue,
        [],
        null
      );
    },
    [upsertLog]
  );

  const saveSkipLog = useCallback(
    (
      habitId: string,
      date: LocalDate,
      status: 'skipped' | 'excused',
      skipTagIds: string[],
      comment: string | null,
      actualValue: number | null = null
    ) => {
      const cleanedComment = comment && comment.trim().length > 0 ? comment.trim() : null;
      upsertLog(habitId, date, status, actualValue, skipTagIds, cleanedComment);
    },
    [upsertLog]
  );

  const createSkipTag = useCallback(
    (name: string, defaultExcused = false): SkipTag | null => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const now = formatIsoTimestamp();
      const tag: SkipTag = {
        id: generateId(),
        name: trimmed,
        default_excused: defaultExcused,
        updated_at: now,
        deleted_at: null,
      };
      commit((prev) => ({
        ...prev,
        skip_tags: [...prev.skip_tags, tag],
      }));
      return tag;
    },
    [commit]
  );

  const updateSkipTag = useCallback(
    (tagId: string, patch: { name?: string; default_excused?: boolean }) => {
      const now = formatIsoTimestamp();
      commit((prev) => ({
        ...prev,
        skip_tags: prev.skip_tags.map((t) =>
          t.id === tagId
            ? {
                ...t,
                name: patch.name !== undefined ? patch.name.trim() : t.name,
                default_excused:
                  patch.default_excused !== undefined
                    ? patch.default_excused
                    : t.default_excused,
                updated_at: now,
              }
            : t
        ),
      }));
    },
    [commit]
  );

  const deleteSkipTag = useCallback(
    (tagId: string) => {
      const now = formatIsoTimestamp();
      commit((prev) => ({
        ...prev,
        skip_tags: prev.skip_tags.map((t) =>
          t.id === tagId ? { ...t, deleted_at: now, updated_at: now } : t
        ),
      }));
    },
    [commit]
  );

  const setServerUrl = useCallback(
    (url: string) => {
      commit((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          server_url: url.trim(),
        },
      }));
    },
    [commit]
  );

  const exportJson = useCallback((): string => {
    return JSON.stringify(stateRef.current, null, 2);
  }, []);

  const importJson = useCallback(
    (rawJson: string): { ok: true } | { ok: false; error: string } => {
      try {
        const parsed = JSON.parse(rawJson) as unknown;
        if (!parsed || typeof parsed !== 'object') {
          return { ok: false, error: 'Некорректный JSON-файл' };
        }
        const obj = parsed as Partial<DatabaseState>;
        if (!Array.isArray(obj.habits) || !Array.isArray(obj.habit_logs)) {
          return { ok: false, error: 'В файле отсутствуют обязательные списки habits/habit_logs' };
        }
        const normalized = normalizeDatabaseState(parsed);
        if (!normalized.settings.server_url) {
          normalized.settings.server_url = getDefaultServerUrl();
        }
        stateRef.current = normalized;
        setState(normalized);
        void enqueueSave(normalized);
        void syncNativeNotifications(normalized.habits);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Не удалось прочитать JSON-файл' };
      }
    },
    [enqueueSave]
  );

  const updateUIFromServer = useCallback(async () => {
    const current = stateRef.current;
    const url = current?.settings.server_url ?? '';
    return triggerNativeUIUpdate(url);
  }, []);

  return {
    state,
    isLoaded,
    isNative,
    storageKind: adapterRef.current?.kind ?? 'indexeddb',
    syncStatus,
    syncMessage,
    createHabit,
    updateHabit,
    toggleArchiveHabit,
    deleteHabit,
    toggleCompleteHabit,
    saveQuantitativeLog,
    saveSkipLog,
    deleteLog,
    createSkipTag,
    updateSkipTag,
    deleteSkipTag,
    setServerUrl,
    syncNow: () => runSync(),
    exportJson,
    importJson,
    updateUIFromServer,
  };
}
