import { expect, test } from '@playwright/test'
import { startServer, stopServer } from '../support/server'

// Each test starts or stops the real server and always leaves it stopped.
test.describe.configure({ timeout: 360_000 })
test.afterEach(async () => {
  await stopServer()
})

test('shows connected while the server is running', async ({ page }) => {
  await startServer()
  await page.goto('/')
  const status = page.getByRole('status')
  await expect(status).toHaveText('Broken on purpose')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
})

test('shows server offline with a Retry button, and Retry works from the mouse', async ({ page }) => {
  await startServer()
  await stopServer()
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Server offline')

  const retry = page.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(retry).toBeFocused()

  const retried = page.waitForRequest((r) => r.url().endsWith('/api/v1/health'))
  await retry.click()
  await retried
  await expect(page.getByRole('status')).toHaveText('Server offline')
})

test('recovers when the server comes back and Retry is pressed with the keyboard', async ({ page }) => {
  await startServer()
  await stopServer()
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Server offline')

  await startServer()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Retry' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toHaveText('Connected')
})
