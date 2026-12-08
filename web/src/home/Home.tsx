import { useEffect, useState } from 'react'
import { rich, t } from '../lang/i18n'
import { loadMe, logout, type Me } from '../session/session'
import { Button } from '../shared/Button'
import { useFocusOnMount } from '../shared/focus'
import { AlertIcon } from '../shared/icons'

/** Placeholder after login: the person's name and Log out. S2-7 and S2-8 replace it. */
export function Home() {
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const [me, setMe] = useState<Me | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    loadMe().then((m) => live && setMe(m), () => {})
    return () => {
      live = false
    }
  }, [])

  return (
    <main className="home">
      <h1 ref={heading} tabIndex={-1} className="title">
        {me ? rich('homeSignedIn', { name: <bdi>{me.display_name || me.username}</bdi> }) : t('loading')}
      </h1>
      {failed && (
        <div role="alert" className="alert">
          <AlertIcon />
          <div className="alert-body">{t('logoutFailed')}</div>
        </div>
      )}
      <Button
        variant="secondary"
        size="md"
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
    </main>
  )
}
