export type View = 'kanban' | 'gantt' | 'radial'
export type Priority = 0 | 1 | 2 | 3
export type Status = 'unscheduled' | 'upcoming' | 'active' | 'waiting' | 'overdue' | 'done'
export interface List {
  deletedAt?: string
  id: string
  title: string
  view: View
  /** Stable across renaming and reordering. Absent in Inbox and older libraries. */
  defaultSectionId?: string
}
export interface Section {
  deletedAt?: string
  id: string
  listId: string
  title: string
  retired?: number // purged tasks in the completed history
}
export interface Attachment {
  id: string
  name: string
  type: string
  size: number
}
export interface Task {
  id: string
  title: string
  sectionId: string
  parentId: string | null
  body: string
  attachments: Attachment[]
  priority: Priority
  progress: number // 0–100, averaged from open children when present
  manualProgress?: number // the task's own slider value while subtasks determine progress
  date: string | null // local YYYY-MM-DD, single date or start
  endDate: string | null // optional inclusive end
  /** Tasks have days, not hours. Earlier versions of Fold don't open a library without these. */
  time: null
  duration: null
  dependsOn: string[] // IDs of prerequisites
  doneAt: string | null
  deletedAt: string | null
  createdAt: string
  previousProgress?: number
  retired: number // completed children purged
}
export type Patch = Partial<
  Pick<Task, 'title' | 'progress' | 'body' | 'date' | 'endDate' | 'dependsOn' | 'priority'>
>

export interface Placement {
  /** The one it already had while it was being drawn. */
  id?: string
  parentId?: string | null
  /** Put it right after this sibling. */
  after?: string | null
  /** Put it at the top of its group. */
  first?: boolean
  patch?: Patch
}

export interface Data {
  version: 1
  lists: List[]
  sections: Section[]
  tasks: Task[] // array order is display order within each sibling group
}
export const INBOX = 'inbox'
export const dateKey = (date = new Date()) =>
  [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
export const day = (iso: string) => new Date(iso + 'T12:00:00')
export function addDays(iso: string, n: number) {
  const d = day(iso)
  d.setDate(d.getDate() + n)
  return dateKey(d)
}
export const priorityWeight = (priority: Priority) => 2 ** priority
export type TaskMap = ReadonlyMap<string, Task>
export const indexTasks = (tasks: Task[]) => new Map(tasks.map((t) => [t.id, t]))

export function statusOf(task: Pick<Task, 'date' | 'endDate' | 'doneAt' | 'dependsOn'>, tasks: TaskMap | Task[], today = dateKey()): Status {
  if (task.doneAt) return 'done'
  if (!task.date) return 'unscheduled'
  if ((task.endDate || task.date) < today) return 'overdue'
  for (const id of task.dependsOn) {
    const blocker = Array.isArray(tasks) ? tasks.find((t) => t.id === id) : tasks.get(id)
    if (blocker && !blocker.deletedAt && !blocker.doneAt) return 'waiting'
  }
  return task.date > today ? 'upcoming' : 'active'
}
