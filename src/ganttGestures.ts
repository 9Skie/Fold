import type { PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { prerequisites } from './dependencies'
import { press, type Point } from './drag'
import { dates, editSpan, selectionSpan, spanFor, type DragMode } from './dateSpans'
import type { Task } from './model'
import { capture } from './motion'
import { uid } from './operations'
import type { GanttChart } from './useGantt'

/** Drawing a range, moving or resizing a bar and connecting two scheduled tasks. */
export function ganttGestures(chart: GanttChart) {
  const { api, tap, track, trayBox, rows, draft, setDraft, setWire, setLive, dropped,
    edges, unhover, blankAt, dayAt, rowAt, overChart } = chart
  const { scroller, px, x } = chart.timeline
  type Draft = NonNullable<GanttChart['draft']>
  const show = (next: Pick<Draft, 'sectionId' | 'span' | 'naming'> | null) => {
    capture()
    setDraft(next && { ...next, id: uid(), title: '' })
  }
  const draw = (e: PointerEvent) => {
    tap.current = !draft && e.target === track.current
    const row = e.target === track.current && blankAt(e.clientY)
    if (!row) return
    const from = dayAt(e.clientX)
    let span = selectionSpan(from, from)
    const scroll = edges()
    const dated = () => setLive({ id: row.id, span, at: span, drawn: true })
    const follow = (p: Point) => {
      const next = selectionSpan(from, dayAt(p.x))
      if (next.start === span.start && next.end === span.end) return
      span = next
      if (row.kind === 'add') setDraft((d) => d && { ...d, span })
      else dated()
    }
    press(e, {
      threshold: 4,
      mode: 'is-resizing-x',
      begin: () => {
        tap.current = false
        unhover()
        if (row.kind === 'add') return show({ sectionId: row.section.id, span, naming: false })
        capture()
        dated()
      },
      move: follow,
      tick: (p) => {
        scroll(p)
        follow(p)
      },
      end: (_, commit) => {
        if (row.kind === 'add') {
          if (!commit) return show(null)
          const el = scroller.current!
          const { scrollLeft } = el
          flushSync(() => setDraft((d) => d && { ...d, naming: true }))
          // The bar may still be growing, and the browser would pull its field into view with a jolt.
          el.scrollLeft = scrollLeft
          return
        }
        capture()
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
    let at = from
    let out = false
    let ghost: HTMLElement | null = null
    const scroll = edges()
    const follow = (p: Point) => {
      const t = trayBox.current?.getBoundingClientRect()
      const over = mode === 'move' && !!t && p.y > t.top
      if (over !== out) capture()
      out = over
      trayBox.current?.classList.toggle('target', out)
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
      const next = editSpan(from, mode, days)
      if (next.start === at.start && next.end === at.end) return
      at = next
      const whole = editSpan(from, mode, Math.round(days))
      if (whole.start !== span.start || whole.end !== span.end) span = whole
      setLive({ id: task.id, span, at, shift: group ? span.start - from.start : undefined })
    }
    press(e, {
      threshold: 3,
      mode: mode === 'move' ? 'is-dragging' : 'is-resizing-x',
      begin: () => {
        unhover()
        if (!group) api.selection.clear()
        setLive({ id: task.id, span, at })
      },
      move: follow,
      tick: (p) => {
        scroll(p)
        follow(p)
      },
      end: (_, commit) => {
        trayBox.current?.classList.remove('target')
        if (commit && out) dropped.current = { id: task.id, ghost: ghost! }
        else ghost?.remove()
        capture()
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
  return { show, draw, dragBar, connect }
}
