import { defineConfig } from '@playwright/test'
import { API_PORT } from './support/server'

const CI = !!process.env.CI

export default defineConfig({
  testDir: './e2e',
  // The tests share one server and start or stop it, so they must run one at a time.
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  globalSetup: './support/setup.ts',
  globalTeardown: './support/teardown.ts',
  use: {
    baseURL: 'http://localhost:5173',
    // Edge on this laptop; GitHub's Linux machines use Playwright's bundled Chromium.
    channel: CI ? undefined : 'msedge',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Pages: run at both widths. Realtime specs have no page, so they run once, in their own project.
    { name: '1440px', testIgnore: /realtime/, use: { viewport: { width: 1440, height: 900 } } },
    { name: '390px', testIgnore: /realtime/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'realtime', testMatch: /realtime.*\.spec\.ts/ },
  ],
  webServer: {
    command: 'npm run dev',
    cwd: '../web',
    url: 'http://localhost:5173',
    // Never reuse a dev server already running: it might proxy /api to the live server on 8080.
    reuseExistingServer: false,
    env: { API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
  },
})
