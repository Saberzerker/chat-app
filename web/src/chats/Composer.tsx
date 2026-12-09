import { useLayoutEffect, useState } from 'react'
import { rich, t } from '../lang/i18n'
import { FormatToolbar, useFormatting } from '../format/FormatToolbar'
import { useMedia } from '../shared/useMedia'
import { cleanText, lengthOf, MAX_TEXT } from './messages'

/**
 * The box at the bottom: it grows with the text up to a limit, then scrolls. Enter sends and Shift+Enter adds a line,
 * except on a touchscreen, where Enter is a new line and the Send button sends (the keyboard has no Shift).
 * `value` lives in the chat, so "Say hi" can fill it.
 */
export function Composer({ name, value, onChange, onSend, disabled, boxRef }: { name: string; value: string; onChange: (v: string) => void; onSend: (text: string) => boolean; disabled: boolean; boxRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const [full, setFull] = useState(false)
  const touch = useMedia('(pointer: coarse)')
  const over = lengthOf(value) - MAX_TEXT
  const text = cleanText(value)
  const fmt = useFormatting(boxRef, value, onChange)
  const canSend = !disabled && over <= 0 && /\S/.test(text)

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
      <label className="composer-field">
        <span className="visually-hidden">{t('messageLabel')}</span>
        <textarea
          ref={boxRef}
          className="input composer-input"
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={t('messagePlaceholder', { name })}
          aria-invalid={over > 0 || undefined}
          aria-describedby={over > 0 ? 'composer-warn' : undefined}
          dir="auto"
          onChange={(e) => (setFull(false), onChange(e.target.value))}
          onKeyDown={(e) => {
            if (fmt.keys(e)) return
            if (e.key !== 'Enter' || e.shiftKey || touch || e.nativeEvent.isComposing) return // composing: Enter picks the word
            e.preventDefault()
            submit()
          }}
        />
      </label>
      <FormatToolbar fmt={fmt} box={boxRef} />
      <p id="composer-warn" role="status" className="composer-warn">
        {over > 0 ? t('tooLong', { n: over, max: MAX_TEXT }) : full ? t('unsentFull') : ''}
      </p>
      <div className="composer-bar">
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
