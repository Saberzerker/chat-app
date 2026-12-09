import { useState } from 'react'
import { patchMe } from '../api/api'
import { LANGUAGES, saveLanguage, setLanguage, t, useLanguage } from '../lang/i18n'
import { openModal } from './route'
import { logout, type Me } from '../session/session'
import { isLocked } from '../setup/setupState'
import { Avatar } from '../shared/Avatar'
import { AlertIcon } from '../shared/icons'
import { Menu, MenuItem, Popover } from '../shared/Menu'

/** Settings are not designed yet, so the avatar opens a small menu: who you are, the language, Log out. */
export function ProfileMenu({ me, placement, className }: { me: Me; placement: 'up' | 'down'; className: string }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const language = useLanguage()

  function pickLanguage(code: (typeof LANGUAGES)[number]['code']) {
    saveLanguage(code)
    void setLanguage(code)
    // Alice and Bob's profiles are locked: nothing may try to change them.
    if (!isLocked(me)) patchMe({ app_language: code }).catch(() => {}) // saved for next time; this device already switched
    setOpen(false)
  }

  return (
    <div className="profile-wrap">
      <button type="button" data-popover-trigger aria-haspopup="menu" aria-expanded={open} aria-label={t('profileMenu')} className={className} onClick={() => setOpen(!open)}>
        <Avatar name={me.display_name} size={36} className="avatar-fill" />
      </button>
      {open && (
        <Popover className={`profile-menu profile-menu--${placement}`} onClose={() => setOpen(false)}>
          <div className="profile-id">
            <bdi className="profile-name">{me.display_name}</bdi>
            <bdi className="profile-user mono">{me.username}</bdi>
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
            <MenuItem title={t('notifySettings')} onSelect={() => (setOpen(false), openModal({ kind: 'notifications' }))} />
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
          {failed && (
            <div role="alert" className="alert profile-alert">
              <AlertIcon />
              <div className="alert-body">{t('logoutFailed')}</div>
            </div>
          )}
        </Popover>
      )}
    </div>
  )
}
