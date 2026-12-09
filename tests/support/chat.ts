import { expect, type BrowserContext, type Page } from '@playwright/test'
import { API_PORT } from './server'

// Helpers for tests with two (or more) people in two browsers: S2-8's chat tests, and S2-10's for the whole stage.
const API = `http://127.0.0.1:${API_PORT}/api/v1`

export interface Person {
  page: Page
  context: BrowserContext
}

export async function api<T>(token: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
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
