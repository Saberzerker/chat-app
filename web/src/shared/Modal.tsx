import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../lang/i18n'
import { BackIcon, CloseIcon } from './icons'
import { handoff, leave } from './focusReturn'
import { lastInputWasKeyboard } from './inputMode'

type Variant = 'dialog' | 'sheet' | 'small'
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

let openCount = 0
/** Everything behind an open dialog is unreachable (keyboard, screen reader, taps) while it is open. */
function useBackgroundInert() {
  useEffect(() => {
    const root = document.getElementById('root')
    if (openCount++ === 0) root?.setAttribute('inert', '')
    return () => {
      if (--openCount === 0) root?.removeAttribute('inert')
    }
  }, [])
}

/** The phone keyboard shrinks the visible area: lift the sheet's bottom to its top edge so the list is never covered. */
function useKeyboardInset(panel: React.RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const vv = window.visualViewport
    const el = panel.current
    if (!on || !vv || !el) return
    const update = () => el.style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`)
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [panel, on])
}

/** Dragging the grip or title down closes the sheet: follows the finger, then flies off or springs back. Set through
 *  the element's style object (not an attribute), which the strict CSP allows. */
function useSheetDrag(panel: React.RefObject<HTMLElement | null>, close: () => void, on: boolean) {
  const start = useRef<{ y: number; t: number } | null>(null)
  if (!on) return {}
  const set = (v: string) => panel.current?.style.setProperty('--drag', v)
  return {
    onPointerDown(e: PointerEvent) {
      if ((e.target as HTMLElement).closest('button')) return
      start.current = { y: e.clientY, t: performance.now() }
      e.currentTarget.setPointerCapture(e.pointerId)
      panel.current?.classList.add('is-dragging')
    },
    onPointerMove(e: PointerEvent) {
      if (start.current) set(`${Math.max(0, e.clientY - start.current.y)}px`)
    },
    onPointerUp(e: PointerEvent) {
      const s = start.current
      if (!s) return
      start.current = null
      panel.current?.classList.remove('is-dragging')
      const dy = Math.max(0, e.clientY - s.y)
      const speed = dy / Math.max(1, performance.now() - s.t)
      if (dy > 120 || (dy > 30 && speed > 0.6)) {
        set('100%')
        setTimeout(close, 200)
      } else set('0px')
    },
    onPointerCancel() {
      start.current = null
      panel.current?.classList.remove('is-dragging')
      set('0px')
    },
  }
}

/**
 * A dialog (desktop), a bottom sheet (phone) or a small centered notice. Focus goes in, stays in, and returns to
 * where it came from; Esc closes; everything behind is inert.
 */
export function Modal({ title, variant, onClose, onBack, tall = false, narrow = false, children }: { title: string; variant: Variant; onClose: () => void; onBack?: () => void; tall?: boolean; narrow?: boolean; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [firstOpener] = useState(() => document.activeElement as HTMLElement | null) // read in render: child effects move focus first
  const [keyboard] = useState(lastInputWasKeyboard)
  const closeRef = useRef(onClose)
  useEffect(() => void (closeRef.current = onClose))
  useBackgroundInert()
  useKeyboardInset(panel, variant === 'sheet')
  const drag = useSheetDrag(panel, () => closeRef.current(), variant === 'sheet')

  useEffect(() => {
    const opener = handoff.el ?? firstOpener
    const el = panel.current!
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[data-autofocus]') ?? el).focus({ preventScroll: true })
    return () => {
      // Back to the opener; if it left the page (the card it was on is gone), to the page's heading.
      const home = opener?.isConnected ? opener : document.querySelector<HTMLElement>('[data-focus-home]')
      home?.focus({ preventScroll: true })
      leave(opener)
    }
  }, [firstOpener])

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      closeRef.current()
    } else if (e.key === 'Tab') {
      const items = [...panel.current!.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const first = items[0]
      const last = items[items.length - 1]
      const here = document.activeElement
      if (!first) e.preventDefault()
      else if (e.shiftKey && (here === first || here === panel.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && here === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  const sheet = variant === 'sheet'
  return createPortal(
    <div className={`modal-layer modal-layer--${variant}`} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-opened-by={keyboard ? 'keyboard' : 'pointer'}
        className={sheet ? (tall ? 'sheet-panel sheet modal-sheet modal-sheet--tall' : 'sheet-panel sheet modal-sheet') : variant === 'small' ? 'dialog pop modal-small' : narrow ? 'dialog pop modal-dialog modal-dialog--narrow' : 'dialog pop modal-dialog'}
        onKeyDown={onKeyDown}
      >
        {sheet && (
          <div className="sheet-grab" {...drag}>
            <span className="sheet-grip" />
          </div>
        )}
        <div className="modal-head" {...(sheet ? drag : {})}>
          {sheet && onBack && (
            <button type="button" aria-label={t('backLabel')} className="avatar avatar-36 icon-btn" onClick={onBack}>
              <BackIcon size={18} />
            </button>
          )}
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          {variant === 'dialog' && <kbd className="esc-hint">{t('escKey')}</kbd>}
          {variant !== 'small' && (
            <button type="button" aria-label={t('close')} className={sheet ? 'avatar avatar-36 icon-btn' : 'avatar avatar-32 btn-secondary icon-btn'} onClick={onClose}>
              <CloseIcon />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
