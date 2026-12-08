import { expect, test, type Page } from '@playwright/test'
import { wipeChats, wipeDemoAccounts } from '../support/demo'
import { bubbles, bubbleTexts, closeAll, emptyDemoChat, openAs, openChatWith, rowFor, write } from '../support/chat'
import { cspFromVercelJson, localRealtime, serveDist } from '../support/dist'
import { startServer } from '../support/server'
import { expectInApp, logOut } from '../support/ui'

// The demo accounts (Alice and Bob) are shared by every test in the whole suite, so this file runs alone, one test at a time.
// Real Edge, the Vite dev server forwarding /api to the real test server, the real local Supabase.
test.describe.configure({ timeout: 360_000 })
test.afterEach(async () => {
  wipeChats()
  wipeDemoAccounts()
})

const patches = (page: Page) => {
  const bodies: string[] = []
  page.on('request', (r) => r.method() === 'PATCH' && r.url().includes('/api/v1/me') && bodies.push(r.postData() ?? ''))
  return bodies
}

test('Alice and Bob log in with one click: same cookie and answer as refresh, and the right account', async ({ page, context }) => {
  await startServer()
  await page.goto('/')
  const demo = (body: string) =>
    page.evaluate(async (b) => {
      const r = await fetch('/api/v1/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b })
      return { status: r.status, body: r.status === 200 ? await r.json() : null }
    }, body)
  const me = (token: string) =>
    page.evaluate(async (t) => (await (await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${t}` } })).json()).username, token)

  for (const name of ['alice', 'bob']) {
    const r = await demo(JSON.stringify({ username: name }))
    expect(r.status).toBe(200)
    expect(Object.keys(r.body).sort()).toEqual(['access_token', 'expires_in'])
    expect(await me(r.body.access_token)).toBe(name)
    const cookie = (await context.cookies('http://localhost:5173')).find((c) => c.name === '__Host-refresh')!
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' })
    expect(JSON.stringify(r.body)).not.toContain(cookie.value)
    expect(await page.evaluate(() => document.cookie)).toBe('')
    // The cookie works for the normal reload path too.
    expect(await page.evaluate(async () => (await fetch('/api/v1/auth/refresh', { method: 'POST' })).status)).toBe(200)
  }
  expect((await demo(JSON.stringify({ username: 'carol' }))).status).toBe(400)
  expect((await context.request.post('http://localhost:5173/api/v1/auth/demo', { data: { username: 'alice' }, headers: { Origin: 'https://evil.example' } })).status()).toBe(403)
})

test('Alice and Bob chat live: in order, each message once, and the list follows', async ({ browser }, testInfo) => {
  await startServer()
  await emptyDemoChat()
  const alice = await openAs(browser, testInfo, 'Alice')
  const bob = await openAs(browser, testInfo, 'Bob')
  try {
    await openChatWith(alice.page, 'Bob')
    await expect(alice.page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible()
    await expect(alice.page.getByText('This is the start of your chat')).toBeVisible()

    // Alice writes. Bob is on his chat list: the chat shows the message, with one unread.
    await write(alice.page, 'hello from Alice')
    await expect(bubbles(alice.page)).toHaveText(['hello from Alice'])
    await expect(alice.page.getByText('Sending…')).toHaveCount(0) // saved
    await expect(rowFor(bob.page, 'Alice')).toContainText('hello from Alice')
    await expect(rowFor(bob.page, 'Alice').getByText('1 unread message')).toBeAttached()

    // Bob opens the chat: the unread clears on his screen and the message is there.
    await openChatWith(bob.page, 'Alice')
    await expect(bubbles(bob.page)).toHaveText(['hello from Alice'])
    if (testInfo.project.name === '1440px') await expect(rowFor(bob.page, 'Alice').getByText('unread')).toHaveCount(0)

    // Both write at once, several each. Everyone ends with the same order, each message once.
    await Promise.all([
      (async () => { for (const n of [1, 2, 3, 4]) await write(alice.page, `alice ${n}`) })(),
      (async () => { for (const n of [1, 2, 3, 4]) await write(bob.page, `bob ${n}`) })(),
    ])
    await expect(bubbles(alice.page)).toHaveCount(9)
    await expect(bubbles(bob.page)).toHaveCount(9)
    const [a, b] = [await bubbleTexts(alice.page), await bubbleTexts(bob.page)]
    expect(a).toEqual(b)
    expect(new Set(a).size).toBe(9)
    expect(a.filter((t) => t.startsWith('alice'))).toEqual(['alice 1', 'alice 2', 'alice 3', 'alice 4'])
    expect(a.filter((t) => t.startsWith('bob'))).toEqual(['bob 1', 'bob 2', 'bob 3', 'bob 4'])
    await expect(alice.page.getByText(/Sending…|Not sent/)).toHaveCount(0)

    // Message text is text: newlines kept, links not clickable, long words wrap, each message sets its own direction.
    const long = 'x'.repeat(400)
    await write(bob.page, `line one\nline two https://example.com/a?b=1 مرحبا ${long}`)
    const last = bubbles(alice.page).last()
    await expect(last).toContainText('line two')
    expect(await last.innerText()).toContain('line one\nline two')
    await expect(last).toHaveAttribute('dir', 'auto')
    await expect(last.locator('a')).toHaveCount(0)
    expect(await alice.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await last.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(alice.page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible()
  } finally {
    await closeAll(alice, bob)
  }
})

test('Alice skips setup and nothing tries to change her locked profile', async ({ page }) => {
  await startServer()
  await page.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  const saved = patches(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Try as Alice' }).click()
  await expectInApp(page)
  await expect(page.getByRole('link', { name: 'Bob' })).toBeVisible() // the demo chat with Bob is already there
  await expect(page.getByRole('heading', { name: 'Your profile' })).toHaveCount(0)

  // switching language on this device does not touch the profile either
  await page.getByRole('button', { name: 'Your profile and settings' }).click()
  await page.getByRole('menuitemradio', { name: 'العربية' }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('heading', { name: 'المحادثات', level: 1 })).toBeVisible()
  expect(saved).toEqual([])
})

test("first visit: language step (device language preselected), then Alice's login survives a reload and a deep address, and logout ends it", async ({ page }) => {
  await startServer()
  const tokens = new Set<string>()
  page.on('response', async (r) => {
    if (/\/auth\/(refresh|demo)$/.test(r.url()) && r.status() === 200) tokens.add((await r.json()).access_token)
  })
  const secretFree = async () => {
    expect(tokens.size).toBeGreaterThan(0)
    const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]))
    for (const t of tokens) expect(stored).not.toContain(t)
    expect(stored).not.toContain('eyJ') // no JWT of any kind
  }
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Choose your language' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /English/ })).toBeChecked()
  await page.getByRole('button', { name: 'Continue' }).click()

  await page.getByRole('button', { name: 'Try as Alice' }).click()
  await expectInApp(page)
  await secretFree()
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('chat.account')))!)).toEqual({ username: 'alice', provider: 'demo' })

  await page.reload()
  await expectInApp(page)
  await secretFree()

  await page.goto('/chat/some-deep-address?x=1') // the page they wanted survives a reload
  await expectInApp(page)
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/chat/some-deep-address?x=1')

  await logOut(page)
  await expect(page.getByRole('heading', { name: 'Chat with the people you build with' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('chat.account'))).toBeNull()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Chat with the people you build with' })).toBeVisible() // still logged out, and not "session expired": logging out forgets you
  await expect(page.getByRole('button', { name: 'Try as Alice' })).toBeVisible()
  await secretFree()
})

test('a returning person whose session ended sees "session expired" and can continue', async ({ context, page }) => {
  await startServer()
  await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Try as Bob' }).click()
  await expectInApp(page)

  await context.clearCookies() // the session is gone on the server side as far as the browser knows
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome back, bob' })).toBeVisible()
  await expect(page.getByText('Your session ended')).toBeVisible()
  await page.getByRole('button', { name: /Continue as/ }).click()
  await expectInApp(page)
})

test('the built site under its real Content Security Policy: one-click login, then log out, with no errors', async ({ page, context }) => {
  await startServer()
  const { site, close } = await serveDist()
  const problems: string[] = []
  const asked = /Failed to load resource: the server responded with a status of (401|503)/
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !asked.test(m.text()) && !localRealtime.test(m.text()) && problems.push(`console ${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`)))
  try {
    const response = await page.goto(site + '/')
    expect(response!.headers()['content-security-policy']).toBe(cspFromVercelJson())
    await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
    await page.reload()
    await page.getByRole('button', { name: 'Try as Alice' }).click()
    await expectInApp(page)
    await logOut(page)
    await expect(page.getByRole('heading', { name: 'Chat with the people you build with' })).toBeVisible()
    expect(problems).toEqual([])
  } finally {
    await close()
  }
})
