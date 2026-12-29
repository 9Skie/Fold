import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, day, type Task } from './model'
import { useApi } from './api'
import { calendarWeeks, monthStart } from './calendarLayout'
import { press } from './drag'

const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

/** Click a day, or drag across several. A second click on a later day also makes a range. */
export function DatePicker({ task }: { task: Task }) {
  const api = useApi()
  const [month, setMonth] = useState(() => monthStart(task.date ?? api.today))
  const [anchor, setAnchor] = useState<string | null>(null)
  const [live, setLive] = useState<[string, string] | null>(null)
  const from = live?.[0] ?? task.date
  const to = live?.[1] ?? task.endDate ?? task.date
  const set = (a: string, b = a) => {
    const [date, end] = a <= b ? [a, b] : [b, a]
    api.update(task.id, { date, endDate: end === date ? null : end })
  }
  const pick = (date: string) => {
    if (anchor && date > anchor) {
      set(anchor, date)
      setAnchor(null)
    } else {
      set(date)
      setAnchor(date)
    }
  }
  const pickToday = () => {
    set(api.today)
    setAnchor(api.today)
    setMonth(monthStart(api.today))
  }
  // Always six weeks, so nothing below moves from one month to the next.
  const days = calendarWeeks(month, []).flatMap((w) => w.days)
  while (days.length < 42) days.push(addDays(days.at(-1)!, 1))
  return (
    <div className="picker">
      <div className="picker-head">
        <strong>{monthName.format(day(month))}</strong>
        <button className="icon small" aria-label="Previous month" onClick={() => setMonth(monthStart(month, -1))}><ChevronLeft size={16} /></button>
        <button className="icon small" aria-label="Next month" onClick={() => setMonth(monthStart(month, 1))}><ChevronRight size={16} /></button>
      </div>
      <div className="picker-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <small key={i}>{d}</small>)}
        {days.map((date) => {
          const inside = !!from && !!to && date >= from && date <= to
          return (
            <button
              key={date}
              data-day={date}
              className={[
                date.slice(0, 7) !== month.slice(0, 7) && 'dim',
                date === api.today && 'today',
                inside && 'in',
                date === from && 'from',
                date === to && 'to',
              ].filter(Boolean).join(' ')}
              aria-label={day(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
              aria-pressed={inside}
              onPointerDown={(e) => {
                let end = date
                press(e, {
                  move: (p) => {
                    end = document.elementFromPoint(p.x, p.y)?.closest<HTMLElement>('[data-day]')?.dataset.day ?? end
                    setLive(date <= end ? [date, end] : [end, date])
                  },
                  end: (_, commit) => {
                    setLive(null)
                    if (!commit) return
                    setAnchor(null)
                    set(date, end)
                  },
                })
              }}
              onClick={() => pick(date)}
            >
              {Number(date.slice(8))}
            </button>
          )
        })}
      </div>
      <div className="picker-foot">
        <button className="btn quiet" onClick={pickToday}>Today</button>
        {task.date && (
          <button
            data-flip="picker-clear"
            className="btn quiet"
            onClick={() => {
              api.update(task.id, { date: null })
              setAnchor(null)
            }}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  )
}
