import { t } from '../lang/i18n'
import { DemoAlert } from '../auth/SignIn'
import { Shell } from '../auth/Shell'
import { useLogin } from '../auth/useLogin'
import { Button } from '../shared/Button'
import { useFocusOnMount } from '../shared/focus'
import { AlertIcon } from '../shared/icons'
import { joinDemo } from '../session/session'
import { endJoinLink } from './joinLink'

/** What a share link opens. Nobody is signed in or out until they click a "Join as" button. */
export function JoinChoice({ token, signedIn }: { token: string | null; signedIn: boolean }) {
  const login = useLogin()
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const ended = token === null || login.problem?.kind === 'ended'
  const idle = login.demoBusy === null && login.problem?.kind !== 'busy'
  const leave = (
    <Button variant="secondary" disabled={login.demoBusy !== null} onClick={endJoinLink}>
      {signedIn ? t('joinStay') : t('joinSkip')}
    </Button>
  )

  if (ended) {
    return (
      <Shell step="signin">
        <h1 ref={heading} tabIndex={-1} className="title title--hero">
          {t('joinEndedTitle')}
        </h1>
        <p className="lede">{t('joinEndedBody')}</p>
        <Button variant="primary" onClick={endJoinLink}>
          {signedIn ? t('joinStay') : t('joinSkip')}
        </Button>
      </Shell>
    )
  }
  return (
    <Shell step="signin">
      <h1 ref={heading} tabIndex={-1} className="title title--hero">
        {t('joinTitle')}
      </h1>
      <p className="lede">{t('joinIntro')}</p>
      {signedIn && (
        <div className="alert">
          <AlertIcon />
          <div className="alert-body">{t('joinSignedIn')}</div>
        </div>
      )}
      <div className="demo-row">
        {(['alice', 'bob'] as const).map((who) => {
          const name = who[0].toUpperCase() + who.slice(1)
          return (
            <Button key={who} variant="primary" size="demo" busy={login.demoBusy === who} disabled={!idle} onClick={() => void login.demo(who, (n) => joinDemo(token, n)).then((ok) => ok && endJoinLink())}>
              {login.demoBusy === who ? t('demoSigningIn', { name }) : t('joinAs', { name })}
            </Button>
          )
        })}
      </div>
      <DemoAlert login={login} />
      {leave}
      <div role="status" className="visually-hidden">
        {login.demoBusy ? t('demoSigningIn', { name: login.demoBusy }) : ''}
      </div>
    </Shell>
  )
}
