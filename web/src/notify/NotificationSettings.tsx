import { useEffect, useState } from 'react'
import { getMeFresh, patchMe } from '../api/api'
import { useApp } from '../app/context'
import { closeModal } from '../app/route'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Modal } from '../shared/Modal'
import { LoadAlert } from '../shared/LoadAlert'
import { Spinner } from '../shared/icons'
import { firebaseKeys } from './config'
import { enablePush, savedChoice } from './push'

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export type Mode = 'off' | 'always' | 'hours'
export const modeOf = (m: { dnd?: boolean; dnd_from?: string | null; dnd_until?: string | null }): Mode => (!m.dnd ? 'off' : m.dnd_from && m.dnd_until ? 'hours' : 'always')

/** What the server needs, or null when the form is not valid (hours need both times, and they must differ). Off and On send no hours. */
export function dndBody(mode: Mode, from: string, until: string, mentions: boolean) {
  if (mode === 'hours' && (!from || !until || from === until)) return null
  const hours = mode === 'hours'
  return { dnd: mode !== 'off', dnd_from: hours ? from : '', dnd_until: hours ? until : '', dnd_timezone: zone(), dnd_allow_mentions: mentions }
}

/** Screen 315 (do not disturb) with the switch for this browser's notifications. */
export function NotificationSettings({ embedded = false }: { embedded?: boolean } = {}) {
  const { me } = useApp()
  const [load, setLoad] = useState<'loading' | 'error' | 'ready'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [mode, setMode] = useState<Mode>('off')
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const [mentions, setMentions] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<'times' | 'save' | null>(null)
  const [push, setPush] = useState<'idle' | 'busy' | 'on' | 'denied' | 'failed'>(savedChoice(me.id) === 'on' && typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'on' : 'idle')
  const keys = firebaseKeys()

  useEffect(() => {
    let live = true
    setLoad('loading')
    getMeFresh().then(
      (m) => {
        if (!live) return
        setMode(modeOf(m))
        setFrom(m.dnd_from ?? '')
        setUntil(m.dnd_until ?? '')
        setMentions(m.dnd_allow_mentions ?? true)
        setLoad('ready')
      },
      () => live && setLoad('error'),
    )
    return () => void (live = false)
  }, [attempt])

  async function save() {
    const body = dndBody(mode, from, until, mentions)
    if (!body) return setProblem('times')
    setBusy(true)
    setProblem(null)
    try {
      await patchMe(body)
      closeModal()
    } catch {
      setProblem('save')
      setBusy(false)
    }
  }
  async function turnOnPush() {
    setPush('busy')
    const r = await enablePush(me.id)
    setPush(r === 'on' ? 'on' : r === 'denied' ? 'denied' : 'failed')
  }

  const content = (
    <>
      {load === 'loading' && (
        <p className="nc-loading" role="status">
          <Spinner size={18} />
          {t('loading')}
        </p>
      )}
      {load === 'error' && <LoadAlert text={t('dndLoadFailed')} onRetry={() => setAttempt((n) => n + 1)} />}
      {load === 'ready' && (
        <form
          className="dnd"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <section className="dnd-block">
            <p className="dnd-note">{push === 'on' ? t('notifyEnabled') : keys ? t('notifyText') : t('notifyNoKeys')}</p>
            {keys && push !== 'on' && (
              <Button variant="secondary" size="md" busy={push === 'busy'} onClick={turnOnPush}>
                {t('notifyOn')}
              </Button>
            )}
            {(push === 'denied' || push === 'failed') && (
              <p role="alert" className="muted">
                {t(push === 'denied' ? 'notifyDenied' : 'notifyFailed')}
              </p>
            )}
          </section>
          <fieldset className="lang-list dnd-modes">
            <legend className="dnd-legend">{t('dndTitle')}</legend>
            {(['off', 'always', 'hours'] as const).map((m) => (
              <label key={m} className="dnd-row">
                <input type="radio" name="dnd-mode" checked={mode === m} onChange={() => setMode(m)} />
                <span className="dnd-label">
                  <span>{t(`dndMode_${m}`)}</span>
                  <span className="muted">{t(`dndModeHelp_${m}`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {mode === 'hours' && (
            <div className="dnd-times">
              <label className="field">
                <span className="field-label">{t('dndFrom')}</span>
                <input type="time" className="input field-input" value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">{t('dndUntil')}</span>
                <input type="time" className="input field-input" value={until} onChange={(e) => setUntil(e.target.value)} />
              </label>
            </div>
          )}
          <label className="dnd-row">
            <span className="dnd-label">
              <span>{t('dndMentions')}</span>
              <span className="muted">{t('dndMentionsHelp')}</span>
            </span>
            <input type="checkbox" role="switch" checked={mentions} disabled={mode === 'off'} onChange={(e) => setMentions(e.target.checked)} />
          </label>
          {problem && (
            <p role="alert" className="muted">
              {t(problem === 'times' ? 'dndTimes' : 'dndFailed')}
            </p>
          )}
          <div className="gi-confirm">
            <Button variant="secondary" size="md" onClick={closeModal}>
              {t('cancel')}
            </Button>
            <Button variant="primary" size="md" type="submit" busy={busy}>
              {t('save')}
            </Button>
          </div>
        </form>
      )}
    </>
  )
  return embedded ? content : <Modal variant="dialog" title={t('notifySettings')} onClose={closeModal} narrow>{content}</Modal>
}
