import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { useApi, type Prefs } from './api'
import { previewDates, type DatePreview } from './batch'
import { edgeSpeed, type Point } from './drag'
import { dates, ordinal, type Span } from './dateSpans'
import { ganttLayout, ganttRows, groupKey, visibleRows } from './ganttLayout'
import { HEAD, ROW, useTimeline } from './GanttTimeline'
import type { Section, Task } from './model'
import { calm, EASE, play } from './motion'
import { settle, topOf } from './moving'
import { placeBefore } from './operations'
import { useTaskOrder } from './useTaskSelection'
/** A new task, from the first day you press until it has a name. */
interface Draft {
  id: string
  sectionId: string
  span: Span
  naming: boolean
  title: string
}
export interface GanttOptions {
  listId: string
  sections: Section[]
  tasks: Task[]
  prefs: Prefs
  pref: (patch: Partial<Prefs>) => void
}

/** The chart, task rail and tray share one set of rows and one coordinate system.
 * Gestures read the latest layout when scrolling or expanding a column mid-drag.
 */
export function useGantt({ sections, tasks, prefs }: GanttOptions) {
  const api = useApi()
  const today = ordinal(api.today)
  const host = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const cell = useRef<HTMLDivElement>(null)
  const strips = useRef<(HTMLDivElement | null)[]>([])
  const trayBox = useRef<HTMLElement>(null)
  /** `at` is where the pointer holds it, `span` the days it will get. `drawn` when it had none before, `first` when its card goes on top. */
  const [live, setLive] = useState<(DatePreview & { at: Span; drawn?: boolean; first?: string }) | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  /** What you hold by its name, with everything in it. */
  const [held, setHeld] = useState<{ id: string; ids: ReadonlySet<string>; fromTray: boolean } | null>(null)
  /** The column that something from the tray belongs to. It's lit while you hold it. */
  const [goal, setGoal] = useState<string | null>(null)
  /** The task that is getting another subtask. */
  const [adding, setAdding] = useState<string | null>(null)
  const [wire, setWire] = useState<{ from: string; to: string | null; x: number; y: number } | null>(null)
  /** The press on empty space that is still going, unless it became a drag. */
  const tap = useRef(false)
  /** The row the keyboard is in. */
  const focused = useRef('')

  // Only giving an undated task its first bar can change the row layout.
  const shown = useMemo(() => {
    if (!live || (!live.first && !live.drawn)) return tasks
    const now = previewDates(tasks, live, api.selection.ids)
    const card = now.find((t) => t.id === live.first)
    const top = card && topOf({ tasks: now }, card.sectionId, card.id)
    if (top) placeBefore(now, card.id, top)
    return now
  }, [tasks, live?.id, live?.span, live?.first, live?.drawn, live?.shift, api.selection.ids])
  /** A folded column opens for what you hold over the days, or you wouldn't see which day it is. */
  const opened = live && goal
  const folded = useMemo(
    () => (opened ? new Set([...api.collapsed].filter((k) => k !== groupKey(opened))) : api.collapsed),
    [opened, api.collapsed],
  )
  const layout = useMemo(() => ganttLayout(sections, tasks, api.collapsed, adding), [sections, tasks, api.collapsed, adding])
  // During a drag only the chart previews the new dates. Keep the tray where it was.
  const rows = useMemo(() => shown === tasks && folded === api.collapsed
    ? layout.rows : ganttRows(sections, shown, folded, adding), [layout, sections, shown, folded, adding, tasks, api.collapsed])
  const { loose } = layout
  const total = rows.length
  useTaskOrder(() => [
    ...rows.flatMap((r) => r.kind === 'task' ? [r.id] : []),
    ...(prefs.unscheduled ? loose.flatMap((c) => c.items.map((i) => i.id)) : []),
  ])
  const index = useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows])
  const timeline = useTimeline({ tasks, today, rows, index, selected: api.selected, prefs })
  const { scroller, rail, origin, px, x, room, seen, reveal } = timeline
  const columns = useMemo(() => rows.flatMap((r, row) =>
    r.kind === 'section' ? [{ row, id: r.id, closed: r.closed }] : []), [rows])
  const latest = useRef({ reveal, rows, columns, origin, px })
  useLayoutEffect(() => { latest.current = { reveal, rows, columns, origin, px } })
  // Rows can close up while you look at the last ones.
  const first = Math.min(seen[2], total - (seen[3] - seen[2]))
  const last = first + seen[3] - seen[2]
  const nearRows = visibleRows(rows, first, last, index.get(focused.current), held ? index.get(held.id) : undefined)
  /** Part of what you hold by its name. */
  const lifted = (id: string) => !!held && !held.fromTray && held.ids.has(id)
  /* Pointer to day and row */
  const dayAt = (px_: number) => {
    const el = scroller.current!
    // A gesture can start before the change of scale has finished.
    const { origin, px } = latest.current
    return origin + (px_ - el.getBoundingClientRect().left - rail.current!.offsetWidth + el.scrollLeft) / px
  }
  const rowAt = (y: number) => Math.floor((y - track.current!.getBoundingClientRect().top) / ROW)
  const overChart = (p: { x: number; y: number }) => {
    const b = scroller.current!.getBoundingClientRect()
    return p.x > b.left + rail.current!.offsetWidth && p.x < b.right && p.y > b.top + HEAD && p.y < b.bottom
  }
  /** Holding something near an edge scrolls. It gathers and loses speed instead of jerking. */
  const edges = () => {
    let [vx, vy] = [0, 0]
    let rested = 0
    return (p: Point, { sideways = true, upright = false } = {}) => {
      const el = scroller.current!
      const b = el.getBoundingClientRect()
      const x = edgeSpeed(p.x, b.left + rail.current!.offsetWidth, b.right, 36)
      const y = edgeSpeed(p.y, b.top + HEAD, b.bottom, 28)
      const on = p.y <= b.bottom
      // Only once the pointer has actually headed for the edge. Coming in over it from the tray, it has to rest there.
      rested = !y ? 30 : on ? rested + 1 : 0
      vx += ((on && sideways && Math.sign(x) === Math.sign(p.dx) ? x : 0) - vx) * 0.12
      vy += ((on && upright && rested > 30 ? y : 0) - vy) * 0.12
      el.scrollBy(vx, vy)
    }
  }
  /**
   * A row you can draw in. The empty one under a column's name is the only place for a new task.
   * A subtask without a date has nothing in its row yet, and drawing there gives it one.
   */
  const blankAt = (y: number) => {
    const r = rows[rowAt(y)]
    return r?.kind === 'add' || (r?.kind === 'task' && !r.task.date) ? r : null
  }
  const hover = (e: PointerEvent) => {
    // A name you hold has its own marker. A bar only moves sideways, so its own row stays lit.
    const i = live ? index.get(live.id) ?? -1 : held ? -1 : rowAt(e.clientY)
    const inside = i >= 0 && i < total
    for (const s of strips.current) if (s) Object.assign(s.style, { opacity: inside ? 1 : 0, transform: `translateY(${i * ROW}px)` })
    const el = cell.current!
    const on = e.target === track.current && !draft && !live && !held && !wire && !!blankAt(e.clientY)
    const was = el.classList.contains('on')
    el.classList.toggle('on', on)
    if (!on) return
    const at = `translate(${x(Math.floor(dayAt(e.clientX))) + 1.5}px, ${i * ROW + 7}px)`
    // It glides from day to day, but it doesn't come flying in from where it last was.
    if (!was) el.style.transition = 'none'
    el.style.transform = at
    if (!was) {
      el.getBoundingClientRect()
      el.style.transition = ''
    }
  }
  const unhover = () => {
    for (const s of strips.current) if (s) s.style.opacity = '0'
    cell.current!.classList.remove('on')
  }

  // Something may still be on its way down from the last change.
  useLayoutEffect(() => () => settle(), [tasks, api.collapsed, adding, live === null])

  /* What you let go of is in view, wherever it is now. A bar goes to its task in the tray, or to its name if another date keeps its card here. */
  const dropped = useRef<{ id: string; ghost?: HTMLElement } | null>(null)
  useLayoutEffect(() => {
    if (!dropped.current) return
    const { id, ghost } = dropped.current
    dropped.current = null
    const el = host.current!.querySelector(`.g-loose:not([inert]) [data-flip="loose-${id}"], [data-flip="name-${id}"]`)
    // Before play(), so this and the others making room are one movement.
    el?.scrollIntoView({ block: 'nearest' })
    if (!ghost) return
    // With the tray hidden, there is only its header to go to.
    const to = (el?.querySelector('.title') ?? trayBox.current?.querySelector('h2'))?.getBoundingClientRect()
    if (!to || calm()) return ghost.remove()
    ghost.animate(
      [{}, { opacity: 1, offset: 0.95 }, { translate: `${to.left - 11}px ${to.top - 4}px`, rotate: '0deg', opacity: 0 }],
      { duration: 280, easing: EASE },
    ).onfinish = () => ghost.remove()
  }, [live, held])

  /* Draw a new task */
  useLayoutEffect(play, [draft === null, live, held, adding, wire === null])
  const node = (flip: string) => host.current!.querySelector<HTMLElement>(`[data-flip="${flip}"]`)
  /** It was made in the empty row. That one is back above it, and the new one is the first of its column. */
  const create = (sectionId: string, title: string, span: Span, id?: string) => {
    const added = api.addTask(sectionId, title, { id, first: true, patch: dates(span) })
    requestAnimationFrame(() => latest.current.reveal(added))
  }
  /** Without a day of its own it starts today, or in the middle of the days you're looking at. */
  const startDay = () => {
    const from = origin + scroller.current!.scrollLeft / px
    const days = room() / px
    const start = today > from && today < from + days - 1 ? today : Math.floor(from + days / 2)
    return { start, end: start }
  }

  return {
    api, timeline, today, host, track, cell, strips, trayBox, tap, focused, latest, dropped,
    live, setLive, held, setHeld, draft, setDraft, goal, setGoal, wire, setWire, setAdding,
    rows, index, first, last, nearRows, loose, total, lifted, node, create, startDay,
    dayAt, rowAt, overChart, edges, blankAt, hover, unhover,
  }
}
export type GanttChart = ReturnType<typeof useGantt>
