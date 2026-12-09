import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { getUser, startDirect } from '../api/api'
import { AppCtx } from '../app/context'
import { Avatar } from '../shared/Avatar'
import { ProfileCard } from './ProfileCard'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getUser: vi.fn(), startDirect: vi.fn() }))

const me = { id: 'me', username: 'me', display_name: 'Me', github_username: null, bio: null, app_language: 'en', demo: false }
const card = { id: 'u2', username: 'priya', display_name: 'Priya Raman', avatar_path: null, github_username: null, bio: 'Builds routers', status: 'Fixing the bug' }
const reloadChats = vi.fn()
const open = (id: string, wide: boolean) => {
  vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }))
  render(
    <AppCtx.Provider value={{ me, chats: [], reloadChats, markRead: () => {}, setMe: () => {} }}>
      <ProfileCard id={id} />
    </AppCtx.Provider>,
  )
}

beforeEach(() => {
  vi.mocked(getUser).mockReset().mockResolvedValue(card)
  vi.mocked(startDirect).mockReset().mockResolvedValue({ id: 'c9', type: 'direct', members: [], name: null })
  history.replaceState(null, '', '/')
})

test.each([true, false])('shows name, username, status and bio, and Message opens the 1-1 chat (wide: %s)', async (wide) => {
  open('u2', wide)
  expect(await screen.findByText('Builds routers')).toBeInTheDocument()
  expect(screen.getByText('Fixing the bug')).toBeInTheDocument()
  expect(screen.getByText('priya')).toBeInTheDocument()
  await userEvent.keyboard('{Enter}') // Message is focused first: the keyboard works
  await waitFor(() => expect(location.pathname).toBe('/chats/c9'))
  expect(startDirect).toHaveBeenCalledWith('u2')
})

test('your own card has no Message button', async () => {
  vi.mocked(getUser).mockResolvedValue({ ...card, id: 'me' })
  open('me', false)
  await screen.findByText('Builds routers')
  expect(screen.queryByRole('button', { name: 'Message' })).toBeNull()
})

test('a failed load says so and Try again loads it', async () => {
  vi.mocked(getUser).mockRejectedValueOnce(new Error('x'))
  open('u2', false)
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Builds routers')).toBeInTheDocument()
})

test('initials are the first letter or digit, never an emoji', () => {
  const { container } = render(
    <>
      <Avatar name="🚀 rocket" size={40} />
      <Avatar name="  Ævar" size={40} />
      <Avatar name="😀" size={40} />
    </>,
  )
  expect([...container.querySelectorAll('.avatar')].map((e) => e.textContent)).toEqual(['R', 'Æ', '?'])
})
