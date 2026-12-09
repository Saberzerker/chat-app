import type { BrowserContext, Page } from '@playwright/test'
import { expect, test, type Browser, type TestInfo } from '@playwright/test'
import { bubbles, bubbleTexts, chatWith, closeAll, openChatWith, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member, type Seat } from '../support/people'
import { startServer } from '../support/server'

// S2-9: a message written while the connection or the server is down is kept, and goes out once, in order, when it is back.
// Each test makes its own people, so tests can run side by side.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

const SEND = '**/api/v1/conversations/*/messages'
const isSend = (r: { request(): { method(): string } }) => r.request().method() === 'POST'
const banner = (p: Page) => p.getByText('Reconnecting…')
// One key per unsent message of this person; null when there are none.
const stored = (p: Page, id: string) =>
  p.evaluate((prefix) => {
    const v = Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => localStorage.getItem(k))
    return v.length ? v.join(' | ') : null
  }, `chat.unsent.${id}.`)

/** The server can't be reached for sends only (the page and everything else load as usual). */
const breakSends = (c: BrowserContext, status?: number) => c.route(SEND, (r) => (!isSend(r) ? r.fallback() : status ? r.fulfill({ status, contentType: 'application/json', body: '{}' }) : r.abort('connectionfailed')))

async function pair(browser: Browser, testInfo: TestInfo): Promise<{ alice: Seat; bob: Seat }> {
  await startServer()
  const a = await makeMember('Alice')
  const b = await makeMember('Bob')
  made.push(a, b)
  await chatWith(a.token, b.id)
  const alice = await openMember(browser, testInfo, a)
  const bob = await openMember(browser, testInfo, b)
  await openChatWith(alice.page, b.name)
  await expect(alice.page.getByRole('heading', { name: b.name, level: 1 })).toBeVisible()
  await openChatWith(bob.page, a.name)
  await expect(bob.page.getByRole('heading', { name: a.name, level: 1 })).toBeVisible()
  return { alice, bob }
}

test('written offline: shown as sending with the banner, then arrives once and in order when the connection is back', { tag: '@smoke' }, async ({ browser }, testInfo) => {
  const { alice, bob } = await pair(browser, testInfo)
  try {
    await alice.context.setOffline(true)
    await expect(banner(alice.page)).toBeVisible()
    for (const text of ['one', 'two', 'three']) await write(alice.page, text)
    await expect(bubbles(alice.page)).toHaveText(['one', 'two', 'three'])
    await expect(alice.page.getByText('Sending…')).toHaveCount(3)
    await expect(bubbles(bob.page)).toHaveCount(0)

    await alice.context.setOffline(false)
    await expect(bubbles(bob.page)).toHaveText(['one', 'two', 'three'])
    await expect(alice.page.getByText('Sending…')).toHaveCount(0)
    await expect(banner(alice.page)).toHaveCount(0)
    await alice.page.waitForTimeout(1500) // a duplicate would show up late
    expect(await bubbleTexts(alice.page)).toEqual(['one', 'two', 'three'])
    expect(await bubbleTexts(bob.page)).toEqual(['one', 'two', 'three'])
    expect(await stored(alice.page, alice.member.id)).toBeNull()
  } finally {
    await closeAll(alice, bob)
  }
})

test('kept on this device: survives a reload while the server is unreachable, then goes out once', async ({ browser }, testInfo) => {
  const { alice, bob } = await pair(browser, testInfo)
  try {
    await breakSends(alice.context)
    await write(alice.page, 'before reload')
    await write(alice.page, 'second')
    await expect(alice.page.getByText('Sending…')).toHaveCount(2)
    const raw = await stored(alice.page, alice.member.id)
    expect(raw).toContain('before reload')
    expect(raw).not.toMatch(/eyJ|token/i) // message text only, never a token

    await alice.page.reload()
    await expect(bubbles(alice.page)).toHaveText(['before reload', 'second'])
    await expect(alice.page.getByText('Sending…')).toHaveCount(2)
    await expect(banner(alice.page)).toBeVisible() // the server can't be reached for sends

    await alice.context.unroute(SEND)
    await expect(bubbles(bob.page)).toHaveText(['before reload', 'second'])
    await expect(alice.page.getByText('Sending…')).toHaveCount(0)
    await alice.page.waitForTimeout(1500)
    expect(await bubbleTexts(bob.page)).toEqual(['before reload', 'second'])
    expect(await stored(alice.page, alice.member.id)).toBeNull()
  } finally {
    await closeAll(alice, bob)
  }
})

test('a message the server refuses (400) shows Not sent with Retry and Delete; neither is sent behind your back', async ({ browser }, testInfo) => {
  const { alice, bob } = await pair(browser, testInfo)
  try {
    await breakSends(alice.context, 400)
    await write(alice.page, 'refused')
    const alert = alice.page.getByRole('alert').filter({ hasText: 'Not sent' })
    await expect(alert).toBeVisible()
    await write(alice.page, 'also refused')
    await expect(alice.page.getByRole('alert').filter({ hasText: 'Not sent' })).toHaveCount(2)
    await alice.page.reload()
    await expect(alice.page.getByRole('alert').filter({ hasText: 'Not sent' })).toHaveCount(2) // still there after a reload

    // Retry goes round again with the same message, and fails the same way.
    await alice.page.getByRole('button', { name: /Retry sending: refused/ }).click()
    await expect(alice.page.getByRole('alert').filter({ hasText: 'Not sent' })).toHaveCount(2)
    // Delete removes it for good.
    await alice.page.getByRole('button', { name: /Delete unsent message: also refused/ }).click()
    await expect(bubbles(alice.page)).toHaveText(['refused'])
    await expect(alice.page.getByRole('button', { name: /Delete unsent message/ })).toHaveCount(1)
    expect(await stored(alice.page, alice.member.id)).not.toContain('also refused')

    // The reason goes away: Retry now sends it.
    await alice.context.unroute(SEND)
    await alice.page.getByRole('button', { name: /Retry sending: refused/ }).click()
    await expect(bubbles(bob.page)).toHaveText(['refused'])
    await expect(alice.page.getByRole('alert').filter({ hasText: 'Not sent' })).toHaveCount(0)
    expect(await stored(alice.page, alice.member.id)).toBeNull()
  } finally {
    await closeAll(alice, bob)
  }
})

test('two tabs of the same person never send the same unsent message twice', async ({ browser }, testInfo) => {
  const { alice, bob } = await pair(browser, testInfo)
  const tab2 = await alice.context.newPage()
  try {
    await tab2.goto(alice.page.url())
    await expect(tab2.getByRole('heading', { name: bob.member.name, level: 1 })).toBeVisible()
    await breakSends(alice.context)
    await write(alice.page, 'a1')
    await write(tab2, 'b1')
    await write(alice.page, 'a2')
    await write(tab2, 'b2')
    await expect(tab2.getByText('Sending…')).toHaveCount(4) // each tab shows all four: one shared list

    // Slow answers make a double send easy to see: count every send by its client_id.
    const sends: string[] = []
    await alice.context.unroute(SEND)
    await alice.context.route(SEND, async (r) => {
      if (!isSend(r)) return r.fallback()
      sends.push(JSON.parse(r.request().postData() ?? '{}').client_id)
      await new Promise((ok) => setTimeout(ok, 400))
      await r.fallback()
    })
    await expect(bubbles(bob.page)).toHaveCount(4, { timeout: 30_000 })
    await alice.page.waitForTimeout(2500)
    expect(await bubbleTexts(bob.page)).toEqual(['a1', 'b1', 'a2', 'b2']) // the order they were written, whichever tab wrote them
    expect(await bubbleTexts(alice.page)).toEqual(['a1', 'b1', 'a2', 'b2'])
    expect(await bubbleTexts(tab2)).toEqual(['a1', 'b1', 'a2', 'b2'])
    expect(sends).toHaveLength(4)
    expect(new Set(sends).size).toBe(4)
  } finally {
    await closeAll(alice, bob)
  }
})
