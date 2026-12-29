import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sessionFile } from '../desktop/session'
import { expect, Fold, seed, temporaryHome, test } from './desktop'
import { example } from './example'

test('a forced exit reopens committed edits and a clean quit includes the final keystroke', async () => {
  const home = temporaryHome()
  const root = join(home, 'Library')
  seed(home, example().data)
  let fold: Fold | undefined
  try {
    fold = await Fold.open(home)
    await fold.side('Science Festival').click()
    await fold.row('Colors').click()
    await fold.page.locator('.note').click()
    await fold.page.keyboard.type('This survived')
    expect((await fold.task('Colors')).body).toBe('This survived')
    expect(existsSync(sessionFile(root))).toBe(true)
    const stopped = fold.app.waitForEvent('close')
    fold.app.process().kill('SIGKILL')
    await stopped
    fold = undefined
    expect(existsSync(sessionFile(root))).toBe(true)
    fold = await Fold.open(home)
    await fold.side('Science Festival').click()
    await fold.row('Colors').click()
    await expect(fold.page.locator('.cm-content')).toContainText('This survived')
    await fold.page.locator('.note').click()
    await fold.page.keyboard.type(' and so did this')
    await fold.app.close()
    fold = undefined
    expect(existsSync(sessionFile(root))).toBe(false)
    const json = JSON.parse(readFileSync(join(root, 'Fold.json'), 'utf8'))
    expect(json.tasks.find((t: { title: string }) => t.title === 'Colors').body).toBe('This survived and so did this')
  } finally {
    await fold?.app.close()
    rmSync(home, { recursive: true, force: true })
  }
})
