import { expect, test } from '@playwright/test'
import { local } from '../support/local'
import {
  broadcastOver, createPerson, deletePeople, grace, listen, mintToken, serverBroadcast, until, type Listener, type Person,
} from '../support/realtime'
import { API_PORT, startServer } from '../support/server'

// Typing on chat:{id} and online status on presence:{user id}, with the real Spring server and real supabase-js clients.
// Each refusal has an allowed control on the same wire.
test.describe.configure({ mode: 'serial', timeout: 360_000 })

const API = `http://127.0.0.1:${API_PORT}/api/v1`
let alice: Person, bob: Person, carol: Person, dave: Person
let group: string, direct: string
let open: Listener[] = []

const call = async (who: Person, method: string, path: string, body?: object) => {
  const r = await fetch(`${API}${path}`, {
    method, headers: { authorization: `Bearer ${who.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, body: r.status === 204 ? null : await r.json() }
}
const typing = (who: Person, chat: string, on = true, extra: object = {}) => call(who, 'POST', `/conversations/${chat}/typing`, { is_typing: on, ...extra })
async function join(...args: Parameters<typeof listen>): Promise<Listener> {
  const l = await listen(...args)
  open.push(l)
  return l
}
const chatOf = (id: string) => `chat:${id}`
const presenceOf = (p: Person) => `presence:${p.id}`
const typed = (l: Listener) => l.heard.map((h) => `${h.event}:${h.payload.user_id}:${h.payload.is_typing}`)
// What the website does with a presence state: online if any device is online, else away if any is away, else offline.
function statusOf(l: Listener): 'online' | 'away' | 'offline' {
  const metas = Object.values(l.presence()).flatMap((v) => (v as { metas?: { status?: string }[] }).metas ?? (v as { status?: string }[]))
  const all = metas.map((m) => m.status)
  return all.includes('online') ? 'online' : all.includes('away') ? 'away' : 'offline'
}

test.beforeAll(async () => {
  await startServer()
  ;[alice, bob, carol, dave] = await Promise.all([createPerson(), createPerson(), createPerson(), createPerson()])
  for (const p of [alice, bob, carol, dave]) expect((await call(p, 'GET', '/me')).status).toBe(200)
  const g = await call(alice, 'POST', '/conversations', { type: 'group', name: 'G', user_ids: [bob.id, dave.id] })
  expect(g.status).toBe(201)
  group = g.body.id
  const d = await call(alice, 'POST', '/conversations', { type: 'direct', user_id: bob.id })
  direct = d.body.id
})
test.afterAll(async () => {
  deletePeople([alice, bob, carol, dave]) // the server is shared with the other parallel specs: leave it running
})
test.afterEach(async () => {
  await Promise.all(open.map((l) => l.close()))
  open = []
})

test('typing: members of the chat hear it with the typer\'s id; a non-member cannot join, so hears nothing', async () => {
  const a = await join(alice.token, chatOf(group), { private: true })
  const b = await join(bob.token, chatOf(group), { private: true })
  const other = await join(bob.token, chatOf(direct), { private: true })
  const stranger = await join(carol.token, chatOf(group), { private: true })
  const anon = await join(null, chatOf(group), { private: true })
  expect([a.status, b.status, other.status]).toEqual(['SUBSCRIBED', 'SUBSCRIBED', 'SUBSCRIBED'])
  expect(stranger.status).toBe('CHANNEL_ERROR')
  expect(stranger.error).toContain('Unauthorized')
  expect(anon.status).toBe('CHANNEL_ERROR')

  expect((await typing(alice, group)).status).toBe(204)
  await until('both members hear it', () => a.heard.length === 1 && b.heard.length === 1)
  await grace()
  expect(b.heard[0]).toEqual({ event: 'typing', payload: { conversation_id: group, user_id: alice.id, is_typing: true } })
  expect(typed(a)).toEqual(typed(b))
  expect(other.heard).toEqual([]) // typing in one chat does not reach another chat's channel
  expect(stranger.heard).toEqual([])

  // A stranger cannot make the server relay for them either.
  expect((await typing(carol, group)).status).toBe(404)
  await grace()
  expect(b.heard).toHaveLength(1)
})

test('nobody can type as someone else: not over WebSocket, not over HTTP broadcast, not through the typing call', async () => {
  const a = await join(alice.token, chatOf(group), { private: true })
  const b = await join(bob.token, chatOf(group), { private: true })
  const forged = { conversation_id: group, user_id: alice.id, is_typing: true }
  // Bob is a joined member: his own send over the socket is refused by the policy.
  await b.channel.send({ type: 'broadcast', event: 'typing', payload: forged })
  const l = local()
  for (const headers of [{ apikey: l.publishableKey, authorization: `Bearer ${bob.token}` }, { apikey: l.publishableKey }]) {
    await broadcastOver(headers, [{ topic: chatOf(group), event: 'typing', payload: forged, private: true }])
  }
  // The typing call takes the user from the token and ignores a user_id in the body.
  expect((await typing(bob, group, true, { user_id: alice.id })).status).toBe(204)
  // Control: the server's own relay is heard, and says Bob.
  await until('the real one arrives', () => a.heard.length >= 1)
  await grace()
  expect(typed(a)).toEqual([`typing:${bob.id}:true`])
  expect(typed(b)).toEqual([`typing:${bob.id}:true`])
})

test('a stopped-typing event and the 1 second server throttle', async () => {
  const a = await join(alice.token, chatOf(group), { private: true })
  const burst = await Promise.all([1, 2, 3, 4].map(() => typing(bob, group)))
  expect(burst.map((r) => r.status)).toEqual([204, 204, 204, 204])
  expect((await typing(bob, group, false)).status).toBe(204)
  await until('two events', () => a.heard.length >= 2)
  await grace()
  expect(typed(a)).toEqual([`typing:${bob.id}:true`, `typing:${bob.id}:false`])
})

test('LEAVER: an open connection keeps hearing until the token changes; a new join is refused at once', async () => {
  const daveListens = await join({ current: dave.token }, chatOf(group), { private: true })
  const bobListens = await join(bob.token, chatOf(group), { private: true })
  expect(daveListens.status).toBe('SUBSCRIBED')
  await typing(alice, group)
  await until('control: dave hears while a member', () => daveListens.heard.length === 1)

  expect((await call(dave, 'DELETE', `/conversations/${group}/members/${dave.id}`)).status).toBe(204)
  // The server also stops accepting his typing, and a fresh join is refused straight away.
  expect((await typing(dave, group)).status).toBe(403)
  const rejoin = await join(dave.token, chatOf(group), { private: true })
  expect(rejoin.status).toBe('CHANNEL_ERROR')

  await grace()
  await typing(alice, group, false)
  await until('control: bob still hears', () => bobListens.heard.length === 2)
  await grace()
  test.info().annotations.push({ type: 'open connection after leaving', description: `heard ${daveListens.heard.length - 1} more event(s) after leaving, before any token change` })
  const stillHears = daveListens.heard.length === 2
  // Observed (Realtime 2.x local): the open channel keeps its join-time answer until the token is set again.
  expect(stillHears).toBe(true)

  // When the connection's token is set again (every refresh, which the website does anyway), Realtime checks the rights again.
  await daveListens.client.realtime.setAuth(mintToken(dave.token, 600))
  await until('the channel is closed once the token is checked again', () => daveListens.history.includes('CLOSED') || daveListens.history.includes('CHANNEL_ERROR'), 15_000)
  await typing(alice, group)
  await until('control: bob hears the next one', () => bobListens.heard.length === 3)
  await grace()
  expect(daveListens.heard.length).toBe(2)
  expect(bobListens.heard).toHaveLength(3)
})

test('presence: only the owner tracks; people who share a chat see the status; strangers cannot join', async () => {
  const tracker = await join(alice.token, presenceOf(alice), { private: true, presence: true })
  expect(tracker.status).toBe('SUBSCRIBED')
  expect(await tracker.channel.track({ status: 'online' })).toBe('ok')

  const bobWatches = await join(bob.token, presenceOf(alice), { private: true, presence: true })
  const carolWatches = await join(carol.token, presenceOf(alice), { private: true, presence: true })
  const daveWatches = await join(dave.token, presenceOf(alice), { private: true, presence: true }) // shares only the group he left
  expect(bobWatches.status).toBe('SUBSCRIBED')
  expect(carolWatches.status).toBe('CHANNEL_ERROR')
  expect(daveWatches.status).toBe('CHANNEL_ERROR')
  await until('bob sees alice online', () => statusOf(bobWatches) === 'online')

  // Away is just another tracked value from the same device.
  await tracker.channel.track({ status: 'away' })
  await until('bob sees alice away', () => statusOf(bobWatches) === 'away')

  // Bob cannot track on Alice's channel, so he cannot appear as Alice or change her status.
  const bobTrackResult = await bobWatches.channel.track({ status: 'online', pretending: 'alice' })
  expect(bobTrackResult).not.toBe('ok')
  await grace()
  expect(statusOf(bobWatches)).toBe('away')
  expect(JSON.stringify(tracker.presence())).not.toContain('pretending')
  // ...and cannot send a broadcast on the presence channel to fake an event.
  await bobWatches.channel.send({ type: 'broadcast', event: 'presence', payload: { status: 'online' } })
  await grace()
  expect(bobWatches.heard).toEqual([])
})

test('presence: two devices count as one person (online if either is), and both gone means offline', async () => {
  const phone = await join(alice.token, presenceOf(alice), { private: true, presence: true })
  const laptop = await join(alice.token, presenceOf(alice), { private: true, presence: true })
  const watcher = await join(bob.token, presenceOf(alice), { private: true, presence: true })
  expect(await phone.channel.track({ status: 'away' })).toBe('ok')
  expect(await laptop.channel.track({ status: 'online' })).toBe('ok')
  await until('two devices are listed', () => Object.keys(watcher.presence()).length === 2)
  expect(statusOf(watcher)).toBe('online')
  await laptop.close()
  await until('one device left: still away from the phone', () => Object.keys(watcher.presence()).length === 1)
  expect(statusOf(watcher)).toBe('away')
  await phone.close()
  await until('both gone: offline', () => statusOf(watcher) === 'offline', 15_000)
})

test('presence: a chat mate who leaves all shared chats can no longer join, and the open connection ends when its token is checked again', async () => {
  // Carol and Alice share a new group; Carol listens, then Alice removes her.
  const g = await call(alice, 'POST', '/conversations', { type: 'group', name: 'C', user_ids: [carol.id] })
  const tracker = await join(alice.token, presenceOf(alice), { private: true, presence: true })
  await tracker.channel.track({ status: 'online' })
  const carolWatches = await join({ current: carol.token }, presenceOf(alice), { private: true, presence: true })
  expect(carolWatches.status).toBe('SUBSCRIBED')
  await until('carol sees alice', () => statusOf(carolWatches) === 'online')
  expect((await call(alice, 'DELETE', `/conversations/${g.body.id}/members/${carol.id}`)).status).toBe(204)
  const rejoin = await join(carol.token, presenceOf(alice), { private: true, presence: true })
  expect(rejoin.status).toBe('CHANNEL_ERROR')
  await carolWatches.client.realtime.setAuth(mintToken(carol.token, 600))
  await until('carol\'s old channel closes', () => carolWatches.history.includes('CLOSED') || carolWatches.history.includes('CHANNEL_ERROR'), 15_000)
})

test('the user channel is unchanged: no browser sends, the owner listens (S2-4 control)', async () => {
  const a = await join(alice.token, `user:${alice.id}`, { private: true })
  const b = await join(bob.token, `user:${alice.id}`, { private: true })
  expect([a.status, b.status]).toEqual(['SUBSCRIBED', 'CHANNEL_ERROR'])
  await a.channel.send({ type: 'broadcast', event: 'message.created', payload: { forged: 1 } })
  await serverBroadcast(`user:${alice.id}`, 'message.created', { real: 1 })
  await until('the real one', () => a.heard.length >= 1)
  await grace()
  expect(a.heard).toEqual([{ event: 'message.created', payload: { real: 1 } }])
})
