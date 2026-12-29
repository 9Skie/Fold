import { addDays, day, type Task } from './model'

const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', options)
const monthDay = format({ month: 'short', day: 'numeric' })
const withYear = format({ month: 'short', day: 'numeric', year: 'numeric' })

/** Close dates don't need a year, even across New Year. */
const near = (iso: string, today: string) => Math.abs(day(iso).getTime() - day(today).getTime()) < 200 * 86_400_000

export function shortDay(iso: string, today: string) {
  if (iso === today) return 'Today'
  if (iso === addDays(today, 1)) return 'Tomorrow'
  if (iso === addDays(today, -1)) return 'Yesterday'
  return (near(iso, today) ? monthDay : withYear).format(day(iso))
}

/** "Dec 25 – 28", "Today", "Jan 2". */
export function shortRange(t: Pick<Task, 'date' | 'endDate'>, today: string) {
  if (!t.date) return ''
  if (t.endDate && t.endDate !== t.date) {
    if (!near(t.date, today) || !near(t.endDate, today)) return withYear.formatRange(day(t.date), day(t.endDate))
    if (t.date.slice(0, 7) === t.endDate.slice(0, 7)) return monthDay.formatRange(day(t.date), day(t.endDate))
    return monthDay.format(day(t.date)) + ' – ' + monthDay.format(day(t.endDate))
  }
  return shortDay(t.date, today)
}
