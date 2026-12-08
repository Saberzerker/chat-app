import { expect, test } from '@playwright/test'
import { local } from '../support/local'
import {
  broadcastOver, createPerson, deletePeople, grace, listen, logOut, mintToken, serverBroadcast, sql, until,
  type Listener, type Person,
} from '../support/realtime'

// Real supabase-js clients against the real local Realtime. Each refusal has a control: the allowed case on the same
// wire DOES receive, so silence means something. Needs the local Supabase with migration 20261208020000_realtime_privacy.sql.
test.describe.configure({ mode: 'serial', timeout: 90_000 })

let alice: Person, bob: Person, carol: Person
let open: Listener[] = []
const topicOf = (p: Person) => `user:${p.id}`
const real = (n: number) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, seq: n, content: 'the real one' })

// Opens a listener and remembers it for cleanup.
async function listenTo(...args: Parameters<typeof listen>): Promise<Listener> {
  const l = await listen(...args)
  open.push(l)
  return l
}
const seen = (l: Listener) => l.heard.map((h) => h.event)

test.beforeAll(async () => {
  ;[alice, bob, carol] = await Promise.all([createPerson(), createPerson(), createPerson()])
})
test.afterAll(() => {
  deletePeople([alice, bob, carol])
})
test.afterEach(async () => {
  await Promise.all(open.map((l) => l.close()))
  open = []
})

test('control: a user receives what the server sends on their own private channel, and ONLY the server key can send', async () => {
  const a = await listenTo(alice.token, topicOf(alice), { private: true })
  expect(a.status).toBe('SUBSCRIBED')
  expect(await serverBroadcast(topicOf(alice), 'message.created', real(1))).toBe(202)
  await until('alice hears it', () => a.heard.length === 1)
  expect(a.heard[0]).toEqual({ event: 'message.created', payload: real(1) })
})

test('another user cannot join your channel; the allowed owner still receives', async () => {
  const mine = await listenTo(alice.token, topicOf(alice), { private: true })
  const theirs = await listenTo(bob.token, topicOf(alice), { private: true })
  expect(mine.status).toBe('SUBSCRIBED')
  expect(theirs.status).toBe('CHANNEL_ERROR')
  expect(theirs.error).toContain('Unauthorized')
  await serverBroadcast(topicOf(alice), 'message.created', real(2))
  await until('alice hears it', () => mine.heard.length === 1)
  await grace()
  expect(theirs.heard).toEqual([])
})

test('the publishable key alone (no login) cannot join a private channel', async () => {
  const anon = await listenTo(null, topicOf(alice), { private: true })
  expect(anon.status).toBe('CHANNEL_ERROR')
  expect(anon.error).toContain('Unauthorized')
  // Control: the same client library with a real login succeeds on the same topic.
  expect((await listenTo(alice.token, topicOf(alice), { private: true })).status).toBe('SUBSCRIBED')
})

test('an expired token cannot join; a valid token with the same claims can', async () => {
  const expired = await listenTo(mintToken(alice.token, -60), topicOf(alice), { private: true })
  expect(expired.status).toBe('CHANNEL_ERROR')
  expect(expired.error).toContain('InvalidJWTToken')
  expect((await listenTo(mintToken(alice.token, 600), topicOf(alice), { private: true })).status).toBe('SUBSCRIBED')
})

test('an open connection: closes when its token expires, survives a renewal, closes when the token becomes someone else\'s; logout alone does NOT close it', async () => {
  // Opened with a token that expires in 6 seconds.
  const ref = { current: mintToken(alice.token, 6) }
  const expiring = await listenTo(ref, topicOf(alice), { private: true })
  const renewed = { current: mintToken(alice.token, 6) }
  const renewing = await listenTo(renewed, topicOf(alice), { private: true })
  const swapped = await listenTo({ current: alice.token }, topicOf(alice), { private: true })
  const loggedOut = await listenTo({ current: alice.token }, topicOf(alice), { private: true })
  for (const l of [expiring, renewing, swapped, loggedOut]) expect(l.status).toBe('SUBSCRIBED')

  // Renewal: the website refreshes its token and tells Realtime. The old token's expiry then changes nothing.
  renewed.current = mintToken(alice.token, 600)
  await renewing.client.realtime.setAuth()
  // Giving the connection another user's token ends it (their rights are checked again).
  const other = { current: bob.token }
  swapped.client.realtime.setAuth(other.current)
  await until('swapped channel closed', () => swapped.history.includes('CLOSED'))
  // Logout ends the Supabase session, but the access token is still valid until it expires.
  expect(await logOut(alice.token)).toBe(204)

  await until('expiring channel closed by the server at expiry', () => expiring.history.includes('CLOSED'), 20_000)
  expect(expiring.channel.state).toBe('closed')

  await serverBroadcast(topicOf(alice), 'message.created', real(3))
  await until('the renewed and logged-out connections still receive', () => renewing.heard.length === 1 && loggedOut.heard.length === 1)
  expect(renewing.channel.state).toBe('joined')
  expect(expiring.heard).toEqual([])
  expect(swapped.heard).toEqual([])
})

test('a PUBLIC channel with the same name: nothing sent there reaches the private one, and nothing private reaches it', async () => {
  const privateA = await listenTo(alice.token, topicOf(alice), { private: true })
  const publicListener = await listenTo(carol.token, topicOf(alice), { private: false })
  // If the project's "Allow public access" is OFF, a public join is refused outright: also fine, and nothing can arrive.
  const publicOpen = publicListener.status === 'SUBSCRIBED'
  test.info().annotations.push({ type: 'public channels', description: publicOpen ? 'allowed in this project (checked)' : 'refused in this project' })
  const publicSender = await listenTo(bob.token, topicOf(alice), { private: false })

  await publicSender.channel.send({ type: 'broadcast', event: 'message.created', payload: { forged: 'ws-public' } })
  await broadcastOver({ apikey: local().publishableKey }, [{ topic: topicOf(alice), event: 'message.created', payload: { forged: 'http-public' }, private: false }])
  if (publicOpen) {
    // Control for the public path itself: it does deliver to public listeners.
    await until('the public listener hears the public sends', () => publicListener.heard.length === 2)
  }
  // The real private message: the private listener gets it; the public listener does not.
  await serverBroadcast(topicOf(alice), 'message.created', real(4))
  await until('the private owner hears the real one', () => privateA.heard.length >= 1)
  await grace()
  expect(privateA.heard).toEqual([{ event: 'message.created', payload: real(4) }])
  if (publicOpen) expect(publicListener.heard.map((h) => h.payload.forged)).toEqual(expect.arrayContaining(['ws-public', 'http-public']))
  expect(publicListener.heard.some((h) => h.payload.content === 'the real one')).toBe(false)
})

test('no browser can send on any channel: not over WebSocket, not over the HTTP endpoint, not with any event name', async () => {
  const l = local()
  const bobPhone = await listenTo(bob.token, topicOf(bob), { private: true })
  const bobLaptop = await listenTo(bob.token, topicOf(bob), { private: true })
  const alicePhone = await listenTo(alice.token, topicOf(alice), { private: true })
  expect([bobPhone.status, bobLaptop.status, alicePhone.status]).toEqual(['SUBSCRIBED', 'SUBSCRIBED', 'SUBSCRIBED'])

  const events = ['message.created', 'typing', 'anything']
  for (const event of events) {
    const forged = { forged: event, ...real(99) }
    // WebSocket: a joined member of their own private channel; and one trying a channel that refused them.
    await bobLaptop.channel.send({ type: 'broadcast', event, payload: forged })
    const refused = await listenTo(bob.token, topicOf(alice), { private: true })
    expect(refused.status).toBe('CHANNEL_ERROR')
    // HTTP batch endpoint: Bob's own token, the publishable key alone, to himself, to Alice, private or not.
    for (const headers of [{ apikey: l.publishableKey, authorization: `Bearer ${bob.token}` }, { apikey: l.publishableKey }]) {
      for (const topic of [topicOf(bob), topicOf(alice)]) {
        for (const priv of [true, false]) {
          await broadcastOver(headers, [{ topic, event, payload: forged, private: priv }])
        }
      }
      // HTTP single-topic endpoint.
      for (const topic of [topicOf(bob), topicOf(alice)]) {
        await fetch(`${l.apiUrl}/realtime/v1/api/broadcast/${encodeURIComponent(topic)}/events/${event}?private=true`, {
          method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(forged),
        })
      }
    }
  }
  // Control: the server key does get through on the same wire, to both.
  await serverBroadcast(topicOf(bob), 'message.created', real(100))
  await serverBroadcast(topicOf(alice), 'message.created', real(101))
  await until('the real ones arrive', () => bobPhone.heard.length >= 1 && bobLaptop.heard.length >= 1 && alicePhone.heard.length >= 1)
  await grace()
  for (const [who, expected] of [[bobPhone, 100], [bobLaptop, 100], [alicePhone, 101]] as const) {
    expect(who.heard).toEqual([{ event: 'message.created', payload: real(expected) }])
  }
})

test('presence: nobody can track or listen on a private user channel', async () => {
  const watcher = await listenTo(bob.token, topicOf(bob), { private: true, presence: true })
  const tracker = await listenTo(bob.token, topicOf(bob), { private: true, presence: true })
  expect([watcher.status, tracker.status]).toEqual(['SUBSCRIBED', 'SUBSCRIBED'])
  const result = await tracker.channel.track({ who: 'bob' })
  // Another user cannot even join to track.
  const intruder = await listenTo(alice.token, topicOf(bob), { private: true, presence: true })
  expect(intruder.status).toBe('CHANNEL_ERROR')
  await serverBroadcast(topicOf(bob), 'message.created', real(5))
  await until('the real broadcast arrives (control)', () => watcher.heard.length === 1)
  await grace()
  expect(Object.keys(watcher.presence())).toEqual([])
  expect(result).not.toBe('ok')

  // Control: presence does work where the project allows public channels, so the silence above comes from the policy.
  const name = `presence-control-${crypto.randomUUID()}`
  const pubWatcher = await listenTo(carol.token, name, { private: false, presence: true })
  if (pubWatcher.status === 'SUBSCRIBED') {
    const pubTracker = await listenTo(bob.token, name, { private: false, presence: true })
    expect(await pubTracker.channel.track({ who: 'bob' })).toBe('ok')
    await until('presence arrives on a public channel', () => Object.keys(pubWatcher.presence()).length === 1)
  }
})

test('Postgres Changes on our tables deliver nothing, even if a table is put in the publication', async () => {
  const tables = ['profiles', 'conversations', 'conversation_members', 'messages']
  const inPublication = sql(`select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'`).trim()
  expect(inPublication).toBe('0')
  const probe = `rt_probe_${Date.now()}`
  const chat = crypto.randomUUID()
  const changeEverything = (tag: string) => sql(`
    update public.profiles set display_name = 'A${tag}' where id = '${alice.id}';
    insert into public.conversations (id, type, created_by, direct_key) values ('${chat}', 'direct', '${alice.id}', '${chat}') on conflict (id) do update set last_seq = public.conversations.last_seq + 1;
    insert into public.conversation_members (conversation_id, user_id) values ('${chat}', '${alice.id}'), ('${chat}', '${bob.id}') on conflict do nothing;
    insert into public.messages (conversation_id, sender_id, seq, client_id, content) values ('${chat}', '${alice.id}', (select coalesce(max(seq), 0) + 1 from public.messages where conversation_id = '${chat}'), gen_random_uuid(), 'secret ${tag}');
    update public.conversation_members set delivered_seq = delivered_seq + 1 where conversation_id = '${chat}';`)
  // The control row goes first and alone: after a change it may not read, Realtime's feed can stall, which would hide a control sent later.
  const probeRow = (tag: string) => sql(`insert into public.${probe} (owner, note) values ('${bob.id}', 'visible ${tag}')`)
  try {
    sql(`insert into public.profiles (id, username, display_name) values ('${alice.id}', 'a${Date.now()}', 'A'), ('${bob.id}', 'b${Date.now()}', 'B')`)
    sql(`create table public.${probe} (owner uuid not null, note text);
      alter table public.${probe} enable row level security;
      grant select on public.${probe} to authenticated;
      create policy own on public.${probe} for select to authenticated using (owner = (select auth.uid()));
      alter publication supabase_realtime add table public.${probe};`)
    // One client per table, because Realtime refuses a whole channel that asks for a table it cannot publish.
    // Realtime's change feed starts a moment after SUBSCRIBED (and restarts when the publication changes), so insert
    // canary rows until the control hears one; only then are later rows a fair test.
    const primed = async (control: Listener) => {
      for (let i = 0; i < 20 && !control.heard.length; i++) {
        sql(`insert into public.${probe} (owner, note) values ('${bob.id}', 'canary')`)
        await until('canary', () => control.heard.length > 0, 1500).catch(() => {})
      }
      expect(control.heard.length).toBeGreaterThan(0)
    }
    const watch = async (t: string[]) => Promise.all(t.map((x) => listenTo(bob.token, topicOf(bob), { private: true, tables: [x] })))
    // Control: the probe table, with a grant and a policy that lets Bob read his row, is delivered.
    const [control] = await watch([probe])
    expect(control.status).toBe('SUBSCRIBED')
    // As shipped: our tables are not published. Bob (a member of the chat) asks for every one of them.
    const shipped = await watch(tables)
    await primed(control)
    const n1 = control.heard.length
    probeRow('one')
    await until('control: the probe row arrives', () => control.heard.length > n1)
    changeEverything('one')
    await grace()
    for (const l of shipped) expect(l.heard).toEqual([])

    // Worst case: someone puts every table in the publication. Row security and the missing grants still stop it.
    sql(`alter publication supabase_realtime add table ${tables.map((t) => `public.${t}`).join(', ')};`)
    try {
      const [control2] = await watch([probe])
      const published = await watch(tables)
      await primed(control2)
      const n2 = control2.heard.length
      probeRow('two')
      await until('control again: the probe row arrives', () => control2.heard.length > n2)
      changeEverything('two')
      await grace()
      // Realtime may still send a bare "a row changed" signal for a published table: an event with no values at all, never
      // a column. This only happens if someone publishes our tables by hand, which the migration undoes.
      for (const l of published) for (const h of l.heard) expect(h.payload).toEqual({})
    } finally {
      sql(`alter publication supabase_realtime drop table ${tables.map((t) => `public.${t}`).join(', ')};`)
    }
  } finally {
    sql(`drop table if exists public.${probe}; delete from public.conversations where id = '${chat}';`)
  }
})
