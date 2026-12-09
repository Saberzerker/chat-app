import { useState } from 'react'
import { openModal } from './route'
import { ShareSandbox } from '../demo/ShareSandbox'
import { LANGUAGES, t, useLanguage } from '../lang/i18n'
import { chooseLanguage } from '../settings/chooseLanguage'
import { logout, type Me } from '../session/session'
import { Avatar } from '../shared/Avatar'
import { Handle } from '../shared/Handle'
import { AlertIcon } from '../shared/icons'
import { Menu, MenuItem, Popover } from '../shared/Menu'
import { startTour } from '../tour/tourState'

/** The avatar opens a small menu: who you are, the language, your profile card, Settings, Log out. */
export function ProfileMenu({ me, placement, className }: { me: Me; placement: 'up' | 'down'; className: string }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [sharing, setSharing] = useState(false)
  const language = useLanguage()

  function pickLanguage(code: (typeof LANGUAGES)[number]['code']) {
    chooseLanguage(me, code)
    setOpen(false)
  }

  return (
    <div className="profile-wrap">
      <button type="button" data-popover-trigger aria-haspopup="menu" aria-expanded={open} aria-label={t('profileMenu')} className={className} onClick={() => setOpen(!open)}>
        <Avatar name={me.display_name} src={me.avatar_path} size={36} className="avatar-fill" />
      </button>
      {open && (
        <Popover className={`profile-menu profile-menu--${placement}`} onClose={() => setOpen(false)}>
          <div className="profile-id">
            <bdi className="profile-name">{me.display_name}</bdi>
            <Handle user={me} className="profile-user mono" />
          </div>
          <Menu label={t('profileMenu')}>
            <div role="group" aria-label={t('languageMenu')}>
              {LANGUAGES.map((l) => (
                <MenuItem
                  key={l.code}
                  role="menuitemradio"
                  checked={language === l.code}
                  title={
                    <bdi lang={l.code} dir={l.dir}>
                      {l.name}
                    </bdi>
                  }
                  onSelect={() => pickLanguage(l.code)}
                />
              ))}
            </div>
            {me.demo && (
              <MenuItem
                title={t('shareSandbox')}
                onSelect={() => {
                  setOpen(false)
                  setSharing(true)
                }}
              />
            )}
            <MenuItem
              title={t('viewProfile')}
              onSelect={() => {
                setOpen(false)
                openModal({ kind: 'profile', id: me.id })
              }}
            />
            <MenuItem
              title={t('settings')}
              onSelect={() => {
                setOpen(false)
                openModal({ kind: 'settings', section: null })
              }}
            />
            <MenuItem
              title={t('notifySettings')}
              onSelect={() => {
                setOpen(false)
                openModal({ kind: 'settings', section: 'notifications' })
              }}
            />
            <MenuItem
              title={t('tourAgain')}
              onSelect={() => {
                setOpen(false)
                startTour()
              }}
            />
            <MenuItem
              title={busy ? t('loggingOut') : t('logout')}
              onSelect={async () => {
                if (busy) return
                setBusy(true)
                setFailed(false)
                if (!(await logout())) {
                  setBusy(false)
                  setFailed(true)
                }
              }}
            />
          </Menu>
          {me.demo && <p className="note profile-note">{t('demoDeleted')}</p>}
          {failed && (
            <div role="alert" className="alert profile-alert">
              <AlertIcon />
              <div className="alert-body">{t('logoutFailed')}</div>
            </div>
          )}
        </Popover>
      )}
      {sharing && <ShareSandbox onClose={() => setSharing(false)} />}
    </div>
  )
}
