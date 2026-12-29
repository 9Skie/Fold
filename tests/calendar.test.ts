import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarWeeks, hiddenCount, monthStart, shown } from '../src/calendarLayout'
import { createTask } from '../src/operations'

test('calendar starts weeks on Monday and covers full months across year boundaries', () => {
  assert.equal(monthStart('2026-12-31', 1), '2027-01-01')
  assert.equal(monthStart('2027-01-30', -1), '2026-12-01')
  assert.equal(calendarWeeks('2021-02-01', []).length, 4)
  assert.equal(calendarWeeks('2024-02-01', []).length, 5)
  assert.equal(calendarWeeks('2026-03-15', []).length, 6)
  const dec = calendarWeeks('2026-12-17', [])
  assert.equal(dec[0].days[0], '2026-11-30')
  assert.equal(dec.at(-1)!.days.at(-1), '2027-01-03')
})

test('weekly bars split at boundaries, pack collisions, and represent a range on all its dates', () => {
  const range = createTask('one', 'Math', null, { date: '2026-12-26', endDate: '2026-12-29' })
  const overlap = createTask('two', 'Art', null, { date: '2026-12-27' })
  const later = createTask('two', 'Exam', null, { date: '2026-12-30' })
  const weeks = calendarWeeks('2026-12-01', [overlap, later, range])
  const first = weeks[3],
    second = weeks[4]
  assert.deepEqual(
    first.bars.map((b) => [b.left, b.right, b.lane, b.continuesAfter]),
    [
      [5, 6, 0, true],
      [6, 6, 1, false],
    ],
  )
  assert.deepEqual(
    second.bars.map((b) => [b.left, b.right, b.lane, b.continuesBefore]),
    [
      [0, 1, 0, true],
      [2, 2, 0, false],
    ],
  )
  assert.equal(first.entries[6].events.length, 2)
  assert.equal(
    weeks.flatMap((w) => w.entries).filter((d) => d.events.some((b) => b.task === range)).length,
    4,
  )
})

test('calendar retains 100% progress tasks until checked, hides completed, deleted and undated tasks', () => {
  const t = createTask('one', 'Math', null, { date: '2026-12-27' })
  const weeks = calendarWeeks('2026-12-01', [
    { ...t, progress: 100 },
    { ...t, doneAt: '2026-12-27T03:55:00Z' },
    { ...t, deletedAt: 'yesterday' },
    { ...t, date: null },
  ])
  const bars = weeks.flatMap((w) => w.bars)
  assert.equal(bars.length, 1)
  assert.equal(bars[0].task.progress, 100)
  assert.equal(bars[0].task.doneAt, null)
})

test('a multi-day bar hidden by Monday overflow stays reachable on Tuesday', () => {
  const date = '2026-12-07'
  const long = createTask('s', 'Three', null, { date, endDate: '2026-12-09' })
  const middle = createTask('s', 'Two', null, { date, endDate: '2026-12-08' })
  const short = createTask('s', 'One', null, { date })
  const week = calendarWeeks(date, [short, middle, long])[1]
  assert.deepEqual(week.bars.map((b) => shown(week, b, 2)), [true, false, false])
  assert.deepEqual(week.days.map((_, i) => hiddenCount(week, i, 2)), [2, 1, 0, 0, 0, 0, 0])
  assert.deepEqual(week.days.map((_, i) => hiddenCount(week, i, 3)), [0, 0, 0, 0, 0, 0, 0])
})

test('a draft on Friday leaves Monday free in its lane', () => {
  const mon = createTask('s', 'Monday', null, { date: '2026-12-07' })
  const week = createTask('s', 'Whole week', null, { date: '2026-12-07', endDate: '2026-12-13' })
  const fri = createTask('s', 'Draft', null, { date: '2026-12-11' })
  const bars = calendarWeeks('2026-12-01', [mon, week, fri], fri.id)[1].bars
  assert.deepEqual(bars.map((b) => [b.task.title, b.lane]), [['Draft', 0], ['Whole week', 1], ['Monday', 0]])
})
