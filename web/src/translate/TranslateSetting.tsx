import { useState } from 'react'
import { patchMe } from '../api/api'
import { t } from '../lang/i18n'
import type { Me } from '../session/session'
import { LoadAlert } from '../shared/LoadAlert'
import { TARGETS } from './translate'
import './translate.css'

const OPTIONS = [{ code: '', label: 'translateOff' as const }, ...TARGETS]

/** Settings > Language (screen 314): "Translate messages I receive", Off or one language, saved on the profile. */
export function TranslateSetting({ me, onSaved }: { me: Me; onSaved: (me: Me) => void }) {
  const [failed, setFailed] = useState(false)
  const choose = (code: string) => {
    const before = me
    setFailed(false)
    onSaved({ ...me, message_language: code || null })
    patchMe({ message_language: code || null }).catch(() => {
      onSaved(before)
      setFailed(true)
    })
  }
  return (
    <fieldset className="lang-list translate-setting">
      <legend className="translate-legend">{t('translateIncoming')}</legend>
      {OPTIONS.map((o) => (
        <label key={o.code} className="lang-row">
          <input type="radio" name="message-language" value={o.code} checked={(me.message_language ?? '') === o.code} onChange={() => choose(o.code)} />
          <span className="lang-text">
            <span className="lang-name">{t(o.label)}</span>
          </span>
        </label>
      ))}
      {failed && <LoadAlert text={t('translateSaveFailed')} />}
    </fieldset>
  )
}
