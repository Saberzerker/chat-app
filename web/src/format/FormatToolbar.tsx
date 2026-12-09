import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t, type LabelKey } from '../lang/i18n'
import { LinkIcon } from '../shared/icons'
import { applyWrap, type Wrap } from './wrap'

const BUTTONS: { kind: Wrap; label: LabelKey; text?: string }[] = [
  { kind: 'bold', label: 'fmtBold', text: 'B' },
  { kind: 'italic', label: 'fmtItalic', text: 'I' },
  { kind: 'strike', label: 'fmtStrike', text: 'S' },
  { kind: 'code', label: 'fmtCode', text: '</>' },
  { kind: 'block', label: 'fmtCodeBlock', text: '{ }' },
  { kind: 'link', label: 'fmtLink' },
]
const SHORTCUT: Record<string, Wrap> = { b: 'bold', i: 'italic', e: 'code', k: 'link' }

/** Formatting for the composer: `apply` wraps the selection, `shown` says a selection exists, `keys` adds Ctrl/Cmd+B, I, E, K. */
export function useFormatting(box: React.RefObject<HTMLTextAreaElement | null>, value: string, onChange: (v: string) => void) {
  const [shown, setShown] = useState(false)
  const next = useRef<[number, number] | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const look = () => setShown(el.selectionStart !== el.selectionEnd)
    const evs = ['select', 'keyup', 'mouseup', 'input']
    const away = (e: FocusEvent) => !(e.relatedTarget as Element | null)?.closest?.('.fmt-bar') && setShown(false)
    evs.forEach((e) => el.addEventListener(e, look))
    el.addEventListener('blur', away)
    return () => (evs.forEach((e) => el.removeEventListener(e, look)), el.removeEventListener('blur', away))
  }, [box])
  // The new text is in place: put the selection where applyWrap said.
  useLayoutEffect(() => {
    const el = box.current
    if (el && next.current) {
      el.focus()
      el.setSelectionRange(...next.current)
      setShown(el.selectionStart !== el.selectionEnd) // the new text stays selected: more formats can follow
      next.current = null
    }
  }, [value, box])
  const apply = (kind: Wrap) => {
    const el = box.current
    if (!el) return
    const r = applyWrap(el.value, el.selectionStart, el.selectionEnd, kind)
    next.current = [r.start, r.end]
    onChange(r.value)
    if (r.value === el.value) next.current = null
  }
  const keys = (e: React.KeyboardEvent) => {
    const kind = (e.ctrlKey || e.metaKey) && !e.altKey ? (e.shiftKey && e.key.toLowerCase() === 'x' ? 'strike' : !e.shiftKey ? SHORTCUT[e.key.toLowerCase()] : undefined) : undefined
    if (!kind) return false
    e.preventDefault()
    apply(kind)
    return true
  }
  return { shown, hide: () => setShown(false), apply, keys }
}

/** The toolbar over selected text (502). One tab stop; arrows move inside it; Esc goes back to the text. */
export function FormatToolbar({ fmt, box }: { fmt: ReturnType<typeof useFormatting>; box: React.RefObject<HTMLTextAreaElement | null> }) {
  const [at, setAt] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  if (!fmt.shown) return null
  const go = (i: number) => {
    setAt(i)
    bar.current?.querySelectorAll('button')[i].focus()
  }
  return (
    <div
      ref={bar}
      className="fmt-bar"
      role="toolbar"
      aria-label={t('fmtToolbar')}
      onMouseDown={(e) => e.preventDefault()} // keep the selection and the focus in the text
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== box.current && fmt.hide()}
      onKeyDown={(e) => {
        const n = BUTTONS.length
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') go((at + (e.key === 'ArrowRight' ? 1 : n - 1)) % n)
        else if (e.key === 'Home') go(0)
        else if (e.key === 'End') go(n - 1)
        else if (e.key === 'Escape') {
          e.stopPropagation()
          box.current?.focus()
        } else return
        e.preventDefault()
      }}
    >
      {BUTTONS.map((b, i) => (
        <button key={b.kind} type="button" tabIndex={i === at ? 0 : -1} aria-label={t(b.label)} className={`fmt-btn${b.kind === 'code' || b.kind === 'block' ? ' fmt-btn--code' : ''}`} onClick={() => fmt.apply(b.kind)}>
          {b.text ?? <LinkIcon size={17} />}
        </button>
      ))}
    </div>
  )
}
