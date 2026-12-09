import { describe, expect, it } from 'vitest'
import { clampWidth, DEFAULT_WIDTH, dragWidth, keyWidth, maxWidth, savedWidth, saveWidth } from './chatWidth'

describe('room chat width', () => {
  it('keeps 360 px for the repo views and never goes under 320', () => {
    expect(maxWidth(1000)).toBe(640)
    expect(maxWidth(500)).toBe(320)
    expect(clampWidth(100, 640)).toBe(320)
    expect(clampWidth(900, 640)).toBe(640)
    expect(clampWidth(500, 640)).toBe(500)
    expect(clampWidth(500, 200)).toBe(320) // a page too narrow still gives the chat its minimum
  })

  it('arrow keys move the handle 16 px, so the chat grows towards the views', () => {
    expect(keyWidth('ArrowLeft', 400, 640, false)).toBe(416)
    expect(keyWidth('ArrowRight', 400, 640, false)).toBe(384)
    expect(keyWidth('ArrowLeft', 400, 640, true)).toBe(384)
    expect(keyWidth('ArrowRight', 400, 640, true)).toBe(416)
    expect(keyWidth('ArrowLeft', 630, 640, false)).toBe(640)
    expect(keyWidth('ArrowRight', 330, 640, false)).toBe(320)
  })

  it('Home and End go to the ends; other keys are left alone', () => {
    expect(keyWidth('Home', 500, 640, false)).toBe(320)
    expect(keyWidth('End', 500, 640, true)).toBe(640)
    expect(keyWidth('a', 500, 640, false)).toBeNull()
  })

  it('dragging flips direction in RTL', () => {
    expect(dragWidth(400, -50, 640, false)).toBe(450)
    expect(dragWidth(400, -50, 640, true)).toBe(350)
  })

  it('remembers one width, junk falls back to the default', () => {
    saveWidth(500)
    expect(savedWidth()).toBe(500)
    localStorage.setItem('chat.roomChatWidth', 'junk')
    expect(savedWidth()).toBe(DEFAULT_WIDTH)
    saveWidth(null)
    expect(savedWidth()).toBe(DEFAULT_WIDTH)
  })
})
