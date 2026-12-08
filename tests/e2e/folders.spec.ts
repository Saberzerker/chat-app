import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { api, chatWith, sayVia } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { startServer } from '../support/server'

// S4-8: folder filters and the archive (A12, A13), through the screens, with fresh people. Both widths run it.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

const shots = process.env.S4_8_SHOTS // a folder: also save screenshots there

test('folders filter the list, archived chats stay archived, and both are private', async ({ browser }, testInfo) => {
  await startServer()
  const [me, ben, cleo] = [await makeMember('Mara'), await makeMember('Ben'), await makeMember('Cleo')]
  made.push(me, ben, cleo)
  const benChat = await chatWith(me.token, ben.id)
  const cleoChat = await chatWith(me.token, cleo.id)
  await sayVia(ben.token, benChat, 'hello from Ben')
  await sayVia(cleo.token, cleoChat, 'hello from Cleo')
  const { page } = await openMember(browser, testInfo, me)
  const row = (name: string) => page.getByRole('link', { name: new RegExp(name) })
  const shot = (name: string) => shots && (mkdirSync(shots, { recursive: true }), page.screenshot({ path: `${shots}/${name}-${testInfo.project.use.viewport!.width}.png` }))

  await expect(row(ben.name)).toBeVisible()
  await expect(row(cleo.name)).toBeVisible()
  await expect(page.getByRole('link', { name: /^Archived/ })).toHaveCount(0)
  await shot('list')

  // New folder: a name and one chat
  await page.getByRole('button', { name: 'New folder' }).click()
  const dialog = page.getByRole('dialog', { name: 'New folder' })
  await expect(dialog.getByRole('button', { name: 'Create folder' })).toBeDisabled()
  await dialog.getByLabel('Folder name').fill('Work')
  await dialog.getByText(ben.name).click() // the row is the label
  await expect(dialog.getByRole('checkbox', { name: new RegExp(ben.name) })).toBeChecked()
  await shot('new-folder')
  await dialog.getByRole('button', { name: 'Create folder' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Work', pressed: true })).toBeVisible()
  await expect(row(ben.name)).toBeVisible()
  await expect(row(cleo.name)).toHaveCount(0)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(row(cleo.name)).toBeVisible()
  await page.getByRole('button', { name: /^Unread/ }).click()
  await expect(row(cleo.name)).toBeVisible()

  // Cleo's chat into the folder, by keyboard: the row's menu, arrow to Work, Enter
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByRole('button', { name: new RegExp(`Options for ${cleo.name}`) }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitemcheckbox', { name: 'Work', checked: false })).toBeFocused()
  await shot('chat-menu')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByRole('button', { name: 'Work' }).click()
  await expect(row(cleo.name)).toBeVisible()
  await expect(row(ben.name)).toBeVisible()

  // Archive Cleo: leaves the list, shows under Archived (1)
  await page.getByRole('button', { name: new RegExp(`Options for ${cleo.name}`) }).click()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await expect(row(cleo.name)).toHaveCount(0)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Archived (1)' })).toBeVisible()

  // A new message does not bring it back (design doc A13)
  await sayVia(cleo.token, cleoChat, 'are you there?')
  await page.getByRole('link', { name: 'Archived (1)' }).click()
  await expect(page).toHaveURL(/\/archived$/)
  await expect(page.getByRole('heading', { name: 'Archived', level: 1 })).toBeVisible()
  await expect(row(cleo.name)).toContainText('are you there?')
  await expect(row(ben.name)).toHaveCount(0)
  await shot('archived')

  // An archived chat opens beside the archived list (phone: full screen, Back returns to it)
  await row(cleo.name).click()
  await expect(page).toHaveURL(/\/archived\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { name: cleo.name, level: 1 })).toBeVisible()
  if (page.viewportSize()!.width >= 760) await expect(row(cleo.name)).toBeVisible()
  else {
    await page.getByRole('link', { name: 'Back to chats' }).click()
    await expect(page).toHaveURL(/\/archived$/)
  }

  // Back to the list: Cleo is still not there
  await page.getByRole('link', { name: 'Back to chats' }).click()
  await expect(row(ben.name)).toBeVisible()
  await expect(row(cleo.name)).toHaveCount(0)

  // Unarchive from the archived screen
  await page.getByRole('link', { name: 'Archived (1)' }).click()
  await page.getByRole('button', { name: new RegExp(`Options for ${cleo.name}`) }).click()
  await page.getByRole('menuitem', { name: 'Unarchive' }).click()
  await expect(page.getByText('No archived chats')).toBeVisible()
  await page.getByRole('link', { name: 'Back to chats' }).click()
  await expect(row(cleo.name)).toBeVisible()
  await expect(page.getByRole('link', { name: /^Archived/ })).toHaveCount(0)

  // Rename and delete the folder: its chats stay
  await page.getByRole('button', { name: 'Work' }).click()
  await page.getByRole('button', { name: 'Options for folder Work' }).click()
  await shot('folder-menu')
  await page.getByRole('menuitem', { name: 'Rename folder' }).click()
  await page.getByLabel('Folder name').fill('Jobs')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Jobs', pressed: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Jobs' }).click()
  await page.getByRole('button', { name: 'Options for folder Jobs' }).click()
  await page.getByRole('menuitem', { name: 'Delete folder' }).click()
  await expect(page.getByRole('dialog', { name: 'Delete “Jobs”?' })).toBeVisible()
  await page.getByRole('button', { name: 'Delete folder' }).click()
  await expect(page.getByRole('button', { name: 'Jobs' })).toHaveCount(0)
  await expect(row(ben.name)).toBeVisible()
  await expect(row(cleo.name)).toBeVisible()
  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByLabel('Folder name').fill('Friends')
  await page.getByRole('button', { name: 'Create folder' }).click()
  await expect(page.getByRole('button', { name: 'Friends', pressed: true })).toBeVisible()
  await expect(page.getByText('Nothing in this folder yet.')).toBeVisible()
  await shot('empty-folder')

  // It all survives a reload, and is private: Ben has no folders and no archive
  await page.reload()
  await expect(page.getByRole('button', { name: 'Friends' })).toBeVisible()
  const theirs = await api<{ folders: { kind: string }[]; archived_count: number }>(ben.token, 'GET', '/folders')
  expect(theirs.folders.filter((f) => f.kind === 'own')).toHaveLength(0)
  expect(theirs.archived_count).toBe(0)
})
