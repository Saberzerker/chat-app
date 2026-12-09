import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { patchMe } from '../api/api'
import { Setup } from './Setup'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), patchMe: vi.fn() }))

const me = { id: 'u1', username: 'newbie', display_name: 'New Person', github_username: null, bio: null, status: null, app_language: 'en', demo: false }
const onSaved = vi.fn()
const open = () => render(<Setup me={me} step="profile" onSaved={onSaved} onFinish={() => {}} />)

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  onSaved.mockReset()
  vi.mocked(patchMe).mockReset().mockResolvedValue(me)
})

test('a theme picked in setup is shown at once and kept for the next visit', async () => {
  open()
  await userEvent.click(screen.getByRole('button', { name: 'Ember' }))
  expect(document.documentElement.dataset.theme).toBe('ember')
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(localStorage.getItem('chat.theme')).toBe('ember')
})

test('skipping everything keeps the default theme and sends an empty bio and status', async () => {
  open()
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(patchMe).toHaveBeenCalledWith({ display_name: 'New Person', bio: '', status: '', app_language: 'en' }))
  expect(localStorage.getItem('chat.theme')).toBeNull()
  expect(screen.getByRole('button', { name: 'Graphite' })).toHaveAttribute('aria-pressed', 'true')
})
