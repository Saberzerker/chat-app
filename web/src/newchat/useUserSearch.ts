import { useCallback, useEffect, useRef, useState } from 'react'
import { searchUsers, type User } from '../api/api'

export const SEARCH_DELAY_MS = 300
export const SEARCH_MAX = 50

type Fetcher = (q: string, signal: AbortSignal) => Promise<User[]>
type Result = { key: string; items: User[]; failed: boolean }

/**
 * Searches people as the text changes. Waits for a pause in typing (an empty search, the suggestions, runs at once),
 * cancels the request it replaces, and only ever accepts the answer to the newest text.
 * `items` are the last answer, kept on screen until the new one arrives; `fresh` is true when they answer exactly
 * the text now in the box.
 */
export function useUserSearch(text: string, fetcher: Fetcher = searchUsers, delayMs = SEARCH_DELAY_MS) {
  const q = text.trim()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<Result>({ key: '', items: [], failed: false })
  const fetcherRef = useRef(fetcher)
  useEffect(() => void (fetcherRef.current = fetcher))
  const key = `${attempt}:${q}`

  useEffect(() => {
    const ctl = new AbortController()
    const run = () =>
      fetcherRef.current(q, ctl.signal).then(
        (items) => !ctl.signal.aborted && setResult({ key, items, failed: false }),
        () => !ctl.signal.aborted && setResult((r) => ({ key, items: r.items, failed: true })),
      )
    const timer = setTimeout(run, q === '' ? 0 : delayMs)
    return () => {
      clearTimeout(timer)
      ctl.abort() // a newer text, a retry or closing: this answer must never show
    }
  }, [q, key, delayMs])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const answered = result.key === key
  const status = !answered ? 'loading' : result.failed ? 'error' : 'ok'
  return { status, items: result.items, query: q, fresh: status === 'ok', retry } as const
}
