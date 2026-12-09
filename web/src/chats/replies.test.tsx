import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, forwardMessage, getThread, sendMessage, type Message } from '../api/api'
import { ForwardPicker } from './ForwardPicker'
import { quoteText } from './RowParts'
import { remember } from './people'
import { item, msg } from './testData'
import { ThreadPanel } from './ThreadPanel'

const live = vi.hoisted(() => new Set<(m: Message) => void>())
vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getThread: vi.fn(), sendMessage: vi.fn(), forwardMessage: vi.fn() }))
vi.mock('./realtime', async (real) => ({ ...(await real<object>()), onMessage: (f: (m: Message) => void) => (live.add(f), () => live.delete(f)) }))

const root = msg(1, { id: 'root', content: 'who brings the cord?' })
const r1 = msg(2, { id: 'r1', content: 'I have one', thread_root_id: 'root', reply_to_id: 'root' })
const r2 = msg(3, { id: 'r2', sender_id: 'me', content: 'I have two', thread_root_id: 'root', reply_to_id: 'r1', reply_to: { id: 'r1', sender_id: 'bob', kind: 'text', content: 'I have one', deleted: false, attachment: null } })
const gone = msg(4, { id: 'r3', content: null as unknown as string, thread_root_id: 'root', reply_to_id: 'root' })
const panel = (over: object = {}) => render(<ThreadPanel chatId="c1" root="root" target="root" meId="me" wide onTarget={() => {}} onClose={() => {}} {...over} />)

beforeEach(() => {
  remember([{ id: 'bob', display_name: 'Bob' }])
  vi.mocked(getThread).mockReset().mockResolvedValue({ root, messages: [r1, r2, gone], has_more: false })
  vi.mocked(sendMessage).mockReset()
  vi.mocked(forwardMessage).mockReset()
})

test('the thread shows the first message, the number of replies, a quote on a reply to a reply, and "Message deleted" for an erased reply', async () => {
  panel()
  expect(await screen.findByText('who brings the cord?')).toBeInTheDocument()
  expect(screen.getByText('3 replies')).toBeInTheDocument()
  expect(screen.getByText('I have two')).toBeInTheDocument()
  expect(within(screen.getByRole('complementary', { name: 'Thread' })).getAllByText('I have one')).toHaveLength(2) // the reply and the quote in the one under it
  expect(screen.getByText('Message deleted')).toBeInTheDocument()
})

test('a reply goes to the chosen message, then the next one answers the first message again', async () => {
  const onTarget = vi.fn()
  vi.mocked(sendMessage).mockResolvedValue(msg(5, { id: 'r4', sender_id: 'me', content: 'thanks', thread_root_id: 'root', reply_to_id: 'r1' }))
  const { rerender } = panel({ onTarget })
  await screen.findByText('I have one', { selector: '.thread-text' })
  await userEvent.click(screen.getByRole('button', { name: 'Reply to: I have one' }))
  expect(onTarget).toHaveBeenCalledWith('r1')
  rerender(<ThreadPanel chatId="c1" root="root" target="r1" meId="me" wide onTarget={onTarget} onClose={() => {}} />)
  expect(screen.getByText('Replying to Bob')).toBeInTheDocument()
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'thanks{Enter}')
  await waitFor(() => expect(sendMessage).toHaveBeenCalledWith('c1', expect.any(String), 'thanks', 'r1'))
  expect(await screen.findByText('thanks')).toBeInTheDocument()
  expect(onTarget).toHaveBeenLastCalledWith('root')
})

test('a reply that fails to send gives the words back and says so', async () => {
  vi.mocked(sendMessage).mockRejectedValue(new ApiError(503))
  panel()
  await screen.findByText('who brings the cord?')
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'hello{Enter}')
  expect(await screen.findByText('Your reply was not sent. Try again.')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('hello'))
})

test('a live reply to this thread (and only this one) loads the newer replies', async () => {
  panel()
  await screen.findByText('who brings the cord?')
  vi.mocked(getThread).mockResolvedValue({ root: null, messages: [msg(6, { id: 'r5', content: 'new one', thread_root_id: 'root', reply_to_id: 'root' })], has_more: false })
  await act(async () => live.forEach((f) => f(msg(7, { thread_root_id: 'other' }))))
  expect(getThread).toHaveBeenCalledTimes(1)
  await act(async () => live.forEach((f) => f(msg(6, { thread_root_id: 'root' }))))
  expect(await screen.findByText('new one')).toBeInTheDocument()
  expect(getThread).toHaveBeenLastCalledWith('root', 4) // after the newest reply held
})

test('a thread that cannot load offers Retry', async () => {
  vi.mocked(getThread).mockRejectedValueOnce(new ApiError(500))
  panel()
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('who brings the cord?')).toBeInTheDocument()
})

test('quotes: text, deleted, and files by what they are', () => {
  const q = { id: 'x', sender_id: 'bob', kind: 'text', content: 'hi', deleted: false, attachment: null }
  const file = { id: 'f', kind: 'document' as const, file_name: 'r.pdf', mime_type: 'application/pdf', size_bytes: 1, width: null, height: null, duration_ms: null, has_thumbnail: false }
  expect(quoteText(q)).toBe('hi')
  expect(quoteText({ ...q, content: null, deleted: true })).toBe('Message deleted')
  expect(quoteText({ ...q, content: null })).toBe('Message deleted')
  expect(quoteText({ ...q, content: null, kind: 'media', attachment: { ...file, kind: 'image' } })).toBe('Image')
  expect(quoteText({ ...q, content: null, kind: 'media', attachment: file })).toBe('File: r.pdf')
})

const chats = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => item(n))
const picker = (over: object = {}) => render(<ForwardPicker message={msg(1, { id: 'm1', content: 'Pushed a fix' })} chats={chats} onClose={() => {}} onDone={() => {}} {...over} />)

test('forward: the message is shown, five chats at most, then each chat gets its own client_id', async () => {
  vi.mocked(forwardMessage).mockResolvedValue({ messages: [] })
  const onDone = vi.fn()
  picker({ onDone })
  expect(screen.getByText('Pushed a fix')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Forward' })).toBeDisabled()
  for (const n of ['a', 'b', 'c', 'd', 'e']) await userEvent.click(screen.getByRole('checkbox', { name: n }))
  expect(screen.getByText('5 of 5 chats')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'f' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Forward' }))
  await waitFor(() => expect(onDone).toHaveBeenCalled())
  const [id, to] = vi.mocked(forwardMessage).mock.calls[0]
  expect(id).toBe('m1')
  expect(to.map((d) => d.conversation_id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(new Set(to.map((d) => d.client_id)).size).toBe(5)
})

test('forward: search narrows the list; a failure keeps the picker open and the retry reuses the same client_ids', async () => {
  vi.mocked(forwardMessage).mockRejectedValueOnce(new ApiError(503)).mockResolvedValue({ messages: [] })
  picker()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'c' } })
  expect(screen.queryByRole('checkbox', { name: 'a' })).toBeNull()
  await userEvent.click(screen.getByRole('checkbox', { name: 'c' }))
  await userEvent.click(screen.getByRole('button', { name: 'Forward' }))
  expect(await screen.findByText('We couldn’t forward that. Try again.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Forward' }))
  await waitFor(() => expect(forwardMessage).toHaveBeenCalledTimes(2))
  const calls = vi.mocked(forwardMessage).mock.calls
  expect(calls[1][1][0].client_id).toBe(calls[0][1][0].client_id)
})

test('forward: a message that was erased says so (410)', async () => {
  vi.mocked(forwardMessage).mockRejectedValue(new ApiError(410))
  picker()
  await userEvent.click(screen.getByRole('checkbox', { name: 'a' }))
  await userEvent.click(screen.getByRole('button', { name: 'Forward' }))
  expect(await screen.findByText('That message is no longer available.')).toBeInTheDocument()
})
