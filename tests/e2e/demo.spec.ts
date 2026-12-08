import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { startServer, stopServer } from '../support/server'

// Real Edge, the Vite dev server forwarding /api to the real test server, the real local Supabase.
test.describe.configure({ timeout: 360_000 })
test.afterEach(async () => {
  await stopServer()
})

// Removes the demo accounts, their profiles and their chat from the LOCAL database, so other tests find it as before.
function wipeDemoAccounts() {
  const sql = `delete from public.conversations where direct_key = 'a11ce000-0000-4000-8000-000000000001:b0b00000-0000-4000-8000-000000000002';
    delete from auth.users where id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002');`
  execFileSync('docker', ['exec', 'supabase_db_chat-app', 'psql', '-U', 'postgres', '-c', sql], { stdio: 'ignore' })
}

test('Alice and Bob log in with one click: same cookie and answer as refresh, and the right account', async ({ page, context }) => {
  await startServer()
  try {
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
  } finally {
    wipeDemoAccounts()
  }
})
