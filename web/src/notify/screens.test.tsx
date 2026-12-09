import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { getMeFresh, muteChat, patchMe, unmuteChat, type ListItem } from '../api/api'
import { AppCtx } from '../app/context'
import { ChatMenu, isMuted } from '../folders/ChatMenu'
import { dndBody, modeOf, NotificationSettings } from './NotificationSettings'
import { NotifyPrompt } from './NotifyPrompt'
import * as push from './push'
import type { Me } from '../session/session'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getMeFresh: vi.fn(), patchMe: vi.fn(), muteChat: vi.fn(), unmuteChat: vi.fn() }))
vi.mock('../app/route', async (real) => ({ ...(await real<object>()), closeModal: vi.fn() }))
vi.mock('./push', async (real) => ({ ...(await real<object>()), enablePush: vi.fn() }))

const me = { id: 'me', username: 'me', display_name: 'Me' } as Me
beforeEach(() => {
  localStorage.clear()
  vi.mocked(getMeFresh).mockReset()
  vi.mocked(patchMe).mockReset().mockResolvedValue(me)
  vi.mocked(muteChat).mockReset().mockResolvedValue(undefined)
  vi.mocked(unmuteChat).mockReset().mockResolvedValue(undefined)
  vi.mocked(push.enablePush).mockReset()
})

test('do not disturb maps to the server: Off, On with no hours, On with hours in the device time zone', () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  expect(dndBody('off', '22:00', '07:00', true)).toMatchObject({ dnd: false, dnd_from: '', dnd_until: '' })
  expect(dndBody('always', '22:00', '07:00', false)).toMatchObject({ dnd: true, dnd_from: '', dnd_until: '', dnd_allow_mentions: false })
  expect(dndBody('hours', '22:00', '07:00', true)).toEqual({ dnd: true, dnd_from: '22:00', dnd_until: '07:00', dnd_timezone: zone, dnd_allow_mentions: true })
  expect(dndBody('hours', '22:00', '', true)).toBeNull()
  expect(dndBody('hours', '08:00', '08:00', true)).toBeNull()
  expect([modeOf({}), modeOf({ dnd: true }), modeOf({ dnd: true, dnd_from: '22:00', dnd_until: '07:00' })]).toEqual(['off', 'always', 'hours'])
})

const settings = () => render(<AppCtx.Provider value={{ me, chats: [], reloadChats() {}, markRead() {}, dropChat() {}, setMe() {} }}><NotificationSettings /></AppCtx.Provider>)

test('the settings load the saved state, show times only for On with hours, and save the chosen one', async () => {
  vi.mocked(getMeFresh).mockResolvedValue({ ...me, dnd: true, dnd_from: '22:00', dnd_until: '07:00', dnd_allow_mentions: true })
  settings()
  expect(await screen.findByLabelText('From')).toHaveValue('22:00')
  await userEvent.click(screen.getByRole('radio', { name: /^On(?!\s*with hours)/ }))
  expect(screen.queryByLabelText('From')).toBeNull()
  await userEvent.click(screen.getByRole('switch', { name: /Let mentions through/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(patchMe).toHaveBeenCalledWith(expect.objectContaining({ dnd: true, dnd_from: '', dnd_until: '', dnd_allow_mentions: false })))
})

test('hours without both times are not saved, and a failed save says so', async () => {
  vi.mocked(getMeFresh).mockResolvedValue(me)
  settings()
  await userEvent.click(await screen.findByRole('radio', { name: /On with hours/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('start and an end time')
  expect(patchMe).not.toHaveBeenCalled()
  await userEvent.type(screen.getByLabelText('From'), '22:00')
  await userEvent.type(screen.getByLabelText('Until'), '07:00')
  vi.mocked(patchMe).mockRejectedValueOnce(new Error('x'))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t save')
})

test('the prompt: Turn on registers; Not now is remembered and never asks again; a block explains', async () => {
  const done = vi.fn()
  vi.mocked(push.enablePush).mockResolvedValueOnce('on')
  const { unmount } = render(<NotifyPrompt meId="me" onDone={done} />)
  await userEvent.click(screen.getByRole('button', { name: 'Turn on' }))
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1))
  unmount()
  render(<NotifyPrompt meId="me" onDone={done} />)
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
  expect(push.savedChoice('me')).toBe('later')
  expect(done).toHaveBeenCalledTimes(2)
  vi.mocked(push.enablePush).mockResolvedValueOnce('denied')
  render(<NotifyPrompt meId="you" onDone={done} />)
  await userEvent.click(screen.getAllByRole('button', { name: 'Turn on' })[0])
  expect(await screen.findByText(/blocked in this browser/)).toBeInTheDocument()
})

const chat = (over: Partial<ListItem> = {}) => ({ id: 'c1', type: 'direct', created_at: '', other_user: null, last_message: null, unread_count: 0, name: 'Crew', ...over }) as ListItem
const menu = (c: ListItem) => render(<ChatMenu chat={c} name="Crew" own={[]} onClose={() => {}} onChanged={() => {}} />)

test('Mute asks how long: a time in the future, or until turned back on', async () => {
  const { unmount } = menu(chat())
  await userEvent.click(screen.getByRole('menuitem', { name: 'Mute' }))
  const before = Date.now()
  await userEvent.click(screen.getByRole('menuitem', { name: 'For 1 hour' }))
  const until = Date.parse(vi.mocked(muteChat).mock.calls[0][1]!)
  expect(until).toBeGreaterThan(before + 3_500_000)
  unmount()
  menu(chat())
  await userEvent.click(screen.getByRole('menuitem', { name: 'Mute' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Until I turn it back on' }))
  expect(muteChat).toHaveBeenLastCalledWith('c1', undefined)
})

test('a muted chat offers Unmute; a mute that has run out counts as not muted', async () => {
  menu(chat({ muted: true, muted_until: null }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Unmute' }))
  expect(unmuteChat).toHaveBeenCalledWith('c1')
  expect(isMuted({ muted: true, muted_until: '2000-01-01T00:00:00Z' })).toBe(false)
  expect(isMuted({ muted: true, muted_until: null })).toBe(true)
  expect(isMuted({})).toBe(false)
})
