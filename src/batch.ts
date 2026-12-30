import { attachmentUrl, rewriteAttachmentLinks } from './asset-links'
import { tr } from './language'
import { addDays, type Attachment, type Data, type Task } from './model'
import { actionStamp, byParent, ensureDefaultSection, now, uid, updateFields } from './operations'
import { dates, editSpan, ordinal, spanFor, type Span } from './dateSpans'

/** A selection can contain a parent and several of its descendants. Walk each
 * edge once and handle such a subtree as one unit, even in a flat Today list.
 */
export function selectedBranches(tasks: Task[], selected: ReadonlySet<string>) {
  const children = byParent(tasks)
  const roots = new Set(tasks.filter((t) => selected.has(t.id) && !t.deletedAt).map((t) => t.id))
  const ids = new Set(roots)
  for (const id of ids) for (const child of children.get(id) ?? []) {
    ids.add(child.id)
    roots.delete(child.id)
  }
  return { roots, ids }
}

export interface Destination { parentId: string | null; beforeId?: string }

/** A sidebar drop and an Inbox menu choice follow the same filing rules. */
export function moveToList(data: Data, selected: ReadonlySet<string>, listId: string) {
  const section = ensureDefaultSection(data, listId)
  const first = data.tasks.find((t) => t.sectionId === section.id && !t.parentId && !t.deletedAt && !t.doneAt)
  moveSelected(data, selected, section.id, { parentId: null, beforeId: first?.id })
}

/** From the toolbar, place the roots first. A drag gives an exact sibling position. */
export function moveSelected(data: Data, selected: ReadonlySet<string>, sectionId: string, target?: Destination) {
  if (!data.sections.some((s) => s.id === sectionId && !s.deletedAt)) throw new Error('Choose an existing column.')
  const { roots, ids } = selectedBranches(data.tasks, selected)
  const parentId = target?.parentId ?? null
  if (parentId && ids.has(parentId)) throw new Error('A task can’t be moved inside itself.')
  if (parentId && !data.tasks.some((t) => t.id === parentId && !t.deletedAt && t.sectionId === sectionId))
    throw new Error('Invalid parent.')
  const moved: Task[] = [], rest: Task[] = []
  let at = target ? -1 : 0
  for (const t of data.tasks) {
    if (target?.beforeId === t.id) at = rest.length
    if (ids.has(t.id)) t.sectionId = sectionId
    if (roots.has(t.id)) {
      t.parentId = parentId
      moved.push(t)
    } else rest.push(t)
  }
  if (at < 0) at = rest.length
  data.tasks = [...rest.slice(0, at), ...moved, ...rest.slice(at)]
}

export function trashSelected(data: Data, selected: ReadonlySet<string>) {
  const stamp = actionStamp(data, 'deletedAt')
  const { ids } = selectedBranches(data.tasks, selected)
  for (const t of data.tasks) if (ids.has(t.id)) t.deletedAt ??= stamp
}

/** Set the start day of each selected task without changing its length. */
export function scheduleSelected(data: Data, selected: ReadonlySet<string>, date: string | null) {
  for (const t of data.tasks) {
    if (!selected.has(t.id) || t.deletedAt) continue
    if (!date) updateFields(t, { date: null })
    else {
      const span = t.date && t.endDate ? ordinal(t.endDate) - ordinal(t.date) : 0
      updateFields(t, { date, endDate: span ? addDays(date, span) : null })
    }
  }
}

/** Moving bars together shifts each scheduled task by the same number of days.
 * Resizing a single edge only changes the bar under the pointer.
 */
export function shiftSelected(data: Data, selected: ReadonlySet<string>, days: number) {
  for (const t of data.tasks) {
    if (t.date && selected.has(t.id) && !t.deletedAt) updateFields(t, dates(editSpan(spanFor(t), 'move', days)))
  }
}

export interface DatePreview { id: string; span: Span; shift?: number }

export function previewDates(tasks: Task[], live: DatePreview, selected: ReadonlySet<string>) {
  return tasks.map((t) => {
    if (t.id === live.id) return { ...t, ...dates(live.span) }
    if (!live.shift || !t.date || !selected.has(t.id)) return t
    return { ...t, ...dates(editSpan(spanFor(t), 'move', live.shift)) }
  })
}

export function duplicateTasks(data: Data, selected: ReadonlySet<string>, files: ReadonlyMap<string, Attachment>) {
  const { roots, ids } = selectedBranches(data.tasks, selected)
  const copies = new Map<string, string>()
  const active = new Set<string>()
  const done = new Set<string>()
  for (const task of data.tasks) {
    if (task.deletedAt) continue
    active.add(task.id)
    if (task.doneAt) done.add(task.id)
    if (ids.has(task.id)) copies.set(task.id, uid())
  }
  const output: Task[] = []
  const createdAt = now()
  for (const original of data.tasks) {
    output.push(original)
    const id = copies.get(original.id)
    if (!id) continue
    const task = structuredClone(original)
    task.id = id
    task.createdAt = createdAt
    task.retired = 0
    if (task.doneAt) task.progress = task.previousProgress ?? 0
    task.doneAt = null
    delete task.previousProgress
    if (roots.has(original.id)) task.title = tr('{title} copy', { title: task.title || tr('Untitled') })
    if (task.parentId) {
      // Duplicating a finished child should not reopen its original parent.
      task.parentId = copies.get(task.parentId) ?? (done.has(task.parentId) ? null : task.parentId)
    }
    task.dependsOn = task.dependsOn.filter((other) => active.has(other)).map((other) => copies.get(other) ?? other)
    const links = new Map<string, string>()
    task.attachments = original.attachments.map((file) => {
      const copy = files.get(file.id)
      if (!copy) throw new Error('Couldn’t copy ' + file.name)
      links.set(file.id, attachmentUrl(copy))
      return copy
    })
    task.body = rewriteAttachmentLinks(task.body, links)
    output.push(task)
  }
  data.tasks = output
  return [...roots].map((root) => copies.get(root)!)
}
