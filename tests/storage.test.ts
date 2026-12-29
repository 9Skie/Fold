import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, readdirSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Library } from '../desktop/library'
import { readStored, sessionFile } from '../desktop/session'
import { blank, createList, createTask, emptyTrash, trashItem } from '../src/operations'
import { INBOX } from '../src/model'
import { applyChanges, changesSince, type Changes } from '../src/changes'
import { SaveQueue } from '../src/persistence'

function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function setup(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'fold-storage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const lib = new Library(root)
  assert.equal(lib.load(), null)
  const data = blank()
  createList(data, 'Learning', ['Next'])
  data.tasks.push(createTask(INBOX, 'First'), createTask(INBOX, 'Last'))
  lib.save(data)
  return { root, lib, data }
}

test('changing one task stores one row and keeps the last checkpoint until quit', (t) => {
  const { root, lib, data } = setup(t)
  const change = { ...data, tasks: [{ ...data.tasks[0], title: 'Updated' }, data.tasks[1]] }
  const diff = changesSince(data, change)
  assert.equal(diff.tasks?.put.length, 1)
  assert.equal(diff.tasks?.order, undefined)
  lib.saveChanges(diff)
  const db = new DatabaseSync(sessionFile(root))
  db.exec("CREATE TRIGGER untouched BEFORE DELETE ON records WHEN old.kind <> 'tasks' BEGIN SELECT RAISE(ABORT, 'Unexpected write'); END")
  db.exec("CREATE TRIGGER no_reorder BEFORE INSERT ON ordering BEGIN SELECT RAISE(ABORT, 'Unexpected reorder'); END")
  db.close()
  const edited = { ...change, tasks: [change.tasks[0], { ...change.tasks[1], body: 'note' }] }
  lib.saveChanges(changesSince(change, edited))
  assert.deepEqual(JSON.parse(readFileSync(lib.file, 'utf8')), data)
  assert.deepEqual(readStored(root, true), edited)
  const recovered = new Library(root)
  assert.deepEqual(recovered.load(), edited)
  recovered.checkpoint()
  assert.equal(existsSync(sessionFile(root)), false)
  assert.deepEqual(JSON.parse(readFileSync(lib.file, 'utf8')), edited)
})

test('save handles insert, reorder, undo, removal, and Empty Trash after an unclean exit', (t) => {
  const { root, lib, data } = setup(t)
  const added = { ...data, tasks: [createTask(INBOX, 'New'), ...data.tasks.toReversed()] }
  const delta = changesSince(data, added)
  assert.equal(delta.tasks!.put.length, 1)
  assert.deepEqual(applyChanges(data, delta), added)
  lib.saveChanges(delta)
  lib.saveChanges(changesSince(added, data))
  assert.deepEqual(readStored(root), data)
  const deleted = structuredClone(data)
  trashItem(deleted, deleted.tasks[0].id)
  lib.saveChanges(changesSince(data, deleted))
  const restored = new Library(root)
  const next = structuredClone(restored.load()!)
  emptyTrash(next)
  restored.save(next, true)
  assert.deepEqual(new Library(root).load(), next)
  assert.equal(existsSync(sessionFile(root)), false)
  assert.equal(restored.backups().length, 0)
})

test('a transaction failure leaves every table at the previous version and can retry', (t) => {
  const { root, lib, data } = setup(t)
  lib.saveChanges(changesSince(data, data))
  const update = structuredClone(data)
  update.lists[1].title = 'Renamed'
  update.tasks.reverse()
  update.tasks[0].body = 'Changed too'
  const diff = changesSince(data, update)
  const db = new DatabaseSync(sessionFile(root))
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON records WHEN new.kind = 'tasks' BEGIN SELECT RAISE(ABORT, 'Full disk'); END")
  assert.throws(() => lib.saveChanges(diff), /Full disk/)
  assert.deepEqual(readStored(root), data)
  db.exec('DROP TRIGGER stop')
  db.close()
  lib.saveChanges(diff)
  assert.deepEqual(readStored(root), update)
})

test('an unreadable live session never falls through to older data', (t) => {
  const { root, data, lib } = setup(t)
  writeFileSync(sessionFile(root), 'damaged')
  const fresh = new Library(root)
  assert.throws(() => fresh.load())
  assert.throws(() => fresh.save(data))
  assert.equal(readFileSync(sessionFile(root), 'utf8'), 'damaged')
  assert.deepEqual(JSON.parse(readFileSync(lib.file, 'utf8')), data)
})

test('a slower write cannot acknowledge the next edit, even while quitting', async () => {
  const data = blank()
  const one = { ...data, tasks: [createTask(INBOX, 'one')] }
  const two = { ...one, tasks: [{ ...one.tasks[0], title: 'two' }] }
  const disk = { data }
  const writes: Changes[] = []
  const first = deferred()
  const report: string[] = []
  const queue = new SaveQueue(data, (e) => report.push(e), (d) => { disk.data = d }, async (changes) => {
    writes.push(changes)
    if (writes.length === 1) await first.promise
    disk.data = applyChanges(disk.data, changes)
  })
  queue.queue(one)
  const saving = queue.send()
  queue.queue(two)
  await queue.send()
  assert.equal(writes.length, 1)
  first.resolve()
  await saving
  assert.equal(writes.length, 2)
  assert.deepEqual(disk.data, two)
  assert.deepEqual(writes[1], changesSince(one, two))
  assert.equal(queue.flush(), true)
  assert.ok(!report.some(Boolean))
})

test('continuous typing saves each second and a final pause saves the last edit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const data = blank()
  const task = createTask(INBOX, 'Notes')
  data.tasks.push(task)
  const writes: string[] = []
  const queue = new SaveQueue(data, () => {}, () => assert.fail('unexpected full save'), async (change) => {
    writes.push(change.tasks!.put[0].body)
  })
  for (let n = 1; n <= 22; n++) {
    queue.queue({ ...data, tasks: [{ ...task, body: String(n) }] })
    t.mock.timers.tick(100)
    await Promise.resolve()
  }
  assert.deepEqual(writes, ['10', '20'])
  t.mock.timers.tick(40)
  assert.deepEqual(writes, ['10', '20', '22'])
  queue.reset(data)
  t.mock.timers.tick(2000)
  assert.equal(writes.length, 3)
})

test('failure retains unsaved edits and ignores a stale callback after a synchronous retry', async () => {
  const data = blank()
  const one = { ...data, tasks: [createTask(INBOX, 'one')] }
  const two = { ...data, tasks: [createTask(INBOX, 'two')] }
  const slow = deferred()
  let error = '', disk = data
  const queue = new SaveQueue(data, (e) => { error = e }, (d) => { disk = d }, () => slow.promise)
  queue.queue(one)
  const write = queue.send()
  queue.queue(two)
  assert.equal(queue.flush(), true)
  slow.reject(new Error('Stale failure'))
  await write
  assert.equal(error, '')
  assert.deepEqual(disk, two)
})

test('restore verifies the preview again before replacing the live version or its backups', (t) => {
  const { root, data, lib } = setup(t)
  const next = { ...data, tasks: [createTask(INBOX, 'Latest')] }
  lib.saveChanges(changesSince(data, next))
  const { name } = lib.backups()[0]
  const { token } = lib.inspectBackup(name)
  writeFileSync(join(lib.copies, name), JSON.stringify(blank()))
  assert.throws(() => lib.restore(name, token), /backup changed/)
  assert.equal(lib.backups().length, 1)
  assert.deepEqual(readStored(root), next)
  writeFileSync(join(lib.copies, name), JSON.stringify(data))
  assert.deepEqual(lib.restore(name, token), data)
  assert.deepEqual(lib.loadBackup(lib.backups()[0].name), next)
  assert.deepEqual(new Library(root).load(), data)
})

test('a missing or truncated file blocks restore even if the preview had succeeded', (t) => {
  const { root, data, lib } = setup(t)
  const file = lib.storeFile({ name: 'hello.txt', type: 'text/plain', bytes: new Uint8Array([1, 2]) })
  const original = structuredClone(data)
  original.tasks[0].attachments.push(file)
  const name = 'Fold-2025-04-30T09-00-00.000Z.json'
  writeFileSync(join(lib.copies, name), JSON.stringify(original))
  const { token } = lib.inspectBackup(name)
  const path = join(lib.files, file.id + '.txt')
  writeFileSync(path, 'x')
  assert.throws(() => lib.restore(name, token), /Incorrect attachment size/)
  rmSync(path)
  assert.throws(() => lib.inspectBackup(name))
  assert.throws(() => lib.restore(name, token))
  assert.deepEqual(readStored(root), data)
})

test('confirming recovery preserves both unreadable originals in a separate recovery folder', (t) => {
  const { root, data, lib } = setup(t)
  const name = 'Fold-2026-10-02T12-20-00.000Z.json'
  writeFileSync(join(lib.copies, name), JSON.stringify(data))
  writeFileSync(lib.file, 'corrupt JSON')
  writeFileSync(sessionFile(root), 'corrupt session')
  const fresh = new Library(root)
  assert.throws(() => fresh.load())
  const { token } = fresh.inspectBackup(name)
  fresh.restore(name, token)
  const rescue = join(root, readdirSync(root).find((f) => f.startsWith('Recovery-'))!)
  assert.equal(readFileSync(join(rescue, 'Fold.json'), 'utf8'), 'corrupt JSON')
  assert.equal(readFileSync(sessionFile(rescue), 'utf8'), 'corrupt session')
  assert.deepEqual(new Library(root).load(), data)
})

test('field-only saves validate the changed rows, and any file or link edit triggers full checks', (t) => {
  const { lib, data, root } = setup(t)
  const task = data.tasks[0]
  const update = (patch: Partial<typeof task>) => lib.saveChanges({ tasks: { put: [{ ...task, ...patch }] } })
  update({ body: 'saved' })
  assert.throws(() => update({ date: '2024-02-30' }), /dates/)
  assert.throws(() => update({ progress: 101 }), /fields/)
  assert.throws(() => update({ parentId: 'absent' }), /parent/)
  assert.throws(() => update({ dependsOn: [task.id] }), /Circular/)
  assert.throws(() => update({ attachments: [{ id: task.id, name: 'bad.txt', type: '', size: 1 }] }), /identifier/)
  assert.equal(readStored(root)!.tasks[0].body, 'saved')
  const reverse = { ...data, tasks: data.tasks.toReversed() }
  lib.saveChanges(changesSince(data, reverse))
  update({ title: 'now last' })
  assert.equal(readStored(root)!.tasks.at(-1)?.title, 'now last')
})

test('a portable export restores independently from the original files and keeps the current library recoverable', (t) => {
  const { lib, data, root } = setup(t)
  const copy = structuredClone(data)
  const file = lib.storeFile({ name: 'test.txt', type: 'text/plain', bytes: new Uint8Array([1, 2, 3]) })
  copy.tasks[0].attachments.push(file)
  copy.tasks[0].body = '[test](fold-asset://local/' + file.id + ')'
  lib.save(copy)
  const dir = lib.exportTo(root, copy)
  const chosen = lib.chooseBackup(join(dir, 'Fold.json'))
  const preview = lib.inspectBackup(chosen.name)
  assert.equal(preview.attachments, 1)
  assert.throws(() => lib.inspectBackup(join(dir, 'Fold.json')), /not found/)
  assert.throws(() => lib.chooseBackup(lib.file), /exported copy/)
  const now = structuredClone(copy)
  now.tasks[0].title = 'Keep me'
  lib.save(now)
  const restored = lib.restore(chosen.name, preview.token)
  const imported = restored.tasks[0].attachments[0]
  assert.notEqual(imported.id, file.id)
  assert.ok(restored.tasks[0].body.includes(imported.id))
  rmSync(dir, { recursive: true })
  assert.deepEqual([...readFileSync(lib.asset(imported.id).file)], [1, 2, 3])
  assert.deepEqual(lib.loadBackup(lib.backups()[0].name), now)
  assert.deepEqual(new Library(root).load(), restored)
  assert.throws(() => lib.restore(chosen.name, preview.token), /not found/)
})

test('a failed export restore cleans up only staged files and preserves its source', (t) => {
  const { root, data, lib } = setup(t)
  const copy = structuredClone(data)
  const file = lib.storeFile({ name: 'text.md', type: 'text/plain', bytes: new Uint8Array([7]) })
  copy.tasks[1].attachments.push(file)
  const folder = lib.exportTo(root, copy)
  const { name } = lib.chooseBackup(join(folder, 'Fold.json'))
  const { token } = lib.inspectBackup(name)
  const before = readdirSync(lib.files)
  const backupFolder = lib.copies
  rmSync(backupFolder, { recursive: true })
  writeFileSync(backupFolder, 'disk unavailable')
  assert.throws(() => lib.restore(name, token))
  assert.deepEqual(readdirSync(lib.files), before)
  assert.deepEqual(readStored(root), data)
  assert.ok(existsSync(join(folder, 'Attachments', file.id + '.md')))
})
