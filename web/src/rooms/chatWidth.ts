/** Width of the room chat beside the repo views (split view only). One saved width for every room on this device. */
export const MIN_WIDTH = 320
export const DEFAULT_WIDTH = 380
const VIEWS_MIN = 360 // the repo views keep at least this much
export const STEP = 16

export const maxWidth = (pageWidth: number) => Math.max(MIN_WIDTH, pageWidth - VIEWS_MIN)
export const clampWidth = (w: number, max: number) => Math.round(Math.min(Math.max(w, MIN_WIDTH), Math.max(MIN_WIDTH, max)))

/**
 * The width after a key on the handle, or null for keys it ignores.
 * Arrows move the handle on screen; the handle is on the chat's inline-start edge, so in RTL the sign flips.
 */
export function keyWidth(key: string, w: number, max: number, rtl: boolean): number | null {
  const grow = rtl ? 1 : -1 // moving the handle right grows the chat only in RTL
  if (key === 'ArrowLeft') return clampWidth(w - STEP * grow, max)
  if (key === 'ArrowRight') return clampWidth(w + STEP * grow, max)
  if (key === 'Home') return MIN_WIDTH
  if (key === 'End') return clampWidth(max, max)
  return null
}

/** Pointer drag: `dx` is how far the pointer moved right since the press. */
export const dragWidth = (start: number, dx: number, max: number, rtl: boolean) => clampWidth(start + (rtl ? dx : -dx), max)

const KEY = 'chat.roomChatWidth'
export function savedWidth(): number {
  try {
    const v = Number(localStorage.getItem(KEY))
    return Number.isFinite(v) && v > 0 ? v : DEFAULT_WIDTH
  } catch {
    return DEFAULT_WIDTH
  }
}
export function saveWidth(w: number | null) {
  try {
    if (w === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(w))
  } catch {
    // not saved: the next visit uses the default width
  }
}
