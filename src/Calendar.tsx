import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { INBOX, day, statusOf, type Task } from './model'
import { useApi } from './api'
import { previewDates, type DatePreview } from './batch'
import { calendarWeeks, hiddenCount, monthStart, shown, type WeekBar } from './calendarLayout'
import { shortRange } from './dates'
import { press, type Point } from './drag'
import { dates, editSpan, iso, ordinal, spanFor, type DragMode, type Span } from './dateSpans'
import { capture, play } from './motion'
import { createTask, uid } from './operations'
import { ColorKey, keepFocus, meaning, Popover, Rename } from './ui'
import './calendar.css'

const LANE = 23
const TOP = 30
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

/** A new task, from the first day you press until it has a name. */
interface Draft {
  id: string
  span: Span
  naming: boolean
}

/** Its whole name, and what its color means. */
const about = (task: Task, status: string) => `${task.title}\n${meaning(status)}`

/** Which day is under the pointer. */
const dayUnder = (p: { x: number; y: number }) =>
  document.elementsFromPoint(p.x, p.y).find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.date)?.dataset.date

export function Calendar() {
  const api = useApi()
  const { today } = api
  const [month, setMonth] = useState(() => monthStart(today))
  const navigate = (next: string) => {
    api.selection.clear()
    setMore(null)
    setMonth(next)
  }
  const [live, setLive] = useState<DatePreview | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [more, setMore] = useState<{ date: string; anchor: HTMLElement } | null>(null)
  const [lanes, setLanes] = useState(4)
  const grid = useRef<HTMLDivElement>(null)
  const wasNaming = useRef(false)

  const tasks = useMemo(() => {
    const all = api.data.tasks.filter((t) => t.date && !t.deletedAt && !t.doneAt)
    return live ? previewDates(all, live, api.selection.ids) : all
  }, [api.data.tasks, live, api.selection.ids])
  const { weeks, first } = useMemo(() => {
    if (!draft) return { weeks: calendarWeeks(month, tasks), first: false }
    const task = { ...createTask(INBOX, '', null, dates(draft.span)), id: draft.id }
    // Below the others, so nothing has to move. On a full day it goes on top, or it would be hidden behind "+3".
    const below = calendarWeeks(month, [...tasks, task])
    return below.every((week) => week.bars.every((bar) => bar.task !== task || shown(week, bar, lanes)))
      ? { weeks: below, first: false }
      : { weeks: calendarWeeks(month, [task, ...tasks], task.id), first: true }
  }, [month, tasks, draft, lanes])

  useLayoutEffect(() => {
    const el = grid.current!
    const fit = () => setLanes(Math.max(1, Math.floor((el.clientHeight / weeks.length - TOP - 4) / LANE)))
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
    // Each month has its own grid. Watching the last one would leave room for a single task a day.
  }, [month, weeks.length])

  /* Whatever has to make room slides aside. */
  useLayoutEffect(play, [draft, live])
  const show = (next: Draft | null) => {
    capture()
    setDraft(next)
  }
  const move = (next: typeof live) => {
    capture()
    setLive(next)
  }

  const draw = (e: PointerEvent, date: string) => {
    wasNaming.current = !!draft
    if ((e.target as Element).closest('.event, .more')) return
    const id = uid()
    const from = ordinal(date)
    let to = from
    const span = () => ({ start: Math.min(from, to), end: Math.max(from, to) })
    press(e, {
      mode: 'is-resizing-x',
      begin: () => show({ id, span: span(), naming: false }),
      move: (p) => {
        const under = ordinal(dayUnder(p) ?? iso(to))
        if (under === to) return
        to = under
        show({ id, span: span(), naming: false })
      },
      end: (_, commit) => show(commit ? { id, span: span(), naming: true } : null),
    })
  }
  const drag = (e: PointerEvent<HTMLElement>, task: Task) => {
    const mode = ((e.target as HTMLElement).dataset.edge ?? 'move') as DragMode
    const grab = dayUnder({ x: e.clientX, y: e.clientY })
    if (!grab) return
    const from = spanFor(task)
    const group = mode === 'move' && api.selection.includes(task.id)
    let span = from
    press(e, {
      mode: mode === 'move' ? 'is-dragging' : 'is-resizing-x',
      begin: () => {
        if (!group) api.selection.clear()
        move({ id: task.id, span })
      },
      move: (p: Point) => {
        const under = dayUnder(p)
        if (!under) return
        const next = editSpan(from, mode, ordinal(under) - ordinal(grab))
        if (next.start === span.start && next.end === span.end) return
        span = next
        move({ id: task.id, span, shift: group ? span.start - from.start : undefined })
      },
      end: (_, commit) => {
        move(null)
        if (!commit || (span.start === from.start && span.end === from.end)) return
        if (group) api.selection.shift(span.start - from.start)
        else api.update(task.id, dates(span))
      },
    })
  }

  const event = (bar: WeekBar, week: string) => {
    const t = bar.task
    const fresh = draft?.id === t.id
    const status = statusOf(t, api.taskById, today)
    const { continuesBefore: before, continuesAfter: after } = bar
    const style: CSSProperties = {
      left: `calc(${(bar.left / 7) * 100}% + ${before ? 0 : 4}px)`,
      width: `calc(${((bar.right - bar.left + 1) / 7) * 100}% - ${(before ? 0 : 4) + (after ? 0 : 4)}px)`,
      top: TOP + bar.lane * LANE,
    }
    return (
      <div
        key={t.id}
        {...(!fresh && api.selection.mark(t.id))}
        data-flip={`event-${t.id}${before ? '-' + week : ''}`}
        className={[
          'event', status, before && 'before', after && 'after', fresh && 'drafted',
          api.selected === t.id && 'current', live?.id === t.id && 'live', api.leaving.has(t.id) && 'leaving',
        ].filter(Boolean).join(' ')}
        style={style}
        title={fresh ? undefined : about(t, status)}
        onPointerDown={fresh ? undefined : (e) => drag(e, t)}
        onClick={fresh ? undefined : () => api.open(t.id)}
      >
        {!fresh ? (
          <>
            <span>{t.title}</span>
            {!before && <div className="edge left" data-edge="left" />}
            {!after && <div className="edge right" data-edge="right" />}
          </>
        ) : before ? null : draft!.naming ? (
          <Rename
            value=""
            label="New task"
            save={(title) => api.addTask(INBOX, title, { id: t.id, first, patch: dates(draft!.span) })}
            close={() => show(null)}
          />
        ) : (
          <span className="unnamed">New task</span>
        )}
      </div>
    )
  }

  return (
    <div className="calendar">
      {api.slot && createPortal(
        <>
          <h1 className="month">{monthName.format(day(month))}</h1>
          <button className="icon" aria-label="Previous month" onClick={() => navigate(monthStart(month, -1))}><ChevronLeft size={18} /></button>
          <button className="icon" aria-label="Next month" onClick={() => navigate(monthStart(month, 1))}><ChevronRight size={18} /></button>
          {month !== monthStart(today) && <button className="btn quiet" onClick={() => navigate(monthStart(today))}>Today</button>}
          <div className="space" />
          <ColorKey plain />
        </>,
        api.slot,
      )}
      <div className="weekdays">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="weeks" ref={grid} key={month} onMouseDown={keepFocus}>
        {weeks.map((week) => (
          <div key={week.days[0]} className="week">
            {week.entries.map(({ date, events }, i) => {
              const namingHere = lanes === 1 && draft && events[0]?.task.id === draft.id
              const over = namingHere ? 0 : hiddenCount(week, i, lanes)
              return (
                <div
                  key={date}
                  data-date={date}
                  className={'day' + (date.slice(0, 7) !== month.slice(0, 7) ? ' dim' : '') + (date === today ? ' today' : '') + (i > 4 ? ' weekend' : '')}
                  onPointerDown={(e) => draw(e, date)}
                  onClick={(e) => {
                    if (wasNaming.current || (e.target as Element).closest('.more')) return
                    const at = ordinal(date)
                    show({ id: uid(), span: { start: at, end: at }, naming: true })
                  }}
                >
                  <b>{Number(date.slice(8))}</b>
                  {over > 0 && (
                    <button
                      className="more"
                      style={{ top: TOP + (lanes - 1) * LANE }}
                      onClick={(e) => setMore({ date, anchor: e.currentTarget })}
                    >
                      +{over}
                    </button>
                  )}
                </div>
              )
            })}
            {week.bars.filter((bar) => bar.task.id === draft?.id || shown(week, bar, lanes)).map((bar) => event(bar, week.days[0]))}
          </div>
        ))}
      </div>
      {more && (
        <Popover anchor={more.anchor} close={() => setMore(null)} className="menu day-menu" label="All tasks this day">
          <h3>{day(more.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
          {tasks.filter((t) => t.date! <= more.date && (t.endDate ?? t.date!) >= more.date).map((t) => (
            <button
              key={t.id}
              data-task={t.id}
              className={'menu-item ' + statusOf(t, api.taskById, today)}
              title={about(t, statusOf(t, api.taskById, today))}
              onClick={() => {
                setMore(null)
                api.open(t.id)
              }}
            >
              <i />
              <span className="name">{t.title}</span>
              <span className="end">{t.endDate ? shortRange(t, today) : api.place(t.sectionId).list.title}</span>
            </button>
          ))}
        </Popover>
      )}
    </div>
  )
}
