import { getLive } from './realtime'

/** While Realtime is not up, an open chat and the list ask the server this often (only while the page is visible). */
export const POLL_MS = 20_000
const MAX_PAUSE = 30_000

const failing = new Set<object>()
const fns = new Set<() => void>()
/** True while some catch-up keeps failing: the reconnecting banner stays up until it works. */
export const isRecovering = () => failing.size > 0
export const onRecovering = (fn: () => void) => (fns.add(fn), () => void fns.delete(fn))
const mark = (key: object, on: boolean) => (on ? failing.add(key) : failing.delete(key)) && fns.forEach((f) => f())

/**
 * Wraps a catch-up `task` (it throws when the server cannot be reached): one run at a time, a call during a run goes round
 * again, a failure is retried with growing pauses until it works, and while Realtime is not up it also runs by itself
 * every POLL_MS. `stop()` ends all of it (left the chat, logged out). Realtime and the API fail separately, so a
 * connection that is back says nothing about the API.
 */
export function createCatchUp(task: () => Promise<void>) {
  const key = {}
  let stopped = false
  let running = false
  let again = false
  let failures = 0
  let retry: ReturnType<typeof setTimeout> | undefined

  async function run() {
    if (stopped) return
    if (running) return void (again = true)
    clearTimeout(retry)
    retry = undefined
    running = true
    try {
      do {
        again = false
        await task()
      } while (again && !stopped)
      failures = 0
      mark(key, false)
    } catch {
      if (!stopped) {
        mark(key, true)
        retry = setTimeout(() => void run(), Math.min(MAX_PAUSE, 1000 * 2 ** failures++))
      }
    } finally {
      running = false
    }
  }

  const poll = setInterval(() => document.visibilityState === 'visible' && getLive() !== 'up' && void run(), POLL_MS)
  return {
    run: () => void run(),
    stop() {
      stopped = true
      clearTimeout(retry)
      clearInterval(poll)
      mark(key, false)
    },
  }
}
