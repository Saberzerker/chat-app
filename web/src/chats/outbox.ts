import { ApiError, sendMessage, type Message } from '../api/api'
import { onUp } from './realtime'
import { byOrder, dropUnsent, flagUnsent, MAX_UNSENT, putUnsent, readUnsent, unsentPrefix, verdict, type Unsent } from './unsent'

// Sending is done here, not in the open chat, so a message written offline still goes out after the person leaves that
// chat. The list lives in storage (unsent.ts) and in memory; one tab at a time sends, in the order written, and every
// retry reuses the message's client_id, so the server saves it once however often it is sent.

let owner: string | null = null
let list: Unsent[] = []
const mem = new Map<string, Unsent>() // messages storage would not take (full or blocked): kept here, in order, until sent or deleted
let retrying = false
let wake: ((force: boolean) => void) | null = null
const subs = new Set<() => void>()
const savedFns = new Set<(m: Message) => void>()
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('chat-outbox')

const notify = () => subs.forEach((f) => f())
export const subscribeOutbox = (fn: () => void) => (subs.add(fn), () => void subs.delete(fn))
export const getUnsent = () => list
export const isRetrying = () => retrying
/** A message the server saved, sent by this tab or another one. */
export const onSaved = (fn: (m: Message) => void) => (savedFns.add(fn), () => void savedFns.delete(fn))

/** Storage is shared with other tabs and is the truth; messages it would not take are added from memory. */
function current(): Unsent[] {
  const stored = owner ? (readUnsent(owner) ?? []) : []
  return [...stored.filter((e) => !mem.has(e.clientId)), ...mem.values()].sort(byOrder) // memory wins: it is newer
}
/** Takes what is there now (another tab may have changed it); tells the screen only if it differs. */
function sync() {
  const now = current()
  if (JSON.stringify(now) === JSON.stringify(list)) return
  list = now
  notify()
}
const setRetrying = (r: boolean) => r !== retrying && ((retrying = r), notify())
const saved = (m: Message) => savedFns.forEach((f) => f(m))
channel?.addEventListener('message', (e) => {
  const m = e.data as Message | null
  if (m && owner && m.sender_id === owner && typeof m.seq === 'number' && typeof m.conversation_id === 'string') saved(m)
})

const touched = () => (sync(), wake?.(false))

/** False when too many are waiting; the caller keeps the text so nothing is lost. */
export function enqueue(chatId: string, content: string, replyTo?: string): boolean {
  if (!owner) return false
  const now = current()
  if (now.length >= MAX_UNSENT) return false
  const e: Unsent = { clientId: crypto.randomUUID(), chatId, content, at: Date.now(), n: Math.max(Date.now(), (now.at(-1)?.n ?? 0) + 1), failed: false, ...(replyTo ? { replyTo } : {}) }
  if (!putUnsent(owner, e)) mem.set(e.clientId, e)
  touched()
  return true
}
export function removeUnsent(clientId: string) {
  if (!owner) return
  mem.delete(clientId)
  dropUnsent(owner, clientId)
  touched()
}
function mark(clientId: string, failed: boolean) {
  if (!owner) return
  const m = mem.get(clientId)
  if (m) mem.set(clientId, { ...m, failed })
  else if (!flagUnsent(owner, clientId, failed)) {
    const e = list.find((x) => x.clientId === clientId)
    if (e && readUnsent(owner)?.some((x) => x.clientId === clientId)) mem.set(clientId, { ...e, failed }) // still stored but cannot be rewritten (full)
  }
  touched()
}
/** The Retry button: back in the queue at its old place, sent at once. */
export const retryUnsent = (clientId: string) => (mark(clientId, false), wake?.(true))

export const backoffMs = (failures: number) => Math.min(30_000, 1000 * 2 ** failures) * (0.5 + Math.random() / 2)
const IDLE_MS = 30_000 // also looks at storage now and then, in case another tab's change event was missed

/** Waits; an idle wait ends for any new message, a backoff wait only for a nudge (connection back, Retry). */
function sleep(ms: number, signal: AbortSignal, idle: boolean) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(id)
      signal.removeEventListener('abort', done)
      wake = null
      resolve()
    }
    const id = setTimeout(done, ms)
    signal.addEventListener('abort', done)
    wake = (force) => (force || idle) && done()
  })
}

async function loop(signal: AbortSignal) {
  let failures = 0
  while (!signal.aborted) {
    sync()
    const next = list.find((e) => !e.failed) // the oldest waiting message; one that can never succeed does not hold up the rest
    if (!next) {
      setRetrying(false)
      await sleep(IDLE_MS, signal, true)
      continue
    }
    try {
      const m = await sendMessage(next.chatId, next.clientId, next.content, next.replyTo)
      removeUnsent(next.clientId)
      failures = 0
      setRetrying(false)
      if (m?.client_id === next.clientId && typeof m.seq === 'number') {
        saved(m)
        channel?.postMessage(m)
      }
    } catch (e) {
      if (e instanceof ApiError && verdict(e.status) === 'failed') {
        mark(next.clientId, true)
      } else {
        setRetrying(true) // offline, server busy or down: same message, same client_id, later
        await sleep(backoffMs(failures++), signal, false)
      }
    }
  }
}

/** Starts sending this person's unsent messages; the returned function stops (logout, or leaving the app). */
export function startOutbox(userId: string): () => void {
  if (owner !== userId) {
    list = []
    mem.clear()
  }
  owner = userId
  sync()
  const ctl = new AbortController()
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && !e.key.startsWith(unsentPrefix(userId))) return
    sync()
    wake?.(false)
  }
  const nudge = () => wake?.(true)
  addEventListener('storage', onStorage)
  addEventListener('online', nudge)
  const offUp = onUp(nudge)
  // One tab holds the lock and sends; the others wait in line and take over if it closes. Without Web Locks every tab
  // sends; the server still saves each message once.
  if (navigator.locks) void navigator.locks.request(`chat-outbox-${userId}`, { signal: ctl.signal }, () => loop(ctl.signal)).catch(() => {})
  else void loop(ctl.signal)
  return () => {
    ctl.abort()
    mem.clear()
    removeEventListener('storage', onStorage)
    removeEventListener('online', nudge)
    offUp()
    setRetrying(false)
  }
}
