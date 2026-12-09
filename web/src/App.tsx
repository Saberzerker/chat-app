import { useSyncExternalStore } from 'react'
import { Frame } from './app/Frame'
import { AuthFlow } from './auth/AuthFlow'
import { JoinChoice } from './demo/JoinChoice'
import { useJoinLink } from './demo/joinLink'
import { ServerOffline } from './connection/ServerOffline'
import { useLanguage } from './lang/i18n'
import { getSession, subscribe } from './session/session'
import { useRoute } from './app/route'
import { LegalPage, isLegalPath } from './legal/LegalPage'
import { Splash } from './shared/Splash'

export function App() {
  useLanguage() // re-render when the language changes
  const session = useSyncExternalStore(subscribe, getSession)
  const { path } = useRoute()
  const join = useJoinLink()
  if (isLegalPath(path)) return <LegalPage key={path} path={path} /> // open without logging in
  // A share link asks first, whoever is signed in: nobody is logged in or out without a click.
  if (join && (session.status === 'in' || session.status === 'out')) return <JoinChoice key={join.token} token={join.token} signedIn={session.status === 'in'} />
  switch (session.status) {
    case 'booting':
      return <Splash />
    case 'unreachable':
      return <ServerOffline retryAt={session.retryAt} trying={session.trying} />
    case 'in':
      return <Frame />
    case 'out':
      return <AuthFlow failed={session.failed} />
  }
}
