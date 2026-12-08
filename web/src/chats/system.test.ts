import { expect, test } from 'vitest'
import { remember } from './people'
import { systemText } from './system'
import { msg } from './testData'

const sys = (c: object) => msg(1, { kind: 'system', sender_id: 'ana', content: JSON.stringify(c) })
remember([{ id: 'ana', display_name: 'Ana' }, { id: 'bob', display_name: 'Bob' }])

test('system lines name people, and say You for me', () => {
  expect(systemText(sys({ event: 'created', actor_id: 'ana' }), 'me')).toBe('Ana created the group.')
  expect(systemText(sys({ event: 'added', actor_id: 'ana', user_ids: ['bob', 'me'] }), 'me')).toBe('Ana added Bob, You.')
  expect(systemText(sys({ event: 'removed', actor_id: 'me', user_id: 'bob' }), 'me')).toBe('You removed Bob.')
  expect(systemText(sys({ event: 'left', user_id: 'zed' }), 'me')).toBe('Someone left.')
})
test('an unknown event or broken content shows nothing', () => {
  expect(systemText(sys({ event: 'whatever' }), 'me')).toBeNull()
  expect(systemText(msg(1, { kind: 'system', content: 'not json' }), 'me')).toBeNull()
})
