import type { Data, List, Section, Task } from './model'

interface Rows<T> { put: T[]; order?: string[] }
export interface Changes {
  lists?: Rows<List>
  sections?: Rows<Section>
  tasks?: Rows<Task>
}

// Shared rows are immutable. Most saves change one row and never need a list of IDs.
function changed<T extends { id: string }>(before: T[], after: T[]): Rows<T> | undefined {
  if (before === after) return
  if (before.length === after.length && after.every((item, i) => item.id === before[i].id)) {
    const put = after.filter((item, i) => item !== before[i])
    if (put.length) return { put }
    return
  }
  const byId = new Map(before.map((item) => [item.id, item]))
  return { put: after.filter((item) => item !== byId.get(item.id)), order: after.map((item) => item.id) }
}

export function changesSince(before: Data, after: Data): Changes {
  return {
    lists: changed(before.lists, after.lists),
    sections: changed(before.sections, after.sections),
    tasks: changed(before.tasks, after.tasks),
  }
}

function merge<T extends { id: string }>(before: T[], change?: Rows<T>) {
  if (!change) return before
  const byId = new Map(before.map((row) => [row.id, row]))
  const ids = change.order ?? before.map((row) => row.id)
  const kept = new Set(ids)
  for (const row of change.put) {
    if (!kept.has(row.id)) throw new Error('Unexpected library record.')
    byId.set(row.id, row)
  }
  return ids.map((id) => {
    const row = byId.get(id)
    if (!row) throw new Error('Missing library record.')
    return row
  })
}

export function applyChanges(before: Data, changes: Changes): Data {
  return {
    version: 1,
    lists: merge(before.lists, changes.lists),
    sections: merge(before.sections, changes.sections),
    tasks: merge(before.tasks, changes.tasks),
  }
}
