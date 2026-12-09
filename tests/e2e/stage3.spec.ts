import { expect, test, type Page } from '@playwright/test'
import { API_PORT, startServer } from '../support/server'
import { api, composer, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'

// S3-10: a group of three in two browsers and three: they chat live, then one is removed and cannot read new messages.
// Fresh people only, so this runs in the parallel projects at both widths.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

const msgs = (page: Page) => page.getByRole('region', { name: 'Messages' })

test('@smoke three people use a group; someone removed can no longer read new messages', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob, cy] = await Promise.all([makeMember('Ana'), makeMember('Bob'), makeMember('Cy')])
  made.push(ana, bob, cy)
  const chat = (await api<{ id: string }>(ana.token, 'POST', '/conversations', { type: 'group', name: 'Trio', user_ids: [bob.id, cy.id] })).id
  const a = await openMember(browser, testInfo, ana)
  const b = await openMember(browser, testInfo, bob)
  const c = await openMember(browser, testInfo, cy)
  try {
    for (const seat of [a, b, c]) {
      await seat.page.getByRole('link', { name: /Trio/ }).click()
      await expect(seat.page.getByRole('heading', { name: 'Trio', level: 1 })).toBeVisible()
    }

    // all three talk: each sees the others' messages, with the sender's name
    await write(a.page, 'Hi all')
    await write(b.page, 'Hello Ana')
    await write(c.page, 'Hey')
    for (const seat of [a, b, c]) await expect(seat.page.locator('.msg-bubble')).toHaveText([/Hi all$/, /Hello Ana$/, /Hey$/])
    await expect(b.page.locator('.msg-sender', { hasText: cy.name })).toBeVisible()

    // Ana removes Cy from the group (through the API, as the group info screen does)
    await api(ana.token, 'DELETE', `/conversations/${chat}/members/${cy.id}`)
    await expect(msgs(a.page).getByText(`You removed ${cy.name}.`)).toBeVisible()
    await expect(msgs(b.page).getByText(`${ana.name} removed ${cy.name}.`)).toBeVisible()

    // after the removal: Bob and Ana write; Cy's screen shows the notice and no box, and never the new text
    await write(b.page, 'Only us now')
    await expect(a.page.locator('.msg-bubble', { hasText: 'Only us now' })).toBeVisible()
    await write(a.page, 'Still private')
    await expect(b.page.locator('.msg-bubble', { hasText: 'Still private' })).toBeVisible()
    await expect(c.page.getByText(`${ana.name} removed you from this group`)).toBeVisible()
    await expect(composer(c.page)).toHaveCount(0)
    await expect(c.page.locator('.msg-bubble', { hasText: 'Only us now' })).toHaveCount(0)
    await expect(c.page.locator('.msg-bubble', { hasText: 'Still private' })).toHaveCount(0)
    await expect(c.page.locator('.msg-bubble', { hasText: 'Hello Ana' })).toHaveCount(1) // history is kept

    // The server keeps the history Cy could see, but none of the messages sent after removal.
    const history = await fetch(`http://127.0.0.1:${API_PORT}/api/v1/conversations/${chat}/messages`, { headers: { Authorization: `Bearer ${cy.token}` } })
    expect(history.ok).toBe(true)
    const visible = await history.text()
    expect(visible).toContain('Hello Ana')
    expect(visible).not.toContain('Only us now')
    expect(visible).not.toContain('Still private')
  } finally {
    await Promise.all([a.context.close(), b.context.close(), c.context.close()])
  }
})
