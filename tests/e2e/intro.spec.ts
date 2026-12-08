import { expect, test, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { createSession } from '../support/supabase'

// The way in: steps that slide up on phones, the splash while the login check runs, and the Terms and Privacy pages.
test.describe.configure({ timeout: 360_000 })
test.beforeEach(() => startServer())

const SIGN_IN = 'Chat with the people you build with'
const heading = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 })

/** Counts the slides that really ran. Returns a check: so many so far on a phone, none on desktop. */
async function watchSlides(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { slides: number }
    w.slides = 0
    document.addEventListener('animationstart', (e) => e.animationName === 'step-up' && w.slides++)
  })
  const phone = page.viewportSize()!.width < 760
  return (n: number) => expect.poll(() => page.evaluate(() => (window as unknown as { slides: number }).slides)).toBe(phone ? n : 0)
}

test('phones slide each sign-in step up, desktop does not', async ({ page }) => {
  const slides = await watchSlides(page)
  await page.goto('/')
  await expect(heading(page, 'Choose your language')).toBeVisible()
  await slides(1)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(heading(page, SIGN_IN)).toBeVisible()
  await slides(2)
})

test('phones slide each setup step up, desktop does not', async ({ page, context }) => {
  const session = await createSession() // a new person, so setup shows
  try {
    await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
    await context.addCookies([{ name: '__Host-refresh', value: session.refreshToken, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }])
    const slides = await watchSlides(page)
    await page.goto('/')
    await expect(heading(page, 'Your profile')).toBeVisible()
    await slides(1)
    await page.getByLabel('Name').fill('Zed Tester') // editing must not replay the slide
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(heading(page, 'You’re in. What first?')).toBeVisible()
    await slides(2)
  } finally {
    await session.cleanUp()
  }
})

test('a step reached from the keyboard does not slide', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue' }).press('Enter')
  await expect(heading(page, SIGN_IN)).toBeVisible()
  await expect(page.locator('.card')).toHaveCSS('animation-name', 'none')
})

test('reduced motion: no slide and no fade', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route('**/api/v1/auth/refresh', async (r) => (await held, r.fulfill({ status: 401 })))
  await page.goto('/')
  await expect(page.locator('.splash-name')).toHaveCSS('animation-duration', '0s')
  release()
  await expect(heading(page, 'Choose your language')).toBeVisible()
  await expect(page.locator('.card')).toHaveCSS('animation-duration', '0s')
})

test('the splash shows the app name only while the login check runs', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route('**/api/v1/auth/refresh', async (r) => (await held, r.fulfill({ status: 401 })))
  await page.goto('/')
  await expect(page.locator('.splash-name')).toHaveText('Chat')
  release()
  await expect(heading(page, 'Choose your language')).toBeVisible()
  await expect(page.locator('.splash-name')).toHaveCount(0)
})

test('Terms and Privacy open from sign-in with the keyboard, and Back returns', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue' }).click()
  for (const [name, text] of [['Terms', /after 24 hours without use/], ['Privacy', /GitHub photo and username/]] as const) {
    const link = page.getByRole('link', { name })
    for (let i = 0; i < 12 && !(await link.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/' + name.toLowerCase())
    await expect(heading(page, name)).toBeFocused()
    await expect(page.getByText(text)).toBeVisible()
    await expect(page.getByText('Contact: see the GitHub repository')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('link', { name: 'Back' }).press('Enter')
    await expect(heading(page, SIGN_IN)).toBeVisible()
  }
})

for (const name of ['Terms', 'Privacy']) {
  test(`${name} opens from its address without a login, even while the server is slow`, async ({ page }) => {
    await page.route('**/api/v1/auth/refresh', () => {}) // never answered
    await page.goto('/' + name.toLowerCase())
    await expect(heading(page, name)).toBeVisible()
  })
}
