import { expect, test, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { createSession } from '../support/supabase'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { expectInApp } from '../support/ui'

// Real Edge, the Vite dev server forwarding /api to the real test server, the real local Supabase.
// Each test makes its own people, and searches for one by its full unique name, so tests can run side by side.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

const CHAT_URL = /\/chats\/[0-9a-f-]{36}$/

const patches = (page: Page) => {
  const bodies: string[] = []
  page.on('request', (r) => r.method() === 'PATCH' && r.url().includes('/api/v1/me') && bodies.push(r.postData() ?? ''))
  return bodies
}

test('a new person goes from login to an open chat that survives a reload', { tag: '@smoke' }, async ({ page, context }) => {
  await startServer()
  // The person to message: a real user with a profile, found by its full unique name.
  const other = await makeMember('Robin')
  made.push(other)
  // The new person has no profile yet: setup asks for it.
  const session = await createSession()
  try {
    await context.addInitScript(() => localStorage.setItem('chat.language', 'en'))
    await context.addCookies([{ name: '__Host-refresh', value: session.refreshToken, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }])
    const saved = patches(page)
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible()
    await page.getByLabel('Name').fill('Zed Tester')
    await page.getByLabel(/Bio/).fill('Testing chats')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { name: 'You’re in. What first?' })).toBeVisible()
    expect(saved).toHaveLength(1)
    expect(JSON.parse(saved[0])).toEqual({ display_name: 'Zed Tester', bio: 'Testing chats', status: '', app_language: 'en' })

    // the options that are not built yet say so, in one dialog, and leave the choice open
    await page.getByRole('button', { name: /Paste a link/ }).click()
    await expect(page.getByRole('dialog', { name: 'Coming soon' })).toBeVisible()
    await page.getByRole('button', { name: 'Got it' }).click()
    await expect(page.getByRole('heading', { name: 'You’re in. What first?' })).toBeVisible()

    await page.getByRole('button', { name: /Message someone/ }).click()
    await expect(page.getByRole('dialog', { name: 'New chat' })).toBeVisible()
    await page.getByRole('combobox').fill(other.name)
    // the suggestions list may still show the person (dimmed) while the search runs; Enter only counts on the answer to this text
    await expect(page.locator('.nc-results[aria-busy="false"]').getByRole('option', { name: other.name })).toBeVisible()
    await page.getByRole('combobox').press('Enter')
    await expect(page).toHaveURL(CHAT_URL)
    await expect(page.getByRole('heading', { name: other.name, level: 1 })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    const url = page.url()
    await page.reload()
    await expect(page.getByRole('heading', { name: other.name, level: 1 })).toBeVisible()
    expect(page.url()).toBe(url)
    await expect(page.getByRole('heading', { name: 'Your profile' })).toHaveCount(0) // setup is done and has a chat now
  } finally {
    await session.cleanUp()
  }
})

test('keyboard only: New menu, New chat, search, arrow keys, Enter, Esc and Back', async ({ browser }, testInfo) => {
  await startServer()
  const me = await makeMember('Alice')
  const bob = await makeMember('Bob')
  made.push(me, bob)
  const { page } = await openMember(browser, testInfo, me)
  try {
    await expectInApp(page)

    const newButton = page.getByRole('button', { name: 'New', exact: true })
    // A new person's empty chat list has more buttons before New than the demo chat list did.
    for (let i = 0; i < 12 && !(await newButton.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(newButton).toBeFocused()

    // the menu: Enter opens it on the first item, arrows move, Esc closes and gives focus back
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitem', { name: /New chat/ })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitem', { name: /New group/ })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(newButton).toBeFocused()

    // G opens New group only inside the open menu
    await page.keyboard.press('g')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.keyboard.press('Enter')
    await page.keyboard.press('g')
    await expect(page.getByRole('dialog', { name: 'New group' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(newButton).toBeFocused()

    // N opens New chat with the search focused; the dialog keeps focus inside
    await page.keyboard.press('Enter')
    await page.keyboard.press('n')
    const dialog = page.getByRole('dialog', { name: 'New chat' })
    await expect(dialog).toBeVisible()
    await expect(page.getByRole('combobox')).toBeFocused()
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
    }
    await page.getByRole('combobox').focus()
    await page.keyboard.type(bob.name.slice(0, 8))
    await expect(page.getByRole('option', { name: bob.name })).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')

    // Esc closes and focus returns to New; opening again and using the Back button closes it too
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(newButton).toBeFocused()
    await page.keyboard.press('Enter')
    await page.keyboard.press('n')
    await expect(dialog).toBeVisible()
    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('menu')).toHaveCount(0)
    expect(new URL(page.url()).pathname).toBe('/')

    // and Enter on a result opens the chat
    await page.keyboard.press('Enter')
    await page.keyboard.press('n')
    await page.keyboard.type(bob.name)
    await expect(page.locator('.nc-results[aria-busy="false"]').getByRole('option', { name: bob.name })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(CHAT_URL)
    await expect(page.getByRole('heading', { name: bob.name, level: 1 })).toBeVisible()
  } finally {
    await page.context().close()
  }
})
