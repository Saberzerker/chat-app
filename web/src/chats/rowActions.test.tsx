import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, getUser, hideChat, setArchived, unmuteChat, type ListItem } from '../api/api'
import { AppCtx, type AppContext } from '../app/context'
import { ProfileCard } from '../profile/ProfileCard'
import type { Me } from '../session/session'
import { ChatRows } from './ChatRows'
import { item } from './testData'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), setArchived: vi.fn(), unmuteChat: vi.fn(), muteChat: vi.fn(), hideChat: vi.fn(), getUser: vi.fn() }))

const reloadChats = vi.fn()
const ctx = (chats: ListItem[]): AppContext => ({ me: { id: 'me' } as Me, chats, reloadChats, markRead() {}, setMe() {}, dropChat() {} })
const rows = (chats: ListItem[]) => render(<AppCtx.Provider value={ctx(chats)}><ChatRows wide onChanged={() => {}} /></AppCtx.Provider>)
const tools = (name: string) => within(screen.getByRole('group', { name: `Options for ${name}` }))

beforeEach(() => {
  reloadChats.mockReset()
  vi.mocked(setArchived).mockReset().mockResolvedValue(undefined)
  vi.mocked(unmuteChat).mockReset().mockResolvedValue(undefined)
  vi.mocked(hideChat).mockReset().mockResolvedValue(undefined)
  history.replaceState(null, '', '/')
})

test('a row has no ⋯ button; its icons are Mute, Archive and Delete chat (Exit and delete for a group), reached by Tab from the row', async () => {
  rows([item('ana'), item('crew', { type: 'group', name: 'Crew', other_user: null })])
  expect(screen.queryByRole('button', { name: /^Options for/ })).toBeNull()
  expect(tools('ana').getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Mute', 'Archive', 'Delete chat'])
  expect(tools('Crew').getByRole('button', { name: 'Exit and delete' }).getAttribute('title')).toBe('Exit and delete')
  screen.getByRole('link', { name: /ana/ }).focus()
  await userEvent.tab()
  expect(document.activeElement).toBe(tools('ana').getByRole('button', { name: 'Mute' }))
})

test('Archive and Unmute act at once; Mute opens its lengths, Delete its confirmation', async () => {
  rows([item('ana', { muted: true })])
  await userEvent.click(tools('ana').getByRole('button', { name: 'Archive' }))
  await waitFor(() => expect(reloadChats).toHaveBeenCalled())
  expect(setArchived).toHaveBeenCalledWith('ana', true)
  await userEvent.click(tools('ana').getByRole('button', { name: 'Unmute' }))
  await waitFor(() => expect(unmuteChat).toHaveBeenCalledWith('ana'))

  await userEvent.click(tools('ana').getByRole('button', { name: 'Delete chat' }))
  await userEvent.click(within(screen.getByRole('dialog', { name: 'Delete this chat?' })).getByRole('button', { name: 'Delete chat' }))
  await waitFor(() => expect(hideChat).toHaveBeenCalledWith('ana'))
})

test('Mute from the icon opens the menu at the lengths', async () => {
  rows([item('ana')])
  await userEvent.click(tools('ana').getByRole('button', { name: 'Mute' }))
  expect(screen.getByRole('menuitem', { name: 'For 1 hour' })).toBeTruthy()
})

test('a failed icon action opens the row menu with the error; right-click opens the full menu', async () => {
  vi.mocked(setArchived).mockRejectedValueOnce(new ApiError(503))
  rows([item('ana')])
  await userEvent.click(tools('ana').getByRole('button', { name: 'Archive' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('That didn’t work. Try again.')
  expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeTruthy()
  await userEvent.keyboard('{Escape}')
  fireEvent.contextMenu(screen.getByRole('link', { name: /ana/ }))
  expect(screen.getByRole('menuitem', { name: 'Mute' })).toBeTruthy()
  expect(screen.getByRole('menuitem', { name: 'Delete chat' })).toBeTruthy()
})

test('the profile card shows the open chat’s settings, and an archived chat can be unarchived there', async () => {
  vi.mocked(getUser).mockResolvedValue({ id: 'u-ana', username: 'ana', display_name: 'ana', avatar_path: null, github_username: null, bio: null, status: null })
  history.pushState(null, '', '/chats/ana')
  dispatchEvent(new PopStateEvent('popstate'))
  let setChats: (c: ListItem[]) => void = () => {}
  function Host() {
    const [chats, set] = useState([item('ana')])
    setChats = set
    return <AppCtx.Provider value={ctx(chats)}><ProfileCard id="u-ana" /></AppCtx.Provider>
  }
  render(<Host />)
  const settings = within(await screen.findByRole('region', { name: 'Settings' }))
  expect(settings.getByRole('menuitem', { name: 'Delete chat' })).toBeTruthy()
  await userEvent.click(settings.getByRole('menuitem', { name: 'Archive' }))
  await waitFor(() => expect(setArchived).toHaveBeenCalledWith('ana', true))
  act(() => setChats([])) // the list no longer has it
  expect(await settings.findByRole('menuitem', { name: 'Unarchive' })).toBeTruthy()
})

test.each([
  ['your own card', 'me', item('ana')],
  ['a group sender’s card', 'u-bob', item('ana', { type: 'group', name: 'Crew', other_user: null })],
  ['someone else than the 1-1’s person', 'u-bob', item('ana')],
])('no chat settings on %s', async (_, id, chat) => {
  vi.mocked(getUser).mockResolvedValue({ id, username: 'x', display_name: 'Someone', avatar_path: null, github_username: null, bio: null, status: null })
  history.pushState(null, '', '/chats/ana')
  dispatchEvent(new PopStateEvent('popstate'))
  render(<AppCtx.Provider value={ctx([chat])}><ProfileCard id={id} /></AppCtx.Provider>)
  expect(await screen.findByRole('dialog', { name: 'Someone' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull()
})
