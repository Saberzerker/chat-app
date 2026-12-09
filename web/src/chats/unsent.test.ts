import { afterEach, describe, expect, test, vi } from 'vitest'
import { clearAllUnsent, dropUnsent, flagUnsent, MAX_UNSENT, parseUnsent, putUnsent, readUnsent, unsentKey, verdict } from './unsent'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const entry = (n: number, over: object = {}) => ({ clientId: id(n), chatId: id(999), content: `hi ${n}`, at: 1, n, failed: false, ...over })
const put = (e: object) => localStorage.setItem(unsentKey('u', (e as { clientId: string }).clientId), JSON.stringify(e))

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('what is read back from the device is checked', () => {
  test('good entries come back in the order written, whatever order they were stored in', () => {
    put(entry(2))
    put(entry(1, { failed: true }))
    expect(readUnsent('u')).toEqual([entry(1, { failed: true }), entry(2)])
  })
  test('two messages with the same order number are told apart by client_id', () => {
    put(entry(2, { n: 5 }))
    put(entry(1, { n: 5 }))
    expect(readUnsent('u')!.map((e) => e.clientId)).toEqual([id(1), id(2)])
  })
  test('junk, wrong shapes, a value filed under another id, and extra fields are dropped; one bad message does not take the others with it', () => {
    put(entry(1))
    put(entry(2, { content: 5 }))
    put(entry(3, { clientId: 'x' }))
    put(entry(4, { chatId: '../..' }))
    put(entry(5, { content: '   ' }))
    put(entry(6, { at: 'now' }))
    put(entry(7, { failed: 'no' }))
    put(entry(8, { n: null }))
    localStorage.setItem(unsentKey('u', id(9)), JSON.stringify(entry(10))) // wrong id for its key
    localStorage.setItem(unsentKey('u', id(11)), '{oops')
    localStorage.setItem(unsentKey('u', 'not-a-uuid'), JSON.stringify(entry(12)))
    put({ ...entry(13), token: 'secret' })
    expect(readUnsent('u')!.map((e) => e.clientId)).toEqual([id(1), id(13)])
    expect(Object.keys(readUnsent('u')![1])).not.toContain('token')
  })
  test('text over the 4000 character limit is dropped, exactly 4000 is kept, and a huge value is not even parsed', () => {
    put(entry(1, { content: 'a'.repeat(4001) }))
    put(entry(2, { content: 'a'.repeat(4000) }))
    expect(parseUnsent(' '.repeat(20_001), id(3))).toBeNull()
    expect(readUnsent('u')!.map((e) => e.clientId)).toEqual([id(2)])
  })
  test('the count is capped', () => {
    for (let i = 1; i <= MAX_UNSENT + 20; i++) put(entry(i))
    expect(readUnsent('u')).toHaveLength(MAX_UNSENT)
  })
})

describe('storage that is full or blocked', () => {
  test('a full device: put says so instead of throwing', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(putUnsent('u', entry(1))).toBe(false)
    expect(flagUnsent('u', id(1), true)).toBe(false)
  })
  test('blocked storage: read gives null, nothing throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    put(entry(1))
    expect(readUnsent('u')).toBeNull()
    expect(() => clearAllUnsent()).not.toThrow()
  })
})

describe('per person and per message', () => {
  test('each person has their own messages; put, flag and drop touch only one key; clearing on logout removes everyone and nothing else', () => {
    putUnsent('alice', entry(1))
    putUnsent('bob', entry(2))
    putUnsent('alice', entry(3))
    localStorage.setItem('chat.account', 'keep')
    expect(readUnsent('alice')!.map((e) => e.clientId)).toEqual([id(1), id(3)])
    expect(readUnsent('bob')!.map((e) => e.clientId)).toEqual([id(2)])
    expect(flagUnsent('alice', id(1), true)).toBe(true)
    expect(flagUnsent('alice', id(99), true)).toBe(false) // gone (another tab deleted it): not brought back
    dropUnsent('alice', id(1))
    expect(readUnsent('alice')!.map((e) => e.clientId)).toEqual([id(3)])
    clearAllUnsent()
    expect(readUnsent('alice')).toEqual([])
    expect(readUnsent('bob')).toEqual([])
    expect(localStorage.getItem('chat.account')).toBe('keep')
  })
})

describe('a reply keeps what it answers', () => {
  test('replyTo survives storage when it is an id, and a value that is not an id is refused', () => {
    putUnsent('u', { ...entry(1), replyTo: id(7) })
    expect(readUnsent('u')![0].replyTo).toBe(id(7))
    localStorage.setItem(`chat.unsent.u.${id(2)}`, JSON.stringify({ ...entry(2), replyTo: '<script>' }))
    expect(readUnsent('u')!.map((e) => e.clientId)).toEqual([id(1)])
  })
})

describe('what a failed send means', () => {
  test.each([400, 403, 404, 409, 413, 422])('%i can never succeed: failed, with Retry and Delete', (s) => expect(verdict(s)).toBe('failed'))
  test.each([0, 401, 408, 429, 500, 502, 503, 504])('%i is worth another try later', (s) => expect(verdict(s)).toBe('retry'))
})
