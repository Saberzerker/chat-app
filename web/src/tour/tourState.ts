import { useSyncExternalStore } from 'react'

// "Tour done" is remembered per account id in this browser, like setup (the server has no field for it).
// shortcut: another device shows the tour once more; move to the profile if that annoys people.
const KEY = (id: string) => `chat.tour-done.${id}`

export function isTourDone(id: string): boolean {
  try {
    return localStorage.getItem(KEY(id)) === '1'
  } catch {
    return false
  }
}
function markTourDone(id: string) {
  try {
    localStorage.setItem(KEY(id), '1')
  } catch {
    // Storage blocked: the tour may show again after the next setup, which is harmless.
  }
}

let open = false
const listeners = new Set<() => void>()
const set = (v: boolean) => {
  open = v
  listeners.forEach((l) => l())
}

/** "Show the tour again": always starts. */
export const startTour = () => set(true)
/** After setup: starts only if this account has not seen the tour here. */
export const startTourOnce = (id: string) => isTourDone(id) || set(true)
export function endTour(id: string) {
  markTourDone(id)
  set(false)
}
export const useTourOpen = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => open,
  )

/** Where the card goes beside the target: after it, below, above, else before; always inside the window. */
export function placeCard(r: { top: number; right: number; bottom: number; left: number }, c: { w: number; h: number }, v: { w: number; h: number }, gap = 12, m = 8) {
  const fit = (p: number, s: number, max: number) => Math.max(m, Math.min(p, max - s - m))
  if (r.right + gap + c.w <= v.w - m) return { x: r.right + gap, y: fit(r.top, c.h, v.h) }
  if (r.bottom + gap + c.h <= v.h - m) return { x: fit(r.left, c.w, v.w), y: r.bottom + gap }
  if (r.top - gap - c.h >= m) return { x: fit(r.left, c.w, v.w), y: r.top - gap - c.h }
  return { x: fit(r.left - gap - c.w, c.w, v.w), y: fit(r.top, c.h, v.h) }
}
