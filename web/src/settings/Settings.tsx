import { useState } from 'react'
import { useApp } from '../app/context'
import { closeModal, replaceModal, type SettingsSection } from '../app/route'
import { LANGUAGES, t, useLanguage, type LabelKey } from '../lang/i18n'
import { logout } from '../session/session'
import { Button } from '../shared/Button'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { chooseLanguage } from './chooseLanguage'
import { ProfileForm } from './ProfileForm'
import { ThemePicker } from './ThemePicker'
import { TranslateSetting } from '../translate/TranslateSetting'
import { NotificationSettings } from '../notify/NotificationSettings'

const SECTIONS: { id: SettingsSection; label: LabelKey }[] = [
  { id: 'profile', label: 'profileSection' },
  { id: 'language', label: 'languageSection' },
  { id: 'appearance', label: 'appearanceSection' },
  { id: 'notifications', label: 'notifySettings' },
]

/** Screens 312 to 317. Desktop: one dialog, sections on the start side. Phone: a list (312) that opens each section; Back returns to it. */
export function Settings({ section }: { section: SettingsSection | null }) {
  const { me, setMe } = useApp()
  const wide = useWide()
  const language = useLanguage()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const shown = wide ? (section ?? 'profile') : section
  const go = (s: SettingsSection | null) => replaceModal({ kind: 'settings', section: s })

  if (confirming) {
    return (
      <Modal variant="small" title={t('logoutTitle')} onClose={() => setConfirming(false)}>
        <p className="soon-text">{t('logoutBody')}</p>
        {failed && <LoadAlert text={t('logoutFailed')} />}
        <div className="gi-confirm">
          <Button variant="secondary" size="md" data-autofocus onClick={() => setConfirming(false)}>
            {t('stayIn')}
          </Button>
          <Button
            variant="primary"
            size="md"
            className="btn-danger"
            busy={busy}
            onClick={async () => {
              setBusy(true)
              setFailed(false)
              if (!(await logout())) {
                setBusy(false)
                setFailed(true)
              }
            }}
          >
            {busy ? t('loggingOut') : t('logout')}
          </Button>
        </div>
      </Modal>
    )
  }

  const body =
    shown === 'profile' ? (
      <ProfileForm me={me} onSaved={setMe} onCancel={closeModal} />
    ) : shown === 'language' ? (
      <>
        <fieldset className="lang-list">
          <legend className="visually-hidden">{t('languageGroup')}</legend>
          {LANGUAGES.map((l) => (
            <label key={l.code} className="lang-row">
              <input type="radio" name="language" value={l.code} checked={language === l.code} onChange={() => chooseLanguage(me, l.code)} />
              <span className="lang-text">
                <span className="lang-name">
                  <bdi lang={l.code} dir={l.dir}>
                    {l.name}
                  </bdi>
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <TranslateSetting me={me} onSaved={setMe} />
      </>
    ) : shown === 'appearance' ? (
      <>
        <p className="soon-text">{t('appearanceHelp')}</p>
        <ThemePicker />
      </>
    ) : shown === 'notifications' ? (
      <NotificationSettings embedded />
    ) : null

  const logoutRow = (
    <button type="button" className="row set-row set-row--danger" onClick={() => setConfirming(true)}>
      {t('logout')}
    </button>
  )

  if (wide) {
    return (
      <Modal variant="dialog" title={t('settings')} onClose={closeModal}>
        <div className="set-split">
          <nav aria-label={t('settings')} className="set-nav">
            {SECTIONS.map((s) => (
              <button key={s.id} type="button" className="row set-row" aria-current={shown === s.id ? 'page' : undefined} onClick={() => go(s.id)}>
                {t(s.label)}
              </button>
            ))}
            {logoutRow}
          </nav>
          <section aria-label={t(SECTIONS.find((s) => s.id === shown)!.label)} className="set-body">
            {body}
          </section>
        </div>
      </Modal>
    )
  }
  return (
    <Modal variant="sheet" tall title={shown ? t(SECTIONS.find((s) => s.id === shown)!.label) : t('settings')} onClose={closeModal} onBack={shown ? () => go(null) : undefined}>
      <div className="set-body">
        {body ?? (
          <nav aria-label={t('settings')} className="set-nav">
            {SECTIONS.map((s) => (
              <button key={s.id} type="button" className="row set-row" onClick={() => go(s.id)}>
                {t(s.label)}
              </button>
            ))}
            {logoutRow}
          </nav>
        )}
      </div>
    </Modal>
  )
}
