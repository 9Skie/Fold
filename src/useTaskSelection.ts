import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { useApi, type Api } from './api'
import type { Attachment, Priority, TaskMap } from './model'
import { duplicateTasks, moveSelected, moveToList, scheduleSelected, selectedBranches, shiftSelected, trashSelected, type Destination } from './batch'
import { explain, someTasks, tr } from './language'
import { completeTasks } from './operations'
import { inLanguage } from './queries'
import { actionFor, type Bindings } from './shortcuts'
import type { Store } from './store'
import { typing } from './useCommands'

export const taskMarker = (id: string, marked: boolean) => ({
  'data-task': id, 'data-marked': marked || undefined, 'aria-description': marked ? tr('Selected') : undefined,
})

const empty: ReadonlySet<string> = new Set()
export const taskId = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>('[data-task]')?.dataset.task : undefined
const modified = (e: MouseEvent | PointerEvent) => e.metaKey || e.ctrlKey || e.shiftKey

/** Virtual rows and wheel slices can have a different order from the DOM. */
export function useTaskOrder(get: () => string[]) {
  const { order } = useApi().selection
  useLayoutEffect(() => {
    order.current = get
    return () => { order.current = null }
  }, [get, order])
}

export function useTaskSelection(
  store: Store, tasks: TaskMap, picked: string | null, show: (id: string | null) => void,
  edit: Api['edit'], say: Api['say'], keys: Bindings,
) {
  const [selection, setSelection] = useState(empty)
  const [copying, setCopying] = useState(false)
  const order = useRef<(() => string[]) | null>(null)
  const anchor = useRef<string | null>(null)
  const generation = useRef(0)
  const ids = useMemo(() => {
    if (!selection.size) return empty
    return new Set([...selection].filter((id) => {
      const task = tasks.get(id)
      return task && !task.deletedAt
    }))
  }, [selection, tasks])
  const clear = () => {
    generation.current++
    anchor.current = null
    setSelection(empty)
  }
  const visible = () => {
    const shown = order.current?.() ?? [...document.querySelectorAll<HTMLElement>('.view:not([inert]) [data-task]')]
      .map((node) => node.dataset.task!)
    return [...new Set(shown.filter((id) => tasks.has(id) && !tasks.get(id)?.deletedAt))]
  }
  const choose = (next: Set<string>) => {
    generation.current++
    // A previous field or sidebar button must not receive selection shortcuts.
    if (document.activeElement instanceof HTMLElement && !document.activeElement.closest('.view'))
      document.activeElement.blur()
    setSelection(next.size ? next : empty)
    show(null)
  }
  const selectAll = () => {
    const rows = visible()
    if (!rows.length) return
    anchor.current = rows[0]
    choose(new Set(rows))
  }
  const gestures = {
    onPointerDownCapture(e: PointerEvent) {
      if (e.button === 0 && modified(e) && taskId(e.target) && !(e.target as Element).closest('button')) {
        e.stopPropagation()
        e.preventDefault()
      }
    },
    onClickCapture(e: MouseEvent) {
      const id = taskId(e.target)
      if ((e.target as Element).closest('button, input, textarea, [role="dialog"]')) return
      if (!modified(e)) {
        clear()
        anchor.current = id ?? null
        return
      }
      if (!id || !tasks.has(id)) return
      e.preventDefault()
      e.stopPropagation()
      const next = new Set(ids)
      const start = anchor.current ?? picked
      if (e.shiftKey && start) {
        const rows = visible()
        const a = rows.indexOf(start), b = rows.indexOf(id)
        if (a >= 0 && b >= 0) {
          if (!e.metaKey && !e.ctrlKey) next.clear()
          for (const row of rows.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(row)
          anchor.current = start
          return choose(next)
        }
      }
      if (!ids.size && picked && tasks.has(picked) && visible().includes(picked)) next.add(picked)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      anchor.current = id
      choose(next)
    },
  }

  const apply = (change: Parameters<Api['edit']>[0], message: string) => {
    if (!edit(change)) return false
    clear()
    say(message, true)
    return true
  }
  const reopen = !!ids.size && [...ids].every((id) => tasks.get(id)?.doneAt)
  const count = { tasks: someTasks(ids.size) }
  const toggle = () => apply((d) => completeTasks(d, ids, !reopen), tr(reopen ? 'Reopened {tasks}' : 'Completed {tasks}', count))
  const remove = () => apply((d) => trashSelected(d, ids), tr('Deleted {tasks}', count))
  const includes = (id: string) => ids.size > 1 && ids.has(id)
  const send = (id: string, listId: string) => {
    const data = inLanguage(store.snapshot().data)
    const list = data.lists.find((l) => l.id === listId && !l.deletedAt)
    const task = store.task(id)
    if (!list || !task || task.deletedAt) return false
    const group = includes(id)
    const moving = group ? ids : new Set([id])
    const open = picked && store.task(picked)
    const column = list.defaultSectionId && data.sections.find((s) => s.id === list.defaultSectionId)
    const place = list.title + (column ? ' · ' + column.title : '')
    const moved = apply(
      (d) => moveToList(d, moving, listId),
      group ? tr('Moved {tasks} to {place}', { ...count, place }) : tr('Moved to {place}', { place }),
    )
    if (moved && open && store.task(open.id)?.sectionId !== open.sectionId) show(null)
    return moved
  }
  const move = (to: string, target?: Destination, also?: Parameters<Api['edit']>[0]) => apply((d) => {
    moveSelected(d, ids, to, target)
    also?.(d)
  }, tr('Moved {tasks}', count))
  const priority = (value: Priority) => apply((d) => {
    for (const t of d.tasks) if (ids.has(t.id)) t.priority = value
  }, tr('Updated {tasks}', count))
  const shift = (days: number) => apply((d) => shiftSelected(d, ids, days), tr('Moved scheduled tasks'))
  const schedule = (date: string | null) => apply((d) => scheduleSelected(d, ids, date), tr('Updated {tasks}', count))

  const duplicate = async (id?: string) => {
    if (copying) return
    const focus = id ?? picked ?? taskId(document.activeElement)
    const selected = id || !ids.size ? new Set(focus ? [focus] : []) : ids
    if (!selected.size) return
    const request = generation.current
    const before = store.snapshot().data
    const { roots, ids: branch } = selectedBranches(before.tasks, selected)
    if (!roots.size) return
    const sources = before.tasks.filter((t) => branch.has(t.id) && !t.deletedAt)
    const files = new Map<string, Attachment>()
    let committed = false
    setCopying(true)
    try {
      for (const task of sources) for (const file of task.attachments) {
        if (!window.fold) throw new Error('Copy attachments in the desktop app.')
        files.set(file.id, await window.fold.copyFile(file.id))
        // Navigating away should not open a copy over the new view.
        if (generation.current !== request) return
      }
      if (sources.some((t) => store.task(t.id) !== t) || (files.size && store.snapshot().data.tasks !== before.tasks))
        throw new Error('The tasks changed while copying. Try again.')
      let copies: string[] = []
      committed = edit((d) => { copies = duplicateTasks(d, selected, files) })
      if (!committed) return
      clear()
      if (copies.length === 1) show(copies[0])
      say(copies.length === 1 ? tr('Duplicated task') : tr('Duplicated {tasks}', { tasks: someTasks(copies.length) }), true)
    } catch (e) {
      say(tr('Couldn’t duplicate. {why}', { why: explain(e) }))
    } finally {
      if (!committed) await Promise.allSettled([...files.values()].map((file) => window.fold!.discardUpload(file.id)))
      setCopying(false)
    }
  }

  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || typing() || e.isComposing || document.querySelector('dialog[open], [role=dialog]')) return
    if (document.documentElement.matches('.is-dragging, .is-resizing-x, .is-resizing-y')) return
    if (e.key !== 'Escape' && (e.target as Element).closest?.('button, [data-list]')) return
    const action = actionFor(keys, e, document.querySelector('.view:not([inert]) [data-wheel]') ? 'Radial' : 'Tasks')
    if (e.key === 'Escape') clear()
    else if (action === 'toggle' || action === 'checkSlice') { if (!e.repeat) toggle() }
    else if (action === 'remove' || action === 'removeSlice') { if (!e.repeat) remove() }
    else return
    e.preventDefault()
    e.stopPropagation()
  })
  useEffect(() => {
    if (!ids.size) return
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [ids.size])
  const mark = (id: string) => taskMarker(id, ids.has(id))
  return { ids, includes, mark, order, gestures, clear, selectAll, reopen, toggle, remove, send, move, shift, priority, schedule, duplicate, copying }
}

export type TaskSelection = ReturnType<typeof useTaskSelection>
