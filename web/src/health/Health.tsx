import { useCallback, useEffect, useState } from 'react'
import { en } from '../lang/en'

type Status = 'connecting' | 'connected' | 'offline'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8080'
const TIMEOUT_MS = 5000

export function Health() {
  const [status, setStatus] = useState<Status>('connecting')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    // Timeout aborts a hanging request, which lands in catch as offline.
    const signal = AbortSignal.timeout(TIMEOUT_MS)
    let stale = false
    fetch(`${API_URL}/api/v1/health`, { signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((b) => !stale && setStatus(b?.status === 'ok' ? 'connected' : 'offline'))
      .catch(() => !stale && setStatus('offline'))
    return () => {
      stale = true
    }
  }, [attempt])

  const retry = useCallback(() => {
    setStatus('connecting')
    setAttempt((n) => n + 1)
  }, [])

  return (
    <main>
      <p role="status">{en[status]}</p>
      {status === 'offline' && (
        <button type="button" onClick={retry}>
          {en.retry}
        </button>
      )}
    </main>
  )
}
