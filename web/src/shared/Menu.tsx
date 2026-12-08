import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { handoff, leave } from './focusReturn'
import { lastInputWasKeyboard } from './inputMode'

/** A list of menu items with arrow keys, Home/End and optional one-letter shortcuts. The letters work only while this menu is open. */
export function Menu({ label, shortcuts = {}, className = '', children }: { label: string; shortcuts?: Record<string, () => void>; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const items = () => [...ref.current!.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
  useEffect(() => {
    const el = ref.current
    if (el && !el.contains(document.activeElement)) items()[0]?.focus()
  }, [])

  function onKeyDown(e: KeyboardEvent) {
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => (e.preventDefault(), list[(n + list.length) % list.length]?.focus())
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (!e.ctrlKey && !e.metaKey && !e.altKey && shortcuts[e.key.toLowerCase()]) {
      e.preventDefault()
      shortcuts[e.key.toLowerCase()]()
    }
  }
  return (
    <div ref={ref} role="menu" aria-label={label} className={`menu ${className}`} onKeyDown={onKeyDown}>
      {children}
    </div>
  )
}

export function MenuItem({ icon, title, help, shortcut, onSelect, role = 'menuitem', checked }: { icon?: ReactNode; title: ReactNode; help?: ReactNode; shortcut?: string; onSelect: () => void; role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox'; checked?: boolean }) {
  return (
    <button type="button" role={role} aria-checked={role !== 'menuitem' ? !!checked : undefined} className="row menu-item" onClick={onSelect}>
      {icon && <span className="menu-icon">{icon}</span>}
      <span className="menu-text">
        <span className="menu-title">{title}</span>
        {help && <span className="menu-help">{help}</span>}
      </span>
      {shortcut && <kbd className="menu-key">{shortcut}</kbd>}
    </button>
  )
}

/** Opens under its trigger. Esc, Tab and a click outside close it and put focus back on the trigger. */
export function Popover({ onClose, className = '', children }: { onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [firstOpener] = useState(() => document.activeElement as HTMLElement | null)
  const [keyboard] = useState(lastInputWasKeyboard)
  const closeRef = useRef(onClose)
  useEffect(() => void (closeRef.current = onClose))
  useEffect(() => {
    const opener = handoff.el ?? firstOpener
    const outside = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (!ref.current?.contains(t) && !t.closest('[data-popover-trigger]')) closeRef.current()
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
      leave(opener)
    }
  }, [firstOpener])
  return (
    <div
      ref={ref}
      className={`pop popover ${className}`}
      data-opened-by={keyboard ? 'keyboard' : 'pointer'}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        } else if (e.key === 'Tab') onClose()
      }}
    >
      {children}
    </div>
  )
}
