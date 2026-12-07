import { defineConfig } from '@playwright/test'

const CI = !!process.env.CI

export default defineConfig({
  testDir: './e2e',
  // The tests share one server and start or stop it, so they must run one at a time.
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  globalTeardown: './support/teardown.ts',
  use: {
    baseURL: 'http://localhost:5173',
    // Edge on this laptop; GitHub's Linux machines use Playwright's bundled Chromium.
    channel: CI ? undefined : 'msedge',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: '1440px', use: { viewport: { width: 1440, height: 900 } } },
    { name: '390px', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: 'npm run dev',
    cwd: '../web',
    url: 'http://localhost:5173',
    reuseExistingServer: !CI,
  },
})
