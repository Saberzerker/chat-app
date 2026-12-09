import { act, fireEvent, render, screen } from '@testing-library/react'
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

const props = { pending: [], hasMore: true, older: 'idle' as const, meId: 'me', name: 'Bob', group: false, members: [], cursors: [], typers: [] as string[], onSeen: () => {}, onOlder: () => {}, onRetryOlder: () => {}, onRetryUnsent: () => {}, onDeleteUnsent: () => {}, onTrim: () => {}, onEdit: () => {}, onDeleteMessage: () => {}, onView: () => {}, actions: { reply() {}, thread() {}, forward() {} } }
const box = () => screen.getByRole('region', { name: 'Messages' })

test('opens at the newest message', () => {
  render(<MessageList {...props} messages={range(51, 100)} />)
  expect(box().scrollTop).toBe(5000)
})

test('a file going up is a bubble with its progress; cancel works; the saved message takes its place without a copy', async () => {
  const cancel = vi.fn()
  const up = { id: 'u1', name: 'a.pdf', size: 1000, loaded: 500, at: Date.now() }
  const view = render(<MessageList {...props} hasMore={false} messages={range(1, 3)} uploads={[up]} onCancelUpload={cancel} />)
  expect(screen.getByRole('progressbar', { name: /a\.pdf/ })).toHaveAttribute('aria-valuenow', '50')
  expect(screen.queryByText('Sending…')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /a\.pdf/ }))
  expect(cancel).toHaveBeenCalledWith('u1')
  const saved = msg(4, { kind: 'media', content: '', sender_id: 'me', client_id: 'u1', attachments: [{ id: 'd1', kind: 'document', file_name: 'a.pdf', mime_type: 'x', size_bytes: 1000, width: null, height: null, duration_ms: null, has_thumbnail: false }] })
  view.rerender(<MessageList {...props} hasMore={false} messages={[...range(1, 3), saved]} uploads={[up]} onCancelUpload={cancel} />)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.getAllByText('a.pdf')).toHaveLength(1)
})

test('a failed upload is an unsent bubble with Retry and Delete; retry after it was saved shows one message', async () => {
  const retry = vi.fn()
  const del = vi.fn()
  const up = { id: 'u1', name: 'a.pdf', size: 1000, loaded: 300, at: Date.now(), failed: true }
  const list = (messages: ReturnType<typeof range>, uploads = [up]) => <MessageList {...props} hasMore={false} messages={messages} uploads={uploads} onCancelUpload={del} onRetryUpload={retry} />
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

test('an image of a message opens the viewer, a document is a labelled card', async () => {
  const file = (id: string, kind: 'image' | 'document', file_name: string) => ({ id, kind, file_name, mime_type: 'x', size_bytes: 3 * 1024 * 1024, width: null, height: null, duration_ms: null, has_thumbnail: false })
  const onView = vi.fn()
  render(<MessageList {...props} actions={{ reply() {}, thread() {}, forward() {} }} onView={onView} messages={[msg(1, { kind: 'media', content: '', attachments: [file('i1', 'image', 'shot.png'), file('d1', 'document', 'bench.pdf')] })]} />)
  await userEvent.click(screen.getByRole('button', { name: 'Open shot.png' }))
  expect(onView).toHaveBeenCalledWith('i1')
  expect(screen.getByRole('button', { name: 'bench.pdf, 3.0 MB' })).toBeInTheDocument()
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

// Message menu (306, 307), hover toolbar (308)
const mine = (seq: number, over = {}) => msg(seq, { sender_id: 'me', created_at: new Date(Date.now() - 10 * 60_000).toISOString(), ...over })
const items = () => screen.getAllByRole('menuitem').map((i) => i.textContent)

test('right-click on my message offers Copy, Edit with the time left, and Delete', async () => {
  render(<MessageList {...props} messages={[mine(1)]} />)
  fireEvent.contextMenu(screen.getByText('message 1'), { clientX: 50, clientY: 60 })
  expect(screen.getByRole('menu', { name: 'Message actions' })).toBeInTheDocument()
  expect(items()).toEqual(['Copy', 'Edit50 min left', 'Delete'].map((x) => expect.stringContaining(x)))
})

test('their message gets Copy only; an admin may also delete it', () => {
  const view = render(<MessageList {...props} messages={[msg(1)]} />)
  fireEvent.contextMenu(screen.getByText('message 1'))
  expect(items()).toHaveLength(1)
  view.unmount()
  render(<MessageList {...props} admin messages={[msg(1)]} />)
  fireEvent.contextMenu(screen.getByText('message 1'))
  expect(items().map((i) => i?.replace(/\W/g, ''))).toEqual(['CopyC', 'DeleteDel'])
})

test('my message older than an hour has no Edit', () => {
  render(<MessageList {...props} messages={[mine(1, { created_at: new Date(Date.now() - 61 * 60_000).toISOString() })]} />)
  fireEvent.contextMenu(screen.getByText('message 1'))
  expect(items()).toHaveLength(2)
})

test('Edit and Delete tell the chat which message', async () => {
  const onEdit = vi.fn()
  const onDeleteMessage = vi.fn()
  render(<MessageList {...props} onEdit={onEdit} onDeleteMessage={onDeleteMessage} messages={[mine(1)]} />)
  fireEvent.contextMenu(screen.getByText('message 1'))
  await userEvent.click(screen.getByRole('menuitem', { name: /Edit/ }))
  expect(onEdit).toHaveBeenCalledWith('id-1', 'message 1', expect.any(Number))
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.contextMenu(screen.getByText('message 1'))
  await userEvent.click(screen.getByRole('menuitem', { name: /Delete/ }))
  expect(onDeleteMessage).toHaveBeenCalledWith('id-1', 'message 1')
})

test('by keyboard: arrows move between messages, Enter opens the menu, letters pick, Esc closes', async () => {
  const onEdit = vi.fn()
  render(<MessageList {...props} onEdit={onEdit} messages={[mine(1), mine(2)]} />)
  const rows = screen.getAllByRole('listitem').filter((r) => r.hasAttribute('data-nav'))
  expect(rows.map((r) => r.tabIndex)).toEqual([-1, 0]) // one tab stop: the newest
  rows[1].focus()
  await userEvent.keyboard('{ArrowUp}')
  expect(rows[0]).toHaveFocus()
  expect(rows.map((r) => r.tabIndex)).toEqual([0, -1])
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('menu')).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  await userEvent.keyboard('{Enter}e')
  expect(onEdit).toHaveBeenCalledWith('id-1', 'message 1', expect.any(Number))
})

test('a long press with a finger opens the menu; a short tap or a scroll does not', () => {
  vi.useFakeTimers()
  render(<MessageList {...props} messages={[mine(1)]} />)
  const bubble = screen.getByText('message 1')
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  act(() => void vi.advanceTimersByTime(200))
  fireEvent.pointerUp(bubble, { pointerType: 'touch' })
  act(() => void vi.advanceTimersByTime(600))
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  fireEvent.pointerMove(bubble, { pointerType: 'touch', clientX: 5, clientY: 40 })
  act(() => void vi.advanceTimersByTime(600))
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  act(() => void vi.advanceTimersByTime(600))
  expect(screen.getByRole('menu')).toBeInTheDocument()
  vi.useRealTimers()
})

test('an edited message says so; messages still on their way have no menu', () => {
  render(<MessageList {...props} messages={[mine(1, { edited_at: new Date().toISOString() }), mine(2)]} pending={[{ clientId: 'p', content: 'wait', at: Date.now(), failed: false }]} />)
  expect(screen.getAllByText('edited')).toHaveLength(1)
  fireEvent.contextMenu(screen.getByText('wait'))
  expect(screen.queryByRole('menu')).toBeNull()
})

// Phone (jsdom has no matchMedia, so the phone layout is the default): the pressed message is copied above the scrim.
const lifted = () => document.querySelector<HTMLElement>('.msg-lift')

test('phone menu lifts a copy of the message above the scrim; Esc removes it and focus returns to the row', async () => {
  render(<MessageList {...props} messages={[mine(1), mine(2)]} />)
  expect(lifted()).toBeNull()
  const row = screen.getAllByRole('listitem').filter((r) => r.hasAttribute('data-nav'))[1]
  row.focus()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('menu')).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: /Copy/ })).toHaveFocus()
  const copy = lifted()!
  expect(copy).toHaveAttribute('aria-hidden', 'true')
  expect(copy).toHaveTextContent('message 2')
  expect(copy.querySelector('[tabindex],[data-id]')).toBeNull()
  expect(screen.getAllByText('message 2')).toHaveLength(2) // the copy and the real one
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(lifted()).toBeNull()
  expect(row).toHaveFocus()
})

test('the lifted copy does not animate when the person prefers reduced motion', () => {
  const media = (reduce: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') ? reduce : false, addEventListener() {}, removeEventListener() {} }))
  media(true)
  const view = render(<MessageList {...props} messages={[mine(1)]} />)
  fireEvent.contextMenu(screen.getByText('message 1'))
  expect(lifted()).toHaveClass('is-still')
  view.unmount()
  media(false)
  render(<MessageList {...props} messages={[mine(1)]} />)
  fireEvent.contextMenu(screen.getByText('message 1'))
  expect(lifted()).not.toHaveClass('is-still')
  vi.unstubAllGlobals()
})

test('the wide layout keeps the popover and lifts nothing', () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width'), addEventListener() {}, removeEventListener() {} }))
  render(<MessageList {...props} messages={[mine(1)]} />)
  fireEvent.contextMenu(screen.getByText('message 1'))
  expect(screen.getByRole('menu')).toBeInTheDocument()
  expect(lifted()).toBeNull()
  vi.unstubAllGlobals()
})

test('a finger that wobbles a few pixels still opens the long-press menu', () => {
  vi.useFakeTimers()
  render(<MessageList {...props} messages={[mine(1)]} />)
  const bubble = screen.getByText('message 1')
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  fireEvent.pointerMove(bubble, { pointerType: 'touch', clientX: 8, clientY: 9 })
  act(() => void vi.advanceTimersByTime(600))
  expect(screen.getByRole('menu')).toBeInTheDocument()
  vi.useRealTimers()
})

test('a finger that moved away does not open the menu from the native contextmenu that Android sends after it', () => {
  vi.useFakeTimers()
  render(<MessageList {...props} messages={[mine(1)]} />)
  const bubble = screen.getByText('message 1')
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  act(() => void vi.advanceTimersByTime(200))
  fireEvent.pointerMove(bubble, { pointerType: 'touch', clientX: 5, clientY: 65 })
  act(() => void vi.advanceTimersByTime(500))
  fireEvent.contextMenu(bubble, { clientX: 5, clientY: 65 })
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.pointerUp(bubble, { pointerType: 'touch' })
  vi.useRealTimers()
})

test('after a moved finger, a real long press, a right-click and the Menu key still open the menu', () => {
  vi.useFakeTimers()
  render(<MessageList {...props} messages={[mine(1)]} />)
  const bubble = screen.getByText('message 1')
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  fireEvent.pointerMove(bubble, { pointerType: 'touch', clientX: 5, clientY: 65 })
  fireEvent.pointerUp(bubble, { pointerType: 'touch' })
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  act(() => void vi.advanceTimersByTime(600))
  expect(screen.getByRole('menu')).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  fireEvent.pointerMove(bubble, { pointerType: 'touch', clientX: 5, clientY: 65 })
  fireEvent.pointerUp(bubble, { pointerType: 'touch' })
  fireEvent.pointerDown(bubble, { pointerType: 'mouse', clientX: 9, clientY: 9 })
  fireEvent.contextMenu(bubble, { clientX: 9, clientY: 9 })
  expect(screen.getByRole('menu')).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 })
  fireEvent.pointerMove(bubble, { pointerType: 'touch', clientX: 5, clientY: 65 })
  fireEvent.pointerUp(bubble, { pointerType: 'touch' })
  fireEvent.contextMenu(bubble) // the Menu key: no pointer position
  expect(screen.getByRole('menu')).toBeInTheDocument()
  vi.useRealTimers()
})
