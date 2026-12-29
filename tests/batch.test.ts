import assert from 'node:assert/strict'
import { test } from 'node:test'
import { duplicateTasks, moveSelected, moveToList, scheduleSelected, selectedBranches, trashSelected } from '../src/batch'
import { Store } from '../src/store'
import { applyChanges, changesSince } from '../src/changes'
import { INBOX } from '../src/model'
import { blank, completeTasks, createList, createTask, emptyCompleted, reconcile, restoreItem, trashItem } from '../src/operations'
import { validate } from '../src/validate'

function family() {
  const data = blank()
  createList(data, 'Art', ['Color'])
  const parent = createTask(INBOX, 'Project')
  const child = createTask(INBOX, 'Blend', parent.id, { progress: 42 })
  const grandchild = createTask(INBOX, 'Red', child.id, { priority: 3, progress: 35 })
  const other = createTask(INBOX, 'Other')
  const removed = createTask(INBOX, 'Old', parent.id)
  grandchild.dependsOn = [child.id, other.id, removed.id]
  data.tasks = [grandchild, child, parent, removed, other]
  trashItem(data, removed.id)
  reconcile(data)
  const selected = new Set([grandchild.id, parent.id])
  return { data, parent, child, grandchild, other, removed, selected }
}

test('opening an old library preserves existing positions, defers writing and upgrades only once', () => {
  const { data, parent, selected } = family()
  const art = data.lists[1]
  data.sections.pop()
  delete art.defaultSectionId
  const study = createList(data, 'Study', ['Unsorted'])
  const existingId = study.defaultSectionId
  delete study.defaultSectionId
  const original = structuredClone(data)
  let saved = data
  const store = new Store(data, (next) => { saved = next })
  const opened = store.snapshot().data
  assert.equal(store.undo(), false)
  assert.ok(store.flush())
  assert.equal(saved, data)
  assert.deepEqual(data, original)
  assert.equal(opened.tasks, data.tasks)
  assert.deepEqual(opened.sections.map((s) => s.title), ['Inbox', 'Color', 'Unsorted', 'Unsorted'])
  assert.equal(opened.lists[2].defaultSectionId, existingId)
  const destination = opened.lists[1].defaultSectionId!
  store.renameGroup(destination, 'Incoming')
  store.edit((next) => moveToList(next, selected, art.id))
  assert.equal(store.task(parent.id)?.sectionId, destination)
  assert.ok(store.undo())
  assert.equal(store.task(parent.id)?.sectionId, INBOX)
  assert.equal(store.snapshot().data.lists[1].defaultSectionId, destination)
  assert.ok(store.redo())
  assert.ok(store.flush())
  assert.deepEqual(applyChanges(original, changesSince(data, saved)), saved)
  const reopened = new Store(validate(saved)).snapshot().data
  assert.equal(reopened, saved)
  assert.equal(reopened.sections.at(-1)?.title, 'Incoming')
  assert.equal(reopened.sections.at(-1)?.id, destination)
})

test('branch selection works in arbitrary storage order, retaining existing deletion batches', () => {
  const { data, parent, child, grandchild, other, removed, selected } = family()
  const { roots, ids } = selectedBranches(data.tasks, selected)
  assert.deepEqual([...roots], [parent.id])
  assert.equal(ids.size, 4)
  moveSelected(data, selected, data.sections[1].id)
  assert.equal(child.parentId, parent.id)
  assert.equal(grandchild.parentId, child.id)
  assert.equal(removed.sectionId, data.sections[1].id)
  assert.equal(other.sectionId, INBOX)
  removed.deletedAt = 'earlier'
  trashSelected(data, selected)
  assert.ok(parent.deletedAt)
  assert.equal(grandchild.deletedAt, parent.deletedAt)
  assert.equal(removed.deletedAt, 'earlier')
  assert.equal(other.deletedAt, null)
  validate(data)
})

test('restoring a parent leaves separately deleted children in Trash even in the same millisecond', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
  for (const action of ['one', 'selection', 'completed']) {
    const { data, parent, removed, child, selected } = family()
    if (action === 'one') trashItem(data, parent.id)
    else if (action === 'selection') trashSelected(data, selected)
    else {
      completeTasks(data, selected, true)
      emptyCompleted(data)
    }
    restoreItem(data, parent.id)
    assert.equal(parent.deletedAt, null)
    assert.equal(child.deletedAt, null)
    assert.ok(removed.deletedAt, action)
    validate(data)
  }
})

test('copy remaps descendants and internal dependencies once, keeps external links and omits deleted nodes', () => {
  const { data, parent, grandchild, other, selected } = family()
  completeTasks(data, selected, true)
  reconcile(data)
  assert.equal(grandchild.progress, 100)
  parent.retired = 1
  const [copy] = duplicateTasks(data, selected, new Map())
  reconcile(data)
  validate(data)
  assert.equal(data.tasks.length, 8)
  const copied = data.tasks.find((t) => t.id === copy)!
  const child = data.tasks.find((t) => t.parentId === copy)!
  const red = data.tasks.find((t) => t.parentId === child.id)!
  assert.equal(copied.title, 'Project copy')
  assert.equal(copied.retired, 0)
  assert.equal(copied.doneAt, null)
  assert.deepEqual(red.dependsOn, [child.id, other.id])
  assert.equal(red.progress, 35)
  assert.equal(red.priority, 3)
  assert.ok(parent.doneAt)
  assert.equal(copied.progress, 35)
})

test('copying a completed child leaves its completed parent alone', () => {
  const { data, child, parent, selected } = family()
  completeTasks(data, selected, true)
  const [copy] = duplicateTasks(data, new Set([child.id]), new Map())
  reconcile(data)
  assert.ok(parent.doneAt)
  assert.equal(data.tasks.find((t) => t.id === copy)!.parentId, null)
  validate(data)
})

test('rescheduling keeps a calendar span across DST and removes both dates when cleared', () => {
  const { data, grandchild, selected, other } = family()
  Object.assign(grandchild, { date: '2025-03-08', endDate: '2025-03-10' })
  scheduleSelected(data, selected, '2025-11-01')
  assert.equal(grandchild.endDate, '2025-11-03')
  assert.equal(other.date, null)
  scheduleSelected(data, selected, null)
  assert.deepEqual([grandchild.date, grandchild.endDate], [null, null])
  validate(data)
})

test('bulk completion and reopen preserve separately completed children', () => {
  const { data, parent, grandchild, child } = family()
  completeTasks(data, new Set([grandchild.id]), true)
  const batch = new Set([parent.id, child.id])
  completeTasks(data, batch, true)
  assert.equal(parent.doneAt, child.doneAt)
  assert.notEqual(child.doneAt, grandchild.doneAt)
  completeTasks(data, batch, false)
  assert.equal(parent.doneAt, null)
  assert.equal(child.doneAt, null)
  assert.ok(grandchild.doneAt)
  validate(data)
})

test('a group cannot be nested in its own descendant and a target position preserves its order', () => {
  const { data, parent, grandchild, other, selected } = family()
  const previous = structuredClone(data)
  assert.throws(() => moveSelected(data, selected, INBOX, { parentId: grandchild.id }), /inside itself/)
  assert.deepEqual(data, previous)
  const first = createTask(INBOX, 'First')
  data.tasks.unshift(first)
  moveSelected(data, new Set([parent.id, first.id]), INBOX, { parentId: null, beforeId: other.id })
  assert.deepEqual(data.tasks.filter((t) => !t.parentId).map((t) => t.title), ['First', 'Project', 'Other'])
  validate(data)
})
