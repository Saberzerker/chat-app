import { execFileSync } from 'node:child_process'
import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { local } from './local'

// Real supabase-js clients against the LOCAL Supabase, for the Realtime privacy and delivery tests.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** This stage's database container: scripts/with-supabase.sh names the stack by project_id in supabase/config.toml. */
export const dbContainer = () => `supabase_db_${/^project_id = "(.*)"/m.exec(readFileSync(path.join(ROOT, 'supabase', 'config.toml'), 'utf8'))![1]}`

export interface Person {
  id: string
  token: string
  email: string
  password: string
}

const adminHeaders = () => ({ apikey: local().secretKey, 'content-type': 'application/json' })

// A real email user with a real session.
export async function createPerson(): Promise<Person> {
  const l = local()
  const email = `rt-${crypto.randomUUID()}@example.test`
  const password = `Pw-${crypto.randomUUID()}`
  const made = await fetch(`${l.apiUrl}/auth/v1/admin/users`, {
    method: 'POST', headers: adminHeaders(), body: JSON.stringify({ email, password, email_confirm: true }),
  })
  if (!made.ok) throw new Error(`could not create the test user (${made.status})`)
  const id = (await made.json()).id as string
  const p = { id, email, password, token: '' }
  p.token = await signIn(p)
  return p
}

export async function signIn(p: Person): Promise<string> {
  const l = local()
  const r = await fetch(`${l.apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: l.publishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ email: p.email, password: p.password }),
  })
  if (!r.ok) throw new Error(`could not sign the test user in (${r.status})`)
  return (await r.json()).access_token as string
}

export async function logOut(token: string): Promise<number> {
  const l = local()
  return (await fetch(`${l.apiUrl}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: l.publishableKey, authorization: `Bearer ${token}` } })).status
}

// Delete chats first: messages point at profiles without a cascade.
export function deletePeople(people: Person[]): void {
  if (!people.length) return
  const ids = people.map((p) => `'${p.id}'`).join(',')
  sql(`delete from public.conversations where created_by in (${ids}); delete from auth.users where id in (${ids});`)
}

export function sql(statement: string): string {
  return execFileSync('docker', ['exec', dbContainer(), 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA', '-c', statement], { encoding: 'utf8' })
}

// A token with the claims of `like` but another expiry, signed with the local signing key (supabase/signing_keys.json,
// made for the local Supabase; the same file the Supabase containers use). Negative seconds = already expired.
export function mintToken(like: string, expiresInSeconds: number): string {
  const jwk = JSON.parse(readFileSync(path.join(ROOT, 'supabase', 'signing_keys.json'), 'utf8'))[0]
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const claims = { ...JSON.parse(Buffer.from(like.split('.')[1], 'base64url').toString()), iat: now - 100, exp: now + expiresInSeconds }
  const signed = `${b64({ alg: 'ES256', typ: 'JWT', kid: jwk.kid })}.${b64(claims)}`
  return `${signed}.${sign('sha256', Buffer.from(signed), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

export interface Heard {
  event: string
  payload: Record<string, unknown>
}

export interface Listener {
  client: SupabaseClient
  channel: RealtimeChannel
  heard: Heard[]
  // 'SUBSCRIBED', or the first failure: 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED'
  status: string
  error: string
  // Every status seen, in order.
  history: string[]
  presence: () => Record<string, unknown>
  close: () => Promise<void>
}

// The recipe we give the website: createClient with the access-token callback. `token` null = publishable key alone.
// `tokenRef.current` can change later, as the website does after a refresh.
export async function listen(
  token: string | null | { current: string },
  topic: string,
  opts: { private: boolean; presence?: boolean; tables?: string[] },
): Promise<Listener> {
  const l = local()
  const ref = typeof token === 'object' && token !== null ? token : token ? { current: token } : null
  const { createClient } = createRequire(import.meta.url)('@supabase/supabase-js') as typeof import('@supabase/supabase-js')
  const client = createClient(l.apiUrl, l.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(ref ? { accessToken: async () => ref.current } : {}),
  })
  if (ref) await client.realtime.setAuth()
  const heard: Heard[] = []
  const channel = client.channel(topic, { config: { private: opts.private } })
  channel.on('broadcast', { event: '*' }, (m) => heard.push({ event: m.event, payload: m.payload }))
  if (opts.presence) channel.on('presence', { event: 'sync' }, () => {})
  for (const table of opts.tables ?? []) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, (c) => heard.push({ event: `pg:${table}:${c.eventType}`, payload: c.new }))
  }
  const out = { client, channel, heard, status: '', error: '', history: [] as string[] } as Listener
  out.presence = () => channel.presenceState()
  out.close = async () => {
    await client.removeAllChannels()
    await client.realtime.disconnect()
  }
  await new Promise<void>((resolve) => {
    channel.subscribe((status, err) => {
      out.history.push(status)
      if (!out.status) {
        out.status = status
        out.error = err?.message ?? ''
        resolve()
      }
    })
  })
  return out
}

// What Spring does: the batch endpoint with the secret key. The answer is 202 even when nothing is delivered.
export async function serverBroadcast(topic: string, event: string, payload: object): Promise<number> {
  const l = local()
  return broadcastOver({ apikey: l.secretKey }, [{ topic, event, payload, private: true }])
}

export async function broadcastOver(headers: Record<string, string>, messages: object[]): Promise<number> {
  const l = local()
  const r = await fetch(`${l.apiUrl}/realtime/v1/api/broadcast`, {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ messages }),
  })
  return r.status
}

// Polls (no fixed sleep) until the condition holds.
export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 10_000): Promise<void> {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}

// Only for proving that something does NOT arrive: nothing can be waited for, so give it a fixed grace period.
export const GRACE_MS = 1500
export const grace = () => new Promise((r) => setTimeout(r, GRACE_MS))
