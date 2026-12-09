import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/api'
import type { GitHubResult } from './api'

/** What every tab shows above its content when GitHub could not be asked. */
export type Freshness = { stale: boolean; age: number }
const status = (e: unknown) => (e instanceof ApiError ? e.status : 0)

type One<T> = { key: string; data: T | null; fresh: Freshness; error: number | null }

/** One GitHub answer for a tab. `key` names what is shown: an answer for another key is never shown. Try again keeps the
 *  saved copy on screen until GitHub answers. */
export function useLoad<T>(fetcher: (signal: AbortSignal) => Promise<GitHubResult<T>>, key: string) {
  const [s, setS] = useState<One<T> | null>(null)
  const [tries, setTries] = useState(0)
  const [busy, setBusy] = useState(false)
  const run = useRef(fetcher)
  useEffect(() => void (run.current = fetcher))
  useEffect(() => {
    const ctl = new AbortController()
    setBusy(true)
    run.current(ctl.signal).then(
      (r) => {
        setS({ key, data: r.data, fresh: { stale: r.stale, age: r.age_seconds }, error: null })
        setBusy(false)
      },
      (e) => {
        if (ctl.signal.aborted) return
        setS((p) => (p?.key === key ? { ...p, error: status(e) } : { key, data: null, fresh: { stale: false, age: 0 }, error: status(e) }))
        setBusy(false)
      },
    )
    return () => ctl.abort()
  }, [key, tries])
  const now = s?.key === key ? s : null
  return { data: now?.data ?? null, fresh: now?.fresh ?? { stale: false, age: 0 }, error: now?.error ?? null, loading: !now || (busy && !now.data), busy, retry: () => setTries((n) => n + 1) }
}

type Chunk<T> = { items: T[]; next: string | null; fresh: Freshness }
type Many<T> = Chunk<T> & { key: string; error: number | null }

/** A list that arrives in pages (`next` is the cursor of the following page, null at the end). */
export function usePaged<T>(fetchPage: (cursor: string | null, signal: AbortSignal) => Promise<Chunk<T>>, key: string) {
  const [s, setS] = useState<Many<T> | null>(null)
  const [tries, setTries] = useState(0)
  const [busy, setBusy] = useState(false)
  const [more, setMore] = useState<'idle' | 'busy' | 'failed'>('idle')
  const run = useRef(fetchPage)
  useEffect(() => void (run.current = fetchPage))
  const ctl = useRef<AbortController | null>(null)
  useEffect(() => {
    ctl.current?.abort()
    const c = (ctl.current = new AbortController())
    setBusy(true)
    setMore('idle')
    run.current(null, c.signal).then(
      (r) => {
        setS({ ...r, key, error: null })
        setBusy(false)
      },
      (e) => {
        if (c.signal.aborted) return
        setS((p) => (p?.key === key ? { ...p, error: status(e) } : { key, items: [], next: null, fresh: { stale: false, age: 0 }, error: status(e) }))
        setBusy(false)
      },
    )
    return () => c.abort()
  }, [key, tries])
  const now = s?.key === key ? s : null
  function loadMore() {
    if (!now?.next || more === 'busy') return
    const c = ctl.current!
    setMore('busy')
    run.current(now.next, c.signal).then(
      (r) => {
        setS((p) => (p?.key === key ? { ...r, key, items: [...p.items, ...r.items], error: null } : p))
        setMore('idle')
      },
      () => !c.signal.aborted && setMore('failed'),
    )
  }
  return { items: now?.items ?? [], hasMore: !!now?.next, fresh: now?.fresh ?? { stale: false, age: 0 }, error: now?.error ?? null, loading: !now || (busy && !now.items.length), busy, more, loadMore, retry: () => setTries((n) => n + 1) }
}
