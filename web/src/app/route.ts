import { useSyncExternalStore } from 'react'

// The address and the open dialog, kept in the browser's history so Back closes a dialog and a reload keeps the page.
export type SettingsSection = 'profile' | 'language' | 'appearance' | 'notifications'
export type Modal =
  | { kind: 'new-chat' }
  | { kind: 'new-group' }
  | { kind: 'new-menu' }
  | { kind: 'group-info' }
  | { kind: 'group-details'; id: string }
  | { kind: 'group-edit' }
  | { kind: 'group-add' }
  | { kind: 'settings'; section: SettingsSection | null }
  /** panel: opened from inside a chat; on a wide screen it shows in the chat's side panel (P-3), else a dialog / sheet */
  | { kind: 'profile'; id: string; panel?: boolean }
  | { kind: 'new-repo-room' }
  | { kind: 'invite-link'; id: string; name: string }
  | { kind: 'open-invite' }
  | { kind: 'join-requests'; id: string; repo: string }
export type Route = { path: string; modal: Modal | null }

// history.back() answers later (popstate). Until then a second close must do nothing, and anything else asked in
// between (go to a page, open another dialog) waits for the answer, or it would land one step too far back.
let closing = false
let afterClose: (() => void) | null = null
let closeTimer: ReturnType<typeof setTimeout> | undefined
function closed() {
  clearTimeout(closeTimer)
  closing = false
  const next = afterClose
  afterClose = null
  next?.()
}
const read = (): Route => ({ path: location.pathname, modal: history.state?.modal ?? null })
let route: Route
const listeners = new Set<() => void>()
const emit = () => {
  route = read()
  listeners.forEach((l) => l())
}

/** A reload closes dialogs: drop a dialog left in the history entry. */
export function initRoute() {
  if (history.state?.modal) history.replaceState(null, '')
  route = read()
  addEventListener('popstate', () => {
    emit()
    if (closing) closed()
  })
}
initRoute()

export const getRoute = () => route
export const useRoute = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    getRoute,
  )

/** Go to a page. If a dialog is open its history entry is reused, so Back goes to where the dialog was opened. */
export function navigate(path: string) {
  if (closing) return void (afterClose = () => navigate(path))
  if (path === location.pathname && !route.modal) return
  if (route.modal) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
  emit()
}
export function openModal(modal: Modal) {
  if (closing) return void (afterClose = () => openModal(modal))
  history.pushState({ modal }, '')
  emit()
}
/** Swap one dialog for another (New menu -> New chat) without adding a Back step. */
export function replaceModal(modal: Modal) {
  if (closing) return void (afterClose = () => replaceModal(modal))
  history.replaceState({ modal }, '')
  emit()
}
export function closeModal() {
  if (!route.modal || closing) return
  closing = true
  closeTimer = setTimeout(closed, 1000) // popstate never came: do not stay stuck
  history.back() // popstate then updates the route
}

/** Archived chats open under /archived/{id}, so the archived list stays beside them. */
export const inArchive = (path: string) => path === '/archived' || path.startsWith('/archived/')
/** The Repo rooms page is /rooms, and a room opened from it /rooms/{id}. */
export const inRooms = (path: string) => path === '/rooms' || path.startsWith('/rooms/')
export const chatIdOf = (path: string) => /^\/(?:chats|archived|rooms)\/([^/]+)\/?$/.exec(path)?.[1] ?? null
