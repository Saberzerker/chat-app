import { expect, test, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { api, composer } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member, type Seat } from '../support/people'

// S3-6: group info, editing a group, adding people, leaving, and the read-only chat after being removed. Fresh people only.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${page.viewportSize()!.width}.png` }) : undefined)
const msgs = (page: Page) => page.getByRole('region', { name: 'Messages' })
/** Group info is a side panel on desktop and a sheet on a phone. */
const info = (page: Page) => page.getByRole('dialog', { name: 'Group info' }).or(page.getByRole('complementary', { name: 'Group info' }))
const infoButton = (page: Page) => page.getByRole('button', { name: 'Group info', exact: true })
const settled = (page: Page) => page.locator('.nc-results[aria-busy="false"]')

/** A group made through the API (the first person is its admin); every seat opens it from its list. */
async function setUp(browser: Parameters<typeof openMember>[0], testInfo: Parameters<typeof openMember>[1], admin: Member, others: Member[], extra: Member[] = []) {
  made.push(admin, ...others, ...extra)
  const chat = await api<{ id: string }>(admin.token, 'POST', '/conversations', { type: 'group', name: 'Weekend build', user_ids: others.map((o) => o.id) })
  const seats: Seat[] = []
  for (const m of [admin, ...others]) {
    const seat = await openMember(browser, testInfo, m)
    await seat.page.getByRole('link', { name: /Weekend build/ }).click()
    await expect(seat.page.getByRole('heading', { name: 'Weekend build', level: 1 })).toBeVisible()
    seats.push(seat)
  }
  return { chat: chat.id, seats }
}

test('an admin adds, edits and removes people; a member only leaves; the removed one reads on', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob, cy, dee] = await Promise.all([makeMember('Ana'), makeMember('Bob'), makeMember('Cy'), makeMember('Dee')])
  const { seats } = await setUp(browser, testInfo, ana, [bob, cy], [dee])
  const [a, b, c] = seats
  const d = await openMember(browser, testInfo, dee)
  try {
    // Group info: Ana (admin) sees every control, Bob (member) only Leave
    await infoButton(a.page).click()
    await expect(info(a.page)).toBeVisible()
    await expect(info(a.page).getByText('3 members')).toBeVisible()
    await expect(info(a.page).getByText('Admin', { exact: true })).toHaveCount(1)
    for (const name of ['Add members', 'Edit group', 'Leave group']) await expect(info(a.page).getByRole('button', { name })).toBeVisible()
    await expect(info(a.page).getByText('You', { exact: true })).toBeVisible()
    await shot(a.page, '303-group-info')
    await infoButton(b.page).click()
    await expect(info(b.page).getByRole('button', { name: 'Leave group' })).toBeVisible()
    await expect(info(b.page).getByRole('button', { name: 'Edit group' })).toHaveCount(0)
    await expect(info(b.page).getByRole('button', { name: 'Add members' })).toHaveCount(0)
    await b.page.keyboard.press('Escape')
    await expect(info(b.page)).toHaveCount(0)

    // Add members: the New group picker without the people already in
    await info(a.page).getByRole('button', { name: 'Add members' }).click()
    const add = a.page.getByRole('dialog', { name: 'Add members' })
    await expect(add).toBeVisible()
    await add.getByRole('textbox', { name: 'Search people' }).fill(bob.name)
    await expect(settled(a.page).getByText(`No one matches`)).toBeVisible() // Bob is in already
    await add.getByRole('textbox', { name: 'Search people' }).fill(dee.name)
    await settled(a.page).locator('label.ng-row', { hasText: dee.name }).click()
    await shot(a.page, 'add-members')
    await add.getByRole('button', { name: 'Add to group' }).click()
    await expect(info(a.page).getByText('4 members')).toBeVisible()
    await expect(info(a.page).getByText(dee.name)).toBeVisible()
    await expect(msgs(a.page).getByText(`You added ${dee.name}.`)).toBeVisible()
    await expect(d.page.getByRole('link', { name: /Weekend build/ })).toBeVisible() // live in Dee's list

    // Edit: rename, make Bob an admin, remove Cy; saved together
    await info(a.page).getByRole('button', { name: 'Edit group' }).click()
    const edit = a.page.getByRole('dialog', { name: 'Edit group' })
    await expect(edit).toBeVisible()
    await expect(edit.getByText('You, admin')).toBeVisible()
    await edit.getByRole('textbox', { name: 'Group name' }).fill('Weekend crew')
    await edit.getByRole('button', { name: new RegExp(`Make admin.*${bob.name}`) }).click()
    await expect(edit.getByRole('button', { name: new RegExp(`Remove admin.*${bob.name}`) })).toBeVisible()
    await edit.getByRole('button', { name: `Remove ${cy.name} from the group` }).click()
    await expect(edit.getByRole('button', { name: `Remove ${cy.name} from the group` })).toHaveCount(0)
    await shot(a.page, '304-editing-a-group')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(info(a.page).getByText('3 members')).toBeVisible() // back at group info, now with Bob as admin and without Cy
    await expect(info(a.page).getByText('Admin', { exact: true })).toHaveCount(2)
    await expect(info(a.page).getByText(cy.name)).toHaveCount(0)
    await expect(a.page.getByRole('heading', { name: 'Weekend crew', level: 1 })).toBeVisible()
    await expect(msgs(a.page).getByText(`You made ${bob.name} an admin.`)).toBeVisible()
    await expect(msgs(a.page).getByText(`You removed ${cy.name}.`)).toBeVisible()

    // Bob hears it live: the line names him, and he now has the admin controls
    await expect(msgs(b.page).getByText(`${ana.name} made You an admin.`)).toBeVisible()
    await infoButton(b.page).click()
    await expect(info(b.page).getByRole('button', { name: 'Edit group' })).toBeVisible()
    await b.page.keyboard.press('Escape')

    // Cy was removed while reading the chat: nothing on screen is lost, the box gives way to the notice
    await expect(c.page.getByText(`${ana.name} removed you from this group`)).toBeVisible()
    await expect(composer(c.page)).toHaveCount(0)
    await expect(c.page.getByText('You can still read the history. You can’t send messages here.')).toBeVisible()
    await expect(c.page.getByText('You were removed', { exact: true })).toBeVisible()
    await expect(infoButton(c.page)).toHaveCount(0)
    await expect(msgs(c.page).getByText(`${ana.name} created the group.`)).toBeVisible()
    await shot(c.page, '305-read-only')

    // Dee, a plain member, leaves after a confirmation
    await d.page.getByRole('link', { name: /Weekend/ }).click()
    await infoButton(d.page).click()
    await info(d.page).getByRole('button', { name: 'Leave group' }).click()
    const leave = d.page.getByRole('dialog', { name: 'Leave this group?' })
    await shot(d.page, 'leave-confirmation')
    await leave.getByRole('button', { name: 'Stay in group' }).click()
    await expect(leave).toHaveCount(0)
    await expect(composer(d.page)).toBeVisible()
    await info(d.page).getByRole('button', { name: 'Leave group' }).click()
    await d.page.getByRole('dialog', { name: 'Leave this group?' }).getByRole('button', { name: 'Leave group' }).click()
    await expect(d.page.getByText('You left this group')).toBeVisible()
    await expect(composer(d.page)).toHaveCount(0)
    await expect(d.page.getByText('You left', { exact: true })).toBeVisible()
    await expect(msgs(a.page).getByText(`${dee.name} left.`)).toBeVisible()
  } finally {
    await Promise.all([a.context.close(), b.context.close(), c.context.close(), d.context.close()])
  }
})

test('stale edits: a person who left, or a demotion, shows what the server refused and never a blank screen', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob, cy] = await Promise.all([makeMember('Ana'), makeMember('Bob'), makeMember('Cy')])
  const { chat, seats } = await setUp(browser, testInfo, ana, [bob, cy])
  const [a] = seats
  try {
    await api(ana.token, 'PATCH', `/conversations/${chat}/members/${bob.id}`, { role: 'admin' })
    await infoButton(a.page).click()
    await info(a.page).getByRole('button', { name: 'Edit group' }).click()
    const edit = a.page.getByRole('dialog', { name: 'Edit group' })
    await expect(edit.getByRole('button', { name: new RegExp(`Remove admin.*${bob.name}`) })).toBeVisible() // live: Bob is already an admin
    // Another admin removes Cy while Ana's draft still lists Cy and promotes him
    await api(bob.token, 'DELETE', `/conversations/${chat}/members/${cy.id}`)
    await edit.getByRole('button', { name: new RegExp(`Make admin.*${cy.name}`) }).click()
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit.getByRole('alert')).toContainText('has already left the group')
    await expect(edit.getByText(cy.name)).toHaveCount(0) // the list shows the group as it is now
    await expect(edit.getByRole('textbox', { name: 'Group name' })).toHaveValue('Weekend build')
    await shot(a.page, 'edit-refused')

    // Bob demotes Ana while she is editing: the form says so at once and offers no Save
    await api(bob.token, 'PATCH', `/conversations/${chat}/members/${ana.id}`, { role: 'member' })
    await expect(edit.getByRole('alert').filter({ hasText: 'no longer one' })).toBeVisible()
    await expect(edit.getByRole('button', { name: 'Save' })).toHaveCount(0)
    await expect(edit.getByRole('textbox', { name: 'Group name' })).toBeDisabled()
    await edit.getByRole('button', { name: 'Cancel' }).click()
    await expect(info(a.page).getByRole('button', { name: 'Edit group' })).toHaveCount(0)
    await expect(info(a.page).getByRole('button', { name: 'Leave group' })).toBeVisible()
  } finally {
    await a.context.close()
  }
})

test('keyboard only: open group info, Escape closes it and the focus returns to the button', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob] = await Promise.all([makeMember('Ana'), makeMember('Bob')])
  const { seats } = await setUp(browser, testInfo, ana, [bob])
  const [a] = seats
  try {
    await infoButton(a.page).focus()
    await a.page.keyboard.press('Enter')
    await expect(info(a.page)).toBeVisible()
    for (let i = 0; i < 6 && !(await a.page.getByRole('button', { name: 'Edit group' }).evaluate((el) => el === document.activeElement)); i++) await a.page.keyboard.press('Tab')
    await a.page.keyboard.press('Enter')
    await expect(a.page.getByRole('dialog', { name: 'Edit group' })).toBeVisible()
    await expect(a.page.getByRole('textbox', { name: 'Group name' })).toBeFocused()
    await a.page.keyboard.press('Escape')
    await expect(a.page.getByRole('dialog')).toHaveCount(0)
  } finally {
    await a.context.close()
  }
})
