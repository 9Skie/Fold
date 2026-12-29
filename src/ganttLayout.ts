import { byParent } from './operations'
import type { Section, Task } from './model'
import { DAY, asDate, firstDay, iso, lastDay, monday, ordinal, spanFor, type Span } from './dateSpans'

export const pixels = { Day: 40, Week: 16, Month: 5 }
export type Scale = keyof typeof pixels

export function partitions(from: number, until: number, scale: Scale | 'Year') {
  const result: Span[] = []
  const source = asDate(from)
  let start = from
  if (scale === 'Week') start = monday(from)
  if (scale === 'Month') start -= source.getUTCDate() - 1
  if (scale === 'Year') start = ordinal(iso(from).slice(0, 4) + '-01-01')
  while (start < until) {
    let next = start + (scale === 'Day' ? 1 : 7)
    if (scale === 'Month' || scale === 'Year') {
      const d = asDate(start)
      next = d.setUTCMonth(d.getUTCMonth() + (scale === 'Year' ? 12 : 1)) / DAY
    }
    result.push({ start, end: next - 1 })
    start = next
  }
  return result
}

export type TaskRow = { kind: 'task'; id: string; task: Task; depth: number; parent: boolean; closed: boolean }
export type Row =
  | { kind: 'section'; id: string; section: Section; closed: boolean; total: number; scheduled: number }
  /** The empty row for a new task. */
  | { kind: 'add'; id: string; section: Section }
  | TaskRow
  /** The field for one more subtask, below all that `task` already has. */
  | { kind: 'sub'; id: string; task: Task; depth: number }

/** Collapsed columns share the set used for collapsed tasks. */
export const groupKey = (sectionId: string) => 'group:' + sectionId
export const addKey = (sectionId: string) => 'add:' + sectionId
export const subKey = (taskId: string) => 'sub:' + taskId

/** Build the chart and tray in one pass. A card stays together even if its
 * only date is on a folded descendant. Counts include those descendants too.
 */
export function ganttLayout(sections: Section[], tasks: Task[], collapsed: ReadonlySet<string>, adding: string | null = null) {
  const children = byParent(tasks.filter((t) => !t.deletedAt && !t.doneAt))
  const rows: Row[] = []
  const loose: { section: Section; items: TaskRow[]; count: number }[] = []
  for (const section of sections) {
    const closed = collapsed.has(groupKey(section.id))
    const header = { kind: 'section' as const, id: section.id, section, closed, total: 0, scheduled: 0 }
    const tray = { section, items: [] as TaskRow[], count: 0 }
    rows.push(header)
    if (!closed) rows.push({ kind: 'add', id: addKey(section.id), section })
    for (const root of children.get(section.id) ?? []) {
      const visible: TaskRow[] = []
      const stack = [{ task: root, depth: 0, hidden: false }]
      const start = header.total
      let dated = false
      while (stack.length) {
        const { task, depth, hidden } = stack.pop()!
        header.total++
        if (task.date) {
          dated = true
          header.scheduled++
        }
        const kids = children.get(task.id)
        const folded = collapsed.has(task.id)
        if (!hidden) visible.push({ kind: 'task', id: task.id, task, depth, parent: !!kids?.length, closed: folded })
        if (!kids) continue
        for (let i = kids.length - 1; i >= 0; i--)
          stack.push({ task: kids[i], depth: depth + 1, hidden: hidden || folded })
      }
      if (!dated) {
        tray.count += header.total - start
        for (const row of visible) tray.items.push(row)
      } else if (!closed) {
        // A new subtask's field follows its parent's last visible descendant.
        let field: Extract<Row, { kind: 'sub' }> | undefined
        for (const row of visible) {
          if (field && row.depth < field.depth) {
            rows.push(field)
            field = undefined
          }
          rows.push(row)
          if (row.id === adding) field = { kind: 'sub', id: subKey(row.id), task: row.task, depth: row.depth + 1 }
        }
        if (field) rows.push(field)
      }
    }
    if (tray.count) loose.push(tray)
  }
  return { rows, loose }
}

export function ganttRows(sections: Section[], tasks: Task[], collapsed: ReadonlySet<string>, adding: string | null = null) {
  return ganttLayout(sections, tasks, collapsed, adding).rows
}

export function unscheduled(sections: Section[], tasks: Task[], collapsed: ReadonlySet<string>) {
  return ganttLayout(sections, tasks, collapsed).loose
}

export function timelineRange(tasks: Task[], today: number): [number, number] {
  let start = today - 400
  let end = today + 1100
  for (const t of tasks) {
    if (!t.date || t.deletedAt || t.doneAt) continue
    const span = spanFor(t)
    start = Math.min(start, span.start - 120)
    end = Math.max(end, span.end + 400)
  }
  return [monday(Math.max(firstDay + 7, start)), Math.min(lastDay, end)]
}

/** Keep the focused row and its immediate neighbors mounted for keyboard navigation. */
export function visibleRows(rows: Row[], first: number, last: number, focus?: number, held?: number) {
  const visible = rows.slice(Math.max(0, first), Math.max(0, last))
  const extra = new Set<number>()
  if (focus !== undefined) for (let i = focus - 1; i <= focus + 1; i++) extra.add(i)
  if (held !== undefined) extra.add(held)
  const before: Row[] = []
  for (const i of [...extra].sort((a, b) => a - b)) {
    if (!rows[i]) continue
    if (i < first) before.push(rows[i])
    if (i >= last) visible.push(rows[i])
  }
  return before.length ? before.concat(visible) : visible
}

type Point = [number, number]
function rounded(points: Point[], radius: number) {
  let path = 'M' + points[0].join(' ')
  for (let i = 1; i < points.length - 1; i++) {
    const [p, q, r] = [points[i - 1], points[i], points[i + 1]]
    const reach = (a: Point, b: Point) => Math.min(radius, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)
    const toward = (a: Point, b: Point, d: number): Point => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return [a[0] + ((b[0] - a[0]) * d) / length, a[1] + ((b[1] - a[1]) * d) / length]
    }
    path += `L${toward(q, p, reach(q, p)).join(' ')}Q${q.join(' ')} ${toward(q, r, reach(q, r)).join(' ')}`
  }
  return path + 'L' + points.at(-1)!.join(' ')
}

/** From the end of one bar to the start of another, bending only between rows. Always the same six points, so a line can glide. */
export function arrow(from: { x: number; row: number }, to: { x: number; row: number }, rowHeight: number) {
  const y0 = (from.row + 0.5) * rowHeight
  const y1 = (to.row + 0.5) * rowHeight
  const x0 = from.x
  const x1 = to.x - 1
  const out = x0 + 10
  const back = Math.min(out, x1 - 10)
  const cross = to.row > from.row ? (from.row + 1) * rowHeight : from.row * rowHeight
  return {
    line: rounded([[x0, y0], [out, y0], [out, cross], [back, cross], [back, y1], [x1, y1]], 5),
    head: `M${x1 - 4.5} ${y1 - 3.5}L${x1} ${y1}L${x1 - 4.5} ${y1 + 3.5}`,
    cut: [(out + back) / 2, cross] as Point,
  }
}
