import { mkdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Locator } from '@playwright/test'
import type { Patch } from '../src/api'
import { setLanguage, someTasks, tr } from '../src/language'
import { addDays, dateKey, INBOX } from '../src/model'
import { blank, createList, createSection, createTask, reconcile, trashItem } from '../src/operations'
import { expect, Fold, seed, temporaryHome, test as base } from './desktop'

const today = dateKey()
const mark = { modifiers: ['ControlOrMeta'] as ['ControlOrMeta'] }

/** A small library where every name is Chinese, so any English on the screen comes from Fold. */
function library() {
  const data = blank()
  const festival = createList(data, '科学节', ['展厅', '实验室', '美术'])
  createList(data, '旅行')
  const [, hall, lab, art] = data.sections
  const item = (column: string, title: string, patch: Patch = {}, parentId: string | null = null) => {
    const task = createTask(column, title, parentId, patch)
    data.tasks.push(task)
    return task.id
  }
  const d = (n: number) => addDays(today, n)
  const done = (id: string, days: number) => {
    data.tasks.find((t) => t.id === id)!.doneAt = new Date(Date.now() - days * 86_400_000).toISOString()
  }
  for (const name of ['买颜料', '借投影仪', '打印门票', '订午餐', '联系学校']) item(INBOX, name, { date: today })
  item(INBOX, '交水费', { date: d(-4) })
  item(INBOX, '选照片', {}, item(INBOX, '整理照片'))
  const opening = item(hall.id, '开幕式')
  item(hall.id, '主持稿', {
    progress: 25, date: d(-2), endDate: d(1),
    body: '## 开场\n\n欢迎各位来宾，介绍**志愿者**。\n\n- [ ] 借话筒\n- [x] 写提纲\n\n| 时间 | 环节 |\n| --- | --- |\n| 九点 | 开场 |\n',
  }, opening)
  done(item(hall.id, '邀请嘉宾', {}, opening), 0)
  done(item(hall.id, '订场地'), 1)
  item(hall.id, '展区地图')
  item(hall.id, '讲解稿')
  const test = item(lab.id, '力学测试', { date: d(-1), endDate: d(2), progress: 35 })
  item(lab.id, '纸桥模型', { date: d(6), endDate: d(9), dependsOn: [test], priority: 2 })
  let parent: string | null = null
  for (const name of ['机器人', '底盘', '轮子', '轮毂', '螺丝', '螺丝刀', '工具箱']) parent = item(lab.id, name, {}, parent)
  const poster = item(art.id, '海报', { date: d(-3), endDate: d(-1), priority: 3 })
  item(art.id, '背景板', { date: d(3), endDate: d(5), dependsOn: [poster] })
  item(art.id, '讲解稿', { date: d(230), endDate: d(275), priority: 1 })
  item(festival.defaultSectionId!, '采购清单')
  trashItem(data, item(art.id, '旧海报'))
  trashItem(data, createSection(data, festival.id, '备用').id)
  trashItem(data, createList(data, '去年的活动').id)
  reconcile(data)
  return data
}

/** Everything on the page that a person can read or hear. */
const everything = (f: Fold) => f.page.evaluate(() => {
  const found: (string | null)[] = []
  const walk = document.createTreeWalker(document.body)
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!(node instanceof Element)) found.push(node.textContent)
    else found.push(
      ...['aria-label', 'aria-description', 'title', 'placeholder', 'alt', 'data-drop'].map((name) => (node as Element).getAttribute(name)),
      node.matches('input:not([type=checkbox]), textarea') ? (node as HTMLInputElement).value : '',
    )
  }
  return found.map((text) => text?.trim() ?? '').filter(Boolean)
})
/** Names, keys and kinds of files are the same in any language. */
const names = /\b(Fold|Markdown|English|KB|MB|https|json|png|pdf|Esc|Enter|Tab|Backspace|Ctrl|Alt|Shift)\b/g
const english = (texts: string[]) => texts.filter((text) => /[a-z]{2}/i.test(text.replace(names, '')))

/** Once `seen` is there, everything on the page has to be in Chinese. */
const reader = (f: Fold) => async (where: string, seen: Locator | string) => {
  await expect(typeof seen === 'string' ? f.page.getByText(seen).first() : seen.first(), where).toBeVisible()
  expect.soft(english(await everything(f)), 'English in: ' + where).toEqual([])
}

/** The menu bar, with everything in it. */
const menuBar = (f: Fold) => f.app.evaluate(({ Menu }) =>
  Menu.getApplicationMenu()!.items.flatMap((menu) => [menu.label, ...menu.submenu!.items.map((item) => item.label)]).filter(Boolean))

/** Settings stays open while you choose. */
async function choose(f: Fold, language: '中文' | 'English') {
  const button = f.page.locator('.settings').getByRole('button', { name: language })
  if (!(await button.isVisible())) await f.page.locator('#settings').click()
  await button.click()
  await expect(f.page.locator('html')).toHaveAttribute('lang', language === '中文' ? 'zh-CN' : 'en-US')
}

/** The app on a Chinese computer, with the library above. */
const test = base.extend<{ chinese: Fold }>({
  chinese: async ({}, use) => {
    const home = temporaryHome()
    seed(home, library())
    const fold = await Fold.open(home, undefined, 'zh-CN')
    await use(fold)
    await fold.app.close()
    rmSync(home, { recursive: true, force: true })
    expect(fold.problems).toEqual([])
  },
})
// What to look for comes from the app's own words, so another translation does not break a test.
test.beforeEach(() => setLanguage('zh'))
test.afterEach(() => setLanguage('en'))

test('中文 in Settings changes what is open at once, English brings it all back, and Fold remembers which', async () => {
  const home = temporaryHome()
  seed(home, library())
  let f = await Fold.open(home)
  const menu = await menuBar(f)
  for (const [place, go] of [
    ['Kanban, with a task', async () => { await f.side('科学节').click(); await f.row('海报').click() }],
    ['Gantt', () => f.view('Gantt')],
    ['Radial', () => f.view('Radial')],
    ['Calendar', () => f.side('Calendar').click()],
  ] as const) {
    await go()
    // What was there before still fades or slides away for a moment.
    await expect(f.page.locator('.view[inert], .panel-track[inert] .sheet')).toHaveCount(0)
    await f.page.locator('#settings').click()
    const before = await everything(f)
    await choose(f, '中文')
    expect.soft(english(await everything(f)), place).toEqual([])
    await choose(f, 'English')
    expect(await everything(f), place).toEqual(before)
    await f.page.keyboard.press('Escape')
  }
  await choose(f, '中文')
  await expect.poll(async () => english(await menuBar(f))).toEqual([])
  await choose(f, 'English')
  await expect.poll(() => menuBar(f)).toEqual(menu)
  await choose(f, '中文')
  await f.app.close()
  expect(f.problems).toEqual([])
  f = await Fold.open(home)
  await expect(f.side(tr('Inbox'))).toBeVisible()
  await expect.poll(async () => english(await menuBar(f))).toEqual([])
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
})

test('a Chinese computer opens Fold in Chinese, until you choose English', async () => {
  const home = temporaryHome()
  let f = await Fold.open(home, undefined, 'zh-CN')
  await expect(f.page.locator('h1')).toHaveText(tr('Inbox'))
  expect(english([...await everything(f), ...await menuBar(f)])).toEqual([])
  await choose(f, 'English')
  await f.app.close()
  f = await Fold.open(home, undefined, 'zh-CN')
  await expect(f.page.locator('h1')).toHaveText('Inbox')
  await expect.poll(() => menuBar(f)).toContain('New Task')
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
  expect(f.problems).toEqual([])
})

test('Inbox and Unsorted keep their names in the library, whatever language you use', async ({ empty: f }) => {
  const { page } = f
  const saved = async () => (await f.data()).sections.map((s) => s.title)
  const column = page.locator('.column-head h2')
  const rename = async (name = '') => {
    await column.dblclick()
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
  }
  await choose(f, '中文')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: tr('New list') }).click()
  await page.keyboard.type('科学节')
  await page.keyboard.press('Enter')
  await expect(column).toHaveText(tr('Unsorted'))
  // Looking at its name is not the same as changing it.
  await rename()
  expect(await saved()).toEqual(['Inbox', 'Unsorted'])
  expect((await f.data()).lists.map((l) => l.title)).toEqual(['Inbox', '科学节'])
  await rename('以后再说')
  expect(await saved()).toEqual(['Inbox', '以后再说'])
  await choose(f, 'English')
  await expect(column).toHaveText('以后再说')
})

test('the sidebar and all of its pages are in Chinese, with something in them or nothing', async ({ chinese: f }) => {
  const { page } = f
  const read = reader(f)
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await read('Inbox', f.row('买颜料'))
  await f.row('买颜料').click({ button: 'right' })
  await read('Inbox, moving a task to a list', page.locator('.inbox-menu'))
  await page.keyboard.press('Escape')
  await f.row('买颜料').hover()
  await press(tr('Add subtask to {title}', { title: '买颜料' }))
  await read('Inbox, a new subtask', page.locator('.sub-adder input'))
  await page.keyboard.press('Escape')

  await f.side(tr('Today')).click()
  await read('Today', tr('Overdue'))
  await f.side(tr('Calendar')).click()
  await read('Calendar', page.locator('.event'))
  await page.locator('.day.today .more').click()
  await read('Calendar, everything on one day', page.locator('.day-menu'))
  await page.keyboard.press('Escape')
  await press(tr('Next month'))
  await page.locator('.day:not(.dim)').nth(17).click({ position: { x: 30, y: 60 } })
  await read('Calendar, a new task in another month', page.locator('.event.drafted input'))
  await page.keyboard.press('Escape')

  await f.side(tr('Completed')).click()
  await read('Completed', '订场地')
  await press(tr('Empty'))
  await read('Completed, nothing in it', tr('Nothing completed yet'))
  await f.side(tr('Trash')).click()
  await read('Trash', tr('Column in {list}', { list: '科学节' }))
  await press(tr('Empty Trash'))
  await read('Trash, asking before it is emptied', tr('Empty Trash?'))
  await page.getByRole('dialog').getByRole('button', { name: tr('Empty Trash') }).click()
  await read('Trash, nothing in it', tr('Trash is empty'))

  await f.side('旅行').dblclick()
  await read('Sidebar, renaming a list', page.locator('.side-row.renaming input'))
  await page.keyboard.press('Escape')
  await press(tr('New list'))
  await read('Sidebar, a new list', page.locator('.side-row.new input'))
  await page.keyboard.press('Escape')
  await press(tr('Hide sidebar'))
  await read('Sidebar, hidden', page.getByRole('button', { name: tr('Show sidebar') }))
  await press(tr('Show sidebar'))
  for (const title of ['旅行', '科学节']) {
    await f.side(title).hover()
    await press(tr('Delete list {title}', { title }))
  }
  await read('Sidebar, a list deleted', tr('Deleted list “{title}”', { title: '科学节' }))
  await f.side(tr('Inbox')).click()
  await f.row('整理照片').click({ button: 'right' })
  await read('Inbox, no list to move to', tr('Create a list in the sidebar first.'))
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await read('Inbox, nothing in it', tr('Nothing in your inbox'))
  await f.side(tr('Today')).click()
  await read('Today, nothing due', tr('Nothing due today'))
})

test('Kanban and an open task are in Chinese, down to the smallest menu', async ({ chinese: f }) => {
  const { page } = f
  const read = reader(f)
  await f.side('科学节').click()
  await read('Kanban', f.row('纸桥模型'))
  await f.row('纸桥模型').click({ button: 'right' })
  await read('Kanban, the menu of a task', page.locator('.popover.menu'))
  await page.keyboard.press('Escape')
  await page.locator('.column-head h2').first().dblclick()
  await read('Kanban, renaming a column', page.locator('.column-head input'))
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: tr('1 subtask') }).click()
  await page.locator('.path-more').click()
  await read('Kanban, further down a deep branch', page.locator('.path-menu'))
  await page.keyboard.press('Escape')

  await f.row('主持稿').click()
  await read('A task', page.locator('.md-table'))
  await page.locator('.panel').evaluate((panel) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['x'], '说明书.pdf', { type: 'application/pdf' }))
    for (const type of ['dragover', 'drop']) panel.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
  })
  await read('A task, a file in its note', page.locator('.note-file'))
  await page.getByRole('button', { name: tr('Expand'), exact: true }).click()
  await read('A task, as wide as the window', page.getByRole('button', { name: tr('Shrink') }))
  await page.getByRole('button', { name: tr('Shrink') }).click()

  await f.row('开幕式').click()
  await page.getByRole('button', { name: tr('{n} completed', { n: 1 }) }).click()
  await read('A task, with finished subtasks', page.locator('.sub.done'))
  await f.row('纸桥模型').click()
  const chip = page.locator('.sheet:not([inert]) .chips button')
  await chip.nth(0).click()
  await read('A task, its dates', page.locator('.picker'))
  await page.keyboard.press('Escape')
  await chip.nth(1).click()
  await read('A task, its priority', page.locator('.menu.narrow'))
  await page.keyboard.press('Escape')
  await chip.nth(2).click()
  await read('A task, what it depends on', page.locator('.deps'))
  await page.locator('.deps input').fill('没有')
  await read('A task, no such task to depend on', tr('No match'))
  await page.keyboard.press('Escape')
  await f.side('旅行').click()
  await read('Kanban, an empty list', page.locator('.column-head h2', { hasText: tr('Unsorted') }))
  await page.locator('#first-adder').fill('订车票')
  await page.keyboard.press('Enter')
  await f.row('订车票').click()
  await chip.nth(2).click()
  await read('A task, new and the only one in its list', tr('No other tasks here'))
})

test('a link added to a note gets a Chinese name, and the rest of the note stays', async ({ chinese: f }) => {
  await f.row('买颜料').click()
  await f.page.locator('.cm-content').click()
  await f.page.keyboard.type('在这里买：')
  await f.page.keyboard.press('ControlOrMeta+Shift+K')
  await expect.poll(async () => (await f.task('买颜料')).body).toBe(`在这里买：[${tr('link')}](https://)`)
})

test('the Gantt is in Chinese in every scale, also while you draw, move and link', async ({ chinese: f }) => {
  const { page } = f
  const read = reader(f)
  const bar = (title: string) => page.locator(`[data-bar][data-title="${title}"]`)
  await f.side('科学节').click()
  await page.getByRole('button', { name: tr('Gantt') }).click()
  for (const scale of ['Week', 'Month', 'Day'] as const) {
    await page.locator('.g-corner').getByText(tr(scale), { exact: true }).click()
    await expect(page.locator('.g-track')).not.toHaveClass(/zooming/)
    await read('Gantt, by ' + scale.toLowerCase(), tr('Unscheduled'))
  }
  await page.getByTitle(tr('Hide Unscheduled')).click()
  await read('Gantt, without the tray', page.getByTitle(tr('Show Unscheduled')))

  const now = await f.box(page.locator('.g-line.now'))
  const free = await f.box(page.locator('.g-name.add').first())
  await f.drag({ x: now.cx, y: free.cy }, { x: now.cx + 120, y: free.cy }, () => read('Gantt, drawing a new task', page.locator('.g-bar.drafted .g-tip')))
  await read('Gantt, naming a new task', page.locator('.g-field input'))
  await page.keyboard.press('Escape')
  const from = await f.box(bar('主持稿'))
  await page.mouse.move(from.cx, from.cy)
  await f.drag({ x: from.right + 8, y: from.cy }, { x: from.right + 80, y: from.cy + 60 }, () => read('Gantt, linking two tasks', page.locator('.g-hint')))
  const cut = page.getByRole('button', { name: tr('Remove dependency of {title}', { title: '纸桥模型' }) })
  const at = await f.box(cut)
  await page.mouse.move(at.cx, at.cy)
  await expect(cut).toHaveClass(/near/)
  await read('Gantt, about to unlink two tasks', cut)
  await page.mouse.click(at.cx, at.cy)
  await read('Gantt, two tasks unlinked', tr('Dependency removed'))
  await page.locator('.g-scroll').evaluate((el) => el.scrollBy(3000, 0))
  await read('Gantt, far from today', page.locator('.g-today'))
})

test('the wheel is in Chinese, and so is whatever you add to it', async ({ chinese: f }) => {
  const { page } = f
  const read = reader(f)
  const slice = (title: string) => page.locator(`.slice[aria-label^="${title},"] text`)
  /** Where it is once the wheel stands still. */
  const still = async (target: Locator) => {
    await page.waitForTimeout(400)
    for (let last = { x: NaN, y: NaN }; ;) {
      const { cx: x, cy: y } = await f.box(target)
      if (x === last.x && y === last.y) return last
      last = { x, y }
      await page.waitForTimeout(100)
    }
  }
  const press = async (target: Locator, clickCount = 1) => {
    const { x, y } = await still(target)
    await page.mouse.click(x, y, { clickCount })
  }
  const crumbs = page.locator('.sheet:not([inert]) .crumbs')
  await f.side('科学节').click()
  await page.getByRole('button', { name: tr('Radial') }).click()
  await read('Radial', slice('纸桥模型'))
  await press(page.locator('.hub .disc'))
  await read('Radial, the list', crumbs.filter({ hasText: tr('List') }))
  await press(slice('展厅'))
  await read('Radial, a column', crumbs.filter({ hasText: tr('Column in {list}', { list: '科学节' }) }))
  const named = page.locator('.sheet:not([inert]) .panel-name')
  for (const [text, what] of [['Add {what} beside', 'column'], ['Add {what} inside', 'task'], ['Add {what} inside', 'subtask']] as const) {
    const button = page.locator('.radial').getByRole('button', { name: tr(text, { what: tr(what) }), exact: true })
    const { x, y } = await still(button)
    await page.mouse.move(x, y)
    await read(`Radial, adding a ${what}`, page.locator('.arc-button:hover'))
    await page.mouse.click(x, y)
    await expect(named).toHaveValue(tr('Untitled {what}', { what: tr(what) }))
    await page.keyboard.press('Enter')
  }
  await read('Radial, after adding them', named)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  for (const title of ['海报', '纸桥模型']) {
    const { x, y } = await still(slice(title))
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(x, y)
    await page.keyboard.up('ControlOrMeta')
  }
  const { x, y } = await still(slice('海报'))
  await f.drag({ x, y }, { x: x - 40, y: y + 30 }, () => read('Radial, dragging two tasks', page.locator('.ghost.tag', { hasText: someTasks(2) })))
  await page.keyboard.press('Escape')
  await press(slice('机器人'), 2)
  await expect(page.locator('.hub', { hasText: '机器人' })).toBeVisible()
  await page.mouse.move(...Object.values(await still(slice('底盘'))) as [number, number])
  await read('Radial, a branch in the middle', page.locator('.tip.on'))
})

test('search, a quick new task and several tasks at once are in Chinese, with every message about them', async ({ chinese: f }) => {
  const { page } = f
  const read = reader(f)
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('稿')
  await read('Search', page.locator('.palette-results button'))
  await page.keyboard.type('没有')
  await read('Search, no results', tr('No results'))
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+n')
  await read('Quick add', page.getByPlaceholder(tr('New task')))
  await page.keyboard.type('记账')
  await page.keyboard.press('Enter')
  const says = (text: string) => page.getByRole('status').getByText(text, { exact: true })
  await read('Message, a task added', says(tr('Added to {place}', { place: tr('Inbox') })))

  const tasks = someTasks(2)
  const elsewhere = `旅行 · ${tr('Unsorted')}`
  const pick = async (...titles: string[]) => { for (const title of titles) await f.row(title).locator('.title').click(mark) }
  const act = (name: string) => page.getByRole('toolbar').getByRole('button', { name, exact: true }).click()
  await pick('记账', '买颜料')
  await act(tr('Date'))
  await read('Several tasks, their date', page.locator('.batch-dates'))
  await page.getByRole('button', { name: tr('Remove dates') }).click()
  await read('Message, dates changed', says(tr('Updated {tasks}', { tasks })))
  await pick('记账', '买颜料')
  await act(tr('Move'))
  await read('Several tasks, where to move them', page.locator('.places'))
  await page.locator('.places').getByRole('button', { name: '美术' }).click()
  await read('Message, moved to a column', says(tr('Moved {tasks}', { tasks })))
  await pick('借投影仪', '打印门票')
  const { x, cy } = await f.box(f.row('借投影仪'))
  await f.drag({ x: x + 120, y: cy }, { x: x + 160, y: cy + 5 }, () => read('Several tasks, dragging them', page.locator('.ghost.tag', { hasText: tasks })))
  await f.row('借投影仪').click({ button: 'right' })
  await read('Several tasks, moving them to a list', page.locator('.inbox-menu', { hasText: tr('Move {tasks} to', { tasks }) }))
  await page.locator('.inbox-menu').getByRole('button', { name: '旅行' }).click()
  await read('Message, several moved to a list', says(tr('Moved {tasks} to {place}', { tasks, place: elsewhere })))
  await f.row('订午餐').click({ button: 'right' })
  await page.locator('.inbox-menu').getByRole('button', { name: '旅行' }).click()
  await read('Message, moved to a list', says(tr('Moved to {place}', { place: elsewhere })))

  await f.side('科学节').click()
  await pick('记账', '买颜料')
  await f.row('记账').click({ button: 'right' })
  await read('Several tasks, their menu', page.locator('.places-list'))
  await page.keyboard.press('Escape')
  await act(tr('Duplicate'))
  await read('Message, several duplicated', says(tr('Duplicated {tasks}', { tasks })))
  await pick(tr('{title} copy', { title: '记账' }), tr('{title} copy', { title: '买颜料' }))
  await act(tr('Delete'))
  await read('Message, several deleted', says(tr('Deleted {tasks}', { tasks })))
  await pick('记账', '买颜料')
  await act(tr('Complete'))
  await read('Message, several completed', says(tr('Completed {tasks}', { tasks })))
  await f.row('海报').focus()
  await page.keyboard.press('ControlOrMeta+d')
  await read('Message, a task duplicated', says(tr('Duplicated task')))
  await page.keyboard.press('Escape')
  await f.row('海报').getByRole('button', { name: tr('Delete {title}', { title: '海报' }) }).click()
  await read('Message, a task deleted', says(tr('Deleted “{title}”', { title: '海报' })))
  await f.row('背景板').getByRole('checkbox').click()
  await read('Message, a task completed', says(tr('Completed')))
  await page.locator('.column', { hasText: '展厅' }).hover()
  await page.getByRole('button', { name: tr('Delete column {title}', { title: '展厅' }) }).click()
  await read('Message, a column deleted', says(tr('Deleted column “{title}”', { title: '展厅' })))

  await f.side(tr('Completed')).click()
  await f.row('背景板').getByRole('checkbox').click()
  await read('Message, a task moved back', says(tr('Moved back to your list')))
  await pick('记账', '买颜料')
  await act(tr('Reopen'))
  await read('Message, several reopened', says(tr('Reopened {tasks}', { tasks })))
  await f.side('科学节').click()
  await page.getByRole('button', { name: tr('Gantt') }).click()
  const bar = (title: string) => page.locator(`[data-bar][data-title="${title}"]`)
  for (const title of ['力学测试', '纸桥模型']) await bar(title).click(mark)
  const { cx, cy: y } = await f.box(bar('力学测试'))
  await f.drag({ x: cx, y }, { x: cx + 80, y })
  await read('Message, days moved', says(tr('Moved scheduled tasks')))
})

test('Settings and everything behind it is in Chinese, and so are the system’s own windows', async ({ chinese: f }) => {
  const { page } = f
  const read = reader(f)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const open = async (name: string) => {
    await page.locator('#settings').click()
    await page.locator('.settings').getByRole('button', { name }).click()
  }
  /** Chooses this in the system's window, and tells what the window said. */
  const answer = (file: string) => f.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = (async (_: unknown, { title, buttonLabel, filters }: Electron.OpenDialogOptions) => {
      Object.assign(globalThis, { said: [title, buttonLabel, ...(filters ?? []).map((kind) => kind.name)] })
      return { canceled: false, filePaths: [file] }
    }) as typeof dialog.showOpenDialog
  }, file)
  const said = () => f.app.evaluate(() => (globalThis as unknown as { said: string[] }).said)

  await page.locator('#settings').click()
  await read('Settings', page.locator('.settings'))
  await page.keyboard.press('Escape')
  await open(tr('Walkthrough'))
  await read('Walkthrough', page.locator('.chapter'))
  await page.keyboard.press('Escape')

  await open(tr('Keyboard shortcuts'))
  await read('Keyboard shortcuts', tr('Click a shortcut to change it.'))
  await page.getByRole('searchbox').fill(tr('Undo'))
  await expect(page.locator('[data-command]')).toHaveText([new RegExp(tr('Undo'))])
  await page.getByRole('searchbox').fill('没有')
  await read('Keyboard shortcuts, no such action', tr('No matching actions'))
  await page.getByRole('searchbox').fill('')
  await button(tr('Edit {action}', { action: tr('New task') })).click()
  await read('Keyboard shortcuts, recording', tr('Esc cancels recording.'))
  for (const key of ['ControlOrMeta+k', 'ControlOrMeta+c', 'j', 'Home']) {
    await page.keyboard.press(key)
    await read(`Keyboard shortcuts, not ${key.split('+').at(-1)}`, page.getByRole('alert'))
  }
  await page.keyboard.press('ControlOrMeta+j')
  await read('Keyboard shortcuts, a changed one', button(tr('Reset {action}', { action: tr('New task') })))
  await button(tr('Done')).click()

  await open(tr('Restore backup…'))
  await read('Backups, none yet', tr('No backups yet. Fold keeps up to 24 previous versions as you work.'))
  const folder = path.join(f.home, '导出')
  mkdirSync(folder)
  writeFileSync(path.join(folder, 'Fold.json'), '{"version":2}')
  await answer(path.join(folder, 'Fold.json'))
  await button(tr('Choose exported library…')).click()
  await read('Backups, the wrong file', page.getByRole('alert'))
  expect(english(await said())).toEqual([])
  await page.keyboard.press('Escape')
  writeFileSync(path.join(f.home, 'Library/Backups/Fold-2026-04-30T09-00-00.000Z.json'), JSON.stringify(library()))
  await open(tr('Restore backup…'))
  await read('Backups', page.locator('.backup-entry'))
  await page.locator('.backup-entry').click()
  await read('Backups, what is in one', page.locator('.stats'))
  await button(tr('Restore backup')).click()
  await read('Message, a backup restored', tr('Backup restored'))
  await answer(folder)
  await open(tr('Export a copy…'))
  await read('Message, a copy exported', tr('Exported'))
  expect(english(await said())).toEqual([])
})

test('what goes wrong is told in Chinese, and so is the question when you quit without saving', async ({ chinese: f }) => {
  const { page } = f
  const read = reader(f)
  const press = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  await f.side(tr('Trash')).click()
  const damaged = path.join(f.home, 'Library/Backups/Fold-2026-01-01T00-00-00.000Z.json')
  writeFileSync(damaged, 'x')
  await press(tr('Empty Trash'))
  await page.getByRole('dialog').getByRole('button', { name: tr('Empty Trash') }).click()
  await read('Message, Trash left as it was', page.getByRole('status').getByText(path.basename(damaged)))
  rmSync(damaged)

  await press(tr('Restore'))
  await f.task('旧海报')
  // Nothing can be saved with these in the way.
  const files = ['Fold.session.sqlite-journal', 'Fold.json'].map((name) => path.join(f.home, 'Library', name))
  rmSync(files[1])
  for (const file of files) mkdirSync(file)
  await press(tr('Restore'))
  const alert = page.getByRole('alert')
  await read('A change that could not be saved', alert)
  // Playwright would answer the question by itself.
  page.on('dialog', () => {})
  await f.app.evaluate(({ app, dialog }) => {
    dialog.showMessageBoxSync = ((_: unknown, { message, detail, buttons }: Electron.MessageBoxSyncOptions) => {
      Object.assign(globalThis, { said: [message, detail, ...buttons!] })
      return 0
    }) as typeof dialog.showMessageBoxSync
    setTimeout(() => app.quit())
  })
  const said = () => f.app.evaluate(() => (globalThis as unknown as { said?: string[] }).said ?? [])
  await expect.poll(said).toHaveLength(4)
  expect(english(await said())).toEqual([])
  for (const file of files) rmdirSync(file)
  await press(tr('Try again'))
  await expect(alert).toHaveCount(0)
})

test('a library that can’t be opened is reported in the language you chose, with a way back', async () => {
  const home = temporaryHome()
  seed(home, library())
  let f = await Fold.open(home)
  await choose(f, '中文')
  await f.app.close()
  writeFileSync(path.join(home, 'Library/Backups/Fold-2026-04-30T09-00-00.000Z.json'), JSON.stringify(library()))
  writeFileSync(path.join(home, 'Library/Fold.json'), '{"version":1,"lists":[')
  f = await Fold.open(home)
  const read = reader(f)
  await read('A library that can’t be opened', tr('Couldn’t open your library'))
  await expect.soft.poll(async () => english(await menuBar(f)), 'the menu bar').toEqual([])
  await f.page.getByRole('button', { name: tr('Restore backup…') }).click()
  await f.page.locator('.backup-entry').first().click()
  await read('A library that can’t be opened, restoring a backup', f.page.locator('.stats'))
  await f.page.getByRole('button', { name: tr('Restore backup'), exact: true }).click()
  await expect(f.side('科学节')).toBeVisible()
  await f.app.close()
  rmSync(home, { recursive: true, force: true })
  expect(f.problems).toEqual([])
})
