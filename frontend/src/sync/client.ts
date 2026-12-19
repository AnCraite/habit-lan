import {
  mergeDatabaseState,
  type DatabaseState,
  type Habit,
  type HabitLog,
  type ISOTimestamp,
  type SkipTag,
} from '../domain';

export interface SyncResponsePayload {
  server_time: ISOTimestamp;
  habits: Habit[];
  skip_tags: SkipTag[];
  habit_logs: HabitLog[];
}

export type SyncFailureStatus = 'offline' | 'unconfigured' | 'error';

export type SyncResult =
  | {
      ok: true;
      state: DatabaseState;
      syncedAt: ISOTimestamp;
    }
  | {
      ok: false;
      status: SyncFailureStatus;
      error: string;
    };

export const DEFAULT_SYNC_TIMEOUT_MS = 3000;

export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * Выполняет один раунд LAN-синхронизации с POST <server_url>/api/sync.
 * Таймаут по умолчанию — 3 секунды. При оффлайне не бросает исключения.
 */
export async function syncWithServer(
  localState: DatabaseState,
  timeoutMs: number = DEFAULT_SYNC_TIMEOUT_MS
): Promise<SyncResult> {
  const baseUrl = normalizeServerUrl(localState.settings.server_url);
  if (!baseUrl) {
    return {
      ok: false,
      status: 'unconfigured',
      error: 'Адрес сервера не указан',
    };
  }

  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        habits: localState.habits,
        skip_tags: localState.skip_tags,
        habit_logs: localState.habit_logs,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: 'error',
        error: `Ошибка сервера: HTTP ${response.status}`,
      };
    }

    const data = (await response.json()) as SyncResponsePayload;
    const syncedAt = data.server_time || new Date().toISOString();
    const mergedState = mergeDatabaseState(
      localState,
      {
        habits: Array.isArray(data.habits) ? data.habits : [],
        skip_tags: Array.isArray(data.skip_tags) ? data.skip_tags : [],
        habit_logs: Array.isArray(data.habit_logs) ? data.habit_logs : [],
      },
      syncedAt
    );

    return {
      ok: true,
      state: mergedState,
      syncedAt,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        status: 'offline',
        error: 'Сервер недоступен (таймаут 3 сек)',
      };
    }
    return {
      ok: false,
      status: 'offline',
      error: 'Нет связи с сервером (оффлайн)',
    };
  } finally {
    clearTimeout(timerId);
  }
}
