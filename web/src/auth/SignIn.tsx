import { useEffect, useRef } from 'react'
import { rich, t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { useFocusOnMount } from '../shared/focus'
import { Link } from '../shared/Link'
import { AlertIcon, GithubIcon } from '../shared/icons'
import { Shell } from './Shell'
import { providerName } from './providerName'
import type { Provider } from '../session/remembered'
import type { useLogin } from './useLogin'

type Login = ReturnType<typeof useLogin>

/** Screens 02, 03 and 04: sign in, waiting for the provider, and the notice after a login that did not finish. */
export function SignIn({ login, failed, language }: { login: Login; failed: { provider: Provider | null } | null; language: React.ReactNode }) {
  const { waiting, demoBusy, problem } = login
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const buttons = useRef<Partial<Record<Provider, HTMLButtonElement | null>>>({})
  const cancel = useRef<HTMLButtonElement>(null)
  const started = useRef<Provider | null>(null)
  const idle = waiting === null && demoBusy === null && problem?.kind !== 'busy'

  // A disabled button loses focus, so move it to Cancel while waiting and back to the button afterwards.
  useEffect(() => {
    if (waiting) {
      started.current = waiting
      cancel.current?.focus()
    } else if (started.current) {
      buttons.current[started.current]?.focus()
      started.current = null
    }
  }, [waiting])

  const label = (p: Provider) =>
    waiting === p ? t('waitingFor', { provider: providerName(p) }) : failed?.provider === p ? t('tryAgain', { provider: providerName(p) }) : t(p === 'github' ? 'withGithub' : 'withGoogle')

  return (
    <Shell step="signin">
      <h1 ref={heading} tabIndex={-1} className="title title--hero">
        {t('signInTitle')}
      </h1>
      <p className="lede">{t('signInIntro')}</p>
      {failed && waiting === null && (
        <div role="alert" className="alert">
          <AlertIcon />
          <div className="alert-body">
            <div className="alert-title">{failed.provider ? t('failedTitle', { provider: providerName(failed.provider) }) : t('failedTitleAny')}</div>
            <div className="alert-text">{t('failedBody')}</div>
          </div>
        </div>
      )}
      <Button variant="primary" ref={(el) => void (buttons.current.github = el)} icon={<GithubIcon />} busy={waiting === 'github'} disabled={!idle} onClick={() => login.start('github')}>
        {label('github')}
      </Button>
      <Button variant="secondary" ref={(el) => void (buttons.current.google = el)} busy={waiting === 'google'} disabled={!idle} onClick={() => login.start('google')}>
        {label('google')}
      </Button>
      <p className="note">{t('googleNote')}</p>
      <div className="divider">{t('tryDivider')}</div>
      <div className="demo-row">
        {(['alice', 'bob'] as const).map((name) => (
          <Button key={name} variant="secondary" size="demo" busy={demoBusy === name} disabled={!idle} onClick={() => void login.demo(name)}>
            {demoBusy === name ? t('demoSigningIn', { name: name[0].toUpperCase() + name.slice(1) }) : t('tryAs', { name: name[0].toUpperCase() + name.slice(1) })}
          </Button>
        ))}
      </div>
      <DemoAlert login={login} />
      <div role="status" className="visually-hidden">
        {waiting ? t('waitingNote', { provider: providerName(waiting) }) : demoBusy ? t('demoSigningIn', { name: demoBusy }) : ''}
      </div>
      {waiting && (
        <WaitingNote provider={waiting} cancelRef={cancel} onCancel={login.cancel} />
      )}
      <p className="legal-links">
        {language}
        <Link to="/terms">{t('termsLink')}</Link>
        <Link to="/privacy">{t('privacyLink')}</Link>
      </p>
    </Shell>
  )
}

export function WaitingNote({ provider, cancelRef, onCancel }: { provider: Provider; cancelRef: React.Ref<HTMLButtonElement>; onCancel: () => void }) {
  return (
    <p className="waiting">
      {rich('waitingNote', { provider: providerName(provider) })}{' '}
      <button ref={cancelRef} type="button" className="link-btn" onClick={onCancel}>
        {t('cancel')}
      </button>
    </p>
  )
}

/** The demo login could not start: failed, or the server asked us to wait (Retry-After). Only the title is announced, not the countdown. */
export function DemoAlert({ login }: { login: Pick<Login, 'problem' | 'waitSeconds'> }) {
  const { problem } = login
  if (!problem || problem.kind === 'ended') return null
  const text = { failed: 'demoFailedHelp', limited: 'demoLimitedHelp', full: 'demoFullHelp' } as const
  return (
    <div className="alert">
      <AlertIcon />
      <div className="alert-body">
        <div role="alert" className="alert-title">
          {problem.kind === 'busy' ? t('demoBusy') : problem.kind === 'limited' ? t('demoLimited') : problem.kind === 'full' ? t('demoFull') : t('demoFailed')}
        </div>
        <div className="alert-text">{problem.kind === 'busy' ? t('demoWait', { n: login.waitSeconds }) : t(text[problem.kind])}</div>
      </div>
    </div>
  )
}
