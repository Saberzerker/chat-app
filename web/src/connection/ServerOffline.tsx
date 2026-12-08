import { useEffect, useState } from 'react'
import { APP_NAME } from '../app-name'
import { t } from '../lang/i18n'
import { retryNow } from '../session/session'
import { Button } from '../shared/Button'
import { useFocusOnMount } from '../shared/focus'
import { ServerIcon } from '../shared/icons'

/** Screen 20. Shown when the first sign-in check cannot reach the server (503, or no network). The session retries by itself; Try now retries at once. */
export function ServerOffline({ retryAt, trying }: { retryAt: number; trying: boolean }) {
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000))

  return (
    <main className="offline">
      <div className="brand">{APP_NAME}</div>
      <div className="offline-body">
        <span className="offline-icon">
          <ServerIcon />
        </span>
        <h1 ref={heading} tabIndex={-1} className="title offline-title">
          {t('offlineTitle')}
        </h1>
        <p className="offline-text">{t(navigator.onLine ? 'offlineBody' : 'offlineDevice')}</p>
        <p className="offline-count">{trying ? t('tryingNow') : t('retryIn', { n: seconds })}</p>
        <div role="status" className="visually-hidden">
          {trying ? t('tryingNow') : ''}
        </div>
      </div>
      <div className="offline-actions">
        <Button variant="primary" onClick={retryNow}>
          {t('tryNow')}
        </Button>
      </div>
    </main>
  )
}
