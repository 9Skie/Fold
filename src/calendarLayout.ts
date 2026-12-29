import type { Task } from './model'
import { asDate, iso, ordinal } from './dateSpans'

export type WeekBar = {
  task: Task
  left: number
  right: number
  lane: number
  continuesBefore: boolean
  continuesAfter: boolean
}

export function monthStart(date: string, delta = 0) {
  const start = asDate(ordinal(date.slice(0, 7) + '-01'))
  start.setUTCMonth(start.getUTCMonth() + delta)
  if (start.getUTCFullYear() < 1000 || start.getUTCFullYear() > 9999) return date.slice(0, 7) + '-01'
  return start.toISOString().slice(0, 10)
}

export type Week = { days: string[]; entries: { date: string; events: WeekBar[] }[]; bars: WeekBar[] }

// Clip each range at the week edges. One bar spans all of its visible dates
// instead of repeating a task label in each cell of a multi-day task.
// `top` is a task that always gets the first line.
export function calendarWeeks(month: string, tasks: Task[], top?: string): Week[] {
  const first = ordinal(monthStart(month))
  const next = asDate(first)
  const start = first - ((next.getUTCDay() + 6) % 7)
  next.setUTCMonth(next.getUTCMonth() + 1)
  const weeks = Math.ceil((next.getTime() / 86400000 - start) / 7)
  const until = start + weeks * 7
  const ranges = tasks
    .flatMap((task) => {
      if (!task.date || task.deletedAt || task.doneAt) return []
      const a = ordinal(task.date),
        b = ordinal(task.endDate || task.date)
      return b < start || a >= until ? [] : [{ task, a, b }]
    })
    .sort((a, b) =>
      Number(b.task.id === top) - Number(a.task.id === top) ||
      a.a - b.a || b.b - a.b)

  return Array.from({ length: weeks }, (_, week) => {
    const firstDay = start + week * 7
    const days = Array.from({ length: 7 }, (_, i) => iso(firstDay + i))
    // One bit per weekday. The highlighted draft may be placed first even
    // when it starts later, leaving room for earlier dates on the same line.
    const occupied: number[] = []
    const firstFree = Array<number>(7).fill(0)
    const bars: WeekBar[] = []
    for (const { task, a, b } of ranges) {
      if (a >= firstDay + 7 || b < firstDay) continue
      const left = Math.max(0, a - firstDay)
      const right = Math.min(6, b - firstDay)
      const mask = ((1 << (right - left + 1)) - 1) << left
      let lane = firstFree[left]
      while (occupied[lane] & mask) lane++
      occupied[lane] = (occupied[lane] ?? 0) | mask
      // Avoid rescanning every earlier event on a busy day.
      for (let day = left; day <= right; day++) {
        while (occupied[firstFree[day]] & (1 << day)) firstFree[day]++
      }
      bars.push({ task, left, right, lane, continuesBefore: a < firstDay, continuesAfter: b > firstDay + 6 })
    }
    const entries = days.map((date, i) => ({
      date,
      events: bars.filter((bar) => bar.left <= i && bar.right >= i).sort((a, b) => a.lane - b.lane),
    }))
    return { days, entries, bars }
  })
}

/** Whether a bar is drawn, or counted in "+3" because its day has more than fits. */
export function shown(week: Week, bar: WeekBar, lanes: number) {
  if (bar.lane !== lanes - 1) return bar.lane < lanes
  // The last line is only free when none of its days need it for the count.
  for (let day = bar.left; day <= bar.right; day++) {
    if (week.entries[day].events.at(-1)!.lane >= lanes) return false
  }
  return true
}

/** A long bar displaced by overflow anywhere is hidden on every day of the
 * segment, even on a quiet day. Keep it reachable from each of those days.
 */
export function hiddenCount(week: Week, day: number, lanes: number) {
  return week.entries[day].events.reduce((n, bar) => n + Number(!shown(week, bar, lanes)), 0)
}
