import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './desktop'
import { example } from './example'

const windows = process.platform === 'win32'
const mod = windows ? 'Ctrl+' : '⌘'

async function shortcuts(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('the selection gestures are searchable in Settings and follow the configured Undo key', async ({ fold: f }) => {
  const box = await shortcuts(f.page)
  const help = box.getByRole('region', { name: 'Selecting multiple tasks' })
  await expect(help).toContainText(windows ? 'Ctrl-click' : '⌘-click')
  await box.getByRole('button', { name: 'Edit Undo' }).click()
  await f.page.keyboard.press('ControlOrMeta+u')
  await box.getByRole('searchbox').fill('bulk')
  await expect(help).toContainText(mod + 'U undoes')
  await expect(box.getByText('No matching actions')).toHaveCount(0)
  await box.getByRole('button', { name: 'Reset all' }).click()
  await expect(help).toContainText(mod + 'Z undoes')
})

test('the walkthrough plays from Settings as often as you like, and goes straight to a section', async ({ fold: f }) => {
  const { page } = f
  const film = page.locator('.walkthrough video')
  const now = () => film.evaluate((v: HTMLVideoElement) => ({ at: v.currentTime, paused: v.paused, muted: v.muted, sound: v.volume, error: v.error?.message }))
  for (let round = 0; round < 2; round++) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: /^Walkthrough/ }).click()
    await expect.poll(async () => (await now()).at).toBeGreaterThan(0.1)
    await expect(page.locator('.walkthrough-keys')).toHaveCount(windows ? 1 : 0)
    expect(await now()).toMatchObject({ paused: false, muted: false, sound: 1, error: undefined })
    expect((await now()).at).toBeLessThan(5)
    await page.keyboard.press('Space')
    expect((await now()).paused).toBe(true)
    await page.getByRole('button', { name: 'Gantt', exact: true }).last().click()
    await expect(page.locator('.chapter[aria-current]')).toHaveText('Gantt')
    const { at } = await now()
    expect(at).toBeGreaterThan(20)
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowLeft')
    expect((await now()).at).toBeLessThan(at - 3)
    await page.getByRole('button', { name: 'Sound off' }).click()
    expect((await now()).muted).toBe(true)
    await page.keyboard.press('Escape')
    await expect(page.locator('.walkthrough')).toHaveCount(0)
  }
  // Nothing underneath it moved.
  await expect(page.locator('h1')).toHaveText('Science Festival')
  await expect(page.getByRole('button', { name: 'Kanban', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('seeking to the end keeps the final chapter selected and Play restarts the walkthrough', async ({ fold: f }) => {
  const { page } = f
  await f.side('Settings').click()
  await page.getByRole('button', { name: /^Walkthrough/ }).click()
  const film = page.locator('.walkthrough video')
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
  await page.keyboard.press('Space')
  await film.evaluate((v: HTMLVideoElement) => { v.currentTime = v.duration - 1 })
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.ended)).toBe(true)
  await expect(page.locator('.chapter[aria-current]')).toHaveText('Search')
  await page.keyboard.press('Space')
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0 && v.currentTime < 5)).toBe(true)
  await expect(page.locator('.chapter[aria-current]')).toHaveText('Inbox')
})

test('Settings can record, reject conflicts, persist and reset shortcuts with the application menu', async ({ fold: f }) => {
  const { page } = f
  const menuKey = () => f.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.items.flatMap((item) => item.submenu?.items ?? []).find((item) => item.label === 'New Task')?.accelerator)
  const box = await shortcuts(page)
  const edit = box.getByRole('button', { name: 'Edit New task', exact: true })
  await expect(edit).toHaveText(mod + 'N')
  await edit.click()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(box.getByRole('alert')).toContainText('Already used by Search')
  await page.keyboard.press('Escape')
  await expect(edit).toHaveText(mod + 'N')
  await edit.click()
  await page.keyboard.press('ControlOrMeta+Shift+j')
  await expect(edit).toHaveText(windows ? 'Ctrl+Shift+J' : '⌘⇧J')
  await expect.poll(menuKey).toBe('CmdOrCtrl+Shift+J')
  await box.getByRole('button', { name: 'Done' }).click()
  await page.reload()
  await f.row('Colors').waitFor()
  await page.keyboard.press('ControlOrMeta+n')
  await expect(page.getByRole('dialog', { name: 'New task' })).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Shift+j')
  await expect(page.getByRole('dialog', { name: 'New task' })).toBeVisible()
  await page.keyboard.press('Escape')
  await shortcuts(page)
  await expect(edit).toHaveText(windows ? 'Ctrl+Shift+J' : '⌘⇧J')
  await box.getByRole('button', { name: 'Reset New task' }).click()
  await expect(edit).toHaveText(mod + 'N')
  await expect.poll(menuKey).toBe('CmdOrCtrl+N')
  await edit.click()
  await page.keyboard.press('ControlOrMeta+Shift+j')
  await box.getByRole('button', { name: 'Reset all' }).click()
  await expect(edit).toHaveText(mod + 'N')
})

test('custom task, Radial and note actions only fire in their own contexts', async ({ fold: f }) => {
  const { page } = f
  const box = await shortcuts(page)
  for (const [label, key] of [['Open task', 'o'], ['Select first child', 'o'], ['Bold', 'ControlOrMeta+j']]) {
    await box.getByRole('button', { name: 'Edit ' + label, exact: true }).click()
    await page.keyboard.press(key)
  }
  await box.getByRole('button', { name: 'Done' }).click()
  await f.row('Colors').focus()
  await page.keyboard.press('o')
  await page.locator('.note').click()
  await page.keyboard.type('note')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+j')
  expect((await f.task('Colors')).body).toBe('**note**')
  await f.view('Radial')
  await page.locator('[data-wheel]').focus()
  await page.keyboard.press('o')
  await expect(page.locator('.slice.selected')).toHaveCount(1)
})

test('restore previews the selected backup and takes a snapshot of the latest edits first', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').click()
  await page.locator('.note').click()
  await page.keyboard.type('New data')
  await f.task('Colors')
  const open = async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Restore backup…' }).click()
    await page.locator('.backup-entry').first().click()
    await expect(page.locator('.preview')).toContainText('Science Festival')
  }
  await open()
  await page.getByRole('button', { name: 'Cancel' }).click()
  expect((await f.task('Colors')).body).toBe('New data')
  await open()
  await page.getByRole('button', { name: 'Restore backup', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Backup restored')
  expect((await f.task('Colors')).body).toBe('')
  const folder = join(f.home, 'Library', 'Backups')
  const copies = readdirSync(folder).map((file) => readFileSync(join(folder, file), 'utf8'))
  expect(copies.some((text) => text.includes('New data'))).toBe(true)
  await page.reload()
  await f.side('Science Festival').click()
  await f.row('Colors').click()
  await expect(page.locator('.cm-content')).not.toContainText('New data')
})

test('export from Settings writes a portable copy including the latest note', async ({ fold: f }) => {
  const { page } = f
  const dir = join(f.home, 'Export')
  mkdirSync(dir)
  await f.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, dir)
  await f.row('Colors').click()
  await page.locator('.note').click()
  await page.keyboard.type('Export me')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Export a copy…' }).click()
  await expect(page.getByRole('status')).toContainText('Exported')
  const folder = join(dir, readdirSync(dir)[0])
  expect(readFileSync(join(folder, 'Fold.json'), 'utf8')).toContain('Export me')
  const note = readdirSync(join(folder, 'Notes')).find((entry) => entry.startsWith('Colors - '))!
  expect(readFileSync(join(folder, 'Notes', note), 'utf8')).toContain('Export me')
})

test('restore accepts a selected export, checks linked files and leaves the preview read-only', async ({ empty: f }) => {
  const folder = join(f.home, 'External')
  mkdirSync(join(folder, 'Attachments'), { recursive: true })
  const data = example().data
  const task = data.tasks.find((t) => t.title === 'Colors')!
  task.attachments.push({ name: 'red.txt', size: 3, type: 'text/plain', id: 'sample' })
  task.body = '[red.txt](fold-asset://local/sample)'
  const file = join(folder, 'Fold.json')
  writeFileSync(file, JSON.stringify(data))
  await f.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  const { page } = f
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Settings').click()
  await button('Restore backup…').click()
  await expect(page.getByText(/No backups yet/)).toBeVisible()
  await button('Choose exported library…').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button('Restore backup')).toBeDisabled()
  await button('All backups').click()
  writeFileSync(join(folder, 'Attachments', 'sample.txt'), 'red')
  await button('Choose exported library…').click()
  await expect(page.locator('.preview')).toContainText('1 attachment')
  await expect(page.locator('.preview')).toContainText('External/Fold.json')
  expect(readdirSync(join(f.home, 'Library', 'Attachments'))).toEqual([])
  await button('Restore backup').click()
  await expect(page.getByRole('status')).toContainText('Backup restored')
  await f.side('Science Festival').click()
  await f.row('Colors').click()
  await expect(page.locator('.note-file')).toHaveText('red.txt')
  expect(readFileSync(join(f.home, 'Library', 'Attachments', 'sample.txt'), 'utf8')).toBe('red')
})

test('after a corrupt startup the user can explicitly restore a validated backup', async ({ empty: f }) => {
  const root = join(f.home, 'Library')
  writeFileSync(join(root, 'Backups', 'Fold-2025-04-30T09-00-00.000Z.json'), JSON.stringify(example().data))
  writeFileSync(join(root, 'Fold.json'), 'broken')
  await f.page.reload()
  await expect(f.page.locator('.trouble')).toBeVisible()
  await f.page.getByRole('button', { name: 'Restore backup…' }).click()
  await f.page.locator('.backup-entry').first().click()
  await expect(f.page.locator('.preview')).toContainText('unreadable files will be preserved')
  await f.page.getByRole('button', { name: 'Restore backup', exact: true }).click()
  await f.side('Science Festival').click()
  await expect(f.row('Colors')).toBeVisible()
  const rescue = join(root, readdirSync(root).find((name) => name.startsWith('Recovery-'))!)
  expect(readFileSync(join(rescue, 'Fold.json'), 'utf8')).toBe('broken')
})

test('custom list keys work when the list is focused, leaving typing and other views alone', async ({ fold: f }) => {
  const box = await shortcuts(f.page)
  await box.getByRole('button', { name: 'Edit Rename list', exact: true }).click()
  await f.page.keyboard.press('r')
  await box.getByRole('button', { name: 'Done' }).click()
  await f.side('Science Festival').focus()
  await f.page.keyboard.press('F2')
  await expect(f.page.getByRole('textbox', { name: 'List name' })).toHaveCount(0)
  await f.page.keyboard.press('r')
  const input = f.page.getByRole('textbox', { name: 'List name' })
  await input.fill('Art')
  await input.press('Enter')
  await expect(f.side('Art')).toHaveAttribute('aria-label', 'Art')
})
