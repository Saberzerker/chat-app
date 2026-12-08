import type { Message, MessagePage } from '../api/api'
import { KEEP, mergeBySeq, settle, type Pending } from './messages'

export type ChatState = {
  status: 'loading' | 'ok' | 'error'
  messages: Message[]
  /** Older messages exist than the first one we hold. */
  hasMore: boolean
  pending: Pending[]
}
export const initialChat: ChatState = { status: 'loading', messages: [], hasMore: false, pending: [] }

export type ChatAction =
  | { t: 'loaded'; page: MessagePage }
  | { t: 'failed' }
  | { t: 'loading' }
  | { t: 'older'; page: MessagePage }
  | { t: 'incoming'; messages: Message[] }
  | { t: 'reset'; page: MessagePage } // too much was missed: start again from the newest page
  | { t: 'trim' }
  | { t: 'queued'; pending: Pending }
  | { t: 'unsent'; clientId: string }

export function chatReducer(s: ChatState, a: ChatAction): ChatState {
  switch (a.t) {
    case 'loaded': // live messages may already be here: merge, never replace
      return { ...s, status: 'ok', messages: mergeBySeq(s.messages, a.page.messages), hasMore: a.page.has_more, pending: settle(s.pending, a.page.messages) }
    case 'failed':
      return s.status === 'ok' ? s : { ...s, status: 'error' }
    case 'loading':
      return { ...s, status: 'loading' }
    case 'older':
      return { ...s, messages: mergeBySeq(s.messages, a.page.messages), hasMore: a.page.has_more }
    case 'incoming': {
      const messages = mergeBySeq(s.messages, a.messages)
      return messages === s.messages ? { ...s, pending: settle(s.pending, a.messages) } : { ...s, messages, pending: settle(s.pending, a.messages) }
    }
    case 'reset':
      return { ...s, status: 'ok', messages: a.page.messages, hasMore: a.page.has_more, pending: settle(s.pending, a.page.messages) }
    case 'trim':
      return s.messages.length <= KEEP ? s : { ...s, messages: s.messages.slice(-KEEP), hasMore: true }
    case 'queued':
      return { ...s, pending: [...s.pending, a.pending] }
    case 'unsent':
      return { ...s, pending: s.pending.map((p) => (p.clientId === a.clientId ? { ...p, failed: true } : p)) }
  }
}
