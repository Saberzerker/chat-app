import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, searchChat } from '../api/api'
import { Composer } from './Composer'
import { remember } from './people'
import { SearchPanel } from './SearchPanel'
import { msg } from './testData'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), searchChat: vi.fn() }))
const search = vi.mocked(searchChat)
const hit = (seq: number, content: string, over = {}) => msg(seq, { content, ...over })
const open = (over: object = {}) => {
  const onJump = vi.fn()
  render(<SearchPanel chatId="c1" meId="me" wide onJump={onJump} onClose={() => {}} {...over} />)
  return onJump
}
const type = (v: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value: v } })

beforeEach(() => {
  remember([{ id: 'bob', display_name: 'Bob' }])
  search.mockReset()
})

test('typing searches after a short pause, shows the count, and marks the matched words (prefix)', async () => {
  search.mockResolvedValue({ results: [hit(1, 'Did you test the router branch?'), hit(2, 'Pushed the router change', { sender_id: 'me' })], total_count: 2, has_more: false })
  open()
  expect(screen.getByText('Type to search this chat.')).toBeInTheDocument()
  type('rout')
  expect(search).not.toHaveBeenCalled() // not on every key
  expect(await screen.findByText('2 results')).toBeInTheDocument()
  expect(search).toHaveBeenCalledWith('c1', 'rout')
  expect([...document.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['rout', 'rout'])
  expect(screen.getByText('You')).toBeInTheDocument()
})

test('a result that is a reply shows its parent', async () => {
  const quote = { id: 'p', sender_id: 'bob', kind: 'text', content: 'the original', deleted: false, attachment: null }
  search.mockResolvedValue({ results: [hit(3, 'agreed', { reply_to: quote })], total_count: 1, has_more: false })
  open()
  type('agr')
  expect(await screen.findByText('In reply to Bob: the original')).toBeInTheDocument()
  expect(screen.getByText('1 result')).toBeInTheDocument()
})

test('clicking a result hands that message over', async () => {
  const m = hit(4, 'find me')
  search.mockResolvedValue({ results: [m], total_count: 1, has_more: false })
  const onJump = open()
  type('find')
  await userEvent.click(await screen.findByRole('button', { name: /find me/ }))
  expect(onJump).toHaveBeenCalledWith(m)
})

test('no match, the 1000 cap and more results by offset', async () => {
  search.mockResolvedValueOnce({ results: [], total_count: 0, has_more: false })
  open()
  type('zzz')
  expect(await screen.findByText('No messages match.')).toBeInTheDocument()
  search.mockResolvedValueOnce({ results: [hit(1, 'a one'), hit(2, 'a two')], total_count: 1000, has_more: true })
  type('a')
  expect(await screen.findByText(/More than 1,000 results/)).toBeInTheDocument()
  search.mockResolvedValueOnce({ results: [hit(3, 'a three')], total_count: 1000, has_more: false })
  await userEvent.click(screen.getByRole('button', { name: 'Show more results' }))
  expect(await screen.findByRole('button', { name: /a three/ })).toBeInTheDocument()
  expect(search).toHaveBeenLastCalledWith('c1', 'a', 2) // offset = results held
  expect(screen.queryByRole('button', { name: 'Show more results' })).toBeNull()
})

test.each([
  [504, 'Search is busy or took too long. Try again.', true],
  [500, 'Search is unavailable right now.', true],
  [404, 'You can’t search this chat.', false],
])('a %i answer says so', async (status, text, retry) => {
  search.mockRejectedValue(new ApiError(status))
  open()
  type('x')
  expect(await screen.findByText(text)).toBeInTheDocument()
  expect(!!screen.queryByRole('button', { name: 'Try again' })).toBe(retry)
})

test('only one search at a time: words typed while one runs are searched when it answers, and only the newest', async () => {
  let release: (v: Awaited<ReturnType<typeof searchChat>>) => void = () => {}
  search.mockImplementationOnce(() => new Promise((r) => (release = r)))
  open()
  type('ro')
  await waitFor(() => expect(search).toHaveBeenCalledTimes(1))
  search.mockResolvedValue({ results: [hit(9, 'router')], total_count: 1, has_more: false })
  type('rou')
  type('rout')
  await new Promise((r) => setTimeout(r, 400))
  expect(search).toHaveBeenCalledTimes(1) // still waiting for the first
  await act(async () => release({ results: [hit(8, 'old answer')], total_count: 1, has_more: false }))
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2))
  expect(search).toHaveBeenLastCalledWith('c1', 'rout')
  expect(await screen.findByText('1 result')).toBeInTheDocument()
  expect(screen.queryByText('old answer')).toBeNull()
})

function Box({ onSend = () => true }: { onSend?: (t: string) => boolean }) {
  const [v, setV] = useState('')
  return <Composer placeholder="x" value={v} onChange={setV} onSend={onSend} disabled={false} boxRef={{ current: null }} mentions={[{ id: 'u1', username: 'boblind', display_name: 'Bob' }, { id: 'u2', username: 'samokafor', display_name: 'Sam' }]} />
}
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })

test('@ lists the people of the chat; arrows and Enter insert the username', async () => {
  const onSend = vi.fn(() => true)
  render(<Box onSend={onSend} />)
  await userEvent.type(field(), 'Thanks @')
  expect(screen.getAllByRole('option')).toHaveLength(2)
  await userEvent.type(field(), 's')
  expect(screen.getAllByRole('option')).toHaveLength(1)
  await userEvent.keyboard('{Enter}')
  expect(field()).toHaveValue('Thanks @samokafor ')
  expect(onSend).not.toHaveBeenCalled() // Enter picked a person, it did not send
  expect(screen.queryByRole('listbox')).toBeNull()
})

test('ArrowDown moves to the next person; a tap inserts; Esc closes without inserting', async () => {
  render(<Box />)
  await userEvent.type(field(), '@')
  await userEvent.keyboard('{ArrowDown}')
  expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(field()).toHaveValue('@')
  await userEvent.clear(field())
  await userEvent.type(field(), 'hi @bo')
  await userEvent.click(screen.getByRole('option', { name: /Bob/ }))
  expect(field()).toHaveValue('hi @boblind ')
})

test('an @ inside a word (an address) suggests nobody, and Enter sends as before', async () => {
  const onSend = vi.fn(() => true)
  render(<Box onSend={onSend} />)
  await userEvent.type(field(), 'mail a@b')
  expect(screen.queryByRole('listbox')).toBeNull()
  await userEvent.keyboard('{Enter}')
  expect(onSend).toHaveBeenCalledWith('mail a@b')
})
