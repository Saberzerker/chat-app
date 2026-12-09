import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { t } from '../lang/i18n'
import { clampWidth, DEFAULT_WIDTH, dragWidth, keyWidth, maxWidth, MIN_WIDTH, savedWidth, saveWidth } from './chatWidth'

/** The drag handle on the room chat's inline-start edge. It sets `--room-chat-w` on the chat section (its parent). */
export function ChatResizer() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(savedWidth)
  const [max, setMax] = useState(Number.MAX_SAFE_INTEGER)
  const drag = useRef<{ x: number; w: number } | null>(null)
  const shown = clampWidth(width, max)

  useLayoutEffect(() => {
    const page = ref.current?.parentElement?.parentElement
    if (!page) return
    const measure = () => setMax(maxWidth(page.clientWidth))
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  useLayoutEffect(() => ref.current?.parentElement?.style.setProperty('--room-chat-w', `${shown}px`), [shown])

  const rtl = () => getComputedStyle(ref.current!).direction === 'rtl'

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault() // no text selection while dragging
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, w: shown }
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setWidth(dragWidth(drag.current.w, e.clientX - drag.current.x, max, rtl()))
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    saveWidth(shown)
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const w = keyWidth(e.key, shown, max, rtl())
    if (w === null) return
    e.preventDefault()
    setWidth(w)
    saveWidth(w)
  }
  const reset = () => {
    setWidth(DEFAULT_WIDTH)
    saveWidth(null)
  }

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label={t('roomChatResize')}
      aria-valuenow={shown}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={clampWidth(max, max)}
      tabIndex={0}
      className="room-resizer"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      onDoubleClick={reset}
    />
  )
}
