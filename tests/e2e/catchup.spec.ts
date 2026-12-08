import { expect, test } from '@playwright/test'
import type { WebSocketRoute } from '@playwright/test'
import { bubbleTexts, bubbles, chatWith, closeAll, openChatWith, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { startServer } from '../support/server'

// Realtime (Supabase) and the API (our server) fail separately: a message missed while Realtime was down must still arrive
// when Realtime is back but the API still refuses the catch-up. Each run makes its own two people, so it runs side by side.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

test('Realtime reconnects while the API is failing: the banner stays, the catch-up is retried, the missed message arrives', async ({ browser }, testInfo) => {
  await startServer()
  const a = await makeMember('Alice')
  const b = await makeMember('Bob')
  made.push(a, b)
  await chatWith(a.token, b.id)
  const alice = await openMember(browser, testInfo, a)
  const bob = await openMember(browser, testInfo, b)
  try {
    await openChatWith(alice.page, b.name)
    await expect(alice.page.getByRole('heading', { name: b.name, level: 1 })).toBeVisible()
    await openChatWith(bob.page, a.name)
    await expect(bob.page.getByRole('heading', { name: a.name, level: 1 })).toBeVisible()
    await write(bob.page, 'first')
    await expect(bubbles(alice.page)).toHaveText(['first'])

    // From now on Alice's Realtime connections are cut as soon as they open, and her catch-up calls fail.
    let realtimeBlocked = true
    const sockets: WebSocketRoute[] = []
    await alice.page.routeWebSocket(/realtime/, (ws) => {
      if (realtimeBlocked) return void ws.close()
      ws.connectToServer()
      sockets.push(ws)
    })
    let failedCatchUps = 0
    await alice.context.route('**/api/v1/conversations/*/messages?*after=*', (r) => (failedCatchUps++, r.abort('connectionfailed')))
    await alice.page.reload() // opens Realtime again, now under the rules above
    await expect(bubbles(alice.page)).toHaveText(['first'])
    await expect(alice.page.getByText('Reconnecting…')).toBeVisible()

    await write(bob.page, 'missed while Realtime was down')
    await expect(bubbles(bob.page)).toHaveText(['first', 'missed while Realtime was down'])
    await alice.page.waitForTimeout(1500)
    await expect(bubbles(alice.page)).toHaveText(['first'])

    // Realtime is back; the API still fails.
    realtimeBlocked = false
    await expect.poll(() => failedCatchUps, { timeout: 60_000 }).toBeGreaterThanOrEqual(2) // tried, failed, tried again
    await expect(bubbles(alice.page)).toHaveText(['first'])
    await expect(alice.page.getByText('Reconnecting…')).toBeVisible()

    // The API works again: nothing else happens (no new message, no reload), and the message still arrives.
    await alice.context.unroute('**/api/v1/conversations/*/messages?*after=*')
    await expect(bubbles(alice.page)).toHaveText(['first', 'missed while Realtime was down'], { timeout: 60_000 })
    await expect(alice.page.getByText('Reconnecting…')).toHaveCount(0)
    expect(await bubbleTexts(alice.page)).toEqual(['first', 'missed while Realtime was down'])
  } finally {
    await closeAll(alice, bob)
  }
})
