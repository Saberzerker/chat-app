import type { ListItem, Message } from '../api/api'
import type { Change } from './messages'

const newest = (c: ListItem) => Date.parse(c.last_message?.created_at ?? c.created_at)
const byNewest = (a: ListItem, b: ListItem) => newest(b) - newest(a)

/**
 * A live message moves its chat to the top. Someone else's message counts as unread unless that chat is open.
 * Returns null for a chat the list does not have (a message from someone new): the caller fetches the list.
 */
export function applyMessage(chats: ListItem[], m: Message, meId: string, openId: string | null): ListItem[] | null {
  const at = chats.findIndex((c) => c.id === m.conversation_id)
  if (at < 0) return null
  const c = chats[at]
  if (c.last_message && m.seq <= c.last_message.seq) return chats // already counted (a repeat, or an older one)
  const unread = m.sender_id === meId ? c.unread_count : openId === c.id ? 0 : c.unread_count + 1
  return [{ ...c, last_message: m, unread_count: unread }, ...chats.slice(0, at), ...chats.slice(at + 1)]
}

/**
 * An edit or erase of a message: the preview follows when it is the chat's last one. An edit patches the text; an erase
 * clears the preview (the caller then fetches the list for the message before it). Same array when it is not a last message.
 */
export function applyChange(chats: ListItem[], c: Change & { conversation_id: string }): ListItem[] {
  const at = chats.findIndex((x) => x.id === c.conversation_id && x.last_message?.id === c.id)
  if (at < 0) return chats
  const last = chats[at].last_message!
  const next = c.deleted_at ? null : typeof c.content === 'string' && (last.content !== c.content || last.edited_at !== c.edited_at) ? { ...last, content: c.content, edited_at: c.edited_at ?? last.edited_at } : last
  return next === last ? chats : chats.map((x, i) => (i === at ? { ...x, last_message: next } : x))
}

/**
 * The list fetched from the server, merged with what this screen knows:
 * - a chat that already has a newer message here keeps it (the answer was asked for before that message came);
 * - a chat the person opened here shows no unread up to the newest message they saw (read receipts come in stage 3,
 *   so the server still counts them and a reload brings the count back).
 */
export function mergeList(server: ListItem[], have: ListItem[], seen: ReadonlyMap<string, number>): ListItem[] {
  const mine = new Map(have.map((c) => [c.id, c]))
  return server
    .map((c) => {
      const old = mine.get(c.id)
      const item = old?.last_message && (!c.last_message || old.last_message.seq > c.last_message.seq) ? { ...c, last_message: old.last_message, unread_count: old.unread_count } : c
      const upTo = seen.get(c.id)
      return upTo !== undefined && (item.last_message?.seq ?? 0) <= upTo && item.unread_count ? { ...item, unread_count: 0 } : item
    })
    .sort(byNewest)
}
