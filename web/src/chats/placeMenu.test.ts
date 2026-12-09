import { expect, test } from 'vitest'
import { placeMenu } from './placeMenu'

const view = { w: 1000, h: 800 }
const size = { w: 300, h: 150 }

test('opens at the point when it fits', () => expect(placeMenu({ x: 100, y: 200 }, size, view)).toEqual({ x: 100, y: 200 }))
test('is pulled back inside at the right and bottom edges', () => expect(placeMenu({ x: 950, y: 790 }, size, view)).toEqual({ x: 692, y: 642 }))
test('never leaves through the top or left', () => expect(placeMenu({ x: -20, y: -5 }, size, view)).toEqual({ x: 8, y: 8 }))
test('a window smaller than the menu keeps its top-left corner visible', () => expect(placeMenu({ x: 50, y: 50 }, size, { w: 200, h: 100 })).toEqual({ x: 8, y: 8 }))
