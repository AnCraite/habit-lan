import type { Habit } from '../domain';

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  hour: number;              // 0..23
  minute: number;            // 0..59
  weekdays: number[] | null; // ISO: 1=Пн..7=Вс, null = ежедневно
}

export interface NativeBridgeAPI {
  isNative: true;
  loadDB(): Promise<string | null>;
  saveDB(json: string): Promise<{ ok: true }>;
  syncNotifications(
    items: NotificationItem[]
  ): Promise<{ ok: boolean; granted: boolean; scheduled: number }>;
  updateUI(
    serverBaseUrl: string
  ): Promise<{ ok: boolean; bundleHash?: string; error?: string }>;
}

declare global {
  interface Window {
    NativeBridge?: NativeBridgeAPI;
  }
}

export function getNativeBridge(): NativeBridgeAPI | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const bridge = window.NativeBridge;
  if (bridge && bridge.isNative === true) {
    return bridge;
  }
  return null;
}

export function isNativeEnvironment(): boolean {
  return getNativeBridge() !== null;
}

function parseTimeHHMM(timeStr: string | null): { hour: number; minute: number } | null {
  if (!timeStr) {
    return null;
  }
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

/**
 * Преобразует активные привычки с включённым напоминанием в формат NativeBridge.syncNotifications.
 */
export function buildNotificationItems(habits: readonly Habit[]): NotificationItem[] {
  const items: NotificationItem[] = [];

  for (const habit of habits) {
    if (habit.deleted_at !== null || habit.archived || !habit.reminder_enabled) {
      continue;
    }
    const parsed = parseTimeHHMM(habit.reminder_time);
    if (!parsed) {
      continue;
    }

    let weekdays: number[] | null = null;
    if (habit.schedule_type === 'weekdays' && habit.weekdays.length > 0) {
      weekdays = [...habit.weekdays].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
      if (weekdays.length === 0) {
        weekdays = null;
      }
    }

    const body =
      habit.type === 'quantitative' && habit.target_value !== null
        ? `Цель: ${habit.target_value}${habit.unit ? ' ' + habit.unit : ''}`
        : 'Не забудьте отметить выполнение сегодня';

    items.push({
      id: habit.id,
      title: habit.title,
      body,
      hour: parsed.hour,
      minute: parsed.minute,
      weekdays,
    });
  }

  return items;
}

export async function syncNativeNotifications(
  habits: readonly Habit[]
): Promise<{ ok: boolean; granted: boolean; scheduled: number } | null> {
  const bridge = getNativeBridge();
  if (!bridge) {
    return null;
  }
  try {
    const items = buildNotificationItems(habits);
    return await bridge.syncNotifications(items);
  } catch {
    return { ok: false, granted: false, scheduled: 0 };
  }
}

export async function triggerNativeUIUpdate(
  serverBaseUrl: string
): Promise<{ ok: boolean; bundleHash?: string; error?: string }> {
  const bridge = getNativeBridge();
  if (!bridge) {
    return { ok: false, error: 'Обновление UI доступно только в приложении iOS' };
  }
  const normalized = serverBaseUrl.trim().replace(/\/+$/, '');
  if (!normalized) {
    return { ok: false, error: 'Укажите адрес сервера' };
  }
  try {
    return await bridge.updateUI(normalized);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось обновить UI',
    };
  }
}
