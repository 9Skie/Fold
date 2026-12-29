import { INBOX, dateKey } from '../src/model'
import { blank, createList, createTask } from '../src/operations'
import { expect, seed, test } from './desktop'

const right = { button: 'right' } as const

test('Today reveals a nested task in Kanban without changing the saved list view', async ({ fold: f }) => {
  const { page } = f
  for (const title of ['Robot build', 'Math Review', 'DIY'])
    await page.getByRole('button', { name: 'Collapse ' + title, exact: true }).click()
  await f.view('Radial')
  await f.side('Today').click()
  const before = await f.data()
  await f.row('Calculus').click({ modifiers: ['ControlOrMeta'] })
  await f.row('Linear Algebra').locator('.title').click(right)
  await expect(f.side('Science Festival')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Kanban', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(f.row('Linear Algebra')).toBeFocused()
  await expect(f.row('Linear Algebra')).toBeInViewport()
  await expect(f.row('Linear Algebra')).toHaveAttribute('data-revealed', '')
  await expect(page.getByRole('button', { name: 'Expand Robot build' })).toBeVisible()
  await expect(page.locator('.selection-bar, .note, [role=dialog]')).toHaveCount(0)
  expect(await f.data()).toEqual(before)
  await page.keyboard.press('ArrowDown')
  await expect(f.row('Calculus')).toBeFocused()
  await expect(f.row('Linear Algebra')).not.toHaveAttribute('data-revealed')
  await f.side('Today').click()
  await f.side('Science Festival').click()
  await expect(page.getByRole('button', { name: 'Radial', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('Calendar scrolls both axes to the correct card even with duplicate titles', async ({ empty: f }) => {
  const data = blank()
  const list = createList(data, 'Plans', Array.from({ length: 8 }, (_, i) => 'Column ' + i))
  list.view = 'gantt'
  const last = data.sections.at(-1)!.id
  data.tasks.push(createTask(data.sections[1].id, 'Read'))
  for (let i = 0; i < 60; i++) data.tasks.push(createTask(last, 'Item ' + i))
  const target = createTask(last, 'Read', null, { date: dateKey() })
  data.tasks.push(target)
  seed(f.home, data)
  await f.page.reload()
  await f.side('Calendar').click()
  await f.page.locator('.event', { hasText: 'Read' }).first().click(right)
  const card = f.page.locator(`.board [data-row="${target.id}"]`)
  await expect(card).toBeFocused()
  await expect(card).toBeInViewport({ ratio: 0.95 })
  await expect(f.page.locator('.board [data-revealed]')).toHaveCount(1)
  await f.view('Gantt')
  await expect(f.page.getByRole('button', { name: 'Gantt', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await f.data()).toEqual(data)
})

test('a dated Inbox task jumps home from Today and its move menu handles an empty list collection', async ({ empty: f }) => {
  const { page } = f
  await f.side('Today').click()
  await page.getByRole('textbox', { name: 'Add task for today' }).fill('Run errands')
  await page.keyboard.press('Enter')
  await f.row('Run errands').click(right)
  await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
  const row = f.row('Run errands')
  await expect(row).toBeFocused()
  await row.click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Run errands')
  await row.click(right)
  const move = page.getByRole('dialog', { name: 'Move to list' })
  await expect(move).toContainText('Create a list in the sidebar first.')
  await expect(move.getByRole('button')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: 'Add task to Inbox' }).focus()
  await row.click({ ...right, modifiers: ['Shift'] })
  await expect(move).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[role=dialog]')).toHaveCount(0)
  expect((await f.task('Run errands')).priority).toBe(0)
})

test('right-clicking Calendar overflow entries reveals the task in Inbox', async ({ empty: f }) => {
  const data = blank()
  for (let i = 0; i < 15; i++) data.tasks.push(createTask(INBOX, 'Meeting ' + i, null, { date: dateKey() }))
  seed(f.home, data)
  await f.page.reload()
  await f.side('Calendar').click()
  await f.page.locator('.day.today .more').click()
  await f.page.locator('.day-menu .menu-item', { hasText: 'Meeting 14' }).click(right)
  await expect(f.side('Inbox')).toHaveAttribute('aria-current', 'page')
  await expect(f.row('Meeting 14')).toBeFocused()
  await expect(f.page.locator('[role=dialog]')).toHaveCount(0)
  expect(await f.data()).toEqual(data)
})

test('the jump leaves the Kanban menu available and an explicit view choice sticks', async ({ fold: f }) => {
  const { page } = f
  await f.view('Gantt')
  await f.side('Today').click()
  await f.row('Linear Algebra').click(right)
  await expect(f.row('Linear Algebra')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Linear Algebra')
  await page.keyboard.press('Escape')
  await f.row('Linear Algebra').locator('.title').click(right)
  const menu = page.getByRole('dialog', { name: 'Actions for Linear Algebra' })
  await menu.getByRole('button', { name: 'Low', exact: true }).click()
  expect((await f.task('Linear Algebra')).priority).toBe(1)
  await f.view('Kanban')
  await f.side('Today').click()
  await f.side('Science Festival').click()
  await expect(page.getByRole('button', { name: 'Kanban', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('the whole card stays in view as the details panel closes in a narrow window', async ({ fold: f }) => {
  await f.resize(860, 580)
  await f.side('Today').click()
  await f.row('Calculus').click()
  const panel = f.page.locator('.panel-track')
  await expect(panel).toHaveCSS('width', '380px')
  await f.row('Linear Algebra').locator('.title').click(right)
  await expect(panel).toHaveCSS('width', '0px')
  const card = f.row('Linear Algebra')
  await expect(card).toBeFocused()
  await expect(card).toBeInViewport({ ratio: 0.99 })
})

test('right-clicking in Today and Calendar has the same visible crossfade as switching lists', async ({ fold: f }) => {
  const { page } = f
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const transition = async (start: () => Promise<unknown>) => {
    await expect(page.locator('.view')).toHaveCount(1)
    await page.evaluate(() => {
      const stage = document.querySelector<HTMLElement>('.stage')!
      delete stage.dataset.transition
      const record = (event: AnimationEvent) => {
        const view = event.target as HTMLElement
        if (!view.matches('.view:not([inert])')) return
        stage.removeEventListener('animationstart', record)
        const old = stage.querySelector('.view[inert]')
        const style = getComputedStyle(view)
        const timing = [style.animationName, style.animationDuration, style.animationTimingFunction]
        const sample = () => {
          if (old?.isConnected && Number(getComputedStyle(old).zIndex) < 0 &&
            Number(style.opacity) > 0.05 && Number(style.opacity) < 0.95) {
            stage.dataset.transition = timing.join(' ')
          } else if (Number(style.opacity) < 1) requestAnimationFrame(sample)
        }
        sample()
      }
      stage.addEventListener('animationstart', record)
    })
    await start()
    await expect(page.locator('.stage')).toHaveAttribute('data-transition', /^fade /)
    return page.locator('.stage').getAttribute('data-transition')
  }
  const normal = await transition(() => f.side('Inbox').click())
  await f.side('Today').click()
  expect(await transition(() => f.row('Calculus').locator('.title').click(right))).toBe(normal)
  await expect(f.row('Calculus')).toBeFocused()
  await f.side('Calendar').click()
  expect(await transition(() => page.locator('.event', { hasText: 'Calculus' }).first().click(right))).toBe(normal)
  await expect(f.row('Calculus')).toBeFocused()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await f.side('Today').click()
  await f.row('Calculus').click(right)
  await expect(f.row('Calculus')).toBeFocused()
  await expect(page.locator('.view:not([inert])')).toHaveCSS('animation-duration', '0.001s')
})
