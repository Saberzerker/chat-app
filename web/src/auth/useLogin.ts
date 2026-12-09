import { useEffect, useState } from 'react'
import { demoLogin, type DemoResult } from '../session/session'
import { setPending, type Provider } from '../session/remembered'

export type DemoName = 'alice' | 'bob'
export type DemoProblem = { kind: 'failed' | 'ended' | 'limited' | 'full' } | { kind: 'busy'; until: number }

/** Starting a login: a full-page visit to the server, which sends the browser on to GitHub or Google (no popup). */
export function useLogin() {
  const [waiting, setWaiting] = useState<Provider | null>(null)
  const [demoBusy, setDemoBusy] = useState<DemoName | null>(null)
  const [problem, setProblem] = useState<DemoProblem | null>(null)
  const [now, setNow] = useState(() => Date.now())

  // Back button, including a page the browser brings back from its cache: sign-in must be usable again.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setPending(null)
        setWaiting(null)
      }
    }
    addEventListener('pageshow', back)
    return () => removeEventListener('pageshow', back)
  }, [])

  // Counts down while the demo asks us to wait (Retry-After).
  const until = problem?.kind === 'busy' ? problem.until : 0
  useEffect(() => {
    if (!until) return
    const id = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= until) setProblem(null)
    }, 500)
    return () => clearInterval(id)
  }, [until])

  return {
    waiting,
    demoBusy,
    problem,
    waitSeconds: Math.max(1, Math.ceil((until - now) / 1000)),
    start(provider: Provider) {
      setPending(provider) // remembered so a failed login can say which one failed
      setProblem(null)
      setWaiting(provider)
      location.assign(`/api/v1/auth/login/${provider}?return_to=${encodeURIComponent(location.pathname + location.search)}`)
    },
    cancel() {
      window.stop()
      setPending(null)
      setWaiting(null)
    },
    /** `call` is the login to make: the normal demo login, or joining a shared one. */
    async demo(name: DemoName, call: (name: DemoName) => Promise<DemoResult> = demoLogin) {
      setProblem(null)
      setDemoBusy(name)
      const r = await call(name)
      setDemoBusy(null)
      if (typeof r === 'string') {
        if (r !== 'ok') setProblem({ kind: r })
      } else {
        setNow(Date.now())
        setProblem({ kind: 'busy', until: Date.now() + r.wait * 1000 })
      }
      return r === 'ok'
    },
  }
}
