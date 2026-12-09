import { expect, test, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { makeMember, removeMembers, skipSetup, type Member } from '../support/people'
import { expectInApp, logOut } from '../support/ui'
import { apiPort } from '../support/local'

const authorizeUrl = new RegExp(`127\\.0\\.0\\.1:${apiPort()}/auth/v1/authorize`)

// Real Edge, the Vite dev server forwarding /api to the real test server, the real local Supabase.
// GitHub and Google cannot run here, so these use a fresh person's refresh cookie (what the server sets at login) and the
// pages around the provider redirect. The one-click demo login is tested in demo.spec.ts.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name })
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

/** The refresh cookie the server sets at login, for this person. */
const signedInAs = (m: Member) => [{ name: '__Host-refresh', value: m.refreshToken, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' as const }]

test('first visit: language step (device language preselected), then a signed-in person survives a reload and a deep address, and logout ends it', { tag: '@smoke' }, async ({ page, context }) => {
  await startServer()
  const me = await makeMember('Alice')
  made.push(me)
  await skipSetup(page.context(), me)
  const tokens = watchTokens(page)
  await page.goto('/')
  await expect(heading(page, 'Choose your language')).toBeVisible()
  await expect(page.getByRole('radio', { name: /English/ })).toBeChecked()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(heading(page, SIGN_IN)).toBeVisible()
  // the refresh cookie the server sets at login: a reload signs the person in
  await context.addCookies(signedInAs(me))
  await page.reload()
  await expectInApp(page)
  await nothingSecretStored(page, tokens)

  await page.reload()
  await expectInApp(page)
  await nothingSecretStored(page, tokens)

  await page.goto('/chat/some-deep-address?x=1') // the page they wanted survives a reload
  await expectInApp(page)
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/chat/some-deep-address?x=1')

  await logOut(page)
  await expect(heading(page, SIGN_IN)).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('chat.account'))).toBeNull()
  await page.reload()
  await expect(heading(page, SIGN_IN)).toBeVisible() // still logged out, and not "session expired": logging out forgets you
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible()
  await nothingSecretStored(page, tokens)
})

test('logging out in one tab logs out the other', async ({ context, page }) => {
  await startServer()
  const me = await makeMember('Alice')
  made.push(me)
  await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  await skipSetup(context, me)
  await context.addCookies(signedInAs(me))
  await page.goto('/')
  await expectInApp(page)
  const other = await context.newPage()
  await other.goto('/')
  await expectInApp(other)

  await logOut(page)
  await expect(heading(page, SIGN_IN)).toBeVisible()
  await expect(heading(other, SIGN_IN)).toBeVisible()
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
  await page.waitForURL(authorizeUrl)
  await page.goBack()
  await expect(heading(page, SIGN_IN)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled()
})

test('a failed login comes back as /?login=failed: sign-in says which provider, and the marker leaves the address', async ({ page }) => {
  await startServer()
  await chooseEnglish(page)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await page.waitForURL(authorizeUrl)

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
