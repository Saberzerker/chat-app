import { defineConfig } from '@playwright/test'
import { askLocalSupabase } from './support/local'
import { API_PORT } from './support/server'

// The web server below starts before globalSetup, and the website is built with the local Supabase's address (for live delivery).
askLocalSupabase()

const CI = !!process.env.CI

export default defineConfig({
  testDir: './e2e',
  // The tests share one server and start or stop it, so they must run one at a time.
  workers: 1,
  // Chat tests run in real browsers on a busy laptop: give a check longer than the default 5 s.
  expect: { timeout: 10_000 },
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
    env: {
      API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`,
      VITE_SUPABASE_URL: process.env.E2E_API_URL!,
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.E2E_PUBLISHABLE_KEY!,
    },
  },
})
