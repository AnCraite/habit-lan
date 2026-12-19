import { useMemo, useRef, useState } from 'react';
import {
  getActiveHabits,
  getActiveSkipTags,
  type DatabaseState,
  type Habit,
  type SkipTag,
} from '../domain';
import type { HabitFormInput, SyncStatus } from '../hooks/useHabitStore';
import { HabitFormModal } from '../components/HabitFormModal';
import { EditIcon, PlusIcon, SyncIcon, TrashIcon } from '../components/Icons';
import { formatScheduleSummary, formatTimeAgoIso } from '../utils/format';

interface SettingsScreenProps {
  state: DatabaseState;
  isNative: boolean;
  syncStatus: SyncStatus;
  syncMessage: string | null;
  onCreateHabit: (input: HabitFormInput) => void;
  onUpdateHabit: (habitId: string, input: HabitFormInput) => void;
  onToggleArchiveHabit: (habitId: string) => void;
  onDeleteHabit: (habitId: string) => void;
  onCreateSkipTag: (name: string, defaultExcused?: boolean) => SkipTag | null;
  onUpdateSkipTag: (tagId: string, patch: { name?: string; default_excused?: boolean }) => void;
  onDeleteSkipTag: (tagId: string) => void;
  onSetServerUrl: (url: string) => void;
  onSyncNow: () => void;
  onExportJson: () => string;
  onImportJson: (json: string) => { ok: true } | { ok: false; error: string };
  onUpdateUI: () => Promise<{ ok: boolean; bundleHash?: string; error?: string }>;
}

export function SettingsScreen({
  state,
  isNative,
  syncStatus,
  syncMessage,
  onCreateHabit,
  onUpdateHabit,
  onToggleArchiveHabit,
  onDeleteHabit,
  onCreateSkipTag,
  onUpdateSkipTag,
  onDeleteSkipTag,
  onSetServerUrl,
  onSyncNow,
  onExportJson,
  onImportJson,
  onUpdateUI,
}: SettingsScreenProps) {
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [showCreateHabit, setShowCreateHabit] = useState(false);

  const [newTagName, setNewTagName] = useState('');
  const [newTagExcused, setNewTagExcused] = useState(false);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editingTagName, setEditingTagName] = useState('');

  const [serverUrlDraft, setServerUrlDraft] = useState(state.settings.server_url);
  const [jsonStatus, setJsonStatus] = useState<string | null>(null);
  const [uiUpdateStatus, setUiUpdateStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeHabits = useMemo(
    () => getActiveHabits(state.habits),
    [state.habits]
  );

  const activeTags = useMemo(
    () => getActiveSkipTags(state.skip_tags),
    [state.skip_tags]
  );

  const handleSaveServerUrl = () => {
    onSetServerUrl(serverUrlDraft);
  };

  const handleExport = () => {
    const json = onExportJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'habit-tracker-backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setJsonStatus('Резервная копия скачана');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = onImportJson(text);
      setJsonStatus(res.ok ? 'База успешно импортирована' : res.error);
    } catch {
      setJsonStatus('Ошибка чтения файла');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleUpdateUI = async () => {
    setUiUpdateStatus('Обновление...');
    const res = await onUpdateUI();
    if (res.ok) {
      setUiUpdateStatus(
        res.bundleHash ? `Обновлено (${res.bundleHash.slice(0, 8)})` : 'UI обновлён'
      );
    } else {
      setUiUpdateStatus(res.error ?? 'Ошибка обновления');
    }
  };

  const syncStatusLabel: Record<SyncStatus, string> = {
    idle: 'Ожидание',
    syncing: 'Синхронизация...',
    ok: 'Синхронизировано',
    offline: 'Оффлайн',
    error: 'Ошибка синка',
    unconfigured: 'Сервер не задан',
  };

  return (
    <div className="space-y-4 lg:space-y-6">
      <div className="hidden lg:block">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
          Привычки и настройки
        </h1>
        <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
          Управление списком привычек, тегами пропусков, LAN-синхронизацией и резервными копиями
        </p>
      </div>

      <div className="space-y-4 lg:grid lg:grid-cols-12 lg:gap-6 lg:space-y-0 lg:items-start">
        {/* Левая колонка: управление привычками строго в 1 колонку */}
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Привычки ({activeHabits.length})
            </h2>
            <button
              type="button"
              data-testid="create-habit-btn"
              onClick={() => setShowCreateHabit(true)}
              className="touch-target px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1 hover:bg-emerald-700 shrink-0"
            >
              <PlusIcon className="w-4 h-4" />
              <span>Добавить</span>
            </button>
          </div>

          {activeHabits.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-zinc-500">Список привычек пуст</p>
          ) : (
            <div className="space-y-2.5">
              {activeHabits.map((habit) => (
                <div
                  key={habit.id}
                  data-testid={`settings-habit-${habit.title}`}
                  className="rounded-xl border border-slate-200/90 dark:border-zinc-800 p-3 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full mt-1 shrink-0"
                        style={{ backgroundColor: habit.color }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100 break-words">
                          {habit.title}
                          {habit.archived && (
                            <span className="ml-1.5 text-[11px] font-normal text-slate-500 dark:text-zinc-400">
                              (архив)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                          {habit.type === 'quantitative'
                            ? `${habit.target_value ?? 0} ${habit.unit ?? ''}`
                            : 'Да / Нет'}
                          {' · '}
                          {formatScheduleSummary(
                            habit.schedule_type,
                            habit.weekdays,
                            habit.weekly_target
                          )}
                          {habit.reminder_enabled && habit.reminder_time
                            ? ` · ${habit.reminder_time}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      data-testid={`edit-habit-${habit.title}`}
                      onClick={() => setEditingHabit(habit)}
                      className="touch-target px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-1"
                    >
                      <EditIcon className="w-3.5 h-3.5" />
                      <span>Изменить</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`archive-habit-${habit.title}`}
                      onClick={() => onToggleArchiveHabit(habit.id)}
                      className="touch-target px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800"
                    >
                      {habit.archived ? 'Разархивировать' : 'В архив'}
                    </button>
                    <button
                      type="button"
                      data-testid={`delete-habit-${habit.title}`}
                      onClick={() => onDeleteHabit(habit.id)}
                      className="touch-target px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-1"
                    >
                      <TrashIcon className="w-3.5 h-3.5" />
                      <span>Удалить</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Правая колонка: Теги + LAN синк + Экспорт/Импорт */}
        <div className="lg:col-span-5 space-y-4">
          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Теги причин
            </h2>

            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  data-testid="settings-new-tag-input"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="Новый тег..."
                  className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 min-h-[40px]"
                />
                <button
                  type="button"
                  data-testid="settings-new-tag-save"
                  onClick={() => {
                    if (!newTagName.trim()) return;
                    onCreateSkipTag(newTagName, newTagExcused);
                    setNewTagName('');
                    setNewTagExcused(false);
                  }}
                  className="touch-target px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold shrink-0 hover:bg-emerald-700"
                >
                  Добавить
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400">
                <input
                  type="checkbox"
                  checked={newTagExcused}
                  onChange={(e) => setNewTagExcused(e.target.checked)}
                  className="w-4 h-4 accent-sky-600"
                />
                <span>Авто-включать «Уважительную причину»</span>
              </label>
            </div>

            <div className="space-y-1.5">
              {activeTags.map((tag) => (
                <div
                  key={tag.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 dark:border-zinc-800 px-3 py-2"
                >
                  {editingTagId === tag.id ? (
                    <div className="flex flex-1 gap-1.5 min-w-0">
                      <input
                        type="text"
                        value={editingTagName}
                        onChange={(e) => setEditingTagName(e.target.value)}
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 px-2 py-1 text-xs text-slate-900 dark:text-zinc-100"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (editingTagName.trim()) {
                            onUpdateSkipTag(tag.id, { name: editingTagName });
                          }
                          setEditingTagId(null);
                        }}
                        className="touch-target px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
                      >
                        ОК
                      </button>
                    </div>
                  ) : (
                    <span className="text-sm text-slate-800 dark:text-zinc-200 truncate">
                      {tag.name}
                    </span>
                  )}

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSkipTag(tag.id, { default_excused: !tag.default_excused })
                      }
                      className={`touch-target px-2 py-1 rounded-lg text-[11px] font-medium border ${
                        tag.default_excused
                          ? 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-700'
                          : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700'
                      }`}
                    >
                      уваж.
                    </button>
                    <button
                      type="button"
                      aria-label="Переименовать тег"
                      onClick={() => {
                        setEditingTagId(tag.id);
                        setEditingTagName(tag.name);
                      }}
                      className="touch-target flex items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                    >
                      <EditIcon />
                    </button>
                    <button
                      type="button"
                      aria-label="Удалить тег"
                      onClick={() => onDeleteSkipTag(tag.id)}
                      className="touch-target flex items-center justify-center rounded-lg text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              LAN-синхронизация
            </h2>

            <label className="block space-y-1">
              <span className="text-xs text-slate-600 dark:text-zinc-400">Адрес сервера</span>
              <div className="flex gap-2">
                <input
                  type="url"
                  data-testid="sync-server-url-input"
                  value={serverUrlDraft}
                  onChange={(e) => setServerUrlDraft(e.target.value)}
                  onBlur={handleSaveServerUrl}
                  placeholder="http://192.168.1.50:8765"
                  className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 min-h-[40px]"
                />
                <button
                  type="button"
                  data-testid="sync-server-url-save"
                  onClick={handleSaveServerUrl}
                  className="touch-target px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 shrink-0"
                >
                  Сохр.
                </button>
              </div>
            </label>

            <button
              type="button"
              data-testid="sync-now-btn"
              disabled={syncStatus === 'syncing'}
              onClick={() => {
                onSetServerUrl(serverUrlDraft);
                onSyncNow();
              }}
              className="touch-target w-full px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-zinc-200 disabled:opacity-60"
            >
              <SyncIcon className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              <span>Синхронизировать сейчас</span>
            </button>

            <div
              className="text-xs text-slate-600 dark:text-zinc-400 space-y-0.5"
              data-testid="sync-status-block"
            >
              <p>
                Статус:{' '}
                <span
                  className={`font-medium ${
                    syncStatus === 'ok'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : syncStatus === 'offline' || syncStatus === 'error'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {syncStatusLabel[syncStatus]}
                </span>
                {syncMessage && syncStatus !== 'ok' ? ` — ${syncMessage}` : ''}
              </p>
              <p>Последний синк: {formatTimeAgoIso(state.settings.last_sync_at)}</p>
            </div>

            {isNative && (
              <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                <button
                  type="button"
                  data-testid="update-ui-btn"
                  onClick={handleUpdateUI}
                  className="touch-target w-full px-4 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-sm font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-950/80"
                >
                  Обновить UI с ПК
                </button>
                {uiUpdateStatus && (
                  <p
                    className="text-xs text-slate-600 dark:text-zinc-400"
                    data-testid="update-ui-status"
                  >
                    {uiUpdateStatus}
                  </p>
                )}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 p-4 shadow-sm space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Резервная копия JSON
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="export-json-btn"
                onClick={handleExport}
                className="touch-target px-3 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-700"
              >
                Экспорт JSON
              </button>
              <button
                type="button"
                data-testid="import-json-btn"
                onClick={() => fileInputRef.current?.click()}
                className="touch-target px-3 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-700"
              >
                Импорт JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                data-testid="import-json-input"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
            {jsonStatus && (
              <p className="text-xs text-slate-600 dark:text-zinc-400" data-testid="json-status">
                {jsonStatus}
              </p>
            )}
          </section>
        </div>
      </div>

      {showCreateHabit && (
        <HabitFormModal
          onSave={(input) => {
            onCreateHabit(input);
            setShowCreateHabit(false);
          }}
          onClose={() => setShowCreateHabit(false)}
        />
      )}

      {editingHabit && (
        <HabitFormModal
          habit={editingHabit}
          onSave={(input) => {
            onUpdateHabit(editingHabit.id, input);
            setEditingHabit(null);
          }}
          onClose={() => setEditingHabit(null)}
        />
      )}
    </div>
  );
}
