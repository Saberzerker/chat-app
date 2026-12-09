import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError } from '../api/api'
import { msg } from '../chats/testData'
import { MAX_BYTES } from './files'
import * as upload from './upload'
import { useUploads } from './useUploads'

vi.mock('./upload', () => ({ uploadAndSend: vi.fn(), linkFor: vi.fn() }))
const send = vi.mocked(upload.uploadAndSend)
const file = (name: string, type: string, size: number) => ({ name, type, size }) as File
beforeEach(() => void send.mockReset()) // not returned: a returned function runs as cleanup

test('a file over 50 MB is refused without starting an upload', () => {
  const { result } = renderHook(() => useUploads('c1', vi.fn()))
  act(() => result.current.add([file('big.mp4', 'video/mp4', MAX_BYTES + 1)]))
  expect(send).not.toHaveBeenCalled()
  expect(result.current.notice?.why).toBe('tooLarge')
})
test('an upload shows progress, then the saved message goes to the chat', async () => {
  const saved = vi.fn()
  send.mockImplementation(async (_chat, _file, onProgress) => {
    onProgress(50)
    return msg(5, { kind: 'media' })
  })
  const { result } = renderHook(() => useUploads('c1', saved))
  act(() => result.current.add([file('a.pdf', 'application/pdf', 100)]))
  await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({ seq: 5 })))
  expect(result.current.items).toEqual([])
  expect(send.mock.calls[0][4]).toBeTruthy() // the upload id is the message's client_id
})
test('the server saying 413 shows the too large notice; cancelling shows nothing', async () => {
  send.mockRejectedValueOnce(new ApiError(413))
  const { result } = renderHook(() => useUploads('c1', vi.fn()))
  act(() => result.current.add([file('a.pdf', 'application/pdf', 100)]))
  await waitFor(() => expect(result.current.notice?.why).toBe('tooLarge'))
  act(() => result.current.dismiss())

  send.mockImplementationOnce((_c, _f, _p, signal) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new DOMException('x', 'AbortError')))))
  act(() => result.current.add([file('b.pdf', 'application/pdf', 100)]))
  expect(result.current.items).toHaveLength(1)
  act(() => result.current.cancel(result.current.items[0].id))
  expect(result.current.items).toEqual([])
  expect(result.current.notice).toBeNull()
})
test('a network failure keeps the file as a failed upload; Retry sends again under the same client_id and hands the message over', async () => {
  const saved = vi.fn()
  send.mockRejectedValueOnce(new ApiError(0))
  const { result } = renderHook(() => useUploads('c1', saved))
  act(() => result.current.add([file('a.pdf', 'application/pdf', 100)]))
  await waitFor(() => expect(result.current.items[0]?.failed).toBe(true))
  expect(result.current.notice).toBeNull()
  const id = result.current.items[0].id
  send.mockResolvedValueOnce(msg(7, { kind: 'media' }))
  act(() => result.current.retry(id))
  expect(result.current.items[0].failed).toBe(false)
  await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({ seq: 7 })))
  expect(result.current.items).toEqual([])
  expect(send.mock.calls.map((c) => c[4])).toEqual([id, id])
})
test('Delete drops a failed upload, and Retry with the file gone drops it too', async () => {
  send.mockRejectedValue(new ApiError(500))
  const { result } = renderHook(() => useUploads('c1', vi.fn()))
  act(() => result.current.add([file('a.pdf', 'application/pdf', 100)]))
  await waitFor(() => expect(result.current.items[0]?.failed).toBe(true))
  act(() => result.current.cancel(result.current.items[0].id))
  expect(result.current.items).toEqual([])
  act(() => result.current.retry('gone'))
  expect(result.current.items).toEqual([])
  expect(send).toHaveBeenCalledTimes(1)
})
