import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { searchChat } from '../api/api'
import { AppCtx } from '../app/context'
import { item, msg } from '../chats/testData'
import type { Me } from '../session/session'
import { usePalette } from './Palette'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), searchChat: vi.fn() }))

function Host() {
  return <>{usePalette()}</>
}

test('Ctrl+K opens the palette; typing filters chats and finds messages; Enter opens the chosen chat', async () => {
  vi.mocked(searchChat).mockImplementation(async (id) => ({ results: id === 'Bob' ? [msg(7, { content: 'ship the router', sender_id: 'me' })] : [], total_count: 1, has_more: false }))
  render(
    <AppCtx.Provider value={{ me: { id: 'me' } as Me, chats: [item('Alice'), item('Bob')], reloadChats() {}, markRead() {}, dropChat() {}, setMe() {} }}>
      <Host />
    </AppCtx.Provider>,
  )
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  const box = await screen.findByRole('combobox')
  fireEvent.change(box, { target: { value: 'ali' } })
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringContaining('Alice')])

  fireEvent.change(box, { target: { value: 'router' } })
  expect(await screen.findByText('router')).toBeInTheDocument() // the message hit, with the word marked
  expect(searchChat).toHaveBeenCalledWith('Bob', 'router')
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(location.pathname).toBe('/chats/Bob')
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
})
