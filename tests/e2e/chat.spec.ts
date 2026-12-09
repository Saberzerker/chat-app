import { expect, test } from '@playwright/test'
import { bubbles, bubbleTexts, chatWith, closeAll, composer, openChatWith, rowFor, sayVia, seedMessages, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { startServer } from '../support/server'

// Real Edge (two separate windows for two people), the Vite dev server, the real test server and the local Supabase:
// messages travel through Realtime for real. Each test makes its own people, so tests can run side by side.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

test('two people chat live: in order, each message once, and the list follows', { tag: '@smoke' }, async ({ browser }, testInfo) => {
  await startServer()
  const alice0 = await makeMember('Alice')
  const bob0 = await makeMember('Bob')
  made.push(alice0, bob0)
  await chatWith(alice0.token, bob0.id)
  const alice = await openMember(browser, testInfo, alice0)
  const bob = await openMember(browser, testInfo, bob0)
  try {
    await openChatWith(alice.page, bob0.name)
    await expect(alice.page.getByRole('heading', { name: bob0.name, level: 1 })).toBeVisible()
    await expect(alice.page.getByText('This is the start of your chat')).toBeVisible()

    // Alice writes. Bob is on his chat list: the chat shows the message, with one unread.
    await write(alice.page, 'hello from Alice')
    await expect(bubbles(alice.page)).toHaveText(['hello from Alice'])
    await expect(alice.page.getByText('Sending…')).toHaveCount(0) // saved
    await expect(rowFor(bob.page, alice0.name)).toContainText('hello from Alice')
    await expect(rowFor(bob.page, alice0.name).getByText('1 unread message')).toBeAttached()

    // Bob opens the chat: the unread clears on his screen and the message is there.
    await openChatWith(bob.page, alice0.name)
    await expect(bubbles(bob.page)).toHaveText(['hello from Alice'])
    if (testInfo.project.name === '1440px') await expect(rowFor(bob.page, alice0.name).getByText('unread')).toHaveCount(0)

    // Both write at once, several each. Everyone ends with the same order, each message once.
    await Promise.all([
      (async () => { for (const n of [1, 2, 3, 4]) await write(alice.page, `alice ${n}`) })(),
      (async () => { for (const n of [1, 2, 3, 4]) await write(bob.page, `bob ${n}`) })(),
    ])
    await expect(bubbles(alice.page)).toHaveCount(9)
    await expect(bubbles(bob.page)).toHaveCount(9)
    const [a, b] = [await bubbleTexts(alice.page), await bubbleTexts(bob.page)]
    expect(a).toEqual(b)
    expect(new Set(a).size).toBe(9)
    expect(a.filter((t) => t.startsWith('alice'))).toEqual(['alice 1', 'alice 2', 'alice 3', 'alice 4'])
    expect(a.filter((t) => t.startsWith('bob'))).toEqual(['bob 1', 'bob 2', 'bob 3', 'bob 4'])
    await expect(alice.page.getByText(/Sending…|Not sent/)).toHaveCount(0)

    // Message text is text: newlines kept, links not clickable, long words wrap, each message sets its own direction.
    const long = 'x'.repeat(400)
    await write(bob.page, `line one\nline two https://example.com/a?b=1 مرحبا ${long}`)
    const last = bubbles(alice.page).last()
    await expect(last).toContainText('line two')
    expect(await last.innerText()).toContain('line one\nline two')
    await expect(last).toHaveAttribute('dir', 'auto')
    await expect(last.locator('a')).toHaveCount(0)
    expect(await alice.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await last.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(alice.page.getByRole('heading', { name: bob0.name, level: 1 })).toBeVisible()
  } finally {
    await closeAll(alice, bob)
  }
})

test('a long chat: older messages load as you scroll back, in order, and the view stays put', async ({ browser }, testInfo) => {
  await startServer()
  const at0 = await makeMember('Alice')
  const bt0 = await makeMember('Bob')
  made.push(at0, bt0)
  const chat = await chatWith(at0.token, bt0.id)
  await seedMessages(chat, [at0.token, bt0.token], 130)
  const alice = await openMember(browser, testInfo, at0)
  try {
    await alice.page.goto(`/chats/${chat}`)
    await expect(bubbles(alice.page).last()).toHaveText('msg 130')
    await expect(bubbles(alice.page)).toHaveCount(50) // the newest page: 81 to 130
    const msgs = alice.page.getByRole('region', { name: 'Messages' })
    expect(await msgs.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(5) // opened at the bottom

    // Go to the top: the next page loads by itself. The message we were looking at must not move.
    for (const [loaded, oldest] of [[100, 'msg 31'], [130, 'msg 1']] as const) {
      await msgs.evaluate((el) => (el.scrollTop = 0))
      const watched = bubbles(alice.page).first()
      const before = await watched.evaluate((el) => ({ text: el.textContent, top: el.getBoundingClientRect().top }))
      await expect(bubbles(alice.page)).toHaveCount(loaded)
      const after = await bubbles(alice.page).filter({ hasText: new RegExp(`^${before.text}$`) }).evaluate((el) => el.getBoundingClientRect().top)
      expect(Math.abs(after - before.top)).toBeLessThan(3)
      await expect(bubbles(alice.page).first()).toHaveText(oldest)
    }
    const all = await bubbleTexts(alice.page)
    expect(all).toEqual(Array.from({ length: 130 }, (_, i) => `msg ${i + 1}`)) // every message once, in order, nothing missing
    await expect(alice.page.getByText('Loading earlier messages…')).toHaveCount(0)

    // Reading old messages while a new one arrives: the view does not move, a Latest button appears; it takes you down.
    await msgs.evaluate((el) => (el.scrollTop = 200))
    const top = await msgs.evaluate((el) => el.scrollTop)
    await sayVia(bt0.token, chat, 'msg 131')
    const latest = alice.page.getByRole('button', { name: /Latest/ })
    await expect(latest).toBeVisible()
    await expect(latest).toContainText('1')
    expect(await msgs.evaluate((el) => el.scrollTop)).toBe(top)
    await latest.click()
    await expect(bubbles(alice.page).last()).toHaveText('msg 131')
    await expect(bubbles(alice.page).last()).toBeInViewport()
    await expect(latest).toHaveCount(0)
  } finally {
    await closeAll(alice)
  }
})

test('a message from someone new appears in the list at the top, with an unread count', async ({ browser }, testInfo) => {
  await startServer()
  const alice0 = await makeMember('Alice')
  const bob0 = await makeMember('Bob')
  const stranger = await makeMember('Stranger')
  made.push(alice0, bob0, stranger)
  // Bob already has a chat with Alice, with a message, so it is in her list before the stranger writes.
  await sayVia(bob0.token, await chatWith(bob0.token, alice0.id), 'Hi Alice')
  const alice = await openMember(browser, testInfo, alice0)
  try {
    await expect(rowFor(alice.page, bob0.name)).toBeVisible()
    // The stranger's profile is made by their first call (in makeMember), then they write to Alice.
    const chat = await chatWith(stranger.token, alice0.id)
    await sayVia(stranger.token, chat, 'Hi Alice, we have not met')
    const first = alice.page.getByRole('list').getByRole('listitem').first()
    await expect(first).toContainText('Hi Alice, we have not met')
    await expect(first.getByText('1 unread message')).toBeAttached()
    await expect(alice.page.getByRole('list').getByRole('listitem')).toHaveCount(2) // the new chat and Bob's

    // Another message from Bob moves his chat to the top, the new one goes down.
    await sayVia(bob0.token, await chatWith(bob0.token, alice0.id), 'Bob here')
    await expect(alice.page.getByRole('list').getByRole('listitem').first()).toContainText('Bob here')
  } finally {
    await closeAll(alice)
  }
})

test('the box: Enter sends and Shift+Enter adds a line on a computer; too long is said, and not sent', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== '1440px', 'a phone keyboard has its own Send key')
  await startServer()
  const alice0 = await makeMember('Alice')
  const bob0 = await makeMember('Bob')
  made.push(alice0, bob0)
  await chatWith(alice0.token, bob0.id)
  const alice = await openMember(browser, testInfo, alice0)
  try {
    await openChatWith(alice.page, bob0.name)
    const box = composer(alice.page)
    await box.fill('first')
    await box.press('Shift+Enter')
    await box.pressSequentially('second')
    await expect(box).toHaveValue('first\nsecond')
    const small = await box.evaluate((el) => el.clientHeight)
    await box.press('Enter')
    await expect(bubbles(alice.page).last()).toHaveText('first\nsecond')
    await expect(box).toHaveValue('')
    await expect(box).toBeFocused()

    // grows with the text, up to a limit
    await box.fill(Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n'))
    const grown = await box.evaluate((el) => el.clientHeight)
    expect(grown).toBeGreaterThan(small)
    expect(grown).toBeLessThan(260)
    await box.fill('')

    await box.fill('y'.repeat(4001))
    await expect(alice.page.getByRole('status').filter({ hasText: 'too long' })).toContainText('1 character too long')
    await expect(alice.page.getByRole('button', { name: 'Send' })).toBeDisabled()
    await box.press('Enter')
    await expect(bubbles(alice.page)).toHaveCount(1) // nothing was sent
    await box.fill('y'.repeat(4000))
    await expect(alice.page.getByRole('button', { name: 'Send' })).toBeEnabled()
    await box.press('Enter')
    await expect(bubbles(alice.page)).toHaveCount(2)
  } finally {
    await closeAll(alice)
  }
})
