import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { ApiError, getConversation, getMessages, getThread, type Message } from '../api/api'
import { enqueue } from './outbox'
import { AppCtx } from '../app/context'
import { ChatPage } from './ChatPage'
import { msg } from './testData'
import { shouldAsk } from '../notify/push'

vi.mock('../notify/push', async (real) => ({ ...(await real<object>()), shouldAsk: vi.fn(() => false) }))
const live = vi.hoisted(() => ({ message: new Set<(m: Message) => void>(), up: new Set<() => void>() }))
vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getConversation: vi.fn(), getMessages: vi.fn(), getThread: vi.fn() }))
vi.mock('./outbox', async (real) => ({ ...(await real<object>()), enqueue: vi.fn(() => true) }))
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

test('Reply puts the quote above the box, the message is sent with reply_to_id, and the bar goes away', async () => {
  await openWithDraft()
  fireEvent.change(box(), { target: { value: '' } })
  await userEvent.click(screen.getByRole('button', { name: 'Reply to: message 2' }))
  expect(screen.getByText('Replying to bob')).toBeInTheDocument()
  await userEvent.type(box(), 'agreed{Enter}')
  expect(enqueue).toHaveBeenCalledWith('c1', 'agreed', 'id-2')
  expect(screen.queryByText(/^Replying to/)).toBeNull()
})

test('Cancel reply removes the bar and the next message is a plain one', async () => {
  await openWithDraft()
  await userEvent.click(screen.getByRole('button', { name: 'Reply to: message 2' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel reply' }))
  expect(screen.queryByText(/^Replying to/)).toBeNull()
  fireEvent.change(box(), { target: { value: 'plain' } })
  await userEvent.type(box(), '{Enter}')
  expect(enqueue).toHaveBeenLastCalledWith('c1', 'plain', undefined)
})

test('a live reply arrives with ids only: the chat asks once for the copy with its quote', async () => {
  await openWithDraft()
  const quote = { id: 'id-2', sender_id: 'bob', kind: 'text', content: 'message 2', deleted: false, attachment: null }
  vi.mocked(getMessages).mockImplementation(async (_id, from) => ({ messages: from?.after === 2 ? [msg(3, { reply_to_id: 'id-2', thread_root_id: 'id-2', reply_to: quote })] : [], has_more: false }))
  await act(async () => live.message.forEach((f) => f(msg(3, { reply_to_id: 'id-2', thread_root_id: 'id-2' }))))
  expect(await screen.findByText('message 2', { selector: '.msg-quote-text' })).toBeInTheDocument()
})

test('a reply to a reply from someone else is a notice with View thread, which opens the thread', async () => {
  vi.mocked(getThread).mockResolvedValue({ root: msg(2), messages: [], has_more: false })
  await openWithDraft()
  await act(async () => live.message.forEach((f) => f(msg(3, { reply_to_id: 'id-2', thread_root_id: 'id-1' }))))
  await userEvent.click(await screen.findByRole('button', { name: 'View thread' }))
  expect(getThread).toHaveBeenCalledWith('id-1', 0)
  expect(await screen.findByRole('dialog', { name: 'Thread' })).toBeInTheDocument() // jsdom is not wide: the phone sheet
})

test('Reply on a message that is already in a thread opens the thread, aimed at that message', async () => {
  vi.mocked(getThread).mockResolvedValue({ root: msg(1, { id: 'id-1' }), messages: [msg(2, { reply_to_id: 'id-1', thread_root_id: 'id-1' })], has_more: false })
  vi.mocked(getMessages).mockImplementation(async (_id, from) => ({ messages: from?.after === undefined ? [msg(2, { reply_to_id: 'id-1', thread_root_id: 'id-1' })] : [], has_more: false }))
  render(
    <AppCtx.Provider value={{ me, chats: [], reloadChats: () => {}, markRead: () => {} }}>
      <ChatPage id="c1" />
    </AppCtx.Provider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Reply to: message 2' }))
  expect(await screen.findByText('Replying to bob')).toBeInTheDocument()
})

test('the notification prompt appears after a message is sent, once the browser can ask; never when it cannot', async () => {
  await openWithDraft()
  await userEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(screen.queryByText('Get notified of new messages')).toBeNull()
  vi.mocked(shouldAsk).mockReturnValue(true)
  fireEvent.change(box(), { target: { value: 'again' } })
  await userEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(await screen.findByText('Get notified of new messages')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
  expect(screen.queryByText('Get notified of new messages')).toBeNull()
})
