import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INBOX, statusOf } from '../src/model'
import {
  blank,
  createList,
  createTask,
  emptyCompleted,
  emptyTrash,
  moveTask,
  patchTask,
  reconcile,
  restoreItem,
  toggleCompletion,
  trashItem,
} from '../src/operations'
import { groupProgress, summarize } from '../src/progress'
import { validate } from '../src/validate'

function family() {
  const data = blank()
  const parent = createTask(INBOX, 'Parent')
  const a = createTask(INBOX, 'A', parent.id, { progress: 36 })
  const b = createTask(INBOX, 'B', parent.id, { progress: 80 })
  const c = createTask(INBOX, 'C', a.id, { progress: 40 })
  data.tasks.push(b, c, a, parent)
  reconcile(data)
  return { data, parent, a, b, c }
}
test('progress is a recursive mean independent of priority and array order', () => {
  const { data, parent, a, b, c } = family()
  assert.equal(parent.progress, 60)
  patchTask(data, b.id, { priority: 3 })
  patchTask(data, c.id, { progress: 10 })
  reconcile(data)
  assert.equal(parent.progress, 45)
  assert.equal(a.progress, 10)
  patchTask(data, c.id, { progress: 100 })
  reconcile(data)
  assert.equal(parent.progress, 90)
  assert.ok(data.tasks.every((t) => !t.doneAt))
  toggleCompletion(data, a.id)
  emptyCompleted(data)
  reconcile(data)
  assert.equal(parent.progress, 80)
  emptyTrash(data)
  reconcile(data)
  assert.equal(parent.progress, 80)
  assert.equal(parent.retired, 1)
  assert.equal(data.tasks.length, 2)
  validate(data)
})
test('completing a root and reopening it restores prior unfinished leaf progress', () => {
  const { data, parent, a, b, c } = family()
  toggleCompletion(data, parent.id)
  reconcile(data)
  assert.ok(data.tasks.every((t) => t.doneAt))
  toggleCompletion(data, parent.id)
  reconcile(data)
  assert.equal(c.progress, 40)
  assert.equal(a.progress, 40)
  assert.equal(b.progress, 80)
  assert.equal(parent.progress, 60)
  assert.ok(data.tasks.every((t) => !t.doneAt))
})
test('moving a subtree across lists includes hidden descendants and rejects moving under them', () => {
  const { data, parent, a, b, c } = family()
  assert.throws(() => moveTask(data, parent.id, INBOX, c.id))
  createList(data, 'Another', ['First column'])
  const to = data.sections[1].id
  trashItem(data, c.id)
  moveTask(data, a.id, to, null)
  assert.equal(c.sectionId, to)
  assert.equal(a.parentId, null)
  restoreItem(data, c.id)
  reconcile(data)
  assert.equal(c.parentId, a.id)
  assert.equal(parent.progress, b.progress)
  assert.equal(c.deletedAt, null)
  validate(data)
})
test('Unsorted survives deletion attempts and restoring a list, but can be purged with its owner', () => {
  const data = blank()
  const list = createList(data, 'A new list')
  const column = data.sections[1]
  assert.deepEqual(data.sections.map((s) => s.title), ['Inbox', 'Unsorted'])
  assert.equal(list.defaultSectionId, column.id)
  const task = createTask(column.id, 'First task')
  data.tasks.push(task)
  trashItem(data, column.id)
  assert.ok(!column.deletedAt && !task.deletedAt)
  trashItem(data, list.id)
  assert.ok(column.deletedAt && task.deletedAt)
  validate(data)
  restoreItem(data, list.id)
  assert.equal(list.defaultSectionId, column.id)
  assert.ok(!column.deletedAt && !task.deletedAt)
  validate(data)
  trashItem(data, list.id)
  emptyTrash(data)
  assert.deepEqual(data, blank())
})
test('restoring a single task also restores its list’s receiving column without reviving siblings', () => {
  const data = blank()
  const list = createList(data, 'Studio', ['Ideas'])
  const task = createTask(data.sections[1].id, 'Sketches')
  const other = createTask(list.defaultSectionId!, 'Materials')
  data.tasks.push(task, other)
  trashItem(data, list.id)
  restoreItem(data, task.id)
  assert.ok(!list.deletedAt && !task.deletedAt && other.deletedAt)
  assert.equal(data.sections.find((s) => s.id === list.defaultSectionId)?.deletedAt, undefined)
  validate(data)
  list.defaultSectionId = INBOX
  assert.throws(() => validate(data), /default column/)
})
test('100% is open until checked, even on parents and prerequisites', () => {
  const { data, parent, a, b, c } = family()
  const next = createTask(INBOX, 'Next', null, { date:'2026-12-27', dependsOn:[c.id] })
  data.tasks.push(next)
  for (const t of [b, c]) patchTask(data, t.id, {progress:100})
  reconcile(data)
  for (const t of [b, c, a, parent]) {
    assert.equal(t.progress, 100)
    assert.equal(t.doneAt, null)
  }
  assert.equal(statusOf(next, data.tasks, next.date!), 'waiting')
  emptyCompleted(data)
  assert.ok(data.tasks.every((t) => !t.deletedAt))
  toggleCompletion(data, c.id)
  reconcile(data)
  assert.equal(statusOf(next, data.tasks, next.date!), 'active')
  assert.equal(a.doneAt, null)
  toggleCompletion(data, parent.id)
  reconcile(data)
  toggleCompletion(data, parent.id)
  reconcile(data)
  assert.ok(c.doneAt)
  assert.equal(b.doneAt, null)
  toggleCompletion(data, c.id)
  reconcile(data)
  assert.equal(c.progress, 100)
  assert.equal(c.doneAt, null)
  assert.equal(statusOf(next, data.tasks, next.date!), 'waiting')
})
test('a reopened 100% subtask remains reachable even under completed ancestors', () => {
  const {data,parent,a,c} = family()
  patchTask(data,c.id,{progress:100})
  toggleCompletion(data,parent.id)
  reconcile(data)
  toggleCompletion(data,c.id)
  reconcile(data)
  assert.equal(c.progress,100)
  assert.ok([c,a,parent].every((t) => !t.doneAt))
})
test('deleting an unchecked 100% task never produces an archived completion', () => {
  const { data, parent, b } = family()
  patchTask(data, b.id, {progress:100})
  trashItem(data, b.id)
  reconcile(data)
  assert.equal(parent.progress, 40)
  emptyTrash(data)
  reconcile(data)
  assert.equal(parent.retired, 0)
  assert.equal(parent.progress, 40)
})
test('100% counts until checked off, then only the remaining work counts', () => {
  const data = blank()
  const list = createList(data, 'Film', ['Editing'])
  const column = data.sections[1]
  const a = createTask(column.id, 'A')
  const b = createTask(column.id, 'B')
  const check = (percent: number | null) => {
    reconcile(data)
    const groups = summarize(data)
    assert.equal(groups.get(column.id)?.percent, percent)
    assert.equal(groups.get(list.id)?.percent, percent)
  }
  data.tasks.push(a)
  check(0)
  patchTask(data, a.id, { progress: 100 })
  check(100)
  data.tasks.push(b)
  check(50)
  toggleCompletion(data, a.id)
  check(0)
  patchTask(data, b.id, { progress: 60 })
  check(60)
  toggleCompletion(data, b.id)
  check(null)
  toggleCompletion(data, a.id)
  check(100)
  toggleCompletion(data, b.id)
  check(80)
})

test('Unsorted counts open tasks but never contributes to progress, even after a rename or move', () => {
  const data = blank()
  const list = createList(data, 'Studio', ['Sketches', 'Plans'])
  const [, sketches, plans, receiving] = data.sections
  receiving.title = 'Later'
  sketches.title = 'Unsorted'
  data.sections.reverse()
  const root = createTask(receiving.id, 'Idea')
  const child = createTask(receiving.id, 'Try it', root.id, { progress: 100 })
  data.tasks.push(child, root)
  reconcile(data)
  const group = (id: string) => summarize(data).get(id)!
  assert.equal(group(receiving.id).percent, null)
  assert.equal(group(list.id).percent, null)
  assert.equal(group(list.id).open, 2)
  assert.equal(root.progress, 100)
  data.tasks.push(createTask(sketches.id, 'Draft'), createTask(plans.id, 'Brief', null, { progress: 40 }))
  assert.equal(group(list.id).percent, 20)
  moveTask(data, root.id, sketches.id, null)
  assert.equal(group(sketches.id).percent, 50)
  assert.equal(group(list.id).percent, 45)
  moveTask(data, root.id, receiving.id, null)
  assert.equal(group(list.id).percent, 20)
  assert.equal(group(list.id).open, 4)
})

test('completed history survives a purge without affecting active progress', () => {
  const data = blank()
  const list = createList(data, 'Studio', ['Ideas'])
  const column = data.sections.find((s) => s.listId === list.id)!
  const [done, dropped, open] = ['done', 'dropped', 'open'].map((title) => createTask(column.id, title))
  data.tasks.push(done, dropped, open)
  assert.equal(groupProgress(data, column.id), 0)
  toggleCompletion(data, done.id)
  trashItem(data, dropped.id)
  assert.equal(groupProgress(data, column.id), 0)
  emptyCompleted(data)
  assert.equal(groupProgress(data, column.id), 0)
  emptyTrash(data)
  assert.deepEqual(data.tasks.map((t) => t.title), ['open'])
  assert.equal(column.retired, 1)
  assert.equal(groupProgress(data, column.id), 0)
  assert.equal(groupProgress(data, list.id), 0)
  validate(data)
  assert.throws(() => validate({ ...data, sections: data.sections.map((s) => ({ ...s, retired: -1 })) }))
})
test('dependencies are optional, reject cycles, survive restoration, and disappear on final purge', () => {
  const data = blank()
  const one = createTask(INBOX, 'one')
  const two = createTask(INBOX, 'two', null, { dependsOn: [one.id] })
  const three = createTask(INBOX, 'three', null, { dependsOn: [two.id] })
  data.tasks.push(one, two, three)
  assert.throws(() => patchTask(data, one.id, { dependsOn: [three.id] }))
  const today = '2026-12-27'
  assert.equal(statusOf(two, data.tasks, today), 'unscheduled')
  patchTask(data, two.id, { date: today })
  assert.equal(statusOf(two, data.tasks, today), 'waiting')
  trashItem(data, one.id)
  assert.equal(statusOf(two, data.tasks, today), 'active')
  restoreItem(data, one.id)
  assert.equal(statusOf(two, data.tasks, today), 'waiting')
  trashItem(data, one.id)
  emptyTrash(data)
  assert.deepEqual(two.dependsOn, [])
  validate(data)
})
test('malformed trees, looped dependencies and unknown dates fail validation', () => {
  const { data, a, parent, c } = family()
  parent.parentId = c.id
  assert.throws(() => validate(data))
  parent.parentId = null
  a.dependsOn = [parent.id]
  parent.dependsOn = [a.id]
  assert.throws(() => validate(data))
  parent.dependsOn = []
  a.date = '2025-02-29'
  assert.throws(() => validate(data))
  a.date = '2024-02-29'
  validate(data)
})

test('a checked-off child has no weight, even after a purge, and the parent becomes editable again', () => {
  const data = blank()
  const parent = createTask(INBOX, 'Parent')
  const done = createTask(INBOX, 'Done', parent.id)
  const open = createTask(INBOX, 'Open', parent.id, { progress: 60 })
  data.tasks.push(parent, done, open)
  toggleCompletion(data, done.id)
  emptyCompleted(data)
  reconcile(data)
  assert.equal(parent.progress, 60)
  trashItem(data, open.id)
  reconcile(data)
  assert.equal(parent.progress, 0)
  assert.equal(parent.doneAt, null)
  patchTask(data, parent.id, { progress: 40 })
  reconcile(data)
  assert.equal(parent.progress, 40)
  restoreItem(data, open.id)
  reconcile(data)
  assert.equal(parent.progress, 60)
  emptyTrash(data)
  trashItem(data, open.id)
  reconcile(data)
  assert.equal(parent.progress, 40)
  assert.equal(parent.retired, 1)
  assert.equal(groupProgress(data, INBOX), 40)
})
