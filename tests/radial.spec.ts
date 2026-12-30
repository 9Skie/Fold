import { rmSync } from 'node:fs'
import { blank, createList, createTask } from '../src/operations'
import { Fold, expect, seed, temporaryHome, test } from './desktop'

const slice = (f: Fold, title: string) => f.page.locator(`.slice[aria-label^="${title},"]`)
/** The panel can slide the wheel sideways while slices move between rings. */
async function still(f: Fold) {
  // A delayed animation frame can make two identical measurements mid-transition.
  await f.page.waitForFunction(() =>
    [...document.querySelectorAll('.panel-track, .side-track')].every((el) => !el.getAnimations().length),
  )
  let last = ''
  await expect.poll(async () => {
    const now = await f.page.locator('.wheel').evaluate((wheel) => {
      const paths = Array.from(wheel.querySelectorAll('.slice path'), (el) => el.getAttribute('d'))
      return JSON.stringify([wheel.getBoundingClientRect(), ...paths])
    })
    const same = now === last
    last = now
    return same
  }, { intervals: [80] }).toBe(true)
}
async function press(f: Fold, title: string, times = 1) {
  await still(f)
  const at = await f.box(slice(f, title).locator('text'))
  await f.page.mouse.click(at.cx, at.cy, { clickCount: times, delay: 5 })
  if (times === 1) await expect(slice(f, title)).toHaveClass(/selected/)
  await f.page.waitForTimeout(times === 1 ? 480 : 620)
}
/** Add beside, add inside, delete. The two halves of the levels button come after them. */
const tools = (f: Fold) => f.page.locator('.arc-tools > button')
const level = (f: Fold, way: 'up' | 'down') => f.page.getByRole('button', { name: 'One level ' + way })
/** Which ring something is on: 0, 1 and 2 are the full ones, -1 is the thin one inside of them and 3 the thin one outside. */
const onRing = (f: Fold, title: string, ring: number) => expect(slice(f, title), title).toHaveAttribute('data-ring', String(ring))
const middle = (f: Fold) => f.page.locator('.hub .name')
/** Where to press for the middle, or for an empty part of the wheel. */
async function hub(f: Fold) {
  const { cx: x, cy: y } = await f.box(f.page.locator('.hub .disc'))
  return { x, y }
}

/** A point on a slice, worked out from its outline: in its middle, near one of its sides, or in the empty space outside of it. */
const on = (f: Fold, title: string, where: 'middle' | 'before' | 'after' | 'outside' = 'middle') =>
  f.page.evaluate(({ title, where }) => {
    const path = document.querySelector<SVGPathElement>(`.slice[aria-label^="${title},"] path`)!
    const wheel = path.ownerSVGElement!.getBoundingClientRect()
    const long = path.getTotalLength()
    const points = Array.from({ length: 400 }, (_, i) => path.getPointAtLength((long * i) / 400))
    const angles = points.map((p) => (Math.atan2(p.x, -p.y) + Math.PI * 2) % (Math.PI * 2))
    const radii = points.map((p) => Math.hypot(p.x, p.y))
    const [a0, a1, r0, r1] = [Math.min(...angles), Math.max(...angles), Math.min(...radii), Math.max(...radii)]
    // Beside a narrow one is at its inner end.
    const r = where === 'outside' ? r1 + 24 : where === 'middle' ? (r0 + r1) / 2 : r0 + (r1 - r0) * 0.2
    const a = where === 'before' ? a0 + 2 / r : where === 'after' ? a1 - 2 / r : (a0 + a1) / 2
    return { x: wheel.x + wheel.width / 2 + r * Math.sin(a), y: wheel.y + wheel.height / 2 - r * Math.cos(a) }
  }, { title, where })
const selected = (f: Fold) => f.page.locator('.radial [aria-selected="true"]')
/** Nothing on the wheel is white, and nothing is open beside it. */
async function bare(f: Fold, why?: string) {
  await expect(selected(f), why).toHaveCount(0)
  await expect(f.page.locator('.panel'), why).toHaveCount(0)
  await expect(tools(f), why).toHaveCount(1)
  await expect(tools(f), why).toHaveAttribute('aria-label', /^Add (column|task inside|subtask inside)$/)
}

test.beforeEach(async ({ fold: f }) => {
  await f.view('Radial')
  await f.page.waitForTimeout(300)
  await still(f)
})

test('nothing is selected until you click it, and it is gone when you close it', async ({ fold: f }) => {
  const { page } = f
  const title = page.getByRole('textbox', { name: 'Title' })
  await bare(f, 'from the view switch')
  await page.keyboard.press('ControlOrMeta+1')
  await page.keyboard.press('ControlOrMeta+3')
  await bare(f, 'from the keyboard')
  await f.side('Today').click()
  await f.side('Science Festival').click()
  await bare(f, 'from the sidebar')
  await page.reload()
  await page.waitForTimeout(500)
  await bare(f, 'after a restart')

  // Every way to close it leaves nothing behind.
  const view = await f.box(page.locator('.radial'))
  for (const [how, close] of [
    ['the X', () => page.getByRole('button', { name: 'Close' }).click()],
    ['Escape', () => page.keyboard.press('Escape')],
    ['empty space', () => page.mouse.click(view.x + 12, view.bottom - 12)],
    ['an empty part of the wheel', async () => { const at = await on(f, 'Colors', 'outside'); await page.mouse.click(at.x, at.y) }],
  ] as const) {
    await press(f, 'Values')
    await expect(title).toHaveValue('Values')
    await expect(selected(f)).toHaveCount(1)
    await expect(tools(f)).toHaveCount(3)
    await close()
    await bare(f, how)
    await page.waitForTimeout(400)
  }

  // An open task closes with the view, and doesn't come back with it.
  await press(f, 'Values')
  await page.keyboard.press('ControlOrMeta+1')
  await expect(page.locator('.panel')).toHaveCount(0)
  await expect(page.locator('.view')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+3')
  await bare(f, 'after another view')
})

test('the middle is white only when you click it, also with a column or a task in it', async ({ fold: f }) => {
  const { page } = f
  const disc = page.locator('.hub .disc')
  const fill = () => disc.evaluate((el) => getComputedStyle(el).fill)
  const click = async () => {
    await still(f)
    const { x, y } = await hub(f)
    await page.mouse.click(x, y)
    await page.mouse.move(x, y + 400)
  }
  const plain = [await fill()]
  await click()
  await expect(page.getByRole('complementary', { name: 'List' }).locator('.sub .name')).toHaveText(['Hall', 'Lab', 'Art', 'Video'])
  await expect(page.locator('.hub')).toHaveClass(/selected/)
  await expect(tools(f), 'there is nothing beside it, and it can’t be deleted').toHaveCount(1)
  await page.waitForTimeout(250)
  const white = await fill()
  await page.getByRole('button', { name: 'Close' }).click()
  await bare(f)
  await expect(disc).toHaveCSS('fill', plain[0])
  for (const name of ['Lab', 'DIY']) {
    await press(f, name, 2)
    await expect(middle(f)).toHaveText(name)
    await page.getByRole('button', { name: 'Close' }).click()
    await bare(f, name)
    await expect(middle(f)).toHaveText(name)
    await page.waitForTimeout(250)
    plain.push(await fill())
    await click()
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(name)
    await expect(page.locator('.hub')).toHaveClass(/selected/)
    await expect(disc).toHaveCSS('fill', white)
    await page.keyboard.press('Escape')
    await bare(f, name)
    await expect(disc).toHaveCSS('fill', plain.at(-1)!)
  }
  expect(new Set([white, ...plain]).size, 'and you can always tell a list, a column and a task apart').toBe(4)
})

for (const [width, height] of [[1440, 900], [1100, 760]] as const) {
  test(`the wheel never changes size, whatever happens to the note, at ${width} × ${height}`, async ({ fold: f }) => {
    const { page } = f
    await f.resize(width, height)
    await page.waitForTimeout(350)
    /** Everything about its size on every frame, and where its middle is. */
    const film = async (act: () => Promise<unknown>) => {
      await page.evaluate(() => {
        const seen: { size: string; x: number; room: number }[] = []
        const started = performance.now()
        const look = () => {
          const view = document.querySelector('.radial')!.getBoundingClientRect()
          const ring = document.querySelector('.wheel .ring')!
          const hub = document.querySelector('.hub .disc')!
          const tool = getComputedStyle(document.querySelector('.arc-tools')!)
          const box = hub.getBoundingClientRect()
          seen.push({
            size: [ring.getAttribute('r'), hub.getAttribute('r'), tool.getPropertyValue('--reach'), document.querySelector('.slice[aria-label^="Hall,"] text')!.getAttribute('font-size')].join(),
            x: box.x + box.width / 2, room: view.width,
          })
          if (performance.now() - started < 700) requestAnimationFrame(look)
          else (window as unknown as { film: unknown }).film = seen
        }
        look()
      })
      await act()
      return page.waitForFunction(() => {
        const w = window as unknown as { film?: { size: string; x: number; room: number }[] }
        const film = w.film
        delete w.film
        return film
      }).then((h) => h.jsonValue())
    }
    const at = await on(f, 'Values')
    const films = [
      await film(() => page.mouse.click(at.x, at.y)),
      await film(() => page.getByRole('button', { name: 'Close' }).click()),
      await film(() => page.mouse.click(at.x, at.y)),
      await film(() => page.getByRole('button', { name: 'Expand' }).click()),
      await film(() => page.keyboard.press('Escape')),
      await film(() => page.keyboard.press('Escape')),
    ]
    const all = films.flatMap((film) => film!)
    expect([...new Set(all.map((s) => s.size))], 'one size on every frame').toHaveLength(1)
    // It only moves over, once per change, and is always in the middle of what you can see.
    for (const film of films) {
      expect(film!.length).toBeGreaterThan(20)
      const steps = film!.slice(1).map((s, i) => s.x - film![i].x)
      expect(steps.every((d) => d <= 0.1) || steps.every((d) => d >= -0.1), 'never back and forth').toBe(true)
    }
    const [open] = [films[0]!.at(-1)!]
    expect(open.room).toBeLessThan(films[1]!.at(-1)!.room - 300)
    await bare(f)
    expect((await f.box(page.locator('.wheel .ring').first())).width, 'and it uses the room beside the note').toBeGreaterThan(open.room * 0.8)
  })
}

test('finishing or deleting the open task leaves nothing open, and the wheel stays where it is', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Lab', 2)
  await press(f, 'Gearboxes')
  await page.getByRole('checkbox', { name: 'Complete Gearboxes' }).click()
  await expect(slice(f, 'Gearboxes')).toHaveCount(0)
  await bare(f, 'finished')
  await expect(middle(f)).toHaveText('Lab')
  await press(f, 'Robot build')
  await page.getByRole('button', { name: 'Delete task' }).click()
  await expect(slice(f, 'Robot build')).toHaveCount(0)
  await bare(f, 'deleted')
  await expect(middle(f)).toHaveText('Lab')
  // With the key and the button on the arc too.
  await press(f, 'Sundial')
  await page.keyboard.press('Backspace')
  await expect(slice(f, 'Sundial')).toHaveCount(0)
  await bare(f, 'deleted with the key')
  await press(f, 'Orbit')
  await tools(f).nth(2).click()
  await expect(slice(f, 'Orbit')).toHaveCount(0)
  await bare(f, 'deleted with the button')

  // The middle itself makes room for what was around it, and undo puts it back.
  await page.waitForTimeout(400)
  await press(f, 'DIY', 2)
  await expect(middle(f)).toHaveText('DIY')
  await page.getByRole('checkbox', { name: 'Complete DIY' }).click()
  await expect(middle(f)).toHaveText('Lab')
  await bare(f, 'the middle is finished')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(slice(f, 'DIY').or(page.locator('.hub[aria-label^="DIY,"]'))).toBeVisible()
  await bare(f, 'undone')
})

test('in a small window the wheel takes the room there is', async ({ fold: f }) => {
  const { page } = f
  await f.resize(860, 580)
  await page.waitForTimeout(400)
  await bare(f)
  await expect(page.locator('.slice[data-ring="0"] text tspan:first-child')).toHaveText(['Hall', 'Lab', 'Art', 'Video'])
  const view = await f.box(page.locator('.radial'))
  expect((await f.box(page.locator('.wheel .ring').first())).height).toBeGreaterThan(view.height * 0.8)
  const { x, y } = await hub(f)
  await page.mouse.click(x, y)
  await expect(page.getByRole('complementary', { name: 'List' })).toBeVisible()
  // Nothing covers the map in the corner, with or without the panel.
  for (const open of [true, false]) {
    if (!open) await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    const map = await f.box(page.locator('.map'))
    const wheel = await f.box(page.locator('.wheel .ring').first())
    expect(Math.hypot(map.cx - wheel.cx, map.cy - wheel.cy)).toBeGreaterThan((map.width + wheel.width) / 2)
    for (const tool of await page.locator('.arc-button').all()) {
      const b = await f.box(tool)
      expect(Math.hypot(map.cx - b.cx, map.cy - b.cy)).toBeGreaterThan(map.width / 2 + b.width / 2 - 4)
    }
  }
})

test('the wheel never jumps to another size: not with the sidebar, and not with the window', async ({ fold: f }) => {
  const { page } = f
  const ring = page.locator('.wheel .ring').first()
  const size = async () => Number(await ring.getAttribute('r'))
  // Here there is little room beside a note. Without the sidebar there is enough.
  await f.resize(1000, 760)
  await page.waitForTimeout(400)
  for (let i = 0; i < 2; i++) {
    const film = page.evaluate(() => new Promise<number[]>((done) => {
      const seen: number[] = []
      const began = performance.now()
      requestAnimationFrame(function look() {
        seen.push(Number(document.querySelector('.wheel .ring')!.getAttribute('r')))
        if (performance.now() - began < 600) requestAnimationFrame(look)
        else done(seen)
      })
    }))
    await page.keyboard.press('ControlOrMeta+\\')
    const seen = await film
    const steps = seen.slice(1).map((r, i) => r - seen[i])
    expect(Math.abs(seen[0] - seen.at(-1)!)).toBeGreaterThan(20)
    expect(steps.every((d) => d <= 0.01) || steps.every((d) => d >= -0.01), 'straight from one to the other').toBe(true)
  }
  let last = await size()
  for (let width = 1010; width <= 1130; width += 10) {
    await f.resize(width, 760)
    await page.waitForTimeout(80)
    expect(Math.abs((await size()) - last), `${width} wide`).toBeLessThan(45)
    last = await size()
  }
})

test('the wheel keeps its shades while it fades away', async ({ fold: f }) => {
  const bare = await f.page.evaluate(async () => {
    const radial = document.querySelector('.radial')!
    ;[...document.querySelectorAll<HTMLElement>('.topbar button')].find((b) => b.textContent === 'Kanban')!.click()
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const painted = [...radial.querySelectorAll('.slice path[fill^="url("]')]
    return { still: radial.isConnected, painted: painted.length, bare: painted.filter((p) => !radial.querySelector(p.getAttribute('fill')!.slice(4, -1))).length }
  })
  expect(bare.still, 'it is still on its way out').toBe(true)
  expect(bare.painted).toBeGreaterThan(20)
  expect(bare.bare).toBe(0)
})

test('the receiving column has completed history without a progress percentage', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Video')
  const panel = page.getByRole('complementary', { name: 'Column' })
  const finished = panel.getByRole('button', { name: /completed$/ })
  await expect(finished).toHaveCount(0)
  await panel.getByRole('checkbox', { name: 'Complete Trailer' }).click()
  await expect(panel.locator('.progress')).toHaveCount(0)
  await expect(finished).toHaveText('1 completed')
  await expect(panel.locator('.sub.done')).toHaveCount(0)
  await finished.click()
  const done = panel.locator('.sub.done')
  await expect(done).toHaveText(['Trailer'])
  await expect(done.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true')
  // Taking the check away brings it back.
  await done.getByRole('checkbox').click()
  await expect(finished).toHaveCount(0)
  await expect(panel.locator('.progress')).toHaveCount(0)
  await expect(slice(f, 'Trailer')).toBeVisible()

  // The count remembers older work separately.
  await panel.getByRole('checkbox', { name: 'Complete Trailer' }).click()
  await finished.click()
  await done.locator('.name').click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Trailer')
  await page.getByRole('button', { name: 'Delete task' }).click()
  await press(f, 'Video')
  await expect(panel.locator('.progress')).toHaveCount(0)
  await expect(finished).toHaveText('1 completed')
  await expect(finished).toBeDisabled()
})

test('the middle keeps its own name; what you hover shows in a tip beside the pointer, with what it is', async ({ fold: f }) => {
  const { page } = f
  const tip = page.locator('.radial > .tip')
  const project = await page.locator('.hub').textContent()
  expect(project).toMatch(/^Science ?Festival\d+%$/)
  const at = await f.box(slice(f, 'Trailer').locator('text'))
  await page.mouse.move(at.cx, at.cy)
  await expect(tip).toHaveClass(/on/)
  await expect(tip).toHaveText('TrailerTask')
  await expect(page.locator('.hub')).toHaveText(project!)
  expect((await f.box(tip)).bottom, 'never under the pointer').toBeLessThan(at.cy)
  const next = await f.box(slice(f, 'Video').locator('text'))
  await page.mouse.move(next.cx, next.cy)
  await expect(tip).toHaveText('VideoColumn')
  const hall = await f.box(slice(f, 'Hall').locator('text'))
  await page.mouse.move(hall.cx, hall.cy)
  await expect(tip).toHaveText(/^HallColumn\s·\s\d+%$/)
  await expect(page.locator('.hub')).toHaveText(project!)
  const last = await f.box(slice(f, 'Opening speech').locator('text'))
  await page.mouse.move(last.cx, last.cy)
  await expect(tip).toHaveText('Opening speechSubtask')
  await page.mouse.down()
  await expect(tip).not.toHaveClass(/on/)
  await page.mouse.up()
  await expect(page.locator('.hub'), 'not even for what is selected').toHaveText(project!)
})

test('Delete never takes the project or the branch you zoomed into, and takes one slice per press', async ({ fold: f }) => {
  const { page } = f
  const left = async () => {
    const d = await f.data()
    return [d.lists, d.sections, d.tasks].map((all) => all.filter((x) => !x.deletedAt).length)
  }
  const before = await left()
  // With nothing selected there is nothing to delete, or to finish.
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Delete')
  await press(f, 'Lab', 2)
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Delete')
  await press(f, 'DIY', 2)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await page.waitForTimeout(400)
  expect(await left()).toEqual(before)
  expect((await f.task('DIY')).doneAt).toBe(null)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await press(f, 'Lab', 2)
  await expect(middle(f)).toHaveText('Lab')
  const inner = page.locator('.slice[data-ring="0"][data-slice]')
  const count = await inner.count()
  await page.keyboard.press('ArrowDown')
  for (let i = 0; i < 4; i++) await page.keyboard.down('Backspace')
  await page.keyboard.up('Backspace')
  await page.waitForTimeout(500)
  await expect(inner).toHaveCount(count - 1)
})

test('the arc buttons grow in place, so the pointer never falls off', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Values')
  await page.waitForTimeout(400)
  for (let i = 0; i < 3; i++) {
    const at = await f.box(tools(f).nth(i))
    // Every edge of the round button, not only its middle.
    for (const turn of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const angle = (turn * Math.PI) / 4
      const x = at.cx + Math.sin(angle) * 19
      const y = at.cy - Math.cos(angle) * 19
      await page.mouse.move(at.cx, at.cy - 120)
      await page.mouse.move(x, y)
      const seen = await page.evaluate(async ({ x, y, i }) => {
        const button = document.querySelectorAll('.arc-tools > button')[i]
        const frames: { on: boolean; cx: number; cy: number }[] = []
        const start = performance.now()
        while (performance.now() - start < 220) {
          await new Promise(requestAnimationFrame)
          const b = button.getBoundingClientRect()
          frames.push({
            on: button.contains(document.elementFromPoint(x, y)) && button.matches(':hover'),
            cx: b.left + b.width / 2,
            cy: b.top + b.height / 2,
          })
        }
        return frames
      }, { x, y, i })
      expect(seen.every((s) => s.on), `button ${i}, side ${turn}`).toBe(true)
      for (const s of seen) expect(Math.hypot(s.cx - at.cx, s.cy - at.cy)).toBeLessThan(0.6)
    }
  }
})

test('add beside, add inside, delete, then the levels, evenly along the arc outside the wheel', async ({ fold: f }) => {
  await press(f, 'Values')
  expect(await f.page.locator('.arc-tools button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))).toEqual([
    'Add task beside', 'Add subtask inside', 'Delete', 'One level up', 'One level down',
  ])
  const wheel = await f.box(f.page.locator('.wheel .ring').first())
  const places = f.page.locator('.arc-button')
  await expect(places).toHaveCount(4)
  let before: { cx: number; cy: number } | undefined
  for (let i = 0; i < 4; i++) {
    const b = await f.box(places.nth(i))
    expect(Math.hypot(b.cx - wheel.cx, b.cy - wheel.cy)).toBeGreaterThan(wheel.width / 2 + 10)
    expect(b.cx).toBeGreaterThan(wheel.cx)
    expect(b.cy).toBeLessThan(wheel.cy)
    if (before) {
      const apart = Math.hypot(b.cx - before.cx, b.cy - before.cy)
      expect(apart).toBeGreaterThan(50)
      expect(apart).toBeLessThan(66)
    }
    before = b
  }
  await expect(f.page.getByRole('textbox', { name: 'Title' })).toHaveValue('Values')
  await expect(f.page.locator('.panel .bar input')).toHaveCSS('background-size', '45% 4px, 100% 4px')
})

/** Six levels: Left has Alpha in it, that has Beta, and so on. Alpha is beside Aside. Loose and Other are in Right. */
async function deepList(run: (f: Fold) => Promise<void>) {
  const data = blank()
  const list = createList(data, 'Deep', ['Left', 'Right'])
  const [left, right] = data.sections.filter((s) => s.listId === list.id)
  let parent: string | null = null
  for (const title of ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']) {
    const task = createTask(left.id, title, parent)
    data.tasks.push(task)
    parent = task.id
  }
  data.tasks.push(createTask(left.id, 'Aside'), createTask(right.id, 'Loose'), createTask(right.id, 'Other'))
  const home = temporaryHome()
  seed(home, data)
  const f = await Fold.open(home)
  try {
    await f.side('Deep').click()
    await f.view('Radial')
    await f.page.waitForTimeout(300)
    await still(f)
    await run(f)
  } finally {
    await f.app.close()
    rmSync(home, { recursive: true, force: true })
  }
  expect(f.problems).toEqual([])
}
/** Everything on the wheel, by the ring it is on. */
const wheel = (f: Fold) => f.page.locator('.slice[data-slice]').evaluateAll((all) => {
  const rings: Record<string, string[]> = {}
  for (const el of all) (rings[el.getAttribute('data-ring')!] ??= []).push(el.getAttribute('aria-label')!.replace(/, .*/, ''))
  for (const ring of Object.values(rings)) ring.sort()
  return rings
})
const deepWheels = [
  { 0: ['Left', 'Right', 'Unsorted'], 1: ['Alpha', 'Aside', 'Loose', 'Other'], 2: ['Beta'], 3: ['Gamma'] },
  { '-1': ['Left', 'Right', 'Unsorted'], 0: ['Alpha', 'Aside', 'Loose', 'Other'], 1: ['Beta'], 2: ['Gamma'], 3: ['Delta'] },
  { '-1': ['Alpha', 'Aside', 'Loose', 'Other'], 0: ['Beta'], 1: ['Gamma'], 2: ['Delta'], 3: ['Epsilon'] },
  { '-1': ['Beta'], 0: ['Gamma'], 1: ['Delta'], 2: ['Epsilon'] },
]

test('the arrows move the wheel through the levels, always with three rings', () => deepList(async (f) => {
  const { page } = f
  const sizes = () => page.evaluate(() => ({
    middle: document.querySelector('.hub .disc')!.getAttribute('r'),
    all: Math.max(...[...document.querySelectorAll('.wheel .ring')].map((el) => +el.getAttribute('r')!)),
  }))
  const before = await sizes()
  expect(await wheel(f)).toEqual(deepWheels[0])
  await expect(level(f, 'up')).toBeDisabled()
  for (const at of [1, 2, 3]) {
    await level(f, 'down').click()
    await page.waitForTimeout(400)
    expect(await wheel(f)).toEqual(deepWheels[at])
    expect(await sizes(), 'the wheel and its middle stay as large as they were').toEqual(before)
    // A thin ring only says that there is something. The full ones have names.
    const named = await page.locator('.slice[data-slice]:has(text)').evaluateAll((all) => all.map((el) => Number(el.getAttribute('data-ring'))))
    expect(new Set(named), String(at)).toEqual(new Set([0, 1, 2]))
  }
  await expect(level(f, 'down'), 'that is the last level there is').toBeDisabled()
  await bare(f, 'moving through the levels opens nothing')
  for (const at of [2, 1, 0]) {
    await level(f, 'up').click()
    await page.waitForTimeout(400)
    expect(await wheel(f)).toEqual(deepWheels[at])
  }

  // The keys do the same: − goes down, + goes up. A double-click on the middle, or Escape, goes back to where it started.
  for (const [key, at] of [['+', 0], ['-', 1], ['-', 2], ['+', 1], ['-', 2], ['-', 3], ['-', 3], ['=', 2], ['Escape', 0], ['-', 1]] as const) {
    await page.keyboard.press(key)
    await page.waitForTimeout(350)
    expect(await wheel(f), key).toEqual(deepWheels[at])
  }
  const { x, y } = await hub(f)
  await page.mouse.dblclick(x, y)
  await page.waitForTimeout(450)
  expect(await wheel(f)).toEqual(deepWheels[0])
  await bare(f)
}))

test('everything only slides in or out, and never turns', () => deepList(async (f) => {
  // Between which angles each one is, on every frame of going down and back up.
  const angles = await f.page.evaluate(async () => {
    const seen: Record<string, number[]> = {}
    const look = () => {
      for (const el of document.querySelectorAll('.slice[data-slice]')) {
        const path = el.querySelector('path')!
        const [, x0, y0, , x1, y1] = path.getAttribute('d')!.match(/^M(\S+) (\S+)A(\S+) \S+ 0 \d \d (\S+) (\S+)L/)!.map(Number)
        // How far its middle is around the circle.
        const [a, b] = [Math.atan2(x0, -y0), Math.atan2(x1, -y1)].map((n) => (n + Math.PI * 2) % (Math.PI * 2))
        ;(seen[el.getAttribute('aria-label')!] ??= []).push((a + (b < a ? b + Math.PI * 2 : b)) / 2)
      }
    }
    for (const way of ['down', 'down', 'up', 'up']) {
      document.querySelector<HTMLElement>(`[aria-label="One level ${way}"]`)!.click()
      const started = performance.now()
      while (performance.now() - started < 360) {
        await new Promise(requestAnimationFrame)
        look()
      }
    }
    return seen
  })
  expect(Object.keys(angles)).toHaveLength(11)
  for (const [name, all] of Object.entries(angles)) {
    expect(all.length, name).toBeGreaterThan(10)
    expect(Math.max(...all) - Math.min(...all), name).toBeLessThan(0.005)
  }
}))

test('a slice on a thin ring opens like any other, and gets a full ring', () => deepList(async (f) => {
  const { page } = f
  const title = page.getByRole('textbox', { name: 'Title' })
  await hub(f).then(({ x, y }) => page.mouse.move(x, y + 20))
  const click = async (name: string, level: number) => {
    await still(f)
    const { x, y } = await on(f, name)
    await page.mouse.click(x, y)
    await expect(title).toHaveValue(name)
    await expect(slice(f, name)).toHaveClass(/selected/)
    // A newly visible outer slice joins the wheel while the panel is still opening.
    await expect.poll(() => wheel(f)).toEqual(deepWheels[level])
  }
  await click('Gamma', 1)
  // Here it has one already, so nothing moves.
  await click('Alpha', 1)
  await click('Left', 0)

  // However far you go from it, what is open stays on the wheel, on the thin ring that is closest to it.
  const all = async (way: 'up' | 'down') => {
    for (let i = 0; i < 3; i++) await level(f, way).click()
    await page.waitForTimeout(400)
  }
  /** Also when something else is there already: then it lies on top of that. */
  const kept = async (name: string, ring: number, other = name) => {
    await onRing(f, name, ring)
    await onRing(f, other, ring)
    await expect(slice(f, name)).toHaveClass(/selected/)
    await expect(title).toHaveValue(name)
    const seen = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.slice')?.getAttribute('aria-label'), await on(f, other))
    expect(seen).toContain(name)
  }
  await all('down')
  await kept('Left', -1, 'Beta')
  await all('up')
  await click('Other', 0)
  await all('down')
  await kept('Other', -1)
  await click('Epsilon', 3)
  await all('up')
  await kept('Epsilon', 3, 'Gamma')
  await expect.poll(() => wheel(f)).toEqual({ ...deepWheels[0], 3: ['Epsilon', 'Gamma'] })
}))

test('the levels button never moves under the pointer, and each half faces its own way', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Values')
  const wheel = await hub(f)
  for (const [which, way] of [['down', -1], ['up', 1]] as const) {
    if (which === 'up') await level(f, 'down').click()
    await page.waitForTimeout(400)
    const disc = await f.box(page.locator('.arc-button.levels'))
    const out = Math.hypot(disc.cx - wheel.x, disc.cy - wheel.y)
    // Twelve pixels toward the wheel, or away from it.
    const x = disc.cx + ((disc.cx - wheel.x) / out) * 12 * way
    const y = disc.cy + ((disc.cy - wheel.y) / out) * 12 * way
    await page.mouse.move(x, y)
    await page.waitForTimeout(260)
    const now = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label'), { x, y })
    expect(now).toBe('One level ' + which)
    const tip = page.locator('.levels .tip').filter({ hasText: which })
    await expect(tip).toHaveCSS('opacity', '1')
    await expect(tip).toHaveText(which === 'up' ? 'One level up +' : 'One level down −')
    const after = await f.box(page.locator('.arc-button.levels'))
    expect(Math.hypot(after.cx - disc.cx, after.cy - disc.cy)).toBeLessThan(0.6)
  }
})

test('the buttons stay reachable in the smallest window', async ({ fold: f }) => {
  await f.resize(860, 580)
  await f.page.waitForTimeout(300)
  const at = await f.box(slice(f, 'Art').locator('path'))
  await f.page.mouse.click(at.x + at.width * 0.4, at.y + at.height * 0.6)
  await expect(tools(f)).toHaveCount(3)
  await f.page.waitForTimeout(700)
  const view = await f.box(f.page.locator('.radial'))
  const discs = await f.page.locator('.arc-button').evaluateAll((all) => all.map((el) => {
    const b = el.getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 - 4 }
  }))
  expect(discs).toHaveLength(4)
  discs.forEach((a, i) => {
    expect(a.x + a.r).toBeLessThanOrEqual(view.right)
    expect(a.y - a.r).toBeGreaterThanOrEqual(view.y)
    for (const b of discs.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), 'they never overlap').toBeGreaterThan(a.r + b.r)
  })
  // And what they say can be read.
  for (const i of [0, 1, 2]) {
    await tools(f).nth(i).hover()
    const words = await f.box(tools(f).nth(i).locator('.tip'))
    expect(words.x).toBeGreaterThanOrEqual(view.x)
    expect(words.y).toBeGreaterThanOrEqual(view.y)
    expect(words.right).toBeLessThanOrEqual(view.right)
  }
  await tools(f).nth(2).click()
  await expect(slice(f, 'Art')).toHaveCount(0)
})

test('first button adds beside, second adds inside, third deletes', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Composition')
  await tools(f).nth(0).click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused()
  await page.keyboard.type('Rhythm')
  await page.keyboard.press('Enter')
  const art = await f.order('Art')
  expect(art.indexOf('Rhythm')).toBe(art.indexOf('Composition') + 1)
  await expect(slice(f, 'Rhythm')).toHaveClass(/selected/)
  await expect(slice(f, 'Rhythm')).toHaveAttribute('data-ring', '1')

  await page.waitForTimeout(500)
  await tools(f).nth(1).click()
  await page.keyboard.type('Repetition')
  await page.keyboard.press('Enter')
  expect(await f.order('Rhythm')).toEqual(['Repetition'])
  await expect(slice(f, 'Repetition')).toHaveAttribute('data-ring', '2')

  await page.waitForTimeout(500)
  await tools(f).nth(2).click()
  await expect(slice(f, 'Repetition')).toHaveCount(0)
  await bare(f, 'nothing takes its place')
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await f.order('Rhythm')).toEqual(['Repetition'])
  expect((await f.data()).tasks.filter((t) => t.title.startsWith('Untitled')), 'Enter only ever named them').toEqual([])
})

test('columns and the middle work the same way', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Art')
  await expect(tools(f)).toHaveCount(3)
  await tools(f).nth(0).click()
  await page.keyboard.type('Music')
  await page.keyboard.press('Enter')
  const d = await f.data()
  expect(d.sections.filter((s) => s.listId !== 'inbox').map((s) => s.title)).toEqual(['Hall', 'Lab', 'Art', 'Music', 'Video'])
  await page.waitForTimeout(500)
  await tools(f).nth(1).click()
  await page.keyboard.type('Piano')
  await page.keyboard.press('Enter')
  expect(await f.order('Music')).toEqual(['Piano'])
  // A new task goes on top of its column, like everywhere else.
  await page.waitForTimeout(500)
  await press(f, 'Music')
  await tools(f).nth(1).click()
  await page.keyboard.type('Guitar')
  await page.keyboard.press('Enter')
  expect(await f.order('Music')).toEqual(['Guitar', 'Piano'])
  await page.waitForTimeout(500)
  const at = await hub(f)
  await page.mouse.click(at.x, at.y)
  await expect(tools(f)).toHaveCount(1)
  await expect(tools(f)).toHaveAttribute('aria-label', 'Add column')
})

test('every button says what it makes, the keys make the same, and that is what it is called', async ({ fold: f }) => {
  const { page } = f
  const title = page.getByRole('textbox', { name: 'Title' })
  const crumbs = page.locator('.sheet:not([inert]) .crumbs')
  const says = () => tools(f).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  const { x, y } = await hub(f)
  await page.mouse.click(x, y)
  await expect(title).toHaveValue('Science Festival')
  await expect(crumbs).toHaveText('List')
  expect(await says()).toEqual(['Add column'])
  const column = ['Add column beside', 'Add task inside', 'Delete']
  const task = ['Add task beside', 'Add subtask inside', 'Delete']
  const subtask = ['Add subtask beside', 'Add subtask inside', 'Delete']
  for (const [how, name, then] of [
    ['Add column', 'Untitled column', column],
    ['Enter', 'Untitled column', column],
    ['Add column beside', 'Untitled column', column],
    ['Tab', 'Untitled task', task],
    ['Enter', 'Untitled task', task],
    ['Add task beside', 'Untitled task', task],
    ['Add subtask inside', 'Untitled subtask', subtask],
    ['Enter', 'Untitled subtask', subtask],
    ['Add subtask beside', 'Untitled subtask', subtask],
    ['Tab', 'Untitled subtask', subtask],
  ] as const) {
    await page.waitForTimeout(500)
    if (how === 'Enter' || how === 'Tab') await page.keyboard.press(how)
    else await page.getByRole('button', { name: how, exact: true }).click()
    await expect(title, how).toBeFocused()
    await expect(title, how).toHaveValue(name)
    expect(await says(), how).toEqual(then)
    if (then === column) await expect(crumbs).toHaveText('Column in Science Festival')
    // It keeps that name, and the keys belong to the wheel again.
    await page.keyboard.press('Enter')
  }
  // Columns only ever in the list, tasks in a column, and subtasks in a task.
  const { lists, sections, tasks } = await f.data()
  const inside = (parent: string): unknown[] =>
    tasks.filter((t) => (t.parentId ?? t.sectionId) === parent).map((t) => [t.title, ...inside(t.id)])
  const list = lists.find((l) => l.title === 'Science Festival')!
  expect(sections.filter((s) => s.listId === list.id).slice(4).map((s) => [s.title, ...inside(s.id)])).toEqual([
    ['Untitled column'],
    ['Untitled column'],
    ['Untitled column', ['Untitled task'], ['Untitled task'], ['Untitled task', ['Untitled subtask'], ['Untitled subtask'], ['Untitled subtask', ['Untitled subtask']]]],
  ])
})

test('a new list starts from its middle', async ({ empty: f }) => {
  const { page } = f
  await page.getByRole('button', { name: 'New list' }).click()
  await page.keyboard.type('Studio')
  await page.keyboard.press('Enter')
  await f.view('Radial')
  await tools(f).click()
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  await expect(slice(f, 'Ideas')).toHaveClass(/selected/)
  await page.waitForTimeout(500)
  await tools(f).nth(1).click()
  await page.keyboard.type('First one')
  await page.keyboard.press('Enter')
  expect(await f.order('Ideas')).toEqual(['First one'])
})

test('the only color on the wheel is the rim of a task with a priority, the same as its checkbox', async ({ fold: f }) => {
  const { page } = f
  const rims = () => page.locator('.slice[data-slice]:has(.rim)').evaluateAll((all) => all.map((el) => [
    el.getAttribute('aria-label')!.replace(/, .*/, ''), getComputedStyle(el.querySelector('stop.rim')!).stopColor,
  ]))
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await press(f, 'Values')
    await page.waitForTimeout(250)
    const [low, medium, high] = await page.evaluate(() => [1, 2, 3].map((p) => {
      const check = document.body.appendChild(document.createElement('button'))
      check.className = 'check p' + p
      const color = getComputedStyle(check).borderTopColor
      check.remove()
      return color
    }))
    const always = [['Prototype a paper bridge for the demo day', medium], ['Values', low]]
    // On a thin ring there is no color. It comes with the full one.
    await onRing(f, 'Linear Algebra', 3)
    expect((await rims()).sort()).toEqual(always)
    await level(f, 'down').click()
    await page.waitForTimeout(400)
    await onRing(f, 'Linear Algebra', 2)
    expect((await rims()).sort()).toEqual([['Linear Algebra', high], ...always])
    const loud = await f.page.locator('.radial').evaluate((root) => {
      const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const spread = (color: string) => {
        // Measured at full strength: a faint gray rounds to almost anything.
        paint.fillStyle = color.replace(/\s*\/\s*[\d.]+\)$/, ')').replace(/^rgba\((.*),\s*[\d.]+\)$/, 'rgb($1)')
        paint.fillRect(0, 0, 1, 1)
        const [r, g, b] = paint.getImageData(0, 0, 1, 1).data
        return Math.max(r, g, b) - Math.min(r, g, b)
      }
      return [...root.querySelectorAll('*:not(.rim)')].flatMap((el) => {
        const s = getComputedStyle(el)
        return [s.fill, s.stopColor, s.stroke, s.color, s.backgroundColor].filter((c) => c.startsWith('rgb') || c.startsWith('color')).filter((c) => spread(c) > 14)
      })
    })
    expect(loud).toEqual([])
    if (theme === 'dark') await level(f, 'up').click()
  }

  // It comes and goes with the priority, and the middle has one too.
  await page.getByRole('button', { name: 'Low' }).click()
  await page.getByRole('dialog').getByText('High').click()
  await expect.poll(async () => (await rims()).find(([name]) => name === 'Values')?.[1]).toBe((await rims()).find(([name]) => name === 'Linear Algebra')![1])
  await page.waitForTimeout(400)
  await press(f, 'Values', 2)
  await expect(page.locator('.hub .rim')).toHaveCount(1)
  await page.getByRole('button', { name: 'High' }).click()
  await page.getByRole('dialog').getByText('None').click()
  await expect(page.locator('.hub .rim')).toHaveCount(0)
})

test('the list and its columns have the colors the other way around, so they never look like tasks', async ({ fold: f }) => {
  const { page } = f
  /** Of everything with a name on it: what it is, its color, and how much lighter that is than its name. */
  const looks = () => page.locator('.radial [data-slice]:has(text)').evaluateAll((all) => {
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const light = (color: string) => {
      paint.fillStyle = color
      paint.fillRect(0, 0, 1, 1)
      return paint.getImageData(0, 0, 1, 1).data[1]
    }
    return all.map((el) => {
      const color = el.matches('.hub') ? getComputedStyle(el.querySelector('.disc')!).fill : getComputedStyle(el.querySelector('stop.rest')!).stopColor
      return { kind: el.getAttribute('data-kind')!, unsorted: el.hasAttribute('data-unsorted'), color, over: light(color) - light(getComputedStyle(el.querySelector('text')!).fill), rim: !!el.querySelector('.rim') && el.classList.contains('p0') }
    })
  })
  const colors = async (kind: string, unsorted = false) => new Set((await looks()).filter((look) => look.kind === kind && look.unsorted === unsorted).map((look) => look.color))
  const right = async (theme: string) => {
    for (const { kind, over, rim } of await looks()) {
      expect(rim, 'the only rims are those of priorities').toBe(false)
      expect(theme === 'dark' ? over : -over, `${kind}, ${theme}`)[kind === 'task' ? 'toBeLessThan' : 'toBeGreaterThan'](kind === 'task' ? -90 : 90)
    }
  }
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(250)
    await right(theme)
    const [list, column] = [[...await colors('list')], [...await colors('column')]]
    expect([list.length, column.length]).toEqual([1, 1])
    const receiving = [...await colors('column', true)]
    expect(receiving).toHaveLength(1)
    expect(receiving).not.toEqual(column)
    expect(list, 'and not the same gray for both').not.toEqual(column)

    // In the middle a column keeps its color, and its tasks are the first ring now.
    await press(f, 'Hall', 2)
    await page.keyboard.press('Escape')
    await page.mouse.move(700, 880)
    await page.waitForTimeout(500)
    await expect(page.locator('.hub[data-kind="column"]')).toHaveCount(1)
    await expect(page.locator('.slice[data-kind="column"]')).toHaveCount(0)
    await right(theme)
    expect([...await colors('column')]).toEqual(column)

    await press(f, 'Welcome ceremony', 2)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)
    await expect(page.locator('.hub[data-kind="task"]')).toHaveCount(1)
    await right(theme)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(450)
  }
})

test('slices glide to their new size instead of jumping', async ({ fold: f }) => {
  await press(f, 'Colors')
  // Step each animation frame even if the desktop throttles hidden windows.
  const { clock } = f.page
  const now = Date.now()
  await clock.install({ time: now })
  await clock.pauseAt(now + 1000)
  const path = slice(f, 'Values').locator('path')
  const initial = await path.getAttribute('d')
  await tools(f).first().click()
  const shapes = new Set<string | null>()
  for (let i = 0; i < 20; i++) {
    await clock.runFor(16)
    shapes.add(await path.getAttribute('d'))
  }
  expect(shapes.size).toBeGreaterThan(8)
  const final = await path.getAttribute('d')
  expect(final).not.toEqual(initial)
  await clock.runFor(200)
  expect(await path.getAttribute('d')).toEqual(final)
})

test('double-click puts anything in the middle, with what is in it around it', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Lab', 2)
  await expect(middle(f)).toHaveText('Lab')
  await expect(page.locator('.hub')).toHaveClass(/selected/)
  await expect(slice(f, 'Hall')).toHaveCount(0)
  await expect(slice(f, 'DIY')).toHaveAttribute('data-ring', '0')
  await press(f, 'DIY', 2)
  await expect(middle(f)).toHaveText('DIY')

  // Also a task with nothing in it yet. The first subtask becomes its ring.
  await press(f, 'Calculus', 2)
  await expect(middle(f)).toHaveText('Calculus')
  await expect(page.locator('.slice[data-slice]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add subtask inside' }).click()
  await page.keyboard.type('Integrals')
  await page.keyboard.press('Enter')
  await expect(slice(f, 'Integrals')).toHaveClass(/selected/)
  expect(await f.order('Calculus')).toEqual(['Integrals'])

  // A double-click on the middle goes straight back to everything, from any depth. There it does nothing more.
  for (let i = 0; i < 2; i++) {
    await still(f)
    const at = await hub(f)
    await page.mouse.dblclick(at.x, at.y)
    await expect(page.locator('.hub')).toHaveAttribute('aria-label', /^Science Festival,/)
    await page.waitForTimeout(450)
  }
})

test('from the middle back to everything, and the panel never shows on the way', async ({ fold: f }) => {
  const { page } = f
  const deep = async () => {
    await press(f, 'Lab', 2)
    await press(f, 'DIY', 2)
    await expect(middle(f)).toHaveText('DIY')
  }
  const home = () => expect(page.locator('.hub')).toHaveAttribute('aria-label', /^Science Festival,/)
  await deep()
  await page.keyboard.press('Escape')
  await bare(f, 'Escape closes the panel first')
  await expect(middle(f)).toHaveText('DIY')
  await still(f)
  await page.evaluate(() => {
    const seen = window as unknown as { panels: number }
    seen.panels = 0
    new MutationObserver(() => { seen.panels += document.querySelectorAll('.panel').length }).observe(document.body, { childList: true, subtree: true })
  })
  const at = await hub(f)
  await page.mouse.dblclick(at.x, at.y, { delay: 20 })
  await home()
  await page.waitForTimeout(500)
  await bare(f, 'double-click')
  expect(await page.evaluate(() => (window as unknown as { panels: number }).panels)).toBe(0)

  // Going straight on to a button is no click on the middle anymore: what it adds stays open.
  await deep()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(450)
  await page.evaluate(() => {
    const middle = document.querySelector('.hub .disc')!
    middle.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 90, clientY: 90 }))
    document.querySelector<HTMLElement>('.arc-button[aria-label="Add subtask inside"]')!.click()
  })
  await page.waitForTimeout(400)
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Untitled subtask')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(450)
  await page.keyboard.press('Escape')
  await home()
  await page.waitForTimeout(450)

  // Escape does the same once nothing is open.
  await deep()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(450)
  await page.keyboard.press('Escape')
  await home()
  await bare(f, 'Escape')

  // What was open stays open. Also when the second click comes late, after the panel has changed.
  for (const pause of [60, 300]) {
    await deep()
    await press(f, 'Calculus')
    const at = await hub(f)
    await page.mouse.click(at.x, at.y)
    await page.waitForTimeout(pause)
    await page.mouse.click(at.x, at.y)
    await home()
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Calculus')
    await expect(selected(f)).toHaveAttribute('aria-label', /^Calculus,/)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(450)
  }
})

test('a small map shows which part is in the middle, and leads anywhere', async ({ fold: f }) => {
  const { page } = f
  const map = page.locator('.map')
  const id = async (title: string) => (await f.task(title)).id
  const lit = (kind: string) => map.locator('.' + kind).evaluateAll((all) => all.map((el) => (el as SVGElement).dataset.part))
  // It is always there, and never moves. What has a full ring on the wheel is light.
  const total = (await f.data()).tasks.length + 4
  const deep = ['Linear Algebra', 'Calculus', 'Probability & Stats']
  await expect(map.locator('path')).toHaveCount(total)
  expect(await lit('inside')).toHaveLength(total + 1 - deep.length)
  for (const title of deep) expect(await lit('inside'), title).not.toContain(await id(title))
  expect(await lit('current')).toEqual([])
  // One level down it is the other way around: those are light, and the columns are not.
  await level(f, 'down').click()
  expect(await lit('inside')).toHaveLength(total + 1 - 4)
  for (const title of deep) expect(await lit('inside'), title).toContain(await id(title))
  await level(f, 'up').click()
  await page.waitForTimeout(350)
  const place = await map.boundingBox()
  await press(f, 'DIY', 2)
  expect(await map.boundingBox()).toEqual(place)
  expect(await lit('current')).toEqual([await id('DIY')])
  const within = ['Math Review', 'Linear Algebra', 'Calculus', 'Probability & Stats']
  expect((await lit('inside')).sort()).toEqual((await Promise.all(within.map(id))).sort())
  // It follows what is selected.
  await press(f, 'Calculus')
  expect(await lit('current')).toEqual([await id('Calculus')])
  expect(await lit('inside')).toHaveLength(4)

  // A part around it comes to the middle, and what is open stays open.
  await map.locator(`path[data-part="${(await f.data()).sections.find((s) => s.title === 'Lab')!.id}"]`).click()
  await expect(middle(f)).toHaveText('Lab')
  await expect(slice(f, 'Calculus')).toHaveClass(/selected/)
  await page.waitForTimeout(450)
  // Another part doesn't have it, so it closes. Nothing else opens instead.
  await map.locator(`path[data-part="${await id('Robot build')}"]`).click()
  await expect(middle(f)).toHaveText('Robot build')
  await bare(f)
  await page.waitForTimeout(450)
  // Its own middle is the whole project.
  await map.locator('circle[data-part]').click()
  await expect(slice(f, 'Hall')).toHaveAttribute('data-ring', '0')
  await bare(f)
  expect(await map.boundingBox()).toEqual(place)
})

test('a new list has Unsorted and neither Radial delete nor Backspace can remove it', async ({ empty: f }) => {
  const { page } = f
  await page.getByRole('button', { name: 'New list' }).click()
  await page.keyboard.type('Studio')
  await page.keyboard.press('Enter')
  await f.view('Radial')
  await expect(middle(f)).toHaveText('Studio')
  await expect(page.locator('.map')).toBeVisible()
  await press(f, 'Unsorted')
  await expect(tools(f)).toHaveCount(2)
  await expect(page.locator('.arc-tools [aria-label="Delete"]')).toHaveCount(0)
  await page.keyboard.press('Backspace')
  await expect(slice(f, 'Unsorted')).toHaveCount(1)
  await f.view('Gantt')
  await expect(page.locator('.g-name.group h2')).toHaveText(['Unsorted'])
  await expect(page.getByRole('button', { name: 'Delete column Unsorted' })).toHaveCount(0)
  const saved = await f.data()
  expect(saved.sections.find((s) => s.id === saved.lists[1].defaultSectionId)?.deletedAt).toBeUndefined()
})

test('a double-click counts for what the first click hit, whatever has slid in under the pointer since', async ({ fold: f }) => {
  const { page } = f
  const before = (await f.data()).tasks
  for (const name of ['Math Review', 'Budget and supplies', 'Opening speech', 'Exhibition map']) {
    for (const pause of [110, 170, 240]) {
      await still(f)
      const at = await f.box(slice(f, name).locator('text'))
      await page.mouse.click(at.cx, at.cy)
      await page.waitForTimeout(pause)
      await page.mouse.down({ clickCount: 2 })
      await page.mouse.up({ clickCount: 2 })
      await expect(middle(f), `${name} after ${pause}`).toHaveText(new RegExp(name.replace(/ /g, '\\s*')))
      await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(name)
      // The note didn't get that click. The keys still go to the wheel.
      await expect(page.locator('.radial')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(page.locator('.panel')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(middle(f)).toHaveText(/Science\s*Festival/)
    }
  }
  expect((await f.data()).tasks).toEqual(before)
})

test('what is open is always on the wheel, wherever it was opened from', async ({ fold: f }) => {
  const { page } = f
  const title = page.getByRole('textbox', { name: 'Title' })
  const crumbs = page.locator('.crumbs')
  await press(f, 'Math Review', 2)
  await expect(middle(f)).toHaveText('Math Review')
  // Going up from the panel shows more again, but only as much as it takes.
  await crumbs.getByRole('button', { name: 'DIY' }).click()
  await expect(middle(f)).toHaveText('DIY')
  await expect(page.locator('.hub')).toHaveClass(/selected/)
  // Going down leaves the wheel alone.
  await page.locator('.sheet:not([inert]) .sub .name', { hasText: 'Math Review' }).click()
  await expect(slice(f, 'Math Review')).toHaveClass(/selected/)
  await expect(middle(f)).toHaveText('DIY')

  // Further down the wheel goes along, but never further than it takes.
  await page.locator('.sheet:not([inert]) .sub .name', { hasText: 'Calculus' }).click()
  await expect(title).toHaveValue('Calculus')
  await page.waitForTimeout(400)
  await onRing(f, 'Calculus', 1)
  for (const [name, above, ring] of [['Integrals', 'Math Review', 0], ['By parts', 'Math Review', -1], ['Twice', 'Calculus', -1]] as const) {
    await page.locator('.sheet:not([inert])').getByRole('textbox', { name: 'Add subtask' }).click()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
    await page.locator('.sheet:not([inert]) .sub .name', { hasText: name }).click()
    await expect(title).toHaveValue(name)
    await expect(slice(f, name)).toHaveClass(/selected/)
    await page.waitForTimeout(400)
    await onRing(f, name, 2)
    await onRing(f, above, ring)
    await expect(middle(f)).toHaveText('DIY')
  }
  // Enter in a field belongs to that field. The wheel doesn't add another one for it.
  expect((await f.data()).tasks.filter((t) => t.title.startsWith('Untitled'))).toEqual([])
})

test('the keyboard can do all of it', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Colors')
  await page.keyboard.press('ArrowRight')
  await expect(slice(f, 'Composition')).toHaveClass(/selected/)
  await page.keyboard.press('ArrowUp')
  await expect(slice(f, 'Art')).toHaveClass(/selected/)
  await page.keyboard.press('ArrowDown')
  await expect(slice(f, 'Perspective')).toHaveClass(/selected/)
  await page.keyboard.press('Enter')
  await page.keyboard.type('Vanishing points')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Two point')
  await page.keyboard.press('Enter')
  expect((await f.order('Art'))[1]).toBe('Vanishing points')
  expect(await f.order('Vanishing points')).toEqual(['Two point'])
  await page.keyboard.press('Backspace')
  expect(await f.order('Vanishing points')).toEqual([])
})

test('checking off a task removes its progress from the wheel', async ({ fold: f }) => {
  await press(f, 'Values')
  const before = Number((await slice(f, 'Art').getAttribute('aria-label'))!.match(/(\d+)%/)![1])
  await f.page.getByRole('checkbox', { name: 'Complete Values' }).click()
  await expect(slice(f, 'Values')).toHaveCount(0)
  const after = Number((await slice(f, 'Art').getAttribute('aria-label'))!.match(/(\d+)%/)![1])
  expect([before, after]).toEqual([15, 10])
})

test('every name on the wheel can be read, in both themes', async ({ fold: f }) => {
  const { page } = f
  for (const theme of ['Light', 'Dark']) {
    await f.view('Radial')
    await f.side('Settings').click()
    await page.getByRole('button', { name: theme, exact: true }).click()
    await page.keyboard.press('Escape')
    for (const picked of ['nothing', 'Science Festival', 'Art', 'Values']) {
      if (picked !== 'nothing') {
        const name = await f.box(page.locator(`[aria-label^="${picked},"] text`).first())
        await page.mouse.click(name.cx, name.cy)
        await expect(selected(f)).toHaveAttribute('aria-label', new RegExp(`^${picked},`))
      } else await expect(selected(f)).toHaveCount(0)
      await page.waitForTimeout(500)
      const hard = await page.evaluate(() => {
        const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
        const light = (color: string) => {
          paint.fillStyle = color
          paint.fillRect(0, 0, 1, 1)
          const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const contrast = (a: string, b: string) => {
          const [x, y] = [light(a), light(b)].sort((m, n) => n - m)
          return (x + 0.05) / (y + 0.05)
        }
        const names = [...document.querySelectorAll('.slice[data-slice]:has(text), .hub')].map((el) => {
          const ink = getComputedStyle(el.querySelector('text')!).fill
          const under = el.matches('.hub')
            ? [getComputedStyle(el.querySelector('circle')!).fill]
            : [...el.querySelectorAll('stop:not(.rim)')].map((stop) => getComputedStyle(stop).stopColor)
          return { name: el.getAttribute('aria-label')!, contrast: Math.min(...under.map((color) => contrast(ink, color))) }
        })
        return names.filter((n) => n.contrast < 3).map((n) => `${n.name}: ${n.contrast.toFixed(1)}`)
      })
      expect(hard, `${theme}, with ${picked} selected`).toEqual([])
    }
    await page.keyboard.press('Escape')
  }
})

/* Dragging */

const tag = (f: Fold) => f.page.locator('.ghost.tag')
const line = (f: Fold) => f.page.locator('.wheel .between')
/** The one at the outer end of a slice. The middle has its own. */
const cap = (f: Fold) => f.page.locator('.wheel > .cap')
const lit = (f: Fold) => f.page.locator('.radial .into')

test('a task dragged onto a column goes on top of it, and one undo brings it back', async ({ fold: f }) => {
  const { page } = f
  const before = [await f.order('Art'), await f.order('Hall')]
  await f.drag(await on(f, 'Composition'), await on(f, 'Hall'), async () => {
    await expect(tag(f)).toHaveText('Composition')
    await expect(slice(f, 'Composition')).toHaveClass(/lifted/)
    await expect(page.locator('.lifted')).toHaveCount(1)
    await expect(lit(f)).toHaveCount(1)
    await expect(slice(f, 'Hall')).toHaveClass(/into/)
    await expect(line(f)).toHaveCSS('opacity', '0')
    await page.waitForTimeout(450)
    await expect(page.locator('.radial > .tip')).toHaveCSS('opacity', '0')
  })
  expect((await f.order('Hall'))[0]).toBe('Composition')
  expect(await f.order('Art')).toEqual(before[0].filter((t) => t !== 'Composition'))
  await expect(tag(f)).toHaveCount(0)
  await expect(page.locator('.radial :is(.into, .lifted)')).toHaveCount(0)
  await bare(f, 'moving something opens nothing')
  await page.keyboard.press('ControlOrMeta+z')
  expect([await f.order('Art'), await f.order('Hall')]).toEqual(before)
})

test('onto a task, or into the empty space outside of it, makes it the last subtask', async ({ fold: f }) => {
  await f.drag(await on(f, 'Composition'), await on(f, 'Welcome ceremony'), async () => {
    await expect(slice(f, 'Welcome ceremony')).toHaveClass(/into/)
    await expect(lit(f)).toHaveCount(1)
  })
  expect(await f.order('Welcome ceremony')).toEqual(['Opening speech', 'Composition'])
  await expect(slice(f, 'Composition')).toHaveAttribute('data-ring', '2')
  await still(f)
  await f.page.waitForTimeout(350)
  await f.drag(await on(f, 'Environment'), await on(f, 'Trailer', 'outside'), () => expect(slice(f, 'Trailer')).toHaveClass(/into/))
  expect(await f.order('Trailer')).toEqual(['Environment'])
  // A whole branch goes along.
  await f.page.waitForTimeout(350)
  await f.drag(await on(f, 'Robot build'), await on(f, 'Colors'), () => expect(f.page.locator('.lifted')).toHaveCount(6))
  expect(await f.order('Colors')).toEqual(['Robot build'])
  expect(await f.order('Robot build')).toHaveLength(5)
})

test('a column with nothing in it can be filled from the empty space outside of it', async ({ fold: f }) => {
  for (const title of ['Trailer', 'Closing montage']) {
    await f.drag(await on(f, title), await on(f, 'Hall'))
    await f.page.waitForTimeout(400)
  }
  expect(await f.order('Video')).toEqual([])
  await f.drag(await on(f, 'Colors'), await on(f, 'Video', 'outside'), () => expect(slice(f, 'Video')).toHaveClass(/into/))
  expect(await f.order('Video')).toEqual(['Colors'])
})

test('to the side of a task it goes next to it, and a line shows where', async ({ fold: f }) => {
  const { page } = f
  /** How far the line is from the side of that slice, in degrees, and which part of the wheel it crosses. */
  const beside = async (title: string, side: 'before' | 'after') => {
    await expect(line(f)).toHaveCSS('opacity', '1')
    await expect(cap(f)).toHaveCSS('opacity', '0')
    await expect(lit(f)).toHaveCount(0)
    await page.waitForTimeout(150)
    const edge = await on(f, title, side)
    const at = await f.box(line(f))
    const { cx, cy } = await f.box(page.locator('.hub .disc'))
    // Both as seen from the middle.
    const [m, n] = [Math.atan2(at.cy - cy, at.cx - cx), Math.atan2(edge.y - cy, edge.x - cx)]
    return Math.abs(((m - n + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.hypot(edge.x - cx, edge.y - cy)
  }
  await f.drag(await on(f, 'Composition'), await on(f, 'Values', 'before'), async () => {
    expect(await beside('Values', 'before')).toBeLessThan(6)
  })
  expect(await f.order('Art')).toEqual(['Perspective', 'Anatomy', 'Composition', 'Values', 'Colors', 'Environment', '3D Assist'])
  await page.waitForTimeout(350)
  // The same gap from its other side.
  await f.drag(await on(f, '3D Assist'), await on(f, 'Anatomy', 'after'), async () => {
    expect(await beside('Anatomy', 'after')).toBeLessThan(6)
  })
  expect(await f.order('Art')).toEqual(['Perspective', 'Anatomy', '3D Assist', 'Composition', 'Values', 'Colors', 'Environment'])
  await page.waitForTimeout(350)
  // At the end of another column, and among subtasks.
  await f.drag(await on(f, 'Values'), await on(f, 'Budget and supplies', 'after'))
  expect((await f.order('Hall')).at(-1)).toBe('Values')
  await page.waitForTimeout(350)
  await f.drag(await on(f, 'Colors'), await on(f, 'Math Review', 'before'))
  expect(await f.order('DIY')).toEqual(['Colors', 'Math Review'])
  // Out again.
  await page.waitForTimeout(350)
  await f.drag(await on(f, 'Opening speech'), await on(f, 'Exhibition map', 'before'))
  expect((await f.order('Hall')).slice(0, 3)).toEqual(['Welcome ceremony', 'Opening speech', 'Exhibition map'])
  expect(await f.order('Welcome ceremony')).toEqual([])
})

test('to go inside, the same line shows at the outer end, and what is under the pointer stays as it is', async ({ fold: f }) => {
  const { page } = f
  const colors = (title: string) => slice(f, title).locator('stop').evaluateAll((all) => all.map((el) => getComputedStyle(el).stopColor))
  for (const title of ['Trailer', 'Values', 'Orbit', 'Math Review', 'Hall']) {
    const before = await colors(title)
    await carry(f, 'Composition')
    await over(f, await on(f, title))
    await expect(slice(f, title)).toHaveClass(/into/)
    await expect(cap(f)).toHaveCSS('opacity', '1')
    await expect(line(f)).toHaveCSS('opacity', '0')
    expect(await colors(title), title).toEqual(before)
    // Both as seen from the middle: how far out they are, and between which angles. A slice is drawn a little inside of where it ends.
    const [bar, end] = await page.evaluate((name) => {
      const paths = [document.querySelector('.wheel > .cap')!, [...document.querySelectorAll('.view:not([aria-hidden]) .slice')].find((el) => el.getAttribute('aria-label')?.startsWith(name))!.querySelector('path')!]
      return (paths as SVGPathElement[]).map((path) => {
        const points = Array.from({ length: 200 }, (_, i) => path.getPointAtLength((path.getTotalLength() * i) / 200))
        const far = points.map((p) => Math.hypot(p.x, p.y))
        const turn = points.map((p) => (Math.atan2(p.x, -p.y) + Math.PI * 2) % (Math.PI * 2))
        return { near: Math.min(...far), far: Math.max(...far), from: Math.min(...turn), to: Math.max(...turn) }
      })
    }, title)
    expect(bar.near, title).toBeGreaterThan(end.far)
    expect(bar.far - end.far, title).toBeLessThan(5)
    expect(Math.abs(bar.from - end.from) * bar.far, title).toBeLessThan(4)
    expect(Math.abs(bar.to - end.to) * bar.far, title).toBeLessThan(4)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(cap(f)).toHaveCSS('opacity', '0')
    await page.waitForTimeout(350)
  }
})

test('onto the middle it goes into what is there, but a whole list takes nothing', async ({ fold: f }) => {
  const { page } = f
  const before = JSON.stringify((await f.data()).tasks)
  await f.drag(await on(f, 'Colors'), await hub(f), () => expect(lit(f)).toHaveCount(0))
  expect(JSON.stringify((await f.data()).tasks)).toBe(before)
  await press(f, 'Lab', 2)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(450)
  await expect(page.locator('.hub .cap')).toHaveCSS('opacity', '0')
  await f.drag(await on(f, 'Gearboxes'), await hub(f), async () => {
    await expect(page.locator('.hub')).toHaveClass(/into/)
    await expect(page.locator('.hub .cap')).toHaveCSS('opacity', '1')
    await expect(cap(f)).toHaveCSS('opacity', '0')
  })
  await expect(page.locator('.hub .cap')).toHaveCSS('opacity', '0')
  expect((await f.order('Lab'))[0]).toBe('Gearboxes')
  await page.waitForTimeout(350)
  await press(f, 'DIY', 2)
  await f.drag(await on(f, 'Calculus'), await hub(f), () => expect(page.locator('.hub')).toHaveClass(/into/))
  expect(await f.order('DIY')).toEqual(['Math Review', 'Calculus'])
  await expect(page.getByRole('textbox', { name: 'Title' }), 'what is open stays open').toHaveValue('DIY')
})

test('a task never goes inside itself, and Escape puts it back', async ({ fold: f }) => {
  const { page } = f
  const before = JSON.stringify((await f.data()).tasks)
  for (const to of ['Robot build', 'Gearboxes'] as const) {
    await f.drag(await on(f, 'Robot build'), { ...(await on(f, to)), ...(to === 'Robot build' ? { y: (await on(f, to)).y + 12 } : {}) }, async () => {
      await expect(tag(f)).toBeVisible()
      await expect(lit(f)).toHaveCount(0)
      await expect(line(f)).toHaveCSS('opacity', '0')
    })
    await expect(tag(f)).toHaveCount(0)
  }
  await press(f, 'Values')
  await f.drag(await on(f, 'Composition'), await on(f, 'Trailer'), async () => {
    await expect(slice(f, 'Trailer')).toHaveClass(/into/)
    await page.keyboard.press('Escape')
    await expect(page.locator('.radial :is(.into, .lifted)')).toHaveCount(0)
  })
  await expect(tag(f)).toHaveCount(0)
  await expect(slice(f, 'Values'), 'Escape was only about the drag').toHaveClass(/selected/)
  // Outside of the wheel there is nowhere to go either.
  const view = await f.box(page.locator('.radial'))
  await f.drag(await on(f, 'Composition'), { x: view.x + 30, y: view.bottom - 30 }, () => expect(lit(f)).toHaveCount(0))
  expect(JSON.stringify((await f.data()).tasks)).toBe(before)
  await expect(page.locator('.lifted')).toHaveCount(0)
})

test('a task can go to another list in the sidebar', async ({ fold: f }) => {
  await f.drag(await on(f, 'Colors'), await f.box(f.side('Inbox')).then((b) => ({ x: b.cx, y: b.cy })), async () => {
    await expect(f.side('Inbox')).toHaveClass(/target/)
    await expect(lit(f)).toHaveCount(0)
  })
  await expect(f.side('Inbox')).not.toHaveClass(/target/)
  expect(await f.order('Inbox')).toEqual(['Colors'])
  await expect(slice(f, 'Colors')).toHaveCount(0)
  await f.page.getByRole('button', { name: 'Undo' }).click()
  await expect(slice(f, 'Colors')).toHaveCount(1)
})

test('a column never goes into or under anything: dragging it anywhere changes nothing at all', async ({ fold: f }) => {
  const { page } = f
  type Point = { x: number; y: number }
  /** What is open, and what is on the wheel. */
  const screen = async () => JSON.stringify([
    await page.getByRole('textbox', { name: 'Title' }).evaluateAll((open) => open.map((el) => (el as HTMLTextAreaElement).value)),
    await page.locator('.wheel [data-slice]').evaluateAll((all) => all.map((el) => [el.getAttribute('aria-label'), el.getAttribute('aria-selected')])),
  ])
  const inbox = await f.box(f.side('Inbox'))
  const sidebar = { x: inbox.cx, y: inbox.cy }
  const drag = async (from: Point, places: Record<string, Point>) => {
    await still(f)
    const [before, library] = [await screen(), JSON.stringify(await f.data())]
    for (const [where, to] of Object.entries(places)) {
      await f.drag(from, to, async () => {
        await expect(tag(f), where).toHaveCount(0)
        await expect(page.locator('.lifted, .into, .target'), where).toHaveCount(0)
      })
      expect(await screen(), where).toBe(before)
    }
    expect(JSON.stringify(await f.data())).toBe(library)
  }
  // Also beside an open note, which stays open.
  for (const open of [false, true]) {
    if (open) await press(f, 'Values')
    await drag(await on(f, 'Art'), {
      'onto a column': await on(f, 'Hall'), 'beside a column': await on(f, 'Hall', 'after'),
      'onto a task': await on(f, 'Trailer'), 'beside a task': await on(f, 'Trailer', 'before'), 'outside of a task': await on(f, 'Trailer', 'outside'),
      'onto the middle': await hub(f), 'onto another list': sidebar,
    })
  }
  // In the middle it stays there, too.
  await press(f, 'Lab', 2)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(450)
  await drag(await hub(f), {
    'onto a task': await on(f, 'Robot build'), 'beside a task': await on(f, 'Robot build', 'after'), 'onto a subtask': await on(f, 'Math Review'),
    'onto another list': sidebar,
  })
})

test('columns, the middle and the map stay where they are, and clicks still work after a drag', async ({ fold: f }) => {
  const { page } = f
  const columns = async () => (await f.data()).sections.map((s) => s.title)
  const before = await columns()
  const map = await f.box(page.locator('.map'))
  for (const from of [await on(f, 'Hall'), await hub(f), { x: map.cx + 14, y: map.cy }]) {
    await f.drag(from, { x: from.x + 40, y: from.y + 40 }, async () => {
      await expect(tag(f)).toHaveCount(0)
      await expect(page.locator('.lifted')).toHaveCount(0)
    })
  }
  expect(await columns()).toEqual(before)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(450)
  await f.drag(await on(f, 'Colors'), await on(f, 'Hall'))
  await bare(f, 'letting go is not a click')
  await page.waitForTimeout(400)
  await press(f, 'Colors')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Colors')
  await press(f, 'Colors', 2)
  await expect(middle(f)).toHaveText('Colors')
})

/** Picks a task up. Everything goes on until the mouse comes up. */
async function carry(f: Fold, title: string) {
  await still(f)
  const at = await on(f, title)
  await f.page.mouse.move(at.x, at.y)
  await f.page.mouse.down()
  await f.page.mouse.move(at.x + 10, at.y + 8, { steps: 3 })
  await expect(tag(f)).toHaveText(title)
}
const over = (f: Fold, at: { x: number; y: number }) => f.page.mouse.move(at.x, at.y, { steps: 8 })
for (const motion of ['no-preference', 'reduce'] as const) {
  test(`hold a task still on a thin ring and the wheel goes there, as deep as you like and back (motion: ${motion})`, () => deepList(async (f) => {
    const { page } = f
    await page.emulateMedia({ reducedMotion: motion })
    await carry(f, 'Loose')
    const at = await on(f, 'Gamma')
    await over(f, at)
    // Let go now and it goes inside what that ring belongs to. A hand that is not quite still doesn't stop it.
    await expect(slice(f, 'Beta')).toHaveClass(/into/)
    await expect(cap(f)).toHaveCSS('opacity', '1')
    await expect(page.locator('.radial')).toHaveAttribute('data-opens', 'down')
    await page.mouse.move(at.x + 2, at.y - 2)
    await onRing(f, 'Gamma', 2)
    // Just stay there and it goes on, down to the last level there is.
    await onRing(f, 'Delta', 2)
    await onRing(f, 'Epsilon', 2)
    await page.waitForTimeout(1100)
    await onRing(f, 'Epsilon', 2)
    await over(f, await on(f, 'Epsilon'))
    await expect(slice(f, 'Epsilon')).toHaveClass(/into/)
    await page.mouse.up()
    // Six levels down in another column, and right there to see.
    expect(await f.order('Epsilon')).toEqual(['Loose'])
    await onRing(f, 'Loose', 3)
    await expect(slice(f, 'Loose')).not.toHaveClass(/lifted/)

    // And back out, on the thin ring inside or anywhere on the middle.
    await still(f)
    await carry(f, 'Loose')
    await over(f, await on(f, 'Beta'))
    await expect(page.locator('.radial')).toHaveAttribute('data-opens', 'up')
    await onRing(f, 'Beta', 0)
    await over(f, await hub(f))
    await onRing(f, 'Alpha', 0)
    await onRing(f, 'Left', 0)
    await page.waitForTimeout(motion === 'reduce' ? 60 : 350)
    await over(f, await on(f, 'Right'))
    await page.mouse.up()
    expect(await f.order('Right')).toEqual(['Loose', 'Other'])
    expect(await f.order('Epsilon')).toEqual([])
    expect(await wheel(f)).toEqual(deepWheels[0])
  }))
}

test('a level only opens when you hold still, on a thin ring, with something else in your hand', () => deepList(async (f) => {
  const { page } = f
  const same = async (why: string) => expect(await wheel(f), why).toEqual(deepWheels[0])
  await carry(f, 'Loose')
  // Passing by, with a short stop.
  for (const title of ['Gamma', 'Beta', 'Gamma', 'Alpha', 'Gamma']) {
    await over(f, await on(f, title))
    await page.waitForTimeout(200)
    await same('on the way over ' + title)
  }
  // Moving along it is no holding still either.
  const { x, y } = await on(f, 'Gamma')
  for (let i = 0; i < 14; i++) {
    await page.mouse.move(x + (i % 2) * 8, y + (i % 2) * 8)
    await expect(page.locator('.radial')).toHaveAttribute('data-opens', 'down')
    await page.waitForTimeout(50)
  }
  await same('moving along it')
  // The end of a slice, its side, and where there is nothing deeper or nothing at all.
  const [m, beta] = [await hub(f), await on(f, 'Beta')]
  const far = ((await f.box(page.locator('.wheel .ring').first())).width / 2 - 5) / Math.hypot(beta.x - m.x, beta.y - m.y)
  const end = { x: m.x + (beta.x - m.x) * far, y: m.y + (beta.y - m.y) * far }
  for (const [at, what] of [[end, 'cap'], [await on(f, 'Beta', 'after'), 'line'], [await on(f, 'Other', 'outside'), 'cap'], [await hub(f), 'nothing']] as const) {
    await over(f, at)
    await expect(cap(f)).toHaveCSS('opacity', what === 'cap' ? '1' : '0')
    await expect(line(f)).toHaveCSS('opacity', what === 'line' ? '1' : '0')
    await page.waitForTimeout(900)
    await expect(page.locator('.radial')).toHaveAttribute('data-opens', '')
    await same(what)
  }
  await page.keyboard.press('Escape')
  await page.mouse.up()

  // What you hold doesn't open for itself.
  await carry(f, 'Beta')
  await over(f, await on(f, 'Gamma'))
  await page.waitForTimeout(900)
  await same('its own subtask')
  await expect(lit(f)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.mouse.up()
}))

test('Escape, or letting go where nothing can go, puts the wheel back where it was', () => deepList(async (f) => {
  const { page } = f
  const view = await f.box(page.locator('.radial'))
  const before = JSON.stringify((await f.data()).tasks)
  // One level down from the top, and back up to it from one further down.
  for (const [start, title, ring] of [[0, 'Gamma', 2], [1, 'Left', 0]] as const) {
    if (start) await level(f, 'down').click()
    await press(f, 'Other')
    for (const how of ['Escape', 'outside', 'onto itself']) {
      await carry(f, 'Loose')
      await over(f, await on(f, title))
      await onRing(f, title, ring)
      await page.waitForTimeout(350)
      if (how === 'Escape') await page.keyboard.press('Escape')
      else if (how === 'outside') await over(f, { x: view.x + 30, y: view.bottom - 30 })
      else await over(f, await on(f, 'Loose'))
      await page.mouse.up()
      await page.waitForTimeout(400)
      expect(await wheel(f), how).toEqual(deepWheels[start])
      await expect(slice(f, 'Other'), how).toHaveClass(/selected/)
      await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Other')
      await expect(page.locator('.radial :is(.into, .lifted)')).toHaveCount(0)
      await expect(page.locator('.radial')).toHaveAttribute('data-opens', '')
      await expect(tag(f)).toHaveCount(0)
    }
  }
  expect(JSON.stringify((await f.data()).tasks)).toBe(before)
}))

test('while the wheel moves, letting go still does what the bar showed before', () => deepList(async (f) => {
  const { page } = f
  await carry(f, 'Loose')
  await over(f, await on(f, 'Gamma'))
  // The bars are gone while everything slides, and the slices are somewhere in between.
  await page.waitForFunction(() => {
    const beta = document.querySelector('.slice[aria-label^="Beta,"]')!
    return beta.getAttribute('data-ring') === '1' && !document.querySelector('.wheel > .cap.on')
  }, undefined, { polling: 'raf' })
  await page.mouse.up()
  expect(await f.order('Beta')).toEqual(['Gamma', 'Loose'])
  await page.waitForTimeout(400)
  await onRing(f, 'Loose', 2)
  await expect(page.locator('.wheel > .on')).toHaveCount(0)
}))

test('one undo takes back a task that went deep, and the wheel and the note stay', () => deepList(async (f) => {
  const { page } = f
  const title = page.getByRole('textbox', { name: 'Title' })
  const before = JSON.stringify((await f.data()).tasks)
  for (const open of ['Loose', 'Other']) {
    await press(f, open)
    await carry(f, 'Loose')
    await over(f, await on(f, 'Gamma'))
    await onRing(f, 'Delta', 2)
    await page.waitForTimeout(350)
    await over(f, await on(f, 'Gamma'))
    await page.mouse.up()
    expect(await f.order('Gamma')).toEqual(['Delta', 'Loose'])
    await expect(title).toHaveValue(open)
    await expect(slice(f, open)).toHaveClass(/selected/)
    await onRing(f, 'Loose', 2)
    await page.keyboard.press('ControlOrMeta+z')
    expect(JSON.stringify((await f.data()).tasks)).toBe(before)
    await page.waitForTimeout(350)
    await onRing(f, 'Gamma', 1)
    await expect(slice(f, open)).toHaveClass(/selected/)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(450)
    expect(await wheel(f)).toEqual(deepWheels[0])
  }
}))

test('rapidly checking a parent and then its child never reopens the branch', async ({ fold: f }) => {
  await press(f, 'DIY')
  await f.page.keyboard.press('Space')
  await f.page.keyboard.press('ArrowDown')
  await f.page.keyboard.press('Space')
  await expect(slice(f, 'DIY')).toHaveCount(0)
  const tasks = (await f.data()).tasks
  const stamp = tasks.find((t) => t.title === 'DIY')!.doneAt
  expect(stamp).toBeTruthy()
  for (const title of ['Math Review', 'Linear Algebra', 'Calculus'])
    expect(tasks.find((t) => t.title === title)!.doneAt).toBe(stamp)
  await f.page.keyboard.press('ControlOrMeta+z')
  await expect(slice(f, 'DIY')).toHaveCount(1)
})

test('a deletion notice cannot undo a later edit to a different slice', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Colors')
  await page.keyboard.press('Backspace')
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeVisible()
  await press(f, 'Values')
  await page.getByRole('textbox', { name: 'Title' }).fill('Updated values')
  await expect(undo).toHaveCount(0, { timeout: 1000 })
  expect((await f.task('Colors')).deletedAt).toBeTruthy()
  expect((await f.task('Updated values')).deletedAt).toBeNull()
})

test('switching views in the middle of a drag cancels the move and releases the pointer', async ({ fold: f }) => {
  const { page } = f
  const before = (await f.data()).tasks
  const start = await on(f, 'Colors')
  const end = await on(f, 'Composition')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 5 })
  await expect(page.locator('html')).toHaveClass(/is-dragging/)
  await page.keyboard.press('ControlOrMeta+1')
  await expect(f.row('Colors')).toBeVisible()
  await expect(page.locator('html')).not.toHaveClass(/is-dragging/)
  await page.mouse.move(end.x + 20, end.y + 10)
  await page.mouse.up()
  await f.row('Colors').click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Colors')
  expect((await f.data()).tasks).toEqual(before)
})

test('search immediately finds the last letters typed in a Radial note', async ({ fold: f }) => {
  const { page } = f
  await press(f, 'Colors')
  await page.locator('.note').click()
  await page.keyboard.type('Light and chromaticity')
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByLabel('Search tasks and notes').fill('chromaticity')
  await expect(page.locator('.palette-results .name')).toHaveText(['Colors'])
  await page.keyboard.press('Enter')
  await expect(page.locator('.sheet:not([inert]) .note')).toContainText('Light and chromaticity')
  await page.reload()
  expect((await f.task('Colors')).body).toBe('Light and chromaticity')
})

test('two marked slices drag as a group, excluding both from potential destinations', async ({ fold: f }) => {
  await f.page.keyboard.down('ControlOrMeta')
  for (const title of ['Values', 'Colors']) {
    const p = await on(f, title)
    await f.page.mouse.click(p.x, p.y)
  }
  await f.page.keyboard.up('ControlOrMeta')
  await expect(selected(f)).toHaveCount(2)
  await f.drag(await on(f, 'Colors'), await on(f, 'Welcome ceremony'), () =>
    expect(slice(f, 'Welcome ceremony')).toHaveClass(/into/))
  expect(await f.order('Welcome ceremony')).toEqual(['Opening speech', 'Values', 'Colors'])
  await f.page.keyboard.press('ControlOrMeta+z')
  expect(await f.order('Welcome ceremony')).toEqual(['Opening speech'])
})
