import { expect, test } from '@playwright/test'
import { startServer } from '../support/server'
import { makeMember, openMember, removeMembers, type Member } from '../support/people'
import { sql } from '../support/realtime'

// P-18: on a phone a repo room shows Chat and every view as tabs in one scrolling row (no "more" menu), each at least
// 44 px tall; a fade marks the side with tabs out of sight, and the selected tab scrolls into view. Runs at 390 px only.
// The room is written straight into the database: making one through the API asks GitHub.
test.describe.configure({ timeout: 180_000 })
const made: Member[] = []
test.afterEach(() => removeMembers(made.splice(0)))

test('phone: every repo view is one tap away in the tab row', async ({ browser }, testInfo) => {
  await startServer()
  const ana = await makeMember('Ana')
  made.push(ana)
  const room = sql(`with c as (insert into public.conversations (type, name, created_by) values ('repo', 'acme/router', '${ana.id}') returning id),
    m as (insert into public.conversation_members (conversation_id, user_id, role, joined_at) select id, '${ana.id}', 'admin', clock_timestamp() from c),
    r as (insert into public.repo_rooms (conversation_id, repo_owner, repo_name) select id, 'acme', 'router' from c)
    select id from c;`).trim()
  const a = await openMember(browser, testInfo, ana)
  try {
    // the views' GitHub data is not what this test is about: answer "busy" instead of asking GitHub
    await a.page.route('**/api/v1/repos/**', (r) => r.fulfill({ status: 503, headers: { 'Retry-After': '60' }, body: '' }))
    await a.page.goto(`/rooms/${room}`)
    const row = a.page.getByRole('tablist', { name: 'Repo views' })
    const names = ['Chat', 'Overview', 'Files', 'Pull requests', 'Issues', 'Activity']
    await expect(row.getByRole('tab')).toHaveText(names)
    await expect(a.page.getByRole('button', { name: 'More views' })).toHaveCount(0)
    await expect(row.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true')
    for (const name of names) expect((await row.getByRole('tab', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44)

    // six tabs do not fit in 390 px: the end fades, and the page itself never scrolls sideways
    await expect(row).toHaveAttribute('data-more', 'end')
    expect(await a.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

    // picking the last tab (a plain click, so Playwright does not scroll it first) brings it fully into view
    await row.getByRole('tab', { name: 'Activity' }).evaluate((b: HTMLElement) => b.click())
    await expect(row.getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true')
    await expect(row).toHaveAttribute('data-more', 'start')
    const box = (await row.boundingBox())!
    const tab = (await row.getByRole('tab', { name: 'Activity' }).boundingBox())!
    expect(tab.x + tab.width).toBeLessThanOrEqual(box.x + box.width + 1)

    // and back to the chat, which scrolls the row back to its start
    await row.getByRole('tab', { name: 'Chat' }).evaluate((b: HTMLElement) => b.click())
    await expect(row).toHaveAttribute('data-more', 'end')
    expect((await row.getByRole('tab', { name: 'Chat' }).boundingBox())!.x).toBeGreaterThanOrEqual(box.x - 1)

    // a real tap on each view selects it
    for (const name of names.slice(1)) {
      await row.getByRole('tab', { name }).tap()
      await expect(row.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
    }
  } finally {
    await a.context.close()
  }
})
