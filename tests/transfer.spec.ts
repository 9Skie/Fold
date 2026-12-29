import { INBOX, dateKey } from '../src/model'
import { blank, createList, createTask, trashItem } from '../src/operations'
import { expect, seed, test, type Fold } from './desktop'
import type { Locator } from '@playwright/test'

const select = { modifiers: ['ControlOrMeta'] as ['ControlOrMeta'] }
const right = { button: 'right' } as const

async function setup(f: Fold) {
  const data = blank()
  createList(data, 'School', ['Reading', 'Writing'])
  const list = createList(data, 'Studio', ['First', 'Next'])
  list.view = 'radial'
  trashItem(data, createList(data, 'Gone').id)
  const column = data.sections.find((s) => s.title === 'Next')!
  const writing = data.sections.find((s) => s.title === 'Writing')!
  const book = createTask(INBOX, 'Book')
  const page = createTask(INBOX, 'Page', book.id)
  const pen = createTask(INBOX, 'Pen')
  const dated = createTask(writing.id, 'Practice', null, { date: dateKey() })
  const loose = createTask(writing.id, 'Essay')
  const first = createTask(column.id, 'Draft')
  const last = createTask(column.id, 'Publish')
  data.tasks.push(book, page, pen, dated, loose, first, last, createTask(list.defaultSectionId!, 'Earlier'))
  seed(f.home, data)
  await f.page.reload()
  await f.row('Book').waitFor()
  return { data, list, dated, loose }
}

async function point(f: Fold, at: Locator) {
  const b = await f.box(at)
  return { x: b.cx, y: b.cy }
}

test('Inbox offers one entry per live list, moves a selection with its subtasks and undoes once', async ({ empty: f }) => {
  const { data, list } = await setup(f)
  for (const title of ['Book', 'Pen']) await f.row(title).locator('.title').click(select)
  await f.row('Book').locator('.title').click(right)
  const menu = f.page.getByRole('dialog', { name: 'Move 2 tasks to' })
  await expect(menu.getByRole('button')).toHaveText(['School', 'Studio'])
  await menu.getByRole('button', { name: 'Studio' }).click()
  await expect(f.page.locator('.selection-bar, .inbox-menu')).toHaveCount(0)
  await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
  const after = await f.data()
  const moved = after.tasks.filter((t) => t.sectionId === list.defaultSectionId)
  expect(moved.filter((t) => !t.parentId).map((t) => t.title)).toEqual(['Book', 'Pen', 'Earlier'])
  expect(moved.find((t) => t.title === 'Page')?.parentId).toBe(data.tasks[0].id)
  await f.page.keyboard.press('ControlOrMeta+z')
  expect(await f.data()).toEqual(data)
})

/** Where something on screen is, frame by frame, until it is gone. */
const flight = (f: Fold, selector: string) => f.page.evaluate((selector) => new Promise<{ x: number; y: number; text: string }[]>((done) => {
  const seen: { x: number; y: number; text: string }[] = []
  const look = () => {
    const el = document.querySelector<HTMLElement>(selector)
    if (!el && seen.length) return done(seen)
    if (el) {
      const { left, top, height } = el.getBoundingClientRect()
      seen.push({ x: left, y: top + height / 2, text: el.innerText })
    }
    requestAnimationFrame(look)
  }
  look()
}), selector)

test('a task sent from the Inbox flies from its row into its list', async ({ empty: f }) => {
  const { list } = await setup(f)
  const send = async (title: string) => {
    const from = await f.box(f.row(title).locator('.title'))
    await f.row(title).locator('.title').click(right)
    const flying = flight(f, '.ghost.tag')
    await f.page.locator('.inbox-menu').getByRole('button', { name: 'Studio' }).click()
    return { from, seen: await flying }
  }
  const to = await f.box(f.side('Studio').locator('.name'))
  const { from, seen } = await send('Pen')
  const [first, last] = [seen[0], seen.at(-1)!]
  expect(first.text).toBe('Pen')
  expect(Math.hypot(first.x - from.x, first.y - from.cy)).toBeLessThan(80)
  expect(Math.hypot(last.x - to.x, last.y - to.cy)).toBeLessThan(30)
  expect((await f.task('Pen')).sectionId).toBe(list.defaultSectionId)
  await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
  // With the sidebar closed it leaves past the left edge, and nothing scrolls along.
  await f.page.keyboard.press('ControlOrMeta+\\')
  await f.page.waitForTimeout(400)
  expect((await send('Book')).seen.at(-1)!.x).toBeLessThan(0)
  expect(await f.page.evaluate(() => [scrollX, document.querySelector('.app')!.scrollLeft])).toEqual([0, 0])
})

test('undoing a move brings the card straight back to where it was', async ({ empty: f }) => {
  await setup(f)
  await f.side('Studio').click()
  await f.view('Kanban')
  await expect(f.page.locator('.view')).toHaveCount(1)
  const home = await f.box(f.row('Draft'))
  const next = await f.box(f.row('Earlier'))
  await f.drag(await point(f, f.row('Draft').locator('.title')), { x: next.x + 60, y: next.y + 1 })
  await expect(f.page.locator('.ghost')).toHaveCount(0)
  expect(Math.abs((await f.box(f.row('Draft'))).x - home.x)).toBeGreaterThan(100)
  const flying = flight(f, '.ghost.down')
  await f.page.keyboard.press('ControlOrMeta+z')
  const last = (await flying).at(-1)!
  expect(Math.hypot(last.x - home.x, last.y - home.cy)).toBeLessThan(12)
})

test('short drop on a list uses Unsorted even when another column is first', async ({ empty: f }) => {
  const { data, list } = await setup(f)
  await f.row('Page').click()
  await expect(f.page.locator('.panel-track')).toHaveCSS('width', '460px')
  const from = await point(f, f.row('Book').locator('.title'))
  await f.drag(from, await point(f, f.side('Studio')), async () => {
    await expect(f.page.locator('.ghost.tag')).toHaveText('Book')
    expect((await f.box(f.page.locator('.ghost'))).width).toBeLessThanOrEqual(260)
    await expect(f.side('Studio')).toHaveClass(/target/)
  })
  await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
  await expect(f.page.locator('.panel-track')).toHaveAttribute('data-size', 'closed')
  await expect(f.page.locator('.toast')).toContainText('Moved to Studio · Unsorted')
  const after = await f.data()
  for (const task of after.tasks.filter((t) => t.title === 'Book' || t.title === 'Page'))
    expect(task.sectionId).toBe(list.defaultSectionId)
  await f.page.getByRole('button', { name: 'Undo' }).click()
  expect(await f.data()).toEqual(data)
})

test('opening a legacy list appends one permanent column and the first ordinary edit persists it', async ({ empty: f }) => {
  const data = blank()
  const list = createList(data, 'Old', ['Existing'])
  data.sections.pop()
  delete list.defaultSectionId
  data.tasks.push(createTask(data.sections[1].id, 'Keep me'), createTask(INBOX, 'Pending'))
  seed(f.home, data)
  await f.page.reload()
  await f.side('Old').click()
  const columns = f.page.locator('.view:not([inert]) .column h2')
  await expect(columns).toHaveText(['Existing', 'Unsorted'])
  expect(await f.data()).toEqual(data)
  await f.side('Inbox').click()
  await f.row('Pending').click(right)
  await f.page.getByRole('dialog', { name: 'Move to list' }).getByRole('button', { name: 'Old' }).click()
  const next = await f.data()
  expect(next.lists[1].defaultSectionId).toBe(next.sections[2].id)
  expect(next.tasks.find((t) => t.title === 'Pending')?.sectionId).toBe(next.lists[1].defaultSectionId)
  expect(next.tasks.find((t) => t.id === data.tasks[0].id)).toEqual(data.tasks[0])
  await f.page.reload()
  await f.side('Old').click()
  await expect(columns).toHaveText(['Existing', 'Unsorted'])
  await expect(f.page.locator('.column[aria-label="Unsorted"] .title')).toHaveText(['Pending'])
  expect(await f.data()).toEqual(next)
})

test('holding a group over a list keeps Inbox visible and files both into Unsorted, with one undo', async ({ empty: f }) => {
  const { data, list } = await setup(f)
  const { page } = f
  for (const title of ['Book', 'Pen']) await f.row(title).locator('.title').click(select)
  await f.drag(await point(f, f.row('Book').locator('.title')), await point(f, f.side('Studio')), async () => {
    await expect(page.locator('.ghost.tag')).toHaveText('2 tasks')
    await page.waitForTimeout(1200)
    await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
    await expect(f.side('Studio')).toHaveClass(/target/)
    await expect(f.row('Draft')).toHaveCount(0)
    expect(await f.data()).toEqual(data)
  })
  await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('.ghost,.drop-line,.lifted,.selection-bar')).toHaveCount(0)
  const after = await f.data()
  const moved = after.tasks.filter((t) => t.sectionId === list.defaultSectionId)
  expect(moved.filter((t) => !t.parentId).map((t) => t.title)).toEqual(['Book', 'Pen', 'Earlier'])
  expect(moved.find((t) => t.title === 'Page')?.parentId).toBe(data.tasks[0].id)
  await page.keyboard.press('ControlOrMeta+z')
  expect(await f.data()).toEqual(data)
})

test('passing over lists then cancelling preserves the original group and makes no edit', async ({ empty: f }) => {
  const { data } = await setup(f)
  const { page } = f
  for (const title of ['Book', 'Pen']) await f.row(title).click(select)
  await f.drag(await point(f, f.row('Pen')), await point(f, f.side('School')), async () => {
    await expect(f.side('School')).toHaveClass(/target/)
    const second = await point(f, f.side('Studio'))
    await page.mouse.move(second.x, second.y)
    await expect(f.side('Studio')).toHaveClass(/target/)
    await expect(f.side('School')).not.toHaveClass(/target/)
    await page.keyboard.press('Escape')
  })
  await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('.ghost,.drop-line,.lifted,.side-row.target')).toHaveCount(0)
  await expect(page.locator('.selection-bar')).toContainText('2 selected')
  expect(await f.data()).toEqual(data)
})

for (const view of ['Kanban', 'Gantt', 'Gantt tray', 'Radial'] as const) {
  test(view + ' never opens a hovered list and drops directly into Unsorted', async ({ empty: f }) => {
    const { list, dated, loose } = await setup(f)
    const { page } = f
    const active = view === 'Gantt tray' ? 'Gantt' : view
    await f.side('School').click()
    if (active !== 'Kanban') await f.view(active)
    const task = view === 'Gantt tray' ? loose : dated
    const handle = view === 'Radial' ? page.locator('.slice[aria-label^="Practice,"] text').first()
      : view === 'Gantt' ? page.locator('.g-rail .g-name[aria-label="Practice"] .title')
      : view === 'Gantt tray' ? page.locator('.loose[title="Essay"] .title')
      : f.row('Practice').locator('.title')
    await expect(handle).toBeVisible()
    await expect(page.locator('.view')).toHaveCount(1)
    const before = await f.data()
    const stay = async () => {
      await expect(f.side('School')).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('h1')).toHaveText('School')
      await expect(page.getByRole('button', { name: active, exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(f.row('Draft')).toHaveCount(0)
    }
    await f.drag(await point(f, handle), await point(f, f.side('Studio')), async () => {
      await expect(f.side('Studio')).toHaveClass(/target/)
      await page.waitForTimeout(1100)
      await stay()
      expect(await f.data()).toEqual(before)
    })
    await stay()
    await expect(page.locator('.ghost,.drop-line,.lifted,.side-row.target')).toHaveCount(0)
    expect(await f.task(task.title)).toEqual({ ...task, sectionId: list.defaultSectionId })
    expect((await f.data()).lists).toEqual(before.lists)
    await page.keyboard.press('ControlOrMeta+z')
    expect(await f.data()).toEqual(before)
  })
}
