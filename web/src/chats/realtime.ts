import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { Message } from '../api/api'
import type { Change } from './messages'
import { getToken, subscribe as onSession } from '../session/session'

// Live delivery: Supabase Realtime, the private channel user:{my id}, event message.created (the message as payload).
// Browsers only listen; the server announces. The address and publishable key are baked in at build time; without them
// the site works as before, just not live (people see new messages on reload).
const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const liveConfigured = Boolean(URL && KEY)

const messageFns = new Set<(m: Message) => void>()
const changeFns = new Set<(c: Change & { conversation_id: string }) => void>()
const upFns = new Set<() => void>()
const add = <T>(set: Set<T>, fn: T) => (set.add(fn), () => void set.delete(fn))
/** Every live message, for every chat of this person. */
export const onMessage = (fn: (m: Message) => void) => add(messageFns, fn)
/** A join request of a repo room changed (status pending, approved, declined or withdrawn). Admins hear about requests, the asker about the decision. */
export type JoinEvent = { request_id: string; conversation_id: string; user_id: string; status: string }
const joinFns = new Set<(e: JoinEvent) => void>()
export const onJoinRequest = (fn: (e: JoinEvent) => void) => add(joinFns, fn)
/** chat.updated: a chat of mine changed. `hidden` (I deleted it on some device), `deleted` (a repo room is gone for everyone), `left`, and others (renamed, photo...). */
export type ChatEvent = { conversation_id: string; reason: string }
const chatFns = new Set<(e: ChatEvent) => void>()
export const onChatUpdated = (fn: (e: ChatEvent) => void) => add(chatFns, fn)
/** An edit or an erase of any message of this person's chats. */
export const onChange = (fn: (c: Change & { conversation_id: string }) => void) => add(changeFns, fn)
/** Each time the connection is up, the first time and after every reconnect: fetch what was missed. */
export const onUp = (fn: () => void) => add(upFns, fn)

export type OwnReceipt = { conversation_id: string; delivered_seq: number; read_seq: number; unread_count: number }
export type MemberReceipt = { conversation_id: string; user_id: string; delivered_seq: number; read_seq: number }
const ownFns = new Set<(r: OwnReceipt) => void>()
const memberFns = new Set<(r: MemberReceipt) => void>()
/** My own cursors moved (on any of my devices), with my new unread count for that chat. */
export const onOwnReceipt = (fn: (r: OwnReceipt) => void) => add(ownFns, fn)
/** Someone moved their cursors in a chat where I have sent messages: my ticks may change. */
export const onMemberReceipt = (fn: (r: MemberReceipt) => void) => add(memberFns, fn)

// The open connection, for the channels that belong to one screen (typing, presence). Null until it exists and after logout.
let current: SupabaseClient | null = null
/** Joins a private channel on the live connection and leaves it again with the returned function. `setup` adds the listeners, calls `subscribe`, and may return its own cleanup. Does nothing without a connection. */
export function joinChannel(topic: string, setup: (ch: RealtimeChannel) => void | (() => void)): () => void {
  const client = current
  if (!client) return () => {}
  let ch: RealtimeChannel | null = null
  let off: void | (() => void)
  let gone = false
  void client.realtime.setAuth().then(() => {
    if (gone || current !== client) return
    ch = client.channel(topic, { config: { private: true } })
    off = setup(ch) // the library rejoins by itself after a reconnect
  })
  return () => {
    gone = true
    if (typeof off === 'function') off()
    if (ch) void client.removeChannel(ch)
  }
}

export type Live ='connecting' | 'up' | 'down'
let live: Live = 'connecting'
const liveFns = new Set<() => void>()
export const getLive = () => live
/** Runs when the connection goes up or down (not while it is still being opened for the first time). */
export const onLive = (fn: () => void) => add(liveFns, fn)
const setLive = (l: Live) => l !== live && ((live = l), liveFns.forEach((f) => f()))

const isMessage = (p: unknown): p is Message => {
  const m = p as Message | null
  return !!m && typeof m.seq === 'number' && typeof m.conversation_id === 'string' && typeof m.sender_id === 'string' && typeof m.client_id === 'string'
}

const isChange = (p: unknown) => {
  const m = p as Partial<Change & { conversation_id: string }> | null
  return !!m && typeof m.id === 'string' && typeof m.conversation_id === 'string'
}

/** Opens the connection for this person; the returned function closes everything (logout, or another person). */
export function connectLive(userId: string): () => void {
  if (!liveConfigured) return () => {}
  let stopped = false
  let client: SupabaseClient | null = null
  let channel: RealtimeChannel | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let failures = 0

  async function join() {
    if (!client) return
    await client.realtime.setAuth() // before subscribing, or the private channel is refused
    if (stopped) return
    const ch = client.channel(`user:${userId}`, { config: { private: true } })
    ch.on('broadcast', { event: 'message.created' }, (e) => isMessage(e.payload) && messageFns.forEach((f) => f(e.payload as Message)))
    ch.on('broadcast', { event: 'join_request.updated' }, (e) => {
      const p = e.payload as JoinEvent | null
      if (p && typeof p.conversation_id === 'string') joinFns.forEach((f) => f(p))
    })
    for (const event of ['message.updated', 'message.deleted'])
      ch.on('broadcast', { event }, (e) => isChange(e.payload) && changeFns.forEach((f) => f(e.payload as Change & { conversation_id: string })))
    ch.on('broadcast', { event: 'chat.updated' }, (e) => {
      const p = e.payload as ChatEvent | null
      if (p && typeof p.conversation_id === 'string') chatFns.forEach((f) => f(p))
    })
    ch.on('broadcast', { event: 'receipt.updated' }, (e) => ownFns.forEach((f) => f(e.payload as OwnReceipt)))
    ch.on('broadcast', { event: 'receipt.member_updated' }, (e) => memberFns.forEach((f) => f(e.payload as MemberReceipt)))
    channel = ch
    ch.subscribe((status) => {
      if (stopped || ch !== channel) return
      if (status === 'SUBSCRIBED') {
        failures = 0
        setLive('up')
        upFns.forEach((f) => f())
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        // Start over on a fresh channel after a pause that grows to half a minute.
        channel = null
        setLive('down')
        void client?.removeChannel(ch)
        retry = setTimeout(() => ((retry = undefined), void join()), Math.min(30_000, 1000 * 2 ** failures++))
      }
    })
  }

  import('@supabase/supabase-js').then(({ createClient }) => {
    if (stopped) return
    client = createClient(URL!, KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      accessToken: async () => getToken(), // our own session is the only login; never a second one inside supabase-js
    })
    current = client
    void join()
  })

  // The network came back while we were waiting to retry: do not wait out the rest of the pause.
  const onOnline = () => {
    if (retry === undefined || stopped) return
    clearTimeout(retry)
    retry = undefined
    void join()
  }
  addEventListener('online', onOnline)

  let token = getToken()
  const unSession = onSession(() => {
    const now = getToken()
    if (now && now !== token) void client?.realtime.setAuth() // a renewed token reaches the open channel
    token = now
  })

  return () => {
    stopped = true
    clearTimeout(retry)
    removeEventListener('online', onOnline)
    setLive('connecting')
    unSession()
    const c = client
    client = current = null
    void c?.removeAllChannels().then(() => c.realtime.disconnect()) // logout does not close the socket by itself
  }
}
