import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Resvg } from '@resvg/resvg-js'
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

/** Rounded corners, window buttons and a soft shadow on a transparent ground, for the README and the guide. */
function framed(png: Buffer, [w, h]: [number, number], theme: 'dark' | 'light') {
  const [side, top, below] = [28, 18, 38]
  const scale = png.readUInt32BE(16) / w
  const lights = ['#ff5f57', '#febc2e', '#28c840'].map((c, i) => `<circle cx="${24 + i * 20}" cy="26" r="6" fill="${c}"/>`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-side} ${-top} ${w + side * 2} ${h + top + below}">
    <defs>
      <clipPath id="window"><rect width="${w}" height="${h}" rx="12"/></clipPath>
      <filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="10"/></filter>
    </defs>
    <rect y="10" width="${w}" height="${h}" rx="12" fill="#000" opacity="${theme === 'dark' ? 0.45 : 0.2}" filter="url(#soft)"/>
    <g clip-path="url(#window)"><image width="${w}" height="${h}" href="data:image/png;base64,${png.toString('base64')}"/>${lights.join('')}</g>
    <rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="11.5" fill="none" stroke="${theme === 'dark' ? '#fff' : '#000'}" stroke-opacity=".14"/>
  </svg>`
  return new Resvg(svg, { fitTo: { mode: 'width', value: Math.round((w + side * 2) * scale) } }).render().asPng()
}

/** Show the same project in all three views, dark and light, on the day of the walkthrough. */
async function guide(theme: 'dark' | 'light', size: [number, number] = [1290, 800]) {
  const home = temporaryHome()
  const { library } = opening()
  const task = (title: string) => library.tasks.find((t) => t.title === title)!
  task('Film day one').dependsOn = [task('Find locations').id]
  task('Rough cut').dependsOn = [task('Film day two').id]
  task('Color and sound').dependsOn = [task('Rough cut').id]
  seed(home, library)
  const fold = await Fold.open(home, size)
  const { page } = fold
  try {
    await page.clock.setFixedTime(new Date(2027, 2, 10, 12))
    await page.reload()
    await fold.side('Settings').click()
    await page.getByRole('button', { name: theme === 'dark' ? 'Dark' : 'Light', exact: true }).click()
    await page.keyboard.press('Escape')
    await fold.side('Short film').click()
    await page.getByRole('button', { name: 'Hide sidebar' }).click()
    for (const view of ['Kanban', 'Radial', 'Gantt'] as const) {
      await fold.view(view)
      await page.mouse.move(1, 1)
      await page.waitForTimeout(650)
      writeFileSync(path.join(folder, `${view.toLowerCase()}-${theme}.png`), framed(await page.screenshot(), size, theme))
    }
  } finally {
    await fold.app.close()
    rmSync(home, { recursive: true, force: true })
  }
}

// `npm run screens -- <folder> guide` takes only the pictures for the README and the guide.
const every = process.argv[3] === 'guide' ? [] : [tour('dark', [1440, 900]), tour('light', [1440, 900]), tour('dark', [860, 580])]
await Promise.all([...every, guide('dark'), guide('light')])
console.log('Saved to ' + folder)
