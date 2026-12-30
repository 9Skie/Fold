import { locale, tr } from './language'
import { addDays, day, type Task } from './model'

/** A date format for the language of the moment. */
export function dateFormat(options: Intl.DateTimeFormatOptions) {
  const made: Record<string, Intl.DateTimeFormat> = {}
  return () => made[locale()] ??= new Intl.DateTimeFormat(locale(), options)
}
const monthDay = dateFormat({ month: 'short', day: 'numeric' })
const withYear = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' })
const month = dateFormat({ month: 'long', year: 'numeric' })
const long = dateFormat({ weekday: 'long', month: 'long', day: 'numeric' })
const full = dateFormat({ month: 'long', day: 'numeric', year: 'numeric' })

/** "March 2027" */
export const monthName = (iso: string) => month().format(day(iso))
/** "Wednesday, March 10" */
export const longDay = (iso: string) => long().format(day(iso))
/** "March 10, 2027" */
export const fullDay = (iso: string) => full().format(day(iso))
/** Monday to Sunday. */
export const weekdays = (weekday: 'short' | 'narrow') =>
  Array.from({ length: 7 }, (_, i) => day(addDays('2024-01-01', i)).toLocaleDateString(locale(), { weekday }))

/** Close dates don't need a year, even across New Year. */
const near = (iso: string, today: string) => Math.abs(day(iso).getTime() - day(today).getTime()) < 200 * 86_400_000

export function shortDay(iso: string, today: string) {
  if (iso === today) return tr('Today')
  if (iso === addDays(today, 1)) return tr('Tomorrow')
  if (iso === addDays(today, -1)) return tr('Yesterday')
  return (near(iso, today) ? monthDay : withYear)().format(day(iso))
}

/** "Dec 25 – 28", "Today", "Jan 2". */
export function shortRange(t: Pick<Task, 'date' | 'endDate'>, today: string) {
  if (!t.date) return ''
  if (t.endDate && t.endDate !== t.date) {
    const format = near(t.date, today) && near(t.endDate, today) ? monthDay() : withYear()
    // Chinese ranges come out as 3/10 – 3/14, unlike the days around them. This is 3月10日 – 14日.
    if (locale() === 'zh-CN') {
      const [from, to] = [t.date, t.endDate].map((d) => format.format(day(d)))
      const same = (length: number) => t.date!.slice(0, length) === t.endDate!.slice(0, length)
      return `${from} – ${same(7) ? to.replace(/.*月/, '') : same(4) ? to.replace(/.*年/, '') : to}`
    }
    if (format === withYear() || t.date.slice(0, 7) === t.endDate.slice(0, 7)) return format.formatRange(day(t.date), day(t.endDate))
    return format.format(day(t.date)) + ' – ' + format.format(day(t.endDate))
  }
  return shortDay(t.date, today)
}
