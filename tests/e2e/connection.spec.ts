import { expect, test } from '@playwright/test'
import { startServer, stopServer } from '../support/server'

// Each test starts or stops the real server and always leaves it stopped.
test.describe.configure({ timeout: 360_000 })
test.afterEach(async () => {
  await stopServer()
})

// The language step is a first-visit screen; these tests are about the connection, so the language is already chosen.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
})

const signIn = (page: import('@playwright/test').Page) => page.getByRole('heading', { name: 'Chat with the people you build with' })
const offline = (page: import('@playwright/test').Page) => page.getByRole('heading', { name: 'We can’t reach our server' })

test('reaches the server: the page loads and asks to sign in, with no sideways scroll', { tag: '@smoke' }, async ({ page }) => {
  await startServer()
  await page.goto('/')
  await expect(signIn(page)).toBeVisible()
  await expect(offline(page)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test('shows server offline with Try now, which works from the mouse and asks the server again', async ({ page }) => {
  await startServer()
  await stopServer()
  await page.goto('/')
  await expect(offline(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)

  const tryNow = page.getByRole('button', { name: 'Try now' })
  await expect(tryNow).toBeVisible()
  await expect(page.getByText(/Trying again in \d+ seconds?/)).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(tryNow).toBeFocused()

  const retried = page.waitForRequest((r) => r.url().endsWith('/api/v1/auth/refresh'))
  await tryNow.click()
  await retried
  await expect(offline(page)).toBeVisible()
})

test('recovers when the server comes back and Try now is pressed with the keyboard', async ({ page }) => {
  await startServer()
  await stopServer()
  await page.goto('/')
  await expect(offline(page)).toBeVisible()

  await startServer()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Try now' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(signIn(page)).toBeVisible()
})

test('recovers by itself, without any click, when the server comes back', async ({ page }) => {
  // The app's retry timer (12 seconds, web/src/session) runs on the page's clock: fast-forward it instead of waiting.
  await page.clock.install()
  await startServer()
  await stopServer()
  await page.goto('/')
  await expect(offline(page)).toBeVisible()

  await startServer()
  await page.clock.fastForward(13_000) // the next retry is due
  await expect(signIn(page)).toBeVisible({ timeout: 15_000 })
})

test('a server that accepts the request but never answers also ends in the offline screen', async ({ page }) => {
  await page.route('**/api/v1/auth/refresh', () => {}) // never answered, never closed
  await page.goto('/')
  await expect(offline(page)).toBeVisible({ timeout: 40_000 }) // the request gives up after 20 seconds
})
