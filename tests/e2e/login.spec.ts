import { expect, test, type Page } from '@playwright/test'
import { wipeDemoAccounts } from '../support/demo'
import { startServer, stopServer } from '../support/server'

// Real Edge, the Vite dev server forwarding /api to the real test server, the real local Supabase.
// GitHub and Google cannot run here, so these use Alice (the demo login) and the pages around the provider redirect.
test.describe.configure({ timeout: 360_000 })
test.afterEach(async () => {
  await stopServer()
  wipeDemoAccounts()
})

const heading = (page: Page, name: string) => page.getByRole('heading', { name })
const SIGN_IN = 'Chat with the people you build with'

async function chooseEnglish(page: Page) {
  await page.goto('/')
  await expect(heading(page, 'Choose your language')).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(heading(page, SIGN_IN)).toBeVisible()
}

/** Remembers every access token the server hands out, so we can prove none of them is stored anywhere. */
function watchTokens(page: Page) {
  const tokens = new Set<string>()
  page.on('response', async (r) => {
    if (/\/auth\/(refresh|demo)$/.test(r.url()) && r.status() === 200) tokens.add((await r.json()).access_token)
  })
  return tokens
}

async function nothingSecretStored(page: Page, tokens: Set<string>) {
  expect(tokens.size).toBeGreaterThan(0)
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]))
  for (const t of tokens) expect(stored).not.toContain(t)
  expect(stored).not.toContain('eyJ') // no JWT of any kind
}

test("first visit: language step (device language preselected), then Alice's login survives a reload and a deep address, and logout ends it", async ({ page }) => {
  await startServer()
  const tokens = watchTokens(page)
  await page.goto('/')
  await expect(heading(page, 'Choose your language')).toBeVisible()
  await expect(page.getByRole('radio', { name: /English/ })).toBeChecked()
  await page.getByRole('button', { name: 'Continue' }).click()

  await page.getByRole('button', { name: 'Try as Alice' }).click()
  await expect(heading(page, 'Signed in as Alice')).toBeVisible()
  await nothingSecretStored(page, tokens)
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('chat.account')))!)).toEqual({ username: 'alice', provider: 'demo' })

  await page.reload()
  await expect(heading(page, 'Signed in as Alice')).toBeVisible()
  await nothingSecretStored(page, tokens)

  await page.goto('/chat/some-deep-address?x=1') // the page they wanted survives a reload
  await expect(heading(page, 'Signed in as Alice')).toBeVisible()
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/chat/some-deep-address?x=1')

  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(heading(page, SIGN_IN)).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('chat.account'))).toBeNull()
  await page.reload()
  await expect(heading(page, SIGN_IN)).toBeVisible() // still logged out, and not "session expired": logging out forgets you
  await expect(page.getByRole('button', { name: 'Try as Alice' })).toBeVisible()
  await nothingSecretStored(page, tokens)
})

test('logging out in one tab logs out the other', async ({ context, page }) => {
  await startServer()
  await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Try as Alice' }).click()
  await expect(heading(page, 'Signed in as Alice')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/')
  await expect(heading(other, 'Signed in as Alice')).toBeVisible()

  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(heading(page, SIGN_IN)).toBeVisible()
  await expect(heading(other, SIGN_IN)).toBeVisible()
})

test('a returning person whose session ended sees "session expired" and can continue', async ({ context, page }) => {
  await startServer()
  await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Try as Bob' }).click()
  await expect(heading(page, 'Signed in as Bob')).toBeVisible()

  await context.clearCookies() // the session is gone on the server side as far as the browser knows
  await page.reload()
  await expect(heading(page, 'Welcome back, bob')).toBeVisible()
  await expect(page.getByText('Your session ended')).toBeVisible()
  await page.getByRole('button', { name: /Continue as/ }).click()
  await expect(heading(page, 'Signed in as Bob')).toBeVisible()
})

test('waiting for GitHub: Cancel leaves sign-in usable, and so does the Back button after leaving', async ({ page }) => {
  await startServer()
  await chooseEnglish(page)

  // Hold the login request open: the browser has not left yet, so screen 03 stays up.
  await page.route('**/api/v1/auth/login/github*', (r) => r.fulfill({ status: 204 })) // 204: the browser stays on this page, as if still waiting
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await expect(page.getByRole('button', { name: /Waiting for GitHub/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeFocused()
  await page.unroute('**/api/v1/auth/login/github*')

  // Really leave for the provider (local Supabase has no GitHub, so it stops at Supabase), then come Back.
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await page.waitForURL(/127\.0\.0\.1:55321\/auth\/v1\/authorize/)
  await page.goBack()
  await expect(heading(page, SIGN_IN)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled()
})

test('a failed login comes back as /?login=failed: sign-in says which provider, and the marker leaves the address', async ({ page }) => {
  await startServer()
  await chooseEnglish(page)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await page.waitForURL(/127\.0\.0\.1:55321\/auth\/v1\/authorize/)

  // Pressing Cancel at the provider: it sends the browser back to the server, which sends it to the website with the marker.
  await page.goto('/api/v1/auth/callback?error=access_denied&error_description=do-not-show-this')
  await expect(page.getByRole('alert')).toContainText('Google sign-in didn’t finish')
  await expect(page.getByRole('button', { name: 'Try Google again' })).toBeVisible()
  expect(new URL(page.url()).search).toBe('')
  expect(await page.content()).not.toContain('do-not-show-this')

  await page.reload() // the notice was for that one visit
  await expect(heading(page, SIGN_IN)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})
