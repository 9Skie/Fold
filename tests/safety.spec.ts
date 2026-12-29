import { mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { _electron as electron } from '@playwright/test'
import { expect, temporaryHome, test } from './desktop'

test('if saving fails, it says so and saves everything once it can', async ({ empty: f }) => {
  const { page } = f
  const folder = path.join(f.home, 'Library')
  await page.locator('#first-adder').click()
  await page.keyboard.type('Saved')
  await page.keyboard.press('Enter')
  await f.task('Saved')
  // Block SQLite from creating a rollback journal, including on Windows where chmod cannot do so.
  const journal = path.join(folder, 'Fold.session.sqlite-journal')
  mkdirSync(journal)
  const alert = page.getByRole('alert')
  try {
    await page.locator('#first-adder').click()
    await page.keyboard.type('Not yet')
    await page.keyboard.press('Enter')
    await expect(alert.getByRole('button', { name: 'Export a copy' })).toBeVisible()
    await expect(f.row('Not yet')).toBeVisible()
  } finally {
    rmdirSync(journal)
  }
  await alert.getByRole('button', { name: 'Try again' }).click()
  await expect(alert).toHaveCount(0)
  await f.task('Not yet')
})

test('a damaged library is reported and left exactly as it was', async () => {
  const home = temporaryHome()
  const file = path.join(home, 'Library', 'Fold.json')
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, '{"version":1,"lists":[')
  const packaged = process.env.FOLD_APP
  const app = await electron.launch({
    ...(packaged ? { executablePath: path.resolve(packaged), args: [] } : { args: [path.resolve('out/main.cjs')] }),
    env: { ...process.env, FOLD_TEST_HOME: home },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.trouble')).toBeVisible()
  await expect(page.locator('.app')).toHaveCount(0)
  await app.close()
  expect(readFileSync(file, 'utf8')).toBe('{"version":1,"lists":[')
  rmSync(home, { recursive: true, force: true })
})

test('a failed Empty Trash preserves the same task on screen and on disk, then retries', async ({ fold: f }) => {
  const { page } = f
  await f.row('Colors').hover()
  await f.row('Colors').getByRole('button', { name: 'Delete Colors' }).click()
  const task = await f.task('Colors')
  expect(task.deletedAt).toBeTruthy()
  await f.side('Trash').click()
  const corrupt = path.join(f.home, 'Library', 'Backups', 'Fold-2000-01-01T00-00-00.000Z.json')
  writeFileSync(corrupt, 'bad snapshot')
  const empty = async () => {
    await page.getByRole('button', { name: 'Empty Trash' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Empty Trash' }).click()
  }
  await empty()
  await expect(page.getByRole('status')).toContainText('Trash unchanged')
  await expect(page.locator('.trash-row', { hasText: 'Colors' })).toBeVisible()
  expect(await f.task('Colors')).toEqual(task)
  rmSync(corrupt)
  await empty()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  expect((await f.data()).tasks.some((t) => t.id === task.id)).toBe(false)
})
