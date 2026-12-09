import { defineConfig } from '@playwright/test'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { askLocalSupabase } from './support/local'
import { API_PORT } from './support/server'

// The web server below starts before globalSetup, and the website is built with the local Supabase's address (for live delivery).
askLocalSupabase()

const CI = !!process.env.CI

const config = defineConfig({
  testDir: './e2e',
  // Parallel specs (projects parallel-*) use only their own users. The rest share one server and the database, so
  // scripts/browser-tests.sh runs them after, with --workers=1.
  // The smoke set (npm run test:smoke) runs only the tests tagged @smoke; the stage-end run runs everything.
  grep: process.env.E2E_SMOKE ? /@smoke/ : undefined,
  workers: Number(process.env.E2E_WORKERS ?? 2), // 2 and 6 take about the same time here (288 s vs 276 s); 2 uses about 20 browsers, not 45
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
    // Parallel: each test makes its own people (support/people.ts) and never restarts the server or wipes shared data.
    // The Postgres Changes test changes the global Realtime publication, so it runs alone below.
    { name: 'parallel-1440', fullyParallel: true, testMatch: [/session\.spec\.ts/, /realtime-announce\.spec\.ts/, /realtime-privacy\.spec\.ts/, /realtime-chat-presence\.spec\.ts/, /realtime-rules-sql\.spec\.ts/, /chat\.spec\.ts/, /newchat\.spec\.ts/, /catchup\.spec\.ts/, /offline\.spec\.ts/, /login\.spec\.ts/, /csp\.spec\.ts/, /stage2\.spec\.ts/, /group\.spec\.ts/, /folders\.spec\.ts/, /groupedit\.spec\.ts/, /intro\.spec\.ts/, /receipts\.spec\.ts/, /demo\.spec\.ts/, /stage3\.spec\.ts/, /ticks\.spec\.ts/, /edit-delete\.spec\.ts/], grepInvert: /Postgres Changes/, use: { viewport: { width: 1440, height: 900 } } },
    { name: 'parallel-390', fullyParallel: true, testMatch: [/session\.spec\.ts/, /chat\.spec\.ts/, /newchat\.spec\.ts/, /catchup\.spec\.ts/, /offline\.spec\.ts/, /login\.spec\.ts/, /csp\.spec\.ts/, /stage2\.spec\.ts/, /group\.spec\.ts/, /folders\.spec\.ts/, /groupedit\.spec\.ts/, /intro\.spec\.ts/, /receipts\.spec\.ts/, /demo\.spec\.ts/, /stage3\.spec\.ts/, /ticks\.spec\.ts/, /edit-delete\.spec\.ts/, /phone-menu\.spec\.ts/, /room-tabs\.spec\.ts/], use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    // Serial (one worker, after the parallel ones): the specs that stop and restart the test server, and the global Realtime publication.
    { name: 'serial-1440', testMatch: [/connection\.spec\.ts/], use: { viewport: { width: 1440, height: 900 } } },
    { name: 'serial-390', testMatch: [/connection\.spec\.ts/], use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'serial-publication', testMatch: /realtime-privacy\.spec\.ts/, grep: /Postgres Changes/, use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    // The built website, as Vercel serves it (vite preview proxies /api like the dev server does).
    command: 'node ../tests/support/web-build.mjs && npm run preview -- --port 5173 --strictPort',
    cwd: '../web',
    url: 'http://localhost:5173',
    timeout: 180_000,
    // Never reuse a dev server already running: it might proxy /api to the live server on 8080.
    reuseExistingServer: false,
    env: {
      API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`,
      VITE_SUPABASE_URL: process.env.E2E_API_URL!,
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.E2E_PUBLISHABLE_KEY!,
    },
  },
})

// A spec file that no project matches would silently never run: fail the whole run instead.
const projects = config.projects ?? []
const e2e = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'e2e')
const orphans = readdirSync(e2e).filter((f) => f.endsWith('.spec.ts') && !projects.some((p) => (Array.isArray(p.testMatch) ? p.testMatch : [p.testMatch]).some((re) => re instanceof RegExp && re.test(f))))
if (orphans.length) throw new Error(`No project runs ${orphans.join(', ')}: add it to a testMatch in playwright.config.ts.`)

export default config
