import { useState, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { prerequisites } from './dependencies'
import { press, type Point } from './drag'
import { clamp, dates, editSpan, firstDay, lastDay, selectionSpan, spanFor, type DragMode, type Span } from './dateSpans'
import type { Task } from './model'
import { capture, play } from './motion'
import { uid } from './operations'
import type { GanttChart } from './useGantt'

/** Keep the gesture in fractional days so it follows a scale change. Only
 * the tooltip and the drop use the rounded span. */
type Preview = { span: Span; shift?: number } & (
  | { at: Span }
  | { day: number; to: number }
)

/** Keep pointer updates inside the timeline. The rail and row layout stay put until release. */
export function useGanttGestures(chart: GanttChart) {
  const [gesture, setGesture] = useState<Preview | null>(null)
  // The native pointer and edge-scroll handlers run just before paint. Waiting
  // for a deferred render here leaves the bar one pointer event behind.
  const present = (next: Preview) => flushSync(() => setGesture(next))
  const { api, tap, track, trayBox, rows, draft, setDraft, setWire, setLive, dropped,
    edges, unhover, blankAt, dayAt, rowAt, overChart } = chart
  const { scroller, px, x, width } = chart.timeline
  const box = (s: Span) => ({ left: x(s.start) + 1.5, width: width(s) })
  const bounds = (p: Preview) => {
    if ('at' in p) return box(p.at)
    // A new bar starts as the whole day you pressed on. From there its end is right under the pointer.
    const left = Math.min(x(p.day) + 1.5, x(p.to))
    return { left, width: Math.max(6, Math.max(x(p.day + 1) - 1.5, x(p.to)) - left) }
  }
  const preview = gesture && { ...bounds(gesture), span: gesture.span, shift: gesture.shift }
  type Draft = NonNullable<GanttChart['draft']>
  const show = (next: Pick<Draft, 'sectionId' | 'span' | 'naming'> | null) => {
    capture()
    setDraft(next && { ...next, id: uid(), title: '' })
  }
  const draw = (e: PointerEvent) => {
    tap.current = !draft && e.target === track.current
    const row = e.target === track.current && blankAt(e.clientY)
    if (!row) return
    const from = clamp(dayAt(e.clientX), firstDay, lastDay + 1)
    const initial = selectionSpan(from, from)
    const scroll = edges()
    let last: number | undefined
    const follow = (p: Point) => {
      const to = clamp(dayAt(p.x), firstDay, lastDay + 1)
      if (to === last) return
      last = to
      present({ day: initial.start, to, span: selectionSpan(from, to) })
    }
    press(e, {
      threshold: 4,
      mode: 'is-resizing-x',
      begin: () => flushSync(() => {
        tap.current = false
        unhover()
        if (row.kind === 'add') return show({ sectionId: row.section.id, span: initial, naming: false })
        capture()
        setLive({ id: row.id, span: initial, at: initial, drawn: true })
      }),
      move: follow,
      tick: (p) => {
        scroll(p)
        follow(p)
      },
      end: (p, commit) => {
        // Release can be at a different pixel from the last move, especially while scrolling.
        const span = commit ? selectionSpan(from, dayAt(p.x)) : initial
        if (row.kind === 'add') {
          if (!commit) {
            setGesture(null)
            return show(null)
          }
          const el = scroller.current!
          const { scrollLeft } = el
          flushSync(() => {
            setGesture(null)
            setDraft((d) => d && { ...d, span, naming: true })
          })
          // Focusing the new field can pull the timeline sideways.
          el.scrollLeft = scrollLeft
          return
        }
        capture()
        setGesture(null)
        setLive(null)
        if (commit) api.update(row.id, dates(span))
      },
    })
  }
  /* Move, stretch, connect */
  const dragBar = (e: PointerEvent<HTMLElement>, task: Task) => {
    const mode = ((e.target as HTMLElement).dataset.edge ?? 'move') as DragMode
    const from = spanFor(task)
    const group = mode === 'move' && api.selection.includes(task.id)
    const grab = dayAt(e.clientX)
    let span = from
    let last: number | undefined
    let out = false
    let ghost: HTMLElement | null = null
    const scroll = edges()
    const follow = (p: Point) => {
      const tray = mode === 'move' ? trayBox.current : null
      const over = !!tray && p.y > tray.getBoundingClientRect().top
      const crossed = over !== out
      if (crossed) capture()
      out = over
      tray?.classList.toggle('target', out)
      if (out && !ghost) {
        ghost = document.body.appendChild(document.createElement('div'))
        ghost.className = 'ghost g-ghost'
        ghost.textContent = task.title
      }
      if (ghost) {
        ghost.style.translate = `${p.x + 10}px ${p.y - 14}px`
        ghost.style.opacity = out ? '1' : '0'
      }
      const days = out ? 0 : dayAt(p.x) - grab
      if (days !== last) {
        last = days
        span = editSpan(from, mode, Math.round(days))
        const at = editSpan(from, mode, days)
        present({ at, span, shift: group ? at.start - from.start : undefined })
      }
      // Over the tray the bar glides home. Back over the days it glides to the pointer.
      if (crossed) play()
    }
    press(e, {
      threshold: 3,
      mode: mode === 'move' ? 'is-dragging' : 'is-resizing-x',
      begin: () => flushSync(() => {
        unhover()
        if (!group) api.selection.clear()
        setLive({ id: task.id, span: from, at: from })
      }),
      move: follow,
      tick: (p) => {
        scroll(p)
        follow(p)
      },
      end: (p, commit) => {
        if (commit) follow(p)
        // From here the bar glides to its whole days.
        trayBox.current?.classList.remove('target')
        if (commit && out) dropped.current = { id: task.id, ghost: ghost! }
        else ghost?.remove()
        capture()
        setGesture(null)
        setLive(null)
        if (!commit) return
        if (out && group) api.selection.schedule(null)
        else if (out) api.update(task.id, { date: null })
        else if (group && from.start !== span.start) api.selection.shift(span.start - from.start)
        else if (span.start !== from.start || span.end !== from.end) api.update(task.id, dates(span))
      },
    })
  }
  const connect = (e: PointerEvent<HTMLElement>, task: Task) => {
    e.stopPropagation()
    tap.current = false
    let to: string | null = null
    const forbidden = prerequisites(api.taskById, task.id)
    const scroll = edges()
    press(e, {
      threshold: 2,
      begin: unhover,
      move: (p) => {
        const r = overChart(p) ? rows[rowAt(p.y)] : undefined
        const day = dayAt(p.x)
        const s = r?.kind === 'task' && r.task.date ? spanFor(r.task) : null
        const hit = s && day > s.start - 40 / px && day < s.end + 1 + 40 / px
        to = r && hit && !forbidden.has(r.id) ? r.id : null
        setWire({ from: task.id, to, x: x(day), y: p.y - track.current!.getBoundingClientRect().top })
      },
      tick: (p) => scroll(p, { upright: true }),
      end: (_, commit) => {
        capture()
        setWire(null)
        const target = to && api.taskById.get(to)
        if (commit && target && !target.dependsOn.includes(task.id)) {
          api.update(target.id, { dependsOn: [...target.dependsOn, task.id] })
        }
      },
    })
  }
  return { show, draw, dragBar, connect, box, preview }
}
