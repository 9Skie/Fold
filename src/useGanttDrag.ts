import { scheduleSelected } from './batch'
import type { PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { edgeSpeed, press, type Point } from './drag'
import { clamp, dates, firstDay, lastDay, type Span } from './dateSpans'
import { groupKey } from './ganttLayout'
import { HEAD, ROW } from './GanttTimeline'
import type { Task } from './model'
import { calm, capture } from './motion'
import { draggedIds, isDated, listUnder, marker, pickUp, spotAmong, topOf, useDrop, type RowBox, type Spot } from './moving'
import { patchTask, placeBefore, updateFields } from './operations'
import type { GanttChart } from './useGantt'

export type Carry = ReturnType<typeof useGanttDrag>
export function useGanttDrag(chart: GanttChart) {
  const { api, host, track, trayBox, latest, dropped, node, index, loose, unhover, edges,
    setLive, setHeld, setGoal, overChart, dayAt, startDay } = chart
  const { scroller, rail, goTo, downTo } = chart.timeline
  /* Hold a task by its name and put it somewhere else, like a card in Kanban. From the tray it can also go on a day. */
  const drop = useDrop()
  const carry = (e: PointerEvent<HTMLElement>, task: Task) => {
    if ((e.target as Element).closest('button')) return
    const el = e.currentTarget
    const fromTray = el.matches('.loose')
    let ids: ReadonlySet<string>
    const all = api.taskById
    let dated: boolean
    /** What it's in, all the way out. On a day, that goes on top of its column, like a new task. */
    let card = task
    const scroll = edges()
    let up: ReturnType<typeof pickUp>
    let mark: ReturnType<typeof marker>
    /** What the pointer is over, and where it would go if you let go now. */
    let over: 'names' | 'days' | 'tray' | 'side' | null = null
    let spot: Spot | null = null
    let span: Span | null = null
    let at = 0
    let scrolled = 0

    /** Over its own place it stays there, unless you pull it to the left at the end of a group: then it steps out. */
    const among = (rows: RowBox[], p: Point, where: Parameters<typeof spotAmong>[3]): Spot | null => {
      const others = rows.filter((r) => !ids.has(r.id))
      if (api.selection.includes(task.id)) return spotAmong(others, p, all, where)
      const own = rows.filter((r) => ids.has(r.id))
      const end = own.at(-1)?.bottom ?? 0
      if (!own.length || p.y < own[0].top || p.y >= end) return spotAmong(others, p, all, where)
      const { from, to, sectionId } = where
      const floor = others.find((r) => r.top >= end)?.depth ?? 0
      let { depth } = own[0]
      let t = all.get(task.id)!
      const x = from(depth) + p.dx
      while (depth > floor && x < (from(depth) + from(depth - 1)) / 2) {
        t = all.get(t.parentId!)!
        depth--
      }
      if (depth === own[0].depth) return null
      const next = others.slice(others.findIndex((r) => r.id === t.id) + 1).find((r) => all.get(r.id)!.parentId === t.parentId)
      return { kind: 'between', sectionId, parentId: t.parentId, beforeId: next?.id, line: { x: from(depth), y: end, width: to(depth) - from(depth) } }
    }
    const amongNames = (p: Point): Spot | null => {
      const { rows, columns } = latest.current
      const view = scroller.current!.getBoundingClientRect()
      const names = rail.current!.getBoundingClientRect()
      const zero = track.current!.getBoundingClientRect().top
      const y = clamp(p.y, view.top + HEAD, view.bottom - 1)
      const i = Math.max(0, Math.floor((y - zero) / ROW))
      let n = columns.findLastIndex((c) => c.row <= i)
      // The upper edge of a column's name is the end of the one before it.
      const end = n > 0 && i === columns[n].row && y < zero + i * ROW + 10 && !columns[n - 1].closed
      if (end) n--
      const { row, id, closed } = columns[n]
      const inside: RowBox[] = []
      const limit = columns[n + 1]?.row ?? rows.length
      for (let j = row + 1; j < limit; j++) {
        const r = rows[j]
        if (r.kind === 'task') inside.push({
          id: r.id, depth: r.depth, top: zero + j * ROW, bottom: zero + (j + 1) * ROW,
          get el() { return node('name-' + r.id)! },
        })
      }
      if (closed || (i <= row + 1 && !end)) {
        const cards = inside.filter((r) => !r.depth)
        // What is already the first one here stays that, even if there are others without a date before it.
        const beforeId = cards[0]?.id === task.id ? cards[1]?.id : topOf(api.data, id, task.id)
        return { kind: 'into', sectionId: id, parentId: null, beforeId, el: node('name-' + id)! }
      }
      const step = Math.min(20, names.width / 12)
      return among(inside, { ...p, y }, {
        sectionId: id, from: (depth) => names.left + 24 + depth * step, to: () => names.right - 8, top: zero + (row + 2) * ROW,
      })
    }
    const amongLoose = (p: Point): Spot | null => {
      const list = trayBox.current!.querySelector('.g-loose')!
      const view = list.getBoundingClientRect()
      // Never behind the names of the columns, which stay while the tasks scroll.
      p = { ...p, y: clamp(p.y, view.top + list.querySelector('h3')!.offsetHeight, view.bottom - 1) }
      const away = (b: DOMRect) => Math.hypot(Math.max(b.left - p.x, 0, p.x - b.right), Math.max(b.top - p.y, 0, p.y - b.bottom))
      let column: HTMLElement | undefined
      let distance = Infinity
      for (const el of list.querySelectorAll<HTMLElement>(':scope > [data-flip]')) {
        const d = away(el.getBoundingClientRect())
        if (d < distance) { distance = d; column = el }
      }
      if (!column) return null
      const inside = [...column.querySelectorAll<HTMLElement>('.loose[data-flip]')].map((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return { el, id: el.dataset.flip!.slice('loose-'.length), depth: Number(el.style.getPropertyValue('--depth')), top, bottom }
      })
      const { left, right } = inside[0].el.getBoundingClientRect()
      return among(inside, p, {
        sectionId: column.dataset.flip!.slice('loose-'.length), from: (depth) => left + 20 + depth * 18, to: () => right, top: inside[0].top,
      })
    }

    const aim = (p: Point) => {
      const names = rail.current!.getBoundingClientRect()
      const view = scroller.current!.getBoundingClientRect()
      const tray = trayBox.current?.getBoundingClientRect()
      const side = listUnder(p)
      const next = side ? 'side'
        : p.x < names.left - 20 ? null
        : tray && p.y > tray.top ? 'tray'
        : !fromTray || (p.x < names.right && p.y > view.top) ? 'names'
        : overChart(p) ? 'days' : null
      if (over === 'days' && next !== 'days') {
        // The rows close up again, and where it would go is among what is left.
        capture()
        span = null
        flushSync(() => setLive(null))
      }
      over = next
      spot = side ?? (over === 'names' ? amongNames(p) : over === 'tray' && fromTray ? amongLoose(p) : null)
      mark.show(spot)
      trayBox.current?.classList.toggle('target', over === 'tray' && !fromTray)
      if (!fromTray) return
      setGoal(over === 'names' || over === 'side' ? null : spot && spot.kind !== 'list' ? spot.sectionId : task.sectionId)
      if (over !== 'days') return
      const day = clamp(dayAt(p.x), firstDay, lastDay)
      if (span && day === at) return
      const enters = !span
      // Rows make room when it comes in.
      if (enters) capture()
      at = day
      const start = Math.floor(day)
      if (span?.start !== start) span = { start, end: start }
      const preview = { id: task.id, span, at: { start: at - 0.5, end: at - 0.5 }, first: card.id }
      if (!enters) return setLive(preview)
      // Its row may be out of sight.
      flushSync(() => setLive(preview))
      latest.current.reveal(task.id, true)
    }

    press(e, {
      begin: () => {
        unhover()
        ids = draggedIds(api, task)
        dated = isDated(api.data, ids)
        while (card.parentId) card = all.get(card.parentId)!
        up = pickUp(e, el, `#root :is([data-flip="name-${task.id}"], .g-loose:not([inert]) [data-flip="loose-${task.id}"])`)
        if (api.selection.includes(task.id)) up.ghost.dataset.count = String(api.selection.ids.size)
        up.ghost.style.setProperty('--in', el.querySelector<HTMLElement>('.check')!.offsetLeft + 'px')
        mark = marker()
        setHeld({ id: task.id, ids, fromTray })
        if (!fromTray) return
        setGoal(task.sectionId)
        const row = index.get(task.sectionId)!
        goTo(scroller.current!.scrollLeft, downTo(row, api.collapsed.has(groupKey(task.sectionId)) ? 1 : 2))
      },
      move: (p) => {
        up.place(p)
        aim(p)
      },
      tick: (p) => {
        scroll(p, { sideways: over === 'days', upright: over === 'names' })
        const tray = over === 'tray' && fromTray && host.current!.querySelector('.g-loose')
        if (tray) {
          const b = tray.getBoundingClientRect()
          const speed = edgeSpeed(p.y, b.top, b.bottom, 22)
          if (Math.sign(speed) === Math.sign(p.dy)) tray.scrollTop += speed
        }
        // When the rows move under a still pointer, the target moves too.
        const el = scroller.current!
        const now = el.scrollLeft + el.scrollTop + (tray ? tray.scrollTop : 0)
        if (now !== scrolled) aim(p)
        scrolled = now
      },
      end: (_, commit) => {
        mark.remove()
        trayBox.current?.classList.remove('target')
        const clear = () => {
          setHeld(null)
          setGoal(null)
          setLive(null)
        }
        const land = (change?: () => void) => {
          if (change) return up.land(() => {
            dropped.current = { id: task.id }
            clear()
            change()
          })
          capture()
          flushSync(clear)
          up.land()
        }
        if (!commit) return land()
        if (over === 'days' && span) {
          // Its bar is there already. Only what you hold goes.
          capture()
          clear()
          api.collapse(groupKey(task.sectionId), false)
          const days = dates(span)
          api.edit((d) => {
            if (api.selection.includes(task.id)) scheduleSelected(d, api.selection.ids, days.date)
            else patchTask(d, task.id, days)
            const top = topOf(d, card.sectionId, card.id)
            if (top) placeBefore(d.tasks, card.id, top)
          })
          api.selection.clear()
          requestAnimationFrame(() => latest.current.reveal(task.id))
          const { ghost } = up
          ghost.animate([{}, { opacity: 0 }], { duration: calm() ? 0 : 120, fill: 'forwards' }).onfinish = () => ghost.remove()
          return
        }
        if (over === 'tray' && !fromTray) {
          if (!dated) return land()
          api.selection.clear()
          return land(() => api.edit((d) => {
            for (const t of d.tasks) {
              if (ids.has(t.id) && !t.doneAt && !t.deletedAt) updateFields(t, { date: null })
            }
          }))
        }
        const visible = new Set(over === 'names' ? latest.current.rows.map((r) => r.id) : loose.flatMap((c) => c.items.map((i) => i.id)))
        const place = spot && spot.kind !== 'list' ? spot : null
        const day = startDay()
        drop(task, spot, (change) => land(change && (() => {
          if (place && over === 'names') api.collapse(groupKey(place.sectionId), false)
          change()
        })), {
          shown: (id) => visible.has(id),
          // On its own and without a date it would be in the tray. Here it gets the same day as one you type.
          also: over === 'names' && place && !place.parentId && !dated ? (d) => {
            if (api.selection.includes(task.id)) scheduleSelected(d, api.selection.ids, dates(day).date)
            else patchTask(d, task.id, dates(day))
          } : undefined,
        })
      },
    })
  }
  return carry
}
