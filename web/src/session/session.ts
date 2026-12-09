import { clearAddress } from '../app/route'
import { clearAllUnsent } from '../chats/unsent'
import { DEMO_NAMES, forgetAccount, getAccount, getPending, isProvider, rememberAccount, setPending, type Provider } from './remembered'

// The login session. The access token lives in this variable only, never in storage. The refresh token is an HttpOnly cookie
// that only the server can see. For Realtime and later screens:
//   getToken()         the current access token, or null
//   subscribe(fn)      fn runs whenever the session changes: a new token, logged in, logged out, session over
//   authFetch(url)     fetch() with the token added; on 401 it refreshes once and repeats
export type SessionState =
  | { status: 'booting' }
  | { status: 'unreachable'; retryAt: number; trying: boolean } // server down: never means logged out
  | { status: 'in'; token: string }
  | { status: 'out'; failed: { provider: Provider | null } | null } // failed: we just came back from a login that did not finish

export type Me = { id: string; username: string; display_name: string; avatar_path?: string | null; github_username: string | null; bio: string | null; status?: string | null; app_language: string; demo: boolean; dnd?: boolean; dnd_from?: string | null; dnd_until?: string | null; dnd_timezone?: string | null; dnd_allow_mentions?: boolean; message_language?: string | null }
type Outcome = { kind: 'ok' | 'over' | 'retry'; status?: number; retryAfter?: number }

const URLS = { refresh: '/api/v1/auth/refresh', demo: '/api/v1/auth/demo', join: '/api/v1/auth/demo/join', logout: '/api/v1/auth/logout' }
// Every request ends: the server may itself wait 5 s for Supabase, and a first demo login makes several calls.
// A request that never answers ends like no network at all. (Mutable only so tests can use a short limit.)
export const timing = { requestMs: 20_000 }
const limit = (signal?: AbortSignal | null) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(timing.requestMs)]) : AbortSignal.timeout(timing.requestMs))
const RENEW_AT = 0.75 // renew when this much of the token's life has passed
const OFFLINE_RETRY_MS = 12_000 // the "Trying again in 12 seconds" screen
const BACKOFF_MS = [2_000, 4_000, 8_000, 16_000, 32_000, 60_000]

let state: SessionState = { status: 'booting' }
let inflight: Promise<Outcome> | null = null
let generation = 0 // bumped by logout, so a refresh that finishes afterwards cannot log the person back in
let renewAt = 0
let failures = 0
let started = false
let mePromise: Promise<Me> | null = null
let currentSub: string | null = null // who the token in memory belongs to
let loginFailed: { provider: Provider | null } | null = null
const listeners = new Set<() => void>()
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('chat-session')

/** The person a token is for (its `sub`), or null if it does not look like a JWT. Not a security check: the server verifies tokens. */
function subOf(token: string): string | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const sub = JSON.parse(atob(part)).sub
    return typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}

/** The page starts afresh (nothing from the old person stays in memory). An object so tests can watch it. */
export const hooks = { restart: () => location.reload() }

export const getSession = () => state
export const getToken = () => (state.status === 'in' ? state.token : null)
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
function set(next: SessionState) {
  state = next
  listeners.forEach((l) => l())
}

async function post(url: string, body?: unknown): Promise<Outcome & { token?: string; expiresIn?: number }> {
  try {
    const r = await fetch(url, {
      method: 'POST',
      signal: limit(),
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    if (r.status === 200) {
      const j = await r.json()
      if (typeof j?.access_token === 'string' && typeof j?.expires_in === 'number') {
        return { kind: 'ok', token: j.access_token, expiresIn: j.expires_in }
      }
      return { kind: 'retry' }
    }
    if (r.status === 401) return { kind: 'over', status: 401 }
    const ra = Number(r.headers.get('Retry-After'))
    return { kind: 'retry', status: r.status, retryAfter: Number.isFinite(ra) && ra > 0 ? ra : undefined }
  } catch {
    return { kind: 'retry' } // no network, or the connection broke
  }
}

/** Applies a login answer (refresh or demo). Returns false if the person logged out while it was in flight. */
function accept(o: Outcome & { token?: string; expiresIn?: number }, gen: number): boolean {
  if (gen !== generation) return false
  if (o.kind === 'ok') {
    const sub = subOf(o.token!)
    if (state.status === 'in' && sub && currentSub && sub !== currentSub) {
      // The cookie now belongs to someone else (another tab logged out and in as another person). Never carry on as them:
      // drop everything in memory and start the page again as the new person.
      generation++
      mePromise = null
      currentSub = null
      set({ status: 'booting' })
      hooks.restart()
      return true
    }
    currentSub = sub
    const wasIn = state.status === 'in'
    failures = 0
    loginFailed = null
    renewAt = Date.now() + o.expiresIn! * 1000 * RENEW_AT
    set({ status: 'in', token: o.token! })
    if (!wasIn) void loadMe().catch(() => {}) // also remembers who this is
  } else if (o.kind === 'over') {
    mePromise = null
    currentSub = null
    set({ status: 'out', failed: loginFailed })
    loginFailed = null
  } else if (state.status === 'in') {
    renewAt = Date.now() + BACKOFF_MS[Math.min(failures++, BACKOFF_MS.length - 1)] // keep working; try again soon
  } else {
    set({ status: 'unreachable', retryAt: Date.now() + OFFLINE_RETRY_MS, trying: false })
  }
  return true
}

/** One refresh at a time: every caller, however many, shares the same request. */
export function refresh(): Promise<Outcome> {
  inflight ??= (async () => {
    const gen = generation
    const hadToken = state.status === 'in'
    if (state.status === 'unreachable') set({ ...state, trying: true })
    let o = await post(URLS.refresh)
    if (o.kind === 'over' && hadToken) {
      await new Promise((r) => setTimeout(r, 1000)) // a person who had a token gets one more try before the session counts as over
      o = await post(URLS.refresh)
    }
    accept(o, gen)
    return o
  })().finally(() => (inflight = null))
  return inflight
}

/** The retry timer and wake-up check: cheap, runs every second and when the tab or network comes back. */
function tick() {
  const now = Date.now()
  if ((state.status === 'unreachable' && !state.trying && now >= state.retryAt) || (state.status === 'in' && now >= renewAt)) {
    void refresh()
  }
}

/** The "Try now" button. */
export function retryNow() {
  if (state.status === 'unreachable') void refresh()
}

/** Call once at page load. Safe to call twice (React StrictMode). */
export function startSession() {
  if (started) return
  started = true
  // A failed login comes back as /?login=failed. Take the marker out of the address; it counts only if refresh also says 401.
  const url = new URL(location.href)
  if (url.searchParams.get('login') === 'failed') {
    const p = getPending()
    loginFailed = { provider: isProvider(p) ? p : null }
    setPending(null)
    url.searchParams.delete('login')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  }
  setInterval(tick, 1000)
  addEventListener('online', tick)
  addEventListener('focus', tick)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && tick())
  // Logging out in one tab logs out the others (they do not call the server again).
  channel?.addEventListener('message', (e) => {
    if (e.data === 'logout') endLocally()
  })
  void refresh()
}

function endLocally() {
  generation++
  mePromise = null
  currentSub = null
  forgetAccount()
  clearAllUnsent() // logging out on purpose: unsent messages go too (a session that ends by itself keeps them)
  setPending(null)
  clearAddress() // the chat open now was the last person's: sign-in must not send the next one back to it
  set({ status: 'out', failed: null })
}

// 'limited': this address made too many sandboxes (429, up to an hour): never retried by itself. 'full': the server is full (503, Retry-After 600).
// 'ended': a share link is wrong or its demo is gone (400/404). { wait }: a short 503, try again in that many seconds.
export type DemoResult = 'ok' | 'failed' | 'ended' | 'limited' | 'full' | { wait: number }

async function demoCall(url: string, body: { username: 'alice' | 'bob'; token?: string }): Promise<DemoResult> {
  const gen = generation
  const o = await post(url, body)
  if (o.kind === 'ok' && gen === generation) {
    rememberAccount({ username: body.username, provider: 'demo' })
    accept(o, gen)
    return 'ok'
  }
  if (o.status === 429) return 'limited'
  if (o.status === 400 || o.status === 404) return body.token ? 'ended' : 'failed'
  if (o.kind === 'retry' && o.retryAfter) return o.retryAfter >= 300 ? 'full' : { wait: o.retryAfter }
  return 'failed'
}

export const demoLogin = (username: 'alice' | 'bob') => demoCall(URLS.demo, { username })
/** Joins the sandbox a share link points at. The token is only ever passed along here, never stored. */
export const joinDemo = (token: string, username: 'alice' | 'bob') => demoCall(URLS.join, { token, username })

/** Returns false if the server could not be told: the cookie may still be there, so the person is not logged out. */
export async function logout(): Promise<boolean> {
  try {
    const r = await fetch(URLS.logout, { method: 'POST', signal: limit() })
    if (r.status !== 204) return false
  } catch {
    return false
  }
  endLocally()
  channel?.postMessage('logout')
  return true
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string | null) =>
    fetch(input, { ...init, signal: limit(init.signal), headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
  const used = getToken()
  const usedSub = currentSub
  const first = await send(used)
  if (first.status !== 401) return first
  // If another call already renewed the token while this one was in flight, just repeat with the new one.
  if (getToken() === used) await refresh()
  const now = getToken()
  // A call made as one person is never repeated as another: if the person changed, the 401 stands.
  if (!now || currentSub !== usedSub) return first
  return send(now)
}

/** The signed-in person's profile, fetched once per login. Remembers username and provider for the "session expired" screen. */
export function loadMe(): Promise<Me> {
  mePromise ??= authFetch('/api/v1/me')
    .then((r) => (r.ok ? (r.json() as Promise<Me>) : Promise.reject(new Error(String(r.status)))))
    .then((me) => {
      if (me.demo) {
        // Sandbox usernames are hidden: remember which of the two it is.
        const who = me.display_name.toLowerCase()
        if (DEMO_NAMES.includes(who)) rememberAccount({ username: who, provider: 'demo' })
        setPending(null)
        return me
      }
      const known = getAccount()
      const provider = getPending() ?? (known?.username === me.username ? known.provider : null) ?? (me.github_username ? 'github' : 'google')
      rememberAccount({ username: me.username, provider })
      setPending(null)
      return me
    })
    .catch((e) => {
      mePromise = null
      throw e
    })
  return mePromise
}
