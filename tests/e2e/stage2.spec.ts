import { expect, test, type Page } from '@playwright/test'
import { bubbles, closeAll, write } from '../support/chat'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { startServer } from '../support/server'

// S2-10: the whole stage as one story, in two browser windows, through the screens only (no API calls in the story).
// Both widths run this (the parallel-1440 and parallel-390 projects). Every check waits for what the screen shows.
// Each run makes its own two people, so it can run side by side with the others.
test.describe.configure({ timeout: 360_000 })
const made: Member[] = []
test.afterEach(async () => {
  removeMembers(made.splice(0))
})

const banner = (p: Page) => p.getByText('Reconnecting…')
const sending = (p: Page) => p.getByText('Sending…')

/** Finds a person through the New button, New chat, and the search: opens the chat with them. */
async function findPerson(page: Page, name: string) {
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: /New chat/ }).click()
  await page.getByRole('combobox').fill(name)
  await page.getByRole('option', { name: new RegExp(name) }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}

test('Alice and Bob find each other, chat live, Alice goes offline and reconnects, and both screens end the same', async ({ browser }, testInfo) => {
  await startServer()
  const a = await makeMember('Alice')
  const b = await makeMember('Bob')
  made.push(a, b)
  const alice = await openMember(browser, testInfo, a)
  const bob = await openMember(browser, testInfo, b)
  try {
    await findPerson(alice.page, b.name)
    await findPerson(bob.page, a.name)

    // Live, both ways. After each message both screens must show exactly the same list: order, and every message once.
    const shown: string[] = []
    for (const n of [1, 2, 3]) {
      await write(alice.page, `alice ${n}`)
      shown.push(`alice ${n}`)
      await expect(bubbles(bob.page)).toHaveText(shown)
      await expect(bubbles(alice.page)).toHaveText(shown)

      await write(bob.page, `bob ${n}`)
      shown.push(`bob ${n}`)
      await expect(bubbles(alice.page)).toHaveText(shown)
      await expect(bubbles(bob.page)).toHaveText(shown)
    }

    // Alice goes offline and writes three messages. She does not reload.
    await alice.context.setOffline(true)
    await expect(banner(alice.page)).toBeVisible()
    for (const text of ['offline 1', 'offline 2', 'offline 3']) await write(alice.page, text)
    await expect(bubbles(alice.page)).toHaveText([...shown, 'offline 1', 'offline 2', 'offline 3'])
    await expect(sending(alice.page)).toHaveCount(3)
    await expect(bubbles(bob.page)).toHaveText(shown) // none of them has reached Bob

    // Bob keeps writing while Alice is offline.
    await write(bob.page, 'bob while 1')
    await write(bob.page, 'bob while 2')
    await expect(bubbles(bob.page)).toHaveText([...shown, 'bob while 1', 'bob while 2'])
    await expect(sending(bob.page)).toHaveCount(0) // saved on the server before Alice's messages can go out

    // Alice reconnects. The server decides the order: Bob's two were saved first, Alice's three go out after.
    await alice.context.setOffline(false)
    const final = [...shown, 'bob while 1', 'bob while 2', 'offline 1', 'offline 2', 'offline 3']
    await expect(bubbles(bob.page)).toHaveText(final)
    await expect(bubbles(alice.page)).toHaveText(final)
    await expect(sending(alice.page)).toHaveCount(0)
    await expect(banner(alice.page)).toHaveCount(0)

    // Both reload: the server's copy is the same on both screens.
    await alice.page.reload()
    await bob.page.reload()
    await expect(bubbles(alice.page)).toHaveText(final)
    await expect(bubbles(bob.page)).toHaveText(final)
    await expect(sending(alice.page)).toHaveCount(0)
  } finally {
    await closeAll(alice, bob)
  }
})
