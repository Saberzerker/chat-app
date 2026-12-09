import { expect, test } from '@playwright/test'
import { createSession } from '../support/supabase'
import { startServer } from '../support/server'
import { apiPort } from '../support/local'

// Real Edge, the Vite dev server forwarding /api to the real test server, the real local Supabase.
// GitHub and Google cannot run here, so a real Supabase session stands in for the login: its refresh token is planted
// once, and from then on every cookie in the browser is one the SERVER set.
test.describe.configure({ timeout: 360_000 })

const post = (page: import('@playwright/test').Page, url: string) =>
  page.evaluate(async (u) => {
    const r = await fetch(u, { method: 'POST' })
    return { status: r.status, body: r.status === 200 ? await r.json() : null }
  }, url)

test('the refresh cookie is stored on localhost, hidden from JavaScript, and sent again after a reload', async ({ page, context }) => {
  await startServer()
  const session = await createSession()
  try {
    await context.addCookies([{ name: '__Host-refresh', value: session.refreshToken, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }])
    await page.goto('/')

    const first = await post(page, '/api/v1/auth/refresh')
    expect(first.status).toBe(200)
    expect(Object.keys(first.body).sort()).toEqual(['access_token', 'expires_in'])
    expect(JSON.stringify(first.body)).not.toContain(session.refreshToken)

    // The cookie in the browser now came from the server's Set-Cookie, through the proxy, over plain http://localhost.
    const stored = (await context.cookies('http://localhost:5173')).find((c) => c.name === '__Host-refresh')!
    expect(stored.value).not.toBe(session.refreshToken)
    expect(stored).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/', domain: 'localhost' })
    const days = (stored.expires - Date.now() / 1000) / 86400
    expect(days).toBeGreaterThan(6.9)
    expect(days).toBeLessThanOrEqual(7)
    expect(await page.evaluate(() => document.cookie)).toBe('')

    // After a reload the browser still sends it, and the server renews it (a new value each time).
    await page.reload()
    const second = await post(page, '/api/v1/auth/refresh')
    expect(second.status).toBe(200)
    const renewed = (await context.cookies('http://localhost:5173')).find((c) => c.name === '__Host-refresh')!
    expect(renewed.value).not.toBe(stored.value)
    expect(await page.evaluate(() => document.cookie)).toBe('')
    // The page remembers who this is (chat.account) once /me has answered, so wait for that, then check what matters:
    // only keys we allow, and no refresh token (any value it has had) and no access token anywhere in storage.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('chat.account'))).not.toBeNull()
    const stash = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))
    const allowed = /^chat\.(account|address-owner|language|pending-login|setup-done\..+|tour-done\..+)$/
    for (const key of [...Object.keys(stash.local), ...Object.keys(stash.session)]) expect(key).toMatch(allowed)
    const text = JSON.stringify(stash)
    for (const secret of [session.refreshToken, stored.value, renewed.value, second.body.access_token]) expect(text).not.toContain(secret)
    expect(text).not.toContain('eyJ')

    // The new access token really works on the API.
    const me = await page.evaluate(async (t) => (await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${t}` } })).status, second.body.access_token)
    expect(me).toBe(200)

    // Logout clears the cookie; refresh then has nothing to use.
    expect((await post(page, '/api/v1/auth/logout')).status).toBe(204)
    expect((await context.cookies('http://localhost:5173')).some((c) => c.name === '__Host-refresh')).toBe(false)
    expect((await post(page, '/api/v1/auth/refresh')).status).toBe(401)
  } finally {
    await session.cleanUp()
  }
})

test('another website cannot refresh or log out, even with the cookie', async ({ page, context }) => {
  await startServer()
  const session = await createSession()
  try {
    await context.addCookies([{ name: '__Host-refresh', value: session.refreshToken, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }])
    for (const path of ['/api/v1/auth/refresh', '/api/v1/auth/logout']) {
      expect((await context.request.post(`http://localhost:5173${path}`)).status()).toBe(403) // no Origin
      expect((await context.request.post(`http://localhost:5173${path}`, { headers: { Origin: 'https://evil.example' } })).status()).toBe(403)
    }
    expect((await context.cookies('http://localhost:5173')).find((c) => c.name === '__Host-refresh')?.value).toBe(session.refreshToken)
    await page.goto('/')
    expect((await post(page, '/api/v1/auth/refresh')).status).toBe(200)
  } finally {
    await session.cleanUp()
  }
})

test('starting a login stores the short Lax cookie, and a cancelled login lands on the website with the fixed marker', async ({ page, context }) => {
  await startServer()
  // The browser is sent to Supabase's login address; with GitHub off locally it stops there, which is all we need.
  await page.goto('/api/v1/auth/login/github?return_to=%2Fchat%2F1')
  const u = new URL(page.url())
  expect(u.origin + u.pathname).toBe(`http://127.0.0.1:${apiPort()}/auth/v1/authorize`)
  expect(u.searchParams.get('redirect_to')).toBe('http://localhost:5173/api/v1/auth/callback')
  expect(u.searchParams.get('scopes')).toBeNull()
  expect(u.searchParams.get('code_challenge')).toHaveLength(43)
  const login = (await context.cookies('http://localhost:5173')).find((c) => c.name === '__Host-login')!
  expect(login).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' })

  // Pressing Cancel: the provider sends the browser back with an error.
  await page.goto('/api/v1/auth/callback?error=access_denied&error_description=do-not-show-this')
  // The website takes the marker out of the address at once (and shows the failed-login notice if refresh also says 401).
  await expect(page).toHaveURL('http://localhost:5173/')
  expect((await context.cookies('http://localhost:5173')).some((c) => c.name === '__Host-login')).toBe(false)
  expect(await page.content()).not.toContain('do-not-show-this')
})
