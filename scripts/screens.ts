import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { Fold, seed, temporaryHome } from '../tests/desktop'
import { example } from '../tests/example'
import { opening } from './tour/story'

/** Pictures of every screen, taken in the real app with a made-up library. */
const folder = path.resolve(process.argv[2] ?? '.cache/screens')
mkdirSync(folder, { recursive: true })

async function tour(theme: 'dark' | 'light', size: [number, number]) {
  const home = temporaryHome()
  seed(home, example().data)
  const fold = await Fold.open(home, size)
  const { page } = fold
  const shot = async (name: string, wait = 550) => {
    await page.mouse.move(1, 1)
    await page.waitForTimeout(wait)
    await page.screenshot({ path: path.join(folder, `${theme}-${size[0]}-${name}.png`), scale: 'css' })
  }
  try {
    await fold.side('Settings').click()
    await page.getByRole('button', { name: theme === 'dark' ? 'Dark' : 'Light', exact: true }).click()
    await shot('settings')
    await page.keyboard.press('Escape')
    await fold.side('Science Festival').click()
    await shot('kanban')
    await fold.row('Linear Algebra').click()
    await shot('task')
    await page.keyboard.press('Escape')
    await fold.row('Colors').click({ modifiers: ['ControlOrMeta'] })
    await fold.row('Values').click({ modifiers: ['ControlOrMeta'] })
    await page.getByRole('toolbar', { name: 'Selected tasks' }).getByRole('button', { name: 'Move' }).click()
    await shot('move')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await fold.view('Gantt')
    await shot('gantt')
    await fold.view('Radial')
    await shot('radial')
    const slice = await fold.box(page.locator('.slice[aria-label^="Values,"] text'))
    await page.mouse.click(slice.cx, slice.cy)
    await shot('radial-task', 800)
    await page.keyboard.press('Escape')
    await fold.side('Today').click()
    await shot('today')
    await fold.side('Calendar').click()
    await shot('calendar')
    await fold.side('Science Festival').click()
    await fold.view('Kanban')
    await page.getByRole('checkbox', { name: 'Complete Colors' }).click()
    await page.waitForTimeout(700)
    await fold.row('Composition').hover()
    await page.getByRole('button', { name: 'Delete Composition' }).click()
    await fold.side('Completed').click()
    await shot('completed')
    await fold.side('Trash').click()
    await shot('trash')
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('math')
    await shot('search')
  } finally {
    await fold.app.close()
    rmSync(home, { recursive: true, force: true })
  }
}

/** Show the same project in all three views on the day of the walkthrough. */
async function guide() {
  const home = temporaryHome()
  const { library } = opening()
  const task = (title: string) => library.tasks.find((t) => t.title === title)!
  task('Film day one').dependsOn = [task('Find locations').id]
  task('Rough cut').dependsOn = [task('Film day two').id]
  task('Color and sound').dependsOn = [task('Rough cut').id]
  seed(home, library)
  const fold = await Fold.open(home, [1544, 820])
  const { page } = fold
  try {
    await page.clock.setFixedTime(new Date(2027, 2, 10, 12))
    await page.reload()
    await fold.side('Settings').click()
    await page.getByRole('button', { name: 'Dark', exact: true }).click()
    await page.keyboard.press('Escape')
    await fold.side('Short film').click()
    for (const view of ['Kanban', 'Radial', 'Gantt'] as const) {
      if (view === 'Gantt') {
        await fold.resize(1526, 820)
        await fold.side('Settings').click()
        await page.getByRole('button', { name: 'Light', exact: true }).click()
        await page.keyboard.press('Escape')
      }
      await fold.view(view)
      await page.mouse.move(1, 1)
      await page.waitForTimeout(650)
      await page.screenshot({ path: path.join(folder, view.toLowerCase() + '.png'), scale: 'css' })
    }
  } finally {
    await fold.app.close()
    rmSync(home, { recursive: true, force: true })
  }
}

await Promise.all([tour('dark', [1440, 900]), tour('light', [1440, 900]), tour('dark', [860, 580]), guide()])
console.log('Saved to ' + folder)
