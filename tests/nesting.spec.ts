import { dateKey } from '../src/model'
import { blank, createList, createTask } from '../src/operations'
import type { Locator } from '@playwright/test'
import { expect, seed, test, type Fold } from './desktop'

/** While another branch opens, a picture of the old one is still there. Nobody can press it. */
const settled = (card: Locator) => expect(card.locator('.card-back')).toHaveCount(0)

async function openTrees(f: Fold) {
  const data = blank()
  const list = createList(data, 'Study', ['Reading'])
  const reading = data.sections.find((s) => s.title === 'Reading')!
  const branch = (section: string, name: string, count: number) => {
    let parent: string | null = null
    for (let i = 1; i <= count; i++) {
      const task = createTask(section, name + ' ' + i, parent, { progress: 25, body: 'Notes' })
      if (i === 14) task.date = dateKey()
      data.tasks.push(task)
      parent = task.id
    }
  }
  branch(list.defaultSectionId!, 'Chapter', 14)
  branch(reading.id, 'Page', 5)
  data.tasks.push(createTask(reading.id, 'Bookmark'))
  seed(f.home, data)
  await f.page.reload()
  await f.side('Study').click()
  const card = (name: string) => {
    const id = data.tasks.find((t) => t.title === name)!.id
    return f.page.locator(`.view:not([inert]) [data-card="${id}"]`)
  }
  return { data, deep: card('Chapter 1'), shallow: card('Page 1') }
}

test('five levels fit the card and only the selected branch opens', async ({ empty: f }) => {
  const { data, deep, shallow } = await openTrees(f)
  const rows = await deep.locator('[data-row]').evaluateAll((rows) => rows.map((row) => ({
    x: row.getBoundingClientRect().left, title: row.querySelector('.body')!.clientWidth,
  })))
  expect(rows.map((r) => r.x - rows[0].x)).toEqual([0, 25, 50, 75, 100])
  expect(Math.min(...rows.map((r) => r.title))).toBeGreaterThan(70)
  await expect(shallow.locator('.card-deeper, .card-path')).toHaveCount(0)
  const before = await f.box(shallow)
  const more = deep.getByRole('button', { name: '1 subtask', exact: true })
  await expect(f.row('Chapter 6')).toHaveCount(0)
  for (const first of [5, 9, 13]) {
    await more.click()
    await expect(f.row('Chapter ' + first)).toBeFocused()
    await expect(deep.locator('[data-row]')).toHaveCount(Math.min(5, 15 - first))
    await expect(deep.locator('[data-row]').first()).toHaveAttribute('data-depth', '0')
    const over = (el: Element) => el.scrollWidth - el.clientWidth
    expect(await deep.locator('..').evaluate(over), 'the column never scrolls sideways').toBe(0)
    await settled(deep)
    expect(await deep.evaluate(over)).toBe(0)
  }
  await expect(more).toHaveCount(0)
  await expect(f.row('Chapter 14')).toBeVisible()
  expect(await f.box(shallow)).toEqual(before)
  await deep.getByRole('button', { name: 'Back to Chapter 9' }).click()
  await expect(f.row('Chapter 13')).toBeFocused()
  await deep.getByRole('button', { name: 'Show hidden parents' }).click()
  const parents = f.page.getByRole('dialog', { name: 'Hidden parents' })
  await expect(parents.getByRole('button')).toHaveText(Array.from({ length: 6 }, (_, i) => 'Chapter ' + (i + 2)))
  await parents.getByRole('button', { name: 'Chapter 3' }).click()
  await expect(f.row('Chapter 3')).toBeFocused()
  await deep.getByRole('button', { name: 'Chapter 1', exact: true }).click()
  await expect(deep.locator('.card-path')).toHaveCount(0)
  await expect(f.row('Chapter 1')).toBeFocused()
  expect(await f.data()).toEqual(data)
})

test('the task you open travels to the top of its card and back, and never blinks', async ({ empty: f }) => {
  const { deep } = await openTrees(f)
  await f.page.emulateMedia({ reducedMotion: 'no-preference' })
  /** How far down its name is before the click, at a few moments of the movement, and after it. */
  const follow = (button: string) => f.page.evaluate(async (button) => {
    await Promise.all(document.getAnimations().map((a) => a.finished))
    const shown = () => [...document.querySelectorAll('.view:not([inert]) .title')].flatMap((name) => {
      let opacity = 1
      for (let el: Element | null = name; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity)
      return name.textContent === 'Chapter 5' && opacity === 1 ? [Math.round(name.getBoundingClientRect().top)] : []
    })
    const card = () => document.querySelector(button)?.closest('[data-card]')
    const id = card()!.getAttribute('data-card')
    const before = shown()
    document.querySelector<HTMLElement>(button)!.click()
    await new Promise(requestAnimationFrame)
    const moving = document.querySelector(`[data-card="${id}"]`)!.getAnimations({ subtree: true })
    for (const a of moving) a.pause()
    const during = [0, 100, 200, 300, 399].map((time) => {
      for (const a of moving) a.currentTime = time
      return shown()
    })
    for (const a of moving) a.finish()
    // Whatever it cleans up afterwards comes with the next frame.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    return [before, ...during, shown()]
  }, button)
  for (const [button, up] of [['.card-deeper', true], ['.path-back', false]] as const) {
    const places = await follow(button)
    expect(places.map((p) => p.length)).toEqual(places.map(() => 1))
    const tops = places.flat()
    expect(tops).toEqual([...tops].sort((a, b) => (up ? b - a : a - b)))
    expect(Math.abs(tops[1] - tops[0])).toBeLessThanOrEqual(1)
    expect(Math.abs(tops.at(-1)! - tops[0])).toBeGreaterThan(100)
    await settled(deep)
  }
})

test('interrupting a turn never leaves an extra copy of the branch', async ({ empty: f }) => {
  const { deep, data } = await openTrees(f)
  await f.page.emulateMedia({ reducedMotion: 'no-preference' })
  const fifth = f.row('Chapter 5')
  await fifth.focus()
  for (let i = 0; i < 3; i++) {
    await f.page.keyboard.press('ArrowRight')
    await expect(fifth).toHaveAttribute('data-depth', '0')
    await f.page.keyboard.press('ArrowLeft')
    await expect(fifth).toHaveAttribute('data-depth', '4')
  }
  await settled(deep)
  await expect(fifth).toBeFocused()
  await expect(deep.locator('.row')).toHaveCount(5)
  const canceled = await deep.evaluate(async (card) => {
    const id = card.getAttribute('data-card')
    card.querySelector<HTMLButtonElement>('.card-deeper')!.click()
    await new Promise(requestAnimationFrame)
    const next = document.querySelector(`[data-card="${id}"]`)!
    const clip = next.getAnimations().find((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.clipPath))
    clip?.cancel()
    return !!clip
  })
  expect(canceled).toBe(true)
  await settled(deep)
  await expect(fifth).toBeFocused()
  await expect(deep.locator('.row')).toHaveCount(5)
  expect(await f.data()).toEqual(data)
})

test('Today opens the right branch and keyboard navigation retraces it without editing tasks', async ({ empty: f }) => {
  const { deep, data } = await openTrees(f)
  await deep.getByRole('button', { name: 'Collapse Chapter 1', exact: true }).click()
  await f.side('Today').click()
  await f.row('Chapter 14').click({ button: 'right' })
  await expect(f.row('Chapter 14')).toBeFocused()
  await expect(f.row('Chapter 14')).toBeInViewport({ ratio: 1 })
  await expect(deep.locator('[data-row]')).toHaveCount(2)
  await f.page.keyboard.press('ArrowUp')
  await f.page.keyboard.press('ArrowLeft')
  await expect(f.row('Chapter 13')).toBeFocused()
  await expect(f.row('Chapter 9')).toBeVisible()
  await f.page.keyboard.press('ArrowRight')
  await expect(f.row('Chapter 13')).toHaveAttribute('data-depth', '0')
  await expect(f.row('Chapter 14')).toBeVisible()
  expect(await f.data()).toEqual(data)
})

test('adding at the boundary opens an editor, preserves the other card and undoes once', async ({ empty: f }) => {
  const { deep, shallow, data } = await openTrees(f)
  await deep.locator('.card-deeper').click()
  const parent = f.row('Page 5')
  await parent.hover()
  await parent.getByRole('button', { name: 'Add subtask to Page 5' }).click()
  const input = f.page.getByRole('textbox', { name: 'New subtask of Page 5' })
  await expect(input).toBeFocused()
  await expect(input).toBeInViewport({ ratio: 1 })
  await input.fill('Example')
  await input.press('Enter')
  await expect(f.row('Example')).toBeInViewport({ ratio: 1 })
  await expect(parent).toBeFocused()
  expect(await f.order('Page 5')).toEqual(['Example'])
  await shallow.locator('.path-back').click()
  await settled(shallow)
  await expect(shallow.locator('.card-deeper')).toHaveText('1 subtask')
  await expect(f.row('Chapter 5')).toHaveAttribute('data-depth', '0')
  await f.page.keyboard.press('ControlOrMeta+z')
  await expect(shallow.locator('.card-deeper')).toHaveCount(0)
  expect(await f.data()).toEqual(data)
})

test('dropping on the fifth level opens its children and landing between them reorders only that branch', async ({ empty: f }) => {
  const { deep } = await openTrees(f)
  const source = await f.box(f.row('Bookmark'))
  const card = await f.box(deep)
  const fifth = await f.box(f.row('Chapter 5'))
  await f.drag({ x: source.cx, y: source.cy }, { x: fifth.cx, y: fifth.cy }, async () => {
    await expect(f.row('Chapter 5')).toHaveClass(/into/)
    await f.page.mouse.move(card.cx, card.bottom + 6)
    await expect.poll(async () => {
      const line = await f.box(f.page.locator('.drop-line'))
      return [line.x, line.right, line.cy]
    }).toEqual([card.x, card.right, card.bottom + 3])
    await f.page.mouse.move(fifth.cx, fifth.cy)
  })
  await expect(f.row('Bookmark')).toHaveAttribute('data-depth', '1')
  expect(await f.order('Chapter 5')).toEqual(['Chapter 6', 'Bookmark'])
  await settled(deep)
  const moved = await f.box(f.row('Bookmark'))
  const target = await f.box(f.row('Chapter 6'))
  await f.drag({ x: moved.cx, y: moved.cy }, { x: target.cx, y: target.y + 2 })
  expect(await f.order('Chapter 5')).toEqual(['Bookmark', 'Chapter 6'])
  await deep.locator('.path-back').click()
  await settled(deep)
  await expect(deep.locator('.card-deeper')).toHaveText('2 subtasks')
})

test('a drop above an open branch goes before its real card, while a drop on it goes into the visible task', async ({ empty: f }) => {
  const { deep } = await openTrees(f)
  await deep.locator('.card-deeper').click()
  await settled(deep)
  await deep.locator('.path-back').hover()
  const source = await f.box(f.row('Bookmark'))
  const card = await f.box(deep)
  await f.drag({ x: source.cx, y: source.cy }, { x: card.cx, y: card.y - 1 })
  expect(await f.order('Unsorted')).toEqual(['Bookmark', 'Chapter 1'])
  const moved = await f.box(f.row('Bookmark'))
  const head = await f.box(f.row('Chapter 5'))
  await f.drag({ x: moved.cx, y: moved.cy }, { x: head.cx, y: head.cy })
  expect(await f.order('Chapter 5')).toEqual(['Chapter 6', 'Bookmark'])
  expect(await f.order('Unsorted')).toEqual(['Chapter 1'])
})

test('completing or deleting the top of an open branch leaves a working parent and an undoable edit', async ({ empty: f }) => {
  const { deep, data } = await openTrees(f)
  for (const action of ['complete', 'delete']) {
    await deep.locator('.card-deeper').click()
    const head = f.row('Chapter 5')
    if (action === 'complete') await head.getByRole('checkbox').click()
    else await head.getByRole('button', { name: 'Delete Chapter 5' }).click()
    await expect(head).toHaveCount(0)
    await expect(f.row('Chapter 4')).toBeVisible()
    await settled(deep)
    await deep.locator('.path-back').click()
    await f.page.keyboard.press('ControlOrMeta+z')
    await expect(head).toBeVisible()
    expect(await f.data()).toEqual(data)
    await settled(deep)
  }
})

test('dragging the current head moves only its subtree, never its hidden ancestors', async ({ empty: f }) => {
  const { deep } = await openTrees(f)
  await deep.locator('.card-deeper').click()
  await settled(deep)
  await deep.locator('.path-back').hover()
  const head = await f.box(f.row('Chapter 5'))
  const target = await f.box(f.row('Bookmark'))
  await f.drag({ x: head.cx, y: head.cy }, { x: target.cx, y: target.cy })
  expect(await f.order('Bookmark')).toEqual(['Chapter 5'])
  expect(await f.order('Chapter 4')).toEqual([])
  await expect(f.row('Chapter 4')).toBeVisible()
  expect(await f.order('Unsorted')).toEqual(['Chapter 1'])
  expect((await f.task('Chapter 14')).sectionId).toBe((await f.task('Bookmark')).sectionId)
})

test('indent and outdent at the boundary keep the moved task visible and focused', async ({ empty: f }) => {
  const data = blank()
  const list = createList(data, 'Study')
  const section = list.defaultSectionId!
  let parent: string | null = null
  for (let i = 1; i <= 4; i++) {
    const item = createTask(section, 'Level ' + i, parent)
    data.tasks.push(item)
    parent = item.id
  }
  data.tasks.push(createTask(section, 'First', parent), createTask(section, 'Second', parent))
  seed(f.home, data)
  await f.page.reload()
  await f.side('Study').click()
  const second = f.row('Second')
  await second.focus()
  await f.page.keyboard.press('Tab')
  await expect(second).toBeFocused()
  await expect(second).toHaveAttribute('data-depth', '1')
  await expect(f.row('First')).toHaveAttribute('data-depth', '0')
  await f.page.keyboard.press('Shift+Tab')
  await expect(second).toBeFocused()
  await expect(second).toHaveAttribute('data-depth', '4')
  expect(await f.order('Level 4')).toEqual(['First', 'Second'])
})

test('search and the task panel can navigate outside the current branch', async ({ empty: f }) => {
  const { deep } = await openTrees(f)
  await f.row('Chapter 5').locator('.title').click()
  await f.page.locator('.subs .name', { hasText: 'Chapter 6' }).click()
  await expect(f.row('Chapter 6')).toHaveClass(/current/)
  await f.page.keyboard.press('Escape')
  await deep.locator('.card-deeper').click()
  await settled(deep)
  await deep.locator('.card-deeper').click()
  await settled(deep)
  await f.page.getByRole('button', { name: 'Collapse Chapter 13' }).click()
  await expect(f.row('Chapter 14')).toHaveCount(0)
  await f.page.keyboard.press('ControlOrMeta+k')
  await f.page.getByRole('textbox', { name: 'Search tasks and notes' }).fill('Chapter 14')
  await f.page.keyboard.press('Enter')
  await expect(f.row('Chapter 14')).toHaveClass(/current/)
  await expect(deep.locator('[data-row]')).toHaveCount(2)
})

test('a long path fits a narrow window and reduced motion skips the page animation', async ({ empty: f }) => {
  const data = blank()
  const list = createList(data, 'Study')
  let parent: string | null = null
  for (let i = 0; i < 80; i++) {
    const item = createTask(list.defaultSectionId!, i + ' ' + 'Long heading '.repeat(4), parent)
    data.tasks.push(item)
    parent = item.id
  }
  seed(f.home, data)
  await f.resize(860, 580)
  await f.page.reload()
  await f.page.emulateMedia({ reducedMotion: 'reduce' })
  await f.side('Study').click()
  const card = f.page.locator('.board [data-card]')
  for (let i = 0; i < 4; i++) {
    await card.locator('.card-deeper').click()
    await expect(card.locator('[data-row]')).toHaveCount(5)
    expect(await card.evaluate((c) => [c.scrollWidth - c.clientWidth, c.getAnimations({ subtree: true }).some((a) => a.id === 'flip')])).toEqual([0, false])
    await expect(card.locator('.card-back')).toHaveCount(0)
    await expect(card.locator('.path-back')).toBeInViewport()
  }
  await card.locator('.path-more').click()
  await expect(f.page.locator('.path-menu button')).toHaveCount(14)
  await f.page.keyboard.press('Escape')
  await expect(f.page.getByRole('dialog')).toHaveCount(0)
  await expect(card.locator('.path-more')).toBeFocused()
  await card.locator('.crumb').first().click()
  await expect(card.locator('.card-path')).toHaveCount(0)
  await expect(card.locator('[data-row]').first()).toBeInViewport()
})

test('back from a small branch restores a task far down a tall card', async ({ empty: f }) => {
  const data = blank()
  const section = createList(data, 'Study').defaultSectionId!
  const root = createTask(section, 'Book')
  data.tasks.push(root)
  for (let i = 1; i <= 32; i++) data.tasks.push(createTask(section, 'Earlier ' + i, root.id))
  let parent = root.id
  for (const title of ['Part', 'Chapter', 'Section', 'Exercise', 'Solution']) {
    const item = createTask(section, title, parent)
    data.tasks.push(item)
    parent = item.id
  }
  seed(f.home, data)
  await f.resize(860, 580)
  await f.page.reload()
  await f.page.emulateMedia({ reducedMotion: 'no-preference' })
  await f.side('Study').click()
  const card = f.page.locator('.board [data-card]')
  await card.locator('.card-deeper').click()
  await settled(card)
  await expect(card.locator('.path-back')).toBeInViewport()
  await card.locator('.path-back').click()
  await expect(f.row('Exercise')).toBeFocused()
  await settled(card)
  await expect(f.row('Exercise')).toBeInViewport({ ratio: 1 })
})
