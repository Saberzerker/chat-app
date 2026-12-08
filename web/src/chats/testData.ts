import type { ListItem, Message } from '../api/api'

// Small builders for the tests of this folder.
export const msg = (seq: number, over: Partial<Message> = {}): Message => ({
  id: `id-${seq}`,
  conversation_id: 'c1',
  sender_id: 'bob',
  seq,
  client_id: `client-${seq}`,
  kind: 'text',
  content: `message ${seq}`,
  created_at: new Date(2026, 11, 8, 10, seq % 60).toISOString(),
  ...over,
})
export const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msg(from + i))
export const item = (id: string, over: Partial<ListItem> = {}): ListItem => ({ id, type: 'direct', created_at: new Date(2026, 11, 1).toISOString(), other_user: { id: `u-${id}`, username: id, display_name: id }, last_message: null, unread_count: 0, name: null, ...over })
