import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { en, setLanguage } from '../lang/i18n'
import { AuthFlow } from './AuthFlow'

const assign = vi.fn()
beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('location', { ...window.location, assign, pathname: '/chat/5', search: '?x=1' })
  await setLanguage('en')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  assign.mockClear()
})

test('first visit: language step, then sign in; the choice is remembered', async () => {
  render(<AuthFlow failed={null} />)
  expect(screen.getByRole('heading', { name: en.languageTitle })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /English/ })).toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: /العربية/ }))
  await waitFor(() => expect(document.documentElement.lang).toBe('ar')) // the Arabic file loads asynchronously
  await userEvent.click(screen.getByRole('button'))
  expect(localStorage.getItem('chat.language')).toBe('ar')
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
})

test('sign-in and session expired can reopen the language step; focus goes to its heading and back to the control', async () => {
  localStorage.setItem('chat.language', 'en')
  localStorage.setItem('chat.account', JSON.stringify({ username: 'makarand-g', provider: 'github' }))
  render(<AuthFlow failed={null} />)
  await userEvent.click(screen.getByRole('button', { name: 'Language: English · Change' }))
  expect(screen.getByRole('heading', { name: en.languageTitle })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: en.continue }))
  expect(screen.getByRole('button', { name: 'Language: English · Change' })).toHaveFocus()

  await userEvent.click(screen.getByRole('button', { name: en.useAnother }))
  screen.getByRole('button', { name: 'Language: English · Change' }).focus()
  await userEvent.keyboard('{Enter}')
  await userEvent.click(screen.getByRole('radio', { name: /العربية/ }))
  await waitFor(() => expect(document.documentElement.lang).toBe('ar'))
  await userEvent.keyboard('{Tab}{Enter}') // radio group, then Continue
  expect(localStorage.getItem('chat.language')).toBe('ar')
  expect(screen.getByRole('button', { name: /العربية/ })).toHaveFocus()
})

test('GitHub: full-page visit with return_to, waiting state, Cancel and the Back button both make sign-in usable again', async () => {
  localStorage.setItem('chat.language', 'en')
  render(<AuthFlow failed={null} />)
  await userEvent.click(screen.getByRole('button', { name: en.withGithub }))
  expect(assign).toHaveBeenCalledWith('/api/v1/auth/login/github?return_to=%2Fchat%2F5%3Fx%3D1')
  expect(sessionStorage.getItem('chat.pending-login')).toBe('github')
  expect(screen.getByRole('button', { name: /Waiting for GitHub/ })).toBeDisabled()
  expect(screen.getByRole('button', { name: en.withGoogle })).toBeDisabled()

  vi.spyOn(window, 'stop').mockImplementation(() => {})
  await userEvent.click(screen.getByRole('button', { name: en.cancel }))
  expect(screen.getByRole('button', { name: en.withGithub })).toBeEnabled()
  expect(screen.getByRole('button', { name: en.withGithub })).toHaveFocus()

  await userEvent.click(screen.getByRole('button', { name: en.withGoogle }))
  expect(screen.getByRole('button', { name: /Waiting for Google/ })).toBeDisabled()
  act(() => {
    const e = new Event('pageshow') as Event & { persisted: boolean }
    e.persisted = true // the browser brought the page back from its cache
    window.dispatchEvent(e)
  })
  expect(screen.getByRole('button', { name: en.withGoogle })).toBeEnabled()
})

test('a failed login says which provider, and names the right button', () => {
  localStorage.setItem('chat.language', 'en')
  render(<AuthFlow failed={{ provider: 'github' }} />)
  expect(screen.getByRole('alert')).toHaveTextContent('GitHub sign-in didn’t finish')
  expect(screen.getByRole('button', { name: 'Try GitHub again' })).toBeInTheDocument()
})

test('a failed login with no remembered provider is generic', () => {
  localStorage.setItem('chat.language', 'en')
  render(<AuthFlow failed={{ provider: null }} />)
  expect(screen.getByRole('alert')).toHaveTextContent(en.failedTitleAny)
})

test('someone remembered sees "session expired"; Use another account forgets them', async () => {
  localStorage.setItem('chat.language', 'en')
  localStorage.setItem('chat.account', JSON.stringify({ username: 'makarand-g', provider: 'github' }))
  render(<AuthFlow failed={null} />)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome back, makarand-g')
  expect(screen.getByRole('button', { name: /Continue as makarand-g/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: en.useAnother }))
  expect(localStorage.getItem('chat.account')).toBeNull()
  expect(screen.getByRole('button', { name: en.withGithub })).toBeInTheDocument()
})

test('demo login: busy, then a failure that can be retried, then a wait that counts down', async () => {
  localStorage.setItem('chat.language', 'en')
  const answers = [
    () => new Response(null, { status: 500 }),
    () => new Response(null, { status: 503, headers: { 'Retry-After': '3' } }),
  ]
  vi.stubGlobal('fetch', vi.fn(async () => answers.shift()!()))
  render(<AuthFlow failed={null} />)
  await userEvent.click(screen.getByRole('button', { name: 'Try as Alice' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(en.demoFailed)
  expect(screen.getByRole('button', { name: 'Try as Alice' })).toBeEnabled()

  await userEvent.click(screen.getByRole('button', { name: 'Try as Bob' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(en.demoBusy)
  expect(screen.getByText(/try again in 3 seconds/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try as Alice' })).toBeDisabled()
})
