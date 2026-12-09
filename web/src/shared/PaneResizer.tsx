import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { t } from '../lang/i18n'
import { clampWidth, dragWidth, keyWidth, maxWidth, savedWidth, saveWidth, type Pane } from './paneWidth'

/**
 * A drag handle placed between two panes in a flex row. It sets `pane.prop` on its parent (the page),
 * so the pane's CSS reads the width from there; the maximum follows the page's width.
 */
export function PaneResizer({ pane }: { pane: Pane }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(() => savedWidth(pane))
  const [max, setMax] = useState(Number.MAX_SAFE_INTEGER)
  const drag = useRef<{ x: number; w: number } | null>(null)
  const shown = clampWidth(pane, width, max)

  useLayoutEffect(() => {
    const page = ref.current?.parentElement
    if (!page) return
    const measure = () => setMax(maxWidth(pane, page.clientWidth))
    measure()
    if (typeof ResizeObserver === 'undefined') return // jsdom
    const ro = new ResizeObserver(measure) // the page also changes when the other resizable pane does
    ro.observe(page)
    return () => ro.disconnect()
  }, [pane])
  useLayoutEffect(() => ref.current?.parentElement?.style.setProperty(pane.prop, `${shown}px`), [pane, shown])

  const rtl = () => getComputedStyle(ref.current!).direction === 'rtl'

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault() // no text selection while dragging
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, w: shown }
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setWidth(dragWidth(pane, drag.current.w, e.clientX - drag.current.x, max, rtl()))
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    saveWidth(pane, shown)
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const w = keyWidth(pane, e.key, shown, max, rtl())
    if (w === null) return
    e.preventDefault()
    setWidth(w)
    saveWidth(pane, w)
  }
  const reset = () => {
    setWidth(pane.def)
    saveWidth(pane, null)
  }

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label={t(pane.label)}
      aria-valuenow={shown}
      aria-valuemin={pane.min}
      aria-valuemax={max}
      tabIndex={0}
      className="pane-resizer"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      onDoubleClick={reset}
    />
  )
}
