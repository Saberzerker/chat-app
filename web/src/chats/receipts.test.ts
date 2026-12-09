import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/api', () => ({ putReceipts: vi.fn(() => Promise.resolve({ delivered_seq: 0, read_seq: 0 })) }))
import { putReceipts } from '../api/api'
import { markDelivered, markRead, resetReceipts } from './receipts'

const put = vi.mocked(putReceipts)
beforeEach(() => (vi.useFakeTimers(), put.mockClear(), resetReceipts()))
afterEach(() => vi.useRealTimers())

describe('receipts', () => {
  it('tells delivered once per newer seq', () => {
    markDelivered('c', 3)
    markDelivered('c', 3)
    markDelivered('c', 2)
    markDelivered('c', 4)
    expect(put.mock.calls).toEqual([['c', { delivered_seq: 3 }], ['c', { delivered_seq: 4 }]])
  })
  it('waits for scrolling to stop and sends only the newest read', () => {
    markRead('c', 5)
    vi.advanceTimersByTime(300)
    markRead('c', 7)
    vi.advanceTimersByTime(499)
    expect(put).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(put.mock.calls).toEqual([['c', { read_seq: 7 }]])
  })
  it('sends again after a failure', async () => {
    put.mockRejectedValueOnce(new Error('x'))
    markDelivered('c', 3)
    await Promise.resolve()
    await Promise.resolve()
    markDelivered('c', 3)
    expect(put).toHaveBeenCalledTimes(2)
  })
})
