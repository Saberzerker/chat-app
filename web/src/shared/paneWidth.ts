import type { LabelKey } from '../lang/i18n'

/** A pane whose width the person can drag. Its width lives in `prop` on the parent of the handle, saved per device under `key`. */
export type Pane = {
  key: string
  prop: string
  label: LabelKey
  min: number
  def: number
  /** The largest width for a page (the handle's parent) this wide; never below `min`. */
  max: (page: number) => number
  /** The pane's edge the handle sits on: the room chat's inline start, or the list's inline end. */
  edge: 'start' | 'end'
}

/** Room chat beside the repo views (split view): the views keep at least 360 px. */
export const ROOM_CHAT: Pane = { key: 'chat.roomChatWidth', prop: '--room-chat-w', label: 'roomChatResize', min: 320, def: 380, max: (p) => p - 360, edge: 'start' }
/** Chat or room list beside the open chat: at most 480, and the chat side keeps 680 (a repo room's views and chat). */
export const LIST: Pane = { key: 'chat.listWidth', prop: '--list-w', label: 'listResize', min: 280, def: 340, max: (p) => Math.min(480, p - 680), edge: 'end' }

export const STEP = 16

export const maxWidth = (pane: Pane, page: number) => Math.max(pane.min, Math.round(pane.max(page)))
export const clampWidth = (pane: Pane, w: number, max: number) => Math.round(Math.min(Math.max(w, pane.min), Math.max(pane.min, max)))

/** Moving the handle to the right grows the pane when it sits on the pane's left side, i.e. the inline start in RTL or the inline end in LTR. */
const growsRight = (pane: Pane, rtl: boolean) => (pane.edge === 'end') !== rtl

/** The width after a key on the handle, or null for keys it ignores. Arrows move the handle on screen by STEP. */
export function keyWidth(pane: Pane, key: string, w: number, max: number, rtl: boolean): number | null {
  const sign = growsRight(pane, rtl) ? 1 : -1
  if (key === 'ArrowLeft') return clampWidth(pane, w - STEP * sign, max)
  if (key === 'ArrowRight') return clampWidth(pane, w + STEP * sign, max)
  if (key === 'Home') return pane.min
  if (key === 'End') return clampWidth(pane, max, max)
  return null
}

/** Pointer drag: `dx` is how far the pointer moved right since the press. */
export const dragWidth = (pane: Pane, start: number, dx: number, max: number, rtl: boolean) =>
  clampWidth(pane, start + (growsRight(pane, rtl) ? dx : -dx), max)

export function savedWidth(pane: Pane): number {
  try {
    const v = Number(localStorage.getItem(pane.key))
    return Number.isFinite(v) && v > 0 ? v : pane.def
  } catch {
    return pane.def
  }
}
export function saveWidth(pane: Pane, w: number | null) {
  try {
    if (w === null) localStorage.removeItem(pane.key)
    else localStorage.setItem(pane.key, String(w))
  } catch {
    // not saved: the next visit uses the default width
  }
}
