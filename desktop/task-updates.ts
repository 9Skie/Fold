import { isDeepStrictEqual } from 'node:util'
import type { Changes } from '../src/changes'
import type { Data } from '../src/model'
import { validateTaskFields } from '../src/validate'

/** The worker starts with a validated library. If no links, files, membership,
 * deletion flags or ordering changed, only the fields of the new rows need
 * validation. Fall back to full graph validation for every structural edit.
 */
export function updateTaskFields(before: Data, changes: Changes, positions: ReadonlyMap<string, number>): Data | undefined {
  const { lists, sections, tasks } = changes
  if (lists || sections || !tasks || tasks.order !== undefined) return
  const next = before.tasks.slice()
  for (const task of tasks.put) {
    const i = positions.get(task.id)
    if (i === undefined) throw new Error('Unexpected library record.')
    const prev = before.tasks[i]
    if (next[i] !== prev) throw new Error('Duplicate library record.')
    if (
      task.sectionId !== prev.sectionId || task.parentId !== prev.parentId || task.deletedAt !== prev.deletedAt ||
      !isDeepStrictEqual(task.dependsOn, prev.dependsOn) || !isDeepStrictEqual(task.attachments, prev.attachments)
    ) return
    validateTaskFields(task)
    next[i] = task
  }
  return { ...before, tasks: next }
}
