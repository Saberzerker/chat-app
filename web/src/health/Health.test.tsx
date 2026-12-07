import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { en } from '../lang/en'
import { Health } from './Health'

const ok = () => new Response(JSON.stringify({ status: 'ok' }))

afterEach(() => vi.unstubAllGlobals())

test('shows connecting, then connected', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ok()))
  render(<Health />)
  expect(screen.getByText(en.connecting)).toBeInTheDocument()
  expect(await screen.findByText(en.connected)).toBeInTheDocument()
})

test('shows offline on error, and retry recovers', async () => {
  const f = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockResolvedValue(ok())
  vi.stubGlobal('fetch', f)
  render(<Health />)
  expect(await screen.findByText(en.offline)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(await screen.findByText(en.connected)).toBeInTheDocument()
})

test('a hanging request ends as offline', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn((_u: string, o: RequestInit) => new Promise((_, rej) => (o.signal!.aborted ? rej(new Error('abort')) : o.signal!.addEventListener('abort', () => rej(new Error('abort')))))),
  )
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort())
  render(<Health />)
  expect(await screen.findByText(en.offline)).toBeInTheDocument()
})
