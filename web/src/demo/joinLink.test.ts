import { beforeEach, expect, test, vi } from 'vitest'

const load = async (hash: string) => {
  vi.resetModules()
  history.replaceState(null, '', '/chats/1?x=1' + hash)
  return import('./joinLink')
}
beforeEach(() => history.replaceState(null, '', '/'))

test('the token leaves the address as soon as the file loads, and only the page and query stay', async () => {
  const j = await load('#join=' + 'a'.repeat(43))
  expect(location.hash).toBe('')
  expect(location.pathname + location.search).toBe('/chats/1?x=1')
  expect(j.getJoinLink()).toEqual({ token: 'a'.repeat(43) })
  j.endJoinLink()
  expect(j.getJoinLink()).toBeNull()
})

test('a malformed link is removed too and counts as ended; other addresses are left alone', async () => {
  const j = await load('#join=%3Cscript%3E')
  expect(location.hash).toBe('')
  expect(j.getJoinLink()).toEqual({ token: null })
  const k = await load('#other')
  expect(k.getJoinLink()).toBeNull()
  expect(location.hash).toBe('#other')
})
