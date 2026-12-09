import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { App } from './App'
import { t } from './lang/i18n'

// The legal page renders before the session. Going Back must not change App's hook count (that crashed the app before).
test('Terms, then Back to the app, renders without a hook error', async () => {
  history.replaceState(null, '', '/terms')
  act(() => void dispatchEvent(new PopStateEvent('popstate'))) // the route was read when the module loaded
  render(<App />)
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('link', { name: t('legalBack') }))
  expect(location.pathname).toBe('/')
  expect(screen.queryByRole('link', { name: t('legalBack') })).toBeNull()
})
