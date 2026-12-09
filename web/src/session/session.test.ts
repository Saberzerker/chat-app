import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(status === 200 ? JSON.stringify(body) : null, { status, headers })
const token = (t: string, expires_in = 3600) => json({ access_token: t, expires_in })

// Each test gets a fresh copy of the module (it keeps the session in module variables).
async function load(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  const mod = await import('./session')
  return { ...mod, fetch: fetch as unknown as ReturnType<typeof vi.fn> }
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '', '/')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('200 logs in; the token is in memory only, never in storage', async () => {
  const s = await load(async (u) => (u.endsWith('/me') ? json({ id: '1', username: 'alice', display_name: 'Alice', github_username: null }) : token('secret-token')))
  s.startSession()
  await vi.advanceTimersByTimeAsync(10)
  expect(s.getSession()).toEqual({ status: 'in', token: 'secret-token' })
  expect(s.getToken()).toBe('secret-token')
  expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('secret-token')
})

test('401 at load is logged out; 503 or no network is "unreachable" and retries, never logged out', async () => {
  const s = await load(async () => json(null, 401))
  s.startSession()
  await vi.advanceTimersByTimeAsync(10)
  expect(s.getSession()).toEqual({ status: 'out', failed: null })

  let calls = 0
  const t = await load(async () => {
    calls++
    if (calls === 1) throw new TypeError('network')
    if (calls === 2) return json(null, 503, { 'Retry-After': '2' })
    return token('t3')
  })
  t.startSession()
  await vi.advanceTimersByTimeAsync(10)
  expect(t.getSession().status).toBe('unreachable')
  await vi.advanceTimersByTimeAsync(12_100)
  expect(t.getSession().status).toBe('unreachable') // 503 this time
  await vi.advanceTimersByTimeAsync(12_100)
  expect(t.getSession()).toMatchObject({ status: 'in', token: 't3' })
})

test('many callers share one refresh', async () => {
  const s = await load(async (u) => (u.endsWith('/me') ? json({ username: 'a', github_username: null }) : token('t')))
  const all = await Promise.all([s.refresh(), s.refresh(), s.refresh()])
  expect(all.every((o) => o.kind === 'ok')).toBe(true)
  expect(s.fetch.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'))).toHaveLength(1)
})

test('a person who had a token gets one more try on 401 before the session is over', async () => {
  let refreshes = 0
  const s = await load(async (u) => {
    if (u.endsWith('/me')) return json({ username: 'a', github_username: null })
    refreshes++
    return refreshes === 1 ? token('t1', 100) : refreshes === 2 ? json(null, 401) : token('t2')
  })
  s.startSession()
  await vi.advanceTimersByTimeAsync(10)
  expect(s.getToken()).toBe('t1')
  await vi.advanceTimersByTimeAsync(76_000) // past 75% of 100 s: renews, first answer 401, second works
  expect(s.getSession()).toMatchObject({ status: 'in', token: 't2' })
  expect(refreshes).toBe(3)
})

test('authFetch adds the token and, on 401, refreshes once and repeats', async () => {
  const seen: (string | null)[] = []
  let n = 0
  const s = await load(async (u, init) => {
    if (u.endsWith('/auth/refresh')) return token(`t${++n}`)
    if (u.endsWith('/me')) return json({ username: 'a', github_username: null })
    const auth = new Headers(init?.headers).get('Authorization')
    seen.push(auth)
    return auth === 'Bearer t2' ? json({ ok: true }) : json(null, 401)
  })
  await s.refresh() // t1
  const r = await s.authFetch('/api/v1/things')
  expect(r.status).toBe(200)
  expect(seen).toEqual(['Bearer t1', 'Bearer t2'])
})

test('a failed login marker is cleared from the address and counts only when refresh says 401', async () => {
  history.replaceState(null, '', '/chat/5?login=failed')
  sessionStorage.setItem('chat.pending-login', 'google')
  const s = await load(async () => json(null, 401))
  s.startSession()
  expect(location.pathname + location.search).toBe('/chat/5')
  await vi.advanceTimersByTimeAsync(10)
  expect(s.getSession()).toEqual({ status: 'out', failed: { provider: 'google' } })
})

test('a failed marker with a working session just logs in', async () => {
  history.replaceState(null, '', '/?login=failed')
  const s = await load(async (u) => (u.endsWith('/me') ? json({ username: 'a', github_username: null }) : token('t')))
  s.startSession()
  await vi.advanceTimersByTimeAsync(10)
  expect(s.getSession().status).toBe('in')
  expect(location.search).toBe('')
})

test('demo login: ok remembers only username and provider; 503 gives the wait', async () => {
  let demo = 0
  const s = await load(async (u) => {
    if (u.endsWith('/auth/demo')) return ++demo === 1 ? json(null, 503, { 'Retry-After': '30' }) : token('demo-token')
    if (u.endsWith('/me')) return json({ username: 'sb-x1', display_name: 'Alice', github_username: null, demo: true })
    return json(null, 401)
  })
  expect(await s.demoLogin('alice')).toEqual({ wait: 30 })
  expect(await s.demoLogin('alice')).toBe('ok')
  await vi.advanceTimersByTimeAsync(10)
  expect(JSON.parse(localStorage.getItem('chat.account')!)).toEqual({ username: 'alice', provider: 'demo' })
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('demo-token')
})

test('logout forgets the remembered account; a refresh that finishes afterwards cannot log back in', async () => {
  let release!: (r: Response) => void
  const s = await load((u) => {
    if (u.endsWith('/auth/logout')) return Promise.resolve(json(null, 204))
    return new Promise<Response>((r) => (release = r))
  })
  localStorage.setItem('chat.account', JSON.stringify({ username: 'alice', provider: 'demo' }))
  const pending = s.refresh()
  expect(await s.logout()).toBe(true)
  release(token('late'))
  await pending
  expect(s.getSession()).toEqual({ status: 'out', failed: null })
  expect(localStorage.getItem('chat.account')).toBeNull()
})

test('logging out clears the chat address, so whoever signs in next starts at the chat list (P-20)', async () => {
  const s = await load(async (u) => (u.endsWith('/auth/logout') ? json(null, 204) : token('t')))
  history.replaceState(null, '', '/chats/c-of-the-last-person')
  expect(await s.logout()).toBe(true)
  expect(location.pathname).toBe('/')
  const { getRoute } = await import('../app/route')
  expect(getRoute().path).toBe('/')
})

test('logging out on purpose deletes unsent messages; a session that ends by itself keeps them', async () => {
  const key = 'chat.unsent.someone'
  localStorage.setItem(key, '[]')
  const over = await load(async () => json({}, 401))
  await over.refresh()
  expect(over.getSession().status).toBe('out')
  expect(localStorage.getItem(key)).toBe('[]')
  const s = await load(async (u) => (u.endsWith('/auth/logout') ? json(null, 204) : token('t')))
  await s.refresh()
  await s.logout()
  expect(localStorage.getItem(key)).toBeNull()
})

test('logout that cannot reach the server leaves the person logged in', async () => {
  const s = await load(async (u) => (u.endsWith('/auth/logout') ? json(null, 503) : token('t')))
  await s.refresh()
  expect(await s.logout()).toBe(false)
  expect(s.getSession().status).toBe('in')
})

// A fetch stand-in that never answers, but obeys its time limit like the real one.
const hang = (_u: string, init?: RequestInit) =>
  new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))

const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=/g, '')}.s`

test('a refresh that never answers ends like no network: unreachable at load, still logged in later', async () => {
  vi.useRealTimers()
  const s = await load(hang)
  s.timing.requestMs = 50
  s.startSession()
  await vi.waitFor(() => expect(s.getSession().status).toBe('unreachable'))

  let first = true
  const t = await load(async (u, init) => (first && !(first = false) ? token('t1', 100) : hang(u, init)))
  t.timing.requestMs = 50
  await t.refresh()
  expect(t.getToken()).toBe('t1')
  await t.refresh() // hangs, times out
  expect(t.getSession()).toMatchObject({ status: 'in', token: 't1' }) // never logged out by a slow server
  await expect(t.authFetch('/api/v1/x')).rejects.toBeDefined() // callers get an error, not an endless wait
})

test('demo login and logout that never answer end too', async () => {
  vi.useRealTimers()
  const s = await load(hang)
  s.timing.requestMs = 50
  expect(await s.demoLogin('alice')).toBe('failed')
  expect(await s.logout()).toBe(false)
})

test('a new token for a different person restarts the page and never carries on as them', async () => {
  const reload = vi.fn()
  let who = 'alice'
  const s = await load(async (u) => (u.endsWith('/me') ? json({ username: who, github_username: null }) : token(jwt(who))))
  s.hooks.restart = reload
  await s.refresh()
  expect(s.getToken()).toBe(jwt('alice'))
  who = 'bob'
  await s.refresh()
  expect(reload).toHaveBeenCalledOnce()
  expect(s.getSession()).toEqual({ status: 'booting' })
  expect(s.getToken()).toBeNull()
})

test('a call made as one person is not repeated with another person’s token', async () => {
  let who = 'alice'
  const sent: string[] = []
  const s = await load(async (u, init) => {
    if (u.endsWith('/auth/refresh')) return token(jwt(who))
    if (u.endsWith('/me')) return json({ username: who, github_username: null })
    sent.push(new Headers(init?.headers).get('Authorization') ?? '')
    return json(null, 401)
  })
  s.hooks.restart = vi.fn()
  await s.refresh()
  who = 'bob' // another tab changed the cookie
  const r = await s.authFetch('/api/v1/send')
  expect(r.status).toBe(401)
  expect(sent).toEqual([`Bearer ${jwt('alice')}`]) // never sent with Bob's token
})

test('demo answers: 429 is never retried, a long 503 is "full", joining with a wrong link is "ended"', async () => {
  const answers: Record<string, Response> = {}
  const s = await load(async (u) => answers[u.slice(u.indexOf('/api'))] ?? json(null, 401))
  answers['/api/v1/auth/demo'] = json(null, 429, { 'Retry-After': '3600' })
  expect(await s.demoLogin('alice')).toBe('limited')
  answers['/api/v1/auth/demo'] = json(null, 503, { 'Retry-After': '600' })
  expect(await s.demoLogin('alice')).toBe('full')
  answers['/api/v1/auth/demo/join'] = json(null, 404)
  expect(await s.joinDemo('t'.repeat(20), 'bob')).toBe('ended')
  answers['/api/v1/auth/demo/join'] = json(null, 400)
  expect(await s.joinDemo('t'.repeat(20), 'bob')).toBe('ended')
})
