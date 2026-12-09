import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { AppCtx } from '../app/context'
import { navigate } from '../app/route'
import { item } from '../chats/testData'
import { RoomsPane } from './RoomsPane'

test('the Repo rooms page lists only repo rooms, each linking to /rooms/{id}', () => {
  navigate('/rooms/r1')
  const chats = [item('bob'), item('r1', { type: 'repo', name: 'acme/router', other_user: null })]
  render(<AppCtx.Provider value={{ me: { id: 'me' }, chats, reloadChats: () => {}, markRead: () => {} } as never}><RoomsPane wide /></AppCtx.Provider>)
  const rows = screen.getAllByRole('link')
  expect(rows).toHaveLength(1)
  expect(rows[0]).toHaveAttribute('href', '/rooms/r1')
  expect(rows[0]).toHaveAttribute('aria-current', 'page')
  expect(rows[0]).toHaveTextContent('acme/router')
})
