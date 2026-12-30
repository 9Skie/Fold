import type { Data } from './model'

/** Reserve 100% for groups with no work left, even when the rounded mean is 100. */
export function averageProgress(sum: number, count: number) {
  if (!count) return 0
  return sum === 100 * count ? 100 : Math.min(99, Math.round(sum / count))
}

interface Group {
  percent: number | null // no percentage when there is nothing to measure
  open: number // all open tasks, including subtasks
  unsorted: boolean
}

export type Groups = ReadonlyMap<string, Group>
type ProgressData = Pick<Data, 'lists' | 'sections' | 'tasks'>
const group = (unsorted = false) => ({
  open: 0, unsorted, sum: 0, count: 0,
  get percent() { return this.count ? averageProgress(this.sum, this.count) : null },
})

/** A column averages open roots. Each contributing column has equal weight in its list.
 * Unsorted still contributes to the number of open tasks in the sidebar.
 */
export function summarize({ lists, sections, tasks }: ProgressData): Groups {
  const groups = new Map<string, ReturnType<typeof group>>()
  const defaults = new Set(lists.map((l) => l.defaultSectionId))
  for (const s of sections) {
    if (!s.deletedAt) groups.set(s.id, group(defaults.has(s.id)))
  }
  for (const t of tasks) {
    if (t.deletedAt || t.doneAt) continue
    const column = groups.get(t.sectionId)
    if (!column) continue
    column.open++
    if (t.parentId || column.unsorted) continue
    column.count++
    column.sum += t.progress
  }
  for (const s of sections) {
    const column = groups.get(s.id)
    // Inbox is both its list and its only column.
    if (!column || s.id === s.listId) continue
    const list = groups.get(s.listId) ?? group()
    list.open += column.open
    const percent = column.percent
    if (percent !== null) {
      list.sum += percent
      list.count++
    }
    groups.set(s.listId, list)
  }
  return groups
}

export function groupProgress(data: ProgressData, id: string) {
  return summarize(data).get(id)?.percent ?? 0
}
