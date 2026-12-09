import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { getGithubProfile, getUser, startDirect } from '../api/api'
import { AppCtx } from '../app/context'
import { Avatar } from '../shared/Avatar'
import { ProfileCard } from './ProfileCard'
import { ProfileMenu } from '../app/ProfileMenu'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getUser: vi.fn(), startDirect: vi.fn(), getGithubProfile: vi.fn() }))

const me = { id: 'me', username: 'me', display_name: 'Me', github_username: null, bio: null, app_language: 'en', demo: false }
const card = { id: 'u2', username: 'priya', display_name: 'Priya Raman', avatar_path: null, github_username: null, bio: 'Builds routers', status: 'Fixing the bug' }
const reloadChats = vi.fn()
const open = (id: string, wide: boolean) => {
  vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }))
  render(
    <AppCtx.Provider value={{ me, chats: [], reloadChats, markRead: () => {}, dropChat: () => {}, setMe: () => {} }}>
      <ProfileCard id={id} />
    </AppCtx.Provider>,
  )
}

beforeEach(() => {
  vi.mocked(getUser).mockReset().mockResolvedValue(card)
  vi.mocked(startDirect).mockReset().mockResolvedValue({ id: 'c9', type: 'direct', members: [], name: null })
  vi.mocked(getGithubProfile).mockReset()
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

test('your own card has Edit profile instead of Message, which opens Settings > Profile, and shows your GitHub section', async () => {
  vi.mocked(getUser).mockResolvedValue({ ...card, id: 'me', github_username: 'me-gh' })
  vi.mocked(getGithubProfile).mockReturnValue(new Promise(() => {}))
  open('me', false)
  await screen.findByText('Builds routers')
  expect(screen.queryByRole('button', { name: 'Message' })).toBeNull()
  expect(getGithubProfile).toHaveBeenCalledWith('me', expect.anything())
  const edit = screen.getByRole('button', { name: 'Edit profile' })
  expect(document.activeElement).toBe(edit)
  await userEvent.click(edit)
  expect(history.state?.modal).toEqual({ kind: 'settings', section: 'profile' })
})

test('the profile menu has View profile, which opens your own card', async () => {
  render(<ProfileMenu me={me as never} placement="down" className="avatar-btn" />)
  await userEvent.click(screen.getByRole('button', { name: 'Your profile and settings' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'View profile' }))
  expect(history.state?.modal).toEqual({ kind: 'profile', id: 'me' })
})

test('a failed load says so and Try again loads it', async () => {
  vi.mocked(getUser).mockRejectedValueOnce(new Error('x'))
  open('u2', false)
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Builds routers')).toBeInTheDocument()
})

test('the GitHub section is asked for only when the person has a GitHub login', async () => {
  open('u2', false)
  await screen.findByText('Builds routers')
  expect(getGithubProfile).not.toHaveBeenCalled()
  expect(screen.queryByText('On GitHub')).toBeNull()
})

test.each([true, false])('a GitHub user gets the GitHub section (wide: %s)', async (wide) => {
  vi.mocked(getUser).mockResolvedValue({ ...card, github_username: 'priya' })
  vi.mocked(getGithubProfile).mockResolvedValue({ data: { login: 'priya', html_url: 'https://github.com/priya', created_at: '2019-03-04T10:00:00Z', followers: 1, public_repos: 2, contributions_total: 0, days: [], languages: [] }, fetched_at: '', age_seconds: 0, stale: false })
  open('u2', wide)
  expect(await screen.findByRole('link', { name: /Follow on GitHub/ })).toHaveAttribute('href', 'https://github.com/priya')
  expect(getGithubProfile).toHaveBeenCalledWith('u2', expect.anything())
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
