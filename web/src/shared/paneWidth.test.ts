import { describe, expect, it } from 'vitest'
import { clampWidth, dragWidth, keyWidth, LIST, maxWidth, ROOM_CHAT, savedWidth, saveWidth } from './paneWidth'

describe('room chat width (handle on the inline start)', () => {
  it('keeps 360 px for the repo views and never goes under 320', () => {
    expect(maxWidth(ROOM_CHAT, 1000)).toBe(640)
    expect(maxWidth(ROOM_CHAT, 500)).toBe(320)
    expect(clampWidth(ROOM_CHAT, 100, 640)).toBe(320)
    expect(clampWidth(ROOM_CHAT, 900, 640)).toBe(640)
    expect(clampWidth(ROOM_CHAT, 500, 640)).toBe(500)
    expect(clampWidth(ROOM_CHAT, 500, 200)).toBe(320) // a page too narrow still gives the chat its minimum
  })

  it('arrow keys move the handle 16 px, so the chat grows towards the views', () => {
    expect(keyWidth(ROOM_CHAT, 'ArrowLeft', 400, 640)).toBe(416)
    expect(keyWidth(ROOM_CHAT, 'ArrowRight', 400, 640)).toBe(384)
    expect(keyWidth(ROOM_CHAT, 'ArrowLeft', 630, 640)).toBe(640)
    expect(keyWidth(ROOM_CHAT, 'ArrowRight', 330, 640)).toBe(320)
  })

  it('Home and End go to the ends; other keys are left alone', () => {
    expect(keyWidth(ROOM_CHAT, 'Home', 500, 640)).toBe(320)
    expect(keyWidth(ROOM_CHAT, 'End', 500, 640)).toBe(640)
    expect(keyWidth(ROOM_CHAT, 'a', 500, 640)).toBeNull()
  })

  it('dragging the handle left (towards the views) widens the chat', () => {
    expect(dragWidth(ROOM_CHAT, 400, -50, 640)).toBe(450)
  })
})

describe('list width (handle on the inline end)', () => {
  it('is 280 to 480 and leaves 680 for the chat side', () => {
    expect(maxWidth(LIST, 1368)).toBe(480)
    expect(maxWidth(LIST, 1028)).toBe(348)
    expect(maxWidth(LIST, 700)).toBe(280)
    expect(clampWidth(LIST, 200, 480)).toBe(280)
  })

  it('grows when the handle moves right', () => {
    expect(keyWidth(LIST, 'ArrowRight', 340, 480)).toBe(356)
    expect(keyWidth(LIST, 'ArrowLeft', 340, 480)).toBe(324)
    expect(keyWidth(LIST, 'End', 340, 480)).toBe(480)
    expect(dragWidth(LIST, 340, 60, 480)).toBe(400)
  })
})

it('each pane remembers its own width; junk falls back to its default', () => {
  saveWidth(ROOM_CHAT, 500)
  saveWidth(LIST, 300)
  expect(savedWidth(ROOM_CHAT)).toBe(500)
  expect(savedWidth(LIST)).toBe(300)
  localStorage.setItem(ROOM_CHAT.key, 'junk')
  expect(savedWidth(ROOM_CHAT)).toBe(380)
  saveWidth(LIST, null)
  expect(savedWidth(LIST)).toBe(340)
})
