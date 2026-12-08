import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import { local } from './local'
import { deletePeople } from './realtime'
import { API_PORT } from './server'

// Fresh real users for the parallel browser tests. Each test makes its own people through the local Supabase admin API
// and sets their name through the server's own /me call. A browser gets a person's refresh cookie, the same cookie the
// server sets at login, so the page starts signed in. Nothing here touches the shared demo accounts (Alice and Bob).
const API = `http://127.0.0.1:${API_PORT}/api/v1`

export interface Member {
  id: string
  name: string
  token: string
  refreshToken: string
  email: string
  password: string
}

export interface Seat {
  page: Page
  context: BrowserContext
  member: Member
}

/** A new person whose name starts with `label` and ends with a random tag, so searches and chat rows find only them. */
export async function makeMember(label: string): Promise<Member> {
  const l = local()
  const email = `e2e-${crypto.randomUUID()}@example.test`
  const password = `Pw-${crypto.randomUUID()}`
  const admin = { apikey: l.secretKey, 'content-type': 'application/json' }
  const made = await fetch(`${l.apiUrl}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }) })
  if (!made.ok) throw new Error(`could not create the test user (${made.status})`)
  const id = (await made.json()).id as string
  const login = await fetch(`${l.apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: l.publishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  })
  if (!login.ok) throw new Error(`could not sign the test user in (${login.status})`)
  const session = await login.json()
  const auth = { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }
  const name = `${label} ${crypto.randomUUID().slice(0, 6)}`
  // The first /me call makes the profile; the second sets the name.
  await fetch(`${API}/me`, { headers: auth })
  const named = await fetch(`${API}/me`, { method: 'PATCH', headers: auth, body: JSON.stringify({ display_name: name }) })
  if (!named.ok) throw new Error(`could not name the test user (${named.status})`)
  return { id, name, token: session.access_token, refreshToken: session.refresh_token, email, password }
}

/** A new person with no chats would see the first-run setup; these tests are not about setup, so this browser has finished it already. */
export const skipSetup = (context: BrowserContext, m: Member) =>
  context.addInitScript((k) => localStorage.setItem(k, '1'), `chat.setup-done.${m.id}`)

/** A window (own cookies and storage, the project's size and touch) already signed in as the member. Waits for the chat list. */
export async function openMember(browser: Browser, testInfo: TestInfo, member: Member, language = 'en'): Promise<Seat> {
  const use = testInfo.project.use
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch })
  await context.addInitScript((l) => localStorage.setItem('chat.language', l), language)
  await skipSetup(context, member)
  await context.addCookies([{ name: '__Host-refresh', value: member.refreshToken, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Strict' }])
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: language === 'ar' ? 'المحادثات' : 'Chats', level: 1 })).toBeVisible()
  return { page, context, member }
}

/** Removes the people made by a test, with their chats. */
export const removeMembers = (members: Member[]) => deletePeople(members)
