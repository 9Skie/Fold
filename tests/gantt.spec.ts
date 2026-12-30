import { rmSync } from 'node:fs'
import type { Locator } from '@playwright/test'
import { addDays, dateKey } from '../src/model'
import { createTask } from '../src/operations'
import { expect, Fold, seed, temporaryHome, test } from './desktop'
import { example } from './example'

const today = dateKey()
const PX = 40
const bar = (f: Fold, title: string) => f.page.locator(`[data-bar][data-title="${title}"]`)
const name = (f: Fold, title: string) => f.page.locator(`.g-rail .g-name[aria-label="${title}"]`)
const loose = (f: Fold, title: string) => f.page.locator('.g-loose .loose', { hasText: title })
const tall = async (f: Fold) => Math.round((await f.box(f.page.locator('.g-tray'))).height)
/** Pulls the upper edge of the tray up or down. */
const pull = async (f: Fold, dy: number, during?: () => Promise<void>) => {
  const { y } = await f.box(f.page.locator('.g-grip'))
  await f.drag({ x: 700, y }, { x: 700, y: y + dy }, during)
}
/** The last rows start out under the tray. */
const toEnd = (f: Fold) => f.page.locator('.g-scroll').evaluate((el) => el.scrollTo(el.scrollLeft, el.scrollHeight))
/** Screen x for the middle of a day, from the line that marks today. */
const dayX = async (f: Fold, offset: number) => (await f.box(f.page.locator('.g-line.now'))).cx + offset * PX

test.beforeEach(async ({ fold: f }) => {
  await f.view('Gantt')
  await f.page.waitForTimeout(250)
})

/** The empty row under a column's name. */
const addRow = (f: Fold, column: string) => f.page.locator('.g-name.add', { has: f.page.getByRole('textbox', { name: 'Add task to ' + column, exact: true }) })

test('press on a day in the empty row, drag, and name the new task right inside it', async ({ fold: f }) => {
  const { page } = f
  const row = await f.box(addRow(f, 'Art'))
  const x = await dayX(f, 2)
  const draft = page.locator('.g-bar.drafted')
  const others = async () => (await f.box(bar(f, 'Anatomy'))).y
  const before = await others()
  await page.mouse.move(x, row.cy)
  await expect(page.locator('.g-cell')).toHaveClass(/on/)
  await f.drag({ x, y: row.cy }, { x: x + 3 * PX, y: row.cy }, async () => {
    expect((await f.box(draft)).cy, 'the new bar is under the pointer').toBeCloseTo(row.cy, 0)
    expect(Math.abs((await f.box(draft)).width - (3.5 * PX - 1.5))).toBeLessThan(1)
  })
  const field = page.locator('.g-field input')
  await expect(field).toBeFocused()
  await expect.poll(async () => (await f.box(draft)).width, 'it glides to whole days').toBe(4 * PX - 3)
  const drawn = await f.box(draft)
  expect(await f.box(field), 'the name is written right inside the bar').toEqual(drawn)
  await page.keyboard.type('Gesture drawing')
  expect([await f.box(field), await f.box(draft)], 'which stays as long as its days').toEqual([drawn, drawn])
  await expect(page.locator('.g-name .title', { hasText: 'Gesture drawing' }), 'and shows up in its row as you type').toBeVisible()
  expect(await others(), 'nothing moves until it is there').toBe(before)

  await page.keyboard.press('Enter')
  expect(await f.task('Gesture drawing')).toMatchObject({ date: addDays(today, 2), endDate: addDays(today, 5), parentId: null })
  expect((await f.order('Art'))[0], 'the first of its column, like in Kanban').toBe('Gesture drawing')
  // The empty row is back where it was, ready for the next one. Everything in the column moved down for it.
  await expect.poll(async () => (await f.box(bar(f, 'Gesture drawing'))).y).toBeCloseTo(drawn.y + 36, 0)
  const made = await f.box(bar(f, 'Gesture drawing'))
  expect([made.x, made.width], 'on the days you drew').toEqual([drawn.x, drawn.width])
  expect((await f.box(addRow(f, 'Art'))).y).toBeCloseTo(row.y, 0)
  await expect.poll(others).toBeCloseTo(before + 36, 0)
})

for (const [scale, px] of [['Day', 40], ['Week', 16], ['Month', 5]] as const) {
  test(`${scale} grows from a whole day, follows the pointer both ways and glides to whole days on release`, async ({ fold: f }) => {
    const { page } = f
    await page.locator('.g-corner').getByText(scale, { exact: true }).click()
    await expect(page.locator('.g-track')).not.toHaveClass(/zooming/)
    const x = Math.round((await f.box(page.locator('.g-line.now'))).cx)
    const y = (await f.box(addRow(f, 'Hall'))).cy
    const days = Math.floor(320 / px)
    const anchor = x + days * px
    const draft = page.locator('.g-bar.drafted:not(.going)')
    await page.mouse.move(anchor, y)
    await page.mouse.down()
    const day = { x: anchor - px / 2 + 1.5, right: anchor + px / 2 - 1.5 }
    // The first few pixels already show the whole day you pressed on, in one piece.
    await page.mouse.move(anchor + 5, y)
    await expect.poll(async () => (await f.box(draft)).width).toBeGreaterThanOrEqual(px - 3)
    // Reverse the gesture and make a small adjustment inside the same day.
    for (const end of [anchor + 21, x, x + 1]) {
      await page.mouse.move(end, y, { steps: 4 })
      await expect.poll(async () => {
        const b = await f.box(draft)
        return Math.max(Math.abs(b.x - Math.min(day.x, end)), Math.abs(b.right - Math.max(day.right, end)))
      }).toBeLessThan(1)
      expect(await draft.evaluate((el) => el.getAnimations().some((a) =>
        a instanceof CSSTransition && ['left', 'width'].includes(a.transitionProperty)))).toBe(false)
    }
    await page.mouse.up()
    await expect(page.locator('.g-field input')).toBeFocused()
    await expect.poll(async () => (await f.box(draft)).width).toBe((days + 1) * px - 3)
    await page.keyboard.type('Long task')
    await page.keyboard.press('Enter')
    expect(await f.task('Long task')).toMatchObject({ date: today, endDate: addDays(today, days) })

    const task = bar(f, 'Long task')
    for (const side of ['right', 'left'] as const) {
      const before = await f.box(task)
      const grab = Math.round(side === 'right' ? before.right - 3 : before.x + 3)
      const offset = 2 * px + Math.round(px * 0.35)
      await f.drag({ x: grab, y: before.cy }, { x: grab + offset, y: before.cy }, async () => {
        const distance = side === 'right' ? offset : -offset
        await expect.poll(async () => (await f.box(task)).width).toBeCloseTo(before.width + distance, 1)
      })
      const width = before.width + (side === 'right' ? 2 : -2) * px
      await expect.poll(async () => (await f.box(task)).width).toBe(width)
    }
    expect(await f.task('Long task')).toMatchObject({ date: addDays(today, 2), endDate: addDays(today, days + 2) })
    await page.keyboard.press('ControlOrMeta+z')
    expect(await f.task('Long task')).toMatchObject({ date: today, endDate: addDays(today, days + 2) })

    // Pulled past its other end, it stays one whole day.
    await expect.poll(async () => (await f.box(task)).width).toBe((days + 3) * px - 3)
    const b = await f.box(task)
    await f.drag({ x: b.right - 3, y: b.cy }, { x: b.x + 1, y: b.cy }, async () => {
      expect((await f.box(task)).width).toBe(Math.max(6, px - 3))
    })
    expect(await f.task('Long task')).toMatchObject({ date: today, endDate: null })
    expect((await f.box(task)).width).toBe(Math.max(6, px - 3))
  })
}

test('a drag started during the switch to Month lands on the day under the pointer', async ({ fold: f }) => {
  const { page } = f
  const y = (await f.box(addRow(f, 'Hall'))).cy
  const start = (await f.box(page.locator('.g-rail'))).right + 230
  const end = start + 350
  await page.locator('.g-corner').getByText('Month', { exact: true }).click()
  await page.mouse.move(start, y)
  await page.mouse.down()
  await page.mouse.move(end, y, { steps: 5 })
  await expect(page.locator('.g-track')).not.toHaveClass(/zooming/)
  const draft = page.locator('.g-bar.drafted')
  await expect.poll(async () => (await f.box(draft)).right).toBeCloseTo(end, 0)
  await page.mouse.up()
  const last = Math.floor((end - await dayX(f, 0)) / 5 + 0.5)
  await draft.locator('input').fill('Zoom')
  await page.keyboard.press('Enter')
  expect((await f.task('Zoom')).endDate).toBe(addDays(today, last))
})

test('holding a long drawing at the edge keeps the end under the pointer while the timeline scrolls', async ({ fold: f }) => {
  const { page } = f
  const scroll = page.locator('.g-scroll')
  const start = await scroll.evaluate((el) => el.scrollLeft)
  const edge = Math.floor((await f.box(scroll)).right) - 8
  const y = (await f.box(addRow(f, 'Hall'))).cy
  await page.mouse.move(await dayX(f, 0), y)
  await page.mouse.down()
  await page.mouse.move(edge, y, { steps: 5 })
  await expect.poll(() => scroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(start + 180)
  const draft = page.locator('.g-bar.drafted')
  expect((await f.box(draft)).right).toBeCloseTo(edge, 0)
  await page.mouse.up()
  await expect(draft.locator('input')).toBeFocused()
  const last = Math.floor((edge - await dayX(f, 0)) / PX + 0.5)
  await expect.poll(async () => (await f.box(draft)).width).toBe((last + 1) * PX - 3)
  await page.keyboard.type('Scrolled')
  await page.keyboard.press('Enter')
  expect(await f.task('Scrolled')).toMatchObject({ date: today, endDate: addDays(today, last) })
})

test('one click makes a one-day task, escape or an empty name makes nothing', async ({ fold: f }) => {
  const { page } = f
  const before = (await f.data()).tasks.length
  await toEnd(f)
  const row = await f.box(addRow(f, 'Video'))
  const x = await dayX(f, 7)
  await page.mouse.click(x, row.cy)
  await page.keyboard.type('Nope')
  await page.keyboard.press('Escape')
  await page.mouse.click(x, row.cy)
  // The one that was dropped is still fading.
  await expect(page.locator('.g-bar.drafted:not(.going)')).toBeVisible()
  await page.mouse.click(x + 200, row.cy)
  await expect(page.locator('.g-bar.drafted')).toHaveCount(0)
  expect((await f.data()).tasks).toHaveLength(before)
  // A double-click is just as good as a click.
  await page.mouse.dblclick(x, row.cy)
  await expect(page.locator('.g-field input')).toBeFocused()
  await page.keyboard.type('Color grade')
  await page.keyboard.press('Enter')
  expect(await f.task('Color grade')).toMatchObject({ date: addDays(today, 7), endDate: null })
  expect((await f.order('Video'))[0]).toBe('Color grade')
})

test('a name never leaves its bar, and its row shows all of it', async ({ fold: f }) => {
  const { page } = f
  const draft = page.locator('.g-bar.drafted:not(.going)')
  const field = draft.locator('input')
  const view = page.locator('.g-scroll')
  const scrolled = () => view.evaluate((el) => el.scrollLeft)
  const hint = () => field.evaluate((el) => getComputedStyle(el, '::placeholder').color)
  const row = await f.box(addRow(f, 'Hall'))
  const start = (await f.box(page.locator('.g-rail'))).right
  const end = start + await view.evaluate((el) => el.clientWidth - el.querySelector<HTMLElement>('.g-rail')!.offsetWidth)
  const before = await scrolled()

  await page.mouse.click(await dayX(f, 3), row.cy)
  expect(await hint(), '"New task" doesn’t fit in one day').toBe('rgba(0, 0, 0, 0)')
  await expect(page.locator('.g-name .title', { hasText: 'New task' }), 'so only its row says so').toBeVisible()
  const day = await f.box(draft)
  expect(day.width).toBe(PX - 3)
  const long = 'Gesture drawing' + ', and then some more'.repeat(9)
  await page.keyboard.type(long)
  expect([await f.box(draft), await f.box(field)]).toEqual([day, day])
  await expect(page.locator('.g-name .title', { hasText: long })).toBeVisible()
  await page.keyboard.press('Escape')
  // Two days are enough for it.
  await f.drag({ x: await dayX(f, 3), y: row.cy }, { x: await dayX(f, 4), y: row.cy })
  await expect(field).toBeFocused()
  expect(await hint()).not.toBe('rgba(0, 0, 0, 0)')
  expect(await field.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')

  // At the edge of the window you type in the part you see.
  const last = await dayX(f, Math.round((end - await dayX(f, 0)) / PX))
  await page.mouse.click(Math.min(last, end - 4), row.cy)
  await page.keyboard.type(long)
  expect((await f.box(draft)).right).toBeGreaterThan(end)
  expect((await f.box(field)).right).toBeCloseTo(end, 0)
  await page.keyboard.press('Escape')
  expect(await scrolled(), 'and nothing moves for it').toBe(before)

  // It begins where you can see it, also when the bar begins before that.
  await page.mouse.move(start + 100, row.cy)
  await page.mouse.down()
  await page.mouse.move(start + 300, row.cy, { steps: 4 })
  await page.mouse.wheel(250, 0)
  await expect.poll(async () => (await f.box(draft)).x).toBeLessThan(start - 100)
  await expect.poll(async () => (await f.box(draft)).right).toBeCloseTo(start + 300, 0)
  await page.mouse.up()
  await expect(field).toBeFocused()
  expect((await f.box(field)).x).toBeCloseTo(start, 0)
  await expect.poll(async () => Math.round((await f.box(draft)).right - (await f.box(field)).right)).toBe(0)
  await page.keyboard.press('Escape')

  // Not even in a day this thin. Another scale saves it, like any click elsewhere.
  for (const [scale, next] of [['Week', 'Month'], ['Month', 'Day']]) {
    await page.getByRole('button', { name: scale, exact: true }).click()
    await expect(page.locator('.g-track')).not.toHaveClass(/zooming/)
    await page.mouse.click(await dayX(f, 1), row.cy)
    await page.keyboard.type('In ' + scale)
    expect(await f.box(field)).toEqual(await f.box(draft))
    await page.getByRole('button', { name: next, exact: true }).click()
    await expect(draft).toHaveCount(0)
    expect((await f.order('Hall'))[0]).toBe('In ' + scale)
  }
})

test('only the empty row takes a new task; anywhere else a click just closes what is open', async ({ fold: f }) => {
  const { page } = f
  const before = (await f.data()).tasks.length
  await bar(f, 'Calculus').click()
  await expect(page.locator('.panel')).toBeVisible()
  await toEnd(f)
  const x = await dayX(f, 6)
  for (const spot of [name(f, 'Anatomy'), page.locator('.g-name.group', { hasText: 'Video' }), page.locator('.g-name.group.add')]) {
    const { cy } = await f.box(spot)
    await page.mouse.move(x, cy)
    await expect(page.locator('.g-cell')).not.toHaveClass(/on/)
    await page.mouse.click(x, cy)
    await f.drag({ x, y: cy }, { x: x + 60, y: cy })
    await expect(page.locator('.g-bar.drafted')).toHaveCount(0)
  }
  await expect(page.locator('.panel')).toHaveCount(0)
  expect((await f.data()).tasks).toHaveLength(before)
})

test('"Add task" and "Add column" work like they do in Kanban', async ({ fold: f }) => {
  const { page } = f
  // Every column starts with its own, and "Add column" comes after all of them.
  await expect(page.locator('.g-rail .adder input')).toHaveCount(5)
  for (const column of ['Hall', 'Lab', 'Art', 'Video']) {
    const title = await f.box(page.locator('.g-name.group', { hasText: column }))
    expect((await f.box(addRow(f, column))).y, `right under ${column}`).toBeCloseTo(title.bottom, 0)
  }
  const names = await page.locator('.g-rail .adder input').evaluateAll((all) =>
    all.map((el) => ({ label: el.getAttribute('aria-label') ?? el.getAttribute('placeholder'), y: el.getBoundingClientRect().y }))
      .sort((a, b) => a.y - b.y).map((el) => el.label))
  expect(names).toEqual(['Add task to Hall', 'Add task to Lab', 'Add task to Art', 'Add task to Video', 'Add column'])
  // Each lines up with what it adds.
  const left = async (l: ReturnType<typeof page.locator>) => (await f.box(l)).x
  expect(await left(addRow(f, 'Hall').locator('input'))).toBeCloseTo(await left(name(f, 'Welcome ceremony').locator('.title')), 0)
  expect(await left(page.locator('#column-adder'))).toBeCloseTo(await left(page.locator('.g-name.group h2').first()), 0)

  const field = addRow(f, 'Hall').locator('input')
  for (const title of ['Read', 'Walk']) {
    await field.click()
    await page.keyboard.type(title)
    await page.keyboard.press('Enter')
    // One at a time. Then the keyboard is free again.
    await expect(field).not.toBeFocused()
    await expect(field).toHaveValue('')
  }
  // The newest is on top, right under the row you typed it in.
  expect((await f.order('Hall')).slice(0, 2)).toEqual(['Walk', 'Read'])
  expect(await f.task('Read')).toMatchObject({ date: today, endDate: null })
  await expect.poll(async () => (await f.box(name(f, 'Walk'))).y - (await f.box(addRow(f, 'Hall'))).y).toBeCloseTo(36, 0)

  await page.locator('#column-adder').click()
  await page.keyboard.type('Music')
  await page.keyboard.press('Enter')
  await expect(addRow(f, 'Music')).toBeVisible()
  await expect(page.locator('#column-adder')).not.toBeFocused()
})

test('a line divides the columns, all the way across', async ({ fold: f }) => {
  const { page } = f
  for (const column of ['Lab', 'Art', 'Video']) {
    const title = await f.box(page.locator('.g-name.group', { hasText: column }))
    const line = await page.locator('.g-rule').evaluateAll((all, y) => {
      const el = all.find((el) => Math.abs(el.getBoundingClientRect().y - y) < 1)
      return el && { width: el.getBoundingClientRect().width, color: getComputedStyle(el).backgroundColor }
    }, title.y)
    expect(line, `above ${column}, across the days`).toBeTruthy()
    expect(line!.width).toBeGreaterThan(1200)
    const beside = await page.locator('.g-name.group', { hasText: column }).evaluate((el) => {
      const s = getComputedStyle(el, '::before')
      return { height: s.height, top: s.top, color: s.backgroundColor }
    })
    expect(beside, 'and across the names').toEqual({ height: '1px', top: '0px', color: line!.color })
  }
})

test('a column’s name, its arrow and its delete button are in the middle of the row', async ({ fold: f }) => {
  for (const column of ['Hall', 'Lab', 'Art']) {
    const head = f.page.locator('.g-name.group', { hasText: column })
    await head.hover()
    const row = await f.box(head)
    for (const part of ['h2', '.chev', '.num', '.icon']) {
      expect((await f.box(head.locator(part))).cy, `${part} of ${column}`).toBeCloseTo(row.cy, 0)
    }
  }
})

test('the top bar says what the colors mean, with the same colors as the bars', async ({ fold: f }) => {
  const { page } = f
  const key = page.getByRole('list', { name: 'What the colors mean' })
  await expect(key.getByRole('listitem')).toHaveText(['Upcoming', 'Active', 'Waiting', 'Overdue'])
  for (const [status, title] of [['upcoming', 'Trailer'], ['active', 'Calculus'], ['waiting', 'Anatomy'], ['overdue', 'Perspective']]) {
    await expect(bar(f, title)).toHaveClass(new RegExp(status))
    const [shown, meant] = await page.evaluate(([status, title]) => {
      const probe = document.querySelector(`.color-key .${status}`)!.appendChild(document.createElement('i'))
      probe.style.color = 'var(--key)'
      const color = getComputedStyle(probe).color
      probe.remove()
      return [getComputedStyle(document.querySelector(`[data-bar][data-title="${title}"]`)!).getPropertyValue('--tone'), color]
    }, [status, title])
    expect(shown, status).toBe(meant)
  }
  // It belongs to the Gantt, and makes way when there's no room.
  await f.view('Kanban')
  await expect(key).toHaveCount(0)
  await f.view('Gantt')
  await f.resize(860, 580)
  await expect(key).toBeHidden()
})

test('move a bar, stretch each end, and undo', async ({ fold: f }) => {
  const { page } = f
  const start = await f.task('Anatomy')
  let b = await f.box(bar(f, 'Anatomy'))
  await f.drag({ x: b.cx, y: b.cy }, { x: b.cx + 2 * PX, y: b.cy })
  expect(await f.task('Anatomy')).toMatchObject({ date: addDays(start.date!, 2), endDate: addDays(start.endDate!, 2) })
  await page.waitForTimeout(200)
  b = await f.box(bar(f, 'Anatomy'))
  await f.drag({ x: b.right - 3, y: b.cy }, { x: b.right - 3 + 3 * PX, y: b.cy })
  expect(await f.task('Anatomy')).toMatchObject({ date: addDays(start.date!, 2), endDate: addDays(start.endDate!, 5) })
  await page.waitForTimeout(200)
  b = await f.box(bar(f, 'Anatomy'))
  await f.drag({ x: b.x + 3, y: b.cy }, { x: b.x + 3 + PX, y: b.cy })
  expect((await f.task('Anatomy')).date).toBe(addDays(start.date!, 3))
  for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+z')
  expect(await f.task('Anatomy')).toMatchObject({ date: start.date, endDate: start.endDate })
})

test('drag the dot onto a later task to link them, hover the line to unlink', async ({ fold: f }) => {
  const { page } = f
  const lines = page.locator('.g-arrow')
  const count = await lines.count()
  await toEnd(f)
  const from = await f.box(bar(f, 'Anatomy'))
  const to = await f.box(bar(f, 'Trailer'))
  await page.mouse.move(from.cx, from.cy)
  await f.drag({ x: from.right + 8, y: from.cy }, { x: to.cx, y: to.cy }, async () => {
    await expect(bar(f, 'Trailer')).toHaveClass(/target/)
  })
  const anatomy = await f.task('Anatomy')
  expect((await f.task('Trailer')).dependsOn).toEqual([anatomy.id])
  await expect(lines).toHaveCount(count + 1)
  await expect(bar(f, 'Trailer')).toHaveClass(/waiting/)
  // Linking back would be a loop: nothing lights up and nothing changes.
  await page.mouse.move(to.cx, to.cy)
  await f.drag({ x: to.right + 8, y: to.cy }, { x: from.cx, y: from.cy }, async () => {
    await expect(bar(f, 'Anatomy')).not.toHaveClass(/target/)
  })
  expect((await f.task('Anatomy')).dependsOn).toEqual(anatomy.dependsOn)

  const cut = page.getByRole('button', { name: 'Remove dependency of Trailer' })
  await expect(cut).toHaveCSS('opacity', '0')
  const at = await f.box(cut)
  await page.mouse.move(at.cx, at.cy)
  await expect(cut).toHaveClass(/near/)
  await page.mouse.click(at.cx, at.cy)
  expect((await f.task('Trailer')).dependsOn).toEqual([])
})

test('the button that removes a line is never covered by a bar', async ({ fold: f }) => {
  const { page } = f
  const cuts = page.locator('.g-cut')
  expect(await cuts.count()).toBeGreaterThan(3)
  for (const label of await cuts.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')!))) {
    const one = page.getByRole('button', { name: label, exact: true }).first()
    const at = await f.box(one)
    // Get there along the line, the way a hand would.
    await page.mouse.move(at.cx, at.cy)
    await expect(one).toHaveClass(/near/)
    await expect(one).toHaveCSS('opacity', '1')
    const covered = await one.evaluate((el) => {
      const b = el.getBoundingClientRect()
      // Also a little outside of what shows, so it's easy to hit.
      const inside = [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]
      return inside.filter(([x, y]) => !el.contains(document.elementFromPoint(b.x + b.width / 2 + x, b.y + b.height / 2 + y)))
    })
    expect(covered, label).toEqual([])
    await page.mouse.move(at.cx, 70)
    await expect(one).toHaveCSS('opacity', '0')
  }
})

test('the X that takes a line away is exactly as big as the dot that makes one', async ({ fold: f }) => {
  const { page } = f
  const size = async (el: Locator, part?: string) => {
    await page.waitForTimeout(200)
    return el.evaluate((el, part) => {
      const { width, height, scale, boxSizing } = getComputedStyle(el, part)
      return [parseFloat(width) * (parseFloat(scale) || 1), parseFloat(height) * (parseFloat(scale) || 1), boxSizing]
    }, part)
  }
  const dot = bar(f, 'Opening speech').locator('.dot')
  const cut = page.getByRole('button', { name: 'Remove dependency of Anatomy' })
  const [d, x] = [await f.box(dot), await f.box(cut)]
  await page.mouse.move(d.x - 30, d.cy)
  const rest = await size(dot, '::after')
  await page.mouse.move(d.cx, d.cy)
  const near = await size(dot, '::after')
  // On the line, but not on the X.
  await page.mouse.move(x.cx + 20, x.cy + 18)
  await expect(cut).toHaveCSS('opacity', '1')
  expect(await size(cut)).toEqual(rest)
  await page.mouse.move(x.cx, x.cy)
  expect(await size(cut)).toEqual(near)
  expect(near[0]).toBeGreaterThan(rest[0] as number)
})

test('unscheduled tasks keep to a fixed tray that resizes smoothly up and down', async ({ fold: f }) => {
  const { page } = f
  const tray = page.locator('.g-tray')
  expect((await f.box(tray)).height).toBe(172)
  const loose = page.locator('.g-loose')
  expect(await loose.evaluate((el) => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth), 'scrolls down, never sideways').toBe(true)

  const grip = await f.box(page.locator('.g-grip'))
  await page.mouse.move(700, grip.y)
  await page.mouse.down()
  for (let i = 1; i <= 60; i++) {
    await page.mouse.move(700, grip.y - i)
    if (i % 10 === 0) expect((await f.box(tray)).height, 'follows the pointer pixel by pixel').toBe(172 + i)
  }
  await page.mouse.up()
  // It can't swallow the chart, also not when the window gets smaller.
  await f.drag({ x: 700, y: grip.y - 60 }, { x: 700, y: 60 })
  expect((await f.box(page.locator('.g-scroll'))).height).toBeGreaterThanOrEqual(198)
  await f.resize(1440, 580)
  await expect.poll(() => tall(f)).toBe(328)
  expect((await f.box(page.locator('.g-scroll'))).height).toBeGreaterThanOrEqual(198)
  await f.resize(1440, 900)
  await page.locator('.g-grip').dblclick()
  await expect.poll(() => tall(f)).toBe(172)

  // More loose tasks don't take more room.
  await page.keyboard.press('ControlOrMeta+n')
  await page.keyboard.type('Another loose one')
  await page.keyboard.press('Enter')
  expect((await f.box(tray)).height).toBe(172)
})

test('hide the tray with its button, and it comes back as it was', async ({ fold: f }) => {
  const { page } = f
  const button = page.locator('.g-tray header button')
  // Small enough that the list still scrolls when the tray is hidden.
  await f.resize(1440, 640)
  await pull(f, -40)
  await page.locator('.g-scroll').evaluate((el) => el.scrollTo(el.scrollLeft, 60))
  await page.waitForTimeout(300)
  const slide = () => page.evaluate(async () => {
    const at = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    const frames: { tray: number; row: string; bottom: number }[] = []
    document.querySelector<HTMLElement>('.g-tray header button')!.click()
    const start = performance.now()
    while (performance.now() - start < 420) {
      await new Promise(requestAnimationFrame)
      const bar = at('[data-bar][data-title="Calculus"]')
      frames.push({ tray: at('.g-tray').height, row: bar.x + ' ' + bar.y, bottom: at('.g-scroll').bottom + 1 + at('.g-tray').height })
    }
    return frames
  })
  await expect(button).toHaveAttribute('title', 'Hide Unscheduled')
  for (const hiding of [true, false]) {
    const frames = await slide()
    const heights = frames.map((x) => x.tray)
    expect(heights.at(-1)).toBeCloseTo(hiding ? 44 : 212, 0)
    expect(new Set(heights.map(Math.round)).size, 'in-between heights').toBeGreaterThan(6)
    for (let i = 1; i < heights.length; i++) expect(hiding ? heights[i] <= heights[i - 1] + 0.5 : heights[i] >= heights[i - 1] - 0.5).toBe(true)
    expect(new Set(frames.map((x) => x.row)).size, 'the bars stay where they are').toBe(1)
    expect(new Set(frames.map((x) => Math.round(x.bottom))).size, 'the days take its room at the same time').toBe(1)
    await expect(button).toHaveAttribute('aria-expanded', String(!hiding))
    await expect(page.locator('.g-tray .num'), 'the header stays').toHaveText('22')
    await expect(button).toBeInViewport({ ratio: 1 })
    // What you can't see, you can't reach with Tab either.
    const check = loose(f, 'Exhibition map').locator('.check')
    await check.evaluate((el) => (el as HTMLElement).focus())
    if (hiding) await expect(check).not.toBeFocused()
    else await expect(check).toBeFocused()
  }

  await button.click()
  await page.reload()
  await f.side('Science Festival').click()
  await f.view('Gantt')
  expect(await tall(f), 'it is remembered').toBe(44)
  await page.getByRole('button', { name: 'Show Unscheduled' }).click()
  await expect.poll(() => tall(f)).toBe(212)
})

test('pull the tray all the way down to hide it, and up to have it back', async ({ fold: f }) => {
  const { page } = f
  const button = page.locator('.g-tray header button')
  const settled = async (height: number, shown: boolean) => {
    await expect.poll(() => tall(f)).toBe(height)
    await expect(button).toHaveAttribute('aria-expanded', String(shown))
  }
  await pull(f, -60)
  await settled(232, true)
  await pull(f, 400, async () => { expect(await tall(f), 'its header is always there').toBe(44) })
  await settled(44, false)
  await pull(f, -12)
  await settled(232, true)
  // Too small for a single task, so it's hidden as well.
  await pull(f, 150)
  await settled(44, false)
  await pull(f, -160)
  await settled(204, true)
  await pull(f, -90)
  await settled(294, true)
  // Escape puts it back, whichever way you were going.
  await pull(f, 400, async () => { await page.keyboard.press('Escape') })
  await settled(294, true)
  await button.click()
  await settled(44, false)
  await pull(f, -200, async () => { await page.keyboard.press('Escape') })
  await settled(44, false)
  await page.locator('.g-grip').dblclick()
  await settled(172, true)
})

test('while the tray is hidden its header takes a bar or a name', async ({ fold: f }) => {
  const { page } = f
  const tray = page.locator('.g-tray')
  await page.getByRole('button', { name: 'Hide Unscheduled' }).click()
  await expect.poll(() => tall(f)).toBe(44)
  const { tasks } = await f.data()
  const { cy } = await f.box(tray)
  const b = await f.box(bar(f, 'Anatomy'))
  for (const from of [{ x: b.cx, y: b.cy }, await hold(f, name(f, 'Anatomy'))]) {
    await f.drag(from, { x: 700, y: cy }, async () => { await expect(tray).toHaveClass(/target/) })
    await landed(f)
    expect(await f.task('Anatomy')).toMatchObject({ date: null, endDate: null })
    await expect(name(f, 'Anatomy')).toHaveCount(0)
    await expect(tray.locator('.num')).toHaveText('23')
    await expect(tray).not.toHaveClass(/target/)
    expect(await tall(f), 'it stays hidden').toBe(44)
    await undo(f, tasks)
    await expect(bar(f, 'Anatomy')).toBeVisible()
  }
})

test('the columns in the tray are equal and apart, and keep their names in view', async ({ fold: f }) => {
  const { page } = f
  const columns = () => page.locator('.g-loose > div').evaluateAll((all) => all.map((el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    const line = getComputedStyle(el)
    return { x, y, width, height, line: line.borderLeftStyle + ' ' + line.borderLeftWidth, name: el.querySelector('h3')!.getBoundingClientRect().y }
  }))
  const before = await columns()
  expect(before).toHaveLength(4)
  before.forEach((c, i) => {
    expect(c.width).toBeCloseTo(before[0].width, 0)
    expect([c.y, c.height], 'the line between two goes all the way down').toEqual([before[0].y, before[0].height])
    expect(c.line).toBe('solid 1px')
    if (i) expect(c.x, 'right beside the one before it').toBeCloseTo(before[i - 1].x + before[i - 1].width, 0)
  })
  await page.locator('.g-loose').evaluate((el) => el.scrollTo(0, 90))
  const after = await columns()
  expect(after[0].y).toBe(before[0].y - 90)
  for (const [i, c] of after.entries()) expect(Math.abs(c.name - before[i].name)).toBeLessThanOrEqual(1)

  // With less room they go on below.
  await f.resize(860, 580)
  await expect.poll(async () => new Set((await columns()).map((c) => c.y)).size).toBe(2)
  expect(await page.locator('.g-loose').evaluate((el) => el.scrollWidth <= el.clientWidth), 'never sideways').toBe(true)
})

test('drag from the tray onto a day, and a bar back into the tray', async ({ fold: f }) => {
  const { page } = f
  const chip = await f.box(page.locator('.loose', { hasText: 'Exhibition map' }))
  await f.drag({ x: chip.cx, y: chip.cy }, { x: await dayX(f, 5), y: 300 }, async () => {
    await expect(bar(f, 'Exhibition map'), 'a live preview').toBeVisible()
  })
  expect(await f.task('Exhibition map')).toMatchObject({ date: addDays(today, 5), endDate: null })
  await expect(page.locator('.loose', { hasText: 'Exhibition map' })).toHaveCount(0)
  await page.waitForTimeout(250)
  const b = await f.box(bar(f, 'Exhibition map'))
  await f.drag({ x: b.cx, y: b.cy }, { x: b.cx, y: 840 }, async () => {
    await expect(page.locator('.g-tray')).toHaveClass(/target/)
  })
  expect((await f.task('Exhibition map')).date).toBeNull()
  await expect(page.locator('.loose', { hasText: 'Exhibition map' })).toBeVisible()
})

test('day, week and month keep the same date in the middle, and Today brings you back', async ({ fold: f }) => {
  const { page } = f
  const scroll = page.locator('.g-scroll')
  await scroll.evaluate((el) => el.scrollBy(4000, 0))
  await expect(page.locator('.g-today')).toBeVisible()
  const middle = (px: number) => scroll.evaluate((el, px) => (el.scrollLeft + (el.clientWidth - 240) / 2) / px, px)
  const day = await middle(40)
  // The scale glides, so wait for it to arrive.
  for (const [scale, px] of [['Week', 16], ['Month', 5], ['Day', 40]] as const) {
    await page.getByRole('button', { name: scale, exact: true }).click()
    await expect.poll(async () => Math.abs((await middle(px)) - day)).toBeLessThan(0.5)
    await expect(page.locator('.g-track.zooming')).toHaveCount(0)
  }
  await page.locator('.g-today').click()
  await expect(page.locator('.g-today')).toHaveCount(0)
})

test('opening a bar near the edge pushes it along with the panel', async ({ fold: f }) => {
  const { page } = f
  await page.locator('.g-scroll').evaluate((el) => el.scrollBy(-500, el.scrollHeight))
  await page.waitForTimeout(100)
  const title = 'Trailer'
  const before = await f.box(bar(f, title))
  await page.mouse.click(before.cx, before.cy)
  await page.waitForTimeout(450)
  const after = await f.box(bar(f, title))
  const panel = await f.box(page.locator('.panel-track'))
  expect(before.right, 'the panel would have covered it').toBeGreaterThan(panel.x)
  expect(after.right).toBeLessThanOrEqual(panel.x)
  expect(after.x).toBeGreaterThan(panel.x - 100)
})

test('names stay beside their bars while scrolling, and a click opens the task', async ({ fold: f }) => {
  const { page } = f
  await page.locator('.g-scroll').evaluate((el) => el.scrollBy(120, 0))
  for (const title of ['Opening speech', 'Calculus', 'Trailer']) {
    expect((await f.box(name(f, title))).cy).toBeCloseTo((await f.box(bar(f, title))).cy, 0)
  }
  await bar(f, 'Calculus').click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Calculus')
})

test('pull the edge of the names to make them wider', async ({ fold: f }) => {
  const { page } = f
  const edge = page.locator('.g-edge')
  const wide = async () => Math.round((await f.box(page.locator('.g-rail'))).width)
  const pull = async (dx: number, during?: () => Promise<void>) => {
    const e = await f.box(edge)
    await f.drag({ x: e.cx, y: 300 }, { x: e.cx + dx, y: 300 }, during)
  }
  const before = await f.box(bar(f, 'Calculus'))
  await page.evaluate(() => {
    const changed = ((window as any).changed = new Set<string>())
    new MutationObserver((all) => all.forEach((m) => changed.add((m.target as Element).className)))
      .observe(document.querySelector('.gantt')!, { subtree: true, childList: true, attributes: true })
  })
  await pull(100, async () => {
    expect(await wide()).toBe(340)
    expect((await f.box(page.locator('.g-corner'))).width).toBe(340)
    expect((await f.box(bar(f, 'Calculus'))).x).toBeCloseTo(before.x + 100, 0)
    const changed = await page.evaluate(() => [...(window as any).changed] as string[])
    expect(changed.filter((c) => !/g-strip|g-cell/.test(c)), 'only the width changes, no row is drawn again').toEqual(['gantt'])
  })
  expect(await wide()).toBe(340)
  await pull(-400)
  expect(await wide(), 'not too small').toBe(160)
  await pull(600)
  expect(await wide(), 'not too big').toBe(420)

  await page.reload()
  await f.side('Science Festival').click()
  await f.view('Gantt')
  expect(await wide(), 'it is remembered').toBe(420)
  await edge.dblclick()
  expect(await wide(), 'a double-click puts it back').toBe(240)

  // It takes no clicks from the names and bars beside it.
  await page.locator('.g-scroll').evaluate((el) => el.scrollBy(100, 0))
  const e = await f.box(edge)
  const title = page.getByRole('textbox', { name: 'Title' })
  await page.mouse.click(e.x - 1, (await f.box(name(f, 'Calculus'))).cy)
  await expect(title).toHaveValue('Calculus')
  await page.mouse.click(e.right + 1, (await f.box(bar(f, 'Linear Algebra'))).cy)
  await expect(title).toHaveValue('Linear Algebra')
  await page.keyboard.press('Escape')

  await f.resize(860, 580)
  await page.waitForTimeout(400)
  await pull(400)
  const view = (await f.box(page.locator('.gantt'))).width
  expect(await wide(), 'never more than half of the view').toBe(Math.round(view / 2))
})

test('escape while moving a bar puts it back, and letting go after that makes nothing', async ({ fold: f }) => {
  const { page } = f
  const tasks = (await f.data()).tasks
  const b = await f.box(bar(f, 'Anatomy'))
  await page.mouse.move(b.cx, b.cy)
  await page.mouse.down()
  await page.mouse.move(b.cx + 90, b.cy, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.move(b.right + 150, b.cy)
  await page.mouse.up()
  await expect(page.locator('.g-bar.drafted')).toHaveCount(0)
  await expect.poll(async () => (await f.box(bar(f, 'Anatomy'))).x).toBeCloseTo(b.x, 0)
  expect((await f.data()).tasks).toEqual(tasks)
})

test('far down a long list the dates stay, rows are there, and the arrow keys go on', async () => {
  const { data } = example()
  const video = data.sections.at(-1)!
  for (let i = 0; i < 200; i++) data.tasks.push(createTask(video.id, 'Clip ' + i, null, { date: today }))
  const home = temporaryHome()
  seed(home, data)
  const f = await Fold.open(home)
  const { page } = f
  await f.side('Science Festival').click()
  await f.view('Gantt')
  const head = await f.box(page.locator('.g-head'))
  await name(f, 'Calculus').focus()
  await page.locator('.g-scroll').evaluate((el) => el.scrollTo(el.scrollLeft, el.scrollHeight))
  await expect(name(f, 'Clip 199')).toBeVisible()
  expect((await f.box(name(f, 'Clip 199'))).cy).toBeCloseTo((await f.box(bar(f, 'Clip 199'))).cy, 0)
  expect((await f.box(page.locator('.g-head'))).y).toBe(head.y)
  expect(await page.locator('.g-bar').count(), 'only what is near the view is drawn').toBeLessThan(100)
  await page.keyboard.press('ArrowDown')
  await expect(name(f, 'Probability & Stats')).toBeFocused()
  await expect(name(f, 'Probability & Stats')).toBeInViewport()

  // What you hold comes along all the way, even though its own row is far out of sight.
  const at = await hold(f, name(f, 'Probability & Stats'))
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 8, at.y + 8, { steps: 3 })
  await page.mouse.wheel(0, 9000)
  await expect(name(f, 'Clip 198')).toBeInViewport()
  const to = await on(f, name(f, 'Clip 198'), 1)
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.mouse.up()
  await landed(f)
  expect((await f.order('Video')).slice(-3)).toEqual(['Clip 198', 'Probability & Stats', 'Clip 199'])
  expect((await f.box(name(f, 'Probability & Stats'))).cy).toBeCloseTo((await f.box(bar(f, 'Probability & Stats'))).cy, 0)
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
  expect(f.problems).toEqual([])
})

test('cards are the ones from Kanban: whole, with their priority, their number and their folds', async ({ fold: f }) => {
  const { page } = f
  // DIY and Math Review have no date of their own, but something in them does.
  expect(await page.locator('.g-name[tabindex]').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual([
    'Welcome ceremony', 'Opening speech', 'DIY', 'Math Review', 'Linear Algebra', 'Calculus', 'Probability & Stats',
    'Prototype a paper bridge for the demo day', 'Perspective', 'Anatomy', 'Trailer',
  ])
  for (const [row, priority] of [[name(f, 'Linear Algebra'), 'p3'], [name(f, 'DIY'), 'p0'], [loose(f, 'Values'), 'p1'], [loose(f, 'Colors'), 'p0']] as const) {
    await expect(row.locator('.check')).toHaveClass(new RegExp(`\\b${priority}\\b`))
  }
  await expect(page.locator('.g-name.group .num')).toHaveText(['1 of 5 scheduled', '4 of 19 scheduled', '2 of 7 scheduled', '1 of 2 scheduled'])
  // The tray is no place for making new things.
  await expect(page.locator('.g-loose').locator('input, textarea, button:not(.chev, .check)')).toHaveCount(0)

  await page.getByRole('button', { name: 'Collapse DIY' }).click()
  await expect(name(f, 'Math Review')).toHaveCount(0)
  await expect(page.locator('.g-arrow:not(.going)'), 'no line to a bar that is folded away').toHaveCount(1)
  const count = page.locator('.g-tray .num')
  await expect(count).toHaveText('22')
  await loose(f, 'Robot build').scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: 'Collapse Robot build' }).click()
  await expect(loose(f, 'Gearboxes')).toHaveCount(0)
  await expect(count, 'folded ones still count').toHaveText('22')
  await f.view('Kanban')
  await expect(f.row('DIY')).toBeVisible()
  for (const title of ['Math Review', 'Gearboxes']) await expect(f.row(title)).toHaveCount(0)
})

test('a task without a date gets one in its own row, by a click or by drawing', async ({ fold: f }) => {
  const { page } = f
  const title = 'Math Review'
  const { cy } = await f.box(name(f, title))
  const x = await dayX(f, 2)
  const undo = async () => {
    await page.keyboard.press('ControlOrMeta+z')
    await expect(bar(f, title)).toHaveCount(0)
    expect((await f.task(title)).date).toBeNull()
  }
  await page.mouse.move(x, cy)
  await expect(page.locator('.g-cell')).toHaveClass(/on/)
  const frames = page.evaluate((title) => new Promise<string[]>((done) => {
    const seen: string[] = []
    const until = performance.now() + 400
    requestAnimationFrame(function look(now) {
      const el = document.querySelector(`[data-bar][data-title="${title}"]`)
      const b = el?.getBoundingClientRect()
      if (b) seen.push([Math.round(b.x), Math.round(b.y), getComputedStyle(el!).opacity].join())
      if (now < until) requestAnimationFrame(look)
      else done(seen)
    })
  }), title)
  await page.mouse.click(x, cy)
  expect(new Set(await frames).size, 'there at once, without sliding or fading in').toBe(1)
  expect(await f.task(title)).toMatchObject({ date: addDays(today, 2), endDate: null })
  await undo()

  // A double-click is just as good as a click. It doesn't also open the task.
  await page.mouse.dblclick(x, cy)
  expect((await f.task(title)).date).toBe(addDays(today, 2))
  await expect(page.locator('.panel')).toHaveCount(0)
  await undo()

  for (const days of [3, -3]) {
    await f.drag({ x, y: cy }, { x: x + days * PX, y: cy }, async () => {
      const drawing = await f.box(bar(f, title))
      expect(drawing.cy, 'under the pointer').toBeCloseTo(cy, 0)
      expect(drawing.width).toBeCloseTo((Math.abs(days) + 0.5) * PX - 1.5, 0)
    })
    expect(await f.task(title)).toMatchObject({ date: addDays(today, Math.min(2, 2 + days)), endDate: addDays(today, Math.max(2, 2 + days)) })
    await undo()
  }

  const { tasks } = await f.data()
  await page.mouse.move(x, cy)
  await page.mouse.down()
  await page.mouse.move(x + 90, cy, { steps: 4 })
  await expect(bar(f, title)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.move(x + 200, cy)
  await page.mouse.up()
  await expect(bar(f, title)).toHaveCount(0)
  expect((await f.data()).tasks).toEqual(tasks)
})

test('a subtask from the tray brings its whole card, and what you hold is always in view', async ({ fold: f }) => {
  const { page } = f
  await loose(f, 'Gearboxes').scrollIntoViewIfNeeded()
  const from = await f.box(loose(f, 'Gearboxes').locator('.title'))
  await page.mouse.move(from.cx, from.cy)
  await page.mouse.down()
  await page.mouse.move(from.cx + 20, from.cy - 8, { steps: 4 })
  const held = await f.box(page.locator('.ghost .title'))
  expect(Math.abs(held.x - from.x - 20), 'its name stays where you grabbed it').toBeLessThan(4)
  await page.mouse.move(await dayX(f, 5), 300, { steps: 8 })
  await expect(bar(f, 'Gearboxes')).toBeInViewport({ ratio: 1 })
  await page.mouse.up()
  expect((await f.task('Gearboxes')).date).toBe(addDays(today, 5))
  for (const title of ['Robot build', 'Wheel mounts', 'Test drive']) {
    await expect(name(f, title)).toBeVisible()
    await expect(loose(f, title)).toHaveCount(0)
  }
  await page.keyboard.press('ControlOrMeta+z')
  await expect(name(f, 'Robot build')).toHaveCount(0)
  await expect(loose(f, 'Gearboxes')).toBeVisible()

  // The last row of the last column is under the tray until you need it.
  await page.locator('.g-loose').evaluate((el) => el.scrollTo(0, 0))
  const chip = await f.box(loose(f, 'Closing montage'))
  await f.drag({ x: chip.cx, y: chip.cy }, { x: await dayX(f, 5), y: 300 }, async () => {
    await expect(bar(f, 'Closing montage')).toBeInViewport({ ratio: 1 })
  })
})

test('a bar let go in the tray shows where its task went', async ({ fold: f }) => {
  const { page } = f
  /** Lets go of a bar in the tray, and says where the name you were holding was last seen. */
  const drop = async (title: string, y = 840) => {
    const b = await f.box(bar(f, title))
    let last!: Promise<{ x: number; y: number }>
    await f.drag({ x: b.cx, y: b.cy }, { x: b.cx + 100, y }, async () => {
      last = page.evaluate(() => new Promise((done) => {
        let at = { x: 0, y: 0 }
        requestAnimationFrame(function look() {
          const b = document.querySelector('.ghost')?.getBoundingClientRect()
          if (!b) return done(at)
          at = { x: b.x, y: b.y }
          requestAnimationFrame(look)
        })
      }))
    })
    expect((await f.task(title)).date).toBeNull()
    return last
  }
  const near = async (at: { x: number; y: number }, row: Locator, there = row.locator('.title')) => {
    const to = await f.box(there)
    expect(Math.hypot(at.x - to.x, at.y - to.y), 'the name went there').toBeLessThan(40)
  }
  const undo = async (title: string) => {
    await page.keyboard.press('ControlOrMeta+z')
    await expect(bar(f, title)).toBeVisible()
    await page.waitForTimeout(300)
  }

  // It was the only date in its card, so the whole card is in the tray now.
  let at = await drop('Opening speech')
  await expect(name(f, 'Welcome ceremony')).toHaveCount(0)
  await expect(loose(f, 'Welcome ceremony')).toBeInViewport({ ratio: 1 })
  await near(at, loose(f, 'Opening speech'))
  await undo('Opening speech')

  // Others in the card still have a date, so it stays in the chart, without its bar.
  at = await drop('Calculus')
  await expect(bar(f, 'Calculus')).toHaveCount(0)
  await expect(loose(f, 'Calculus')).toHaveCount(0)
  await near(at, name(f, 'Calculus'))
  await undo('Calculus')

  // The tray scrolls to it.
  await page.locator('.g-loose').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  at = await drop('Prototype a paper bridge for the demo day')
  await expect(loose(f, 'Prototype')).toBeInViewport({ ratio: 1 })
  await near(at, loose(f, 'Prototype'))
  await undo('Prototype a paper bridge for the demo day')

  // Hidden, it only has its header to show.
  await page.getByRole('button', { name: 'Hide Unscheduled' }).click()
  await expect.poll(() => tall(f)).toBe(44)
  at = await drop('Opening speech', 878)
  await near(at, page.locator('.g-tray'), page.locator('.g-tray h2'))
})

test('narrow names never push out the button that deletes a column', async ({ fold: f }) => {
  const { page } = f
  await page.locator('.g-name.group h2', { hasText: 'Lab' }).dblclick()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Computer Science and Engineering')
  await page.keyboard.press('Enter')
  const edge = await f.box(page.locator('.g-edge'))
  await f.drag({ x: edge.cx, y: 300 }, { x: edge.cx - 400, y: 300 })
  const head = page.locator('.g-name.group', { hasText: 'Computer Science' })
  const parts = () => head.evaluate((el) => ({ over: el.scrollWidth - el.clientWidth, name: el.querySelector('h2')!.getBoundingClientRect().width }))
  const rest = await parts()
  expect(rest.over).toBe(0)
  expect(rest.name, 'there is still some of its name').toBeGreaterThan(40)
  await head.hover()
  await expect(head.getByRole('button', { name: /^Delete column/ })).toBeVisible()
  expect(await parts(), 'and it stays as it is').toEqual(rest)
})

test('deleting with the keyboard goes on with the next row', async ({ fold: f }) => {
  const { page } = f
  await name(f, 'Math Review').focus()
  await page.keyboard.press('Delete')
  await expect(name(f, 'Prototype a paper bridge for the demo day')).toBeFocused()
  await expect(loose(f, 'DIY'), 'nothing in it has a date anymore').toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(name(f, 'Math Review')).toBeVisible()
})

/* Moving tasks around by their names. Everything Kanban can do. */

/** Where to press to pick up a row. */
const hold = async (f: Fold, row: Locator) => {
  const b = await f.box(row.locator('.title'))
  return { x: b.x + 12, y: b.cy }
}
/** A place on a row: -1 is its upper edge, 0 the middle, 1 its lower edge. */
const on = async (f: Fold, row: Locator, side = 0) => {
  const b = await f.box(row)
  return { x: b.x + 120, y: b.cy + side * (b.height / 2 - 3) }
}
const column = (f: Fold, title: string) => f.page.locator('.g-name.group', { has: f.page.locator('h2', { hasText: title }) })
const shownIn = async (f: Fold) => f.page.locator('.g-rail > :is(.g-name[tabindex], .g-name.group:not(.add))').evaluateAll((all) =>
  all.map((el) => ({ y: el.getBoundingClientRect().y, text: el.getAttribute('aria-label') ?? el.querySelector('h2')!.textContent! }))
    .sort((a, b) => a.y - b.y).map((el) => el.text))
/** What you held has landed, and nothing is left half see-through. */
const landed = async (f: Fold) => {
  await expect(f.page.locator('.ghost, .drop-line, .lifted, .landing')).toHaveCount(0)
  await f.page.waitForTimeout(250)
}
const undo = async (f: Fold, tasks: unknown) => {
  await f.page.keyboard.press('ControlOrMeta+z')
  expect((await f.data()).tasks, 'one step back').toEqual(tasks)
  await f.page.waitForTimeout(280)
}

test('drag a name to change the order, or onto another to make it a subtask', async ({ fold: f }) => {
  const { page } = f
  const { tasks } = await f.data()
  const [perspective, anatomy] = [name(f, 'Perspective'), name(f, 'Anatomy')]
  const rest = ['Values', 'Colors', 'Composition', 'Environment', '3D Assist']

  await f.drag(await hold(f, anatomy), await on(f, perspective, -1), async () => {
    await expect(anatomy).toHaveClass(/lifted/)
    await expect(bar(f, 'Anatomy'), 'its bar comes along').toHaveClass(/lifted/)
    const line = await f.box(page.locator('.drop-line'))
    expect(line.cy).toBeCloseTo((await f.box(perspective)).y, 0)
  })
  await landed(f)
  expect(await f.order('Art')).toEqual(['Anatomy', 'Perspective', ...rest])
  expect((await f.box(anatomy)).y).toBeLessThan((await f.box(perspective)).y)
  expect((await f.box(bar(f, 'Anatomy'))).cy).toBeCloseTo((await f.box(anatomy)).cy, 0)
  await expect(page.locator('.panel'), 'a drag is not a click').toHaveCount(0)
  await undo(f, tasks)

  // The last one you see here. The ones without a date stay where they are in Kanban.
  await f.drag(await hold(f, perspective), await on(f, anatomy, 1))
  await landed(f)
  expect(await f.order('Art')).toEqual(['Anatomy', 'Perspective', ...rest])
  await undo(f, tasks)

  await f.drag(await hold(f, anatomy), await on(f, perspective), async () => {
    await expect(perspective).toHaveClass(/into/)
    await expect(page.locator('.drop-line')).toHaveCSS('opacity', '0')
  })
  await landed(f)
  expect(await f.order('Perspective')).toEqual(['Anatomy'])
  expect((await f.box(anatomy.locator('.check'))).x).toBeCloseTo((await f.box(perspective.locator('.check'))).x + 20, 0)
  await undo(f, tasks)

  // Let go where it was, or stopped halfway: nothing changes and there is nothing to undo.
  const at = await hold(f, anatomy)
  await f.drag(at, { x: at.x + 14, y: at.y + 6 })
  await landed(f)
  const over = await on(f, perspective)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(over.x, over.y, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await landed(f)
  await expect(perspective).not.toHaveClass(/into/)
  expect((await f.data()).tasks).toEqual(tasks)
})

test('move left at the end of a group to step out of it', async ({ fold: f }) => {
  const { page } = f
  const { tasks } = await f.data()
  const last = name(f, 'Probability & Stats')
  // By itself: pulled one level to the left, then all the way.
  for (const [left, parent] of [[20, 'DIY'], [40, null]] as const) {
    const at = await hold(f, last)
    await f.drag(at, { x: at.x - left, y: at.y })
    await landed(f)
    expect((await f.task('Probability & Stats')).parentId).toBe(parent && (await f.task(parent)).id)
    await undo(f, tasks)
  }
  expect(await f.order('Lab')).toEqual(['DIY', 'Prototype a paper bridge for the demo day', ...(await f.order('Lab')).slice(2)])

  // Below a group, the pointer says how deep. Straight below it stays inside.
  const blender = await hold(f, name(f, 'Perspective'))
  const below = await on(f, last, 1)
  const deep = (await f.box(last.locator('.check'))).x
  for (const [x, parent] of [[deep + 30, 'Math Review'], [deep - 8, 'DIY'], [deep - 28, null]] as const) {
    await f.drag(blender, { x, y: below.y }, async () => {
      await expect(page.locator('.drop-line')).toHaveCSS('opacity', '1')
    })
    await landed(f)
    expect((await f.task('Perspective')).parentId).toBe(parent && (await f.task(parent)).id)
    expect((await f.task('Perspective')).sectionId).toBe((await f.task('DIY')).sectionId)
    await undo(f, tasks)
  }
})

test('move a task to another column: on top by its name or its "Add task", or to the end of it', async ({ fold: f }) => {
  const { page } = f
  const { tasks, sections } = await f.data()
  const anatomy = name(f, 'Anatomy')
  const cs = await f.order('Lab')

  // The column's name lights up for both.
  for (const spot of [addRow(f, 'Lab'), column(f, 'Lab')]) {
    await f.drag(await hold(f, anatomy), await on(f, spot, 0.4), async () => {
      await expect(column(f, 'Lab')).toHaveClass(/into/)
      await expect(page.locator('.into')).toHaveCount(1)
    })
    await landed(f)
    expect(await f.order('Lab')).toEqual(['Anatomy', ...cs])
    expect((await f.box(anatomy)).y).toBeCloseTo((await f.box(addRow(f, 'Lab'))).bottom, 0)
    await undo(f, tasks)
  }

  // The upper edge of a name is the end of the column before it.
  await f.drag(await hold(f, anatomy), await on(f, column(f, 'Art'), -1), async () => {
    await expect(page.locator('.drop-line')).toHaveCSS('opacity', '1')
  })
  await landed(f)
  expect((await f.order('Lab')).slice(0, 4)).toEqual([...cs.slice(0, 2), 'Anatomy', cs[2]])
  expect(await shownIn(f)).toEqual([
    'Hall', 'Welcome ceremony', 'Opening speech',
    'Lab', 'DIY', 'Math Review', 'Linear Algebra', 'Calculus', 'Probability & Stats', 'Prototype a paper bridge for the demo day', 'Anatomy',
    'Art', 'Perspective', 'Video', 'Trailer',
  ])
  await undo(f, tasks)

  // A folded one takes it too, and opens.
  await page.getByRole('button', { name: 'Collapse Hall', exact: true }).click()
  await expect(name(f, 'Welcome ceremony')).toHaveCount(0)
  await page.waitForTimeout(280)
  await f.drag(await hold(f, anatomy), await on(f, column(f, 'Hall')), async () => {
    await expect(column(f, 'Hall')).toHaveClass(/into/)
  })
  await landed(f)
  await expect(name(f, 'Welcome ceremony')).toBeVisible()
  expect((await f.task('Anatomy')).sectionId).toBe(sections.find((s) => s.title === 'Hall')!.id)
  expect((await f.order('Hall'))[0]).toBe('Anatomy')

  // Columns themselves stay put.
  const order = (await f.data()).sections
  const head = await f.box(column(f, 'Hall').locator('h2'))
  await f.drag({ x: head.x + 5, y: head.cy }, { x: head.x + 5, y: head.cy + 200 }, async () => {
    await expect(page.locator('.ghost')).toHaveCount(0)
  })
  expect((await f.data()).sections).toEqual(order)
})

test('an empty column takes a task too', async ({ fold: f }) => {
  const { page } = f
  await page.locator('#column-adder').click()
  await page.keyboard.type('Music')
  await page.keyboard.press('Enter')
  await expect(addRow(f, 'Music')).toBeVisible()
  await page.locator('.g-scroll').evaluate((el) => el.scrollTo(el.scrollLeft, el.scrollHeight))
  await landed(f)
  const { tasks } = await f.data()
  const row = await f.box(addRow(f, 'Music'))
  for (const [y, sign] of [[row.cy, 'row'], [row.bottom + 20, 'line']] as const) {
    await f.drag(await hold(f, name(f, 'Trailer')), { x: row.x + 90, y }, async () => {
      if (sign === 'row') await expect(column(f, 'Music')).toHaveClass(/into/)
      else expect((await f.box(page.locator('.drop-line'))).cy).toBeCloseTo(row.bottom, 0)
    })
    await landed(f)
    expect(await f.order('Music')).toEqual(['Trailer'])
    await undo(f, tasks)
  }
})

test('Escape puts back what you hold, wherever it is', async ({ fold: f }) => {
  const { page } = f
  const { tasks } = await f.data()
  const row = await on(f, name(f, 'Calculus'))
  const inbox = await f.box(f.side('Inbox'))
  const chip = await f.box(loose(f, 'Festival badges'))
  const spots = {
    names: row,
    days: { x: await dayX(f, 4), y: 300 },
    tray: { x: chip.x + 60, y: chip.cy },
    sidebar: { x: inbox.cx, y: inbox.cy },
  }
  for (const held of [name(f, 'Perspective'), loose(f, 'Colors')]) {
    for (const [spot, { x, y }] of Object.entries(spots)) {
      const at = await hold(f, held)
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await page.mouse.move(x, y, { steps: 5 })
      await expect(page.locator('.ghost')).toHaveCount(1)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      await landed(f)
      expect((await f.data()).tasks, spot).toEqual(tasks)
      await expect(page.locator('.into, .target, [data-lit], .g-lit:not(.going), .toast, .panel')).toHaveCount(0)
    }
    // Let go right above it, that isn't a click either. The next one is.
    const at = await hold(f, held)
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + 12, at.y + 4, { steps: 3 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await landed(f)
    await expect(page.locator('.panel')).toHaveCount(0)
    await held.click()
    await expect(page.locator('.panel')).toBeVisible()
    await page.waitForTimeout(350)
    await page.keyboard.press('Escape')
    await expect(page.locator('.panel')).toHaveCount(0)
  }
})

test('a name let go on a list in the sidebar moves there, on the tray it loses its dates', async ({ fold: f }) => {
  const { page } = f
  const { tasks } = await f.data()
  const inbox = await f.box(f.side('Inbox'))
  await f.drag(await hold(f, name(f, 'Anatomy')), { x: inbox.cx, y: inbox.cy }, async () => {
    await expect(f.side('Inbox')).toHaveClass(/target/)
  })
  await landed(f)
  await expect(name(f, 'Anatomy')).toHaveCount(0)
  await expect(page.locator('.toast')).toContainText('Moved to Inbox')
  expect((await f.task('Anatomy')).sectionId).toBe('inbox')
  await undo(f, tasks)

  // With everything in it, or it would still be in the chart.
  await f.drag(await hold(f, name(f, 'DIY')), { x: 700, y: 840 }, async () => {
    await expect(page.locator('.g-tray')).toHaveClass(/target/)
    for (const title of ['Math Review', 'Calculus']) await expect(name(f, title)).toHaveClass(/lifted/)
  })
  await landed(f)
  await expect(name(f, 'DIY')).toHaveCount(0)
  for (const title of ['DIY', 'Math Review', 'Linear Algebra', 'Calculus', 'Probability & Stats']) {
    expect((await f.task(title)).date, title).toBeNull()
  }
  await expect(loose(f, 'DIY')).toBeInViewport({ ratio: 1 })
  expect((await f.task('Probability & Stats')).parentId, 'nothing else changes').toBe((await f.task('Math Review')).id)
  await undo(f, tasks)
})

test('something from the tray lights up the name of its column, and lands on top of it', async ({ fold: f }) => {
  const { page } = f
  const lit = page.locator('.g-name[data-lit]')
  const { tasks } = await f.data()
  const chip = await hold(f, loose(f, 'Colors'))
  await page.mouse.move(chip.x, chip.y)
  await page.mouse.down()
  await page.mouse.move(chip.x + 8, chip.y - 3, { steps: 3 })
  // Only that row, there and across the days.
  await expect(lit).toHaveCount(1)
  await expect(column(f, 'Art')).toHaveAttribute('data-lit')
  expect((await f.box(page.locator('.g-lit'))).cy).toBeCloseTo((await f.box(column(f, 'Art'))).cy, 0)
  // Wherever you hold it over the days, it stays in that column.
  const x = await dayX(f, 4)
  for (const y of [130, 300, 640]) {
    await page.mouse.move(x, y, { steps: 3 })
    await expect(column(f, 'Art')).toHaveAttribute('data-lit')
    await expect(lit).toHaveCount(1)
    // Right under "Add task", like a new one.
    await expect.poll(async () => (await f.box(bar(f, 'Colors'))).cy - (await f.box(addRow(f, 'Art'))).cy).toBeCloseTo(36, 0)
  }
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await landed(f)
  await expect(lit).toHaveCount(0)
  await expect(page.locator('.g-lit:not(.going)')).toHaveCount(0)
  expect((await f.data()).tasks).toEqual(tasks)

  // One that is out of sight comes into view.
  await expect(addRow(f, 'Video')).not.toBeInViewport({ ratio: 1 })
  const last = await hold(f, loose(f, 'Closing montage'))
  await page.mouse.move(last.x, last.y)
  await page.mouse.down()
  await page.mouse.move(last.x + 8, last.y - 3, { steps: 3 })
  await page.waitForTimeout(400)
  const tray = (await f.box(page.locator('.g-tray'))).y
  await expect(column(f, 'Video')).toHaveAttribute('data-lit')
  for (const row of [column(f, 'Video'), addRow(f, 'Video')]) expect((await f.box(row)).bottom).toBeLessThanOrEqual(tray)
  await page.mouse.move(x, 300, { steps: 4 })
  await page.mouse.up()
  await landed(f)
  expect(await f.task('Closing montage')).toMatchObject({ date: addDays(today, 4), parentId: null })
  // On top of its column, where new tasks go too. One undo takes back both.
  expect(await f.order('Video')).toEqual(['Closing montage', 'Trailer'])
  await undo(f, tasks)
  expect(await f.order('Video')).toEqual(['Trailer', 'Closing montage'])
  await expect(lit).toHaveCount(0)

  // Even when you're quick: from the last rows back to the first column.
  await page.locator('.g-scroll').evaluate((el) => el.scrollTo(el.scrollLeft, el.scrollHeight))
  await expect(column(f, 'Hall')).not.toBeInViewport({ ratio: 1 })
  const first = await hold(f, loose(f, 'Exhibition map'))
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  await page.mouse.move(x, 300, { steps: 3 })
  await page.waitForTimeout(400)
  const dates = (await f.box(page.locator('.g-head'))).bottom
  expect((await f.box(column(f, 'Hall'))).y).toBeGreaterThanOrEqual(dates - 1)
  await expect(bar(f, 'Exhibition map')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await landed(f)

  // A folded one too. Over the days it opens, so you see where the task will be.
  await page.locator('.g-scroll').evaluate((el) => el.scrollTo(el.scrollLeft, 0))
  await page.getByRole('button', { name: 'Collapse Hall', exact: true }).click()
  await page.waitForTimeout(280)
  const history = await hold(f, loose(f, 'Festival badges'))
  await page.mouse.move(history.x, history.y)
  await page.mouse.down()
  await page.mouse.move(history.x + 8, history.y - 3, { steps: 3 })
  await expect(lit).toHaveCount(1)
  await expect(column(f, 'Hall')).toHaveAttribute('data-lit')
  await page.mouse.move(x, 400, { steps: 4 })
  await expect(bar(f, 'Festival badges')).toBeInViewport({ ratio: 1 })
  await expect(lit).toHaveCount(1)
  await expect(column(f, 'Hall')).toHaveAttribute('data-lit')
  await page.mouse.move(history.x, history.y, { steps: 4 })
  await expect(name(f, 'Welcome ceremony'), 'and folds again if it doesn’t stay').toHaveCount(0)
  await page.mouse.move(x, 400, { steps: 4 })
  await page.mouse.up()
  await landed(f)
  await expect(bar(f, 'Festival badges')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Collapse Hall', exact: true })).toBeVisible()
})

test('near the edge the list moves along, and what you let go of stays in view', async ({ fold: f }) => {
  const { page } = f
  const view = page.locator('.g-scroll')
  const down = () => view.evaluate((el) => el.scrollTop)
  const at = await hold(f, name(f, 'Welcome ceremony'))
  const tray = (await f.box(page.locator('.g-tray'))).y
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 20, tray - 8, { steps: 8 })
  await expect.poll(down).toBeGreaterThan(100)
  await expect(addRow(f, 'Video')).toBeInViewport({ ratio: 1 })
  const { x, y } = await on(f, name(f, 'Trailer'), 1)
  await page.mouse.move(x, Math.min(y, tray - 32), { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await landed(f)

  // Half a row is enough to aim at. Then it comes out from under the edge.
  await view.evaluate((el) => el.scrollTo(el.scrollLeft, 0))
  const below = (await f.box(name(f, 'Trailer'))).y - tray
  await view.evaluate((el, by) => el.scrollTo(el.scrollLeft, by), below + 10)
  await page.waitForTimeout(100)
  const row = await f.box(name(f, 'Trailer'))
  expect(row.bottom, 'cut off').toBeGreaterThan(tray)
  await f.drag(await hold(f, name(f, 'Calculus')), { x: row.x + 120, y: row.y + 4 })
  await landed(f)
  // Before Trailer, in it or after it: the list keeps moving for as long as you hold it there.
  expect((await f.task('Calculus')).sectionId).toBe((await f.task('Trailer')).sectionId)
  expect((await f.box(name(f, 'Calculus'))).bottom).toBeLessThanOrEqual(tray + 1)
})

test('from the tray onto the names, it goes exactly there', async ({ fold: f }) => {
  const { page } = f
  const { tasks } = await f.data()
  const art = await f.order('Art')
  // On its own it gets the same day as one you type, or it would be back in the tray.
  await f.drag(await hold(f, loose(f, 'Budget and supplies')), await on(f, name(f, 'Anatomy'), -1), async () => {
    await expect(page.locator('.drop-line')).toHaveCSS('opacity', '1')
    await expect(page.locator('.g-name[data-lit]'), 'the line says it all').toHaveCount(0)
  })
  await landed(f)
  expect(await f.order('Art')).toEqual([art[0], 'Budget and supplies', ...art.slice(1)])
  expect(await f.task('Budget and supplies')).toMatchObject({ date: today, endDate: null, parentId: null })
  await expect(bar(f, 'Budget and supplies')).toBeVisible()
  await undo(f, tasks)

  // In a task it doesn't need one.
  await f.drag(await hold(f, loose(f, 'Budget and supplies')), await on(f, name(f, 'Perspective')), async () => {
    await expect(name(f, 'Perspective')).toHaveClass(/into/)
  })
  await landed(f)
  expect(await f.order('Perspective')).toEqual(['Budget and supplies'])
  expect((await f.task('Budget and supplies')).date).toBeNull()
  await expect(name(f, 'Budget and supplies')).toBeVisible()
  await undo(f, tasks)

  await f.drag(await hold(f, loose(f, 'Budget and supplies')), await on(f, addRow(f, 'Art')))
  await landed(f)
  expect(await f.order('Art')).toEqual(['Budget and supplies', ...art])
  await undo(f, tasks)
})

test('the tray keeps the same order as Kanban, and you can change it there', async ({ fold: f }) => {
  const { page } = f
  const { tasks } = await f.data()
  const art = await f.order('Art')
  await f.drag(await hold(f, loose(f, 'Composition')), await on(f, loose(f, 'Values'), -1), async () => {
    await expect(page.locator('.drop-line')).toHaveCSS('opacity', '1')
  })
  await landed(f)
  expect(await f.order('Art'), 'the ones with a date stay before them').toEqual([...art.slice(0, 2), 'Composition', 'Values', 'Colors', ...art.slice(5)])
  await undo(f, tasks)

  await f.drag(await hold(f, loose(f, 'Composition')), await on(f, loose(f, 'Festival badges'), 1), async () => {
    await expect(column(f, 'Hall'), 'its new column').toHaveAttribute('data-lit')
  })
  await landed(f)
  expect((await f.order('Hall')).slice(-3)).toEqual(['Festival badges', 'Composition', 'Budget and supplies'])
  expect((await f.task('Composition')).date).toBeNull()
  await undo(f, tasks)

  await f.drag(await hold(f, loose(f, 'Composition')), await on(f, loose(f, 'Values')), async () => {
    await expect(loose(f, 'Values')).toHaveClass(/into/)
  })
  await landed(f)
  expect(await f.order('Values')).toEqual(['Composition'])
  await undo(f, tasks)

  // The names of the columns stay on top, so nothing can go behind them.
  await page.locator('.g-loose').evaluate((el) => el.scrollTo(0, 100))
  const heading = await f.box(page.locator('.g-loose h3', { hasText: 'Lab' }))
  await f.drag(await hold(f, loose(f, 'Balloon rocket')), { x: heading.cx, y: heading.cy }, async () => {
    await expect(page.locator('.drop-line')).toHaveCSS('opacity', '1')
    expect((await f.box(page.locator('.drop-line'))).cy).toBeGreaterThan(heading.bottom - 4)
  })
})

test('add a subtask from its name, one at a time', async ({ fold: f }) => {
  const { page } = f
  const field = page.getByRole('textbox', { name: 'New subtask of DIY' })
  const add = async (title: string, end = 'Enter') => {
    await name(f, 'DIY').hover()
    await page.getByRole('button', { name: 'Add subtask to DIY' }).click()
    await expect(field).toBeFocused()
    await page.keyboard.type(title)
    await page.keyboard.press(end)
    await expect(field).toHaveCount(0)
  }
  await add('Chapter 1')
  await expect(name(f, 'DIY'), 'the keys go on from there').toBeFocused()
  // Below everything it already has, where the field was.
  await expect.poll(async () => (await f.box(name(f, 'Chapter 1'))).y - (await f.box(name(f, 'Probability & Stats'))).y).toBeCloseTo(36, 0)
  await add('Never mind', 'Escape')
  expect(await f.order('DIY')).toEqual(['Math Review', 'Chapter 1'])
  // Clicking somewhere else adds it too. In a folded one, it opens first.
  await page.getByRole('button', { name: 'Collapse DIY' }).click()
  await name(f, 'DIY').hover()
  await page.getByRole('button', { name: 'Add subtask to DIY' }).click()
  await expect(name(f, 'Chapter 1')).toBeVisible()
  await page.keyboard.type('Chapter 2')
  await page.locator('.g-head').click({ position: { x: 800, y: 20 } })
  await expect(field).toHaveCount(0)
  expect(await f.order('DIY')).toEqual(['Math Review', 'Chapter 1', 'Chapter 2'])
  // The one below moves up when this field closes. A slow click still reaches it.
  await name(f, 'DIY').hover()
  await page.getByRole('button', { name: 'Add subtask to DIY' }).click()
  await expect(field).toBeFocused()
  await name(f, 'Perspective').hover()
  await page.waitForTimeout(280)
  await page.getByRole('button', { name: 'Add subtask to Perspective' }).click({ delay: 150 })
  await expect(field).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'New subtask of Perspective' })).toBeFocused()
})

test('Tab makes it a subtask of the one above, Shift Tab takes it back out', async ({ fold: f }) => {
  const { page } = f
  const anatomy = name(f, 'Anatomy')
  await anatomy.focus()
  await page.keyboard.press('Tab')
  await expect(anatomy).toBeFocused()
  expect(await f.order('Perspective')).toEqual(['Anatomy'])
  await page.keyboard.press('Shift+Tab')
  await expect(anatomy).toBeFocused()
  expect(await f.order('Art'), 'right after the one it was in').toEqual(['Perspective', 'Anatomy', 'Values', 'Colors', 'Composition', 'Environment', '3D Assist'])
  expect(await f.order('Perspective')).toEqual([])

  // Out of its card a task needs a day of its own, or it would leave for the tray.
  const math = name(f, 'Math Review')
  await name(f, 'DIY').hover()
  await page.getByRole('button', { name: 'Add subtask to DIY' }).click()
  await page.keyboard.type('Loose end')
  await page.keyboard.press('Enter')
  await name(f, 'Loose end').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(name(f, 'Loose end')).toBeFocused()
  expect(await f.task('Loose end')).toMatchObject({ parentId: null, date: today })
  await expect(math).toBeVisible()
})

test('a prerequisite in Inbox keeps the bar waiting in both Gantt and Calendar', async ({ fold: f }) => {
  const { page } = f
  const current = page.locator('.view:not([aria-hidden])').locator(bar(f, 'Calculus'))
  await f.side('Inbox').click()
  await page.locator('#first-adder').fill('Outside prerequisite')
  await page.keyboard.press('Enter')
  await f.side('Science Festival').click()
  await current.click()
  await page.locator('.chip', { hasText: 'Dependencies' }).click()
  await page.getByLabel('Find a task to depend on').fill('Outside prerequisite')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(current).toHaveClass(/waiting/)
  await f.side('Calendar').click()
  await expect(page.locator('.event', { hasText: 'Calculus' }).first()).toHaveClass(/waiting/)
  await f.side('Inbox').click()
  await f.row('Outside prerequisite').getByRole('checkbox').click()
  await expect(f.row('Outside prerequisite')).toHaveCount(0)
  await f.side('Science Festival').click()
  await expect(current).toHaveClass(/active/)
})
