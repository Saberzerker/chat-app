// node --test scripts/tests/translate-labels.test.mjs — the placeholder guard, with a fake model instead of Cloudflare.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { translateKeeping } from '../translate-labels.mjs'

const fake = (answers) => async (text) => answers.shift()(text)

test('placeholders and brand names come back as they were', async () => {
  const seen = []
  const out = await translateKeeping('Join {name} on GitHub', 'es', fake([(t) => (seen.push(t), 'Únete a X0 en X1')]))
  assert.deepEqual(seen, ['Join X0 on X1'])
  assert.equal(out, 'Únete a {name} en GitHub')
})

test('a lost placeholder retries with the second mask, then gives up', async () => {
  assert.equal(await translateKeeping('Try as {name}', 'es', fake([() => 'Prueba', (t) => t.replace('Try as', 'Prueba como')])), 'Prueba como {name}')
  assert.equal(await translateKeeping('Try as {name}', 'es', fake([() => 'Prueba', () => 'Prueba'])), null)
})

test('a doubled or merged placeholder counts as broken', async () => {
  assert.equal(await translateKeeping('{n} new', 'es', fake([() => 'X0 X0 nuevos', () => '<0><0>'])), null)
  assert.equal(await translateKeeping('{n} new', 'es', fake([() => 'X01 nuevos', () => '<0>1 nuevos'])), null)
})

test('a label with nothing to translate is kept without calling the model', async () => {
  assert.equal(await translateKeeping('GitHub', 'ja', () => assert.fail('called')), 'GitHub')
  assert.equal(await translateKeeping('{a} → {b}', 'ja', () => assert.fail('called')), '{a} → {b}')
})
