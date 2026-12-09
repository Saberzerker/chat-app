import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Tour } from './Tour'
import { isTourDone, placeCard, startTour, startTourOnce } from './tourState'

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 10, left: 10, bottom: 50, right: 50, width: 40, height: 40, x: 10, y: 10, toJSON: () => ({}) })
})
afterEach(() => vi.restoreAllMocks())

// What the app shows on a phone with no chats: New and the avatar, no rail and no filters.
const App = () => (
  <>
    <div className="app">
      <button type="button" className="new-btn">New</button>
      <button type="button" className="avatar-btn">Me</button>
    </div>
    <Tour meId="u-1" />
  </>
)

test('shows once per account; steps whose control is missing are left out; Skip ends it', () => {
  render(<App />)
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => void startTourOnce('u-1'))
  expect(screen.getByRole('dialog', { name: 'New' })).toHaveTextContent('Step 1 of 2')
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(isTourDone('u-1')).toBe(true)
  act(() => void startTourOnce('u-1'))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('arrow keys move on, the last step says Done, Esc skips; "Show the tour again" always starts it', () => {
  render(<App />)
  act(() => startTour())
  fireEvent.keyDown(document, { key: 'ArrowRight' })
  expect(screen.getByRole('dialog', { name: 'Your profile' })).toHaveTextContent('Step 2 of 2')
  expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.querySelector('.app')).not.toHaveAttribute('inert')
})

test('the card goes after the control, else below, else above', () => {
  const view = { w: 390, h: 800 }
  const card = { w: 300, h: 150 }
  expect(placeCard({ top: 100, left: 10, right: 50, bottom: 140 }, card, view)).toEqual({ x: 62, y: 100 })
  expect(placeCard({ top: 10, left: 300, right: 370, bottom: 50 }, card, view)).toEqual({ x: 82, y: 62 })
  expect(placeCard({ top: 740, left: 200, right: 290, bottom: 790 }, card, view)).toEqual({ x: 82, y: 578 })
})
