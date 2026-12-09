import { useEffect, useRef } from 'react'
import { rich, t } from '../lang/i18n'
import { forgetAccount, type Account } from '../session/remembered'
import { Button } from '../shared/Button'
import { useFocusOnMount } from '../shared/focus'
import { GithubIcon } from '../shared/icons'
import { Shell } from './Shell'
import { DemoAlert, WaitingNote } from './SignIn'
import { providerName } from './providerName'
import type { useLogin } from './useLogin'

/** Screen 05: someone who signed in before comes back after their session ended. Only a username and provider are remembered. */
export function SessionExpired({ account, login, onOther, language }: { account: Account; login: ReturnType<typeof useLogin>; onOther: () => void; language: React.ReactNode }) {
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const cancel = useRef<HTMLButtonElement>(null)
  const { waiting, demoBusy } = login
  const busy = waiting !== null || demoBusy !== null
  useEffect(() => {
    if (waiting) cancel.current?.focus()
  }, [waiting])
  const name = <bdi className="mono">{account.username}</bdi>

  return (
    <Shell step="signin">
      <span className="avatar avatar-72 avatar-letter" aria-hidden="true">
        {account.username[0]}
      </span>
      <h1 ref={heading} tabIndex={-1} className="title title--back">
        {rich('welcomeBack', { name: <bdi>{account.username}</bdi> })}
      </h1>
      <p className="lede">{t('expiredBody')}</p>
      <Button
        variant="primary"
        icon={account.provider === 'github' ? <GithubIcon /> : undefined}
        busy={busy}
        onClick={() => (account.provider === 'demo' ? void login.demo(account.username as 'alice' | 'bob') : login.start(account.provider))}
      >
        {waiting ? t('waitingFor', { provider: providerName(waiting) }) : demoBusy ? t('demoSigningIn', { name: account.username }) : rich('continueAs', { name })}
      </Button>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => {
          forgetAccount()
          onOther()
        }}
      >
        {t('useAnother')}
      </Button>
      <DemoAlert login={login} />
      {waiting && <WaitingNote provider={waiting} cancelRef={cancel} onCancel={login.cancel} />}
      <div role="status" className="visually-hidden">
        {waiting ? t('waitingNote', { provider: providerName(waiting) }) : ''}
      </div>
      <p className="legal-links">{language}</p>
    </Shell>
  )
}
