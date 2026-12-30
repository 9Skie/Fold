import type { Locator } from '@playwright/test'
import { type Fold, expect, test } from './desktop'

/** As slow as a real press, so things have time to move under it. */
async function press(f: Fold, target: Locator) {
  const at = await f.box(target)
  await f.page.mouse.move(at.cx, at.cy)
  await f.page.mouse.down()
  await f.page.waitForTimeout(120)
  await f.page.mouse.up()
}
const plus = (f: Fold, title: string) => f.row(title).getByRole('button', { name: 'Add subtask to ' + title })
/** Opens the field under a card, types, and waits until the cards below have made room. */
async function write(f: Fold, title: string, text: string) {
  await f.row(title).hover()
  await plus(f, title).click()
  await f.page.keyboard.type(text)
  await f.page.waitForTimeout(300)
}

test('checkboxes line up with each other and with the add button', async ({ fold: f }) => {
  const x = async (name: string) => (await f.box(f.row(name).getByRole('checkbox'))).cx
  const root = await x('DIY')
  expect(await x('Orbit')).toBe(root)
  expect(await x('Math Review')).toBe(root + 25)
  expect(await x('Linear Algebra')).toBe(root + 50)
  expect(await x('Calculus')).toBe(root + 50)
  const plus = await f.box(f.page.locator('.column', { hasText: 'Orbit' }).locator('.adder svg'))
  expect(plus.cx).toBeCloseTo(root, 0)
})

test('100% stays put; only the checkbox finishes a task, and it can come back', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.getByRole('slider', { name: 'Progress' }).fill('100')
  await page.waitForTimeout(900)
  await expect(f.row('Colors')).toBeVisible()
  expect((await f.task('Colors')).doneAt).toBeNull()

  await f.row('Colors').getByRole('checkbox').click()
  await expect(f.row('Colors')).toHaveCount(0)
  await expect(page.locator('.panel-track')).toHaveAttribute('data-size', 'closed')
  await f.side('Completed').click()
  await expect(f.row('Colors')).toBeVisible()
  await f.row('Colors').getByRole('checkbox').click()
  await expect(f.row('Colors')).toHaveCount(0)
  await f.side('Science Festival').click()
  await expect(f.row('Colors')).toBeVisible()
})

test('a second click on the checkbox changes your mind', async ({ fold: f }) => {
  const check = f.row('Colors').getByRole('checkbox')
  await check.dblclick()
  await expect(check).toHaveAttribute('aria-checked', 'false')
  await f.page.waitForTimeout(500)
  await expect(f.row('Colors')).toBeVisible()
  expect((await f.task('Colors')).doneAt).toBeNull()
})

test('a finished task leaves right away', async ({ fold: f }) => {
  // Check both ends of the interval without depending on the hidden window's frame rate.
  const { clock } = f.page
  const now = Date.now()
  await clock.install({ time: now })
  await clock.pauseAt(now + 1000)
  const row = f.row('Colors')
  const check = row.getByRole('checkbox')
  await check.click()
  await clock.runFor(120)
  await expect(check).toHaveAttribute('aria-checked', 'true')
  await clock.runFor(199)
  await expect(row).toHaveCount(0)
  await expect(f.page.getByRole('button', { name: 'Undo' })).toBeVisible()
})

test('drag a card to reorder, to another column, and under another task', async ({ fold: f }) => {
  const { page } = f
  // Below Closing montage in Video.
  let from = await f.box(f.row('Festival badges'))
  let to = await f.box(f.row('Trailer'))
  await f.drag({ x: from.x + 120, y: from.cy }, { x: to.x + 60, y: to.bottom + 2 }, async () => {
    await expect(page.locator('.ghost')).toBeVisible()
    await expect(page.locator('.drop-line')).toHaveCSS('opacity', '1')
  })
  expect(await f.order('Video')).toEqual(['Trailer', 'Festival badges', 'Closing montage'])
  await expect(page.locator('.ghost, .drop-line')).toHaveCount(0)

  // Reorder inside a column.
  from = await f.box(f.row('Budget and supplies'))
  to = await f.box(f.row('Exhibition map'))
  await f.drag({ x: from.x + 120, y: from.cy }, { x: to.x + 60, y: to.y + 3 })
  expect(await f.order('Hall')).toEqual(['Welcome ceremony', 'Budget and supplies', 'Exhibition map'])

  // Onto the middle of a task to nest it.
  from = await f.box(f.row('Colors'))
  to = await f.box(f.row('Composition'))
  await f.drag({ x: from.x + 120, y: from.cy }, { x: to.x + 60, y: to.cy }, async () => {
    await expect(f.row('Composition')).toHaveClass(/into/)
  })
  expect(await f.order('Composition')).toEqual(['Colors'])
  await page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Composition')).toEqual([])
})

test('drag a parent and its subtasks move with it; escape cancels a drag', async ({ fold: f }) => {
  const { page } = f
  const from = await f.box(f.row('Welcome ceremony'))
  const to = await f.box(f.row('Perspective'))
  await f.drag({ x: from.x + 120, y: from.cy }, { x: to.x + 60, y: to.y + 3 }, async () => { await page.keyboard.press('Escape') })
  expect(await f.order('Art')).not.toContain('Welcome ceremony')
  await f.drag({ x: from.x + 120, y: from.cy }, { x: to.x + 60, y: to.y + 3 })
  expect((await f.order('Art'))[0]).toBe('Welcome ceremony')
  expect(await f.order('Welcome ceremony')).toEqual(['Opening speech'])
})

test('drag a task to another list in the sidebar', async ({ fold: f }) => {
  const from = await f.box(f.row('Colors'))
  const to = await f.box(f.side('Inbox'))
  await f.drag({ x: from.x + 120, y: from.cy }, { x: to.cx, y: to.cy }, async () => {
    await expect(f.side('Inbox')).toHaveClass(/target/)
  })
  expect(await f.order('Inbox')).toEqual(['Colors'])
  // On top of its new column, like anything new.
  const next = await f.box(f.row('Composition'))
  await f.drag({ x: next.x + 120, y: next.cy }, { x: to.cx, y: to.cy })
  expect(await f.order('Inbox')).toEqual(['Composition', 'Colors'])
  await f.page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Inbox')).toEqual(['Colors'])
})

test('what you drag lands exactly in its place', async ({ fold: f }) => {
  const { page } = f
  for (const [real, grip, target, x] of [
    [f.row('3D Assist'), f.row('3D Assist'), f.row('Perspective'), 120],
    [page.locator('.column', { hasText: 'Closing montage' }), page.locator('.column h2', { hasText: 'Video' }), page.locator('.column h2', { hasText: 'Lab' }), 8],
  ] as const) {
    const [was, from, to] = [await f.box(real), await f.box(grip), await f.box(target)]
    let last!: Promise<{ x: number; y: number }>
    await f.drag({ x: from.x + x, y: from.cy }, { x: to.x + x, y: to.y + 2 }, async () => {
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
    const at = await last
    const now = await f.box(real)
    expect(Math.hypot(now.x - was.x, now.y - was.y), 'it moved').toBeGreaterThan(100)
    expect(Math.hypot(at.x - now.x, at.y - now.y)).toBeLessThan(1)
  }
})

test('subtasks are boxes in the card of their task, as far apart as the cards are', async ({ fold: f }) => {
  const { page } = f
  const card = (title: string) => f.box(page.locator('[data-card]', { has: f.row(title) }))
  const [book, math, algebra, calculus, last] = await Promise.all(
    ['DIY', 'Math Review', 'Linear Algebra', 'Calculus', 'Probability & Stats'].map((title) => f.box(f.row(title))),
  )
  const around = await card('DIY')
  const apart = (await card('Prototype a paper bridge for the demo day')).y - around.bottom
  expect(apart).toBe(6)
  expect([math.y - book.bottom, algebra.y - math.bottom, calculus.y - algebra.bottom, last.y - calculus.bottom, around.bottom - last.bottom])
    .toEqual(Array(5).fill(apart))
  // Each level starts further in, and all of them end just as far from the edge of the card.
  expect([book, math, algebra, calculus].map((b) => b.x - around.x)).toEqual([0, 25, 50, 50])
  expect([math, algebra, calculus, last].map((b) => around.right - b.right)).toEqual(Array(4).fill(apart))

  // The line for where something goes is as wide as a box, halfway between two of them.
  const from = await f.box(f.row('Colors'))
  await f.drag({ x: from.x + 120, y: from.cy }, { x: calculus.x + 60, y: calculus.y + 2 }, async () => {
    await expect.poll(async () => {
      const line = await f.box(page.locator('.drop-line'))
      return [line.x, line.right, line.cy]
    }).toEqual([calculus.x, calculus.right, calculus.y - apart / 2])
    await page.keyboard.press('Escape')
  })
})

test('a card gets as narrow as a subtask on its way into a task, and wider on its way out', async ({ fold: f }) => {
  const { page } = f
  const width = async () => (await f.box(f.row('Colors'))).width
  /** Every width of the copy that flies there. */
  const flight = () => page.evaluate(() => new Promise<number[]>((done) => {
    const seen: number[] = []
    const start = performance.now()
    requestAnimationFrame(function look() {
      const copy = document.querySelector<HTMLElement>('.ghost.down')
      if (copy) seen.push(copy.offsetWidth)
      else if (seen.length || performance.now() - start > 3000) return done(seen)
      requestAnimationFrame(look)
    })
  }))
  const card = await width()
  const [from, to] = [await f.box(f.row('Colors')), await f.box(f.row('Composition'))]
  let seen!: Promise<number[]>
  await f.drag({ x: from.x + 120, y: from.cy }, { x: to.x + 60, y: to.cy }, async () => { seen = flight() })
  const inward = await seen
  const inside = await width()
  expect(inside).toBe(card - 31)
  expect(inward.at(-1)).toBe(inside)

  await f.row('Colors').focus()
  seen = flight()
  await page.keyboard.press('Shift+Tab')
  const outward = await seen
  expect(await width()).toBe(card)
  expect(outward.at(-1)).toBe(card)

  for (const [all, way] of [[inward, -1], [outward, 1]] as const) {
    expect(new Set(all).size, 'widths in between').toBeGreaterThan(4)
    for (let i = 1; i < all.length; i++) expect((all[i] - all[i - 1]) * way, 'never back').toBeGreaterThanOrEqual(0)
  }
})

test('columns reorder by dragging their name', async ({ fold: f }) => {
  const from = await f.box(f.page.locator('.column h2', { hasText: 'Art' }))
  const to = await f.box(f.page.locator('.column h2', { hasText: 'Hall' }))
  await f.drag({ x: from.cx, y: from.cy }, { x: to.x + 4, y: to.cy })
  await expect(f.page.locator('.column h2')).toHaveText(['Art', 'Hall', 'Lab', 'Video'])
})

test('columns and the whole list say how far along they are, the same in every view', async ({ fold: f }) => {
  const { page } = f
  // The view you left is still fading.
  const column = (name: string) => page.locator('.view:not([aria-hidden]) .column', { has: page.locator('h2', { hasText: name }) })
  const head = (name: string) => column(name).locator('.column-head')
  const share = (name: string) => head(name).locator('.share')
  const whole = page.locator('.topbar .share')
  const names = ['Hall', 'Lab', 'Art']
  // Video is the renamed Unsorted column. Its tasks still appear in all views.
  await expect(share('Video')).toHaveCount(0)
  await expect(column('Video')).toHaveAttribute('data-unsorted', 'true')
  await expect(f.row('Trailer')).toBeVisible()
  const read = async () => Object.fromEntries(await Promise.all(names.map(async (n) => [n, await share(n).textContent()])))
  const board = await read()
  const list = await whole.textContent()
  // Radial says the same, and so does the bar above every view.
  await f.view('Radial')
  for (const name of names) await expect(page.locator(`.slice[aria-label^="${name},"]`)).toHaveAttribute('aria-label', new RegExp(`\\b${board[name]}`))
  await expect(page.locator('.hub')).toHaveAttribute('aria-label', new RegExp(`\\b${list}`))
  await expect(whole).toHaveText(list!)
  for (const name of names) await expect(page.locator(`.slice[aria-label^="${name},"] .share`)).toHaveText(board[name]!)
  await expect(page.locator('.slice[data-kind="task"] .share')).toHaveCount(0)
  await expect(page.locator('.slice[data-unsorted][data-kind="column"] .share')).toHaveCount(0)
  await expect(page.locator('.slice[data-unsorted][aria-label^="Trailer,"]')).toBeVisible()
  await f.view('Gantt')
  for (const name of names) await expect(page.locator('.g-name.group', { has: page.locator('h2', { hasText: name }) }).locator('.share')).toHaveText(board[name]!)
  await expect(whole).toHaveText(list!)
  await expect(page.locator('.g-name.group[data-unsorted] .share')).toHaveCount(0)
  await expect(page.locator('.g-bar[data-unsorted][data-title="Trailer"]')).toBeAttached()
  await expect(page.locator('.g-loose [data-unsorted] .loose[title="Closing montage"]')).toBeVisible()
  await f.view('Kanban')
  // A task only shows a fill. Its number is in the task itself.
  await expect(f.row('Values')).not.toContainText('%')

  // Art starts with 105 points of progress across seven tasks.
  expect(board.Art).toBe('15%')
  await f.row('Colors').click()
  await page.getByRole('slider', { name: 'Progress' }).fill('100')
  await expect(share('Art')).toHaveText('29%')
  await f.row('Colors').getByRole('checkbox').click()
  await expect(f.row('Colors')).toHaveCount(0)
  await expect(share('Art')).toHaveText('18%')
  await expect(share('Art')).not.toHaveAttribute('title')

  // In line with the note icons on the cards. Only on the name itself does the button to delete take its place.
  // Once the note has closed: until then the columns are still getting wider.
  await page.waitForTimeout(450)
  const number = await f.box(share('Lab'))
  expect(number.right).toBeCloseTo((await f.box(column('Lab').locator('.row .extra').first())).right, 0)
  const trash = head('Lab').getByRole('button', { name: /^Delete/ })
  await column('Lab').locator('.row').first().hover()
  await expect(trash).toHaveCSS('opacity', '0')
  await expect(share('Lab')).toHaveCSS('opacity', '1')
  await head('Lab').locator('h2').hover()
  await expect(trash).toHaveCSS('opacity', '1')
  await expect(share('Lab')).toHaveCSS('opacity', '0')

  // A column with nothing in it has nothing to say.
  await page.locator('#column-adder').click()
  await page.keyboard.type('Later')
  await page.keyboard.press('Enter')
  await expect(head('Later')).toBeVisible()
  await expect(share('Later')).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Add task to Later' }).click()
  await page.keyboard.type('Something')
  await page.keyboard.press('Enter')
  await expect(share('Later')).toHaveText('0%')
})

test('hover to add a subtask or delete', async ({ fold: f }) => {
  const { page } = f
  for (const name of ['Warm', 'Cool']) {
    await f.row('Colors').hover()
    await plus(f, 'Colors').click()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
    // One at a time. The plus is there for the next one.
    await expect(page.locator('.sub-adder')).toHaveCount(0)
  }
  expect(await f.order('Colors')).toEqual(['Warm', 'Cool'])
  await f.row('Colors').hover()
  await f.row('Colors').getByRole('button', { name: 'Delete Colors' }).click()
  await expect(f.row('Warm')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(f.row('Warm')).toBeVisible()
})

test('opening a task never hides it behind the panel', async ({ fold: f }) => {
  const { page } = f
  await f.row('Trailer').click({ position: { x: 90, y: 14 } })
  await page.waitForTimeout(450)
  const card = await f.box(f.row('Trailer'))
  const panel = await f.box(page.locator('.panel-track'))
  expect(card.right).toBeLessThanOrEqual(panel.x)
  await f.resize(860, 580)
  await page.waitForTimeout(300)
  expect((await f.box(f.row('Trailer'))).x).toBeGreaterThanOrEqual((await f.box(page.locator('.board'))).x)
  expect((await f.box(f.row('Trailer'))).x).toBeLessThan((await f.box(page.locator('.panel-track'))).x - 200)
})

test('collapse and keyboard control', async ({ fold: f }) => {
  const { page } = f
  await page.getByRole('button', { name: 'Collapse Math Review' }).click()
  await expect(f.row('Calculus')).toHaveCount(0)
  await f.row('Orbit').focus()
  await page.keyboard.press('Tab')
  expect(await f.order('Sundial')).toEqual(['Orbit'])
  await page.keyboard.press('Shift+Tab')
  expect(await f.order('Sundial')).toEqual([])
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Orbit')
})

test('there are no dots menus, no New task button, and no New column menu', async ({ fold: f }) => {
  await expect(f.page.locator('.lucide-ellipsis, .lucide-ellipsis-vertical, .lucide-more-horizontal')).toHaveCount(0)
  await expect(f.page.getByRole('button', { name: /^new (task|column)/i })).toHaveCount(0)
  await expect(f.page.getByPlaceholder('Add column')).toHaveCount(1)
})

test('Add column is exactly as wide as a column', async ({ fold: f }) => {
  const column = await f.box(f.page.locator('.column').first())
  const adder = await f.box(f.page.locator('.column-adder'))
  expect(adder.width).toBe(column.width)
})

test('every row fills up with its own progress, and all the way when you check it off', async ({ fold: f }) => {
  const { page } = f
  const filled = (title: string) => f.row(title).evaluate((row) => {
    const style = getComputedStyle(row)
    return style.backgroundImage === 'none' ? -1 : parseFloat(style.backgroundSize)
  })
  expect(await filled('Values')).toBe(45)
  expect(await filled('Anatomy')).toBe(0)
  // A task with subtasks shows its number on its own row only. What is inside shows its own.
  for (const title of ['DIY', 'Math Review', 'Linear Algebra', 'Calculus', 'Probability & Stats']) {
    expect(await filled(title), title).toBe((await f.task(title)).progress)
  }
  expect(await filled('Linear Algebra')).toBe(70)
  expect(await filled('Math Review')).toBe(35)
  const paint = (title: string) => f.row(title).evaluate((row) => getComputedStyle(row.closest('[data-card]')!).backgroundImage)
  expect(await paint('DIY'), 'nothing is drawn across the whole card').toBe('none')

  await f.row('Values').click()
  const watch = (...titles: string[]) => page.evaluate(async (titles) => {
    const rows = titles.map((t) => document.querySelector(`[data-row][aria-label="${t}"]`)!)
    const seen: number[][] = titles.map(() => [])
    const start = performance.now()
    while (performance.now() - start < 500) {
      await new Promise(requestAnimationFrame)
      rows.forEach((row, i) => { if (row.isConnected) seen[i].push(parseFloat(getComputedStyle(row).backgroundSize)) })
    }
    return seen
  }, titles)
  const rising = watch('Values')
  await page.getByRole('slider', { name: 'Progress' }).fill('80')
  const [steps] = await rising
  expect(new Set(steps.map(Math.round)).size, 'it glides').toBeGreaterThan(6)
  for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1] - 0.01)
  expect(await filled('Values')).toBe(80)

  // Hovering brightens the row without hiding how full it is.
  await f.row('Values').hover()
  await page.waitForTimeout(200)
  const over = await f.row('Values').evaluate((row) => getComputedStyle(row).backgroundColor)
  expect(over).toMatch(/rgba\(.+, 0\.\d+\)/)

  const full = watch('Values')
  await f.row('Values').getByRole('checkbox').click()
  expect(Math.max(...(await full)[0])).toBeGreaterThan(98)
  await expect(f.row('Values')).toHaveCount(0)

  // Everything in a task is finished along with it, so those rows fill up too.
  const both = watch('Math Review', 'Calculus')
  await f.row('Math Review').getByRole('checkbox').click()
  for (const seen of await both) expect(Math.max(...seen)).toBeGreaterThan(98)
  await expect(f.row('Calculus')).toHaveCount(0)
  // Held in the hand it still shows its own.
  await f.row('Wheel mounts').scrollIntoViewIfNeeded()
  const from = await f.box(f.row('Wheel mounts'))
  await f.drag({ x: from.x + 160, y: from.cy }, { x: from.x + 160, y: from.cy - 60 }, async () => {
    const held = await page.locator('.ghost > .row').evaluate((row) => [getComputedStyle(row).backgroundImage, getComputedStyle(row).backgroundSize])
    expect(held[0]).not.toBe('none')
    expect(parseFloat(held[1])).toBe(15)
    await page.keyboard.press('Escape')
  })
})

test('pressing a card right after typing a task adds the task and still opens the card', async ({ fold: f }) => {
  const { page } = f
  await page.getByLabel('Add task to Art').fill('Gesture drawing')
  const card = await f.box(f.row('Anatomy'))
  await page.mouse.move(card.cx, card.cy)
  // As slow as a real press, so the list has time to move under it.
  await page.mouse.down()
  await page.waitForTimeout(120)
  await page.mouse.up()
  await expect(f.row('Gesture drawing')).toBeVisible()
  await expect(f.row('Anatomy')).toHaveClass(/current/)
})

test('after adding a subtask the keys go on from its card, and nothing stays lit', async ({ fold: f }) => {
  const { page } = f
  await write(f, 'Colors', 'Warm')
  await page.keyboard.press('Enter')
  await expect(f.row('Colors')).toBeFocused()
  await page.mouse.move(700, 880)
  await expect(f.row('Colors').locator('.tools')).toHaveCSS('opacity', '0')
  await page.keyboard.press('ArrowDown')
  await expect(f.row('Warm')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Colors')).toEqual([])
  // Escape goes back to the card too, and adds nothing.
  await write(f, 'Values', 'Never mind')
  await page.keyboard.press('Escape')
  await expect(f.row('Values')).toBeFocused()
  expect(await f.order('Values')).toEqual([])
})

test('an Enter pressed twice, held down or used by an input method adds one subtask and opens nothing', async ({ fold: f }) => {
  const { page } = f
  const shut = () => expect(page.locator('.panel-track')).toHaveAttribute('data-size', 'closed')
  await write(f, 'Colors', 'Twice')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(90)
  await page.keyboard.press('Enter')
  await write(f, 'Colors', 'Held')
  for (let i = 0; i < 6; i++) {
    await page.keyboard.down('Enter')
    await page.waitForTimeout(i ? 30 : 300)
  }
  await page.keyboard.up('Enter')
  await write(f, 'Colors', '   ')
  await page.keyboard.press('Enter')
  await expect(page.locator('.sub-adder')).toHaveCount(0)
  await shut()

  // This Enter only confirms the word.
  const keys = await page.context().newCDPSession(page)
  await write(f, 'Colors', '')
  await keys.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 })
  await page.keyboard.press('Enter')
  expect(await f.order('Colors')).toEqual(['Twice', 'Held'])
  await keys.send('Input.insertText', { text: '日本' })
  await page.keyboard.press('Enter')
  expect(await f.order('Colors')).toEqual(['Twice', 'Held', '日本'])
  // Once it is clear that it's meant for the card, Enter opens it.
  await shut()
  await page.waitForTimeout(450)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Colors')
})

test('leaving a subtask by pressing something else adds it once, and the press still counts', async ({ fold: f }) => {
  const { page } = f
  const message = page.locator('.toast')
  await write(f, 'Colors', 'Warm')
  await press(f, f.row('Composition'))
  await expect(f.row('Composition')).toHaveClass(/current/)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // Another card's plus, then its own.
  await write(f, 'Colors', 'Cool')
  await f.row('Composition').hover()
  await press(f, plus(f, 'Composition'))
  await expect(page.getByRole('textbox', { name: 'New subtask of Composition' })).toBeFocused()
  await page.keyboard.type('Thirds')
  await page.waitForTimeout(300)
  await press(f, plus(f, 'Composition'))
  await expect(page.getByRole('textbox', { name: 'New subtask of Composition' })).toBeFocused()
  await page.keyboard.type('Spiral')
  await page.keyboard.press('Enter')
  expect(await f.order('Colors')).toEqual(['Warm', 'Cool'])
  expect(await f.order('Composition')).toEqual(['Thirds', 'Spiral'])

  // Deleting the card takes the subtask along, and Undo brings both back.
  await write(f, 'Values', 'Dark')
  await press(f, f.row('Values').getByRole('button', { name: 'Delete Values' }))
  await expect(message).toContainText('Deleted “Values”')
  // Undo is about the card, whatever was typed since.
  await write(f, 'Anatomy', 'Hands')
  await press(f, message.getByRole('button', { name: 'Undo' }))
  await expect(f.row('Values')).toBeVisible()
  expect(await f.order('Values')).toEqual(['Dark'])
  expect(await f.order('Anatomy')).toEqual(['Hands'])
})

test('a subtask added out of sight is scrolled to, and moves as one with its card', async ({ fold: f }) => {
  const { page } = f
  await f.resize(1440, 620)
  await f.row('Test drive').scrollIntoViewIfNeeded()
  await write(f, 'Test drive', 'Benchmarks')
  await page.mouse.wheel(0, -2000)
  await page.waitForTimeout(300)
  const gaps = page.evaluate(async () => {
    const top = (title: string) => document.querySelector(`#root [data-row][aria-label="${title}"]`)?.getBoundingClientRect().top ?? NaN
    const seen: number[] = []
    for (const start = performance.now(); performance.now() - start < 500;) {
      await new Promise(requestAnimationFrame)
      seen.push(top('Benchmarks') - top('Test drive'))
    }
    return seen.filter((n) => !Number.isNaN(n))
  })
  await page.keyboard.press('Enter')
  const seen = await gaps
  expect(seen.length).toBeGreaterThan(6)
  expect(Math.max(...seen) - Math.min(...seen), 'it only fades in, a few pixels higher').toBeLessThan(6)
  await expect(f.row('Benchmarks')).toBeInViewport({ ratio: 1 })
})
