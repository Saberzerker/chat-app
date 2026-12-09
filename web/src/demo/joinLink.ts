import { useSyncExternalStore } from 'react'

// A share link is /#join=<token>. The token is a secret: read once when this file loads (main.tsx imports it first),
// taken out of the address at once, and kept in this variable only (never storage, never logged).
export type JoinLink = { token: string | null } | null // token null: the link was malformed, which counts as ended

let link: JoinLink = null
const listeners = new Set<() => void>()

function take() {
  const params = new URLSearchParams(location.hash.slice(1))
  if (!params.has('join')) return
  const token = params.get('join')
  link = { token: token && /^[A-Za-z0-9_-]{16,200}$/.test(token) ? token : null }
  history.replaceState(history.state, '', location.pathname + location.search)
  listeners.forEach((l) => l())
}
take()
addEventListener('hashchange', take) // a link pasted into a tab that is already open

export const getJoinLink = () => link
export function endJoinLink() {
  link = null
  listeners.forEach((l) => l())
}
export const useJoinLink = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    getJoinLink,
  )
