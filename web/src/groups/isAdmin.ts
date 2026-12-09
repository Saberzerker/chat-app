import type { Conversation } from '../api/api'

/** Whether this person is an admin of the group right now (never after leaving: the list of a leaver is only a snapshot). */
export const isAdmin = (chat: Conversation, meId: string) => chat.left_at_seq == null && chat.members.some((m) => m.id === meId && m.role === 'admin')
