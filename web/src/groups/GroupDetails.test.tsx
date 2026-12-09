import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { getConversation, getGroupPhotoUrl, patchConversation, requestGroupPhoto, type Conversation } from '../api/api'
import { AppCtx } from '../app/context'
import type { Me } from '../session/session'
import { GroupDetails, photoOk } from './GroupDetails'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getConversation: vi.fn(), getGroupPhotoUrl: vi.fn(), patchConversation: vi.fn(), requestGroupPhoto: vi.fn() }))
vi.mock('../app/route', async (real) => ({ ...(await real<object>()), closeModal: vi.fn() }))

const me = { id: 'me' } as Me
const group = (role: string, over: Partial<Conversation> = {}): Conversation => ({ id: 'g1', type: 'group', name: 'Crew', description: 'Climbing', has_photo: false, members: [{ id: 'me', username: 'me', display_name: 'Me', role }], ...over })
const open = () => render(<AppCtx.Provider value={{ me, chats: [], reloadChats() {}, markRead() {}, dropChat() {}, setMe() {} }}><GroupDetails id="g1" /></AppCtx.Provider>)
beforeEach(() => {
  vi.mocked(getConversation).mockReset()
  vi.mocked(patchConversation).mockReset().mockResolvedValue(group('admin'))
  vi.mocked(requestGroupPhoto).mockReset().mockResolvedValue({ photo_id: 'ph1', upload_url: 'https://up.test/x' })
  vi.mocked(getGroupPhotoUrl).mockReset().mockResolvedValue({ url: 'https://img.test/p', expires_in: 300 })
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
})

test('only jpeg, png or webp up to 2 MB is a group photo', () => {
  expect(photoOk({ type: 'image/png', size: 1000 })).toBe(true)
  expect(photoOk({ type: 'image/gif', size: 1000 })).toBe(false)
  expect(photoOk({ type: 'image/png', size: 2 * 1024 * 1024 + 1 })).toBe(false)
})

test('an admin saves a changed description; nothing changed sends nothing', async () => {
  vi.mocked(getConversation).mockResolvedValue(group('admin'))
  open()
  const box = await screen.findByLabelText('Description')
  expect(box).toHaveValue('Climbing')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(patchConversation).not.toHaveBeenCalled()
  await userEvent.clear(box)
  await userEvent.type(box, 'Rock and ice')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(patchConversation).toHaveBeenCalledWith('g1', { description: 'Rock and ice' }))
})

test('a chosen photo is uploaded, then its id is saved; a wrong type is refused; remove asks to remove', async () => {
  vi.mocked(getConversation).mockResolvedValue(group('admin'))
  const put = vi.fn().mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', put)
  open()
  const input = (await screen.findByLabelText('Description')).closest('form')!.querySelector('input[type=file]') as HTMLInputElement
  await userEvent.upload(input, new File(['x'], 'a.gif', { type: 'image/gif' }), { applyAccept: false })
  expect(await screen.findByRole('alert')).toHaveTextContent('JPEG, PNG or WebP')
  await userEvent.upload(input, new File(['x'], 'a.png', { type: 'image/png' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(patchConversation).toHaveBeenCalledWith('g1', { photo_id: 'ph1' }))
  expect(put).toHaveBeenCalledWith('https://up.test/x', expect.objectContaining({ method: 'PUT' }))
})

test('removing the photo sends remove_photo; a member can read but not change', async () => {
  vi.mocked(getConversation).mockResolvedValueOnce(group('admin', { has_photo: true }))
  const { unmount } = open()
  await userEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(patchConversation).toHaveBeenCalledWith('g1', { remove_photo: true }))
  unmount()
  vi.mocked(getConversation).mockResolvedValue(group('member'))
  open()
  expect(await screen.findByLabelText('Description')).toHaveAttribute('readonly')
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  expect(screen.getByText('Only admins can change the group.')).toBeInTheDocument()
})
