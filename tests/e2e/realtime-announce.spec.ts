import { expect, test } from '@playwright/test'
import { createPerson, deletePeople, listen, sql, until, grace, type Listener, type Person } from '../support/realtime'
import { API_PORT, startServer, stopServer } from '../support/server'

// The real Spring server (test container, port 18080) announcing to the real local Realtime, heard by real supabase-js clients.
test.describe.configure({ mode: 'serial', timeout: 360_000 })

const API = `http://127.0.0.1:${API_PORT}/api/v1`
let alice: Person, bob: Person, carol: Person
let chat: string
let open: Listener[] = []

const call = async (who: Person, method: string, path: string, body?: object) => {
  const r = await fetch(`${API}${path}`, {
    method, headers: { authorization: `Bearer ${who.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, body: await r.json() }
}
const send = (who: Person, text: string, clientId = crypto.randomUUID()) => call(who, 'POST', `/conversations/${chat}/messages`, { client_id: clientId, content: text })
async function hear(p: Person): Promise<Listener> {
  const l = await listen(p.token, `user:${p.id}`, { private: true })
  expect(l.status).toBe('SUBSCRIBED')
  open.push(l)
  return l
}
const seqs = (l: Listener) => l.heard.map((h) => h.payload.seq)

test.beforeAll(async () => {
  await startServer()
  ;[alice, bob, carol] = await Promise.all([createPerson(), createPerson(), createPerson()])
  for (const p of [alice, bob, carol]) expect((await call(p, 'GET', '/me')).status).toBe(200)
  const started = await call(alice, 'POST', '/conversations', { type: 'direct', user_id: bob.id })
  expect(started.status).toBe(201)
  chat = started.body.id
})
test.afterAll(async () => {
  deletePeople([alice, bob, carol])
  await stopServer()
})
test.afterEach(async () => {
  await Promise.all(open.map((l) => l.close()))
  open = []
})

test('a new message reaches every device of every member exactly once, and nobody else', async () => {
  const [bobPhone, alicePhone, aliceLaptop, stranger] = await Promise.all([hear(bob), hear(alice), hear(alice), hear(carol)])
  const first = await send(alice, 'hello Bob')
  expect(first.status).toBe(201)
  await until('both members and both of the sender\'s devices hear it', () => [bobPhone, alicePhone, aliceLaptop].every((l) => l.heard.length === 1))
  for (const l of [bobPhone, alicePhone, aliceLaptop]) {
    expect(l.heard[0]).toEqual({ event: 'message.created', payload: first.body }) // the same JSON the API answers with
  }
  // A retry of the same client_id answers 200 and is NOT announced again; a later message proves nothing was lost or doubled.
  const retry = await send(alice, 'hello Bob', first.body.client_id)
  expect(retry.status).toBe(200)
  const second = await send(bob, 'hi Alice')
  await until('the second message arrives everywhere', () => [bobPhone, alicePhone, aliceLaptop].every((l) => l.heard.length >= 2))
  await grace()
  for (const l of [bobPhone, alicePhone, aliceLaptop]) expect(seqs(l).sort()).toEqual([1, 2])
  expect(second.body.seq).toBe(2)
  expect(stranger.heard).toEqual([])
})

test('someone who has left the chat gets nothing', async () => {
  const [bobPhone, alicePhone] = await Promise.all([hear(bob), hear(alice)])
  sql(`update public.conversation_members set left_at_seq = 2 where conversation_id = '${chat}' and user_id = '${bob.id}'`)
  const m = await send(alice, 'Bob is gone')
  expect(m.status).toBe(201)
  await until('Alice (control) hears it', () => alicePhone.heard.length === 1)
  await grace()
  expect(bobPhone.heard).toEqual([])
  sql(`update public.conversation_members set left_at_seq = null where conversation_id = '${chat}' and user_id = '${bob.id}'`)
})

test('catching up after a reconnect: subscribe first, then fetch after the last seq you hold; merge by seq', async () => {
  // Bob holds seq 1..3 (3 was sent while he was out of the chat, above). He is now offline; two more arrive.
  await send(alice, 'while you were away 1')
  await send(alice, 'while you were away 2')
  const have = new Map<number, string>([[1, 'x'], [2, 'x'], [3, 'x']])
  // Reconnect: listen FIRST, so nothing sent from now on is missed; then ask for everything after what we hold.
  const bobPhone = await hear(bob)
  const racing = send(alice, 'sent during the catch-up')
  const page = await call(bob, 'GET', `/conversations/${chat}/messages?after=${Math.max(...have.keys())}`)
  await racing
  await until('the live event for the racing message arrives', () => bobPhone.heard.some((h) => h.payload.content === 'sent during the catch-up'))
  for (const m of page.body.messages) have.set(m.seq, m.content)
  for (const h of bobPhone.heard) have.set(h.payload.seq as number, h.payload.content as string) // the same seq twice is one message
  const all = [...have.keys()].sort((a, b) => a - b)
  expect(all).toEqual([1, 2, 3, 4, 5, 6]) // no gap, no duplicate
  expect(page.body.has_more).toBe(false)
})
