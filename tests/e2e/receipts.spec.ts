import { expect, test, type Page } from '@playwright/test'
import { startServer } from '../support/server'
import { api, bubbles, chatWith, composer, openChatWith, rowFor, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'

// S3-7: ticks (sent, delivered, read), unread counts from receipts, typing and online status. Fresh people only.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

const tick = (page: Page, name: 'Sent' | 'Delivered' | 'Read') => page.locator('.msgs').getByRole('img', { name, exact: true })
// Set SHOTS to a folder to also save screenshots of the screens (named by project, so 1440 and 390 sit side by side).
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${page.viewportSize()!.width}.png` }) : undefined)
const header = (page: Page) => page.locator('.chat-head')

test('1-1: ticks go sent, delivered, read; unread comes from the server; typing shows and clears; online shows', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob] = await Promise.all([makeMember('Ana'), makeMember('Bob')])
  made.push(ana, bob)
  await chatWith(ana.token, bob.id)
  const a = await openMember(browser, testInfo, ana)
  try {
    await openChatWith(a.page, bob.name)
    await write(a.page, 'hello Bob')
    await expect(bubbles(a.page)).toHaveText(['hello Bob'])
    await expect(tick(a.page, 'Sent')).toBeVisible() // Bob has not opened the app

    // Bob opens the app: the message reaches his device (delivered), he has not read it
    const b = await openMember(browser, testInfo, bob)
    try {
      await expect(tick(a.page, 'Delivered')).toBeVisible()
      await expect(rowFor(b.page, ana.name).locator('.badge')).toContainText('1') // unread, counted by the server
      await expect(header(a.page)).toContainText('Online') // Bob is on screen

      await openChatWith(b.page, ana.name)
      await expect(tick(a.page, 'Read')).toBeVisible()
      await expect(tick(a.page, 'Read')).toHaveAttribute('class', /icon-stroke-accent/)

      // typing: shows in the header and as a bubble, and clears after a pause
      await composer(b.page).click()
      await composer(b.page).pressSequentially('on my way', { delay: 50 })
      await expect(header(a.page)).toContainText('typing…')
      await expect(a.page.locator('.typing').getByText('Bob', { exact: false })).toBeAttached()
      await shot(a.page, '310-typing')
      await expect(header(a.page)).not.toContainText('typing…', { timeout: 8_000 })
      await expect(a.page.locator('.typing')).toHaveCount(0)
      await write(b.page, 'on my way')
      await expect(tick(b.page, 'Read')).toBeVisible() // Ana has the chat open and sees it

      // the unread count is the server's: it survives a reload and is gone for a chat that was read
      await b.page.goto('/') // the list, also on a phone
      await expect(rowFor(b.page, ana.name)).toBeVisible()
      await expect(rowFor(b.page, ana.name).locator('.badge')).toHaveCount(0)
    } finally {
      await b.context.close()
    }
  } finally {
    await a.context.close()
  }
})

test('group: the ticks fill only when everyone has read', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob, cy] = await Promise.all([makeMember('Ana'), makeMember('Bob'), makeMember('Cy')])
  made.push(ana, bob, cy)
  await api(ana.token, 'POST', '/conversations', { type: 'group', name: 'Ticks crew', user_ids: [bob.id, cy.id] })
  const a = await openMember(browser, testInfo, ana)
  const b = await openMember(browser, testInfo, bob)
  try {
    await openChatWith(a.page, 'Ticks crew')
    await write(a.page, 'ready?')
    await openChatWith(b.page, 'Ticks crew') // Bob has it and reads it
    await expect(b.page.getByText('ready?')).toBeVisible()
    await expect(tick(a.page, 'Sent')).toBeVisible() // Cy has not opened the app: one tick, however far Bob is
    await expect(tick(a.page, 'Read')).toHaveCount(0)
    const c = await openMember(browser, testInfo, cy)
    try {
      await expect(tick(a.page, 'Delivered')).toBeVisible() // everyone has it, not everyone read it
      await expect(header(a.page)).toContainText('3 members · 3 online')
      await openChatWith(c.page, 'Ticks crew')
      await expect(tick(a.page, 'Read')).toBeVisible() // Bob and Cy both read it

      // typing in a group: names in a row under the messages
      await composer(b.page).click()
      await composer(b.page).pressSequentially('one sec', { delay: 50 })
      await composer(c.page).click()
      await composer(c.page).pressSequentially('me too', { delay: 50 })
      await expect(a.page.locator('.typing-text')).toContainText(/are typing…$/)
      await expect(a.page.locator('.typing-text')).toContainText(bob.name)
      await expect(a.page.locator('.typing-text')).toContainText(cy.name)
      await shot(a.page, '311-group-ticks-typing')
    } finally {
      await c.context.close()
    }
  } finally {
    await Promise.all([a.context.close(), b.context.close()])
  }
})

test('keyboard only: write, send by Enter, see the tick', async ({ browser }, testInfo) => {
  await startServer()
  const [ana, bob] = await Promise.all([makeMember('Ana'), makeMember('Bob')])
  made.push(ana, bob)
  await chatWith(ana.token, bob.id)
  const a = await openMember(browser, testInfo, ana)
  try {
    await openChatWith(a.page, bob.name)
    await expect(composer(a.page)).toBeEnabled() // the chat has loaded
    await composer(a.page).focus()
    await a.page.keyboard.type('hi')
    await a.page.keyboard.press(testInfo.project.use.isMobile ? 'Tab' : 'Enter')
    if (testInfo.project.use.isMobile) await a.page.keyboard.press('Enter') // the Send button
    await expect(tick(a.page, 'Sent')).toBeVisible()
    await expect(tick(a.page, 'Sent')).toHaveAccessibleName('Sent')
  } finally {
    await a.context.close()
  }
})
