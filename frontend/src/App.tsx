import { useState } from 'react';
import { HabitFormModal } from './components/HabitFormModal';
import {
  MoonIcon,
  PlusIcon,
  SettingsIcon,
  SkipsIcon,
  StatsIcon,
  SunIcon,
  SyncIcon,
  TodayIcon,
} from './components/Icons';
import { useHabitStore, type SyncStatus } from './hooks/useHabitStore';
import { useTheme } from './hooks/useTheme';
import { SettingsScreen } from './screens/SettingsScreen';
import { SkipsScreen } from './screens/SkipsScreen';
import { StatsScreen } from './screens/StatsScreen';
import { TodayScreen } from './screens/TodayScreen';
import { formatTimeAgoIso } from './utils/format';

type TabId = 'today' | 'stats' | 'skips' | 'settings';

const TABS: ReadonlyArray<{
  id: TabId;
  label: string;
  shortLabel: string;
  title: string;
  icon: (props: { className?: string }) => JSX.Element;
}> = [
  { id: 'today', label: 'Сегодня', shortLabel: 'Сегодня', title: 'Сегодня', icon: TodayIcon },
  { id: 'stats', label: 'Статистика', shortLabel: 'Статистика', title: 'Статистика', icon: StatsIcon },
  { id: 'skips', label: 'Пропуски', shortLabel: 'Пропуски', title: 'Пропуски', icon: SkipsIcon },
  {
    id: 'settings',
    label: 'Привычки и настройки',
    shortLabel: 'Настройки',
    title: 'Привычки и настройки',
    icon: SettingsIcon,
  },
];

const SYNC_DOT_CLASS: Record<SyncStatus, string> = {
  idle: 'bg-slate-400 dark:bg-zinc-500',
  syncing: 'bg-sky-500 animate-pulse',
  ok: 'bg-emerald-500',
  offline: 'bg-amber-500',
  error: 'bg-red-500',
  unconfigured: 'bg-slate-400 dark:bg-zinc-500',
};

const SYNC_SHORT_LABEL: Record<SyncStatus, string> = {
  idle: 'Ожидание',
  syncing: 'Синхронизация...',
  ok: 'Онлайн',
  offline: 'Оффлайн',
  error: 'Ошибка синка',
  unconfigured: 'Не настроено',
};

export function App() {
  const store = useHabitStore();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [skipsPreselectedHabitId, setSkipsPreselectedHabitId] = useState<string | null>(null);
  const [showQuickCreate, setShowQuickCreate] = useState(false);

  const currentTab = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const handleOpenHabitSkips = (habitId: string) => {
    setSkipsPreselectedHabitId(habitId);
    setActiveTab('skips');
  };

  if (!store.isLoaded || !store.state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-zinc-950 text-sm text-slate-500 dark:text-zinc-400 safe-top safe-bottom">
        Загрузка...
      </div>
    );
  }

  return (
    <div className="app-shell bg-slate-100 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 overflow-x-hidden">
      {/* Фиксированный левый сайдбар на десктопе (>= 1024px) */}
      <aside
        aria-label="Боковая навигация"
        className="hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:w-60 z-30 bg-white dark:bg-zinc-900 border-r border-slate-200/90 dark:border-zinc-800"
      >
        <div className="px-5 pt-6 pb-5 flex items-center gap-2.5 border-b border-slate-100 dark:border-zinc-800/80">
          <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <TodayIcon className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-zinc-100 leading-tight truncate">
              Трекер привычек
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
              Локально и по LAN
            </div>
          </div>
        </div>

        <div className="p-3 flex-1 flex flex-col gap-4 overflow-y-auto">
          <button
            type="button"
            data-testid="sidebar-new-habit-btn"
            onClick={() => setShowQuickCreate(true)}
            className="touch-target w-full px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            <PlusIcon className="w-4 h-4" />
            <span>Новая привычка</span>
          </button>

          <nav className="space-y-1" aria-label="Основная навигация">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`nav-desktop-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`touch-target w-full px-3 py-2.5 rounded-xl text-sm font-medium flex items-center gap-2.5 text-left transition-colors ${
                    active
                      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-emerald-600 dark:text-emerald-400' : ''
                    }`}
                  />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Низ сайдбара: статус синка + переключатель темы */}
        <div className="p-3 border-t border-slate-100 dark:border-zinc-800/80 space-y-2">
          <div
            className="rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/80 dark:border-zinc-700/60 p-3 space-y-2"
            data-testid="sidebar-sync-block"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${SYNC_DOT_CLASS[store.syncStatus]}`} />
                <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200 truncate">
                  {SYNC_SHORT_LABEL[store.syncStatus]}
                </span>
              </div>
              <span className="text-[10px] text-slate-500 dark:text-zinc-400 shrink-0">
                LAN
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
              {formatTimeAgoIso(store.state.settings.last_sync_at)}
            </p>
            <button
              type="button"
              data-testid="sidebar-sync-btn"
              disabled={store.syncStatus === 'syncing'}
              onClick={() => void store.syncNow()}
              className="touch-target w-full px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors"
            >
              <SyncIcon
                className={`w-3.5 h-3.5 ${store.syncStatus === 'syncing' ? 'animate-spin' : ''}`}
              />
              <span>Синхронизировать</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="theme-toggle-btn"
            onClick={toggleTheme}
            className="touch-target w-full px-3 py-2 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-300 flex items-center justify-between transition-colors"
          >
            <span className="flex items-center gap-2">
              {isDark ? <MoonIcon className="w-4 h-4 text-sky-400" /> : <SunIcon className="w-4 h-4 text-amber-500" />}
              <span>{isDark ? 'Тёмная тема' : 'Светлая тема'}</span>
            </span>
            <span className="text-[11px] text-slate-400 dark:text-zinc-500">
              {isDark ? 'Вкл' : 'Выкл'}
            </span>
          </button>
        </div>
      </aside>

      {/* Мобильная и планшетная верхняя шапка (< 1024px) */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/95 dark:bg-zinc-900/95 border-b border-slate-200 dark:border-zinc-800 safe-top">
        <div className="max-w-5xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <TodayIcon className="w-4 h-4" />
            </span>
            <h1 className="text-base font-bold text-slate-900 dark:text-zinc-100 truncate">
              {currentTab.title}
            </h1>
          </div>

          <nav className="hidden md:flex items-center gap-1" aria-label="Навигация планшета">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`nav-tablet-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`touch-target px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                      : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="theme-toggle-mobile-btn"
              aria-label="Переключить тему"
              onClick={toggleTheme}
              className="touch-target flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300"
            >
              {isDark ? <SunIcon className="w-4 h-4 text-amber-400" /> : <MoonIcon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              data-testid="header-sync-btn"
              aria-label="Синхронизировать"
              onClick={() => void store.syncNow()}
              className={`touch-target flex items-center justify-center rounded-xl border shrink-0 transition-colors ${
                store.syncStatus === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : store.syncStatus === 'offline' || store.syncStatus === 'error'
                    ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
              }`}
            >
              <SyncIcon className={`w-4 h-4 ${store.syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Основная рабочая область */}
      <div className="lg:pl-60">
        <main className="max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 py-4 lg:py-6 min-w-0">
          {activeTab === 'today' && (
            <TodayScreen
              state={store.state}
              onToggleComplete={store.toggleCompleteHabit}
              onSaveQuantitative={store.saveQuantitativeLog}
              onSaveSkip={store.saveSkipLog}
              onDeleteLog={store.deleteLog}
              onCreateSkipTag={store.createSkipTag}
              onOpenNewHabit={() => setShowQuickCreate(true)}
            />
          )}

          {activeTab === 'stats' && (
            <StatsScreen
              state={store.state}
              isDark={isDark}
              onOpenHabitSkips={handleOpenHabitSkips}
            />
          )}

          {activeTab === 'skips' && (
            <SkipsScreen
              state={store.state}
              preselectedHabitId={skipsPreselectedHabitId}
              onClearPreselectedHabit={() => setSkipsPreselectedHabitId(null)}
              onSaveSkip={store.saveSkipLog}
              onDeleteLog={store.deleteLog}
              onCreateSkipTag={store.createSkipTag}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsScreen
              state={store.state}
              isNative={store.isNative}
              syncStatus={store.syncStatus}
              syncMessage={store.syncMessage}
              onCreateHabit={store.createHabit}
              onUpdateHabit={store.updateHabit}
              onToggleArchiveHabit={store.toggleArchiveHabit}
              onDeleteHabit={store.deleteHabit}
              onCreateSkipTag={store.createSkipTag}
              onUpdateSkipTag={store.updateSkipTag}
              onDeleteSkipTag={store.deleteSkipTag}
              onSetServerUrl={store.setServerUrl}
              onSyncNow={() => void store.syncNow()}
              onExportJson={store.exportJson}
              onImportJson={store.importJson}
              onUpdateUI={store.updateUIFromServer}
            />
          )}
        </main>
      </div>

      {/* Нижняя мобильная навигация (< 768px) */}
      <nav
        aria-label="Нижняя навигация"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-zinc-900/95 border-t border-slate-200 dark:border-zinc-800 safe-bottom"
      >
        <div className="grid grid-cols-4 h-16">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`nav-mobile-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] min-w-[40px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-full px-1">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {showQuickCreate && (
        <HabitFormModal
          onSave={(input) => {
            store.createHabit(input);
            setShowQuickCreate(false);
          }}
          onClose={() => setShowQuickCreate(false)}
        />
      )}
    </div>
  );
}

export default App;
