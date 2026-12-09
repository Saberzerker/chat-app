import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { getChanges, getConversation, getMessages, getUser, searchChat } from '../api/api'
import { AppCtx } from '../app/context'
import type { Me } from '../session/session'
import { ChatPage } from './ChatPage'
import { msg } from './testData'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getConversation: vi.fn(), getMessages: vi.fn(), getChanges: vi.fn(), getUser: vi.fn(), searchChat: vi.fn() }))

const person = (id: string) => ({ id, username: id, display_name: id, role: 'member' })

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width'), addEventListener() {}, removeEventListener() {} }))
  vi.mocked(getConversation).mockResolvedValue({ id: 'c1', type: 'group', name: 'Crew', members: [person('me'), person('bob')] })
  vi.mocked(getChanges).mockResolvedValue({ messages: [], has_more: false, change_seq: 0 })
  vi.mocked(getMessages).mockImplementation(async (_id, from) => ({ messages: from?.after === undefined ? [msg(2)] : [], has_more: false }))
  vi.mocked(getUser).mockResolvedValue({ id: 'bob', username: 'bob', display_name: 'Bob Card', avatar_path: null, github_username: null, bio: 'Builds routers', status: null })
  vi.mocked(searchChat).mockReturnValue(new Promise(() => {}))
  history.replaceState(null, '', '/chats/c1')
})

test('desktop: a sender name opens the card in the side panel beside the chat, Close closes it, and only one panel shows at a time', async () => {
  render(
    <AppCtx.Provider value={{ me: { id: 'me' } as Me, chats: [], reloadChats() {}, markRead() {}, dropChat() {}, setMe() {} }}>
      <ChatPage id="c1" />
    </AppCtx.Provider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'bob' }))
  const panel = await screen.findByRole('complementary', { name: 'Profile' })
  expect(await screen.findByText('Builds routers')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument() // the chat stays usable

  await userEvent.click(screen.getByRole('button', { name: 'Search in this chat' }))
  await waitFor(() => expect(panel.isConnected).toBe(false))
  expect(screen.getByRole('complementary', { name: 'Search in chat' })).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'bob' }))
  const again = await screen.findByRole('complementary', { name: 'Profile' })
  expect(screen.queryByRole('complementary', { name: 'Search in chat' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(again.isConnected).toBe(false))
})
