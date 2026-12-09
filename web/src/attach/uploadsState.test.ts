import { expect, test } from 'vitest'
import { noUploads, uploadsReducer as r } from './uploadsState'

const up = { id: 'u1', name: 'a.pdf', size: 100, loaded: 0, at: 0 }
test('an upload is added, progresses (never backwards) and is removed', () => {
  let s = r(noUploads, { t: 'add', upload: up })
  s = r(s, { t: 'progress', id: 'u1', loaded: 60 })
  s = r(s, { t: 'progress', id: 'u1', loaded: 40 })
  expect(s.items[0].loaded).toBe(60)
  expect(r(s, { t: 'remove', id: 'u1' }).items).toEqual([])
})
test('a refusal stays until dismissed, and a new upload clears it', () => {
  const notice = { name: 'big.zip', size: 9, why: 'tooLarge' as const }
  let s = r(noUploads, { t: 'notice', notice })
  s = r(s, { t: 'remove', id: 'none' })
  expect(s.notice).toEqual(notice)
  expect(r(s, { t: 'add', upload: up }).notice).toBeNull()
  expect(r(s, { t: 'notice', notice: null }).notice).toBeNull()
})
test('a failed upload stays, and retry makes it start again from zero', () => {
  let s = r(noUploads, { t: 'add', upload: up })
  s = r(s, { t: 'progress', id: 'u1', loaded: 60 })
  s = r(s, { t: 'fail', id: 'u1' })
  expect(s.items[0]).toMatchObject({ failed: true, loaded: 60 })
  expect(r(s, { t: 'retry', id: 'u1' }).items[0]).toMatchObject({ failed: false, loaded: 0 })
})
