import { useSyncExternalStore } from 'react'
import { Frame } from './app/Frame'
import { AuthFlow } from './auth/AuthFlow'
import { ServerOffline } from './connection/ServerOffline'
import { t, useLanguage } from './lang/i18n'
import { getSession, subscribe } from './session/session'
import { Spinner } from './shared/icons'

export function App() {
  useLanguage() // re-render when the language changes
  const session = useSyncExternalStore(subscribe, getSession)
  switch (session.status) {
    case 'booting':
      return (
        <div className="center splash-spin" role="status">
          <Spinner size={24} />
          <span className="visually-hidden">{t('loading')}</span>
        </div>
      )
    case 'unreachable':
      return <ServerOffline retryAt={session.retryAt} trying={session.trying} />
    case 'in':
      return <Frame />
    case 'out':
      return <AuthFlow failed={session.failed} />
  }
}
