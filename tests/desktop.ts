import { _electron as electron, expect, test as base, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Data, Task } from '../src/model'
import { readStored } from '../desktop/session'
import { example } from './example'

/** The real app on a throwaway library. It never touches yours. */
export class Fold {
  problems: string[] = []
  constructor(readonly app: ElectronApplication, readonly page: Page, readonly home: string) {
    page.setDefaultTimeout(4000)
    page.on('pageerror', (e) => this.problems.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') this.problems.push(m.text()) })
  }

  /** `system` is the language of the computer, whatever yours is set to. */
  static async open(home: string, size: [number, number] | null = [1440, 900], system = 'en-US') {
    const packaged = process.env.FOLD_APP
    const args = ['--disable-audio-output', '--lang=' + system]
    const app = await electron.launch({
      ...(packaged
        ? { executablePath: path.resolve(packaged), args }
        : { args: [...args, path.resolve(process.env.FOLD_MAIN || 'out/main.cjs')] }),
      env: { ...process.env, FOLD_TEST_HOME: home },
      timeout: 20000,
    })
    const page = await app.firstWindow()
    await page.waitForSelector('.app, .trouble')
    const fold = new Fold(app, page, home)
    if (size) await fold.resize(...size)
    return fold
  }

  resize(w: number, h: number) {
    return this.app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h] as const)
  }

  /** What is actually on disk. Read SQLite or the clean JSON checkpoint independently of the renderer. */
  async data(): Promise<Data> {
    // Whatever is asked of the storage waits its turn, so this comes back once the save before it is done.
    await this.page.evaluate(() => new Promise((done) => setTimeout(done, 230)).then(() => window.fold!.backups()))
    return readStored(path.join(this.home, 'Library'), true)!
  }
  async task(title: string): Promise<Task> {
    const found = (await this.data()).tasks.filter((t) => t.title === title)
    expect(found, `one task called ${title}`).toHaveLength(1)
    return found[0]
  }
  /** Titles inside a column or a task, in order. */
  async order(parent: string) {
    const d = await this.data()
    const section = d.sections.find((s) => s.title === parent)
    const task = d.tasks.find((t) => t.title === parent)
    return d.tasks
      .filter((t) => !t.deletedAt && !t.doneAt && (section ? t.sectionId === section.id && !t.parentId : t.parentId === task!.id))
      .map((t) => t.title)
  }

  side(name: string) { return this.page.locator('.side-row', { hasText: name }).first() }
  row(title: string) { return this.page.locator(`[data-row][aria-label="${title}"]`) }
  view(name: 'Kanban' | 'Gantt' | 'Radial') { return this.page.getByRole('button', { name, exact: true }).click() }
  async box(target: Locator) {
    const b = await target.boundingBox()
    expect(b).not.toBeNull()
    return { ...b!, cx: b!.x + b!.width / 2, cy: b!.y + b!.height / 2, right: b!.x + b!.width, bottom: b!.y + b!.height }
  }
  /**
   * True where a real press would move the window instead of reaching the page.
   * Simulated clicks skip this layer, so it is worked out the way Electron does it:
   * every marked area is applied in page order, and a later one covers an earlier one.
   */
  movesWindow(at: { x: number; y: number }) {
    return this.page.evaluate(({ x, y }) => {
      let moves = false
      for (const el of document.querySelectorAll('*')) {
        const region = getComputedStyle(el).getPropertyValue('-webkit-app-region')
        if (region !== 'drag' && region !== 'no-drag') continue
        const b = el.getBoundingClientRect()
        if (x >= b.left && x < b.right && y >= b.top && y < b.bottom) moves = region === 'drag'
      }
      return moves
    }, at)
  }
  /** A real press, a drag in small steps, and a release. */
  async drag(from: { x: number; y: number }, to: { x: number; y: number }, during?: () => Promise<void>) {
    const { mouse } = this.page
    await mouse.move(from.x, from.y)
    await mouse.down()
    for (let i = 1; i <= 8; i++) await mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8)
    await mouse.move(to.x, to.y)
    await during?.()
    await mouse.up()
  }
}

export function seed(home: string, data: Data) {
  mkdirSync(path.join(home, 'Library'), { recursive: true })
  writeFileSync(path.join(home, 'Library', 'Fold.json'), JSON.stringify(data))
}
export const temporaryHome = () => mkdtempSync(path.join(tmpdir(), 'fold-test-'))

/** `fold` opens the example list; `empty` opens a brand new library. */
export const test = base.extend<{ fold: Fold; empty: Fold }>({
  fold: async ({}, use) => {
    const home = temporaryHome()
    seed(home, example().data)
    const fold = await Fold.open(home)
    await fold.side('Science Festival').click()
    await use(fold)
    await fold.app.close()
    rmSync(home, { recursive: true, force: true })
    expect(fold.problems).toEqual([])
  },
  empty: async ({}, use) => {
    const home = temporaryHome()
    const fold = await Fold.open(home)
    await use(fold)
    await fold.app.close()
    rmSync(home, { recursive: true, force: true })
    expect(fold.problems).toEqual([])
  },
})
export { expect }
