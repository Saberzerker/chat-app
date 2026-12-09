import { putReceipts, type ListItem } from '../api/api'

// What this device has already told the server, per chat, so a repeat costs nothing. Cursors only go up; a failed call is
// forgotten (not counted as told) and the next trigger (a message, a reconnect, a scroll) sends it again.
const told = new Map<string, { delivered: number; read: number }>()
const waiting = new Map<string, { seq: number; timer: ReturnType<typeof setTimeout> }>()
const READ_WAIT = 500 // the reader may still be scrolling

const entry = (chat: string) => told.get(chat) ?? (told.set(chat, { delivered: 0, read: 0 }), told.get(chat)!)

/** A message of someone else reached this device. */
export function markDelivered(chat: string, seq: number) {
  const e = entry(chat)
  if (seq <= e.delivered) return
  const before = e.delivered
  e.delivered = seq
  putReceipts(chat, { delivered_seq: seq }).catch(() => void (e.delivered === seq && (e.delivered = before)))
}

/** The reader is at the bottom of the chat with this newest message in view. Waits for the scrolling to stop. */
export function markRead(chat: string, seq: number) {
  const e = entry(chat)
  const w = waiting.get(chat)
  if (seq <= Math.max(e.read, w?.seq ?? 0)) return
  clearTimeout(w?.timer)
  waiting.set(chat, {
    seq,
    timer: setTimeout(() => {
      waiting.delete(chat)
      const before = e.read
      e.read = seq
      putReceipts(chat, { read_seq: seq }).catch(() => void (e.read === seq && (e.read = before)))
    }, READ_WAIT),
  })
}

/** The list was fetched: chats with unread messages have messages that reached this device now. */
export function deliverUnread(chats: ListItem[]) {
  // shortcut: at most 30 calls per load; the rest are told when a message arrives or the list loads again
  chats.filter((c) => c.unread_count > 0 && c.last_message).slice(0, 30).forEach((c) => markDelivered(c.id, c.last_message!.seq))
}

/** Logout or another person: nothing told so far counts for the next one. */
export function resetReceipts() {
  told.clear()
  waiting.forEach((w) => clearTimeout(w.timer))
  waiting.clear()
}
