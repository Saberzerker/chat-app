import { createContext, useContext } from 'react'
import type { ListItem } from '../api/api'
import type { Me } from '../session/session'

/** What every screen inside the app frame can use. `chats` follows live messages. */
export type AppContext = {
  me: Me
  chats: ListItem[]
  /** Fetch the chat list again (after starting a chat). */
  reloadChats: () => void
  /** The person opened a chat: its unread count clears (on this screen only, until read receipts). */
  markRead: (chatId: string) => void
  /** A chat deleted for me (here or on another device): off the list now, and its page closes if it is open. */
  dropChat: (chatId: string) => void
  /** Replace your own profile after saving it. */
  setMe: (me: Me) => void
}
export const AppCtx = createContext<AppContext | null>(null)
export function useApp(): AppContext {
  const c = useContext(AppCtx)
  if (!c) throw new Error('useApp outside the app frame')
  return c
}
