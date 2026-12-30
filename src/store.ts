import { type Data, type Patch } from './model'
import { patchTask, reconcile, withDefaultSections } from './operations'
import { scalarEdit, shareRows, TaskPositions } from './taskEdits'
import { validate } from './validate'
import { load, save, SaveQueue, unwrap, type Sink } from './persistence'

export function readLibrary(data: Data | null = load()) {
  if (!data) return null
  const library = structuredClone(validate(data))
  reconcile(library)
  return library
}

export type Change = (data: Data) => void
export type Edit = (change: Change, coalesce?: string) => boolean
type Snapshot = { data: Data; revision: number; error: string; canUndo: boolean; canRedo: boolean }

export class Store {
  private past: Data[] = []
  private future: Data[] = []
  private last = { key: '', at: 0 }
  private listeners = new Set<() => void>()
  private saves: SaveQueue
  private state: Snapshot
  private outline: Snapshot
  private positions?: TaskPositions
  private revision = 0
  // Async editors from a previous library must never edit a restored task with the same ID.
  private generation = 0
  get epoch() { return this.generation }
  constructor(
    initial: Data,
    private sink: Sink = save,
  ) {
    this.saves = new SaveQueue(initial, (error) => {
      if (this.state.error !== error) this.publish(this.state.data, error)
    }, sink)
    this.state = this.outline = { data: withDefaultSections(initial), revision: 0, error: '', canUndo: false, canRedo: false }
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.state
  task = (id: string) => {
    const { tasks } = this.state.data
    this.positions ??= new TaskPositions(tasks)
    return this.positions.get(tasks, id)
  }
  // Only the note editor and search read the actual text. A board or wheel
  // needs to know when the note icon appears, not each subsequent keystroke.
  workspace = () => this.outline
  private publish(data: Data, error = this.state.error, textOnly = false) {
    this.state = { data, revision: this.revision, error, canUndo: !!this.past.length, canRedo: !!this.future.length }
    if (!textOnly || this.outline.revision !== this.revision) this.outline = this.state
    for (const fn of this.listeners) fn()
  }
  private queue(data: Data, textOnly = false) {
    this.saves.queue(data)
    this.publish(data, this.state.error, textOnly)
  }
  autosave = () => this.saves.send()
  flush = () => this.saves.flush()
  finish = () => this.saves.flush(true)

  edit(change: Change, coalesce = '') {
    const previous = this.state.data
    const next = structuredClone(previous)
    change(next)
    reconcile(next, previous)
    validate(next)
    next.tasks = shareRows(previous.tasks, next.tasks)
    next.sections = shareRows(previous.sections, next.sections)
    next.lists = shareRows(previous.lists, next.lists)
    if (next.tasks === previous.tasks && next.sections === previous.sections && next.lists === previous.lists) return false
    this.positions = undefined
    this.commit(next, coalesce)
    return true
  }
  renameGroup(id: string, title: string) {
    const data = this.state.data
    const group = data.lists.some((item) => item.id === id) ? 'lists' : 'sections'
    const item = data[group].find((entry) => entry.id === id)
    if (!item || item.deletedAt || item.title === title) return
    if (typeof title !== 'string') throw new Error('Invalid title.')
    const renamed = data[group].map((entry) => entry === item ? { ...entry, title } : entry)
    this.commit({ ...data, [group]: renamed }, id + 'title')
  }
  updateTask(id: string, patch: Patch) {
    if (!scalarEdit(patch)) return this.edit((data) => patchTask(data, id, patch))
    this.positions ??= new TaskPositions(this.state.data.tasks)
    const next = this.positions.update(this.state.data, id, patch)
    if (!next) return
    const keys = Object.keys(patch)
    const field = keys.length === 1 ? keys[0] : ''
    const key = ['body', 'title', 'progress'].includes(field) ? id + field : ''
    this.commit(next.data, key, field === 'body' && next.samePresence)
  }
  private commit(next: Data, coalesce: string, textOnly = false) {
    const at = Date.now()
    if (!coalesce || this.last.key !== coalesce || at - this.last.at > 900 || this.future.length) {
      this.revision++
      this.past.push(this.state.data)
      if (this.past.length > 80) this.past.shift()
    }
    this.last = { at, key: coalesce }
    this.future = []
    this.queue(next, textOnly)
  }
  // View switching shouldn't become an undo step or change the view on undo.
  setView(id: string, view: Data['lists'][number]['view']) {
    const apply = (d: Data) => ({ ...d, lists: d.lists.map((l) => (l.id === id ? { ...l, view } : l)) })
    this.past = this.past.map(apply)
    this.future = this.future.map(apply)
    this.queue(apply(this.state.data))
  }
  replace(next: Data, purge = false) {
    if (!this.flush()) throw new Error('Save the current library before continuing.')
    const data = validate(next)
    const warning = this.sink(data, purge)
    this.adopt(data)
    return warning
  }
  restore(name: string, token: string) {
    if (!window.fold || !this.flush()) throw new Error('Save the current library before restoring.')
    const data = unwrap(window.fold.restoreBackup(name, token))
    this.adopt(structuredClone(validate(data)))
  }
  private adopt(data: Data) {
    this.generation++
    this.saves.reset(data)
    this.positions = undefined
    this.revision++
    this.last.key = ''
    this.past = []
    this.future = []
    this.publish(withDefaultSections(data), '')
  }
  undo = () => this.travel(this.past, this.future)
  redo = () => this.travel(this.future, this.past)
  private travel(from: Data[], to: Data[]) {
    const next = from.pop()
    if (next) {
      this.last.key = ''
      this.positions = undefined
      this.revision++
      to.push(this.state.data)
      this.queue(next)
    }
    return !!next
  }
}
