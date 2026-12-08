/** Close enough to the bottom to count as "at the bottom" (a few pixels of rounding, a half-line of padding). */
export const AT_BOTTOM_PX = 48
export const isAtBottom = (el: { scrollTop: number; scrollHeight: number; clientHeight: number }) => el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_PX

/** Older messages were added above: move down by exactly the height they added, so what the reader looks at does not move. */
export const scrollTopAfterPrepend = (before: { scrollTop: number; scrollHeight: number }, heightNow: number) => before.scrollTop + (heightNow - before.scrollHeight)
