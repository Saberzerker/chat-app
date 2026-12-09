import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, deleteMessage, editMessage, getChanges, getConversation, getMessages, type Message } from '../api/api'
import { AppCtx } from '../app/context'
import { ChatPage } from './ChatPage'
import { msg } from './testData'

const live = vi.hoisted(() => ({ message: new Set<(m: Message) => void>(), up: new Set<() => void>() }))
vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getConversation: vi.fn(), getMessages: vi.fn(), getChanges: vi.fn(), editMessage: vi.fn(), deleteMessage: vi.fn() }))
vi.mock('./realtime', async (real) => ({
  ...(await real<object>()),
  getLive: () => 'up',
  onMessage: (f: (m: Message) => void) => (live.message.add(f), () => live.message.delete(f)),
  onUp: (f: () => void) => (live.up.add(f), () => live.up.delete(f)),
}))

const person = (id: string) => ({ id, username: id, display_name: id, role: 'member' })
const group = (name: string) => ({ id: 'c1', type: 'group', name, members: [person('me'), person('bob')] })
const system = (seq: number, event: string, name: string) => msg(seq, { kind: 'system', content: JSON.stringify({ event, actor_id: 'bob', name }) })
const me = { id: 'me', username: 'me', display_name: 'Me', github_username: null, bio: null, app_language: 'en', demo: false }
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  vi.mocked(getConversation).mockReset().mockResolvedValue(group('Crew'))
  vi.mocked(getChanges).mockReset().mockResolvedValue({ messages: [], has_more: false, change_seq: 0 })
  vi.mocked(getMessages).mockReset().mockImplementation(async (_id, from) => ({ messages: from?.after === undefined ? [system(1, 'created', 'Crew'), msg(2)] : [], has_more: false }))
})

async function openWithDraft() {
  render(
    <AppCtx.Provider value={{ me, chats: [], reloadChats: () => {}, markRead: () => {}, setMe: () => {} }}>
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

// Editing and deleting my own message (306, 309, 310)
const ownMessage = () => msg(2, { sender_id: 'me', created_at: new Date(Date.now() - 18 * 60_000).toISOString() })
async function openOwn() {
  vi.mocked(getMessages).mockImplementation(async (_id, from) => ({ messages: from?.after === undefined ? [ownMessage()] : [], has_more: false }))
  await openWithDraft()
  fireEvent.contextMenu(screen.getByText('message 2'))
}

test('Edit puts the text in the box with the time left; Save shows "edited"; the draft comes back', async () => {
  await openOwn()
  vi.mocked(editMessage).mockResolvedValue({ ...ownMessage(), content: 'better', edited_at: new Date().toISOString() })
  await userEvent.click(screen.getByRole('menuitem', { name: /Edit/ }))
  await waitFor(() => expect(box()).toHaveFocus())
  expect(box()).toHaveValue('message 2')
  expect(screen.getByText(/Editing · 42 min left/)).toBeInTheDocument()
  fireEvent.change(box(), { target: { value: 'better' } })
  await userEvent.type(box(), '{Enter}')
  expect(editMessage).toHaveBeenCalledWith('id-2', 'better')
  expect(await screen.findByText('edited')).toBeInTheDocument()
  expect(screen.queryByText(/Editing ·/)).toBeNull()
  expect(box()).toHaveValue('my draft')
})

test('Esc cancels the edit and sends nothing; the same text is not saved', async () => {
  await openOwn()
  await userEvent.click(screen.getByRole('menuitem', { name: /Edit/ }))
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByText(/Editing ·/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(editMessage).not.toHaveBeenCalled()
  expect(screen.queryByText(/Editing ·/)).toBeNull()
})

test('when the hour is over the server says 409: the text stays and the reason shows', async () => {
  await openOwn()
  vi.mocked(editMessage).mockRejectedValue(new ApiError(409))
  await userEvent.click(screen.getByRole('menuitem', { name: /Edit/ }))
  fireEvent.change(box(), { target: { value: 'late' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The hour to edit this message is over.')
  expect(box()).toHaveValue('late')
})

test('Delete asks first: Keep does nothing, Delete removes the message', async () => {
  await openOwn()
  vi.mocked(deleteMessage).mockResolvedValue(undefined)
  await userEvent.click(screen.getByRole('menuitem', { name: /Delete/ }))
  expect(screen.getByRole('dialog', { name: 'Delete this message?' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Keep message' }))
  expect(deleteMessage).not.toHaveBeenCalled()
  expect(screen.getByText('message 2')).toBeInTheDocument()
  fireEvent.contextMenu(screen.getByText('message 2'))
  await userEvent.click(screen.getByRole('menuitem', { name: /Delete/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete message' }))
  expect(deleteMessage).toHaveBeenCalledWith('id-2')
  await waitFor(() => expect(screen.queryByText('message 2')).toBeNull())
})

test('a reconnect fetches the chat again for receipt cursors only: group info and the draft stay', async () => {
  await openWithDraft()
  const before = vi.mocked(getConversation).mock.calls.length
  vi.mocked(getConversation).mockResolvedValue({ ...group('Renamed elsewhere'), members: [person('me'), { ...person('bob'), delivered_seq: 2, read_seq: 2 }] })
  await act(async () => live.up.forEach((f) => f()))
  await waitFor(() => expect(getConversation).toHaveBeenCalledTimes(before + 1))
  expect(screen.getByRole('heading', { name: 'Crew' })).toBeInTheDocument()
  expect(box()).toHaveValue('my draft')
})
