import { beforeEach, expect, it } from 'vitest'
import { applySavedTheme, savedTheme, setTheme } from './theme'

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

it('defaults to graphite and ignores junk', () => {
  expect(savedTheme()).toBe('graphite')
  localStorage.setItem('chat.theme', 'neon')
  expect(savedTheme()).toBe('graphite')
})

it('shows a chosen theme at once and after a reload', () => {
  setTheme('ember')
  expect(document.documentElement.dataset.theme).toBe('ember')
  delete document.documentElement.dataset.theme
  applySavedTheme()
  expect(document.documentElement.dataset.theme).toBe('ember')
})
