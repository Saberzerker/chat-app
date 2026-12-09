import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiError, type Message } from '../api/api'

const send = vi.fn()
vi.mock('../api/api', async (orig) => ({ ...(await orig<typeof import('../api/api')>()), sendMessage: (...a: unknown[]) => send(...a) }))

import { enqueue, getUnsent, isRetrying, onSaved, removeUnsent, retryUnsent, startOutbox } from './outbox'
import { readUnsent } from './unsent'

const CHAT = '00000000-0000-4000-8000-0000000000aa'
const saved = (clientId: string, content: string, seq: number): Message => ({ id: `m${seq}`, conversation_id: CHAT, sender_id: 'me', seq, client_id: clientId, kind: 'text', content, created_at: '2026-01-01T00:00:00Z' })
const settle = () => vi.advanceTimersByTimeAsync(0)
let stop: () => void

beforeEach(() => {
  vi.useFakeTimers()
  send.mockReset()
  localStorage.clear()
  vi.spyOn(Math, 'random').mockReturnValue(1)
})
afterEach(() => {
  stop?.()
  vi.useRealTimers()
})

describe('the unsent queue', () => {
  test('messages go out one at a time, in the order written, each once', async () => {
    const order: string[] = []
    send.mockImplementation(async (_c: string, clientId: string, content: string) => (order.push(content), saved(clientId, content, order.length)))
    stop = startOutbox('me')
    enqueue(CHAT, 'one')
    enqueue(CHAT, 'two')
    enqueue(CHAT, 'three')
    await settle()
    await settle()
    expect(order).toEqual(['one', 'two', 'three'])
    expect(getUnsent()).toEqual([])
    expect(readUnsent('me')).toEqual([])
  })

  test('while the server cannot be reached every retry reuses the same client_id, in order, then it is saved', async () => {
    send.mockRejectedValue(new ApiError(0))
    stop = startOutbox('me')
    enqueue(CHAT, 'first')
    enqueue(CHAT, 'second')
    await settle()
    await vi.advanceTimersByTimeAsync(60_000)
    const calls = send.mock.calls
    expect(calls.length).toBeGreaterThan(2)
    expect(new Set(calls.map((c) => c[1])).size).toBe(1) // only the first message is tried; the second waits its turn
    expect(calls[0][2]).toBe('first')
    expect(isRetrying()).toBe(true)
    expect(getUnsent()).toHaveLength(2)

    const sentIds: string[] = []
    send.mockImplementation(async (_c: string, clientId: string, content: string) => (sentIds.push(clientId), saved(clientId, content, sentIds.length)))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sentIds[0]).toBe(calls[0][1])
    expect(sentIds).toHaveLength(2)
    expect(getUnsent()).toEqual([])
    expect(isRetrying()).toBe(false)
  })

  test('503 and 500 retry; a 401 that is still 401 after the refresh retries too', async () => {
    send.mockRejectedValueOnce(new ApiError(503)).mockRejectedValueOnce(new ApiError(500)).mockRejectedValueOnce(new ApiError(401))
    send.mockImplementation(async (_c: string, id: string) => saved(id, 'x', 1))
    stop = startOutbox('me')
    enqueue(CHAT, 'x')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(send).toHaveBeenCalledTimes(4)
    expect(getUnsent()).toEqual([])
  })

  test('a 400 is marked failed and kept; later messages still go; Retry sends it again with the same client_id; Delete removes it', async () => {
    send.mockImplementationOnce(async () => {
      throw new ApiError(400)
    })
    send.mockImplementation(async (_c: string, id: string, content: string) => saved(id, content, 1))
    stop = startOutbox('me')
    enqueue(CHAT, 'bad')
    enqueue(CHAT, 'good')
    await settle()
    await settle()
    expect(getUnsent().map((e) => [e.content, e.failed])).toEqual([['bad', true]])
    const bad = getUnsent()[0].clientId
    send.mockImplementationOnce(async () => {
      throw new ApiError(409)
    })
    retryUnsent(bad)
    await settle()
    expect(send.mock.calls.at(-1)?.[1]).toBe(bad)
    expect(getUnsent()[0].failed).toBe(true)
    removeUnsent(bad)
    expect(getUnsent()).toEqual([])
    expect(readUnsent('me')).toEqual([])
  })

  test('kept across a reload: a new start finds the list and sends it', async () => {
    stop = startOutbox('me')
    send.mockRejectedValue(new ApiError(0))
    enqueue(CHAT, 'kept')
    await settle()
    const id = getUnsent()[0].clientId
    stop()
    send.mockReset()
    send.mockImplementation(async (_c: string, clientId: string, content: string) => saved(clientId, content, 1))
    stop = startOutbox('me')
    await settle()
    expect(send).toHaveBeenCalledWith(CHAT, id, 'kept', undefined)
    expect(getUnsent()).toEqual([])
  })

  test('a reply is sent with what it answers, also after a reload', async () => {
    const parent = '00000000-0000-4000-8000-000000000007'
    stop = startOutbox('me')
    send.mockRejectedValue(new ApiError(0))
    enqueue(CHAT, 'agreed', parent)
    await settle()
    stop()
    send.mockReset()
    send.mockImplementation(async (_c: string, clientId: string, content: string) => saved(clientId, content, 1))
    stop = startOutbox('me')
    await settle()
    expect(send).toHaveBeenCalledWith(CHAT, expect.any(String), 'agreed', parent)
  })

  test('only this person\'s messages are sent', async () => {
    stop = startOutbox('alice')
    send.mockRejectedValue(new ApiError(0))
    enqueue(CHAT, 'alice only')
    await settle()
    stop()
    send.mockReset()
    stop = startOutbox('bob')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(send).not.toHaveBeenCalled()
    expect(getUnsent()).toEqual([])
    expect(readUnsent('alice')).toHaveLength(1)
  })

  test('the answer is announced to the open chats', async () => {
    const got: number[] = []
    const off = onSaved((m) => got.push(m.seq))
    send.mockImplementation(async (_c: string, id: string, content: string) => saved(id, content, 7))
    stop = startOutbox('me')
    enqueue(CHAT, 'hello')
    await settle()
    off()
    expect(got).toEqual([7])
  })

  test('too many waiting: refused, nothing lost silently', () => {
    stop = startOutbox('me')
    send.mockReturnValue(new Promise(() => {}))
    let ok = true
    for (let i = 0; i < 101; i++) ok = enqueue(CHAT, `m${i}`)
    expect(ok).toBe(false)
    expect(getUnsent()).toHaveLength(100)
  })

  test('storage blocked: the message is still sent this session', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    send.mockImplementation(async (_c: string, id: string, content: string) => saved(id, content, 1))
    stop = startOutbox('blocked')
    enqueue(CHAT, 'memory only')
    await settle()
    expect(send).toHaveBeenCalledTimes(1)
    expect(getUnsent()).toEqual([])
    vi.restoreAllMocks()
  })

}) // end of the queue tests

describe('two tabs over one storage', () => {
  /** A second copy of the module, as a second tab has: its own memory, the same storage. */
  async function secondTab() {
    vi.resetModules()
    vi.stubGlobal('navigator', { ...navigator, locks: { request: () => new Promise(() => {}) } }) // this tab never holds the sending lock
    const tab = await import('./outbox')
    const stopTab = tab.startOutbox('me')
    vi.unstubAllGlobals()
    return { tab, stopTab }
  }

  test('a message typed in one tab while the other tab finishes sending is not lost', async () => {
    let finish!: () => void
    send.mockImplementationOnce((_c: string, id: string, content: string) => new Promise((ok) => (finish = () => ok(saved(id, content, 1)))))
    stop = startOutbox('me')
    enqueue(CHAT, 'm1')
    await settle() // this tab is sending m1
    const { tab, stopTab } = await secondTab()
    tab.enqueue(CHAT, 'm2') // typed in the other tab, in the middle of that
    send.mockImplementation(async (_c: string, id: string, content: string) => saved(id, content, 2))
    finish()
    await settle()
    await settle()
    expect(send.mock.calls.map((c) => c[2])).toEqual(['m1', 'm2']) // m2 was found and sent, after m1
    expect(readUnsent('me')).toEqual([])
    stopTab()
  })

  test('messages from two tabs in the same millisecond keep one agreed order, the same in both', async () => {
    vi.setSystemTime(1_000)
    stop = startOutbox('me')
    send.mockReturnValue(new Promise(() => {}))
    const { tab, stopTab } = await secondTab()
    enqueue(CHAT, 'a1')
    tab.enqueue(CHAT, 'b1')
    enqueue(CHAT, 'a2')
    tab.enqueue(CHAT, 'b2')
    const order = readUnsent('me')!.map((e) => e.content)
    expect(order).toHaveLength(4)
    expect(order.indexOf('a1')).toBeLessThan(order.indexOf('a2'))
    expect(order.indexOf('b1')).toBeLessThan(order.indexOf('b2'))
    dispatchEvent(new StorageEvent('storage', { key: null })) // browsers tell a tab when another tab changed storage
    expect(tab.getUnsent().map((e: { content: string }) => e.content)).toEqual(order)
    expect(getUnsent().map((e) => e.content)).toEqual(order)
    stopTab()
  })
})

describe('storage full', () => {
  test('a message storage would not take stays in memory, in order, through every look at storage, until it is sent', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    send.mockRejectedValue(new ApiError(0))
    stop = startOutbox('me')
    enqueue(CHAT, 'first')
    enqueue(CHAT, 'second')
    await vi.advanceTimersByTimeAsync(40_000) // several retries and idle looks at storage
    expect(getUnsent().map((e) => e.content)).toEqual(['first', 'second'])
    const ids = new Set(send.mock.calls.map((c) => c[1]))
    expect(ids.size).toBe(1) // the same client_id every time, second waits
    const sent: string[] = []
    send.mockImplementation(async (_c: string, id: string, content: string) => (sent.push(content), saved(id, content, sent.length)))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent).toEqual(['first', 'second'])
    expect(getUnsent()).toEqual([])
  })

  test('a failed mark that cannot be stored still shows as failed', async () => {
    send.mockImplementationOnce(async () => {
      throw new ApiError(400)
    })
    stop = startOutbox('me')
    enqueue(CHAT, 'bad') // stored fine
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await settle()
    await settle()
    expect(getUnsent().map((e) => [e.content, e.failed])).toEqual([['bad', true]])
  })
})
