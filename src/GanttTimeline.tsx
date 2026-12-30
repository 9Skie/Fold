import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import type { Task } from './model'
import type { Prefs } from './api'
import { calm, keepInView } from './motion'
import { dateFormat } from './dates'
import { asDate, clamp, monday, spanFor, type Span } from './dateSpans'
import { partitions, pixels, timelineRange, type Row, type Scale } from './ganttLayout'
import { type Language } from './language'

export const ROW = 36
export const HEAD = 52

const format = (options: Intl.DateTimeFormatOptions) => {
  const format = dateFormat({ ...options, timeZone: 'UTC' })
  return (day: number) => format().format(asDate(day))
}
const names = {
  letter: format({ weekday: 'narrow' }),
  month: format({ month: 'long', year: 'numeric' }),
  short: format({ month: 'short' }),
  year: format({ year: 'numeric' }),
}

/** Calls `step` every frame with how far along it is: quick at first, then settling. */
function glide(step: (at: number) => void) {
  const start = performance.now()
  let frame = requestAnimationFrame(function run(now) {
    const t = calm() ? 1 : clamp((now - start) / 280, 0, 1)
    step(1 - (1 - t) ** 4)
    if (t < 1) frame = requestAnimationFrame(run)
  })
  return () => cancelAnimationFrame(frame)
}

/** Labels are clear at their own scale, and fade as the days grow or shrink away from it. */
export const scaleOpacity = (scale: Scale, px: number) => {
  const size = px / pixels[scale]
  return clamp(size < 1 ? (size - 0.6) / 0.4 : (1.6 - size) / 0.6, 0, 1)
}

export const Dates = memo(function Dates({ px, origin, from, until, today, language }: {
  px: number; origin: number; from: number; until: number; today: number
  language: Language
}) {
  const box = (s: Span): CSSProperties => ({ left: (s.start - origin) * px, width: (s.end - s.start + 1) * px })
  const years = scaleOpacity('Month', px)
  return (
    <>
      {([['Month', names.month, 1 - years * 2], ['Year', names.year, years * 2 - 1]] as const).map(([unit, name, opacity]) => opacity > 0 && (
        <div key={'top' + unit} style={{ opacity }}>
          {partitions(from, until, unit).map((s) => <div key={s.start} className="g-month" style={box(s)}><span>{name(s.start)}</span></div>)}
        </div>
      ))}
      {(Object.keys(pixels) as Scale[]).map((scale) => scaleOpacity(scale, px) > 0 && (
        <div key={scale} style={{ opacity: scaleOpacity(scale, px) }}>
          {partitions(from, until, scale).map((s) => (
            <div key={s.start} className={'g-date by-' + scale.toLowerCase()} style={box(s)}>
              {scale === 'Day' && (
                <span className={(s.start === today ? 'now' : '') + (s.start - monday(s.start) > 4 ? ' off' : '')}>
                  {/* Chinese says the day first. Monday, 一, would also look like a minus in front of it. */}
                  {language === 'zh' ? <>{asDate(s.start).getUTCDate()} <i>{names.letter(s.start)}</i></> : <><i>{names.letter(s.start)}</i> {asDate(s.start).getUTCDate()}</>}
                </span>
              )}
              {scale === 'Week' && <span className={today >= s.start && today <= s.end ? 'now' : ''}>{asDate(s.start).getUTCDate()}</span>}
              {scale === 'Month' && <span className={today >= s.start && today <= s.end ? 'now' : ''}>{names.short(s.start)}</span>}
            </div>
          ))}
        </div>
      ))}
    </>
  )
})

/** Own the timeline scale, visible rows and scroll position. A zoom keeps its
 * central day fixed, and opening the detail panel keeps the selected bar in view.
 */
export function useTimeline({ tasks, today, rows, index, selected, prefs }: {
  tasks: Task[]
  today: number
  rows: Row[]
  index: ReadonlyMap<string, number>
  selected: string | null
  prefs: Prefs
}) {
  const { scale } = prefs
  const [px, setPx] = useState<number>(pixels[scale])
  const zooming = px !== pixels[scale]
  const scroller = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(0)
  /* The timeline covers years in both directions and grows if a task needs more. */
  const need = useMemo(() => timelineRange(tasks, today), [tasks, today])
  const [range, setRange] = useState(need)
  if (need[0] < range[0] || need[1] > range[1]) setRange([Math.min(need[0], range[0]), Math.max(need[1], range[1])])
  const [origin, end] = range
  const x = (day: number) => (day - origin) * px
  /** Even a single day in a whole year can be seen and pressed. */
  const width = (s: Span) => Math.max(6, (s.end - s.start + 1) * px - 3)

  /* Scrolling */
  /** The days and the rows worth drawing: what is in view and some room around it. */
  const [seen, setSeen] = useState([today - 30, today + 90, 0, 80])
  const middle = useRef<number | null>(null)
  const placed = useRef(0)
  const room = () => scroller.current!.clientWidth - rail.current!.offsetWidth
  const look = () => {
    const el = scroller.current!
    const from = origin + el.scrollLeft / px
    const days = room() / px
    const step = Math.ceil(300 / px)
    const top = el.scrollTop / ROW
    const tall = el.clientHeight / ROW
    const next = [
      Math.max(origin, Math.floor(from / step - 1) * step),
      Math.min(end, Math.ceil((from + days) / step + 1) * step),
      Math.floor((top - tall) / 8) * 8,
      Math.ceil((top + tall * 2) / 8) * 8,
    ]
    // While the scale is changing, only your own scrolling moves the middle.
    if (!zooming || el.scrollLeft !== placed.current) middle.current = from + days / 2
    setSeen((old) => (old.every((n, i) => n === next[i]) ? old : next))
    setAway(today + 1 < from ? -1 : today > from + days ? 1 : 0)
  }
  useLayoutEffect(() => {
    const el = scroller.current!
    // First time, today sits near the left with room ahead of it. A panel that's on its way out doesn't count.
    const wide = selected ? room() : el.closest('.stage')!.clientWidth - rail.current!.offsetWidth
    el.scrollLeft = middle.current === null
      ? (today - origin) * px - Math.min(160, wide / 4)
      : (middle.current - origin) * px - room() / 2
    placed.current = el.scrollLeft
    look()
  }, [px, origin])
  useLayoutEffect(look, [end, prefs.names])
  /* Glides to a place. From far away it starts one view short, so nothing on the way is empty. */
  const still = useRef(() => {})
  const goTo = (left: number, top: number) => {
    const el = scroller.current!
    still.current()
    left = clamp(left, 0, el.scrollWidth - el.clientWidth)
    top = clamp(top, 0, el.scrollHeight - el.clientHeight)
    let [x0, y0] = [el.scrollLeft, el.scrollTop]
    const dx = clamp(left - x0, -room(), room())
    const dy = clamp(top - y0, -el.clientHeight, el.clientHeight)
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    still.current = glide((at) => {
      // What the wheel or the opening panel does meanwhile counts too.
      left += el.scrollLeft - x0
      top += el.scrollTop - y0
      el.scrollTo(left - dx * (1 - at), top - dy * (1 - at))
      ;[x0, y0] = [el.scrollLeft, el.scrollTop]
      flushSync(() => latest.current.look())
    })
  }
  /** How far to scroll down to have these rows in view. No further than it takes. */
  const downTo = (row: number, count = 1) => {
    const el = scroller.current!
    const space = el.clientHeight - HEAD
    const low = (row + count) * ROW
    return row * ROW < el.scrollTop ? row * ROW : low > el.scrollTop + space ? low + ROW - space : el.scrollTop
  }
  const reveal = (id: string, inHand = false) => {
    const el = scroller.current
    const row = index.get(id)
    const r = row === undefined ? undefined : rows[row]
    if (!el || row === undefined || r?.kind !== 'task') return
    const s = !inHand && r.task.date ? spanFor(r.task) : null
    const [a, b] = s ? [x(s.start) - el.scrollLeft, x(s.end + 1) - el.scrollLeft] : [0, room()]
    // With what you hold you also see the name of its column, if there's room for both.
    const top = inHand ? index.get(r.task.sectionId)! : row
    const both = (row - top + 2) * ROW <= el.clientHeight - HEAD
    goTo(
      s && (b < 30 || a > room() - 30) ? x(s.start) - Math.min(80, room() / 4) : el.scrollLeft,
      both ? downTo(top, row - top + 1) : downTo(row),
    )
  }
  const latest = useRef({ look, reveal })
  useLayoutEffect(() => { latest.current = { look, reveal } })

  /* The scale glides too, around the day in the middle. Another click carries on from there. */
  useEffect(() => {
    if (!zooming) return
    still.current()
    return glide((at) => setPx(at < 1 ? px * (pixels[scale] / px) ** at : pixels[scale]))
  }, [scale])
  useEffect(() => {
    const watch = new ResizeObserver(() => latest.current.look())
    watch.observe(scroller.current!)
    return () => {
      still.current()
      watch.disconnect()
    }
  }, [])
  useEffect(
    () => keepInView(scroller.current!, () => scroller.current?.querySelector('.g-bar.current'), rail.current!.offsetWidth),
    [prefs.names],
  )
  // The panel takes some of the width. Once it's open, bring the task back into view if it got covered.
  useEffect(() => {
    if (!selected) return
    const timer = setTimeout(() => latest.current.reveal(selected), 320)
    return () => clearTimeout(timer)
  }, [selected])

  return { scroller, rail, origin, end, seen, away, px, zooming, x, width, room, look, goTo, downTo, reveal }
}
