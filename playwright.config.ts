/**
 * UI tests (Playwright). Run: npm run test:ui
 *
 * The tests drive the real app in Chromium. A dev server already running on the
 * blocks dev port is reused; otherwise test/ui/global-setup.ts starts `npm run dev`
 * and global-teardown.ts stops it again. Set TEST_URL to test a deployed app.
 * First run on a machine: npx playwright install chromium
 */
import { readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const port: number = JSON.parse(readFileSync('package.json', 'utf-8')).blocks?.dev?.port ?? 3000;

export default defineConfig({
  testDir: 'test/ui',
  testMatch: '*.spec.ts',
  // The tests share one local backend (menu, orders, users), so run them one at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? 'github' : 'list',
  globalSetup: './test/ui/global-setup.ts',
  globalTeardown: './test/ui/global-teardown.ts',
  use: {
    baseURL: process.env.TEST_URL?.replace(/\/$/, '') ?? `http://localhost:${port}`,
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  outputDir: 'test-results',
});
