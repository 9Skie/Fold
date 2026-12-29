import { dateKey } from '../src/model'
import { expect, test } from './desktop'

const today = dateKey()

test('Today shows what is due and adds to the Inbox', async ({ fold: f }) => {
  const { page } = f
  await f.side('Today').click()
  await expect(page.locator('h2.group')).toHaveText(['Overdue', 'Today'])
  await expect(f.row('Perspective')).toContainText('Science Festival · Art')
  await page.locator('#first-adder').click()
  await page.keyboard.type('Water the plants')
  await page.keyboard.press('Enter')
  expect(await f.task('Water the plants')).toMatchObject({ sectionId: 'inbox', date: today })
  await expect(f.row('Water the plants')).toBeVisible()
})

test('Completed and Trash can be emptied; only Trash asks first', async ({ fold: f }) => {
  const { page } = f
  for (const name of ['Colors', 'Composition']) await f.row(name).getByRole('checkbox').click()
  await expect(f.row('Composition')).toHaveCount(0)
  await f.side('Completed').click()
  await expect(page.locator('[data-row]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Empty', exact: true }).click()
  await expect(page.getByText('Nothing completed yet')).toBeVisible()
  await f.side('Trash').click()
  const row = page.locator('.trash-row', { hasText: 'Colors' })
  await row.hover()
  await row.getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('button', { name: 'Empty Trash' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.trash-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Empty Trash' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empty Trash' }).click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  const titles = (await f.data()).tasks.map((t) => t.title)
  expect(titles).toContain('Colors')
  expect(titles).not.toContain('Composition')
})

test('deleting a column puts one item in Trash and restores with its tasks', async ({ fold: f }) => {
  const { page } = f
  const column = page.locator('.column', { hasText: 'Perspective' })
  await column.hover()
  await page.getByRole('button', { name: 'Delete column Art' }).click()
  await expect(column).toHaveCount(0)
  await f.side('Trash').click()
  await expect(page.locator('.trash-row')).toHaveCount(1)
  await page.locator('.trash-row').hover()
  await page.getByRole('button', { name: 'Restore' }).click()
  await f.side('Science Festival').click()
  await expect(f.row('Perspective')).toBeVisible()
})

test('fits the smallest window', async ({ fold: f }) => {
  const { page } = f
  await f.resize(860, 580)
  for (const [view, task] of [
    ['Kanban', f.row('Festival badges')],
    ['Gantt', page.locator('[data-bar][data-title="Opening speech"]')],
    ['Radial', page.locator('.slice[aria-label^="Values,"] text')],
  ] as const) {
    await f.view(view)
    await expect(page.locator('.view')).toHaveCount(1)
    // With the panel beside it, there is the least room.
    const at = await f.box(task)
    await page.mouse.click(at.cx, at.cy)
    await expect(page.locator('.panel-track')).toHaveAttribute('data-size', 'open')
    await page.waitForTimeout(350)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight)).toBe(true)
    expect((await f.box(page.locator('.view'))).width).toBeGreaterThanOrEqual(240)
    expect((await f.box(page.locator('.switch'))).right).toBeLessThanOrEqual(860)
  }
})
