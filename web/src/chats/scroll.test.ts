import { describe, expect, test } from 'vitest'
import { AT_BOTTOM_PX, isAtBottom, scrollTopAfterPrepend } from './scroll'

describe('scroll', () => {
  test('older messages added above move the view down by the height they added', () => {
    expect(scrollTopAfterPrepend({ scrollTop: 12, scrollHeight: 4000 }, 6500)).toBe(2512)
  })
  test('at the bottom means within a few pixels of it', () => {
    expect(isAtBottom({ scrollTop: 3100, scrollHeight: 4000, clientHeight: 900 })).toBe(true)
    expect(isAtBottom({ scrollTop: 3100 - AT_BOTTOM_PX - 1, scrollHeight: 4000, clientHeight: 900 })).toBe(false)
  })
})
