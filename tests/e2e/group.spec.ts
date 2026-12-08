import { expect, test, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { api, bubbles, chatWith, composer, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { expectInApp } from '../support/ui'

// S3-5: New group (picking, naming) and the group chat (sender names, system lines, live list and chat). Fresh people only.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

const CHAT_URL = /\/chats\/[0-9a-f-]{36}$/
// Set SHOTS to a folder to also save screenshots of the screens (named by project, so 1440 and 390 sit side by side).
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${page.viewportSize()!.width}.png` }) : undefined)
const msgs = (page: Page) => page.getByRole('region', { name: 'Messages' })
const settled = (page: Page) => page.locator('.nc-results[aria-busy="false"]')

/** Picks people in the open New group dialog by their full unique names. */
async function pick(page: Page, ...people: Member[]) {
  for (const p of people) {
    await page.getByRole('textbox', { name: 'Search people' }).fill(p.name)
    const row = settled(page).locator('label.ng-row', { hasText: p.name })
    await expect(row).toBeVisible()
    await row.click() // the whole row is the checkbox's label, as for a real person
    await expect(page.getByRole('button', { name: `Remove ${p.name}` })).toBeVisible()
  }
}

test('three people: one makes a group, all chat live, names and system lines show', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob, cy] = await Promise.all([makeMember('Ana'), makeMember('Bob'), makeMember('Cy')])
  made.push(ana, bob, cy)
  await chatWith(ana.token, bob.id) // Ana already has a 1-1 with Bob, and none with Cy
  const a = await openMember(browser, testInfo, ana)
  const b = await openMember(browser, testInfo, bob)
  const c = await openMember(browser, testInfo, cy)
  try {
    await expectInApp(a.page)
    await a.page.getByRole('button', { name: 'New', exact: true }).click()
    await a.page.getByRole('menuitem', { name: /New group/ }).click()
    const dialog = a.page.getByRole('dialog', { name: 'New group' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: /Continue/ })).toBeDisabled()
    await expect(dialog.getByRole('heading', { name: 'People you chat with' })).toBeVisible()
    await expect(dialog.getByRole('checkbox')).toHaveCount(1)
    await expect(dialog.getByRole('checkbox', { name: new RegExp(bob.name) })).toBeVisible()
    await pick(a.page, bob, cy)
    await expect(dialog.getByText('2 selected')).toBeVisible()
    await shot(a.page, '301-pick-members')
    // a chip can be removed and the person picked again
    await a.page.getByRole('button', { name: `Remove ${cy.name}` }).click()
    await expect(dialog.getByText('1 selected')).toBeVisible()
    await expect(a.page.getByRole('button', { name: `Remove ${bob.name}` })).toBeFocused() // the keyboard stays in the dialog
    await pick(a.page, cy)
    await dialog.getByRole('button', { name: 'Continue' }).click()

    await expect(dialog.getByRole('button', { name: 'Create group' })).toBeDisabled() // a name is needed
    await dialog.getByRole('textbox', { name: 'Group name' }).fill('Weekend build')
    await expect(dialog.getByText('3 members')).toBeVisible()
    await shot(a.page, '302-name-it')
    await dialog.getByRole('button', { name: 'Create group' }).click()
    await expect(a.page).toHaveURL(CHAT_URL)
    await expect(a.page.getByRole('heading', { name: 'Weekend build', level: 1 })).toBeVisible()
    await expect(a.page.getByText('3 members')).toBeVisible()
    await expect(msgs(a.page).getByText('You created the group.')).toBeVisible()

    // Bob and Cy have the group in their list without reloading, with the system line as its newest line
    for (const p of [b.page, c.page]) {
      const row = p.getByRole('link', { name: /Weekend build/ })
      await expect(row).toBeVisible()
      await expect(row).toContainText(`${ana.name} created the group.`)
    }
    await b.page.getByRole('link', { name: /Weekend build/ }).click()
    await c.page.getByRole('link', { name: /Weekend build/ }).click()
    await expect(msgs(b.page).getByText(`${ana.name} created the group.`)).toBeVisible()

    await write(a.page, 'Who has the cord?')
    await expect(b.page.locator('.msg-bubble', { hasText: 'Who has the cord?' })).toBeVisible()
    await expect(b.page.locator('.msg-sender', { hasText: ana.name })).toBeVisible()
    await write(b.page, 'I do')
    await write(c.page, 'Me too')
    for (const p of [a.page, b.page, c.page]) {
      await expect(bubbles(p)).toHaveText([/Who has the cord\?$/, /I do$/, /Me too$/]) // others' bubbles start with a name
    }
    await expect(a.page.locator('.msg-sender')).toHaveText([bob.name, cy.name]) // never one's own name, and one name per run
    await expect(b.page.locator('.msg-sender')).toHaveText([ana.name, cy.name])

    await shot(b.page, 'group-chat')
    // a rename arrives live as a system line, and the header follows
    await api(ana.token, 'PATCH', `/conversations/${new URL(a.page.url()).pathname.split('/').pop()}`, { name: 'Weekend crew' })
    await expect(msgs(b.page).getByText(`${ana.name} renamed the group to “Weekend crew”.`)).toBeVisible()
    await expect(b.page.getByRole('heading', { name: 'Weekend crew', level: 1 })).toBeVisible()
    await expect(composer(b.page)).toBeVisible()
    await expect(composer(b.page)).toHaveAttribute('placeholder', 'Message the group')
    await shot(b.page, 'group-renamed')
  } finally {
    await Promise.all([a.context.close(), b.context.close(), c.context.close()])
  }
})

test('keyboard only: pick with Space, Continue, name, Enter creates', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob] = await Promise.all([makeMember('Ana'), makeMember('Bob')])
  made.push(ana, bob)
  const { page, context } = await openMember(browser, testInfo, ana)
  try {
    const newButton = page.getByRole('button', { name: 'New', exact: true })
    for (let i = 0; i < 12 && !(await newButton.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await page.keyboard.press('g')
    const dialog = page.getByRole('dialog', { name: 'New group' })
    await expect(dialog).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Search people' })).toBeFocused()
    await page.keyboard.type(bob.name)
    const box = settled(page).getByRole('checkbox', { name: new RegExp(bob.name) })
    await expect(box).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(box).toBeFocused()
    await page.keyboard.press('Space')
    await expect(box).toBeChecked()
    await page.getByRole('button', { name: 'Continue' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('textbox', { name: 'Group name' })).toBeFocused()
    await page.keyboard.type('Two of us')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(CHAT_URL)
    await expect(page.getByRole('heading', { name: 'Two of us', level: 1 })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } finally {
    await context.close()
  }
})
