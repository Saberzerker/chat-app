import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { MessageList } from './MessageList'
import { range } from './testData'

// jsdom has no layout: give the scroll box a height we control, and catch the "top row came into view" observer.
let height = 0
let observed: ((e: { isIntersecting: boolean }[]) => void) | null = null
beforeEach(() => {
  height = 5000
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof observed) { observed = cb } observe() {} disconnect() {} })
  HTMLElement.prototype.scrollTo = function (o?: ScrollToOptions | number) { this.scrollTop = typeof o === 'object' ? (o.top ?? 0) : 0 }
})
afterEach(() => vi.restoreAllMocks())

const props = { pending: [], hasMore: true, older: 'idle' as const, meId: 'me', name: 'Bob', group: false, members: [], cursors: [], typers: [] as string[], onSeen: () => {}, onOlder: () => {}, onRetryOlder: () => {}, onRetryUnsent: () => {}, onDeleteUnsent: () => {}, onTrim: () => {} }
const box = () => screen.getByRole('region', { name: 'Messages' })

test('opens at the newest message', () => {
  render(<MessageList {...props} messages={range(51, 100)} />)
  expect(box().scrollTop).toBe(5000)
})

test('older messages added above leave the reader looking at the same message', () => {
  let beforeApply = () => {}
  const view = render(<MessageList {...props} messages={range(51, 100)} onOlder={(b) => (beforeApply = b)} />)
  box().scrollTop = 40 // the reader is near the top
  act(() => observed!([{ isIntersecting: true }])) // the top row came into reach: it asks for the older page
  height = 5000 // ...the page arrives: the list notes where it is, then grows by 2500px above
  act(() => beforeApply())
  height = 7500
  view.rerender(<MessageList {...props} messages={range(1, 100)} onOlder={(b) => (beforeApply = b)} />)
  expect(box().scrollTop).toBe(2540)
})

test('a new message follows the reader at the bottom, but not one who scrolled up: they get a Latest button', () => {
  const view = render(<MessageList {...props} messages={range(51, 100)} />)
  height = 5200
  view.rerender(<MessageList {...props} messages={range(51, 101)} />)
  expect(box().scrollTop).toBe(5200) // was at the bottom: followed
  expect(screen.queryByRole('button', { name: /Latest/ })).toBeNull()

  box().scrollTop = 1000
  act(() => void box().dispatchEvent(new Event('scroll', { bubbles: true })))
  height = 5400
  view.rerender(<MessageList {...props} messages={range(51, 102)} />)
  expect(box().scrollTop).toBe(1000) // reading: not moved
  expect(screen.getByRole('button', { name: /Latest/ })).toHaveTextContent('1')
})

test('a failed message shows Not sent with Retry and Delete, each by name, and they report which message', async () => {
  const retry = vi.fn()
  const del = vi.fn()
  const failed = [{ clientId: 'c1', content: 'Pushed a fix', at: Date.now(), failed: true }]
  render(<MessageList {...props} hasMore={false} messages={range(1, 3)} pending={failed} onRetryUnsent={retry} onDeleteUnsent={del} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Not sent')
  await userEvent.click(screen.getByRole('button', { name: /Retry sending: Pushed a fix/ }))
  await userEvent.click(screen.getByRole('button', { name: /Delete unsent message: Pushed a fix/ }))
  expect(retry).toHaveBeenCalledWith('c1')
  expect(del).toHaveBeenCalledWith('c1')
})

test('the time of my last message carries a tick that follows the other person\'s cursors', () => {
  const mine = { ...range(1, 1)[0], sender_id: 'me' }
  const view = render(<MessageList {...props} hasMore={false} messages={[mine]} cursors={[{ delivered: 0, read: 0, joinedAt: 0 }]} />)
  expect(screen.getByRole('img', { name: 'Sent' })).toBeInTheDocument()
  view.rerender(<MessageList {...props} hasMore={false} messages={[mine]} cursors={[{ delivered: 1, read: 0, joinedAt: 0 }]} />)
  expect(screen.getByRole('img', { name: 'Delivered' })).toBeInTheDocument()
  view.rerender(<MessageList {...props} hasMore={false} messages={[mine]} cursors={[{ delivered: 1, read: 1, joinedAt: 0 }]} />)
  expect(screen.getByRole('img', { name: 'Read' })).toBeInTheDocument()
})

test('says who is typing, and tells the server the newest message was seen', () => {
  const seen = vi.fn()
  render(<MessageList {...props} hasMore={false} messages={range(1, 3)} typers={['x']} onSeen={seen} />)
  expect(screen.getByText('Bob is typing…')).toBeInTheDocument()
  expect(seen).toHaveBeenCalledWith(3)
})
