// When one dialog or menu is swapped for another in the same render (New menu -> New chat), the new one should send
// focus back to where the first one came from, not to the menu item that is gone. The one leaving leaves its opener here.
export const handoff: { el: HTMLElement | null } = { el: null }
export function leave(opener: HTMLElement | null) {
  handoff.el = opener
  queueMicrotask(() => (handoff.el = null))
}
