import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: {
    timeout: 8_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium-320',
      use: {
        browserName: 'chromium',
        viewport: { width: 320, height: 568 },
      },
    },
    {
      name: 'chromium-1280',
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'webkit-320',
      use: {
        browserName: 'webkit',
        viewport: { width: 320, height: 568 },
      },
    },
    {
      name: 'webkit-1280',
      use: {
        browserName: 'webkit',
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
