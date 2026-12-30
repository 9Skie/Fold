import type { Data, Patch, Task } from './model'
import { rollUp, updateFields } from './operations'
import { validateTaskFields } from './validate'

/** An edit cannot change links on this path. Moves, attachments, and changes to
 * dependencies go through the full library transaction and graph checks.
 */
const fields = new Set(['title', 'body', 'progress', 'priority', 'date', 'endDate'])
export const scalarEdit = (patch: Patch) => Object.keys(patch).every((key) => fields.has(key))

/** Only positions are cached. Look up every value in the current snapshot, so
 * a later slider drag sees all earlier edits, even to siblings.
 */
export class TaskPositions {
  private rows = new Map<string, number>()
  private children = new Map<string, number[]>()

  constructor(tasks: Task[]) {
    tasks.forEach((t, i) => {
      this.rows.set(t.id, i)
      if (t.parentId) {
        const children = this.children.get(t.parentId) ?? []
        children.push(i)
        this.children.set(t.parentId, children)
      }
    })
  }

  get(tasks: Task[], id: string) {
    const at = this.rows.get(id)
    return at === undefined ? undefined : tasks[at]
  }

  update(data: Data, id: string, patch: Patch) {
    const at = this.rows.get(id)
    if (at === undefined || data.tasks[at].deletedAt) return
    const original = data.tasks[at]
    const task = { ...original }
    updateFields(task, patch, this.children.has(id))
    validateTaskFields(task)
    const tasks = data.tasks.slice()
    tasks[at] = task
    if (patch.progress !== undefined) {
      let parent = task
      while (true) {
        const children = this.children.get(parent.id)
        if (children || parent.retired) rollUp(parent, (children ?? []).map((i) => tasks[i]))
        if (!parent.parentId) break
        const i = this.rows.get(parent.parentId)!
        parent = tasks[i] = { ...tasks[i] }
      }
    }
    if (sameRecord(original, task)) return
    return { data: { ...data, tasks }, samePresence: !!original.body === !!task.body }
  }
}

// The data format consists of plain rows, scalar fields and arrays of IDs or attachments.
function sameRecord(a: object, b: object): boolean {
  if (a === b) return true
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => {
    if (!Object.hasOwn(b, key)) return false
    const left: unknown = Reflect.get(a, key)
    const right: unknown = Reflect.get(b, key)
    if (left === right) return true
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, i) => item === right[i] ||
      (typeof item === 'object' && item && typeof right[i] === 'object' && right[i] && sameRecord(item, right[i])))
  })
}

/** Keep drafts isolated until validation. Then share unchanged records with
 * earlier undo steps, even when inserting, removing or reordering siblings.
 */
export function shareRows<T extends { id: string }>(previous: T[], next: T[]) {
  let lookup: Map<string, T> | undefined
  let changed = previous.length !== next.length
  for (let i = 0; i < next.length; i++) {
    const row = next[i]
    let prior: T | undefined = previous[i]
    if (row.id !== prior?.id) {
      lookup ??= new Map(previous.map((item) => [item.id, item]))
      prior = lookup.get(row.id)
    }
    if (prior && sameRecord(prior, row)) next[i] = prior
    if (next[i] !== previous[i]) changed = true
  }
  return changed ? next : previous
}
