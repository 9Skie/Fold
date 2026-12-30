import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { addDays, dateKey } from '../src/model'
import { expect, test, type Fold } from './desktop'

const mark = { modifiers: ['ControlOrMeta'] as ['ControlOrMeta'] }
const bar = (f: Fold) => f.page.getByRole('toolbar', { name: 'Selected tasks' })
const action = (f: Fold, name: string) => bar(f).getByRole('button', { name, exact: true }).click()

test('range selection, individual toggles, Delete and a single Undo', async ({ fold: f }) => {
  await f.row('Values').click()
  await f.row('Composition').click({ modifiers: ['Shift'] })
  await expect(bar(f)).toContainText('3 selected')
  await f.row('Colors').click(mark)
  await expect(bar(f)).toContainText('2 selected')
  await expect(f.row('Composition')).toHaveAttribute('data-marked', 'true')
  await f.page.keyboard.press('Backspace')
  await expect(bar(f)).toHaveCount(0)
  expect(await f.order('Art')).toEqual(['Perspective', 'Anatomy', 'Colors', 'Environment', '3D Assist'])
  await f.page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Art')).toEqual(['Perspective', 'Anatomy', 'Values', 'Colors', 'Composition', 'Environment', '3D Assist'])
})

test('moving a selection keeps descendants once, and bulk date preserves lengths', async ({ fold: f }) => {
  const { page } = f
  for (const title of ['DIY', 'Math Review', 'Anatomy']) await f.row(title).click(mark)
  await action(f, 'Move')
  await page.getByRole('dialog', { name: 'Move to' }).getByText('Inbox').click()
  await f.side('Inbox').click()
  await expect(f.row('Math Review')).toHaveCount(1)
  expect(await f.order('Inbox')).toEqual(['DIY', 'Anatomy'])
  for (const title of ['Anatomy', 'DIY']) await f.row(title).click(mark)
  await action(f, 'Date')
  await page.getByRole('button', { name: 'Today', exact: true }).last().click()
  expect((await f.task('DIY')).date).toEqual(dateKey())
  expect((await f.task('Anatomy')).endDate).toEqual(addDays(dateKey(), 3))
  expect((await f.task('Math Review')).date).toBeNull()
  await page.keyboard.press('ControlOrMeta+z')
  expect((await f.task('DIY')).date).toBeNull()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Inbox')).toEqual([])
})

test('select all respects visibility, Escape clears, and text retains Select All', async ({ fold: f }) => {
  const { page } = f
  await page.getByRole('button', { name: 'Collapse DIY', exact: true }).click()
  const shown = await page.locator('.view [data-row]').count()
  await page.keyboard.press('ControlOrMeta+a')
  await expect(bar(f)).toContainText(shown + ' selected')
  await page.keyboard.press('Escape')
  await expect(bar(f)).toHaveCount(0)
  await f.row('Colors').click()
  await page.locator('.note').click()
  await page.keyboard.type('original')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('replacement')
  await expect(bar(f)).toHaveCount(0)
  expect((await f.task('Colors')).body).toBe('replacement')
})

test('batch completion from Today and reopening from Completed', async ({ fold: f }) => {
  await f.side('Today').click()
  const titles = ['Calculus', 'Linear Algebra']
  for (const title of titles) await f.row(title).click(mark)
  await action(f, 'Complete')
  await f.side('Completed').click()
  for (const title of titles) await f.row(title).click(mark)
  await action(f, 'Reopen')
  expect((await f.task('Calculus')).progress).toBe(35)
  expect((await f.task('Linear Algebra')).doneAt).toBeNull()
})

test('Gantt, Calendar and Radial support selection and changing views clears it', async ({ fold: f }) => {
  const { page } = f
  await f.view('Gantt')
  await page.locator('.g-name[aria-label="Perspective"]').click(mark)
  await page.locator('.loose[title="Colors"]').click(mark)
  await expect(bar(f)).toContainText('2 selected')
  await f.view('Radial')
  await expect(bar(f)).toHaveCount(0)
  for (const name of ['Colors', 'Values']) {
    const slice = page.locator('.slice[aria-label^="' + name + ',"]')
    await expect(slice).toBeVisible()
    const at = await f.box(slice.locator('text'))
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(at.cx, at.cy)
    await page.keyboard.up('ControlOrMeta')
    await expect(slice).toHaveAttribute('aria-selected', 'true')
  }
  await expect(bar(f)).toContainText('2 selected')
  await f.side('Calendar').click()
  await expect(bar(f)).toHaveCount(0)
  const events = page.locator('.event[data-task]')
  await events.first().waitFor()
  const ids = await events.evaluateAll((events) => [...new Set(events.map((e) => e.getAttribute('data-task')))])
  for (const id of ids.slice(0, 2)) await page.locator('.event[data-task="' + id + '"]').first().click(mark)
  await expect(bar(f)).toContainText('2 selected')
  await page.keyboard.press('ControlOrMeta+a')
  await expect(bar(f)).toContainText(ids.length + ' selected')
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(bar(f)).toHaveCount(0)
})

test('duplicate from a menu, a shortcut or the selection bar keeps subtrees together', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click({ button: 'right' })
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect(f.row('Colors copy')).toBeVisible()
  await page.keyboard.press('Escape')
  await f.row('Values').focus()
  await page.keyboard.press('ControlOrMeta+d')
  await expect(f.row('Values copy')).toBeVisible()
  await page.keyboard.press('Escape')
  await f.row('DIY').click(mark)
  await f.row('Math Review').click(mark)
  await action(f, 'Duplicate')
  expect(await f.order('DIY copy')).toEqual(['Math Review'])
  const data = await f.data()
  expect(data.tasks.filter((t) => t.title === 'Math Review')).toHaveLength(2)
  expect(data.tasks.filter((t) => t.title === 'Math Review copy')).toHaveLength(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(f.row('DIY copy')).toHaveCount(0)
})

test('the panel duplicates notes and gives attachments independent files', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.locator('.note').click()
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.items.add(new File(['paint sample'], 'sample.txt', { type: 'text/plain' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('.note-file')).toHaveText('sample.txt')
  await page.getByRole('button', { name: 'Duplicate task', exact: true }).click()
  const copy = await f.task('Colors copy')
  const source = await f.task('Colors')
  const id = copy.attachments[0].id
  expect(id).not.toBe(source.attachments[0].id)
  expect(copy.body).toBe(source.body.replace(source.attachments[0].id, id))
  const folder = join(f.home, 'Library', 'Attachments')
  expect(readdirSync(folder)).toHaveLength(2)
  expect(readFileSync(join(folder, readdirSync(folder).find((name) => name.startsWith(id))!), 'utf8')).toBe('paint sample')
  await page.reload()
  await f.row('Colors copy').click()
  await expect(page.locator('.note-file')).toHaveText('sample.txt')
})

test('collapsing tasks or hiding the tray clears the selection before a keyboard action', async ({ fold: f }) => {
  await f.row('Calculus').click(mark)
  await f.page.getByRole('button', { name: 'Collapse DIY', exact: true }).click()
  await expect(bar(f)).toHaveCount(0)
  await f.view('Gantt')
  await f.page.locator('.loose[title="Colors"]').click(mark)
  await expect(bar(f)).toContainText('1 selected')
  await f.page.getByRole('button', { name: 'Hide Unscheduled' }).click()
  await expect(bar(f)).toHaveCount(0)
  await f.page.keyboard.press('Backspace')
  expect((await f.task('Colors')).deletedAt).toBeNull()
})

test('the keyboard activates the focused toolbar action instead of completing tasks', async ({ fold: f }) => {
  await f.row('Colors').click(mark)
  await f.row('Composition').click(mark)
  await bar(f).getByRole('button', { name: 'Date' }).focus()
  await f.page.keyboard.press('Space')
  await expect(f.page.getByRole('dialog', { name: 'Reschedule' })).toBeVisible()
  await f.page.keyboard.press('Escape')
  await expect(bar(f)).toContainText('2 selected')
  expect((await f.task('Colors')).doneAt).toBeNull()
})

test('dragging multiple cards nests them together, preserves display order and undoes once', async ({ fold: f }) => {
  await f.row('Colors').click(mark)
  await f.row('Values').click(mark)
  const from = await f.box(f.row('Colors'))
  const to = await f.box(f.row('Composition'))
  await f.drag({ x: from.cx, y: from.cy }, { x: to.x + 60, y: to.cy }, async () => {
    await expect(f.row('Composition')).toHaveClass(/into/)
    await expect(f.page.locator('.ghost[data-count]')).toHaveAttribute('data-count', '2')
  })
  expect(await f.order('Composition')).toEqual(['Values', 'Colors'])
  await expect(bar(f)).toHaveCount(0)
  await f.page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Composition')).toEqual([])
})

test('bulk priority and dragging to another list each have one undo step', async ({ fold: f }) => {
  const select = async () => {
    await f.row('Values').click(mark)
    await f.row('Colors').click(mark)
  }
  await select()
  await f.row('Values').click({ button: 'right' })
  await f.page.getByRole('button', { name: 'High', exact: true }).click()
  expect((await f.task('Colors')).priority).toBe(3)
  expect((await f.task('Values')).priority).toBe(3)
  await select()
  const a = await f.box(f.row('Values'))
  const b = await f.box(f.side('Inbox'))
  await f.drag({ x: a.cx, y: a.cy }, { x: b.cx, y: b.cy })
  expect(await f.order('Inbox')).toEqual(['Values', 'Colors'])
  await f.page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Inbox')).toEqual([])
  await f.page.keyboard.press('ControlOrMeta+z')
  expect((await f.task('Colors')).priority).toBe(0)
  expect((await f.task('Values')).priority).toBe(1)
})

test('dragging Gantt bars together keeps both lengths and the distance between them', async ({ fold: f }) => {
  await f.view('Gantt')
  const event = (title: string) => f.page.locator('[data-bar][data-title="' + title + '"]')
  await event('Calculus').click(mark)
  await event('Linear Algebra').click(mark)
  await expect(bar(f)).toContainText('2 selected')
  const a = await f.box(event('Calculus'))
  const b = await f.box(event('Linear Algebra'))
  await f.drag({ x: a.cx, y: a.cy }, { x: a.cx + 87, y: a.cy }, async () => {
    expect((await f.box(event('Calculus'))).x).toBeCloseTo(a.x + 87, 1)
    expect((await f.box(event('Linear Algebra'))).x).toBeCloseTo(b.x + 87, 1)
  })
  const today = dateKey()
  expect(await f.task('Calculus')).toMatchObject({ date: addDays(today, 1), endDate: addDays(today, 4) })
  expect(await f.task('Linear Algebra')).toMatchObject({ date: addDays(today, -1), endDate: addDays(today, 2) })
  await f.page.keyboard.press('ControlOrMeta+z')
  expect((await f.task('Calculus')).date).toBe(addDays(today, -1))
  expect((await f.task('Linear Algebra')).date).toBe(addDays(today, -3))
})

test('moving several Calendar events shifts every selected day once', async ({ empty: f }) => {
  await f.side('Calendar').click()
  const cells = f.page.locator('.day:not(.dim)')
  for (const [index, title] of [[8, 'Alpha'], [10, 'Beta']] as const) {
    const cell = await f.box(cells.nth(index))
    await f.page.mouse.click(cell.cx, cell.bottom - 12)
    await f.page.locator('.event.drafted input').fill(title)
    await f.page.keyboard.press('Enter')
  }
  const event = (name: string) => f.page.locator('.event', { hasText: name })
  await event('Alpha').click(mark)
  await event('Beta').click(mark)
  await expect(bar(f)).toContainText('2 selected')
  const a = await f.box(event('Alpha'))
  const b = await f.box(cells.nth(15))
  await f.drag({ x: a.cx, y: a.cy }, { x: b.cx, y: b.cy })
  expect((await f.task('Alpha')).date).toBe(await cells.nth(15).getAttribute('data-date'))
  expect((await f.task('Beta')).date).toBe(await cells.nth(17).getAttribute('data-date'))
})

async function pastePair(f: Fold) {
  const { page } = f
  await f.row('Colors').click()
  await page.locator('.note').click()
  await page.evaluate(() => {
    const data = new DataTransfer()
    for (const name of ['red', 'blue']) data.items.add(new File([name], name + '.txt', { type: 'text/plain' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('.note-file')).toHaveCount(2)
  const source = await f.task('Colors')
  const folder = join(f.home, 'Library', 'Attachments')
  return { source, folder }
}

test('a missing second file rolls back the first copy and keeps the source unchanged', async ({ fold: f }) => {
  const { source, folder } = await pastePair(f)
  rmSync(join(folder, source.attachments[1].id + '.txt'))
  await f.page.getByRole('button', { name: 'Duplicate task', exact: true }).click()
  await expect(f.page.getByRole('status')).toContainText('blue.txt')
  await expect.poll(() => readdirSync(folder)).toEqual([source.attachments[0].id + '.txt'])
  expect(await f.task('Colors')).toEqual(source)
  await expect(f.row('Colors copy')).toHaveCount(0)
})

test('switching lists while copying keeps the destination clear and rolls back staged files', async ({ fold: f }) => {
  const { folder } = await pastePair(f)
  const original = readdirSync(folder)
  await f.page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('[aria-label="Duplicate task"]')!.click()
    document.querySelector<HTMLElement>('[data-list="inbox"]')!.click()
  })
  await expect(f.page.getByRole('heading', { name: 'Inbox' })).toBeVisible()
  expect((await f.data()).tasks.some((t) => t.title === 'Colors copy')).toBe(false)
  expect(readdirSync(folder)).toEqual(original)
  await expect(f.page.locator('.panel')).toHaveCount(0)
})
