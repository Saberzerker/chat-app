import { createContext, useContext } from 'react'
import type { ListItem } from '../api/api'
import type { Me } from '../session/session'

/** What every screen inside the app frame can use. S2-8 adds live updates to `chats`. */
export type AppContext = {
  me: Me
  chats: ListItem[]
  /** Fetch the chat list again (after starting a chat). */
  reloadChats: () => void
}
export const AppCtx = createContext<AppContext | null>(null)
export function useApp(): AppContext {
  const c = useContext(AppCtx)
  if (!c) throw new Error('useApp outside the app frame')
  return c
}
