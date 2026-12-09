import { expect, test } from 'vitest'
import { remember } from './people'
import { goneInfo, systemText } from './system'
import { msg } from './testData'

const sys = (c: object) => msg(1, { kind: 'system', sender_id: 'ana', content: JSON.stringify(c) })
remember([{ id: 'ana', display_name: 'Ana' }, { id: 'bob', display_name: 'Bob' }])

test('system lines name people, and say You for me', () => {
  expect(systemText(sys({ event: 'created', actor_id: 'ana' }), 'me')).toBe('Ana created the group.')
  expect(systemText(sys({ event: 'added', actor_id: 'ana', user_ids: ['bob', 'me'] }), 'me')).toBe('Ana added Bob, You.')
  expect(systemText(sys({ event: 'removed', actor_id: 'me', user_id: 'bob' }), 'me')).toBe('You removed Bob.')
  expect(systemText(sys({ event: 'left', user_id: 'zed' }), 'me')).toBe('Someone left.')
})
test('admin changes have a line too', () => {
  expect(systemText(sys({ event: 'made_admin', actor_id: 'ana', user_id: 'bob' }), 'me')).toBe('Ana made Bob an admin.')
  expect(systemText(sys({ event: 'admin_removed', actor_id: 'ana', user_id: 'me' }), 'me')).toBe('Ana removed You as admin.')
})
test('goneInfo says who removed you, or that you left', () => {
  const line = (seq: number, c: object) => msg(seq, { kind: 'system', content: JSON.stringify(c) })
  expect(goneInfo([line(4, { event: 'removed', actor_id: 'ana', user_id: 'me' })], 4)).toEqual({ left: false, by: 'Ana' })
  expect(goneInfo([line(4, { event: 'left', user_id: 'me' })], 4)).toEqual({ left: true, by: null })
  expect(goneInfo([msg(4)], 4)).toEqual({ left: false, by: null }) // the line is not loaded yet
})
test('an unknown event or broken content shows nothing', () => {
  expect(systemText(sys({ event: 'whatever' }), 'me')).toBeNull()
  expect(systemText(msg(1, { kind: 'system', content: 'not json' }), 'me')).toBeNull()
})
