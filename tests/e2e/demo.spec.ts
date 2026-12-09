import { expect, test, type Page } from '@playwright/test'
import { bubbles, bubbleTexts, closeAll, openChatWith, rowFor, write } from '../support/chat'
import { closeShare, emptyChatOf, forgetSandboxStarts, joinAs, makeShareLink, meOf, newWindow, openAs, tokenOf } from '../support/demo'
import { cspFromVercelJson, localRealtime, serveDist } from '../support/dist'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { startServer } from '../support/server'
import { expectInApp, logOut } from '../support/ui'

// Every browser window that presses "Try as Alice" gets its own private Alice and Bob, so these tests share nothing and run in parallel.
// Real Edge, the built website forwarding /api to the real test server, the real local Supabase.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.beforeEach(() => forgetSandboxStarts()) // each address may start 20 sandboxes an hour; a test run starts more
test.afterEach(() => removeMembers(made.splice(0)))

const SIGN_IN = 'Chat with the people you build with'
const patches = (page: Page) => {
  const bodies: string[] = []
  page.on('request', (r) => r.method() === 'PATCH' && r.url().includes('/api/v1/me') && bodies.push(r.postData() ?? ''))
  return bodies
}
const api = (page: Page, token: string, path: string) =>
  page.evaluate(async ([t, p]) => {
    const r = await fetch(`/api/v1${p}`, { headers: { Authorization: `Bearer ${t}` } })
    return { status: r.status, body: r.ok ? await r.json() : null }
  }, [token, path])

test('one click logs in as Alice or Bob of this browser\'s sandbox: the same cookie and answer as refresh, and /me says demo', async ({ page, context }) => {
  await startServer()
  await page.goto('/')
  const demo = (body: string) =>
    page.evaluate(async (b) => {
      const r = await fetch('/api/v1/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b })
      return { status: r.status, body: r.status === 200 ? await r.json() : null }
    }, body)
  const ids: string[] = []
  for (const [name, shown] of [['alice', 'Alice'], ['bob', 'Bob']] as const) {
    const r = await demo(JSON.stringify({ username: name }))
    expect(r.status).toBe(200)
    expect(Object.keys(r.body).sort()).toEqual(['access_token', 'expires_in'])
    const me = (await api(page, r.body.access_token, '/me')).body
    expect(me).toMatchObject({ display_name: shown, demo: true })
    ids.push(me.id)
    const cookies = await context.cookies('http://localhost:5173')
    const refresh = cookies.find((c) => c.name === '__Host-refresh')!
    expect(refresh).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' })
    expect(cookies.find((c) => c.name === '__Host-sandbox')).toMatchObject({ httpOnly: true, secure: true })
    expect(JSON.stringify(r.body)).not.toContain(refresh.value)
    expect(await page.evaluate(() => document.cookie)).toBe('')
    expect(await page.evaluate(async () => (await fetch('/api/v1/auth/refresh', { method: 'POST' })).status)).toBe(200)
  }
  expect(new Set(ids).size).toBe(2)
  expect((await demo(JSON.stringify({ username: 'carol' }))).status).toBe(400)
  expect((await context.request.post('http://localhost:5173/api/v1/auth/demo', { data: { username: 'alice' }, headers: { Origin: 'https://evil.example' } })).status()).toBe(403)

  // a real person is not a demo account, whatever their name
  const real = await makeMember('Sb-real')
  made.push(real)
  expect((await api(page, real.token, '/me')).body.demo).toBe(false)
})

test('two browsers as Alice get different, clean sandboxes and cannot find or read each other', async ({ browser }, testInfo) => {
  await startServer()
  const one = await openAs(browser, testInfo, 'Alice')
  const two = await openAs(browser, testInfo, 'Alice')
  try {
    await openChatWith(one.page, 'Bob')
    await write(one.page, 'only in sandbox one')
    await expect(bubbles(one.page).last()).toHaveText('only in sandbox one')
    const [a1, a2] = [await meOf(one.page), await meOf(two.page)]
    expect(a1.id).not.toBe(a2.id)

    // Two's list has its own sample chat with its own Bob, without the message from one.
    await expect(rowFor(two.page, 'Bob')).toBeVisible()
    await openChatWith(two.page, 'Bob')
    await expect(bubbles(two.page).first()).toBeVisible()
    expect(await bubbleTexts(two.page)).not.toContain('only in sandbox one')

    // Through the API: one finds only its own Bob and nobody from two.
    const [t1, t2] = [await tokenOf(one.page), await tokenOf(two.page)]
    const bob1 = (await api(one.page, t1, '/users?q=Bob')).body as { id: string }[]
    const bob2 = (await api(two.page, t2, '/users?q=Bob')).body as { id: string }[]
    expect(bob1).toHaveLength(1)
    expect(bob2).toHaveLength(1)
    expect(bob1[0].id).not.toBe(bob2[0].id)
    expect(((await api(one.page, t1, '/users?q=Alice')).body as { id: string }[]).map((u) => u.id)).not.toContain(a2.id)
    const chat2 = ((await api(two.page, t2, '/conversations')).body as { id: string }[])[0].id
    expect((await api(one.page, t1, `/conversations/${chat2}/messages`)).status).toBeGreaterThanOrEqual(400)
  } finally {
    await closeAll(one, two)
  }
})

test('share link: a second browser joins as Bob and both chat live, in order, each message once', async ({ browser }, testInfo) => {
  await startServer()
  const alice = await openAs(browser, testInfo, 'Alice')
  let bob
  try {
    await emptyChatOf((await meOf(alice.page)).id)
    const link = await makeShareLink(alice.page)
    await expect(alice.page.getByText(/private window or another browser/)).toBeVisible()
    await closeShare(alice.page)
    bob = await joinAs(browser, testInfo, link, 'Bob')
    // The token left the address at once, and is nowhere in storage.
    expect(new URL(bob.page.url()).hash).toBe('')
    expect(await bob.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain(new URL(link).hash.slice(6))
    expect((await meOf(bob.page)).display_name).toBe('Bob')

    await openChatWith(alice.page, 'Bob')
    await expect(alice.page.getByRole('heading', { name: 'Bob', level: 1 })).toBeVisible()
    await write(alice.page, 'hello from Alice')
    await expect(bubbles(alice.page)).toHaveText(['hello from Alice'])
    await expect(rowFor(bob.page, 'Alice')).toContainText('hello from Alice')
    await openChatWith(bob.page, 'Alice')
    await expect(bubbles(bob.page)).toHaveText(['hello from Alice'])

    await Promise.all([
      (async () => { for (const n of [1, 2, 3]) await write(alice.page, `alice ${n}`) })(),
      (async () => { for (const n of [1, 2, 3]) await write(bob.page, `bob ${n}`) })(),
    ])
    await expect(bubbles(alice.page)).toHaveCount(7)
    await expect(bubbles(bob.page)).toHaveCount(7)
    const [a, b] = [await bubbleTexts(alice.page), await bubbleTexts(bob.page)]
    expect(a).toEqual(b)
    expect(new Set(a).size).toBe(7)
    await expect(alice.page.getByText(/Sending…|Not sent/)).toHaveCount(0)
  } finally {
    await closeAll(alice, ...(bob ? [bob] : []))
  }
})

test('a wrong, ended or replaced link says so, and a new link replaces the old one', async ({ browser }, testInfo) => {
  await startServer()
  const alice = await openAs(browser, testInfo, 'Alice')
  const visitor = await newWindow(browser, testInfo)
  try {
    // not a token at all
    await visitor.page.goto('/#join=nope')
    await expect(visitor.page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
    expect(new URL(visitor.page.url()).hash).toBe('')
    await visitor.page.getByRole('button', { name: 'Go to sign in' }).click()
    await expect(visitor.page.getByRole('heading', { name: SIGN_IN })).toBeVisible()

    // well-formed, but no demo has it
    await visitor.page.goto('/#join=' + 'a'.repeat(43))
    await visitor.page.getByRole('button', { name: 'Join as Alice' }).click()
    await expect(visitor.page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()

    // a newer link replaces the older one
    const old = await makeShareLink(alice.page)
    await closeShare(alice.page)
    await alice.page.getByRole('button', { name: 'Your profile and settings' }).click()
    await alice.page.getByRole('menuitem', { name: 'Share this sandbox' }).click()
    await alice.page.getByRole('button', { name: 'Create link' }).click()
    const fresh = await alice.page.getByRole('textbox', { name: 'Link to this sandbox' }).inputValue()
    expect(fresh).not.toBe(old)
    await visitor.page.goto(old)
    await visitor.page.getByRole('button', { name: 'Join as Bob' }).click()
    await expect(visitor.page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
    await visitor.page.goto(fresh)
    await visitor.page.getByRole('button', { name: 'Join as Bob' }).click()
    await expectInApp(visitor.page)
  } finally {
    await closeAll(alice, visitor)
  }
})

test('logging out ends the demo: Try as Alice afterwards is a clean one', async ({ browser }, testInfo) => {
  await startServer()
  const alice = await openAs(browser, testInfo, 'Alice')
  try {
    const before = (await meOf(alice.page)).id
    await openChatWith(alice.page, 'Bob')
    await write(alice.page, 'left behind')
    await expect(bubbles(alice.page).last()).toHaveText('left behind')
    await alice.page.goBack() // on a phone the open chat covers the tab bar
    await logOut(alice.page)
    await expect(alice.page.getByRole('heading', { name: SIGN_IN })).toBeVisible()
    await alice.page.getByRole('button', { name: 'Try as Alice' }).click()
    await expectInApp(alice.page)
    expect((await meOf(alice.page)).id).not.toBe(before)
    await openChatWith(alice.page, 'Bob')
    await expect(bubbles(alice.page).first()).toBeVisible()
    expect(await bubbleTexts(alice.page)).not.toContain('left behind')
  } finally {
    await closeAll(alice)
  }
})

test('opening a link while signed in changes nothing until a click; staying keeps the login', async ({ browser }, testInfo) => {
  await startServer()
  const owner = await openAs(browser, testInfo, 'Alice')
  const visitor = await openAs(browser, testInfo, 'Alice')
  try {
    const link = await makeShareLink(owner.page)
    const mine = await meOf(visitor.page)
    const cookies = async () => JSON.stringify(await visitor.context.cookies('http://localhost:5173'))
    const cookiesBefore = await cookies()

    await visitor.page.goto(link)
    await expect(visitor.page.getByRole('heading', { name: 'Join a shared demo' })).toBeVisible()
    await expect(visitor.page.getByText('Joining signs you out of that account')).toBeVisible()
    expect(new URL(visitor.page.url()).hash).toBe('')
    expect(await cookies()).toBe(cookiesBefore) // nothing changed without a click
    expect((await meOf(visitor.page)).id).toBe(mine.id)

    await visitor.page.getByRole('button', { name: 'Stay signed in' }).click()
    await expectInApp(visitor.page)
    expect((await meOf(visitor.page)).id).toBe(mine.id)

    await visitor.page.goto(link)
    await visitor.page.getByRole('button', { name: 'Join as Bob' }).click()
    await expectInApp(visitor.page)
    const joined = await meOf(visitor.page)
    expect(joined.display_name).toBe('Bob')
    expect(joined.id).not.toBe(mine.id)
  } finally {
    await closeAll(owner, visitor)
  }
})

test('too many demos from one address: it says to try later and does not try again by itself; a full server says so', async ({ page }) => {
  await startServer()
  await page.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  let calls = 0
  let answer = { status: 429, 'Retry-After': '3600' }
  await page.route('**/api/v1/auth/demo', (r) => {
    calls++
    const { status, ...headers } = answer
    return r.fulfill({ status, headers })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try as Alice' }).click()
  await expect(page.getByText('Too many demos were started from this connection.')).toBeVisible()
  await expect(page.getByText('Please try again later, within the hour.')).toBeVisible()
  await page.waitForTimeout(3000)
  expect(calls).toBe(1)
  await expect(page.getByRole('button', { name: 'Try as Bob' })).toBeEnabled()

  answer = { status: 503, 'Retry-After': '600' }
  await page.getByRole('button', { name: 'Try as Bob' }).click()
  await expect(page.getByText('The demo is full right now.')).toBeVisible()
  expect(calls).toBe(2)
})

test('the demo note and share button show on demo accounts only, never the hidden username; Alice skips setup and her locked profile is never patched', async ({ page, browser }, testInfo) => {
  await startServer()
  await page.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  const saved = patches(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Try as Alice' }).click()
  await expectInApp(page)
  await expect(page.getByRole('link', { name: 'Bob' })).toBeVisible() // the sample chat with Bob is already there
  await expect(page.getByRole('heading', { name: 'Your profile' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Your profile and settings' }).click()
  await expect(page.getByRole('menuitem', { name: 'Share this sandbox' })).toBeVisible()
  await expect(page.getByText('Demo data is deleted after 24 hours without use.')).toBeVisible()
  expect(await page.getByRole('menu').locator('xpath=..').innerText()).not.toMatch(/sb-/)
  await page.getByRole('menuitemradio', { name: 'العربية' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar') // the layout never mirrors (P-16)
  await expect(page.getByRole('heading', { name: 'المحادثات', level: 1 })).toBeVisible()
  expect(saved).toEqual([])

  const real = await makeMember('Real')
  made.push(real)
  const seat = await openMember(browser, testInfo, real)
  try {
    await seat.page.getByRole('button', { name: 'Your profile and settings' }).click()
    await expect(seat.page.getByRole('menuitem', { name: 'Log out' })).toBeVisible()
    await expect(seat.page.getByRole('menuitem', { name: 'Share this sandbox' })).toHaveCount(0)
    await expect(seat.page.getByText('Demo data is deleted')).toHaveCount(0)
  } finally {
    await closeAll(seat)
  }
})

test("first visit: language step, then Alice's login survives a reload and a deep address, and logout ends it", async ({ page }) => {
  await startServer()
  const tokens = new Set<string>()
  page.on('response', async (r) => {
    if (/\/auth\/(refresh|demo)$/.test(r.url()) && r.status() === 200) tokens.add((await r.json()).access_token)
  })
  const secretFree = async () => {
    expect(tokens.size).toBeGreaterThan(0)
    const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]))
    for (const t of tokens) expect(stored).not.toContain(t)
    expect(stored).not.toContain('eyJ')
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

  await page.goto('/chat/some-deep-address?x=1')
  await expectInApp(page)
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/chat/some-deep-address?x=1')

  await logOut(page)
  await expect(page.getByRole('heading', { name: SIGN_IN })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('chat.account'))).toBeNull()
  await page.reload()
  await expect(page.getByRole('heading', { name: SIGN_IN })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try as Alice' })).toBeVisible()
  await secretFree()
})

test('a returning person whose session ended sees "session expired" and can continue', async ({ context, page }) => {
  await startServer()
  await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Try as Bob' }).click()
  await expectInApp(page)

  await context.clearCookies()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome back, bob' })).toBeVisible()
  await expect(page.getByText('Your session ended')).toBeVisible()
  await page.getByRole('button', { name: /Continue as/ }).click()
  await expectInApp(page)
})

test('the built site under its real Content Security Policy: login, share dialog, join choice and logout, with no errors', async ({ page, context }) => {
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
    const link = await makeShareLink(page)
    await closeShare(page)
    await page.goto(site + '/' + new URL(link).hash)
    await expect(page.getByRole('heading', { name: 'Join a shared demo' })).toBeVisible()
    await page.getByRole('button', { name: 'Stay signed in' }).click()
    await expectInApp(page)
    await logOut(page)
    await expect(page.getByRole('heading', { name: SIGN_IN })).toBeVisible()
    expect(problems).toEqual([])
  } finally {
    await close()
  }
})
