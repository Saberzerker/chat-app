import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, hideChat, type Conversation } from '../api/api'
import { AppCtx, type AppContext } from '../app/context'
import { ChatMenu } from '../folders/ChatMenu'
import { deleteRoom } from '../rooms/api'
import { RoomDetails } from '../rooms/RoomDetails'
import type { Me } from '../session/session'
import { DeleteChat, type DeleteKind } from './DeleteChat'
import { item } from './testData'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), hideChat: vi.fn() }))
vi.mock('../rooms/api', async (real) => ({ ...(await real<object>()), deleteRoom: vi.fn() }))

const dropChat = vi.fn()
const ctx = { me: { id: 'me' } as Me, chats: [], reloadChats() {}, markRead() {}, setMe() {}, dropChat } satisfies AppContext
const inApp = (ui: React.ReactNode) => render(<AppCtx.Provider value={ctx}>{ui}</AppCtx.Provider>)
const ask = (kind: DeleteKind, onClose = vi.fn()) => (inApp(<DeleteChat id="c1" kind={kind} repo="octo/Hello" onClose={onClose} />), onClose)

beforeEach(() => {
  dropChat.mockReset()
  vi.mocked(hideChat).mockReset().mockResolvedValue(undefined)
  vi.mocked(deleteRoom).mockReset().mockResolvedValue(undefined)
})

test('a 1-1 asks first, says it is for you only, and on Delete chat hides it and drops it from the list', async () => {
  const onClose = ask('direct')
  expect(screen.getByRole('dialog', { name: 'Delete this chat?' })).toBeTruthy()
  expect(screen.getByText('Messages are removed for you only.')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onClose).toHaveBeenCalled()
  expect(hideChat).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Delete chat' }))
  await waitFor(() => expect(dropChat).toHaveBeenCalledWith('c1'))
  expect(hideChat).toHaveBeenCalledWith('c1')
})

test('a group says you leave it and lose its history; Exit and delete hides it', async () => {
  ask('group')
  expect(screen.getByRole('dialog', { name: 'Exit and delete this group?' })).toBeTruthy()
  expect(screen.getByText(/leave the group, and its history will be removed for you/)).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Exit and delete' }))
  await waitFor(() => expect(dropChat).toHaveBeenCalledWith('c1'))
})

test('a room is deleted only once its owner/name is typed exactly, case included', async () => {
  ask('room-delete')
  const del = screen.getByRole('button', { name: 'Delete room' }) as HTMLButtonElement
  const box = screen.getByLabelText('Type octo/Hello to confirm')
  expect(document.activeElement).toBe(box)
  expect(del.disabled).toBe(true)
  await userEvent.type(box, 'octo/hello{Enter}')
  expect(del.disabled).toBe(true)
  expect(deleteRoom).not.toHaveBeenCalled()
  await userEvent.clear(box)
  await userEvent.type(box, 'octo/Hello')
  expect(del.disabled).toBe(false)
  await userEvent.click(del)
  await waitFor(() => expect(dropChat).toHaveBeenCalledWith('c1'))
  expect(deleteRoom).toHaveBeenCalledWith('c1', 'octo/Hello')
})

test('already gone (404) counts as done; any other failure stays open with a message', async () => {
  vi.mocked(hideChat).mockRejectedValueOnce(new ApiError(503)).mockRejectedValueOnce(new ApiError(404))
  ask('direct')
  await userEvent.click(screen.getByRole('button', { name: 'Delete chat' }))
  expect(await screen.findByText('That didn’t work. Try again.')).toBeTruthy()
  expect(dropChat).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Delete chat' }))
  await waitFor(() => expect(dropChat).toHaveBeenCalledWith('c1'))
})

test('the chat menu offers Delete chat for a 1-1, Exit and delete for a group, and neither for a repo room', async () => {
  const menu = (type: string) => inApp(<ChatMenu chat={item('c1', { type })} name="Crew" own={[]} onClose={() => {}} onChanged={() => {}} />)
  const { unmount } = menu('group')
  expect(screen.queryByRole('menuitem', { name: 'Delete chat' })).toBeNull()
  await userEvent.click(screen.getByRole('menuitem', { name: 'Exit and delete' }))
  expect(screen.getByRole('dialog', { name: 'Exit and delete this group?' })).toBeTruthy()
  unmount()
  menu('repo').unmount()
  expect(screen.queryByRole('menuitem', { name: /delete/i })).toBeNull()
  menu('direct')
  expect(screen.getByRole('menuitem', { name: 'Delete chat' })).toBeTruthy()
})

test('room details: members can only leave, admins can also delete', () => {
  const room = (role: string): Conversation => ({ id: 'r1', type: 'repo', name: 'octo/Hello', repo: { owner: 'octo', name: 'Hello', owner_verified: true }, members: [{ id: 'me', username: 'me', display_name: 'Me', role }] })
  const { unmount } = inApp(<RoomDetails room={room('member')} waiting={0} onClose={() => {}} />)
  expect(screen.getByRole('button', { name: 'Leave room' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Delete room' })).toBeNull()
  unmount()
  inApp(<RoomDetails room={room('admin')} waiting={0} onClose={() => {}} />)
  expect(screen.getByRole('button', { name: 'Delete room' })).toBeTruthy()
})
