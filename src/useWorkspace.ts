import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type MouseEvent } from 'react'
import type { Api } from './api'
import { cancelGesture } from './drag'
import { explain, tr, type Label } from './language'
import { INBOX, dateKey, indexTasks, type Data, type View } from './model'
import { capture, fadeAway, play, revealRow } from './motion'
import { blank, createList, createSection, emptyTrash, insertTask, trashItem } from './operations'
import { summarize } from './progress'
import { inLanguage, indexPlaces } from './queries'
import { useShortcuts } from './ShortcutSettings'
import { Store } from './store'
import { useCompletion } from './useCompletion'
import { usePreferences } from './usePreferences'
import { taskId, useTaskSelection } from './useTaskSelection'

const titles: Record<string, Label> = { today: 'Today', calendar: 'Calendar', completed: 'Completed', trash: 'Trash' }
type Destination = { page: string; reveal?: string }

function useListRows(data: Data, listId?: string) {
  const sections = useMemo(() => listId
    ? data.sections.filter((s) => s.listId === listId && !s.deletedAt) : [], [data.sections, listId])
  const tasks = useMemo(() => {
    if (!sections.length) return []
    const ids = new Set(sections.map((s) => s.id))
    return data.tasks.filter((t) => ids.has(t.sectionId) && !t.deletedAt)
  }, [data.tasks, sections])
  return { sections, tasks }
}

// Coordinates navigation, edits and undo across all the views of one library.
export function useWorkspace(initial: Data | null, close: () => void) {
  const [store] = useState(() => new Store(initial ?? blank()))
  const { data: library, error, revision } = useSyncExternalStore(store.subscribe, store.workspace)
  const { prefs, pref } = usePreferences()
  const { language } = prefs
  const data = useMemo(() => inLanguage(library), [library, language])
  const { keys, setKeys } = useShortcuts(language)
  const [today, setToday] = useState(() => dateKey())
  const [destination, setDestination] = useState<Destination>(() => ({
    page: localStorage.getItem('fold-page') || INBOX,
  }))
  const { page, reveal } = destination
  /** What is open beside the view. Nothing opens by itself. */
  const [picked, setPicked] = useState<string | null>(null)
  const [naming, setNaming] = useState<string | null>(null)
  const [wide, setWide] = useState(false)
  const [retitling, setRetitling] = useState(false)
  const [toast, setToast] = useState<{ text: string; undo?: number; key: number } | null>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  // Every committed change animates from its previous position.
  useLayoutEffect(play, [data, prefs.collapsed, prefs.today, prefs.calendar])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), toast.undo ? 5000 : 3000)
    return () => clearTimeout(timer)
  }, [toast])

  /* Where we are */
  const hidden = (page === 'today' && !prefs.today) || (page === 'calendar' && !prefs.calendar)
  const here = !hidden && (Object.hasOwn(titles, page) || data.lists.some((l) => l.id === page && !l.deletedAt)) ? page : INBOX
  const list = data.lists.find((l) => l.id === here && !l.deletedAt)
  const { sections, tasks } = useListRows(data, list?.id)
  const custom = !!list && list.id !== INBOX
  // A jump uses Kanban for this visit. Only an explicit view switch is saved.
  const view = custom ? (reveal ? 'kanban' : list.view) : null
  const taskById = useMemo(() => indexTasks(data.tasks), [data.tasks])
  const place = useMemo(() => indexPlaces(data), [data.lists, data.sections])
  const item = (id: string, d = data) => {
    const task = d.tasks === data.tasks ? taskById.get(id) : d.tasks.find((t) => t.id === id)
    return task ?? d.sections.find((s) => s.id === id) ?? d.lists.find((l) => l.id === id)
  }
  const alive = (id: string, d = data) => {
    const entry = item(id, d)
    return entry && !entry.deletedAt
  }
  const selected = picked && alive(picked) ? picked : null

  useEffect(() => localStorage.setItem('fold-page', here), [here])
  useLayoutEffect(() => {
    if (destination.reveal) return revealRow(destination.reveal)
  }, [destination])

  // The buttons a screen puts in the top bar fade out with it. The title just changes.
  const bar = useCallback((el: HTMLElement | null) => {
    setSlot(el)
    return () => el?.querySelectorAll('button').forEach((b) => fadeAway(b, { opacity: 0 }))
  }, [here])

  const say = (text: string, undo = false) => setToast({ text, undo: undo ? store.snapshot().revision : undefined, key: Date.now() })
  const failed = (e: unknown) => say(e instanceof Error ? explain(e) : tr('Something went wrong'))
  const go = (id: string, task?: string) => {
    cancelGesture()
    selection.clear()
    setDestination({ page: id, reveal: task })
    setPicked(null)
    setNaming(null)
    setWide(false)
    setRetitling(false)
    close()
  }

  // Open just this path. A later, deliberate collapse still takes effect.
  const expandParents = (id: string) => {
    const task = taskById.get(id)
    if (!task?.parentId || task.doneAt || !prefs.collapsed.length) return
    const parents = new Set<string>()
    for (let p: string | null = task.parentId; p; p = taskById.get(p)!.parentId) parents.add(p)
    const collapsed = prefs.collapsed.filter((key) => !parents.has(key))
    if (collapsed.length !== prefs.collapsed.length) pref({ collapsed })
  }
  useLayoutEffect(() => {
    if (view === 'kanban' && selected) expandParents(selected)
  }, [view, selected])

  const showInList = (e: MouseEvent) => {
    if (here !== 'today' && here !== 'calendar') return
    const id = taskId(e.target)
    if (!id) return
    e.preventDefault()
    const task = taskById.get(id)
    if (!task || task.deletedAt || task.doneAt) return
    expandParents(id)
    go(place(task.sectionId).list.id, task.id)
  }

  // Hiding the current smart view, or undoing creation of the active list,
  // also dismisses its panel and selection.
  useLayoutEffect(() => {
    if (here !== page) go(here)
  }, [here, page])

  const show = (next: View) => {
    if (!list || (next === view && next === list.view)) return
    cancelGesture()
    selection.clear()
    // What you're typing is finished first, because its field leaves with the view.
    if (document.activeElement?.closest('.stage')) (document.activeElement as HTMLElement).blur()
    if (reveal) setDestination({ page: here })
    if (next !== list.view) store.setView(list.id, next)
    // Each view starts fresh. An open note doesn't come along.
    setPicked(null)
    setNaming(null)
    setWide(false)
  }

  /* Everything the views can do */
  const edit: Api['edit'] = (change, key) => {
    try {
      if (!key) capture()
      return store.edit(change, key)
    } catch (e) {
      failed(e)
      return false
    }
  }
  const completion = useCompletion(store, edit, say, setPicked)
  const selection = useTaskSelection(store, taskById, selected, (id) => {
    setWide(false)
    setNaming(null)
    setPicked(id)
  }, edit, say, keys)
  const api: Api = {
    selection,
    data,
    live: store,
    keys,
    language,
    taskById,
    place,
    groups: useMemo(() => summarize(data), [data.lists, data.tasks, data.sections]),
    today,
    selected,
    leaving: completion.leaving,
    naming,
    slot,
    collapsed: useMemo(() => new Set(prefs.collapsed), [prefs.collapsed]),
    edit,
    say,
    open(id, name = false) {
      selection.clear()
      setPicked(id)
      setNaming(name ? id : null)
      if (!id) setWide(false)
    },
    toggle: (id) => selection.ids.has(id) ? selection.toggle() : completion.toggle(id),
    trash(id) {
      if (id === INBOX || data.lists.some((l) => l.defaultSectionId === id)) return
      if (selection.ids.has(id)) return selection.remove()
      const kind = data.lists.some((l) => l.id === id) ? 'Deleted list “{title}”'
        : data.sections.some((s) => s.id === id) ? 'Deleted column “{title}”' : 'Deleted “{title}”'
      const { title } = item(id)!
      if (!edit((d) => trashItem(d, id))) return
      if (selected && !alive(selected, store.snapshot().data)) setPicked(null)
      if (here === id) go(INBOX)
      say(tr(kind, { title }), true)
    },
    update(id, patch) {
      try {
        if (!('body' in patch || 'title' in patch || 'progress' in patch)) capture()
        store.updateTask(id, patch)
      } catch (e) {
        failed(e)
      }
    },
    addTask(sectionId, title, place) {
      let id = ''
      const ok = edit((d) => { id = insertTask(d, sectionId, title, place).id })
      return ok ? id : ''
    },
    addColumn(listId, title, after) {
      let id = ''
      const ok = edit((d) => { id = createSection(d, listId, title, after).id })
      return ok ? id : ''
    },
    retitle(id, title) {
      try {
        store.renameGroup(id, title)
      } catch (e) {
        failed(e)
      }
    },
    collapse(id, closed) {
      if (prefs.collapsed.includes(id) === closed) return
      if (closed) selection.clear()
      capture()
      pref({ collapsed: closed ? [...prefs.collapsed, id] : prefs.collapsed.filter((x) => x !== id) })
    },
  }

  const exportCopy = async () => {
    try {
      completion.finishAll()
      if (window.fold && (await window.fold.exportLibrary(store.snapshot().data))) say(tr('Exported'))
    } catch (e) {
      failed(e)
    }
  }
  const undo = (redo = false) => {
    selection.clear()
    if (!redo && completion.cancelLast()) return
    capture()
    if (redo ? store.redo() : store.undo()) setToast(null)
  }

  const addList = (name: string) => {
    let id = ''
    if (edit((d) => { id = createList(d, name).id })) go(id)
    return id
  }
  const empty = () => {
    try {
      const next = structuredClone(store.snapshot().data)
      emptyTrash(next)
      const warning = store.replace(next, true)
      say(warning ? explain(warning) : tr('Trash emptied'))
    } catch (e) {
      failed(e)
    }
  }
  const restore = (name: string, token: string) => {
    completion.finishAll()
    cancelGesture()
    store.restore(name, token)
    go(INBOX)
    say(tr('Backup restored'))
  }
  return {
    api, store, error, prefs, pref, setKeys, setToday, finish: completion.finishAll,
    location: { here, list, custom, view, sections, tasks, go, show, showInList, reveal },
    header: { bar, title: list?.title ?? tr(titles[here]), retitling, setRetitling },
    panel: { wide, setWide },
    toast, canUndo: toast?.undo === revision && !completion.leaving.size, undo,
    exportCopy, restore, addList, empty,
  }
}
