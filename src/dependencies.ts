import type { Task, TaskMap } from './model'

/** Include the starting task itself. Links through Trash must also stay acyclic
 * so restoring a task cannot silently create a loop.
 */
function reachable(start: string, next: (id: string) => string[] | undefined) {
  const seen = new Set([start])
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    for (const id of next(queue[i]) ?? []) {
      if (seen.has(id)) continue
      seen.add(id)
      queue.push(id)
    }
  }
  return seen
}

/** A Gantt link starts on a prerequisite. None of its own prerequisites are valid targets. */
export function prerequisites(tasks: TaskMap, id: string) {
  return reachable(id, (task) => tasks.get(task)?.dependsOn)
}

/** In the picker the direction is reversed. Work out all invalid choices in one walk. */
export function dependents(tasks: Task[], id: string) {
  const reverse = new Map<string, string[]>()
  for (const t of tasks) for (const prerequisite of t.dependsOn) {
    const list = reverse.get(prerequisite) ?? []
    list.push(t.id)
    reverse.set(prerequisite, list)
  }
  return reachable(id, (task) => reverse.get(task))
}
