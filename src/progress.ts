import type { Data } from './model'

/** Reserve 100% for groups with no work left, even when the rounded mean is 100. */
export function averageProgress(sum: number, count: number) {
  if (!count) return 0
  return sum === 100 * count ? 100 : Math.min(99, Math.round(sum / count))
}

interface Group {
  percent: number
  open: number // all open tasks, including subtasks
  done: number // completed root tasks, including those in Trash or permanently removed
  roots: number
}

export type Groups = ReadonlyMap<string, Group>
const group = (): Group => ({ percent: 0, open: 0, done: 0, roots: 0 })

/** A column averages its roots. A list gives every nonempty column an equal share.
 * Build the counts and percentages together so all views agree, including Radial.
 */
export function summarize({ sections, tasks }: Pick<Data, 'sections' | 'tasks'>): Groups {
  const groups = new Map<string, Group>()
  for (const s of sections) {
    if (s.deletedAt) continue
    const done = s.retired ?? 0
    groups.set(s.id, { percent: 100 * done, open: 0, done, roots: done })
  }
  for (const t of tasks) {
    const column = groups.get(t.sectionId)
    if (!column || (t.deletedAt && !t.doneAt)) continue
    if (!t.doneAt) column.open++
    if (t.parentId) continue
    column.roots++
    if (t.doneAt) column.done++
    column.percent += t.doneAt ? 100 : t.progress
  }
  const counts = new Map<string, number>()
  for (const s of sections) {
    const column = groups.get(s.id)
    if (!column) continue
    column.percent = averageProgress(column.percent, column.roots)
    // Inbox is both its list and its only column.
    if (s.id === s.listId || !column.roots) continue
    const list = groups.get(s.listId) ?? group()
    list.percent += column.percent
    list.open += column.open
    list.done += column.done
    list.roots += column.roots
    groups.set(s.listId, list)
    counts.set(s.listId, (counts.get(s.listId) ?? 0) + 1)
  }
  for (const [id, count] of counts) {
    const list = groups.get(id)!
    list.percent = averageProgress(list.percent, count)
  }
  return groups
}

export function groupProgress(data: Pick<Data, 'sections' | 'tasks'>, id: string) {
  return summarize(data).get(id)?.percent ?? 0
}
