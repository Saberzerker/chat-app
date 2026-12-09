import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, getConversation, getMessages, type Message } from '../api/api'
import { AppCtx } from '../app/context'
import { ChatPage } from './ChatPage'
import { msg } from './testData'

const live = vi.hoisted(() => ({ message: new Set<(m: Message) => void>(), up: new Set<() => void>() }))
vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getConversation: vi.fn(), getMessages: vi.fn() }))
vi.mock('./realtime', async (real) => ({
  ...(await real<object>()),
  getLive: () => 'up',
  onMessage: (f: (m: Message) => void) => (live.message.add(f), () => live.message.delete(f)),
  onUp: (f: () => void) => (live.up.add(f), () => live.up.delete(f)),
}))

const person = (id: string) => ({ id, username: id, display_name: id, role: 'member' })
const group = (name: string) => ({ id: 'c1', type: 'group', name, members: [person('me'), person('bob')] })
const system = (seq: number, event: string, name: string) => msg(seq, { kind: 'system', content: JSON.stringify({ event, actor_id: 'bob', name }) })
const me = { id: 'me', username: 'me', display_name: 'Me', github_username: null, bio: null, app_language: 'en' }
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  vi.mocked(getConversation).mockReset().mockResolvedValue(group('Crew'))
  vi.mocked(getMessages).mockReset().mockImplementation(async (_id, from) => ({ messages: from?.after === undefined ? [system(1, 'created', 'Crew'), msg(2)] : [], has_more: false }))
})

async function openWithDraft() {
  render(
    <AppCtx.Provider value={{ me, chats: [], reloadChats: () => {}, markRead: () => {} }}>
      <ChatPage id="c1" />
    </AppCtx.Provider>,
  )
  await screen.findByText('message 2')
  fireEvent.change(box(), { target: { value: 'my draft' } })
}

test('opening a group asks for it once: the history already holding a system line is no news', async () => {
  await openWithDraft()
  expect(getConversation).toHaveBeenCalledTimes(1)
})

test.each([500, 0, 404])('a refresh that fails (%i) after a system message keeps the chat and the draft; a reconnect tries again', async (status) => {
  await openWithDraft()
  const before = vi.mocked(getConversation).mock.calls.length
  vi.mocked(getConversation).mockRejectedValue(new ApiError(status))
  await act(async () => live.message.forEach((f) => f(system(3, 'renamed', 'New crew'))))
  await waitFor(() => expect(getConversation).toHaveBeenCalledTimes(before + 1))
  expect(box()).toHaveValue('my draft')
  expect(screen.getByRole('heading', { name: 'Crew' })).toBeInTheDocument()

  vi.mocked(getConversation).mockResolvedValue(group('New crew'))
  await act(async () => live.up.forEach((f) => f()))
  expect(await screen.findByRole('heading', { name: 'New crew' })).toBeInTheDocument()
  expect(box()).toHaveValue('my draft')
})

test('being removed while the chat is open: the box gives way to the notice, the messages stay', async () => {
  await openWithDraft()
  vi.mocked(getConversation).mockResolvedValue({ ...group('Crew'), left_at_seq: 3 })
  const removed = msg(3, { kind: 'system', content: JSON.stringify({ event: 'removed', actor_id: 'bob', user_id: 'me' }) })
  await act(async () => live.message.forEach((f) => f(removed)))
  expect(await screen.findByText('bob removed you from this group')).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull()
  expect(screen.getByText('message 2')).toBeInTheDocument()
  expect(screen.getByText('You were removed')).toBeInTheDocument()
})
