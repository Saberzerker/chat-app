import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { patchMe } from '../api/api'
import { AppCtx } from '../app/context'
import { logout } from '../session/session'
import { Settings } from './Settings'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), patchMe: vi.fn() }))
vi.mock('../session/session', async (real) => ({ ...(await real<object>()), logout: vi.fn() }))

const me = { id: 'me', username: 'makarand', display_name: 'Makarand', github_username: null, bio: null, status: null, app_language: 'en', demo: false }
const setMe = vi.fn()
function open(section: 'profile' | 'language' | 'appearance' | null, wide = true, who = me) {
  vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }))
  render(
    <AppCtx.Provider value={{ me: who, chats: [], reloadChats: () => {}, markRead: () => {}, dropChat: () => {}, setMe }}>
      <Settings section={section} />
    </AppCtx.Provider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  setMe.mockReset()
  vi.mocked(patchMe).mockReset().mockImplementation(async (b) => ({ ...me, ...b }) as typeof me)
  vi.mocked(logout).mockReset().mockResolvedValue(true)
})

test('profile: saves name, bio and status, and shows the 50-character limit', async () => {
  open('profile')
  expect(screen.getByText('8/50 characters')).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveAttribute('maxlength', '50')
  await userEvent.type(screen.getByRole('textbox', { name: /Status line/ }), 'Fixing the bug')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(patchMe).toHaveBeenCalledWith({ display_name: 'Makarand', bio: '', status: 'Fixing the bug' }))
  expect(setMe).toHaveBeenCalledWith(expect.objectContaining({ status: 'Fixing the bug' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Saved')
})

test('profile: an empty name is refused before asking the server', async () => {
  open('profile')
  await userEvent.clear(screen.getByRole('textbox', { name: /^Name/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Enter a name.')).toBeInTheDocument()
  expect(patchMe).not.toHaveBeenCalled()
})

test('a demo profile is read-only and cannot be saved', () => {
  open('profile', true, { ...me, demo: true })
  expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveAttribute('readonly')
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})

test('appearance: choosing a theme shows it at once and remembers it', async () => {
  open('appearance')
  await userEvent.click(screen.getByRole('button', { name: 'Midnight' }))
  expect(document.documentElement.dataset.theme).toBe('midnight')
  expect(localStorage.getItem('chat.theme')).toBe('midnight')
  expect(screen.getByRole('button', { name: 'Midnight' })).toHaveAttribute('aria-pressed', 'true')
})

test('phone: the list opens a section and Log out asks first', async () => {
  open(null, false)
  expect(screen.getByRole('button', { name: 'Appearance' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
  expect(logout).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Stay signed in' }))
  expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Log out' }))
  expect(logout).toHaveBeenCalledTimes(1)
})
