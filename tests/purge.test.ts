import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Library } from '../desktop/library'
import { commitPurge } from '../desktop/purge'
import { blank, createTask, emptyTrash, trashItem } from '../src/operations'
import { INBOX } from '../src/model'
import { Store } from '../src/store'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'fold-purge-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const library = new Library(dir)
  library.load()
  const data = blank()
  const task = createTask(INBOX, 'Remove')
  const upload = library.storeFile({ name: 'draft.txt', type: 'text/plain', bytes: new Uint8Array([42]) })
  task.attachments.push(upload)
  data.tasks.push(task)
  library.save(data)
  const before = structuredClone(data)
  trashItem(before, task.id)
  library.save(before)
  const after = structuredClone(before)
  emptyTrash(after)
  const file = library.asset(upload.id).file
  const backup = library.backups()[0].name
  return { library, dir, before, after, file, backup }
}

test('a bad backup leaves the library, undo state and files intact until retry', (t) => {
  const { library, before, after, file, backup } = fixture(t)
  const store = new Store(before, (d, purge) => library.save(d, purge))
  const untouched = join(library.files, 'personal.txt')
  writeFileSync(untouched, 'unrelated')
  const corrupt = join(library.copies, 'Fold-2000-01-01T00-00-00.000Z.json')
  writeFileSync(corrupt, 'broken')
  const saved = readFileSync(library.file, 'utf8')
  assert.throws(() => store.replace(after, true), /backup/)
  assert.equal(store.snapshot().data, before)
  assert.equal(readFileSync(library.file, 'utf8'), saved)
  assert.ok(existsSync(file))
  assert.ok(existsSync(join(library.copies, backup)))
  rmSync(corrupt)
  store.replace(after, true)
  assert.deepEqual(store.snapshot().data, after)
  assert.deepEqual(library.load(), after)
  assert.equal(existsSync(file), false)
  assert.equal(library.backups().length, 0)
  assert.equal(readFileSync(untouched, 'utf8'), 'unrelated')
})

test('a failure after staging a backup rolls back every earlier move', (t) => {
  const { library, dir, before, after, backup } = fixture(t)
  assert.throws(() => commitPurge(dir, JSON.stringify(after), { Backups: [backup], Attachments: ['missing.txt'] }))
  assert.deepEqual(library.load(), before)
  assert.ok(existsSync(join(library.copies, backup)))
  assert.ok(!existsSync(join(dir, '.fold-purge')))
})

for (const committed of [false, true]) {
  test('reopening after an interrupted purge ' + (committed ? 'finishes cleanup' : 'restores staged files'), (t) => {
    const { library, dir, before, after, file, backup } = fixture(t)
    const temp = join(dir, '.fold-purge')
    mkdirSync(temp)
    writeFileSync(join(temp, 'Fold-purge-v1'), '')
    writeFileSync(join(temp, 'next.json'), JSON.stringify(after))
    mkdirSync(join(temp, 'Backups'))
    mkdirSync(join(temp, 'Attachments'))
    renameSync(join(library.copies, backup), join(temp, 'Backups', backup))
    renameSync(file, join(temp, 'Attachments', basename(file)))
    if (committed) renameSync(join(temp, 'next.json'), library.file)
    const reopened = new Library(dir)
    assert.deepEqual(reopened.load(), committed ? after : before)
    assert.equal(existsSync(file), !committed)
    assert.equal(existsSync(join(library.copies, backup)), !committed)
    assert.equal(existsSync(temp), false)
    assert.deepEqual(reopened.load(), committed ? after : before)
  })
}

test('reopening and editing within the hour leaves the previous snapshot in place', (t) => {
  const { dir, before, backup } = fixture(t)
  const reopened = new Library(dir)
  reopened.load()
  reopened.save(before)
  assert.deepEqual(reopened.backups().map((b) => b.name), [backup])
})
