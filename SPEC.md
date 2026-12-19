# SPEC: Local-First Habit Tracker (iOS 15 + Arch Linux)

## 1. Цель и жёсткие ограничения

Локальный трекер привычек, работающий оффлайн на двух устройствах:
1. **iPhone SE (1st gen, iOS 15, экран 320×568)** — тонкая нативная Swift-оболочка (`WKWebView`), устанавливается как unsigned `.ipa` через TrollStore.
2. **ПК на Arch Linux** — то же самое веб-приложение в браузере + локальный FastAPI-сервер на `0.0.0.0:8765`.

Синхронизация только по локальной сети (Wi-Fi / LAN), без облаков и проброса портов.

### Обязательные технические ограничения (НАРУШАТЬ ЗАПРЕЩЕНО)
- **Стек фронта:** React 18 + TypeScript + Vite + **Tailwind CSS v3.x** (СТРОГО `tailwindcss@^3.4`, НЕ v4!).
- **Совместимость с Safari 15 / iOS 15:**
  - В `frontend/vite.config.ts` обязательно задать `build: { target: 'safari15' }`.
  - Запрещены CSS-фичи из Safari 16+: CSS nesting, `color-mix()`, `@property`, `:has()`, container queries, `dvh` без fallback на `vh`.
  - Запрещены ES2023+ методы без полифиллов: `Array.prototype.toSorted`, `toReversed`, `toSpliced`, `findLast`, `Object.groupBy`, `structuredClone` (для копирования использовать явный клон/JSON).
- **Роутинг:** ЗАПРЕЩЁН `BrowserRouter` (ломается на кастомной схеме `app://localhost/`). Использовать навигацию через React-состояние (вкладки) или `HashRouter`.
- **Графики и UI:** ЗАПРЕЩЕНЫ тяжёлые UI-киты и чарты (MUI, AntD, Chakra, Recharts, Chart.js). Все графики и GitHub-style Heatmap рисовать чистым легковесным SVG прямо в React.
- **Адаптивность:** Mobile-first, на ширине **320px** — ноль горизонтального скролла (`scrollWidth <= innerWidth`), минимальная кликабельная зона 40×40px, учёт `env(safe-area-inset-top)` и `env(safe-area-inset-bottom)`. На десктопе (`>= 1024px`) — расширенная 2-колоночная сетка.
- **Язык интерфейса:** русский.
- **Даты:** все календарные даты (`date`, `created_at_date`) хранятся и считаются как локальная строка `"YYYY-MM-DD"`. ЗАПРЕЩЕНО получать локальную дату через `new Date().toISOString().slice(0, 10)` (даёт сдвиг суток из-за UTC).

---

## 2. Структура репозитория

```text
.
├── SPEC.md
├── frontend/
│   ├── src/
│   │   ├── domain/          # Чистая TS-логика (0 импортов React/DOM) + vitest
│   │   ├── storage/         # StorageAdapter (NativeBridge vs IndexedDB/localStorage)
│   │   ├── sync/            # Клиент синхронизации с /api/sync
│   │   ├── components/      # UI + чистые SVG-графики/Heatmap
│   │   └── screens/         # 4 вкладки приложения
│   ├── tests/e2e/           # Playwright-тесты (chromium + webkit)
│   └── vite.config.ts
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI, CORS, раздача frontend/dist, /api/sync, /api/ui-bundle
│   │   ├── db.py            # SQLite схема и транзакции
│   │   └── merge.py         # Серверная LWW-логика мерджа
│   ├── tests/               # pytest
│   └── pyproject.toml       # uv
├── ios/
│   ├── project.yml          # XcodeGen конфиг (НЕ генерировать .xcodeproj вручную)
│   └── HabitTracker/
│       ├── AppDelegate.swift
│       ├── MainViewController.swift
│       ├── AppSchemeHandler.swift
│       ├── NativeBridge.swift
│       ├── NotificationManager.swift
│       ├── UIBundleUpdater.swift
│       └── Resources/web/   # Заполняется в CI из frontend/dist
└── .github/workflows/build-ipa.yml
```

---

## 3. Контракты данных (Single Source of Truth)

Все сущности поддерживают мягкое удаление (`deleted_at`) и LWW-синхронизацию по `updated_at` (ISO-8601 UTC с миллисекундами, например `"2026-12-19T08:15:30.123Z"`).

```ts
export type ISOTimestamp = string; // UTC ISO-8601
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

export interface DatabaseState {
  schema_version: 1;
  habits: Habit[];
  skip_tags: SkipTag[];
  habit_logs: HabitLog[];
  settings: {
    server_url: string;            // Например "[http://192.168.1.50:8765](http://192.168.1.50:8765)"
    last_sync_at: ISOTimestamp | null;
  };
}
```

### Дефолтные теги пропусков (создаются при пустой базе с детерминированными ID, чтобы не дублировались при синке двух пустых устройств)
- `tag-sleep`: `"Недосып"`, `default_excused: false`
- `tag-sick`: `"Болезнь"`, `default_excused: true`
- `tag-overload`: `"Завал"`, `default_excused: false`
- `tag-laziness`: `"Лень"`, `default_excused: false`
- `tag-travel`: `"Дорога"`, `default_excused: false`

---

## 4. Доменная математика и эталонные кейсы

Весов и приоритетов у привычек нет — все привычки равнозначны.

### 4.1. Общая формула продуктивности
```text
productivity = effective_denominator > 0
  ? (completed / effective_denominator) * 100
  : null   // null = нейтральный период/день (не 0%, не тянет вниз среднее)
```

### 4.2. Правила по типам расписания в диапазоне `[from, to]` (относительно текущей даты `today`)
- Архивные (`archived === true`) и удалённые (`deleted_at !== null`) привычки: удалённые полностью игнорируются; архивные участвуют в статистике только за дни, когда они были активны или имеют логи, и не показываются в списке «Сегодня».
- Для каждой привычки эффективная дата старта в периоде: `max(from, habit.created_at_date)`, кроме случаев, когда у привычки есть явный лог раньше `created_at_date` (тогда учитывается этот день).
- **Количественные привычки:** факт выполнения определяется строго по `log.status === 'completed'` (например, `actual_value = 15` при `target_value = 20` и `status = 'completed'` считается полноценным выполнением `1/1`). В детальной карточке количественной привычки дополнительно считаются: `total_value` (сумма `actual_value` по выполненным дням) и `avg_value` (среднее `actual_value` по выполненным дням).
- **`daily` и `weekdays`:**
  - По каждому дню `d` из диапазона (где `d <= today` и `d >= start_date`):
    - Если привычка запланирована на `d`:
      - `log.status === 'excused'` -> день заморожен (`+0` в числитель, `+0` в знаменатель; `+1` в счётчик `excused`).
      - `log.status === 'completed'` -> `+1` в числитель, `+1` в знаменатель.
      - `log.status === 'skipped'` или лога нет -> `+0` в числитель, `+1` в знаменатель.
    - Если привычка НЕ запланирована на `d` (другой день недели для `weekdays`), но пользователь сделал её вне графика (`log.status === 'completed'`): `+1` в числитель, `+1` в знаменатель (не даёт превысить 100%).
- **`weekly_target` (N раз в неделю, ISO-неделя Пн–Вс):**
  - Если длина диапазона `< 7` дней (например, пресет `День`): не добавлять невыполненную недельную квоту в дневной знаменатель; если на день в диапазоне есть `log.status === 'completed'`, считать `+1` в числитель и `+1` в знаменатель. На экране «Сегодня» рядом с привычкой показывать счётчик `done/N на этой неделе` и помечать закрытой при `done >= N`.
  - Если длина диапазона `>= 7` дней (`Неделя`, `Месяц`, `3 мес`, `Год`, `Кастом >= 7 дней`): разбить на ISO-недели (Пн–Вс), которые пересекаются с `[from, to]` и не старше `created_at_date`:
    - **Завершённая неделя (`weekEnd < today`):**
      `denom = max(0, N - excusedInWeek)`
      `num = min(completedInWeek, denom)`
    - **Текущая незавершённая неделя (`weekStart <= today <= weekEnd`):**
      `done = min(completedInWeek, N)`
      `denom = done`, `num = done` (оставшиеся до воскресенья дни НЕ штрафуются заранее).

### 4.3. Эталонная таблица кейсов (ОБЯЗАТЕЛЬНО перенести в `vitest`)

| # | Сценарий | Ожидаемый результат |
|---|----------|---------------------|
| 1 | День: 4 `daily` привычки. 2 `completed`, 1 `skipped`, 1 `excused`. | `completed=2, denom=3, excused=1, productivity=66.67%` |
| 2 | День: 3 `daily` привычки, все 3 `excused`. | `completed=0, denom=0, excused=3, productivity=null` (нейтральный день) |
| 3 | Количественная «Медитация» (цель 20 мин): 3 дня, логи `20`, `15` (оба `completed`), 1 пропуск. | `productivity=66.67%`, `total_value=35`, `avg_value=17.5` |
| 4 | `weekdays` [1,3,5] (Пн/Ср/Пт) за полную неделю (7 дней): выполнена в Пн, Ср; пропущена в Пт. | `completed=2, denom=3, productivity=66.67%` (Вт/Чт/Сб/Вс не считаются пропусками) |
| 5 | `weekly_target = 3`: завершённая прошлая неделя, 2 `completed`, 1 `excused`. | `denom = max(0, 3-1) = 2`, `num = min(2, 2) = 2`, `productivity = 100%` |
| 6 | `weekly_target = 3`: завершённая прошлая неделя, 4 `completed`, 0 `excused`. | `denom = 3, num = 3, productivity = 100%` (кэп на 100%) |
| 7 | `weekly_target = 3`: текущая незавершённая неделя (сегодня вторник), 0 `completed`. | `denom = 0, num = 0, productivity = null` (не штрафует во вторник) |
| 8 | `weekly_target = 3`: текущая незавершённая неделя (сегодня среда), 1 `completed`. | `denom = 1, num = 1, productivity = 100%`, счётчик недели `1/3` |
| 9 | LWW-мердж: клиент A и клиент B создали лог для одной `(habit_id, date)` с разными `id`. У B `updated_at` новее. | Выживает лог B (`deleted_at = null`); лог A помечается `deleted_at = now` и возвращается в ответе синка. |
| 10 | LWW-мердж удаления: клиент A удалил привычку (`deleted_at != null`, `updated_at = T2`), у B она жива (`updated_at = T1 < T2`). | После мерджа привычка остаётся удалённой (`deleted_at != null`) на обоих устройствах. |

### 4.4. Периоды статистики (6 пресетов)
1. `day` — выбранный день (по умолчанию `today`).
2. `week` — последние 7 дней (`today - 6d` .. `today`).
3. `month` — последние 30 дней (`today - 29d` .. `today`).
4. `quarter` — последние 90 дней (`today - 89d` .. `today`).
5. `year` — последние 365 дней (`today - 364d` .. `today`).
6. `custom` — произвольный `[from, to]`, где `from <= to`.

---

## 5. Контракт бэкенда (`backend/`) и LAN-синхронизации

- Стек: Python 3.11+, `uv`, FastAPI, Uvicorn, встроенный `sqlite3` (параметризованный SQL, WAL mode).
- Слушает `0.0.0.0:8765` (переменные окружения: `HOST=0.0.0.0`, `PORT=8765`, `DB_PATH=./data/habits.db`, `FRONTEND_DIST=../frontend/dist`).
- **CORS:** разрешить `app://localhost`, `http://localhost:*`, `http://127.0.0.1:*` и локальные LAN origin (`allow_origin_regex=r"^(app://localhost|https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?)$"`), методы `GET, POST, OPTIONS`, заголовки `*`.

### Эндпоинты
1. **`GET /api/health`** -> `200 OK`: `{ "status": "ok", "server_time": "<ISO UTC>" }`
2. **`POST /api/sync`**
   - Request body:
     ```json
     {
       "habits": [ ... ],
       "skip_tags": [ ... ],
       "habit_logs": [ ... ]
     }
     ```
   - Логика (в одной SQLite-транзакции):
     - Мерджит каждую таблицу по `id` правилом LWW по `updated_at` (если `incoming.updated_at > existing.updated_at`, перезаписывает; если равны — оставляет существующую).
     - Для `habit_logs` после мерджа по `id` проверяет коллизии активных (`deleted_at IS NULL`) записей с одинаковой парой `(habit_id, date)`: побеждает запись с большим `updated_at` (при равенстве — с лексикографически большим `id`), проигравшим ставит `deleted_at = server_time` и `updated_at = server_time`.
   - Response `200 OK`:
     ```json
     {
       "server_time": "<ISO UTC>",
       "habits": [ ... ],
       "skip_tags": [ ... ],
       "habit_logs": [ ... ]
     }
     ```
3. **`GET /api/ui-bundle/manifest.json`**
   - Рекурсивно сканирует `FRONTEND_DIST` и возвращает:
     ```json
     {
       "bundle_hash": "<sha256 от отсортированного списка path:sha256>",
       "files": [
         { "path": "index.html", "sha256": "...", "size": 1234 },
         { "path": "assets/index-abc.js", "sha256": "...", "size": 56789 }
       ]
     }
     ```
4. **`GET /api/ui-bundle/{file_path:path}`**
   - Отдаёт файл из `FRONTEND_DIST` со строгой проверкой `resolved_path.is_relative_to(dist_root)` (иначе `403`/`404`, защита от path traversal `../`).
5. **`GET /` и статика**
   - Отдаёт собранный `FRONTEND_DIST` (на Arch достаточно открыть `http://localhost:8765`).

---

## 6. Контракт нативной iOS-оболочки (`ios/`) и JS-моста

Язык: **Swift**, UIKit + WebKit + UserNotifications + CryptoKit, `deploymentTarget: "15.0"`, ноль внешних CocoaPods/SPM-зависимостей.

### 6.1. `AppSchemeHandler` (`WKURLSchemeHandler`)
- Регистрируется на схему `"app"`. Веб-приложение открывается по `app://localhost/index.html`.
- При запросе `app://localhost/<path>` (пустой путь -> `index.html`):
  1. Сначала ищет файл в `Documents/web/<path>` (если существует маркер `Documents/web/.complete`).
  2. Иначе берёт встроенный файл из `Bundle.main` (`Resources/web/<path>`).
- Корректно выставляет MIME-типы (`.html`, `.js`, `.mjs`, `.css`, `.svg`, `.json`, `.png`, `.ico`, `.woff2`).

### 6.2. Протокол JS <-> Swift (`window.NativeBridge`)
Swift инжектит `WKUserScript` (`.atDocumentStart`), который создаёт `window.NativeBridge`:

- **Из JS в Swift:**
  ```js
  window.webkit.messageHandlers.nativeBridge.postMessage({
    callbackId: string,
    method: 'loadDB' | 'saveDB' | 'syncNotifications' | 'updateUI',
    payload: any
  });
  ```
- **Из Swift обратно в JS:**
  ```js
  window.__nativeBridgeResolve(callbackId, ok, dataOrErrorMessage);
  ```
- **Публичные Promise-методы на `window.NativeBridge`:**
  1. `isNative: true`
  2. `loadDB(): Promise<string | null>` — читает `Documents/db.json` (если файла нет — возвращает `null`).
  3. `saveDB(json: string): Promise<{ ok: true }>` — атомарная запись (`.atomic`) в `Documents/db.json`.
  4. `syncNotifications(items: NotificationItem[]): Promise<{ ok: boolean, granted: boolean, scheduled: number }>`
     ```ts
     interface NotificationItem {
       id: string;
       title: string;
       body: string;
       hour: number;            // 0..23
       minute: number;          // 0..59
       weekdays: number[] | null; // ISO: 1=Пн..7=Вс, null = ежедневно
     }
     ```
     **КРИТИЧЕСКОЕ ПРАВИЛО МАППИНГА ДНЕЙ НЕДЕЛИ В SWIFT:**
     В `UNCalendarNotificationTrigger` (Gregorian) `1 = Вс, 2 = Пн, ..., 7 = Сб`.
     Перевод из ISO (`1 = Пн .. 7 = Вс`) обязан идти строго по формуле:
     `let appleWeekday = (isoWeekday % 7) + 1`.
     Перед планированием вызывать `removeAllPendingNotificationRequests()`. Соблюдать жёсткий лимит iOS **не более 64** запланированных триггеров.
  5. `updateUI(serverBaseUrl: string): Promise<{ ok: boolean, bundleHash?: string, error?: string }>`
     - Качает `<serverBaseUrl>/api/ui-bundle/manifest.json`.
     - Создаёт чистую `Documents/web_tmp/`, качает все файлы из `files`, проверяет SHA-256 каждого файла через `CryptoKit.SHA256`.
     - Если хоть один файл не скачался или хэш не совпал — удаляет `web_tmp/` и возвращает `{ ok: false, error }`, НЕ трогая `Documents/web/`.
     - При 100% успехе записывает `web_tmp/.complete`, атомарно меняет `Documents/web/` на `web_tmp/` и перезагружает `WKWebView`.

### 6.3. `Info.plist` (через `ios/project.yml` для XcodeGen)
- `NSAppTransportSecurity`: `NSAllowsArbitraryLoads = true`, `NSAllowsLocalNetworking = true`.
- `NSLocalNetworkUsageDescription`: `"Приложению нужен доступ к локальной сети для синхронизации привычек с вашим ПК по Wi-Fi."`
- `UILaunchStoryboardName` или пустой LaunchScreen, чтобы приложение открывалось на весь экран SE (без чёрных полос совместимости).

### 6.4. `.github/workflows/build-ipa.yml`
- Раннер: `macos-15`.
- Триггеры: `workflow_dispatch` + `push` в `ios/**`.
- Шаги:
  1. `actions/checkout@v4`, `actions/setup-node@v4` (Node 20).
  2. Сборка фронта (`cd frontend && npm ci && npm run build`) и копирование `frontend/dist/*` в `ios/HabitTracker/Resources/web/`.
  3. `brew install xcodegen`, генерация `HabitTracker.xcodeproj` из `ios/project.yml`.
  4. `xcodebuild -project ios/HabitTracker.xcodeproj -scheme HabitTracker -configuration Release -sdk iphoneos -derivedDataPath ios/build CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""`.
  5. Упаковка `Payload/HabitTracker.app` -> `HabitTracker.ipa`.
  6. Загрузка артефакта через `actions/upload-artifact@v4`.

---

## 7. Экраны и UX (4 вкладки)

Нижняя навигация на мобильных (`< 768px`), верхняя/боковая панель на десктопе.

1. **«Сегодня»:**
   - Сверху компактная лента дат (7 дней + кнопки назад/вперёд + быстрый возврат на «Сегодня»).
   - Список привычек на выбранный день (плюс сворачиваемая секция «Не по расписанию сегодня» для `weekdays` в другие дни).
   - **Тап по чекбоксу:** 1-тап переключение `completed` (для `quantitative` подставляет `target_value`).
   - **Тап по значению `quantitative`:** компактная модалка/шторка ввода фактического числа (например `15`) + тумблер «Засчитать выполнение» (по умолчанию `true` при числе `> 0`).
   - **Кнопка «Пропуск»:** шторка выбора статуса (`Обычный пропуск` / `Уважительная причина`), мультивыбор тегов в 1 тап (выбор тега с `default_excused: true` авто-включает «Уважительную», но её можно переключить вручную), инлайн-создание нового тега `+ Тег`, необязательное поле комментария.
   - Для `weekly_target`: бейдж `done/N на этой неделе`.
2. **«Статистика»:**
   - 6 переключателей периода (`День`, `Неделя`, `Месяц`, `3 мес`, `Год`, `Кастом` с двумя `<input type="date">`).
   - KPI-карточки: общий `% продуктивности` (или `—` если `null`), выполнено / пропущено / уважительных.
   - Чистый SVG-график динамики продуктивности по периоду.
   - Чистый SVG Heatmap (как GitHub) с фильтром «Все привычки» или одна выбранная.
   - Список привычек с личным `%`; клик открывает детальную карточку привычки (для `quantitative` — сумма, среднее, SVG-график факта с линией цели `target_value`, плюс кнопка перехода к её пропускам).
3. **«Пропуски»:**
   - Фильтры: мультиселект привычек («Все», одна, несколько на выбор), период (те же пресеты + кастом), тип (`Все / Обычные / Уважительные`).
   - Аналитика сверху: топ тегов причин с количеством и долей в `%`.
   - Хронологическая лента пропусков снизу: дата, привычка, бейдж статуса, теги, комментарий, кнопки редактировать/удалить.
4. **«Привычки и настройки»:**
   - Полный CRUD привычек (создать, редактировать, архивировать, удалить) + настройка типа, цели, расписания, напоминаний.
   - Управление тегами причин (создать, переименовать, `default_excused`, удалить).
   - Блок LAN-синхронизации: поле адреса сервера (в браузере по умолчанию `window.location.origin`), кнопка «Синхронизировать сейчас», статус последнего синка / оффлайна. Автосинк при старте и `visibilitychange` с таймаутом 3 сек без назойливых ошибок в оффлайне.
   - Кнопка «Обновить UI с ПК» (видна/активна при `window.NativeBridge?.isNative`, с отображением статуса).
   - Экспорт и импорт базы в JSON.

---

## 8. Глобальные критерии приёмки (Definition of Done)

- `npx tsc --noEmit` — 0 ошибок.
- `npm run build` — успешная сборка под `safari15`, в `package.json` строго Tailwind v3.
- `vitest` — 100% зелёные тесты, покрывающие все 10 эталонных кейсов из раздела 4.3.
- `pytest` — 100% зелёные тесты бэкенда (`/api/sync`, коллизии, CORS `app://localhost`, `/api/ui-bundle` и path traversal).
- `playwright` — 100% зелёные E2E-тесты в **Chromium и WebKit**, на вьюпортах **320×568** и **1280×800**, при **0 `console.error`**, **0 `pageerror`**, **0 HTTP-ошибок >= 400** и **0 горизонтального переполнения на 320px**.
