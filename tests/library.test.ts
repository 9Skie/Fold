import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Library } from '../desktop/library'
import { blank, createTask, trashItem, emptyTrash, moveTask, toggleCompletion } from '../src/operations'
import { INBOX } from '../src/model'
import { attachmentUrl } from '../src/api'
import { readLibrary, Store } from '../src/store'

test('discarding an upload only removes a file that has never been saved', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fold-upload-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const lib = new Library(dir)
  lib.load()
  const upload = { name: 'notes.txt', type: 'text/plain', bytes: new Uint8Array([42]) }
  const saved = lib.storeFile(upload)
  const pending = lib.storeFile(upload)
  const task = createTask(INBOX, 'Research')
  task.attachments.push(saved)
  const data = blank()
  data.tasks.push(task)
  lib.save(data)
  lib.discardUpload(saved.id)
  lib.discardUpload(pending.id)
  lib.discardUpload(pending.id)
  assert.deepEqual(readdirSync(lib.files), [saved.id + '.txt'])
  assert.equal(readFileSync(lib.asset(saved.id).file)[0], 42)
  assert.throws(() => lib.asset(pending.id), /not found/)
})

test('library export includes portable Markdown, attachments and data, then reimports without overwriting another file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fold-export-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const lib = new Library(join(dir, 'one'))
  assert.equal(lib.load(), null)
  const data = blank()
  const task = createTask(INBOX, 'Research / α & β')
  const file = lib.storeFile({
    name: 'Figure 1.png',
    type: 'image/png',
    bytes: Uint8Array.from([45, 72, 106]),
  })
  task.attachments.push(file)
  task.body = '## Questions\n\n![figure](' + attachmentUrl(file) + ')'
  data.tasks.push(task)
  lib.save(data)
  const folder = lib.exportTo(dir, data)
  const note = readFileSync(join(folder, 'Notes', readdirSync(join(folder, 'Notes'))[0]), 'utf8')
  assert.match(note, /## Questions/)
  assert.ok(note.includes('../Attachments/' + file.id + '.png'))
  assert.ok(!note.includes('fold-asset:'))
  const other = new Library(join(dir, 'two'))
  other.load()
  const incoming = other.importFrom(join(folder, 'Fold.json'))
  assert.deepEqual(incoming, data)
  other.save(incoming)
  const same = other.importFrom(join(folder, 'Fold.json'))
  assert.notEqual(same.tasks[0].attachments[0].id, file.id)
  assert.ok(same.tasks[0].body.includes(attachmentUrl(same.tasks[0].attachments[0])))
  const reopened = new Library(other.root)
  assert.deepEqual(reopened.load(), data)
  assert.deepEqual([...readFileSync(reopened.asset(file.id).file)], [45, 72, 106])
})

test('purging drops the trashed asset and its snapshots without losing retained attachments', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fold-purge-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const lib = new Library(dir)
  lib.load()
  const data = blank()
  for (const title of ['keep', 'discard']) {
    const task = createTask(INBOX, title)
    task.attachments.push(
      lib.storeFile({ name: title + '.txt', type: 'text/plain', bytes: new TextEncoder().encode(title) }),
    )
    data.tasks.push(task)
  }
  lib.save(data)
  const keep = lib.asset(data.tasks[0].attachments[0].id).file
  const discard = lib.asset(data.tasks[1].attachments[0].id).file
  const after = structuredClone(data)
  trashItem(after, after.tasks[1].id)
  lib.save(after)
  assert.deepEqual(lib.loadBackup(lib.backups()[0].name), data)
  const final = structuredClone(after)
  emptyTrash(final)
  lib.save(final, true)
  assert.equal(existsSync(discard), false)
  assert.equal(readFileSync(keep, 'utf8'), 'keep')
  assert.equal(lib.backups().length, 0)
  assert.deepEqual(lib.load(), final)
})

test('a library from when tasks had hours keeps its days and loses the hours', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fold-hours-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const days = { date: '2026-12-29', endDate: '2026-12-31' }
  const task = { ...createTask(INBOX, 'Meeting', null, days), time: '14:00', duration: 60 }
  writeFileSync(join(dir, 'Fold.json'), JSON.stringify({ ...blank(), tasks: [task] }))
  assert.deepEqual(new Library(dir).load()!.tasks, [{ ...task, time: null, duration: null }])
})

test('broken data never turns into a blank save', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fold-unreadable-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const lib = new Library(dir)
  writeFileSync(lib.file, 'invalid json')
  assert.throws(() => lib.load())
  assert.throws(() => lib.save(blank()))
  assert.equal(readFileSync(lib.file, 'utf8'), 'invalid json')
})

test('coalesced typing, redo and explicit retry after a failed save', () => {
  let fail = true
  let last = ''
  const data = blank()
  data.tasks.push(createTask(INBOX, 'Draft'))
  const store = new Store(data, (d) => {
    if (fail) throw new Error('Disk full')
    last = d.tasks[0].body
  })
  for (const s of ['F', 'Fo', 'Fol', 'Fold'])
    store.edit((d) => {
      d.tasks[0].body = s
    }, 'typing')
  store.undo()
  assert.equal(store.snapshot().data.tasks[0].body, '')
  assert.equal(store.snapshot().canUndo, false)
  store.redo()
  assert.equal(store.flush(), false)
  assert.equal(store.snapshot().error, 'Disk full')
  fail = false
  assert.equal(store.flush(), true)
  assert.equal(last, 'Fold')
  assert.equal(store.snapshot().error, '')
})

test('note edits share other records, stay current, and undo as one step', () => {
  const data = blank()
  const a = createTask(INBOX, 'Draft')
  const b = createTask(INBOX, 'Other')
  data.tasks.push(a, b)
  let saved = ''
  const store = new Store(data, (current) => { saved = current.tasks[0].body })
  store.updateTask(a.id, { body: 'F' })
  const outline = store.workspace()
  store.updateTask(a.id, { body: 'Fold' })
  assert.equal(store.workspace(), outline)
  assert.equal(store.task(a.id)?.body, 'Fold')
  assert.equal(store.task(b.id), b)
  assert.equal(a.body, '')
  assert.equal(store.flush(), true)
  assert.equal(saved, 'Fold')
  assert.equal(store.undo(), true)
  assert.equal(store.task(a.id)?.body, '')
  assert.equal(store.undo(), false)
  assert.equal(store.redo(), true)
  assert.equal(store.task(a.id)?.body, 'Fold')
  store.updateTask(a.id, { body: '' })
  assert.equal(store.workspace().data.tasks[0].body, '')
  store.flush()
})

test('slider edits update ancestors only, including after a reorder and undo', () => {
  const data = blank()
  const parent = createTask(INBOX, 'Plan')
  const child = createTask(INBOX, 'First', parent.id)
  const sibling = createTask(INBOX, 'Second', parent.id)
  const other = createTask(INBOX, 'Other')
  data.tasks.push(child, parent, sibling, other)
  const store = new Store(data, () => {})
  store.updateTask(child.id, { progress: 50 })
  assert.equal(store.task(parent.id)?.progress, 25)
  assert.equal(store.task(other.id), other)
  store.edit((d) => d.tasks.reverse())
  assert.equal(store.task(other.id), other)
  store.updateTask(sibling.id, { progress: 100 })
  assert.equal(store.task(parent.id)?.progress, 75)
  assert.equal(store.task(child.id)?.progress, 50)
  assert.equal(store.undo(), true)
  assert.equal(store.undo(), true)
  assert.equal(store.task(parent.id)?.progress, 25)
  store.updateTask(sibling.id, { progress: 10 })
  assert.equal(store.task(parent.id)?.progress, 30)
  assert.equal(store.redo(), false)
  assert.equal(parent.progress, 0)
  store.flush()
})

test('the last checked subtask releases the parent slider and reopening it restores the average', () => {
  const data = blank()
  const parent = createTask(INBOX, 'Draft', null, { progress: 25 })
  const first = createTask(INBOX, 'Outline', parent.id, { progress: 100 })
  const last = createTask(INBOX, 'Review', parent.id)
  data.tasks.push(parent)
  let saved = data
  const store = new Store(data, (next) => { saved = next })
  const progress = () => store.task(parent.id)!.progress
  store.edit((d) => d.tasks.push(first, last))
  assert.equal(progress(), 50)
  store.edit((d) => toggleCompletion(d, first.id))
  assert.equal(progress(), 0)
  store.updateTask(last.id, { progress: 60 })
  assert.equal(progress(), 60)
  store.edit((d) => toggleCompletion(d, last.id))
  assert.equal(progress(), 25)
  store.undo()
  assert.equal(progress(), 60)
  store.redo()
  store.updateTask(parent.id, { progress: 80 })
  store.flush()
  const reopened = new Store(readLibrary(saved)!, () => {})
  assert.equal(reopened.task(parent.id)!.progress, 80)
  reopened.edit((d) => toggleCompletion(d, first.id))
  assert.equal(reopened.task(parent.id)!.progress, 100)
  reopened.edit((d) => moveTask(d, first.id, INBOX, null))
  assert.equal(reopened.task(parent.id)!.progress, 80)
  reopened.flush()
})

test('rejected edits preserve history, field validation and graph invariants', () => {
  const data = blank()
  const a = createTask(INBOX, 'A')
  const b = createTask(INBOX, 'B', null, { dependsOn: [a.id] })
  data.tasks.push(a, b)
  const store = new Store(data, () => {})
  const before = store.snapshot()
  assert.throws(() => store.updateTask(a.id, { progress: NaN }))
  assert.throws(() => store.updateTask(a.id, { date: '2026-02-30' }))
  assert.throws(() => store.updateTask(a.id, { dependsOn: [b.id] }))
  assert.throws(() => store.edit((d) => { d.tasks[0].dependsOn.push('missing') }))
  assert.equal(store.snapshot(), before)
  assert.equal(store.undo(), false)
  store.updateTask(a.id, { date: '2026-02-28', endDate: '2026-03-02' })
  store.updateTask(a.id, { date: null })
  assert.equal(store.task(a.id)?.endDate, null)
  store.flush()
})
