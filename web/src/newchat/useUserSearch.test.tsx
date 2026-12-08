import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { User } from '../api/api'
import { SEARCH_DELAY_MS, useUserSearch } from './useUserSearch'

const user = (name: string): User => ({ id: name, username: name, display_name: name })
// A fetcher whose answers the test releases by hand, in any order.
function manual() {
  const calls: { q: string; signal: AbortSignal; ok: (u: User[]) => void; fail: () => void }[] = []
  const fetcher = (q: string, signal: AbortSignal) => new Promise<User[]>((ok, fail) => calls.push({ q, signal, ok, fail: () => fail(new Error('x')) }))
  return { calls, fetcher }
}
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test('an empty search (the suggestions) runs at once; typing waits for a pause', async () => {
  const m = manual()
  const { rerender } = renderHook(({ text }) => useUserSearch(text, m.fetcher), { initialProps: { text: '' } })
  await tick(0)
  expect(m.calls.map((c) => c.q)).toEqual([''])

  rerender({ text: 'p' })
  await tick(100)
  rerender({ text: 'pr' })
  await tick(100)
  rerender({ text: 'pri' })
  await tick(SEARCH_DELAY_MS - 1)
  expect(m.calls.map((c) => c.q)).toEqual(['']) // still typing: nothing sent
  await tick(1)
  expect(m.calls.map((c) => c.q)).toEqual(['', 'pri'])
})

test('an older answer that arrives late never replaces the newer one', async () => {
  const m = manual()
  const { result, rerender } = renderHook(({ text }) => useUserSearch(text, m.fetcher), { initialProps: { text: 'a' } })
  await tick(SEARCH_DELAY_MS)
  rerender({ text: 'ab' })
  await tick(SEARCH_DELAY_MS)
  const [first, second] = m.calls
  expect(first.signal.aborted).toBe(true) // the old request is cancelled as soon as the text changes

  await act(async () => second.ok([user('newer')]))
  expect(result.current.items.map((u) => u.id)).toEqual(['newer'])
  expect(result.current.fresh).toBe(true)

  await act(async () => first.ok([user('older')])) // arrives late, even though the browser ignored the cancel
  expect(result.current.items.map((u) => u.id)).toEqual(['newer'])
  expect(result.current.query).toBe('ab')
})

test('while a newer search runs the last answer stays but is not fresh; an error can be retried', async () => {
  const m = manual()
  const { result, rerender } = renderHook(({ text }) => useUserSearch(text, m.fetcher), { initialProps: { text: 'a' } })
  await tick(SEARCH_DELAY_MS)
  await act(async () => m.calls[0].ok([user('one')]))
  expect(result.current.fresh).toBe(true)

  rerender({ text: 'ab' })
  expect(result.current.status).toBe('loading')
  expect(result.current.fresh).toBe(false) // Enter must not pick a row that answers another text
  expect(result.current.items.map((u) => u.id)).toEqual(['one'])

  await tick(SEARCH_DELAY_MS)
  await act(async () => m.calls[1].fail())
  expect(result.current.status).toBe('error')

  act(() => result.current.retry())
  await tick(SEARCH_DELAY_MS)
  expect(m.calls).toHaveLength(3)
  await act(async () => m.calls[2].ok([user('two')]))
  expect(result.current.status).toBe('ok')
  expect(result.current.items.map((u) => u.id)).toEqual(['two'])
})

test('surrounding spaces do not start a new search', async () => {
  const m = manual()
  const { rerender } = renderHook(({ text }) => useUserSearch(text, m.fetcher), { initialProps: { text: 'bob' } })
  await tick(SEARCH_DELAY_MS)
  rerender({ text: 'bob ' })
  await tick(SEARCH_DELAY_MS * 2)
  expect(m.calls).toHaveLength(1)
})
