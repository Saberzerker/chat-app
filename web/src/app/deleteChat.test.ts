import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { listConversations } from '../api/api'
import { item, msg } from '../chats/testData'
import { loadMe, type Me } from '../session/session'
import { getRoute } from './route'
import { useAppData } from './useAppData'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), listConversations: vi.fn(), getConversation: vi.fn(), putReceipts: vi.fn().mockResolvedValue({}) }))
vi.mock('../session/session', async (real) => ({ ...(await real<object>()), loadMe: vi.fn() }))

const ids = (r: { current: ReturnType<typeof useAppData> }) => (r.current.data.status === 'ready' ? r.current.data.chats.map((c) => c.id) : null)

async function ready() {
  vi.mocked(loadMe).mockResolvedValue({ id: 'me', username: 'me', display_name: 'Me' } as Me)
  vi.mocked(listConversations).mockResolvedValue([item('a'), item('g', { type: 'group' }), item('r', { type: 'repo' })])
  const hook = renderHook(() => useAppData())
  await waitFor(() => expect(ids(hook.result)).toEqual(['a', 'g', 'r']))
  return hook
}

test('chat.updated: hidden and deleted take the chat off the list and close its page; left asks for the list again', async () => {
  const { result } = await ready()
  history.pushState(null, '', '/rooms/r')
  dispatchEvent(new PopStateEvent('popstate'))
  vi.mocked(listConversations).mockResolvedValue([item('a'), item('g', { type: 'group' })])
  act(() => result.current.onChat({ conversation_id: 'r', reason: 'deleted' }))
  expect(ids(result)).toEqual(['a', 'g'])
  expect(getRoute().path).toBe('/rooms')

  vi.mocked(listConversations).mockClear().mockResolvedValue([item('a')])
  act(() => result.current.onChat({ conversation_id: 'g', reason: 'left' }))
  await waitFor(() => expect(ids(result)).toEqual(['a']))
  expect(listConversations).toHaveBeenCalled()

  vi.mocked(listConversations).mockResolvedValue([])
  act(() => result.current.onChat({ conversation_id: 'a', reason: 'hidden' }))
  expect(ids(result)).toEqual([])
})

test('a deleted 1-1 comes back with the next message: a chat the list does not have makes it ask for the list', async () => {
  const { result } = await ready()
  vi.mocked(listConversations).mockResolvedValue([item('g', { type: 'group' }), item('r', { type: 'repo' })])
  act(() => result.current.dropChat('a'))
  await waitFor(() => expect(ids(result)).toEqual(['g', 'r']))

  const back = msg(9, { conversation_id: 'a', sender_id: 'u-a' })
  vi.mocked(listConversations).mockResolvedValue([item('a', { last_message: back, unread_count: 1 }), item('g', { type: 'group' }), item('r', { type: 'repo' })])
  act(() => result.current.onMessage(back, 'me', null))
  await waitFor(() => expect(ids(result)).toEqual(['a', 'g', 'r']))
  const a = result.current.data.status === 'ready' ? result.current.data.chats[0] : null
  expect(a?.last_message?.seq).toBe(9)
})
