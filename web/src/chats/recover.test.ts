import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createCatchUp, isRecovering, POLL_MS } from './recover'

let live: 'up' | 'down' | 'connecting' = 'up'
vi.mock('./realtime', () => ({ getLive: () => live }))

const visible = (v: boolean) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(v ? 'visible' : 'hidden')
beforeEach(() => {
  vi.useFakeTimers()
  live = 'up'
  visible(true)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('catch-up that retries', () => {
  test('an API that fails while Realtime is up is tried again with growing pauses until it works, and the banner shows meanwhile', async () => {
    const task = vi.fn().mockRejectedValueOnce(new Error('x')).mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined)
    const c = createCatchUp(task)
    c.run()
    await vi.advanceTimersByTimeAsync(0)
    expect(task).toHaveBeenCalledTimes(1)
    expect(isRecovering()).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(task).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1999)
    expect(task).toHaveBeenCalledTimes(2) // the second pause is longer
    await vi.advanceTimersByTimeAsync(1)
    expect(task).toHaveBeenCalledTimes(3)
    expect(isRecovering()).toBe(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(task).toHaveBeenCalledTimes(3) // done: nothing more
    c.stop()
  })

  test('never two runs at once; a call during a run makes it go round again', async () => {
    let open = 0
    let max = 0
    const task = vi.fn(async () => {
      max = Math.max(max, ++open)
      await new Promise((r) => setTimeout(r, 100))
      open--
    })
    const c = createCatchUp(task)
    c.run()
    c.run()
    c.run()
    await vi.advanceTimersByTimeAsync(500)
    expect(max).toBe(1)
    expect(task).toHaveBeenCalledTimes(2)
    c.stop()
  })

  test('after stop (left the chat, logged out) nothing runs and the banner is cleared', async () => {
    const task = vi.fn().mockRejectedValue(new Error('x'))
    const c = createCatchUp(task)
    c.run()
    await vi.advanceTimersByTimeAsync(0)
    expect(isRecovering()).toBe(true)
    c.stop()
    expect(isRecovering()).toBe(false)
    await vi.advanceTimersByTimeAsync(10 * POLL_MS)
    c.run()
    expect(task).toHaveBeenCalledTimes(1)
  })

  test('stop during a failing run does not schedule a retry', async () => {
    let fail!: (e: Error) => void
    const task = vi.fn(() => new Promise<void>((_, rej) => (fail = rej)))
    const c = createCatchUp(task)
    c.run()
    c.stop()
    fail(new Error('x'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(task).toHaveBeenCalledTimes(1)
    expect(isRecovering()).toBe(false)
  })
})

describe('polling while Realtime is not up', () => {
  test.each(['down', 'connecting'] as const)('runs every POLL_MS while Realtime is %s (connecting = not configured too), and stops when it is up', async (state) => {
    live = state
    const task = vi.fn().mockResolvedValue(undefined)
    const c = createCatchUp(task)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(task).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(task).toHaveBeenCalledTimes(2)
    live = 'up'
    await vi.advanceTimersByTimeAsync(3 * POLL_MS)
    expect(task).toHaveBeenCalledTimes(2)
    c.stop()
  })

  test('only while the page is visible', async () => {
    live = 'down'
    const task = vi.fn().mockResolvedValue(undefined)
    const c = createCatchUp(task)
    visible(false)
    await vi.advanceTimersByTimeAsync(3 * POLL_MS)
    expect(task).not.toHaveBeenCalled()
    visible(true)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(task).toHaveBeenCalledTimes(1)
    c.stop()
  })

  test('the pause is gentle: 15 to 30 seconds', () => {
    expect(POLL_MS).toBeGreaterThanOrEqual(15_000)
    expect(POLL_MS).toBeLessThanOrEqual(30_000)
  })
})
