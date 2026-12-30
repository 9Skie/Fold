import { INBOX, type Data, type Task, type List, type Section, type Patch, type Placement } from './model'
import { dependents } from './dependencies'
import { averageProgress } from './progress'

export const uid = () => crypto.randomUUID() as string
export const now = () => new Date().toISOString()

export function blank(): Data {
  return {
    version: 1,
    lists: [{ id: INBOX, title: 'Inbox', view: 'kanban' }],
    sections: [{ id: INBOX, title: 'Inbox', listId: INBOX }],
    tasks: [],
  }
}

export function createList(data: Data, title: string, sectionNames: string[] = []): List {
  const list: List = { id: uid(), title, view: 'kanban' }
  data.lists.push(list)
  sectionNames.forEach((name) => createSection(data, list.id, name))
  ensureDefaultSection(data, list.id)
  return list
}

export const UNSORTED = 'Unsorted'

/** Upgrade old lists in memory. Keep the saved rows untouched so the next
 * ordinary save includes both the column and its owning list in one write. */
export function withDefaultSections(data: Data): Data {
  const needsColumn = (l: List) => l.id !== INBOX && !l.deletedAt && !l.defaultSectionId
  if (!data.lists.some(needsColumn)) return data
  const existing = new Map<string, string>()
  for (const s of data.sections) {
    if (!s.deletedAt && s.title === UNSORTED && !existing.has(s.listId)) existing.set(s.listId, s.id)
  }
  const next = { ...data, sections: [...data.sections] }
  next.lists = data.lists.map((l) => {
    if (!needsColumn(l)) return l
    const defaultSectionId = existing.get(l.id) ?? createSection(next, l.id, UNSORTED).id
    return { ...l, defaultSectionId }
  })
  return next
}

export function ensureDefaultSection(data: Data, listId: string) {
  const list = data.lists.find((l) => l.id === listId && !l.deletedAt)
  if (!list) throw new Error('Choose an existing list.')
  const id = listId === INBOX ? INBOX : list.defaultSectionId
  if (id) {
    const section = data.sections.find((s) => s.listId === listId && s.id === id && !s.deletedAt)
    if (!section) throw new Error('Missing default column.')
    return section
  }
  const section = data.sections.find((s) => s.listId === listId && !s.deletedAt && s.title === UNSORTED)
    ?? createSection(data, listId, UNSORTED)
  list.defaultSectionId = section.id
  return section
}

export function createSection(data: Data, listId: string, title: string, after?: string): Section {
  const section: Section = { id: uid(), listId, title }
  insertAfter(data.sections, section, after, (s) => s.listId === listId && !s.deletedAt)
  return section
}

export function createTask(
  sectionId: string,
  title: string,
  parentId: string | null = null,
  patch: Patch = {},
): Task {
  return {
    id: uid(),
    sectionId,
    title,
    parentId,
    body: '',
    attachments: [],
    priority: 0,
    progress: 0,
    date: null,
    endDate: null,
    time: null,
    duration: null,
    dependsOn: [],
    retired: 0,
    createdAt: now(),
    doneAt: null,
    deletedAt: null,
    ...patch,
  }
}

/** Preserve the relative order of other groups when inserting beside a sibling. */
function insertAfter<T extends { id: string }>(rows: T[], item: T, after: string | null | undefined, peer: (row: T) => boolean) {
  if (after) {
    const at = rows.findIndex((row) => row.id === after && peer(row))
    if (at >= 0) {
      for (let i = at + 1; i < rows.length; i++) {
        if (!peer(rows[i])) continue
        rows.splice(i, 0, item)
        return
      }
    }
  }
  rows.push(item)
}

export function insertTask(data: Data, sectionId: string, title: string, place: Placement = {}) {
  const task = createTask(sectionId, title, place.parentId ?? null, place.patch)
  if (place.id) task.id = place.id
  // Global order matters for tasks on the same Calendar day.
  if (place.first) data.tasks.unshift(task)
  else insertAfter(data.tasks, task, place.after, (t) =>
    t.sectionId === sectionId && t.parentId === task.parentId && !t.deletedAt)
  return task
}

export function byParent(tasks: Task[]) {
  const groups = new Map<string, Task[]>()
  for (const t of tasks) {
    const group = t.parentId || t.sectionId
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(t)
  }
  return groups
}

export function branch(tasks: Task[], rootId: string) {
  const children = byParent(tasks)
  const ids = new Set<string>()
  const stack = [rootId]
  while (stack.length) {
    const id = stack.pop()!
    if (ids.has(id)) continue
    ids.add(id)
    for (const t of children.get(id) ?? []) stack.push(t.id)
  }
  return ids
}

// Work bottom up so nested progress never depends on display order.
export function reconcile(data: Data, previous?: Data) {
  const children = byParent(data.tasks)
  // Remember which tasks gained their first subtask or lost their last one.
  // A newly duplicated branch already has its own copy of the slider value.
  const priorParents = new Set<string>()
  const sliders = new Map<string, number>()
  for (const t of previous?.tasks ?? []) {
    if (t.parentId) priorParents.add(t.parentId)
    if (t.progress && !t.doneAt && !t.retired && children.has(t.id)) sliders.set(t.id, t.progress)
  }
  const queue = data.tasks.filter((t) => !t.parentId)
  for (let i = 0; i < queue.length; i++) {
    for (const t of children.get(queue[i].id) ?? []) queue.push(t)
  }
  if (queue.length !== data.tasks.length) throw new Error('Circular or missing task parent')
  for (const task of queue.reverse()) {
    task.time = task.duration = null
    if (task.deletedAt) continue
    const kids = children.get(task.id)
    const wasParent = priorParents.has(task.id)
    if (!kids && !task.retired && !wasParent) continue
    if (!wasParent && sliders.has(task.id)) task.manualProgress = sliders.get(task.id)
    rollUp(task, kids ?? [])
    if (!kids && !task.retired) delete task.manualProgress
  }
}

/** Recalculate a single parent. A slider drag only needs this along one path. */
export function rollUp(task: Task, kids: Task[]) {
  let count = 0
  let sum = 0
  for (const child of kids) {
    if (child.deletedAt || child.doneAt) continue
    count++
    sum += child.progress
  }
  if (count) {
    // Reopening a child brings its ancestors back. Progress never checks a box.
    task.doneAt = null
    delete task.previousProgress
    task.progress = averageProgress(sum, count)
  } else if (!task.doneAt) {
    // Older libraries only saved the average, including checked-off children.
    task.progress = task.manualProgress ?? 0
  }
}

/** A parent checkbox applies to the subtree. Reopen only its own batch. */
export function toggleCompletion(data: Data, id: string) {
  const task = data.tasks.find((t) => t.id === id && !t.deletedAt)
  if (!task) return
  completeTasks(data, new Set([id]), !task.doneAt)
}

// Restore and reopen use the timestamp to identify one action. Two actions
// in the same millisecond must never bring back one another's descendants.
export function actionStamp(data: Data, field: 'doneAt' | 'deletedAt') {
  const used = new Set<string>()
  for (const t of data.tasks) {
    const at = t[field]
    if (at) used.add(at)
  }
  if (field === 'deletedAt') {
    for (const s of data.sections) if (s.deletedAt) used.add(s.deletedAt)
    for (const l of data.lists) if (l.deletedAt) used.add(l.deletedAt)
  }
  let stamp = now()
  while (used.has(stamp)) stamp = new Date(Date.parse(stamp) + 1).toISOString()
  return stamp
}

export function completeTasks(data: Data, selected: ReadonlySet<string>, done: boolean) {
  const family = byParent(data.tasks.filter((t) => !t.deletedAt))
  const stamp = done ? actionStamp(data, 'doneAt') : null
  for (const task of data.tasks) {
    if (task.deletedAt || !selected.has(task.id) || !!task.doneAt === done) continue
    const previous = task.doneAt
    const stack = [task]
    while (stack.length) {
      const t = stack.pop()!
      if (t.doneAt !== previous) continue
      if (done) {
        t.previousProgress = t.progress
        t.doneAt = stamp
        t.progress = 100
      } else {
        t.progress = t.previousProgress ?? 0
        t.doneAt = null
        delete t.previousProgress
      }
      for (const child of family.get(t.id) ?? []) stack.push(child)
    }
  }
}

export function patchTask(data: Data, id: string, patch: Patch) {
  const task = data.tasks.find((t) => t.id === id)
  if (!task || task.deletedAt) return
  const { dependsOn, ...fields } = patch
  if (dependsOn) {
    const forbidden = dependents(data.tasks, id)
    const allowed = new Set(task.dependsOn)
    for (const t of data.tasks) if (!t.deletedAt && !forbidden.has(t.id)) allowed.add(t.id)
    if (!dependsOn.every((other) => allowed.has(other))) {
      throw new Error('That link would create a circular dependency.')
    }
    task.dependsOn = Array.from(new Set(dependsOn))
  }
  updateFields(task, fields, fields.progress !== undefined && data.tasks.some((t) => t.parentId === id))
}

export function updateFields(task: Task, { progress, ...fields }: Omit<Patch, 'dependsOn'>, hasChildren = false) {
  if (progress !== undefined && !task.doneAt) {
    task.progress = Math.max(0, Math.min(100, Math.round(progress)))
    if (task.progress && (hasChildren || task.retired)) task.manualProgress = task.progress
    else delete task.manualProgress
  }
  Object.assign(task, fields)
  if (!task.date) task.endDate = null
  if (task.date && task.endDate && task.endDate < task.date) task.endDate = task.date
}

export function moveTask(
  data: Data,
  id: string,
  sectionId: string,
  parentId: string | null,
  beforeId?: string,
) {
  const ids = branch(data.tasks, id)
  const source = data.tasks.find((t) => t.id === id)
  if (!source || source.deletedAt || beforeId === id) return
  if (parentId && ids.has(parentId)) throw new Error('A task can’t be moved inside itself.')
  if (!data.sections.some((s) => s.id === sectionId && !s.deletedAt))
    throw new Error('Choose an existing section.')
  if (parentId && !data.tasks.some((t) => t.id === parentId && t.sectionId === sectionId && !t.deletedAt))
    throw new Error('Invalid parent.')
  source.parentId = parentId
  for (const t of data.tasks) if (ids.has(t.id)) t.sectionId = sectionId
  placeBefore(data.tasks, id, beforeId)
}

export function placeBefore<T extends { id: string }>(items: T[], id: string, beforeId?: string) {
  if (id === beforeId) return
  const index = items.findIndex((t) => t.id === id)
  if (index < 0) return
  const item = items.splice(index, 1)[0]
  const dest = items.findIndex((t) => t.id === beforeId)
  items.splice(dest < 0 ? items.length : dest, 0, item)
}

export function trashItem(data: Data, id: string, stamp = actionStamp(data, 'deletedAt')) {
  if (id === INBOX || data.lists.some((l) => l.defaultSectionId === id)) return
  const list = data.lists.find((l) => l.id === id)
  if (list) list.deletedAt ??= stamp
  const sections = data.sections.filter((s) => s.id === id || s.listId === id)
  const sectionIds = new Set(sections.map((s) => s.id))
  for (const s of sections) s.deletedAt ??= stamp
  const ids = branch(data.tasks, id)
  for (const t of data.tasks) if (ids.has(t.id) || sectionIds.has(t.sectionId)) t.deletedAt ??= stamp
}

export function restoreItem(data: Data, id: string) {
  const list = data.lists.find((l) => l.id === id)
  const task = data.tasks.find((t) => t.id === id)
  const section = data.sections.find((s) => s.id === (task?.sectionId ?? id))
  const stamp = task?.deletedAt ?? section?.deletedAt ?? list?.deletedAt
  if (!stamp) return
  const host = list ?? data.lists.find((l) => l.id === section?.listId)
  if (host) delete host.deletedAt
  const restored = new Set<string>()
  for (const s of data.sections) {
    if ((s.listId === id && s.deletedAt === stamp) || s.id === id) {
      delete s.deletedAt
      restored.add(s.id)
    }
    // Restoring a single task may also bring back its list. Restore the
    // receiving column without reviving unrelated tasks in that column.
    if (s.id === host?.defaultSectionId) delete s.deletedAt
  }
  if (section) delete section.deletedAt
  if (host && !host.defaultSectionId && host.id !== INBOX) ensureDefaultSection(data, host.id)
  const ids = branch(data.tasks, id)
  for (const t of data.tasks)
    if (t.deletedAt === stamp && (ids.has(t.id) || restored.has(t.sectionId))) t.deletedAt = null
  if (task?.parentId) {
    const byId = new Map(data.tasks.map((t) => [t.id, t]))
    let child = task
    while (child.parentId) {
      child = byId.get(child.parentId)!
      child.deletedAt = null
    }
  }
}

export function emptyTrash(data: Data) {
  const dead = new Set(data.tasks.filter((t) => t.deletedAt).map((t) => t.id))
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  const columns = new Map(data.sections.map((s) => [s.id, s]))
  for (const t of data.tasks) {
    if (t.deletedAt && t.doneAt && t.parentId) byId.get(t.parentId)!.retired++
    if (t.deletedAt && t.doneAt && !t.parentId) {
      const column = columns.get(t.sectionId)!
      column.retired = (column.retired ?? 0) + 1
    }
    t.dependsOn = t.dependsOn.filter((id) => !dead.has(id))
  }
  data.tasks = data.tasks.filter((t) => !t.deletedAt)
  data.sections = data.sections.filter((s) => !s.deletedAt)
  data.lists = data.lists.filter((l) => !l.deletedAt)
}

export function emptyCompleted(data: Data) {
  const stamp = actionStamp(data, 'deletedAt')
  for (const t of data.tasks) if (t.doneAt && !t.deletedAt) t.deletedAt = stamp
}
