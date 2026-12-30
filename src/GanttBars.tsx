import { useMemo, useState, type CSSProperties } from 'react'
import { X } from 'lucide-react'
import { shortRange } from './dates'
import { tr } from './language'
import { useGanttGestures } from './ganttGestures'
import { dates, editSpan, monday, spanFor, type Span } from './dateSpans'
import { addKey, arrow, partitions, type TaskRow } from './ganttLayout'
import { ROW, scaleOpacity } from './GanttTimeline'
import { statusOf, type Task } from './model'
import { captureFrom, fadeAway } from './motion'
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
  const { show, draw, dragBar, connect, box, preview } = useGanttGestures(chart)
  const [near, setNear] = useState('')
  /** The ones with a bar. */
  const { byId, linked } = useMemo(() => {
    const barred = rows.filter((r): r is TaskRow => r.kind === 'task' && !!r.task.date)
    return { byId: new Map(barred.map((r) => [r.id, r])), linked: barred.filter((r) => r.task.dependsOn.length) }
  }, [rows])
  const bounds = (task: Task) => {
    if (live?.id === task.id) return preview ?? { ...box(live.at), span: live.span }
    const s = spanFor(task)
    if (preview?.shift !== undefined && api.selection.includes(task.id)) {
      return { ...box(editSpan(s, 'move', preview.shift)), span: editSpan(s, 'move', Math.round(preview.shift)) }
    }
    return { ...box(s), span: null }
  }
  /** What is written beside a bar goes on its right, unless there's no room left. */
  const beside = (b: { left: number; width: number }) => {
    const left = b.left - scroller.current!.scrollLeft
    return left + b.width + 200 < room() ? '' : left > 200 ? ' before' : ' inside'
  }
  /** The name of a new bar stays inside the part you see of it. Its row shows all of it. */
  const within = (s: Span) => {
    const from = x(s.start) + 1.5 - scroller.current!.scrollLeft
    const left = Math.max(0, -from)
    return { left, width: Math.min(width(s), room() - from) - left }
  }
  // Filter offscreen links once when the visible rows change, outside the drag loop.
  const links = useMemo(() => linked.flatMap(({ task }) =>
    task.dependsOn.flatMap((id) => {
      const blocker = byId.get(id)
      if (!blocker) return []
      const start = index.get(id)!
      const end = index.get(task.id)!
      if (Math.max(start, end) < first || Math.min(start, end) >= last) return []
      return [{ id, task, blocker: blocker.task, start, end }]
    }),
  ), [linked, byId, index, first, last])
  const arrows = useMemo(() => links.map(({ id, task, blocker, start, end }) => {
    const b = bounds(blocker)
    const from = { x: b.left + b.width, row: start }
    const to = { x: bounds(task).left, row: end }
    return { key: id + ':' + task.id, id, task, ...arrow(from, to, ROW) }
  }), [links, live, live && preview, api.selection.ids, origin, px])
  const wireFrom = wire && byId.get(wire.from)
  const drawnAt = draft ? index.get(addKey(draft.sectionId)) : undefined
  const drawing = draft && !draft.naming ? preview : null
  const draftBox = draft && (drawing ?? box(draft.span))
  const draftDates = draft && dates(drawing?.span ?? draft.span)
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
        const b = bounds(task)
        const moving = live?.id === id
        const shown = b.span ? { ...task, ...dates(b.span) } : task
        const status = statusOf(shown, api.taskById, api.today)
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
              moving && live.drawn ? 'drafted' : b.span && 'live', api.selected === id && 'current', wire?.to === id && 'target',
              lifted(id) && 'lifted', api.leaving.has(id) && 'leaving',
            ].filter(Boolean).join(' ')}
            style={{ top: index.get(id)! * ROW + 7, left: b.left, width: b.width, '--at': task.progress + '%' } as CSSProperties}
            onPointerDown={(e) => dragBar(e, task)}
            // The second half of a double-click on an empty day lands on the new bar.
            onClick={(e) => e.detail < 2 && api.open(id)}
          >
            <div className="edge left" data-edge="left" />
            <div className="edge right" data-edge="right" />
            <div
              className="dot"
              title={tr('Drag to the task that depends on this one')}
              onPointerDown={(e) => connect(e, task)}
              onClick={(e) => e.stopPropagation()}
            />
            {moving && <span className={'g-tip' + beside(b)} ref={fades}>{shortRange(shown, api.today)}</span>}
          </div>
        )
      })}
      {/* Above the bars, so a bar never covers one. */}
      {arrows.map((a) => (
        <button
          key={a.key}
          className={'g-cut' + (near === a.key ? ' near' : '')}
          aria-label={tr('Remove dependency of {title}', { title: a.task.title })}
          tabIndex={-1}
          style={{ left: a.cut[0], top: a.cut[1] }}
          onPointerEnter={() => setNear(a.key)}
          onPointerLeave={() => setNear('')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            setNear('')
            api.update(a.task.id, { dependsOn: a.task.dependsOn.filter((id) => id !== a.id) })
            api.say(tr('Dependency removed'), true)
          }}
        >
          <X size={12} strokeWidth={2.6} />
        </button>
      ))}
      {draft && draftBox && draftDates && drawnAt !== undefined && (
        <div
          className={'g-bar drafted ' + (drawing ? 'drawing ' : '') + statusOf({ ...draftDates, doneAt: null, dependsOn: [] }, api.taskById, api.today)}
          data-flip={'bar-' + draft.id}
          style={{ top: drawnAt * ROW + 7, left: draftBox.left, width: draftBox.width }}
        >
          {draft.naming ? (
            <div ref={rides} className="g-field" style={within(draft.span)}>
              <Rename
                value=""
                label={tr('New task')}
                type={(title) => setDraft((d) => d && { ...d, title })}
                save={(title) => create(draft.sectionId, title, draft.span, draft.id)}
                close={() => show(null)}
              />
            </div>
          ) : (
            <span className={'g-tip' + beside(draftBox)}>{shortRange(draftDates, api.today)}</span>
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
