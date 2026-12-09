import { expect, type Browser, type Page, type TestInfo } from '@playwright/test'
import type { Person } from './chat'
import { sql } from './realtime'

// Demo sandboxes: every browser context that presses "Try as Alice" gets a private Alice and Bob. Nothing here is shared between tests.

/** Each address may start 20 sandboxes an hour and a test run starts more: forget the starts (the sandboxes stay, walled off). */
export const forgetSandboxStarts = () => sql('delete from public.demo_sandbox_starts;')

/** A separate browser window (own cookies, own storage, the project's size and touch). */
export async function newWindow(browser: Browser, testInfo: TestInfo, language = 'en'): Promise<Person> {
  const use = testInfo.project.use
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch })
  await context.addInitScript((l) => localStorage.setItem('chat.language', l), language)
  return { context, page: await context.newPage() }
}

const inApp = (page: Page, language: string) => expect(page.getByRole('heading', { name: language === 'ar' ? 'المحادثات' : 'Chats', level: 1 })).toBeVisible()

/** A new window with its own sandbox, signed in as Alice or Bob by the one-click button. */
export async function openAs(browser: Browser, testInfo: TestInfo, who: 'Alice' | 'Bob', language = 'en'): Promise<Person> {
  const p = await newWindow(browser, testInfo, language)
  await p.page.goto('/')
  await p.page.getByRole('button', { name: new RegExp(who) }).click()
  await inApp(p.page, language)
  return p
}

/** A new window that opens a share link and joins as Alice or Bob (a click is needed: a link never signs anyone in). */
export async function joinAs(browser: Browser, testInfo: TestInfo, link: string, who: 'Alice' | 'Bob'): Promise<Person> {
  const p = await newWindow(browser, testInfo)
  await p.page.goto(link)
  await p.page.getByRole('button', { name: `Join as ${who}` }).click()
  await inApp(p.page, 'en')
  return p
}

/** The profile menu's "Share this sandbox": makes a link and returns it. Leaves the dialog open. */
export async function makeShareLink(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Your profile and settings' }).click()
  await page.getByRole('menuitem', { name: 'Share this sandbox' }).click()
  await page.getByRole('button', { name: 'Create link' }).click()
  const field = page.getByRole('textbox', { name: 'Link to this sandbox' })
  await expect(field).toHaveValue(/#join=/)
  return field.inputValue()
}

/** Closes the share dialog. */
export const closeShare = (page: Page) => page.keyboard.press('Escape')

/** What the page's own login says (a refresh call: same as the page makes at load). */
export const tokenOf = (page: Page) =>
  page.evaluate(async () => (await (await fetch('/api/v1/auth/refresh', { method: 'POST' })).json()).access_token as string)

export const meOf = (page: Page) =>
  page.evaluate(async () => {
    const t = (await (await fetch('/api/v1/auth/refresh', { method: 'POST' })).json()).access_token
    return (await (await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${t}` } })).json()) as { id: string; display_name: string; demo: boolean; username: string }
  })

/** The sample messages that come with a new sandbox's chat, removed: an empty chat for this person. */
export const emptyChatOf = (id: string) =>
  sql(`delete from public.messages where conversation_id in (select id from public.conversations where direct_key like '${id}:%' or direct_key like '%:${id}')`)
