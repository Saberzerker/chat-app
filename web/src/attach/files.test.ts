import { expect, test } from 'vitest'
import { msg } from '../chats/testData'
import type { Attachment } from '../api/api'
import { formatSize, MAX_BYTES, percent, refusal, stepIndex, viewables } from './files'

test('a file over 50 MB is refused, exactly at the limit is allowed', () => {
  expect(refusal({ type: 'video/mp4', size: MAX_BYTES + 1 })).toBe('tooLarge')
  expect(refusal({ type: 'video/mp4', size: MAX_BYTES })).toBeNull()
})
test('types the server does not take, and empty files, are refused', () => {
  expect(refusal({ type: 'image/svg+xml', size: 10 })).toBe('type')
  expect(refusal({ type: '', size: 10 })).toBe('type')
  expect(refusal({ type: 'application/pdf', size: 0 })).toBe('empty')
  expect(refusal({ type: 'application/pdf', size: 10 })).toBeNull()
})
test('sizes read as people expect', () => {
  expect(formatSize(500)).toBe('500 B')
  expect(formatSize(2048)).toBe('2 KB')
  expect(formatSize(3.4 * 1024 * 1024)).toBe('3.4 MB')
  expect(formatSize(61 * 1024 * 1024)).toBe('61 MB')
})
test('progress is a whole percent between 0 and 100', () => {
  expect(percent(62, 100)).toBe(62)
  expect(percent(1, 3)).toBe(33)
  expect(percent(5, 0)).toBe(0)
  expect(percent(200, 100)).toBe(100)
})
test('previous and next stop at the ends', () => {
  expect(stepIndex(0, -1, 3)).toBe(0)
  expect(stepIndex(1, 1, 3)).toBe(2)
  expect(stepIndex(2, 1, 3)).toBe(2)
})
const file = (id: string, kind: Attachment['kind']): Attachment => ({ id, kind, file_name: id, mime_type: 'x', size_bytes: 1, width: null, height: null, duration_ms: null, has_thumbnail: false })
test('the viewer browses only images and videos of media messages, in order', () => {
  const list = viewables([msg(1), msg(2, { kind: 'media', attachments: [file('a', 'image'), file('doc', 'document')] }), msg(3, { kind: 'media', attachments: [file('v', 'video')] })])
  expect(list.map((v) => v.file.id)).toEqual(['a', 'v'])
})
