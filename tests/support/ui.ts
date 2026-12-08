import { expect, type Page } from '@playwright/test'

/** The signed-in app is showing (the chat list's heading). */
export const expectInApp = (page: Page) => expect(page.getByRole('heading', { name: 'Chats', level: 1 })).toBeVisible()

/** Log out through the avatar menu (the same on phone and desktop). */
export async function logOut(page: Page) {
  await page.getByRole('button', { name: 'Your profile and settings' }).click()
  await page.getByRole('menuitem', { name: 'Log out' }).click()
}
