import type { Page } from '@playwright/test'
import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { shortRange } from '../src/dates'
import { addDays, dateKey, day } from '../src/model'
import { Fold, expect, seed, temporaryHome, test } from './desktop'
import { example } from './example'

const long = (iso: string) => day(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const today = dateKey()

test('the panel slides open and shut instead of flashing', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').waitFor()
  const watch = (act: string) => page.evaluate(async (act) => {
    const track = document.querySelector<HTMLElement>('.panel-track')!
    const frames: { t: number; w: number; text: boolean; inner: number }[] = []
    const el = act === 'open' ? document.querySelector<HTMLElement>('[data-row][aria-label="Colors"]')! : document.querySelector<HTMLElement>('.panel [aria-label="Close"]')!
    el.click()
    const start = performance.now()
    while (performance.now() - start < 450) {
      await new Promise(requestAnimationFrame)
      frames.push({ t: performance.now() - start, w: track.offsetWidth, text: !!document.querySelector('.panel-name'), inner: document.querySelector<HTMLElement>('.panel-doc')?.offsetWidth ?? 0 })
    }
    return frames
  }, act)
  const open = await watch('open')
  expect(open.at(-1)!.w).toBe(460)
  expect(new Set(open.map((x) => x.w)).size, 'in-between widths').toBeGreaterThan(6)
  expect(new Set(open.filter((x) => x.inner).map((x) => x.inner)).size, 'text never rewraps while sliding').toBe(1)
  const shut = await watch('close')
  expect(shut.at(-1)!.w).toBe(0)
  const moving = shut.filter((x) => x.w > 4)
  expect(moving.length).toBeGreaterThan(6)
  expect(moving.every((x) => x.text), 'the task stays visible until it has slid away').toBe(true)
})

test('title, progress and subtasks', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.getByRole('textbox', { name: 'Title' }).fill('Color theory')
  await expect(f.row('Color theory')).toBeVisible()
  await page.waitForTimeout(320)
  const bar = await f.box(page.getByRole('slider', { name: 'Progress' }))
  await f.drag({ x: bar.x + 8, y: bar.cy }, { x: bar.cx, y: bar.cy })
  expect((await f.task('Color theory')).progress).toBeGreaterThan(45)
  expect((await f.task('Color theory')).progress).toBeLessThan(55)

  // The row for the next one is always there, with subtasks or without, and always comes last.
  await expect(page.locator('.chip')).toHaveText(['Date', 'Priority', 'Dependencies'])
  const adder = page.getByRole('textbox', { name: 'Add subtask', exact: true })
  const last = () => expect(page.locator('.subs > *').last().getByRole('textbox')).toHaveCount(1)
  await last()
  for (const name of ['Hue', 'Value']) {
    await adder.click()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
    // One at a time. It stays there as a row, but lets go of the keyboard.
    await expect(adder).not.toBeFocused()
    await expect(adder).toHaveValue('')
  }
  await expect(page.locator('.sub .name')).toHaveText(['Hue', 'Value'])
  await last()
  // With subtasks, progress comes from them.
  await expect(page.getByRole('slider', { name: 'Progress' })).toBeDisabled()
  await page.locator('.sub .name', { hasText: 'Hue' }).click()
  await page.getByRole('slider', { name: 'Progress' }).fill('60')
  await page.locator('.crumbs button', { hasText: 'Color theory' }).click()
  // The one underneath is still fading, and hidden from anyone looking for it.
  const panel = page.getByRole('complementary', { name: 'Task' })
  await expect(panel.locator('.progress')).toContainText('30%')

  // Only Value counts now. Hue stays a click away.
  await panel.getByRole('checkbox', { name: 'Complete Hue' }).click()
  await expect(panel.getByRole('slider')).toHaveValue('0')
  await expect(panel.locator('.sub .name')).toHaveText(['Value'])
  await panel.getByRole('button', { name: '1 completed' }).click()
  await expect(panel.locator('.sub .name')).toHaveText(['Value', 'Hue'])
  await panel.locator('.sub.done').getByRole('checkbox').click()
  await expect(panel.locator('.progress')).toContainText('30%')
  await expect(panel.getByRole('button', { name: /completed$/ })).toHaveCount(0)
  await panel.getByRole('checkbox', { name: 'Complete Value', exact: true }).click()
  await expect(panel.getByRole('slider')).toHaveValue('60')
  await panel.getByRole('checkbox', { name: 'Complete Hue' }).click()
  await expect(panel.getByRole('slider')).toBeEnabled()
  await panel.getByRole('slider').fill('85')
  await expect(panel.getByRole('slider')).toHaveValue('85')
})

test('in Radial, Enter in the subtask field adds that subtask and nothing else', async ({ fold: f }) => {
  const { page } = f
  await f.view('Radial')
  const panel = page.locator('.sheet:not([inert]) .panel')
  const { cx: x, cy: y } = await f.box(page.locator('.hub .disc'))
  await page.mouse.click(x, y)
  await panel.locator('.sub .name', { hasText: 'Art' }).click()
  await panel.locator('.sub .name', { hasText: 'Values' }).click()
  await expect(panel.getByRole('textbox', { name: 'Title' })).toHaveValue('Values')
  const titles = async () => (await f.data()).tasks.map((t) => t.title).sort()
  const before = await titles()
  // Empty first, then with a word and pressed twice.
  const adder = panel.getByRole('textbox', { name: 'Add subtask', exact: true })
  await adder.click()
  await page.keyboard.press('Enter')
  expect(await titles()).toEqual(before)
  await adder.click()
  await page.keyboard.type('Hue')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(90)
  await page.keyboard.press('Enter')
  expect(await titles()).toEqual([...before, 'Hue'].sort())
  await expect(panel.getByRole('textbox', { name: 'Title' })).toHaveValue('Values')
})

test('leaving a subtask in the panel adds it once, and what was pressed still gets its click', async ({ fold: f }) => {
  const { page } = f
  const panel = page.locator('.sheet:not([inert]) .panel')
  const adder = panel.getByRole('textbox', { name: 'Add subtask', exact: true })
  // As slow as a real press, so things have time to move under it.
  const press = async (x: number, y: number) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForTimeout(100)
    await page.mouse.move(x + 1, y)
    await page.waitForTimeout(30)
    await page.mouse.up()
  }
  await f.row('Robot build').click()
  await panel.getByRole('checkbox', { name: 'Complete Gearboxes' }).click()
  const finished = panel.getByRole('button', { name: '1 completed' })
  await expect(finished).toBeVisible()
  await panel.locator('.note').click()
  await page.keyboard.type('First line\nSecond line\nThird line')
  await page.waitForTimeout(320)

  await adder.click()
  await page.keyboard.type('Scaling')
  let at = await f.box(finished)
  await press(at.cx, at.cy)
  await expect(finished).toHaveAttribute('aria-expanded', 'true')
  await page.waitForTimeout(300)

  await adder.click()
  await page.keyboard.type('Tokenizer')
  at = await f.box(panel.locator('.cm-line', { hasText: 'Second line' }))
  await press(at.x + 40, at.cy)
  expect(await page.evaluate(() => String(getSelection())), 'the text did not move under the press').toBe('')
  await page.waitForTimeout(300)

  // A card on the board that moves down when the subtask arrives.
  await f.row('Colors').click()
  await adder.click()
  await page.keyboard.type('Warm')
  await page.waitForTimeout(320)
  at = await f.box(f.row('Composition'))
  await press(at.x + 60, at.cy)
  await expect(f.row('Composition')).toHaveClass(/current/)
  expect(await f.order('Colors')).toEqual(['Warm'])
  expect((await f.order('Robot build')).slice(-2)).toEqual(['Scaling', 'Tokenizer'])
})

test('one day, a dragged range, then no date', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.chip', { hasText: 'Date' }).click()
  const picker = page.getByRole('dialog', { name: 'Date' })
  await picker.getByRole('button', { name: 'Today' }).click()
  expect(await f.task('Colors')).toMatchObject({ date: today, endDate: null })
  await expect(picker.locator('.picker-foot > *'), 'days only, no hours').toHaveText(['Today', 'Clear'])

  await picker.getByRole('button', { name: 'Next month' }).click()
  const days = picker.locator('[data-day]:not(.dim)')
  const [a, b] = [await days.nth(9).getAttribute('data-day'), await days.nth(12).getAttribute('data-day')]
  const [p, q] = [await f.box(days.nth(9)), await f.box(days.nth(12))]
  await f.drag({ x: p.cx, y: p.cy }, { x: q.cx, y: q.cy })
  expect(await f.task('Colors')).toMatchObject({ date: a, endDate: b })
  // Two clicks make a range too.
  await picker.getByRole('button', { name: long(addDays(a!, 1)) }).click()
  await picker.getByRole('button', { name: long(addDays(a!, 6)) }).click()
  expect(await f.task('Colors')).toMatchObject({ date: addDays(a!, 1), endDate: addDays(a!, 6) })
  await picker.getByRole('button', { name: 'Clear' }).click()
  expect(await f.task('Colors')).toMatchObject({ date: null, endDate: null })
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  await expect(page.locator('.panel-track'), 'escape closes only the popover').toHaveAttribute('data-size', 'open')
})

test('priority and dependencies', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.chip', { hasText: 'Priority' }).click()
  await page.getByRole('button', { name: 'High' }).click()
  await expect(f.row('Colors').locator('.check')).toHaveClass(/p3/)

  await page.locator('.chip', { hasText: 'Dependencies' }).click()
  await page.keyboard.type('compo')
  await page.keyboard.press('Enter')
  const target = await f.task('Composition')
  expect((await f.task('Colors')).dependsOn).toEqual([target.id])
  await page.keyboard.press('Escape')
  await expect(page.locator('.chip', { hasText: '1 dependency' })).toBeVisible()
  // The other way around would be a loop, so it isn't offered.
  await f.row('Composition').click()
  await page.locator('.chip', { hasText: 'Dependencies' }).click()
  await page.keyboard.type('Colors')
  await expect(page.getByText('No match')).toBeVisible()
  await expect(page.getByText(/blocked/i)).toHaveCount(0)
})

test('notes render as you type, with no preview switch', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  const note = page.locator('.note')
  expect((await f.box(note)).height, 'plenty of room to write').toBeGreaterThan(500)
  await expect(page.getByRole('button', { name: /preview|edit/i })).toHaveCount(0)
  await note.click()
  await page.keyboard.type('# Warm and cool\nReds feel **close**, blues feel _far_.\n- [ ] Paint a wheel\nMix grays')
  await expect(note.locator('.md-h1')).toHaveText('Warm and cool')
  await expect(note.locator('strong')).toHaveText('close')
  await expect(note.locator('em')).toHaveText('far')
  await expect(note.locator('input[type=checkbox]')).toHaveCount(2)
  await note.locator('input[type=checkbox]').first().click()
  expect((await f.task('Colors')).body).toBe('# Warm and cool\nReds feel **close**, blues feel _far_.\n- [x] Paint a wheel\n- [ ] Mix grays')
  // The marks come back only where the cursor is.
  await expect(note).not.toContainText('**')
  await note.locator('strong').click()
  await expect(note.locator('.cm-line').nth(1)).toContainText('**close**')
})

test('the keys for bold, italic, code and a link change the selected words and nothing else', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.note').click()
  for (const [key, close] of [['b', '**close**'], ['i', '_close_'], ['e', '`close`'], ['Shift+K', '[close](https://)']]) {
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('Reds feel far\nBlues feel close')
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.press('ControlOrMeta+' + key)
    await expect.poll(async () => (await f.task('Colors')).body, key).toBe('Reds feel far\nBlues feel ' + close)
  }
})

test('undo inside a note only undoes the note', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.note').click()
  await page.keyboard.type('hello')
  await page.waitForTimeout(700)
  await page.keyboard.type(' there')
  await page.keyboard.press('ControlOrMeta+z')
  expect((await f.task('Colors')).body).toBe('hello')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  expect((await f.task('Colors')).body).toBe('hello there')
  // The Edit menu does the same thing.
  await f.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('command', 'undo'))
  expect((await f.task('Colors')).body).toBe('hello')
})

test('drop an image and a file into the note, and paste a link over words', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 80, height: 50 })
    canvas.getContext('2d')!.fillRect(0, 0, 80, 50)
    const png = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)))
    const data = new DataTransfer()
    data.items.add(new File([png], 'wheel.png', { type: 'image/png' }))
    data.items.add(new File(['words'], 'reading.txt', { type: 'text/plain' }))
    const panel = document.querySelector('.panel')!
    const b = document.querySelector('.note')!.getBoundingClientRect()
    const at = { bubbles: true, cancelable: true, dataTransfer: data, clientX: b.left + 20, clientY: b.top + 30 }
    panel.dispatchEvent(new DragEvent('dragover', at))
    panel.dispatchEvent(new DragEvent('drop', at))
  })
  const image = page.locator('.note-image img')
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(80)
  await expect(page.locator('.note-file')).toHaveText('reading.txt')
  expect((await f.task('Colors')).attachments.map((a) => a.name)).toEqual(['wheel.png', 'reading.txt'])

  await page.keyboard.type('see the book')
  await page.keyboard.press('Alt+Shift+ArrowLeft')
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'https://example.com/book')
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  expect((await f.task('Colors')).body).toContain('see the [book](https://example.com/book)')
})

test('paste a screenshot where the cursor is, and it survives a restart', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.note').click()
  await page.keyboard.type('Before')
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 40 })
    canvas.getContext('2d')!.fillRect(0, 0, 64, 40)
    const png = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)))
    const data = new DataTransfer()
    data.items.add(new File([png], 'image.png', { type: 'image/png' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const image = page.locator('.note-image img')
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(64)
  await page.keyboard.type('After')
  const { body, attachments } = await f.task('Colors')
  expect(body).toMatch(/^Before\s+!\[image\.png\]\(fold-asset:\/\/local\/[\w-]+\)\s+After$/)
  expect(attachments).toHaveLength(1)
  await page.reload()
  await f.row('Colors').click()
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(64)
})

test('resize and expand the panel while the task location stays read-only', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  const panel = page.locator('.panel-track')
  const edge = await f.box(panel)
  await f.drag({ x: edge.x + 3, y: 500 }, { x: edge.x - 137, y: 500 }, async () => {
    expect((await f.box(panel)).width).toBeCloseTo(600, 0)
  })
  await page.getByRole('button', { name: 'Expand', exact: true }).click()
  await page.waitForTimeout(350)
  expect((await f.box(panel)).width).toBeCloseTo((await f.box(page.locator('.stage'))).width, 0)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(350)
  expect((await f.box(panel)).width).toBeCloseTo(600, 0)
  const label = page.locator('.crumbs .location')
  await expect(label).toHaveText('Science Festival · Art')
  await expect(page.locator('.crumbs button')).toHaveCount(0)
  await label.click()
  await expect(page.getByRole('dialog', { name: 'Move to' })).toHaveCount(0)
  expect(await f.order('Art')).toContain('Colors')
})

test('the date, the priority and the dependencies fit on one line, however narrow the note is', async () => {
  const home = temporaryHome()
  const { data } = example()
  const task = (title: string) => data.tasks.find((t) => t.title === title)!
  const dates = { date: addDays(today, 1), endDate: addDays(today, 40) }
  Object.assign(task('Values'), { ...dates, priority: 2, dependsOn: [task('Colors').id, task('Composition').id] })
  seed(home, data)
  const f = await Fold.open(home)
  const { page } = f
  // Saved when it could still be pulled narrower than that.
  await page.evaluate(() => localStorage.setItem('fold-prefs', JSON.stringify({ panel: 340 })))
  await page.reload()
  await f.side('Science Festival').click()
  const panel = page.locator('.panel-track')
  for (const [width, height] of [[1440, 900], [860, 580]] as const) {
    await f.resize(width, height)
    for (const [title, words] of [
      ['Colors', ['Date', 'Priority', 'Dependencies']],
      ['Values', [shortRange(dates, today), 'Medium', '2 dependencies']],
    ] as const) {
      await f.row(title).click()
      await page.waitForTimeout(350)
      await expect(page.locator('.chip')).toHaveText([...words])
      const edge = await f.box(panel)
      expect(edge.width).toBe(380)
      await f.drag({ x: edge.x + 3, y: 500 }, { x: edge.x + 200, y: 500 })
      expect((await f.box(panel)).width, 'pulling stops there too').toBe(380)
      const tops = await page.locator('.chip').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top))
      expect(new Set(tops).size, `lines for ${title} at ${width} × ${height}`).toBe(1)
    }
  }
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
  expect(f.problems).toEqual([])
})

const paste = (page: Page, text: string) => page.evaluate((text) => {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
}, text)
const chapters = Array.from({ length: 30 }, (_, i) => `## Part ${i + 1}\n\n${'Warm light makes cool shadows, and the other way around. '.repeat(9)}\n`).join('\n')

test('the next task fades in over the last one, starts at its top, and takes typing at once', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.locator('.note').click()
  await paste(page, chapters)
  await page.waitForTimeout(320)
  expect(await page.locator('.panel-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(1000)
  const solid = await page.evaluate(async () => {
    const seen: number[] = []
    document.querySelector<HTMLElement>('[data-row][aria-label="Values"]')!.click()
    for (const start = performance.now(); performance.now() - start < 300;) {
      await new Promise(requestAnimationFrame)
      seen.push(Math.max(...[...document.querySelectorAll('.panel')].map((el) => Number(getComputedStyle(el.parentElement!).opacity) * Number(getComputedStyle(el).opacity))))
    }
    return seen
  })
  expect(Math.min(...solid), 'there is always a whole panel on screen').toBe(1)
  await expect(page.locator('.panel')).toHaveCount(1)
  await f.row('Colors').click()
  expect(await page.locator('.panel-scroll').last().evaluate((el) => el.scrollTop)).toBe(0)
  await f.row('Composition').click()
  await page.getByRole('textbox', { name: 'Notes' }).click()
  await page.keyboard.type('Thirds')
  expect((await f.task('Composition')).body).toBe('Thirds')
  expect((await f.task('Colors')).body).toBe(chapters)
})

test('undo belongs to the note only while you are writing in it', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.note').click()
  await page.keyboard.type('hello')
  await page.keyboard.press('Escape')
  await page.locator('.chip', { hasText: 'Priority' }).click()
  await page.getByRole('button', { name: 'High' }).click()
  expect(await f.task('Colors')).toMatchObject({ priority: 3, body: 'hello' })
  await page.keyboard.press('ControlOrMeta+z')
  expect(await f.task('Colors')).toMatchObject({ priority: 0, body: 'hello' })
})

test('progress glides to a click, and is exactly under the pointer in a drag', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  const bar = await f.box(page.getByRole('slider', { name: 'Progress' }))
  const knob = page.locator('.bar i')
  await page.mouse.move(bar.x + 10, bar.cy)
  const places = knob.evaluate(async (el) => {
    const seen = new Set<number>()
    for (const start = performance.now(); performance.now() - start < 450;) {
      await new Promise(requestAnimationFrame)
      seen.add(Math.round(el.getBoundingClientRect().left))
    }
    return seen.size
  })
  await page.mouse.click(bar.x + bar.width * 0.8, bar.cy)
  expect(await places, 'in-between places').toBeGreaterThan(4)
  expect((await f.task('Colors')).progress).toBeCloseTo(80, -1)
  await page.mouse.down()
  for (let i = 0; i <= 20; i++) {
    const x = bar.x + bar.width * 0.8 - i * 11
    await page.mouse.move(x, bar.cy + i * 5)
    if (i) expect(Math.abs((await f.box(knob)).x + 7 - x), 'one step is 4 px').toBeLessThan(2.5)
  }
  await page.mouse.up()
})

test('paging through months moves nothing but the days', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.chip', { hasText: 'Date' }).click()
  const picker = page.getByRole('dialog', { name: 'Date' })
  await page.waitForTimeout(160)
  const { height } = await f.box(picker)
  for (let i = 0; i < 12; i++) {
    await picker.getByRole('button', { name: 'Next month' }).click()
    expect((await f.box(picker)).height).toBe(height)
  }
})

test('expanding wraps the note once, and what you were reading stays put', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.locator('.note').click()
  await paste(page, chapters)
  await page.waitForTimeout(320)
  await page.locator('.panel-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight * 0.6 })
  await page.waitForTimeout(200)
  const change = (button: string) => page.evaluate(async (button) => {
    const page = document.querySelector('.panel-scroll')!.getBoundingClientRect().top
    const near = [...document.querySelectorAll<HTMLElement>('.md-h2')].find((el) => el.getBoundingClientRect().top > page)!
    const part = near.textContent!
    const at = () => [...document.querySelectorAll<HTMLElement>('.md-h2')].find((el) => el.textContent === part)?.getBoundingClientRect().top ?? NaN
    const before = at()
    document.querySelector<HTMLElement>(`[aria-label="${button}"]`)!.click()
    const widths = new Set<number>()
    let moved = 0
    for (const start = performance.now(); performance.now() - start < 450;) {
      await new Promise(requestAnimationFrame)
      widths.add(document.querySelector<HTMLElement>('.cm-editor')!.offsetWidth)
      moved = Math.max(moved, Math.abs(at() - before))
    }
    return { widths: [...widths], moved }
  }, button)
  for (const button of ['Expand', 'Shrink']) {
    const { widths, moved } = await change(button)
    expect(widths, 'its final width from the first frame').toHaveLength(1)
    // The lines between the top of the page and this heading get longer or shorter. Nothing else may move it.
    expect(moved).toBeLessThan(140)
  }
})

test('the picture stays while its line is being edited, and the caret never changes the text', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.waitForTimeout(320)
  await page.locator('.note').click()
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 })
    canvas.getContext('2d')!.fillRect(0, 0, 300, 200)
    const png = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)))
    const data = new DataTransfer()
    data.items.add(new File([png], 'image.png', { type: 'image/png' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const image = page.locator('.note-image img')
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(300)
  await paste(page, '\n# One\n- two\n    - three\n- [x] four\n> five\n\n```\nsix\n```\n\n$$x^2$$\n\n| a | b |\n| --- | --- |\n| c | d |\n\n---\nLast')
  const last = page.locator('.cm-line', { hasText: 'Last' })
  const { body } = await f.task('Colors')
  await page.keyboard.press('ControlOrMeta+ArrowUp')
  const heights: number[] = []
  for (let i = 0; i < 24; i++) {
    await expect(image).toHaveCount(1)
    heights.push((await f.box(last)).y - (await f.box(page.locator('.note'))).y)
    await page.keyboard.press('ArrowDown')
  }
  const jumps = heights.slice(1).map((y, i) => Math.abs(y - heights[i]))
  expect(Math.max(...jumps), 'the 200 px of the picture never go away').toBeLessThan(70)
  expect((await f.task('Colors')).body).toBe(body)
})

test('the cursor in a note can be seen', async ({ fold: f }) => {
  const { page } = f
  await f.row('Anatomy').click()
  await page.locator('.cm-content').click()
  await page.keyboard.type('Here')
  const [style, width, color, text] = await page.locator('.cm-cursor').first().evaluate((el) => {
    const s = getComputedStyle(el)
    return [s.borderLeftStyle, parseFloat(s.borderLeftWidth), s.borderLeftColor, getComputedStyle(document.body).color] as const
  })
  expect(style).toBe('solid')
  expect(width).toBeGreaterThan(1)
  expect(color).toBe(text)
})

async function startSlowPaste(f: Fold) {
  const { page } = f
  await f.row('Colors').click()
  await page.locator('.note').click()
  await page.keyboard.type('Original')
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function () {
      await new Promise((resolve) => window.addEventListener('finish-read', resolve, { once: true }))
      return read.call(this)
    }
    const data = new DataTransfer()
    data.items.add(new File(['hello'], 'swatches.txt', { type: 'text/plain' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  return () => page.evaluate(() => window.dispatchEvent(new Event('finish-read')))
}

test('a slow paste stays in the original note when another task is open', async ({ fold: f }) => {
  const { page } = f
  const finish = await startSlowPaste(f)
  await f.row('Composition').click()
  await expect(page.locator('.note')).toHaveCount(1)
  await page.getByRole('textbox', { name: 'Title' }).focus()
  await finish()
  await expect.poll(async () => (await f.task('Colors')).attachments.length).toBe(1)
  const { body, attachments } = await f.task('Colors')
  expect(body).toContain('Original')
  expect(body).toContain('[swatches.txt](fold-asset://local/' + attachments[0].id + ')')
  expect((await f.task('Composition')).body).toBe('')
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused()
  await page.reload()
  await f.row('Colors').click()
  await expect(page.locator('.note')).toContainText('swatches.txt')
})

test('deleting the task during a paste cancels the upload', async ({ fold: f }) => {
  const finish = await startSlowPaste(f)
  await f.page.getByRole('button', { name: 'Delete task', exact: true }).click()
  await finish()
  await expect(f.page.getByText(/Couldn’t attach files/)).toBeVisible()
  const task = await f.task('Colors')
  expect(task.deletedAt).toBeTruthy()
  expect(task.body).toBe('Original')
  expect(task.attachments).toEqual([])
  expect(readdirSync(join(f.home, 'Library', 'Attachments'))).toEqual([])
})

test('a failed multi-file paste leaves the original note and folder intact', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.locator('.note').click()
  await page.keyboard.type('Before')
  const folder = join(f.home, 'Library', 'Attachments')
  const before = readdirSync(folder)
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function () {
      if (this.name === 'second.txt') throw new Error('Could not read second.txt')
      return read.call(this)
    }
    const data = new DataTransfer()
    for (const name of ['first.txt', 'second.txt']) data.items.add(new File(['words'], name, { type: 'text/plain' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.getByText('Could not read second.txt', { exact: true })).toBeVisible()
  const task = await f.task('Colors')
  expect(task.body).toBe('Before')
  expect(task.attachments).toEqual([])
  expect(readdirSync(folder)).toEqual(before)
})

test('a paste started before a restore cannot change the same task in the new library', async ({ fold: f }) => {
  const finish = await startSlowPaste(f)
  await f.task('Colors')
  await f.page.getByRole('button', { name: 'Settings', exact: true }).click()
  await f.page.getByRole('button', { name: 'Restore backup…' }).click()
  await f.page.locator('.backup-entry').first().click()
  await f.page.getByRole('button', { name: 'Restore backup', exact: true }).click()
  await expect(f.page.getByRole('status')).toContainText('Backup restored')
  await finish()
  await expect(f.page.getByRole('status')).toContainText('library was replaced')
  const restored = await f.task('Colors')
  expect(restored.body).toBe('')
  expect(restored.attachments).toEqual([])
})
