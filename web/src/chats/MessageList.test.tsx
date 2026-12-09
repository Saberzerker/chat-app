import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { MessageList } from './MessageList'
import { msg, range } from './testData'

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

const props = { pending: [], hasMore: true, older: 'idle' as const, meId: 'me', name: 'Bob', group: false, members: [], onOlder: () => {}, onRetryOlder: () => {}, onRetryUnsent: () => {}, onDeleteUnsent: () => {}, onTrim: () => {} }
const box = () => screen.getByRole('region', { name: 'Messages' })

test('opens at the newest message', () => {
  render(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} messages={range(51, 100)} />)
  expect(box().scrollTop).toBe(5000)
})

test('a file going up is a bubble with its progress; cancel works; the saved message takes its place without a copy', async () => {
  const cancel = vi.fn()
  const up = { id: 'u1', name: 'a.pdf', size: 1000, loaded: 500, at: Date.now() }
  const view = render(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} hasMore={false} messages={range(1, 3)} uploads={[up]} onCancelUpload={cancel} />)
  expect(screen.getByRole('progressbar', { name: /a\.pdf/ })).toHaveAttribute('aria-valuenow', '50')
  expect(screen.queryByText('Sending…')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /a\.pdf/ }))
  expect(cancel).toHaveBeenCalledWith('u1')
  const saved = msg(4, { kind: 'media', content: '', sender_id: 'me', client_id: 'u1', attachments: [{ id: 'd1', kind: 'document', file_name: 'a.pdf', mime_type: 'x', size_bytes: 1000, width: null, height: null, duration_ms: null, has_thumbnail: false }] })
  view.rerender(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} hasMore={false} messages={[...range(1, 3), saved]} uploads={[up]} onCancelUpload={cancel} />)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.getAllByText('a.pdf')).toHaveLength(1)
})

test('a failed upload is an unsent bubble with Retry and Delete; retry after it was saved shows one message', async () => {
  const retry = vi.fn()
  const del = vi.fn()
  const up = { id: 'u1', name: 'a.pdf', size: 1000, loaded: 300, at: Date.now(), failed: true }
  const list = (messages: ReturnType<typeof range>, uploads = [up]) => <MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} hasMore={false} messages={messages} uploads={uploads} onCancelUpload={del} onRetryUpload={retry} />
  const view = render(list(range(1, 3)))
  expect(screen.getByText('Not sent')).toBeInTheDocument()
  expect(screen.queryByRole('progressbar')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /Retry sending: a\.pdf/ }))
  expect(retry).toHaveBeenCalledWith('u1')
  await userEvent.click(screen.getByRole('button', { name: /Delete unsent message: a\.pdf/ }))
  expect(del).toHaveBeenCalledWith('u1')
  // the first send had reached the server after all: its message arrives and the failed bubble goes
  view.rerender(list([...range(1, 3), msg(4, { kind: 'media', content: '', sender_id: 'me', client_id: 'u1' })]))
  expect(screen.queryByText('Not sent')).toBeNull()
})

test('older messages added above leave the reader looking at the same message', () => {
  let beforeApply = () => {}
  const view = render(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} messages={range(51, 100)} onOlder={(b) => (beforeApply = b)} />)
  box().scrollTop = 40 // the reader is near the top
  act(() => observed!([{ isIntersecting: true }])) // the top row came into reach: it asks for the older page
  height = 5000 // ...the page arrives: the list notes where it is, then grows by 2500px above
  act(() => beforeApply())
  height = 7500
  view.rerender(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} messages={range(1, 100)} onOlder={(b) => (beforeApply = b)} />)
  expect(box().scrollTop).toBe(2540)
})

test('a new message follows the reader at the bottom, but not one who scrolled up: they get a Latest button', () => {
  const view = render(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} messages={range(51, 100)} />)
  height = 5200
  view.rerender(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} messages={range(51, 101)} />)
  expect(box().scrollTop).toBe(5200) // was at the bottom: followed
  expect(screen.queryByRole('button', { name: /Latest/ })).toBeNull()

  box().scrollTop = 1000
  act(() => void box().dispatchEvent(new Event('scroll', { bubbles: true })))
  height = 5400
  view.rerender(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} messages={range(51, 102)} />)
  expect(box().scrollTop).toBe(1000) // reading: not moved
  expect(screen.getByRole('button', { name: /Latest/ })).toHaveTextContent('1')
})

test('a failed message shows Not sent with Retry and Delete, each by name, and they report which message', async () => {
  const retry = vi.fn()
  const del = vi.fn()
  const failed = [{ clientId: 'c1', content: 'Pushed a fix', at: Date.now(), failed: true }]
  render(<MessageList actions={{ reply() {}, thread() {}, forward() {} }} onView={() => {}} {...props} hasMore={false} messages={range(1, 3)} pending={failed} onRetryUnsent={retry} onDeleteUnsent={del} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Not sent')
  await userEvent.click(screen.getByRole('button', { name: /Retry sending: Pushed a fix/ }))
  await userEvent.click(screen.getByRole('button', { name: /Delete unsent message: Pushed a fix/ }))
  expect(retry).toHaveBeenCalledWith('c1')
  expect(del).toHaveBeenCalledWith('c1')
})

test('an image of a message opens the viewer, a document is a labelled card', async () => {
  const file = (id: string, kind: 'image' | 'document', file_name: string) => ({ id, kind, file_name, mime_type: 'x', size_bytes: 3 * 1024 * 1024, width: null, height: null, duration_ms: null, has_thumbnail: false })
  const onView = vi.fn()
  render(<MessageList {...props} actions={{ reply() {}, thread() {}, forward() {} }} onView={onView} messages={[msg(1, { kind: 'media', content: '', attachments: [file('i1', 'image', 'shot.png'), file('d1', 'document', 'bench.pdf')] })]} />)
  await userEvent.click(screen.getByRole('button', { name: 'Open shot.png' }))
  expect(onView).toHaveBeenCalledWith('i1')
  expect(screen.getByRole('button', { name: 'bench.pdf, 3.0 MB' })).toBeInTheDocument()
})
