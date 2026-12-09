import { expect, test, type Page } from '@playwright/test'
import { API_PORT, startServer } from '../support/server'
import { chatWith, composer, openChatWith, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'

// S3-10: edit within the hour shows "edited" for both; delete removes the message for everyone and from the server.
// The menu is opened from the keyboard (Enter on a message), which both widths share. Fresh people only.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

const row = (page: Page, text: string) => page.locator('li[data-id]', { hasText: text })

async function openMenu(page: Page, text: string) {
  await row(page, text).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Message actions' })).toBeVisible()
}

test('edit shows "edited" for both; delete removes the message for everyone and from the server', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob] = await Promise.all([makeMember('Ana'), makeMember('Bob')])
  made.push(ana, bob)
  await chatWith(ana.token, bob.id)
  const a = await openMember(browser, testInfo, ana)
  const b = await openMember(browser, testInfo, bob)
  try {
    await openChatWith(a.page, bob.name)
    await openChatWith(b.page, ana.name)
    await write(a.page, 'first draft')
    await expect(b.page.locator('.msg-bubble', { hasText: 'first draft' })).toBeVisible()

    // edit in place: the box holds the text, Save sends the change
    await openMenu(a.page, 'first draft')
    await a.page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(a.page.locator('.edit-bar')).toBeVisible()
    await expect(composer(a.page)).toHaveValue('first draft')
    await composer(a.page).fill('final draft')
    await a.page.getByRole('button', { name: 'Save' }).click()
    await expect(a.page.locator('.edit-bar')).toHaveCount(0)
    for (const p of [a.page, b.page]) {
      const bubble = p.locator('li[data-id]', { hasText: 'final draft' })
      await expect(bubble).toBeVisible()
      await expect(bubble.locator('.msg-edited')).toHaveText('edited')
    }

    // delete for everyone: asks first, then the message is gone on both screens and on the server
    await write(a.page, 'delete me')
    await expect(b.page.locator('.msg-bubble', { hasText: 'delete me' })).toBeVisible()
    await openMenu(a.page, 'delete me')
    await a.page.getByRole('menuitem', { name: 'Delete' }).click()
    const dialog = a.page.getByRole('dialog', { name: 'Delete this message?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Delete message' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(a.page.locator('.msg-bubble', { hasText: 'delete me' })).toHaveCount(0)
    await expect(b.page.locator('.msg-bubble', { hasText: 'delete me' })).toHaveCount(0)
    await expect(b.page.locator('.msg-bubble', { hasText: 'final draft' })).toHaveCount(1)

    const chat = new URL(b.page.url()).pathname.split('/').pop()
    const list = await fetch(`http://127.0.0.1:${API_PORT}/api/v1/conversations/${chat}/messages`, { headers: { Authorization: `Bearer ${bob.token}` } })
    expect(await list.text()).not.toContain('delete me')
  } finally {
    await Promise.all([a.context.close(), b.context.close()])
  }
})
