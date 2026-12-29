import type { TaskSelection } from './useTaskSelection'
import type { Bindings } from './shortcuts'
import { createContext, use } from 'react'
import type { Data, Patch, Placement, TaskMap } from './model'
import type { Change, Store } from './store'
import type { Groups } from './progress'
import type { indexPlaces } from './queries'
export type { Patch, Placement } from './model'

/** Everything a view can do. All of it is undoable and saved automatically. */
export interface Api {
  /** A view only needs the presence of note text. Read full notes through live. */
  data: Data
  live: Pick<Store, 'subscribe' | 'snapshot' | 'task' | 'epoch'>
  groups: Groups
  taskById: TaskMap
  place: ReturnType<typeof indexPlaces>
  keys: Bindings
  selection: TaskSelection
  today: string
  /** The open task, if there is one. In Radial this can also be a column or the list itself. */
  selected: string | null
  /** Just checked off, still visible for a moment before moving to Completed. */
  leaving: ReadonlySet<string>
  collapsed: ReadonlySet<string>
  /** Item whose name should be ready to type over. */
  naming: string | null
  slot: HTMLElement | null
  edit: (change: Change, key?: string) => boolean
  open: (id: string | null, name?: boolean) => void
  toggle: (id: string) => void
  trash: (id: string) => void
  update: (id: string, patch: Patch) => void
  addTask: (sectionId: string, title: string, place?: Placement) => string
  addColumn: (listId: string, title: string, after?: string) => string
  retitle: (id: string, title: string) => void
  collapse: (id: string, closed: boolean) => void
  say: (message: string, undo?: boolean) => void
}

export const ApiContext = createContext<Api>(null!)
export const useApi = () => use(ApiContext)

export { attachmentUrl } from './asset-links'

export type Prefs = {
  theme: 'dark' | 'light' | 'system'
  sidebar: boolean
  today: boolean
  calendar: boolean
  collapsed: string[]
  side: number
  /** Width of the names in the Gantt. */
  names: number
  panel: number
  /** Whether the Gantt shows its unscheduled tasks, and how much room they have. */
  unscheduled: boolean
  tray: number
  scale: 'Day' | 'Week' | 'Month'
}
export const defaults: Prefs = {
  theme: 'dark',
  sidebar: true,
  today: true,
  calendar: true,
  collapsed: [],
  side: 236,
  names: 240,
  panel: 460,
  unscheduled: true,
  tray: 172,
  scale: 'Day',
}
