import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { rich, t } from '../lang/i18n'
import { FormatToolbar, useFormatting } from '../format/FormatToolbar'
import { useMedia } from '../shared/useMedia'
import { cleanText, lengthOf, MAX_TEXT } from './messages'
import { mentionAt, suggest } from './searchText'

type Person = { id: string; username: string; display_name: string }

/**
 * The box at the bottom: it grows with the text up to a limit, then scrolls. Enter sends and Shift+Enter adds a line,
 * except on a touchscreen, where Enter is a new line and the Send button sends (the keyboard has no Shift).
 * `value` lives in the chat, so "Say hi" can fill it.
 */
export function Composer({ placeholder, value, onChange, onSend, disabled, boxRef, onBlur, onEscape, attach, bar, mentions }: { mentions?: readonly Person[]; bar?: ReactNode; attach?: ReactNode; placeholder: string; value: string; onChange: (v: string) => void; /** `'wait'`: the answer comes later, so keep the text for now. */ onSend: (text: string) => boolean | 'wait'; disabled: boolean; boxRef: React.RefObject<HTMLTextAreaElement | null>; onBlur?: () => void; onEscape?: () => void }) {
  const [full, setFull] = useState(false)
  const [caret, setCaret] = useState(0)
  const [pick, setPick] = useState(0)
  const [closedAt, setClosedAt] = useState<number | null>(null) // Esc closed the list for the @ at this position
  const afterInsert = useRef<number | null>(null)
  const listId = useId()
  const touch = useMedia('(pointer: coarse)')
  const over = lengthOf(value) - MAX_TEXT
  const text = cleanText(value)
  const fmt = useFormatting(boxRef, value, onChange)
  const canSend = !disabled && over <= 0 && /\S/.test(text)

  // The @name being typed: people of the chat whose name starts with it (screen 404).
  const at = mentions ? mentionAt(value, caret) : null
  const options = at && at.start !== closedAt ? suggest(mentions!, at.query) : []
  const active = Math.min(pick, Math.max(0, options.length - 1))
  const insert = (p: Person) => {
    const box = boxRef.current
    if (!at || !box) return
    const name = `@${p.username} `
    afterInsert.current = at.start + name.length
    onChange(value.slice(0, at.start) + name + value.slice(caret))
  }
  useLayoutEffect(() => {
    const to = afterInsert.current
    if (to === null || !boxRef.current) return
    afterInsert.current = null
    boxRef.current.setSelectionRange(to, to)
    boxRef.current.focus()
    setCaret(to)
  }, [value, boxRef])

  // Grow with the text: measure the content, the CSS max-height stops it.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    box.style.height = 'auto'
    box.style.height = `${box.scrollHeight}px`
  }, [value, boxRef])

  const submit = () => {
    if (!canSend) return
    const kept = onSend(text)
    if (kept === 'wait') return // the save answers later: the text stays in the box
    setFull(!kept)
    if (!kept) return // too many are waiting: the text stays in the box
    onChange('')
    boxRef.current?.focus() // the phone keyboard stays up
  }

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {bar}
      <label className="composer-field">
        <span className="visually-hidden">{t('messageLabel')}</span>
        <textarea
          ref={boxRef}
          className="input composer-input"
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={over > 0 || undefined}
          aria-describedby={over > 0 ? 'composer-warn' : undefined}
          dir="auto"
          onBlur={onBlur}
          aria-controls={options.length ? listId : undefined}
          aria-activedescendant={options.length ? `${listId}-${active}` : undefined}
          onChange={(e) => (setFull(false), setCaret(e.target.selectionStart), setPick(0), onChange(e.target.value))}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (options.length && !e.nativeEvent.isComposing) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                return setPick((active + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                return insert(options[active])
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                return setClosedAt(at!.start)
              }
            }
            if (e.key === 'Escape' && onEscape) return void (e.preventDefault(), onEscape())
            if (fmt.keys(e)) return
            if (e.key !== 'Enter' || e.shiftKey || touch || e.nativeEvent.isComposing) return // composing: Enter picks the word
            e.preventDefault()
            submit()
          }}
        />
      </label>
      <FormatToolbar fmt={fmt} box={boxRef} />
      {options.length > 0 && (
        <>
          <ul id={listId} role="listbox" aria-label={t('mentionLabel')} className="mention-list">
            {options.map((p, i) => (
              <li key={p.id} id={`${listId}-${i}`} role="option" aria-selected={i === active} className="mention-option" onMouseDown={(e) => (e.preventDefault(), insert(p))}>
                <bdi className="mention-name">{p.display_name}</bdi> <bdi className="mention-user">{p.username}</bdi>
              </li>
            ))}
          </ul>
          <span className="visually-hidden" role="status">
            {t('mentionCount', { n: options.length })}
          </span>
        </>
      )}
      <p id="composer-warn" role="status" className="composer-warn">
        {over > 0 ? t('tooLong', { n: over, max: MAX_TEXT }) : full ? t('unsentFull') : ''}
      </p>
      <div className="composer-bar">
        {attach}
        {!touch && <span className="composer-hint">{rich('sendHint', { enter: <kbd>{t('keyEnter')}</kbd>, shift: <kbd>{t('keyShiftEnter')}</kbd> })}</span>}
        {touch && (
          <button type="button" className="fmt-open" aria-label={t('fmtCodeBlock')} onMouseDown={(e) => e.preventDefault()} onClick={() => fmt.apply('block')}>
            {'{ }'}
          </button>
        )}
        <button type="submit" className={canSend ? 'btn-primary composer-send' : 'composer-send'} disabled={!canSend} onMouseDown={(e) => e.preventDefault()}>
          {t('send')}
        </button>
      </div>
    </form>
  )
}
