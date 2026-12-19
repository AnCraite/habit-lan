import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '../..');
const BACKEND_ROOT = path.resolve(FRONTEND_ROOT, '../backend');
const DIST_DIR = path.resolve(FRONTEND_ROOT, 'dist');

interface RunningServer {
  baseUrl: string;
  dbPath: string;
  tmpDir: string;
  stop: () => Promise<void>;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Failed to get free port')));
      }
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        return;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`FastAPI server did not become ready at ${baseUrl}`);
}

async function startBackendServer(): Promise<RunningServer> {
  const port = await getFreePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'habit-lan-e2e-'));
  const dbPath = path.join(tmpDir, 'habits.db');
  const baseUrl = `http://127.0.0.1:${port}`;

  const proc: ChildProcess = spawn(
    'uv',
    ['run', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(port)],
    {
      cwd: BACKEND_ROOT,
      env: {
        ...process.env,
        DB_PATH: dbPath,
        FRONTEND_DIST: DIST_DIR,
      },
      stdio: 'pipe',
    }
  );

  let stderrBuf = '';
  proc.stderr?.on('data', (chunk) => {
    stderrBuf += String(chunk);
  });

  try {
    await waitForHealth(baseUrl);
  } catch (err) {
    proc.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw new Error(`${String(err)}\n${stderrBuf}`);
  }

  return {
    baseUrl,
    dbPath,
    tmpDir,
    stop: async () => {
      if (!proc.killed) {
        proc.kill('SIGTERM');
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            if (!proc.killed) proc.kill('SIGKILL');
            resolve();
          }, 3000);
          proc.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

interface PageGuards {
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: string[];
  assertClean: () => void;
}

function attachErrorGuards(page: Page): PageGuards {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const httpErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      httpErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return {
    consoleErrors,
    pageErrors,
    httpErrors,
    assertClean: () => {
      expect(consoleErrors, `console.error detected: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `pageerror detected: ${pageErrors.join('; ')}`).toEqual([]);
      expect(httpErrors, `HTTP >= 400 detected: ${httpErrors.join('; ')}`).toEqual([]);
    },
  };
}

async function navTo(page: Page, tab: 'today' | 'stats' | 'skips' | 'settings') {
  const width = page.viewportSize()?.width ?? 1280;
  const testId =
    width < 768
      ? `nav-mobile-${tab}`
      : width < 1024
        ? `nav-tablet-${tab}`
        : `nav-desktop-${tab}`;
  await page.getByTestId(testId).click();
}

async function triggerSync(page: Page) {
  const width = page.viewportSize()?.width ?? 1280;
  const testId = width >= 1024 ? 'sidebar-sync-btn' : 'header-sync-btn';
  await page.getByTestId(testId).click();
}

async function assertNoHorizontalOverflow(page: Page) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    dims.scrollWidth,
    `Horizontal overflow: scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`
  ).toBeLessThanOrEqual(dims.innerWidth);
}

function getLocalDateStr(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function createHabitViaUI(
  page: Page,
  opts: {
    title: string;
    type?: 'binary' | 'quantitative';
    target?: string;
    unit?: string;
    schedule?: 'daily' | 'weekdays' | 'weekly_target';
    weekdays?: number[];
    weeklyTarget?: string;
    reminderTime?: string;
  }
) {
  await page.getByTestId('create-habit-btn').click();
  await page.getByTestId('habit-title-input').fill(opts.title);

  if (opts.type === 'quantitative') {
    await page.getByTestId('habit-type-quantitative').click();
    if (opts.target !== undefined) {
      await page.getByTestId('habit-target-input').fill(opts.target);
    }
    if (opts.unit !== undefined) {
      await page.getByTestId('habit-unit-input').fill(opts.unit);
    }
  } else {
    await page.getByTestId('habit-type-binary').click();
  }

  const sched = opts.schedule ?? 'daily';
  await page.getByTestId(`habit-schedule-${sched}`).click();

  if (sched === 'weekdays' && opts.weekdays) {
    // Uncheck defaults [1,3,5] first then select desired
    for (const day of [1, 2, 3, 4, 5, 6, 7]) {
      const btn = page.getByTestId(`habit-weekday-${day}`);
      const cls = (await btn.getAttribute('class')) ?? '';
      const isSelected = cls.includes('bg-emerald-100');
      const shouldSelect = opts.weekdays.includes(day);
      if (isSelected !== shouldSelect) {
        await btn.click();
      }
    }
  }

  if (sched === 'weekly_target' && opts.weeklyTarget) {
    await page.getByTestId('habit-weekly-target-select').selectOption(opts.weeklyTarget);
  }

  if (opts.reminderTime) {
    await page.getByTestId('habit-reminder-toggle').check();
    await page.getByTestId('habit-reminder-time').fill(opts.reminderTime);
  }

  await page.getByTestId('habit-save-btn').click();
  await expect(page.getByTestId('habit-form-modal')).toBeHidden();
}

test.describe('Habit Tracker E2E', () => {
  test('1–5. CRUD, Today tracking, Skips/excused math, Stats (6 periods + SVG), Skips filters & 320px overflow', async ({
    page,
  }) => {
    const server = await startBackendServer();
    const guards = attachErrorGuards(page);

    try {
      await page.goto(server.baseUrl, { waitUntil: 'networkidle' });
      const isMobile = (page.viewportSize()?.width ?? 1280) < 768;

      await assertNoHorizontalOverflow(page);

      // 1) CRUD привычек всех 4 видов
      await navTo(page, 'settings');
      await assertNoHorizontalOverflow(page);

      await createHabitViaUI(page, { title: 'Зарядка', type: 'binary', schedule: 'daily' });
      await createHabitViaUI(page, {
        title: 'Медитация',
        type: 'quantitative',
        target: '20',
        unit: 'мин',
        schedule: 'daily',
        reminderTime: '08:30',
      });
      await createHabitViaUI(page, {
        title: 'Бег',
        type: 'binary',
        schedule: 'weekdays',
        weekdays: [1, 3, 5],
      });
      await createHabitViaUI(page, {
        title: 'Зал',
        type: 'binary',
        schedule: 'weekly_target',
        weeklyTarget: '3',
      });
      await createHabitViaUI(page, {
        title: 'Временная',
        type: 'binary',
        schedule: 'daily',
      });

      // Edit
      await page.getByTestId('edit-habit-Временная').click();
      await page.getByTestId('habit-title-input').fill('Удаляемая');
      await page.getByTestId('habit-save-btn').click();
      await expect(page.getByTestId('settings-habit-Удаляемая')).toBeVisible();

      // Delete
      await page.getByTestId('delete-habit-Удаляемая').click();
      await expect(page.getByTestId('settings-habit-Удаляемая')).toBeHidden();

      // Also create a 3rd daily binary habit so excused math is super crisp:
      // Зарядка (completed) + Медитация (completed 15 мин) + Чтение (skipped) + Витамины (excused) => 2/3 = 66.67%
      await createHabitViaUI(page, { title: 'Чтение', type: 'binary', schedule: 'daily' });
      await createHabitViaUI(page, { title: 'Витамины', type: 'binary', schedule: 'daily' });

      if (isMobile) await assertNoHorizontalOverflow(page);

      // 2) «Сегодня»: 1-tap отметка, ввод 15 мин для Медитации, отметка за вчера, reload
      await navTo(page, 'today');
      if (isMobile) await assertNoHorizontalOverflow(page);

      await page.getByTestId('toggle-complete-Зарядка').click();
      await page.getByTestId('quant-value-btn-Медитация').click();
      await page.getByTestId('quantitative-value-input').fill('15');
      await expect(page.getByTestId('quantitative-completed-toggle')).toBeChecked();
      await page.getByTestId('quantitative-save-btn').click();
      await expect(page.getByTestId('quant-value-btn-Медитация')).toContainText('15 / 20 мин');

      // 3) Пропуски: обычный с новым тегом и комментарием + «Болезнь» (авто-уважительная)
      await page.getByTestId('skip-btn-Чтение').click();
      await page.getByTestId('skip-add-tag-toggle').click();
      await page.getByTestId('skip-new-tag-input').fill('Поздний созвон');
      await page.getByTestId('skip-new-tag-save').click();
      await page.getByTestId('skip-comment-input').fill('Работал до полуночи');
      await page.getByTestId('skip-save-btn').click();

      await page.getByTestId('skip-btn-Витамины').click();
      await page.getByTestId('skip-tag-tag-sick').click();
      // Auto-toggle of 'Уважительная причина'
      await expect(page.getByTestId('skip-status-excused')).toHaveClass(/bg-sky-500/);
      await page.getByTestId('skip-save-btn').click();

      // Verify exact daily stats excluding excused from denominator (2 completed / 3 denom = 66.67%, excused = 1)
      await expect(page.getByTestId('today-completed-count')).toHaveText('2/3');
      await expect(page.getByTestId('today-excused-count')).toHaveText('1');
      await expect(page.getByTestId('today-productivity')).toHaveText('66.67%');

      // Mark yesterday
      const yesterday = getLocalDateStr(-1);
      await page.getByTestId(`date-chip-${yesterday}`).click();
      await page.getByTestId('toggle-complete-Зарядка').click();
      await expect(page.getByTestId('today-completed-count')).toContainText('1/');

      // Reload & verify persistence
      await triggerSync(page);
      await page.waitForTimeout(300);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('quant-value-btn-Медитация')).toContainText('15 / 20 мин');
      await expect(page.getByTestId('today-productivity')).toHaveText('66.67%');
      await expect(page.getByTestId('today-skipped-count')).toHaveText('1');
      await page.getByTestId(`date-chip-${yesterday}`).click();
      await expect(page.getByTestId('today-completed-count')).toContainText('1/');
      await page.getByTestId('jump-today-btn').click();

      // Verify sidebar quick create and theme toggle persistence on desktop
      if (!isMobile) {
        await expect(page.getByTestId('sidebar-new-habit-btn')).toBeVisible();
        await page.getByTestId('theme-toggle-btn').click();
        await expect(page.locator('html')).toHaveClass(/\bdark\b/);
        await page.reload({ waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveClass(/\bdark\b/);
        await page.getByTestId('theme-toggle-btn').click();
        await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
      } else {
        await page.getByTestId('theme-toggle-mobile-btn').click();
        await expect(page.locator('html')).toHaveClass(/\bdark\b/);
        await page.getByTestId('theme-toggle-mobile-btn').click();
        await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
      }

      // 4) «Статистика»: 6 периодов, SVG-график, SVG Heatmap, карточка «Медитации» (15 мин)
      await navTo(page, 'stats');
      await assertNoHorizontalOverflow(page);

      for (const preset of ['day', 'week', 'month', 'quarter', 'year'] as const) {
        await page.getByTestId(`stats-period-${preset}`).click();
        await expect(page.getByTestId('productivity-chart')).toBeVisible();
        await expect(page.getByTestId('habit-heatmap')).toBeVisible();
        await assertNoHorizontalOverflow(page);
      }

      // Custom period
      await page.getByTestId('stats-period-custom').click();
      await page.getByTestId('stats-period-custom-from').fill(yesterday);
      await page.getByTestId('stats-period-custom-to').fill(getLocalDateStr(0));
      await expect(page.getByTestId('productivity-chart')).toBeVisible();
      if (isMobile) await assertNoHorizontalOverflow(page);

      // Meditation detail card (15 мин)
      await page.getByTestId('stats-habit-row-Медитация').click();
      await expect(page.getByTestId('habit-detail-modal')).toBeVisible();
      await expect(page.getByTestId('detail-total-value')).toContainText('15 мин');
      await expect(page.getByTestId('detail-avg-value')).toContainText('15 мин');
      await expect(page.getByTestId('quantitative-chart')).toBeVisible();
      await page.getByTestId('habit-detail-modal').getByRole('button', { name: 'Закрыть' }).first().click();

      // 5) «Пропуски»: фильтр по одной привычке, мультивыбор 2 привычек, «Все привычки», топ тегов и комменты
      await navTo(page, 'skips');
      if (isMobile) await assertNoHorizontalOverflow(page);

      await expect(page.getByTestId('skips-total-count')).toContainText('Всего: 2');
      await expect(page.getByTestId('skips-top-tags')).toContainText('Поздний созвон');
      await expect(page.getByTestId('skips-top-tags')).toContainText('Болезнь');
      await expect(page.getByTestId('skips-feed')).toContainText('Работал до полуночи');

      // Single habit filter
      await page.getByTestId('skips-habit-filter-Чтение').click();
      await expect(page.getByTestId('skips-total-count')).toContainText('Всего: 1');
      await expect(page.getByTestId('skips-feed')).toContainText('Работал до полуночи');

      // Multi-select 2 habits
      await page.getByTestId('skips-habit-filter-Витамины').click();
      await expect(page.getByTestId('skips-total-count')).toContainText('Всего: 2');

      // All habits
      await page.getByTestId('skips-habit-filter-all').click();
      await expect(page.getByTestId('skips-total-count')).toContainText('Всего: 2');

      if (isMobile) await assertNoHorizontalOverflow(page);

      guards.assertClean();
    } finally {
      await server.stop();
    }
  });

  test('6. Two-client LAN sync with NativeBridge mock (loadDB, saveDB, syncNotifications, updateUI) and conflict resolution', async ({
    browser,
  }) => {
    const server = await startBackendServer();
    const viewport = test.info().project.use.viewport ?? { width: 1280, height: 800 };

    const contextA: BrowserContext = await browser.newContext({ viewport });
    const contextB: BrowserContext = await browser.newContext({ viewport });

    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const guardsA = attachErrorGuards(pageA);
    const guardsB = attachErrorGuards(pageB);

    try {
      // Inject NativeBridge mock into Client A (simulating iOS WKWebView)
      await pageA.addInitScript(() => {
        const w = window as unknown as Record<string, unknown>;
        const state = {
          dbJson: null as string | null,
          calls: {
            loadDB: 0,
            saveDB: 0,
            syncNotifications: 0,
            updateUI: 0,
          },
          lastNotifications: [] as unknown[],
          lastUpdateUrl: null as string | null,
        };
        w.__bridgeMock = state;
        w.NativeBridge = {
          isNative: true,
          async loadDB() {
            state.calls.loadDB += 1;
            return state.dbJson;
          },
          async saveDB(json: string) {
            state.calls.saveDB += 1;
            state.dbJson = json;
            return { ok: true };
          },
          async syncNotifications(items: unknown[]) {
            state.calls.syncNotifications += 1;
            state.lastNotifications = items;
            return { ok: true, granted: true, scheduled: items.length };
          },
          async updateUI(serverBaseUrl: string) {
            state.calls.updateUI += 1;
            state.lastUpdateUrl = serverBaseUrl;
            return { ok: true, bundleHash: 'deadbeef1234567890' };
          },
        };
      });

      // Seed Client A offline habits
      await pageA.goto(server.baseUrl, { waitUntil: 'networkidle' });
      await navTo(pageA, 'settings');
      await createHabitViaUI(pageA, {
        title: 'Общая привычка',
        type: 'binary',
        schedule: 'daily',
        reminderTime: '09:15',
      });
      await createHabitViaUI(pageA, { title: 'Удалить с A', type: 'binary', schedule: 'daily' });
      await createHabitViaUI(pageA, { title: 'Только на A', type: 'binary', schedule: 'daily' });

      // Sync A -> server so B starts from shared baseline
      await pageA.getByTestId('sync-now-btn').click();
      await expect(pageA.getByTestId('sync-status-block')).toContainText('Синхронизировано');

      // Check NativeBridge calls on A
      const bridgeAfterSeed = await pageA.evaluate(
        () => (window as unknown as { __bridgeMock: Record<string, unknown> }).__bridgeMock
      );
      expect((bridgeAfterSeed.calls as { loadDB: number }).loadDB).toBeGreaterThanOrEqual(1);
      expect((bridgeAfterSeed.calls as { saveDB: number }).saveDB).toBeGreaterThanOrEqual(1);
      expect((bridgeAfterSeed.calls as { syncNotifications: number }).syncNotifications).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(bridgeAfterSeed.lastNotifications)).toBe(true);
      expect((bridgeAfterSeed.lastNotifications as Array<{ title: string }>).some((n) => n.title === 'Общая привычка')).toBe(true);

      // Test updateUI button on A (visible because isNative === true)
      await pageA.getByTestId('update-ui-btn').click();
      await expect(pageA.getByTestId('update-ui-status')).toContainText('deadbeef');
      const bridgeAfterUpdate = await pageA.evaluate(
        () => (window as unknown as { __bridgeMock: { calls: { updateUI: number } } }).__bridgeMock
      );
      expect(bridgeAfterUpdate.calls.updateUI).toBe(1);

      // Client B (PC browser) loads from server
      await pageB.goto(server.baseUrl, { waitUntil: 'networkidle' });
      await navTo(pageB, 'settings');
      await expect(pageB.getByTestId('settings-habit-Общая привычка')).toBeVisible();
      await expect(pageB.getByTestId('settings-habit-Удалить с A')).toBeVisible();

      // Now make divergent edits:
      // 1) A deletes 'Удалить с A'
      await pageA.getByTestId('delete-habit-Удалить с A').click();
      await expect(pageA.getByTestId('settings-habit-Удалить с A')).toBeHidden();

      // 2) Wait slightly so B's edit has strictly newer timestamp
      await pageB.waitForTimeout(50);

      // 3) B edits 'Общая привычка' -> 'Общая (с ПК)' and creates 'Только на B'
      await pageB.getByTestId('edit-habit-Общая привычка').click();
      await pageB.getByTestId('habit-title-input').fill('Общая (с ПК)');
      await pageB.getByTestId('habit-save-btn').click();
      await createHabitViaUI(pageB, { title: 'Только на B', type: 'binary', schedule: 'daily' });

      // Also A creates conflicting edit on earlier timestamp? (We want B newer to win)
      // Sync A then B then A again -> both converge identically
      await pageA.getByTestId('sync-now-btn').click();
      await expect(pageA.getByTestId('sync-status-block')).toContainText('Синхронизировано');

      await pageB.getByTestId('sync-now-btn').click();
      await expect(pageB.getByTestId('sync-status-block')).toContainText('Синхронизировано');

      await pageA.getByTestId('sync-now-btn').click();
      await expect(pageA.getByTestId('sync-status-block')).toContainText('Синхронизировано');

      for (const p of [pageA, pageB]) {
        await expect(p.getByTestId('settings-habit-Общая (с ПК)')).toBeVisible();
        await expect(p.getByTestId('settings-habit-Только на A')).toBeVisible();
        await expect(p.getByTestId('settings-habit-Только на B')).toBeVisible();
        await expect(p.getByTestId('settings-habit-Удалить с A')).toBeHidden();
      }

      guardsA.assertClean();
      guardsB.assertClean();
    } finally {
      await contextA.close();
      await contextB.close();
      await server.stop();
    }
  });

  test('7. Export and import JSON backup', async ({ browser }) => {
    const server1 = await startBackendServer();
    const server2 = await startBackendServer();
    const viewport = test.info().project.use.viewport ?? { width: 1280, height: 800 };

    const ctx1 = await browser.newContext({ viewport, acceptDownloads: true });
    const ctx2 = await browser.newContext({ viewport });
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    const guards1 = attachErrorGuards(page1);
    const guards2 = attachErrorGuards(page2);

    try {
      await page1.goto(server1.baseUrl, { waitUntil: 'networkidle' });
      await navTo(page1, 'settings');
      await createHabitViaUI(page1, {
        title: 'Бэкап привычка',
        type: 'quantitative',
        target: '10',
        unit: 'км',
        schedule: 'daily',
      });
      await navTo(page1, 'today');
      await page1.getByTestId('toggle-complete-Бэкап привычка').click();
      await navTo(page1, 'settings');

      const [download] = await Promise.all([
        page1.waitForEvent('download'),
        page1.getByTestId('export-json-btn').click(),
      ]);
      const backupPath = path.join(server1.tmpDir, 'backup.json');
      await download.saveAs(backupPath);
      const rawJson = fs.readFileSync(backupPath, 'utf-8');
      const parsed = JSON.parse(rawJson) as { schema_version: number; habits: Array<{ title: string }> };
      expect(parsed.schema_version).toBe(1);
      expect(parsed.habits.some((h) => h.title === 'Бэкап привычка')).toBe(true);

      // Import into clean second browser context backed by empty server2
      await page2.goto(server2.baseUrl, { waitUntil: 'networkidle' });
      await navTo(page2, 'settings');
      await page2.getByTestId('import-json-input').setInputFiles(backupPath);
      await expect(page2.getByTestId('json-status')).toContainText('База успешно импортирована');
      await expect(page2.getByTestId('settings-habit-Бэкап привычка')).toBeVisible();

      await navTo(page2, 'today');
      await expect(page2.getByTestId('quant-value-btn-Бэкап привычка')).toContainText('10 / 10 км');
      await expect(page2.getByTestId('today-productivity')).toHaveText('100%');

      guards1.assertClean();
      guards2.assertClean();
    } finally {
      await ctx1.close();
      await ctx2.close();
      await server1.stop();
      await server2.stop();
    }
  });
});
