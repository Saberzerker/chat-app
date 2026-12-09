import { useEffect, useRef, useState } from 'react'
import { getAccount } from '../session/remembered'
import type { SessionState } from '../session/session'
import { LanguageLink, LanguageStep } from './LanguageStep'
import { SessionExpired } from './SessionExpired'
import { SignIn } from './SignIn'
import { useLogin } from './useLogin'
import { chosenLanguage } from '../lang/i18n'

/** Everything a logged-out person sees: language (first visit, or reopened from sign-in), then sign in, or "session expired" for someone remembered. */
export function AuthFlow({ failed }: { failed: Extract<SessionState, { status: 'out' }>['failed'] }) {
  const [languageDone, setLanguageDone] = useState(() => chosenLanguage() !== null)
  const [account, setAccount] = useState(() => getAccount())
  const [notice, setNotice] = useState(failed)
  const login = useLogin()
  const langButton = useRef<HTMLButtonElement>(null)
  const reopened = useRef(false)

  // Runs after the sign-in screen focuses its heading, so coming back from a reopened language step lands on the control instead.
  useEffect(() => {
    if (languageDone && reopened.current) {
      reopened.current = false
      langButton.current?.focus()
    }
  }, [languageDone])

  if (!languageDone) return <LanguageStep onDone={() => setLanguageDone(true)} />
  const language = (
    <LanguageLink
      buttonRef={langButton}
      onChange={() => {
        reopened.current = true
        setLanguageDone(false)
      }}
    />
  )
  // A failed login says so on the normal sign-in screen, even if we remember who this was.
  if (account && !notice) return <SessionExpired account={account} login={login} onOther={() => setAccount(null)} language={language} />
  return (
    <SignIn
      login={{
        ...login,
        start(p) {
          setNotice(null)
          login.start(p)
        },
        async demo(n, call) {
          setNotice(null)
          return login.demo(n, call)
        },
      }}
      failed={notice}
      language={language}
    />
  )
}
