import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dates, editSpan, firstDay, iso, lastDay, ordinal, selectionSpan, spanFor } from '../src/dateSpans'
import { arrow, ganttLayout, ganttRows, groupKey, partitions, unscheduled } from '../src/ganttLayout'
import { statusOf } from '../src/model'
import { createTask } from '../src/operations'

test('drawing on a Gantt grid includes both days in either direction and keeps a single click a single date', () => {
  const a = ordinal('2026-12-30')
  const b = ordinal('2027-01-03')
  const range = { date: '2026-12-30', endDate: '2027-01-03' }
  assert.deepEqual(dates(selectionSpan(a + 0.92, b + 0.1)), range)
  assert.deepEqual(dates(selectionSpan(b + 0.33, a)), range)
  assert.deepEqual(dates(selectionSpan(a + 0.72, a + 0.58)), { date: range.date, endDate: null })
  assert.deepEqual(selectionSpan(lastDay + 5, firstDay - 8), { start: firstDay, end: lastDay })
})

test('day edits preserve inclusive durations through daylight saving and leap days', () => {
  const one = ordinal('2028-02-28')
  assert.deepEqual(dates(editSpan({ start: one, end: one }, 'move', 1)), {
    date: '2028-02-29',
    endDate: null,
  })
  const task = createTask('s', 'Review', null, { date: '2026-03-07', endDate: '2026-03-09' })
  const span = spanFor(task)
  assert.equal(span.end - span.start, 2)
  assert.deepEqual(dates(editSpan(span, 'move', 1)), { date: '2026-03-08', endDate: '2026-03-10' })
  assert.deepEqual(dates(editSpan(span, 'left', 4)), { date: '2026-03-09', endDate: null })
  assert.deepEqual(dates(editSpan(span, 'right', -10)), { date: '2026-03-07', endDate: null })
  assert.equal(editSpan(span, 'left', -1e7).start, firstDay)
  assert.equal(editSpan(span, 'move', 1e7).end, lastDay)
  assert.throws(() => spanFor(createTask('s', 'Unscheduled')))
})

test('the ruler starts weeks on Monday and months on their real first day', () => {
  const from = ordinal('2027-01-01')
  const weeks = partitions(from, from + 7, 'Week')
  assert.deepEqual(
    weeks.map((w) => iso(w.start)),
    ['2026-12-28', '2027-01-04'],
  )
  assert.equal(partitions(from, from + 7, 'Day').length, 7)
  const months = partitions(ordinal('2028-01-21'), ordinal('2028-03-04'), 'Month')
  assert.deepEqual(
    months.map((m) => iso(m.end)),
    ['2028-01-31', '2028-02-29', '2028-03-31'],
  )
})

test('a card stays whole, like in Kanban: in the chart once anything in it has a date, else in the tray', () => {
  const sections = [{ id: 's', listId: 'l', title: 'CS' }, { id: 'e', listId: 'l', title: 'Empty' }]
  const book = createTask('s', 'Book')
  const math = createTask('s', 'Math', book.id)
  const algebra = createTask('s', 'Algebra', math.id, { date: '2026-12-27' })
  const exercises = createTask('s', 'Exercises', algebra.id)
  const proof = createTask('s', 'Proof', algebra.id, { date: '2026-12-28' })
  const done = createTask('s', 'Done', null, { progress: 100, date: '2026-12-28' })
  done.doneAt = '2026-12-28T16:00:00Z'
  const trashed = { ...done, id: 'gone', doneAt: null, deletedAt: '2026-12-26' }
  const later = createTask('s', 'Later')
  const part = createTask('s', 'Part', later.id)
  const tasks = [later, book, math, algebra, exercises, part, proof, done, trashed]
  const show = (closed: string[] = [], adding?: string) =>
    ganttRows(sections, tasks, new Set(closed), adding)
      .map((r) => (r.kind === 'section' ? r.section.title : r.kind === 'add' ? '+' : r.depth + (r.kind === 'sub' ? '+' : r.task.title)))
  // Every open column starts with an empty row, where the next task goes. So does a column without tasks.
  assert.deepEqual(show(), ['CS', '+', '0Book', '1Math', '2Algebra', '3Exercises', '3Proof', 'Empty', '+'])
  assert.deepEqual(show([algebra.id]), ['CS', '+', '0Book', '1Math', '2Algebra', 'Empty', '+'])
  assert.deepEqual(show([groupKey('s')]), ['CS', 'Empty', '+'])
  // The field for a new subtask comes after everything the task already has, one level in.
  assert.deepEqual(show([], math.id), ['CS', '+', '0Book', '1Math', '2Algebra', '3Exercises', '3Proof', '2+', 'Empty', '+'])
  assert.deepEqual(show([], exercises.id), ['CS', '+', '0Book', '1Math', '2Algebra', '3Exercises', '4+', '3Proof', 'Empty', '+'])
  assert.deepEqual(show([groupKey('s')], math.id), ['CS', 'Empty', '+'], 'and goes when its task is folded away')
  const head = ganttRows(sections, tasks, new Set([groupKey('s')]))[0]
  assert.ok(head.kind === 'section')
  // The total is Kanban's number, folded or not.
  assert.deepEqual([head.scheduled, head.total], [2, 7])
  const tray = unscheduled(sections, tasks, new Set())
  assert.deepEqual(tray.map((g) => g.section.title), ['CS'])
  assert.deepEqual(tray[0].items.map((i) => i.depth + i.task.title), ['0Later', '1Part'])
  const folded = unscheduled(sections, tasks, new Set([later.id]))[0]
  assert.deepEqual([folded.items.length, folded.count], [1, 2])
})

test('100% hides nothing and satisfies no dependency until it is checked', () => {
  const sections = [{ id: 's', listId: 'l', title: 'Tasks' }]
  const today = '2026-07-07'
  const a = createTask('s', 'Read', null, { date: today, progress: 100 })
  const b = createTask('s', 'Teach', null, { date: today, dependsOn: [a.id] })
  const c = createTask('s', 'Summarize', null, { progress: 100 })
  const tasks = [a, b, c]
  const dated = () => ganttRows(sections, tasks, new Set()).filter((r) => r.kind === 'task').length
  assert.equal(dated(), 2)
  assert.equal(unscheduled(sections, tasks, new Set())[0].items.length, 1)
  assert.equal(statusOf(a, tasks, today), 'active')
  assert.equal(statusOf(b, tasks, today), 'waiting')
  a.doneAt = c.doneAt = '2026-07-07T12:05:00Z'
  assert.equal(statusOf(a, tasks, today), 'done')
  assert.equal(statusOf(b, tasks, today), 'active')
  assert.equal(dated(), 1)
  assert.equal(unscheduled(sections, tasks, new Set()).length, 0)
})

test('dependency lines start and end on their bars, whichever way they run', () => {
  for (const [from, to] of [
    [{ x: 100, row: 0 }, { x: 300, row: 3 }],
    [{ x: 300, row: 3 }, { x: 100, row: 0 }],
    [{ x: 100, row: 1 }, { x: 102, row: 2 }],
    [{ x: 100, row: 2 }, { x: 40, row: 1 }],
  ]) {
    const { line, head, cut } = arrow(from, to, 36)
    // Always the same steps, so a line can glide along when its bars move.
    assert.equal(line.replace(/[^A-Z]/g, ''), 'MLQLQLQLQL')
    assert.ok(line.startsWith(`M${from.x} ${(from.row + 0.5) * 36}`))
    assert.ok(line.endsWith(`L${to.x - 1} ${(to.row + 0.5) * 36}`))
    assert.doesNotMatch(line + head, /NaN|Infinity/)
    // The remove button sits between two rows, never on top of a bar.
    assert.equal(cut[1] % 36, 0)
  }
})

test('deep folded branches count all descendants and follow their only date', () => {
  const sections = [{ id: 's', listId: 'l', title: 'Outline' }]
  const tasks = [createTask('s', 'Root')]
  for (let i = 1; i < 10000; i++) tasks.push(createTask('s', String(i), tasks[i - 1].id))
  tasks.at(-1)!.date = '2026-12-28'
  const { rows, loose } = ganttLayout(sections, tasks, new Set([tasks[0].id]))
  assert.equal(rows.length, 3)
  assert.equal(loose.length, 0)
  assert.ok(rows[0].kind === 'section')
  assert.equal(rows[0].total, tasks.length)
  assert.equal(rows[0].scheduled, 1)
})
