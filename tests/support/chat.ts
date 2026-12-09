import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import { sql } from './realtime'
import { API_PORT } from './server'

// Helpers for tests with two (or more) people in two browsers: S2-8's chat tests, and S2-10's for the whole stage.
const API = `http://127.0.0.1:${API_PORT}/api/v1`
export const ALICE_ID = 'a11ce000-0000-4000-8000-000000000001'
export const BOB_ID = 'b0b00000-0000-4000-8000-000000000002'

export interface Person {
  page: Page
  context: BrowserContext
}

/** A separate browser window (own cookies, own storage) with the same size and touch as the running project, signed in as the demo person. */
export async function openAs(browser: Browser, testInfo: TestInfo, who: 'Alice' | 'Bob', language = 'en'): Promise<Person> {
  const use = testInfo.project.use
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch })
  await context.addInitScript((l) => localStorage.setItem('chat.language', l), language)
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: new RegExp(who) }).click()
  await expect(page.getByRole('heading', { name: language === 'ar' ? 'المحادثات' : 'Chats', level: 1 })).toBeVisible()
  return { page, context }
}

/** A demo person's access token, for seeding through the API without a browser. */
export async function demoToken(username: 'alice' | 'bob'): Promise<string> {
  const r = await fetch(`${API}/auth/demo`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ username }) })
  if (!r.ok) throw new Error(`demo login for ${username} failed (${r.status})`)
  return (await r.json()).access_token as string
}

export async function api<T>(token: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const r = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}`)
  return (r.status === 204 ? undefined : await r.json()) as T
}

/** The chat between the token's owner and another person (made if needed): its id. */
export const chatWith = async (token: string, otherId: string) => (await api<{ id: string }>(token, 'POST', '/conversations', { type: 'direct', user_id: otherId })).id
export const sayVia = (token: string, chatId: string, content: string) => api<{ seq: number }>(token, 'POST', `/conversations/${chatId}/messages`, { client_id: crypto.randomUUID(), content })

/** `count` messages in a chat, alternating between two people, called "<prefix> 1" ... in order. */
export async function seedMessages(chatId: string, tokens: [string, string], count: number, prefix = 'msg') {
  for (let i = 1; i <= count; i++) await sayVia(tokens[i % 2], chatId, `${prefix} ${i}`)
}

export const openChatWith = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(name) }).first().click()
export const composer = (page: Page) => page.getByRole('textbox', { name: /^(Message|رسالة)$/ })
export const bubbles = (page: Page) => page.locator('.msg-bubble')
export const bubbleTexts = (page: Page) => bubbles(page).allInnerTexts()

/** Types a message and sends it with the Send button (works on a phone too, where Enter is a new line). */
export async function write(page: Page, text: string) {
  await composer(page).fill(text)
  await page.getByRole('button', { name: /^(Send|إرسال)$/ }).click()
}

/** The chat list's row for a person (the link that holds their name). */
export const rowFor = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(name) }).first()

export async function closeAll(...people: Person[]) {
  for (const p of people) await p.context.close()
}
export { expect }

/** The demo chat comes with a few sample messages. Makes both demo people (so it exists), then removes the samples: an empty chat. */
export async function emptyDemoChat() {
  await demoToken('alice')
  await demoToken('bob')
  sql(`delete from public.messages where conversation_id in (select id from public.conversations where direct_key like '${ALICE_ID}:%')`)
}
