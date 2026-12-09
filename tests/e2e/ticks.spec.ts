import { expect, test, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { chatWith, composer, openChatWith, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'

// S3-10: one message's ticks go sent, delivered, read, in two browsers. Fresh people only.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

// The tick on the newest message, found by its accessible name (as screen readers announce it).
const tick = (page: Page, name: 'Sent' | 'Delivered' | 'Read') => page.locator('.msgs').getByRole('img', { name, exact: true })

test('ticks go sent, delivered, read across two browsers', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob] = await Promise.all([makeMember('Ana'), makeMember('Bob')])
  made.push(ana, bob)
  await chatWith(ana.token, bob.id)
  const a = await openMember(browser, testInfo, ana)
  try {
    await openChatWith(a.page, bob.name)
    await write(a.page, 'ticks')
    await expect(tick(a.page, 'Sent')).toBeVisible() // Bob has no app open yet

    const b = await openMember(browser, testInfo, bob)
    try {
      await expect(tick(a.page, 'Delivered')).toBeVisible() // on Bob's device, not read
      await expect(tick(a.page, 'Read')).toHaveCount(0)

      await openChatWith(b.page, ana.name)
      await expect(tick(a.page, 'Read')).toBeVisible()
      await expect(composer(b.page)).toBeVisible()
    } finally {
      await b.context.close()
    }
  } finally {
    await a.context.close()
  }
})
