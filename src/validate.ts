import { INBOX, dateKey, day, type Data, type Task } from './model'

const isString = (v: unknown) => typeof v === 'string'
const optionalString = (v: unknown) => v == null || isString(v)
const percent = (v: number) => Number.isFinite(v) && v >= 0 && v <= 100
const iso = (v: string | null) => v === null || (/^\d{4}-\d\d-\d\d$/.test(v) && dateKey(day(v)) === v)
export const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,90}$/.test(id)

function check(ok: unknown, msg: string) {
  if (!ok) throw new Error('Invalid Fold library. ' + msg)
}

/** Fields which can change without modifying the task graph. */
export function validateTaskFields(t: Task) {
  check(
    isString(t.title) &&
      isString(t.body) &&
      Number.isInteger(t.retired) &&
      t.retired >= 0 &&
      percent(t.progress) &&
      (t.manualProgress === undefined || percent(t.manualProgress)) &&
      (t.previousProgress === undefined || percent(t.previousProgress)) &&
      [0, 1, 2, 3].includes(t.priority) &&
      optionalString(t.doneAt) &&
      optionalString(t.deletedAt) &&
      isString(t.createdAt),
    'Check task fields.',
  )
  check(
    iso(t.date) &&
      iso(t.endDate) &&
      (!t.endDate || (t.date && t.endDate >= t.date)),
    'Check dates.',
  )
}

/** Reject invalid data before rendering, persisting or restoring a backup. */
export function validate(value: unknown): Data {
  const data = value as Data
  check(
    data &&
      data.version === 1 &&
      Array.isArray(data.lists) &&
      Array.isArray(data.sections) &&
      Array.isArray(data.tasks),
    'Expected a version 1 library.',
  )
  const taken = new Set<string>()
  const claim = (id: string) => {
    check(validId(id) && !taken.has(id), 'Duplicate or invalid identifier.')
    taken.add(id)
  }
  const lists = new Map(data.lists.map((l) => [l.id, l]))
  const sections = new Map(data.sections.map((s) => [s.id, s]))
  const tasks = new Map(data.tasks.map((t) => [t.id, t]))
  check(
    lists.has(INBOX) &&
      sections.get(INBOX)?.listId === INBOX &&
      !lists.get(INBOX)?.deletedAt &&
      !sections.get(INBOX)?.deletedAt,
    'Missing Inbox.',
  )
  for (const l of data.lists) {
    claim(l.id)
    check(
      isString(l.title) && ['kanban', 'gantt', 'radial'].includes(l.view) && optionalString(l.deletedAt),
      'Check list fields.',
    )
    if (l.defaultSectionId !== undefined) {
      const column = sections.get(l.defaultSectionId)
      check(l.id !== INBOX && column?.listId === l.id && (l.deletedAt || !column.deletedAt),
        'Check the list’s default column.')
    }
  }
  check(data.sections.filter((s) => s.id === INBOX).length === 1, 'Duplicate Inbox section.')
  for (const s of data.sections) {
    if (s.id !== INBOX) claim(s.id)
    check(
      isString(s.title) &&
        lists.has(s.listId) &&
        optionalString(s.deletedAt) &&
        (s.retired === undefined || (Number.isInteger(s.retired) && s.retired >= 0)) &&
        (!lists.get(s.listId)?.deletedAt || s.deletedAt),
      'Check sections.',
    )
  }
  for (const t of data.tasks) {
    claim(t.id)
    validateTaskFields(t)
    check(sections.has(t.sectionId) && (!sections.get(t.sectionId)?.deletedAt || t.deletedAt), 'Check task section.')
    check(Array.isArray(t.dependsOn) && t.dependsOn.every((id) => tasks.has(id)), 'Unknown dependency.')
    if (t.parentId !== null) {
      const p = tasks.get(t.parentId)
      check(p && p.sectionId === t.sectionId && (!p.deletedAt || t.deletedAt), 'Invalid task parent.')
    }
    check(Array.isArray(t.attachments), 'Missing attachment list.')
    for (const a of t.attachments) {
      claim(a.id)
      check(
        isString(a.name) && isString(a.type) && Number.isSafeInteger(a.size) && a.size >= 0,
        'Check attachments.',
      )
    }
  }
  // Kahn's algorithm keeps validation linear even for deep outlines and shared blockers.
  const order = new Map(data.tasks.map((t, i) => [t.id, i]))
  for (const edges of [
    data.tasks.map((t) => (t.parentId ? [t.parentId] : [])),
    data.tasks.map((t) => t.dependsOn),
  ]) {
    const counts = edges.map(() => 0)
    for (const outgoing of edges) for (const id of outgoing) counts[order.get(id)!]++
    const ready = counts.flatMap((n, i) => (n === 0 ? [i] : []))
    for (let i = 0; i < ready.length; i++) {
      for (const id of edges[ready[i]]) {
        const idx = order.get(id)!
        if (!--counts[idx]) ready.push(idx)
      }
    }
    check(ready.length === edges.length, 'Circular task links.')
  }
  return data
}
