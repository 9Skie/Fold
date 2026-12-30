import { useMemo, useState, type CSSProperties } from 'react'
import { X } from 'lucide-react'
import { shortRange } from './dates'
import { ganttGestures } from './ganttGestures'
import { dates, monday, spanFor, type Span } from './dateSpans'
import { addKey, arrow, partitions, type TaskRow } from './ganttLayout'
import { ROW, scaleOpacity } from './GanttTimeline'
import { statusOf, type Task } from './model'
import { captureFrom, fadeAway } from './motion'
import { createTask } from './operations'
import { keepFocus, meaning, Rename } from './ui'
import type { GanttChart } from './useGantt'
/** What goes away on its own fades instead of blinking off. */
const fades = (el: HTMLElement | null) => () => fadeAway(el!)
/** A name you just typed goes down with its bar, to the row it gets. */
const rides = (el: HTMLElement | null) => () => fadeAway(el!, { opacity: 0, translate: `0 ${ROW}px` })

export function GanttBars({ chart }: { chart: GanttChart }) {
  const { api, rows, first, last, live, index, today, draft, setDraft, create, wire, lifted, tap,
    track, blankAt, dayAt, unhover, strips, goal, nearRows, total, cell } = chart
  const { origin, px, x, width, scroller, room, zooming, seen } = chart.timeline
  const { show, draw, dragBar, connect } = ganttGestures(chart)
  const [near, setNear] = useState('')
  /** The ones with a bar. */
  const { byId, linked } = useMemo(() => {
    const barred = rows.filter((r): r is TaskRow => r.kind === 'task' && !!r.task.date)
    return { byId: new Map(barred.map((r) => [r.id, r])), linked: barred.filter((r) => r.task.dependsOn.length) }
  }, [rows])
  const spanOf = (task: Task) => (live?.id === task.id ? live.at : spanFor(task))
  /** What is written beside a bar goes on its right, unless there's no room left. */
  const beside = (s: Span) => {
    const at = (day: number) => x(day) - scroller.current!.scrollLeft
    return at(s.end + 1) + 200 < room() ? '' : at(s.start) > 200 ? ' before' : ' inside'
  }
  /** The name of a new bar stays inside the part you see of it. Its row shows all of it. */
  const within = (s: Span) => {
    const from = x(s.start) + 1.5 - scroller.current!.scrollLeft
    const left = Math.max(0, -from)
    return { left, width: Math.min(width(s), room() - from) - left }
  }
  const arrows = useMemo(() => linked.flatMap(({ task }) =>
    task.dependsOn.flatMap((id) => {
      const blocker = byId.get(id)
      if (!blocker) return []
      const from = { x: x(spanOf(blocker.task).end + 1) - 1.5, row: index.get(id)! }
      const to = { x: x(spanOf(task).start) + 1.5, row: index.get(task.id)! }
      if (Math.max(from.row, to.row) < first || Math.min(from.row, to.row) >= last) return []
      return [{ key: id + ':' + task.id, id, task, ...arrow(from, to, ROW) }]
    }),
  ), [linked, byId, index, live, origin, px, first, last])
  const wireFrom = wire && byId.get(wire.from)
  const drawnAt = draft ? index.get(addKey(draft.sectionId)) : undefined
  const base = monday(origin)
  return (
    <div
      ref={track}
      className={'g-track' + (zooming ? ' zooming' : '')}
      style={{ '--week': 7 * px + 'px', '--offset': x(base) + 'px', '--weekend': 1 - scaleOpacity('Month', px) } as CSSProperties}
      onPointerDown={draw}
      onMouseDown={keepFocus}
      onClick={(e) => {
        if (e.target !== track.current || !tap.current) return
        const row = blankAt(e.clientY)
        if (!rows.length) return document.getElementById('column-adder')?.focus()
        if (!row) return api.open(null)
        const day = Math.floor(dayAt(e.clientX))
        const span = { start: day, end: day }
        unhover()
        if (row.kind === 'add') return show({ sectionId: row.section.id, span, naming: true })
        // The bar is there at once, in place of the outline.
        const { left, top } = track.current.getBoundingClientRect()
        captureFrom('bar-' + row.id, { left: left + x(day) + 1.5, top: top + index.get(row.id)! * ROW + 7 })
        api.update(row.id, dates(span))
      }}
    >
      <div className="g-strip" ref={(el) => { strips.current[1] = el }} />
      {goal && <div className="g-lit" ref={fades} style={{ top: index.get(goal)! * ROW }} />}
      {partitions(seen[0], seen[1], 'Month').map((s) => <i key={s.start} className="g-line" style={{ left: x(s.start) }} />)}
      <i className="g-line now" style={{ left: x(today + 0.5) }} />
      {nearRows.map((r) => r.kind === 'section' && index.get(r.id)! > 0 && (
        <i key={r.id} className="g-rule" data-flip={'rule-' + r.id} style={{ top: index.get(r.id)! * ROW }} />
      ))}
      {total > 0 && <i className="g-rule" data-flip="rule-end" style={{ top: total * ROW }} />}
      <div className="g-cell" ref={cell} style={{ width: width({ start: 0, end: 0 }) }} />
      <svg key={origin} className={'g-arrows' + (live ? ' live' : '')}>
        {arrows.map((a) => (
          <g
            key={a.key}
            className={'g-arrow' + (near === a.key ? ' near' : '')}
            data-flip={'line-' + a.key}
            onPointerEnter={() => setNear(a.key)}
            onPointerLeave={() => setNear('')}
          >
            <path className="hit" d={a.line} />
            <path className="line" d={a.line} />
            <path className="line" d={a.head} />
          </g>
        ))}
      </svg>
      {nearRows.map((r) => {
        if (r.kind !== 'task' || !r.task.date) return null
        const { id, task } = r
        const s = spanOf(task)
        const moving = live?.id === id
        const status = statusOf(task, api.taskById, api.today)
        return (
          <div
            key={id}
            data-bar={id}
            data-unsorted={api.groups.get(task.sectionId)?.unsorted || undefined}
            {...api.selection.mark(id)}
            data-flip={'bar-' + id}
            data-title={task.title}
            title={meaning(status)}
            className={[
              'g-bar', status,
              moving && (live.drawn ? 'drafted' : 'live'), api.selected === id && 'current', wire?.to === id && 'target',
              lifted(id) && 'lifted', api.leaving.has(id) && 'leaving',
            ].filter(Boolean).join(' ')}
            style={{ top: index.get(id)! * ROW + 7, left: x(s.start) + 1.5, width: width(s), '--at': task.progress + '%' } as CSSProperties}
            onPointerDown={(e) => dragBar(e, task)}
            // The second half of a double-click on an empty day lands on the new bar.
            onClick={(e) => e.detail < 2 && api.open(id)}
          >
            <div className="edge left" data-edge="left" />
            <div className="edge right" data-edge="right" />
            <div
              className="dot"
              title="Drag to the task that depends on this one"
              onPointerDown={(e) => connect(e, task)}
              onClick={(e) => e.stopPropagation()}
            />
            {moving && <span className={'g-tip' + beside(s)} ref={fades}>{shortRange(task, api.today)}</span>}
          </div>
        )
      })}
      {/* Above the bars, so a bar never covers one. */}
      {arrows.map((a) => (
        <button
          key={a.key}
          className={'g-cut' + (near === a.key ? ' near' : '')}
          aria-label={'Remove dependency of ' + a.task.title}
          tabIndex={-1}
          style={{ left: a.cut[0], top: a.cut[1] }}
          onPointerEnter={() => setNear(a.key)}
          onPointerLeave={() => setNear('')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            setNear('')
            api.update(a.task.id, { dependsOn: a.task.dependsOn.filter((id) => id !== a.id) })
            api.say('Dependency removed', true)
          }}
        >
          <X size={12} strokeWidth={2.6} />
        </button>
      ))}
      {draft && drawnAt !== undefined && (
        <div
          className={'g-bar drafted ' + statusOf(createTask('', '', null, dates(draft.span)), api.taskById, api.today)}
          data-flip={'bar-' + draft.id}
          style={{ top: drawnAt * ROW + 7, left: x(draft.span.start) + 1.5, width: width(draft.span) }}
        >
          {draft.naming ? (
            <div ref={rides} className="g-field" style={within(draft.span)}>
              <Rename
                value=""
                label="New task"
                type={(title) => setDraft((d) => d && { ...d, title })}
                save={(title) => create(draft.sectionId, title, draft.span, draft.id)}
                close={() => show(null)}
              />
            </div>
          ) : (
            <span className={'g-tip' + beside(draft.span)}>{shortRange(dates(draft.span), api.today)}</span>
          )}
        </div>
      )}
      <svg className="g-arrows wire">
        {wire && wireFrom && (
          <g data-flip="wire">
            <path className="line" d={`M${x(spanFor(wireFrom.task).end + 1) + 4} ${(index.get(wire.from)! + 0.5) * ROW}L${wire.x} ${wire.y}`} />
            <circle r="3.5" cx={wire.x} cy={wire.y} />
          </g>
        )}
      </svg>
    </div>
  )
}
