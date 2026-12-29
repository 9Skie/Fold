import type { Locator } from '@playwright/test'
import { Fold, expect, seed, temporaryHome, test } from './desktop'
import { example } from './example'
import { rmSync } from 'node:fs'

test('the first window fills the desktop and a relaunch restores the chosen frame', async () => {
  const home = temporaryHome()
  let f = await Fold.open(home, null)
  try {
    const { bounds, area, full } = await f.app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const bounds = win.getBounds()
      return { bounds, area: screen.getDisplayMatching(bounds).workArea, full: win.isFullScreen() }
    })
    expect(full).toBe(false)
    expect(bounds).toEqual(area)
    const chosen = await f.app.evaluate(({ BrowserWindow }, area) => {
      const win = BrowserWindow.getAllWindows()[0]
      const [w, h] = win.getMinimumSize()
      const dx = Math.floor((area.width - w) / 3)
      const dy = Math.floor((area.height - h) / 3)
      win.setBounds({ x: area.x + dx, y: area.y + dy, width: area.width - 2 * dx, height: area.height - 2 * dy })
      return win.getBounds()
    }, area)
    await f.app.close()
    f = await Fold.open(home, null)
    expect(await f.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())).toEqual(chosen)
  } finally {
    await f.app.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('Escape leaves full screen before it cancels an edit', async ({ empty: f }) => {
  // Keep the test off the user's desktop while exercising Electron's real keyboard handler.
  await f.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    let full = true
    win.isFullScreen = () => full
    win.setFullScreen = (value) => { full = value }
  })
  // Playwright's page.keyboard bypasses Electron's before-input-event.
  const escape = () => f.app.evaluate(({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  })
  const field = f.page.locator('#first-adder')
  await field.click()
  await f.page.keyboard.type('Two words')
  await escape()
  expect(await f.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())).toBe(false)
  await expect(field).toHaveValue('Two words')
  await expect(field).toBeFocused()
  await escape()
  await expect(field).toHaveValue('')
})

test('a new library is an empty Inbox with nothing extra', async ({ empty: f }) => {
  await expect(f.page.locator('.side-row .name')).toHaveText(['Inbox', 'Today', 'Calendar', 'Completed', 'Trash', 'Settings'])
  await expect(f.page.locator('h1')).toHaveText('Inbox')
  await expect(f.page.getByRole('button', { name: 'New list' })).toHaveCount(1)
})

test('make a list, then columns, then tasks: each field adds one and lets go of the keyboard', async ({ empty: f }) => {
  const { page } = f
  const addTo = async (field: Locator, name: string) => {
    await field.click()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
    await expect(field, name).not.toBeFocused()
    await expect(field).toHaveValue('')
    // What is typed next goes nowhere, and Enter doesn't open the field again.
    await page.keyboard.type('oops')
    await page.keyboard.press('Enter')
    await expect(field).toHaveValue('')
  }
  await page.getByRole('button', { name: 'New list' }).click()
  await page.keyboard.type('Studio')
  await page.keyboard.press('Enter')
  await expect(page.locator('h1')).toHaveText('Studio')
  await expect(page.locator('.column h2')).toHaveText(['Unsorted'])
  await expect(page.getByRole('button', { name: 'Delete column Unsorted' })).toHaveCount(0)
  for (const name of ['Ideas', 'Making']) await addTo(page.locator('#column-adder'), name)
  await expect(page.locator('.column h2')).toHaveText(['Unsorted', 'Ideas', 'Making'])
  await expect(page.getByRole('button', { name: 'Delete column Ideas' })).toHaveCount(1)
  // New tasks go right under the field.
  for (const name of ['One', 'Two', 'Three']) await addTo(page.getByRole('textbox', { name: 'Add task to Ideas' }), name)
  expect(await f.order('Ideas')).toEqual(['Three', 'Two', 'One'])
  for (const name of ['Bread', 'Milk']) {
    await f.side('Today').click()
    await addTo(page.locator('#first-adder'), name)
  }
  expect(await f.order('Inbox')).toEqual(['Milk', 'Bread'])
  // Escape leaves it empty, and a click somewhere else keeps what was typed.
  await f.side('Studio').click()
  const field = page.getByRole('textbox', { name: 'Add task to Making' })
  await field.click()
  await page.keyboard.type('Never mind')
  await page.keyboard.press('Escape')
  await expect(field).not.toBeFocused()
  await expect(field).toHaveValue('')
  await field.click()
  await page.keyboard.type('Kept')
  await page.locator('h1').click()
  expect(await f.order('Making')).toEqual(['Kept'])
})

test('the views can be switched from inside an empty Add field', async ({ fold: f }) => {
  const { page } = f
  await page.getByRole('textbox', { name: 'Add task to Art' }).click()
  await page.keyboard.type('Gouache')
  await page.keyboard.press('ControlOrMeta+3')
  await expect(page.locator('.wheel')).toBeVisible()
  expect((await f.order('Art'))[0]).toBe('Gouache')
})

test('double-click renames a list and a column in place, hover deletes, undo brings it back', async ({ fold: f }) => {
  const { page } = f
  await f.side('Science Festival').dblclick()
  await expect(page.locator('.side .rename')).toBeFocused()
  await page.keyboard.type('Learning')
  await page.keyboard.press('Enter')
  await expect(page.locator('h1')).toHaveText('Learning')
  await page.locator('.column h2', { hasText: 'Hall' }).dblclick()
  await page.keyboard.type('Everyday')
  await page.keyboard.press('Enter')
  await expect(page.locator('.column h2').first()).toHaveText('Everyday')

  const trash = page.getByRole('button', { name: 'Delete list Learning' })
  await expect(trash).toBeHidden()
  await f.side('Learning').hover()
  await trash.click()
  await expect(page.locator('h1')).toHaveText('Inbox')
  await expect(f.side('Learning')).toHaveCount(0)
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await expect(f.side('Learning')).toBeVisible()
  expect(await f.order('Everyday')).toHaveLength(4)
})

test('escape leaves a name unchanged', async ({ fold: f }) => {
  await f.side('Science Festival').dblclick()
  await f.page.keyboard.type('Nope')
  await f.page.keyboard.press('Escape')
  await expect(f.side('Science Festival')).toBeVisible()
})

test('hiding the sidebar slides smoothly and nothing else jumps', async ({ fold: f }) => {
  const { page } = f
  const sample = () => page.evaluate(async () => {
    const toggle = document.querySelector<HTMLElement>('.window-tools .icon')!
    const at = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    const frames: { side: number; title: number; tools: number; y: number }[] = []
    toggle.click()
    const start = performance.now()
    while (performance.now() - start < 420) {
      await new Promise(requestAnimationFrame)
      frames.push({ side: at('.side-track').width, title: at('h1').left, tools: at('.window-tools').left, y: at('h1').top })
    }
    return frames
  })
  for (const closing of [true, false]) {
    const frames = await sample()
    const sides = frames.map((x) => x.side)
    expect(sides.at(-1)).toBeCloseTo(closing ? 0 : 236, 0)
    expect(new Set(sides.map(Math.round)).size, 'in-between widths').toBeGreaterThan(6)
    for (let i = 1; i < sides.length; i++) expect(closing ? sides[i] <= sides[i - 1] + 0.5 : sides[i] >= sides[i - 1] - 0.5).toBe(true)
    expect(new Set(frames.map((x) => x.tools)).size, 'window buttons stay put').toBe(1)
    expect(new Set(frames.map((x) => x.y)).size, 'title stays on its line').toBe(1)
    // The title moves in one direction and never ends up under the window buttons.
    const titles = frames.map((x) => x.title)
    for (let i = 1; i < titles.length; i++) expect(closing ? titles[i] <= titles[i - 1] + 0.5 : titles[i] >= titles[i - 1] - 0.5).toBe(true)
    const tools = await f.box(page.locator('.window-tools'))
    expect(titles.at(-1)!).toBeGreaterThan(tools.right)
  }
})

test('real clicks reach every button in the top bar', async ({ fold: f }) => {
  const { page } = f
  const check = async (where: string) => {
    // The last screen stays underneath until this one has faded in, and its panel slides away.
    await expect(page.locator('.view')).toHaveCount(1)
    await page.waitForTimeout(300)
    const controls = page.locator('button:visible, input:visible, h1:visible, [role=button]:visible')
    let seen = 0
    for (const c of await controls.all()) {
      const b = await c.boundingBox()
      if (!b || b.y > 52 || !b.width) continue
      seen++
      for (const x of [b.x + 2, b.x + b.width / 2, b.x + b.width - 2]) {
        const name = (await c.getAttribute('aria-label')) ?? (await c.textContent())
        expect(await f.movesWindow({ x, y: b.y + b.height / 2 }), `${name} in ${where}`).toBe(false)
      }
    }
    expect(seen).toBeGreaterThan(2)
  }
  for (const closed of [false, true]) {
    if (closed) {
      await page.getByRole('button', { name: 'Hide sidebar' }).click()
      await page.waitForTimeout(400)
    }
    for (const view of ['Kanban', 'Gantt', 'Radial'] as const) {
      await f.view(view)
      await check(`${view}, sidebar ${closed ? 'closed' : 'open'}`)
    }
    // The empty part of the bar still moves the window.
    const bar = await f.box(page.locator('.topbar .space'))
    expect(await f.movesWindow({ x: bar.cx, y: bar.cy })).toBe(true)
  }
  await page.getByRole('button', { name: 'Show sidebar' }).click()
  await f.side('Calendar').click()
  await check('Calendar')
  const bar = await f.box(page.locator('.topbar .space:visible'))
  expect(await f.movesWindow({ x: bar.cx, y: bar.cy })).toBe(true)
})

test('the sidebar can be dragged wider and narrower, and stays that way', async () => {
  const home = temporaryHome()
  seed(home, example().data)
  let f = await Fold.open(home)
  const width = async () => Math.round((await f.box(f.page.locator('.side-track'))).width)
  const pull = async (to: number) => {
    const x = await width()
    expect(await f.movesWindow({ x, y: 20 }), 'the edge can be grabbed all the way up').toBe(false)
    await f.drag({ x: x - 1, y: 400 }, { x: to, y: 400 })
    await f.page.waitForTimeout(60)
  }
  expect(await width()).toBe(236)
  await pull(320)
  expect(Math.abs((await width()) - 320)).toBeLessThanOrEqual(2)
  await pull(20)
  expect(await width()).toBe(180)
  await pull(1300)
  expect(await width()).toBe(400)
  // Everything beside it moved along, and nothing is covered.
  expect(Math.round((await f.box(f.page.locator('.workspace'))).x)).toBe(400)
  await pull(300)
  const kept = await width()
  await f.app.close()
  f = await Fold.open(home)
  expect(await width()).toBe(kept)
  // Hiding still slides all the way, and it comes back at the same width.
  await f.page.keyboard.press('ControlOrMeta+\\')
  await f.page.waitForTimeout(450)
  expect(await width()).toBe(0)
  await f.page.keyboard.press('ControlOrMeta+\\')
  await f.page.waitForTimeout(450)
  expect(await width()).toBe(kept)
  // Double-click puts it back.
  await f.page.mouse.dblclick(kept - 1, 400)
  await f.page.waitForTimeout(400)
  expect(await width()).toBe(236)
  // A small window never lets it squeeze out the work.
  await pull(400)
  await f.resize(860, 580)
  await f.page.waitForTimeout(300)
  expect(await width()).toBeLessThanOrEqual(240)
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
})

test('settings include appearance, navigation, shortcuts and local data controls', async ({ fold: f }) => {
  const { page } = f
  await f.side('Settings').click()
  const box = page.getByRole('dialog', { name: 'Settings' })
  await expect(box.getByRole('group', { name: 'Appearance' }).getByRole('button')).toHaveText(['Dark', 'Light', 'System'])
  await expect(box.getByRole('switch')).toHaveCount(2)
  await expect(box.getByRole('button', { name: 'Keyboard shortcuts' })).toBeVisible()
  await expect(box.getByRole('button', { name: /Export a copy/ })).toBeVisible()
  await expect(box.getByRole('button', { name: /Restore backup/ })).toBeVisible()
  await expect(page.getByText(/import|tick/i)).toHaveCount(0)
  await box.getByRole('button', { name: 'Light' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  // The window behind the page follows, so resizing never shows dark edges.
  expect(await f.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor())).toBe('#FCFCFD')
  await box.getByRole('switch', { name: 'Show Today' }).click()
  await box.getByRole('switch', { name: 'Show Calendar' }).click()
  await expect(page.locator('.side-row .name')).toHaveText(['Inbox', 'Science Festival', 'Completed', 'Trash', 'Settings'])
  await page.keyboard.press('Escape')
  await expect(box).toBeHidden()
  await page.keyboard.press('ControlOrMeta+,')
  await expect(box).toBeVisible()
})

test('search finds tasks and note text, and quick add works from anywhere', async ({ fold: f }) => {
  const { page } = f
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('basis vectors')
  await expect(page.locator('.palette-results .name')).toHaveText(['Linear Algebra'])
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Linear Algebra')
  await f.side('Today').click()
  await page.keyboard.press('ControlOrMeta+n')
  await page.keyboard.type('Buy film')
  await page.keyboard.press('Enter')
  await f.side('Inbox').click()
  await expect(f.row('Buy film')).toBeVisible()
})

test('search opens a list, and typing on brings the first result back into view', async ({ fold: f }) => {
  const { page } = f
  await f.side('Inbox').click()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('e')
  for (let i = 0; i < 18; i++) await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-hit="0"]')).not.toBeInViewport()
  // The same results again, so only the scroll position could have changed.
  await page.keyboard.type(' ')
  await expect(page.locator('.palette-results .at')).toHaveAttribute('data-hit', '0')
  await expect(page.locator('[data-hit="0"]')).toBeInViewport()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Science Festival')
  await page.keyboard.press('Enter')
  await expect(page.locator('h1')).toHaveText('Science Festival')
})

test('lists reorder by dragging', async ({ empty: f }) => {
  const { page } = f
  for (const name of ['A', 'B', 'C']) {
    await page.getByRole('button', { name: 'New list' }).click()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
  }
  const from = await f.box(page.locator('.side-lists [data-list]').nth(2))
  const to = await f.box(page.locator('.side-lists [data-list]').nth(0))
  await f.drag({ x: from.cx, y: from.cy }, { x: to.cx, y: to.y + 4 })
  await expect(page.locator('.side-lists .name')).toHaveText(['C', 'A', 'B'])
})

test('everything is still there after quitting', async () => {
  const home = temporaryHome()
  seed(home, example().data)
  let f = await Fold.open(home)
  await f.side('Science Festival').click()
  await f.page.getByRole('textbox', { name: 'Add task to Hall' }).click()
  await f.page.keyboard.type('Remember me')
  await f.page.keyboard.press('Enter')
  // Checked, then quit before it has left the list.
  await f.page.getByRole('checkbox', { name: 'Complete Colors' }).click()
  await f.app.close()
  f = await Fold.open(home)
  await expect(f.page.locator('h1')).toHaveText('Science Festival')
  await expect(f.row('Remember me')).toBeVisible()
  expect((await f.task('Colors')).doneAt).toBeTruthy()
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
})

test('switching views closes the open note', async ({ fold: f }) => {
  const { page } = f
  const track = page.locator('.panel-track')
  const wholeWidth = async () => {
    await expect(track).toHaveAttribute('data-size', 'closed')
    await expect.poll(async () => (await f.box(page.locator('.view').last())).width).toBe((await f.box(page.locator('.stage'))).width)
    await expect(page.locator('.panel')).toHaveCount(0)
  }
  await f.row('Colors').click()
  // The view you're in stays as it is.
  await f.view('Kanban')
  await page.keyboard.press('ControlOrMeta+1')
  await expect(track).toHaveAttribute('data-size', 'open')
  await f.view('Gantt')
  await wholeWidth()

  // Neither does a wide one come along, and Radial opens nothing by itself.
  await page.keyboard.press('ControlOrMeta+1')
  await f.row('Colors').click()
  await page.getByRole('button', { name: 'Expand', exact: true }).click()
  await expect(track).toHaveAttribute('data-size', 'wide')
  await page.keyboard.press('ControlOrMeta+3')
  await wholeWidth()
  await expect(page.locator('.wheel')).toBeVisible()

  // Back and forth, faster than anything can slide.
  for (const key of ['1', '3', '2', '3', '1']) await page.keyboard.press('ControlOrMeta+' + key)
  await wholeWidth()
  await expect(page.locator('.board')).toHaveCount(1)
})

test('switching views in the middle of typing keeps every letter', async ({ fold: f }) => {
  const { page } = f
  const colors = async () => {
    await page.keyboard.press('ControlOrMeta+1')
    await f.row('Colors').click()
    await page.waitForTimeout(320)
  }
  await f.row('Colors').hover()
  await f.row('Colors').getByRole('button', { name: 'Add subtask to Colors' }).click()
  await page.keyboard.type('Warm')
  await page.keyboard.press('ControlOrMeta+2')
  await expect(page.locator('.gantt')).toBeVisible()
  expect(await f.order('Colors')).toEqual(['Warm'])

  await colors()
  await page.getByRole('textbox', { name: 'Add subtask', exact: true }).click()
  await page.keyboard.type('Cool')
  await page.keyboard.press('ControlOrMeta+3')
  expect(await f.order('Colors')).toEqual(['Warm', 'Cool'])

  await colors()
  await page.locator('.note').click()
  await page.keyboard.type('Every last letter')
  await page.keyboard.press('ControlOrMeta+2')
  expect((await f.task('Colors')).body).toBe('Every last letter')

  await colors()
  await page.getByRole('textbox', { name: 'Title' }).fill('Color')
  await page.keyboard.press('End')
  await page.keyboard.type(' theory')
  await page.keyboard.press('ControlOrMeta+2')
  expect((await f.task('Color theory')).body).toBe('Every last letter')
  // Undo takes back the last change, and doesn't open anything.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('.panel-track')).toHaveAttribute('data-size', 'closed')
  await expect(page.locator('.gantt')).toBeVisible()
})

test('a task you just named opens from search without its name selected', async ({ fold: f }) => {
  const { page } = f
  const title = page.locator('.sheet:not([inert])').getByRole('textbox', { name: 'Title' })
  await f.view('Radial')
  await page.waitForTimeout(500)
  const slice = await f.box(page.locator('.slice[aria-label^="Values,"] text'))
  await page.mouse.click(slice.cx, slice.cy)
  await expect(title).toHaveValue('Values')
  await page.keyboard.press('Enter')
  await expect(title).toHaveValue('Untitled task')
  await page.keyboard.type('Tones')
  await page.keyboard.press('Enter')
  await f.side('Today').click()
  await expect(page.locator('.panel')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('Tones')
  await page.keyboard.press('Enter')
  await expect(title).toHaveValue('Tones')
  // The next key would have replaced it.
  await expect(title).not.toBeFocused()
})

test('hovering the list name shows the same progress as Radial, while the sidebar counts tasks', async ({ fold: f }) => {
  const list = f.side('Science Festival')
  const count = Number(await list.locator('.num').textContent())
  await f.view('Radial')
  const progress = f.page.locator('.hub .share')
  await expect(progress).toBeVisible()
  const name = list.locator('.name')
  await name.hover()
  await expect(name).toHaveAttribute('title', 'Science Festival · ' + await progress.textContent() + ' complete')
  expect(count).toEqual((await f.data()).tasks.filter((t) => !t.doneAt && !t.deletedAt && t.sectionId !== 'inbox').length)
})
