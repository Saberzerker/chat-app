import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError } from '../api/api'
import { AppCtx } from '../app/context'
import { getRoute } from '../app/route'
import { InviteLink } from './InviteLink'
import { NewRepoRoom } from './NewRepoRoom'
import { OpenInvite } from './OpenInvite'
import * as api from './api'

vi.mock('./api')
const reloadChats = vi.fn()
const ctx = { me: { id: 'me' }, chats: [], reloadChats, markRead: () => {} } as never
const meta = { full_name: 'acme/router', description: 'A small, typed router.', html_url: 'https://github.com/acme/router', default_branch: 'main', stars: 4100, forks: 312, language: 'TypeScript', license: null, topics: [], archived: false, pushed_at: null }
const found = { data: { kind: 'repo', number: null, repo: meta }, fetched_at: '', age_seconds: 0, stale: false }
const wait = { timeout: 3000 }
const id = '0b8f6c1e-4a52-4d0e-9c1b-7a6f3e2d1c0a'

beforeEach(() => {
  vi.resetAllMocks()
  history.replaceState(null, '', '/')
})
const open = () => render(<AppCtx.Provider value={ctx}><NewRepoRoom /></AppCtx.Provider>)

test('a pasted public repo shows its card, and Create room makes the room and shows its invite link', async () => {
  vi.mocked(api.previewRepo).mockResolvedValue(found)
  vi.mocked(api.createRepoRoom).mockResolvedValue({ id, type: 'repo', members: [], name: null })
  const user = userEvent.setup()
  open()
  await user.type(screen.getByLabelText('Repo link'), 'github.com/acme/router')
  expect(await screen.findByText('Public repo found', {}, wait)).toBeInTheDocument()
  expect(screen.getByText('Public repo · TypeScript')).toBeInTheDocument()
  expect(screen.getByText('4.1K stars')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Create room' }))
  expect(api.createRepoRoom).toHaveBeenCalledWith('github.com/acme/router')
  expect(reloadChats).toHaveBeenCalled()
  expect(getRoute().modal).toEqual({ kind: 'invite-link', id, name: 'acme/router' })
})

test('Create room does nothing until the repo is found', async () => {
  const user = userEvent.setup()
  open()
  await user.click(screen.getByRole('button', { name: 'Create room' }))
  expect(api.createRepoRoom).not.toHaveBeenCalled()
})

test('a private or missing repo shows the not-found screen, and Edit the link goes back to the box', async () => {
  vi.mocked(api.previewRepo).mockRejectedValue(new ApiError(404))
  const user = userEvent.setup()
  open()
  await user.type(screen.getByLabelText('Repo link'), 'github.com/acme/secret')
  expect(await screen.findByText('We can’t open that repo', {}, wait)).toBeInTheDocument()
  expect(screen.getByText(/private, renamed or deleted/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Edit the link' }))
  expect(screen.getByLabelText('Repo link')).toHaveFocus()
  expect(screen.getByLabelText('Repo link')).toHaveValue('github.com/acme/secret')
})

test('too many rooms is said plainly, and the dialog stays', async () => {
  vi.mocked(api.previewRepo).mockResolvedValue(found)
  vi.mocked(api.createRepoRoom).mockRejectedValue(new ApiError(429))
  const user = userEvent.setup()
  open()
  await user.type(screen.getByLabelText('Repo link'), 'github.com/acme/router')
  await screen.findByText('Public repo found', {}, wait)
  await user.click(screen.getByRole('button', { name: 'Create room' }))
  expect(await screen.findByText(/lot of repo rooms/)).toBeInTheDocument()
})

test('the invite link is copied; it has no expiry and no Replace link', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  const user = userEvent.setup() // sets up its own clipboard: replace it after
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  render(<InviteLink id={id} name="acme/router" />)
  expect(screen.getByText('acme/router room is ready')).toBeInTheDocument()
  expect(screen.queryByText(/expire/i)).toBeNull()
  expect(screen.queryByRole('button', { name: /replace/i })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Copy link' }))
  expect(writeText).toHaveBeenCalledWith(`${location.origin}/chats/${id}`)
  expect((await screen.findAllByText('Link copied')).length).toBeGreaterThan(0)
})

test('Done opens the room', async () => {
  const user = userEvent.setup()
  render(<InviteLink id={id} name="acme/router" />)
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(location.pathname).toBe(`/chats/${id}`)
})

test('Open an invite link: a link to a chat opens it, anything else is refused', async () => {
  const user = userEvent.setup()
  render(<OpenInvite />)
  await user.type(screen.getByLabelText('Invite link'), 'nonsense')
  await user.click(screen.getByRole('button', { name: 'Open' }))
  expect(screen.getByText(/doesn’t look like an invite link/)).toBeInTheDocument()
  expect(location.pathname).toBe('/')
  await user.clear(screen.getByLabelText('Invite link'))
  await user.type(screen.getByLabelText('Invite link'), `https://chat.example/chats/${id}`)
  await user.click(screen.getByRole('button', { name: 'Open' }))
  expect(location.pathname).toBe(`/chats/${id}`)
})
