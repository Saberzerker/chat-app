import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TranslateNote } from './TranslateNote'
import { resetTranslations, translateMessage, useTranslation } from './translate'

const calls: { url: string; resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = []
vi.mock('../api/api', async (orig) => ({
  ...(await orig<typeof import('../api/api')>()),
  call: (url: string) => new Promise((resolve, reject) => calls.push({ url, resolve, reject })),
}))

function Shown({ id }: { id: string }) {
  const tr = useTranslation(id)
  return tr ? <TranslateNote id={id} tr={tr} /> : null
}

afterEach(() => {
  resetTranslations()
  calls.length = 0
})

describe('translateMessage', () => {
  it('shows the spinner, then the toggle; asks at most 3 at once and never twice for the same message', async () => {
    render(<Shown id="m1" />)
    act(() => ['m1', 'm2', 'm3', 'm4'].forEach((id) => translateMessage('c1', id, 'hi', true)))
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/conversations/c1/messages/m1/translate', '/api/v1/conversations/c1/messages/m2/translate', '/api/v1/conversations/c1/messages/m3/translate'])
    expect(screen.getByRole('status').textContent).toBe('Translating to Hindi…')
    await act(async () => calls[0].resolve({ message_id: 'm1', target: 'hi', text: 'नमस्ते' }))
    expect(calls).toHaveLength(4) // the fourth starts once one finished
    expect(screen.getByText('Show original')).toBeTruthy()
    act(() => translateMessage('c1', 'm1', 'hi')) // cached: no new request
    expect(calls).toHaveLength(4)
  })

  it('says it could not translate when the server refuses', async () => {
    render(<Shown id="m9" />)
    act(() => translateMessage('c1', 'm9', 'en'))
    await act(async () => calls[0].reject(new Error('503')))
    expect(screen.getByText('Couldn’t translate')).toBeTruthy()
  })
})
