import { rmSync } from 'node:fs'
import type { Locator } from '@playwright/test'
import { monthStart } from '../src/calendarLayout'
import { addDays, dateKey } from '../src/model'
import { createTask } from '../src/operations'
import { Fold, expect, seed, temporaryHome, test } from './desktop'
import { example } from './example'

const today = dateKey()
const statuses = ['upcoming', 'active', 'waiting', 'overdue']
const shade = (el: Locator, part?: string) => el.evaluate((el, part) => getComputedStyle(el, part).backgroundColor, part)

test('drag across the calendar to make a task, then move it', async ({ fold: f }) => {
  const { page } = f
  await f.side('Calendar').click()
  await page.getByRole('button', { name: 'Next month' }).click()
  const cell = (n: number) => page.locator('.day:not(.dim)').nth(n)
  const date = (await cell(9).getAttribute('data-date'))!
  const [a, b] = [await f.box(cell(9)), await f.box(cell(11))]
  await f.drag({ x: a.cx, y: a.bottom - 12 }, { x: b.cx, y: b.bottom - 12 })
  await expect(page.locator('.event.drafted input').first()).toBeFocused()
  await page.keyboard.type('Workshop')
  await page.keyboard.press('Enter')
  expect(await f.task('Workshop')).toMatchObject({ sectionId: 'inbox', date, endDate: addDays(date, 2) })

  const event = await f.box(page.locator('.event', { hasText: 'Workshop' }).first())
  const down = await f.box(cell(16))
  await f.drag({ x: event.x + 20, y: event.cy }, { x: down.x + 30, y: down.cy })
  expect(await f.task('Workshop')).toMatchObject({ date: addDays(date, 7), endDate: addDays(date, 9) })
  await page.locator('.event', { hasText: 'Workshop' }).first().click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Workshop')
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.locator('.day.today')).toBeVisible()
})

test('a new task is typed right in its day, and nothing moves when it is saved', async ({ fold: f }) => {
  const { page } = f
  await f.side('Calendar').click()
  const now = page.locator('.day.today')
  const day = await f.box(now)
  const spots = () => page.locator('.event:not(.drafted)').evaluateAll((all) => all.map((el) => {
    const b = el.getBoundingClientRect()
    return [el.textContent, b.x, b.y, b.width]
  }))
  const before = await spots()
  // A double-click is just as good as a click.
  await page.mouse.dblclick(day.cx, day.bottom - 10)
  const draft = page.locator('.event.drafted')
  await expect(draft.locator('input')).toBeFocused()
  await page.waitForTimeout(260)
  const box = await f.box(draft)
  // The same place and size as any other one-day task.
  expect(box.x).toBeCloseTo(day.x + 4, 0)
  expect(box.right).toBeCloseTo(day.right - 4, 0)
  expect(box.height).toBe(20)
  expect(await spots(), 'the others stay where they are').toEqual(before)
  await page.keyboard.type('A name that is a good deal longer than a day is wide')
  expect(await f.box(draft), 'however long the name is').toEqual(box)
  await page.keyboard.press('Enter')
  const made = page.locator('.event', { hasText: 'A name that is' })
  await expect(made).toHaveCount(1)
  expect(await f.box(made)).toEqual(box)
  expect((await spots()).filter(([name]) => !String(name).startsWith('A name'))).toEqual(before)

  // Escape and an empty name leave nothing behind.
  const count = (await f.data()).tasks.length
  await page.mouse.click(day.cx, day.bottom - 10)
  await page.keyboard.type('Nope')
  await page.keyboard.press('Escape')
  await page.mouse.click(day.cx, day.bottom - 10)
  await page.mouse.click(day.cx, day.y - 60)
  await expect(draft).toHaveCount(0)
  expect((await f.data()).tasks).toHaveLength(count)
})

test('on a full day the new task still shows, and the rest slide out of its way', async () => {
  const home = temporaryHome()
  const { data } = example()
  // Long tasks over the whole week take every line there is.
  for (let i = 0; i < 9; i++) data.tasks.push(createTask('inbox', 'Trip ' + i, undefined, { date: addDays(today, -9), endDate: addDays(today, 9) }))
  seed(home, data)
  const f = await Fold.open(home, [860, 580])
  const { page } = f
  await f.side('Calendar').click()
  const day = await f.box(page.locator('.day.today'))
  await page.mouse.click(day.cx, day.y + 8)
  const draft = page.locator('.event.drafted')
  await expect(draft).toBeVisible()
  await expect(draft.locator('input')).toBeFocused()
  await page.keyboard.type('Quick one')
  await page.keyboard.press('Enter')
  expect(await f.task('Quick one')).toMatchObject({ date: today, endDate: null })
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
  expect(f.problems).toEqual([])
})

test('a crowded day folds into a count that opens the full list', async ({ fold: f }) => {
  const { page } = f
  await f.resize(1100, 600)
  await f.side('Today').click()
  for (const name of ['a1', 'a2', 'a3', 'a4', 'a5']) {
    await page.locator('#first-adder').click()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
  }
  await f.side('Calendar').click()
  const more = page.locator('.day.today .more')
  await expect(more).toBeVisible()
  await more.click()
  const list = page.getByRole('dialog', { name: 'All tasks this day' })
  await expect(list.locator('.menu-item')).toHaveCount(8)
  expect(await shade(list.locator('.active i').first())).toBe(await shade(page.locator('.event.active').first()))
  await list.getByRole('button', { name: 'a3' }).click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('a3')
})

test('the top bar says what the colors mean, and they are the ones in the Gantt', async ({ fold: f }) => {
  const { page } = f
  await f.view('Gantt')
  await page.waitForTimeout(300)
  const bars = await Promise.all(statuses.map((s) => shade(page.locator('.g-bar.' + s).first())))
  await f.side('Calendar').click()
  await page.waitForTimeout(300)
  const key = page.getByRole('list', { name: 'What the colors mean' })
  await expect(key.getByRole('listitem')).toHaveText(['Upcoming', 'Active', 'Waiting', 'Overdue'])
  expect(await Promise.all(statuses.map((s) => shade(key.locator('.' + s), '::before')))).toEqual(bars)
  const event = page.locator('.event', { hasText: 'Calculus' }).last()
  expect(await shade(event)).toBe(bars[1])
  await expect(event).toHaveAttribute('title', 'Calculus\nActive: going on now')

  // At the right, and it stays there when "Today" comes. In a small window it makes way, and nothing else moves.
  const at = await f.box(key)
  expect(at.right).toBeGreaterThan(1400)
  const next = page.getByRole('button', { name: 'Next month' })
  const arrow = await f.box(next)
  await next.click()
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toBeVisible()
  expect(await f.box(key)).toEqual(at)
  await f.resize(860, 580)
  await expect(key).toBeHidden()
  expect(await f.box(next)).toEqual(arrow)
})

test('names can be read on every color, in both themes', async () => {
  const home = temporaryHome()
  const { data } = example()
  data.tasks.push(createTask('inbox', 'Dentist', undefined, { date: today }))
  seed(home, data)
  const f = await Fold.open(home)
  const { page } = f
  for (const theme of ['Dark', 'Light']) {
    await f.side('Settings').click()
    await page.getByRole('button', { name: theme, exact: true }).click()
    await page.keyboard.press('Escape')
    await f.side('Calendar').click()
    const event = page.locator('.event', { hasText: 'Dentist' })
    const at = await f.box(event)
    for (const hovered of [false, true]) {
      await page.mouse.move(at.cx, hovered ? at.cy : 60)
      const hard = await event.evaluate((el, statuses) => {
        const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
        const light = (color: string) => {
          paint.fillStyle = color
          paint.fillRect(0, 0, 1, 1)
          const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const was = el.getAttribute('class')!
        const found = statuses.flatMap((status) => {
          el.setAttribute('class', 'event ' + status)
          for (const a of el.getAnimations()) a.finish()
          return [...el.querySelectorAll('span')].flatMap((text) => {
            const [a, b] = [light(getComputedStyle(text).color), light(getComputedStyle(el).backgroundColor)].sort((m, n) => n - m)
            const contrast = (a + 0.05) / (b + 0.05)
            return contrast < 4.5 ? [`${text.textContent} on ${status}: ${contrast.toFixed(2)}`] : []
          })
        })
        el.setAttribute('class', was)
        return found
      }, statuses)
      expect(hard, `${theme}${hovered ? ', under the pointer' : ''}`).toEqual([])
    }
  }
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
  expect(f.problems).toEqual([])
})

test('every month has room for as many tasks a day as the last, and the arrows stay put', async () => {
  const home = temporaryHome()
  const { data } = example()
  const days = Array.from({ length: 12 }, (_, i) => monthStart(today, i + 1).slice(0, 8) + '15')
  for (const date of days) for (const n of [1, 2, 3]) data.tasks.push(createTask('inbox', `${n} on ${date}`, undefined, { date }))
  seed(home, data)
  const f = await Fold.open(home)
  const { page } = f
  await f.side('Calendar').click()
  const next = page.getByRole('button', { name: 'Next month' })
  const { x } = await f.box(next)
  for (const date of days) {
    await next.click()
    await expect(page.locator(`[data-date="${date}"]`)).toBeVisible()
    await page.waitForTimeout(80)
    await expect(page.locator(`[data-date="${date}"] .more`)).toHaveCount(0)
    expect((await f.box(next)).x).toBe(x)
  }
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
  expect(f.problems).toEqual([])
})
