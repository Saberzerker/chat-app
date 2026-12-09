import { expect, test, type Locator, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { chatWith, openChatWith, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'

// S3-10: on a phone the message menu opens by a long press (a real touch, sent through CDP; a mouse press never counts).
// Runs in the 390px project only. Fresh people only.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

const row = (page: Page, text: string) => page.locator('li[data-id]', { hasText: text })
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Message actions' })

/** One finger on the message: down, held for `ms`, then moved by `dx` and lifted. */
async function touch(cdp: { send: (method: string, params: object) => Promise<unknown> }, target: Locator, ms: number, dx = 0) {
  const box = await target.boundingBox()
  if (!box) throw new Error('no box for the message')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await new Promise((r) => setTimeout(r, ms))
  if (dx) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test('a long press opens the message menu on the phone; a tap or a scroll does not', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob] = await Promise.all([makeMember('Ana'), makeMember('Bob')])
  made.push(ana, bob)
  await chatWith(ana.token, bob.id)
  const a = await openMember(browser, testInfo, ana)
  try {
    await openChatWith(a.page, bob.name)
    await write(a.page, 'press me')
    const msg = row(a.page, 'press me')
    await expect(msg).toBeVisible()
    const cdp = await a.context.newCDPSession(a.page)

    // a quick tap: no menu
    await touch(cdp, msg, 80)
    await expect(sheet(a.page)).toHaveCount(0)

    // a press that moves is a scroll: no menu
    await touch(cdp, msg, 700, 60)
    await expect(sheet(a.page)).toHaveCount(0)

    // a long press: the message lifts above the scrim and the sheet shows Copy, Edit and Delete for her own message
    await touch(cdp, msg, 700)
    await expect(sheet(a.page)).toBeVisible()
    await expect(a.page.locator('.msg-lift')).toContainText('press me')
    await expect(sheet(a.page).getByRole('menuitem', { name: 'Copy' })).toBeVisible()
    await expect(sheet(a.page).getByRole('menuitem', { name: 'Edit' })).toBeVisible()
    await expect(sheet(a.page).getByRole('menuitem', { name: 'Delete' })).toBeVisible()

    // Edit from the sheet starts editing in the box
    await sheet(a.page).getByRole('menuitem', { name: 'Edit' }).click()
    await expect(sheet(a.page)).toHaveCount(0)
    await expect(a.page.locator('.edit-bar')).toBeVisible()
    await expect(a.page.getByRole('textbox')).toHaveValue('press me')
  } finally {
    await a.context.close()
  }
})
