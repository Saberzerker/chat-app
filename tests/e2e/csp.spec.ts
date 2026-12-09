import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { cspFromVercelJson, localRealtime, serveDist } from '../support/dist'
import { startServer } from '../support/server'
import { makeMember, removeMembers, skipSetup, type Member } from '../support/people'
import { expectInApp, logOut } from '../support/ui'

// The BUILT site, served with the exact headers from web/vercel.json (see support/dist.ts), in real Edge: every screen of the
// login flow must run with no console errors and no Content Security Policy violation.
test.describe.configure({ timeout: 360_000 })
let site: string
let closeSite: () => Promise<void>
const made: Member[] = []

// The web server in playwright.config.ts builds web/dist with the local Supabase's address, so this file does not rebuild it.
test.beforeAll(async () => {
  const served = await serveDist()
  site = served.site
  closeSite = served.close
  await startServer()
})
test.afterAll(async () => {
  await closeSite?.()
})
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

function watch(page: Page) {
  const problems: string[] = []
  // Edge logs every 401/503 answer as a console error by itself. Those two are answers the login design asks for (401: logged out,
  // 503: server busy), not bugs; any other console error or warning counts.
  const asked = /Failed to load resource: the server responded with a status of (401|503)/
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !asked.test(m.text()) && !localRealtime.test(m.text()) && problems.push(`console ${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
  // Cancel stops the login visit on purpose, so that one aborted request is expected.
  page.on('requestfailed', (r) => !r.url().includes('/auth/login/') && problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`))
  void page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`))
  })
  return problems
}

test('the document carries the policy from vercel.json, and every sign-in screen runs under it with no errors', async ({ page, context }) => {
  const problems = watch(page)
  const response = await page.goto(site + '/chat/deep/address')
  expect(response!.headers()['content-security-policy']).toBe(cspFromVercelJson())

  // 01 language, switched to Arabic (loads its own file; the layout does not mirror) and back
  await expect(page.getByRole('heading', { name: 'Choose your language' })).toBeVisible()
  await page.getByText('العربية', { exact: true }).click() // the row is a label around a hidden radio
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar') // the layout never mirrors (P-16)
  await expect(page.getByRole('heading', { name: 'اختر لغتك' })).toBeVisible()
  await page.getByText('Choose your language').or(page.getByText('اختر لغتك')).first().waitFor()
  await page.locator('label.lang-row').first().click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await page.getByRole('button', { name: 'Continue' }).click()

  // Terms and Privacy, and back
  for (const name of ['Terms', 'Privacy']) {
    await page.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
    await page.goBack()
  }

  // 02 sign in, 03 waiting (the login request is held open), cancel
  await expect(page.getByRole('heading', { name: 'Chat with the people you build with' })).toBeVisible()
  await page.route('**/api/v1/auth/login/github*', (r) => r.fulfill({ status: 204 })) // 204: the browser stays on this page, as if still waiting
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await expect(page.getByRole('button', { name: /Waiting for GitHub/ })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()

  // the fonts really came from our own address
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family))
  expect(fonts).toContain('Onest')

  // A signed-in person (the refresh cookie the server sets at login), then the placeholder, then log out
  const me = await makeMember('Alice')
  made.push(me)
  await skipSetup(context, me)
  await signIn(context, me)
  await page.reload()
  await expectInApp(page)
  expect(new URL(page.url()).pathname).toBe('/chat/deep/address')
  // the New menu and the New chat dialog/sheet (sheet position and drag use CSSOM styles, which the CSP allows)
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: /New chat/ }).click()
  await expect(page.getByRole('dialog', { name: 'New chat' })).toBeVisible()
  await expect(page.getByRole('combobox')).toBeFocused()
  await expect(page.locator('.nc-results[aria-busy="false"]')).toBeVisible() // let the suggestions finish: closing cancels a request in flight
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await logOut(page)
  await expect(page.getByRole('heading', { name: 'Chat with the people you build with' })).toBeVisible()
  expect(problems).toEqual([])
})

test('server offline (20) and session expired (05) run under the policy with no errors', async ({ page, context }) => {
  const problems = watch(page)
  await context.addInitScript(() => {
    localStorage.setItem('chat.language', 'en')
    localStorage.setItem('chat.account', JSON.stringify({ username: 'makarand-g', provider: 'github' }))
  })
  // Pretend the server is down: only this call is answered with 503.
  await page.route('**/api/v1/auth/refresh', (r) => r.fulfill({ status: 503, headers: { 'Retry-After': '2' } }))
  await page.goto(site)
  await expect(page.getByRole('heading', { name: 'We can’t reach our server' })).toBeVisible()
  await page.unroute('**/api/v1/auth/refresh')
  await page.getByRole('button', { name: 'Try now' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back, makarand-g' })).toBeVisible()
  expect(problems).toEqual([])
})

/** The refresh cookie the server sets at login, for this person (the browser then signs in by itself on load). */
// The site is on 127.0.0.1 here, so the cookie is given by the site's address, not localhost.
const signIn = (context: BrowserContext, m: Member) =>
  context.addCookies([{ name: '__Host-refresh', value: m.refreshToken, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }])
