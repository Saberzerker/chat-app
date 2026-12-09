import { useState } from 'react'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { enablePush, saveChoice } from './push'

/** Screen 405: asked once, after the first message is sent. Turn on = the browser's own prompt. */
export function NotifyPrompt({ meId, onDone }: { meId: string; onDone: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'denied' | 'failed'>('idle')
  async function turnOn() {
    setState('busy')
    const r = await enablePush(meId)
    if (r === 'on') return onDone()
    if (r === 'denied') saveChoice(meId, 'later') // the browser remembers a refusal: do not ask again
    setState(r === 'denied' ? 'denied' : 'failed')
  }
  function later() {
    saveChoice(meId, 'later')
    onDone()
  }
  return (
    <section className="notify-prompt" aria-labelledby="notify-title">
      <h2 id="notify-title" className="notify-title">
        {t('notifyTitle')}
      </h2>
      <p className="notify-text">{t('notifyText')}</p>
      {(state === 'denied' || state === 'failed') && (
        <p role="alert" className="muted">
          {t(state === 'denied' ? 'notifyDenied' : 'notifyFailed')}
        </p>
      )}
      <div className="notify-actions">
        <Button variant="secondary" size="md" onClick={state === 'denied' ? onDone : later}>
          {state === 'denied' ? t('close') : t('notifyLater')}
        </Button>
        {state !== 'denied' && (
          <Button variant="primary" size="md" busy={state === 'busy'} onClick={turnOn}>
            {t('notifyOn')}
          </Button>
        )}
      </div>
    </section>
  )
}
