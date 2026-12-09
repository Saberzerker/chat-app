import type { Message, MessagePage } from '../api/api'
import { applyChanges, type Change, KEEP, mergeBySeq } from './messages'

export type ChatState = {
  status: 'loading' | 'ok' | 'error'
  messages: Message[]
  /** Older messages exist than the first one we hold. */
  hasMore: boolean
}
export const initialChat: ChatState = { status: 'loading', messages: [], hasMore: false }

export type ChatAction =
  | { t: 'loaded'; page: MessagePage }
  | { t: 'failed' }
  | { t: 'loading' }
  | { t: 'older'; page: MessagePage }
  | { t: 'incoming'; messages: Message[] }
  | { t: 'reset'; page: MessagePage } // too much was missed: start again from the newest page
  | { t: 'changes'; changes: Change[] } // edits and erasures
  | { t: 'trim' }

export function chatReducer(s: ChatState, a: ChatAction): ChatState {
  switch (a.t) {
    case 'loaded': // live messages may already be here: merge, never replace
      return { ...s, status: 'ok', messages: mergeBySeq(s.messages, a.page.messages), hasMore: a.page.has_more }
    case 'failed':
      return s.status === 'ok' ? s : { ...s, status: 'error' }
    case 'loading':
      return { ...s, status: 'loading', messages: [], hasMore: false } // a fresh start (retry, or back to the newest after a search)
    case 'older':
      return { ...s, messages: mergeBySeq(s.messages, a.page.messages), hasMore: a.page.has_more }
    case 'incoming': {
      const messages = mergeBySeq(s.messages, a.messages)
      return messages === s.messages ? s : { ...s, messages }
    }
    case 'reset':
      return { ...s, status: 'ok', messages: a.page.messages, hasMore: a.page.has_more }
    case 'changes': {
      const messages = applyChanges(s.messages, a.changes)
      return messages === s.messages ? s : { ...s, messages }
    }
    case 'trim':
      return s.messages.length <= KEEP ? s : { ...s, messages: s.messages.slice(-KEEP), hasMore: true }
  }
}
