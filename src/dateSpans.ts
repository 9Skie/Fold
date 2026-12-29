import type { Task } from './model'

// Dates in the model are calendar days. UTC is only an ordinal numbering system
// here: crossing a daylight-saving boundary still moves a bar exactly one cell.
export const DAY = 86_400_000
export const ordinal = (iso: string) => Date.parse(iso + 'T00:00:00Z') / DAY
export const asDate = (value: number) => new Date(value * DAY)
export const iso = (value: number) => asDate(value).toISOString().slice(0, 10)
export const firstDay = ordinal('0001-01-01')
export const lastDay = ordinal('9999-12-31')
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
export const monday = (value: number) => value - ((asDate(value).getUTCDay() + 6) % 7)

export type Span = { start: number; end: number }
export type DragMode = 'move' | 'left' | 'right'

// A drag selects the entire day under both endpoints, in either direction.
export function selectionSpan(anchor: number, cursor: number): Span {
  const a = clamp(Math.floor(anchor), firstDay, lastDay)
  const b = clamp(Math.floor(cursor), firstDay, lastDay)
  return { start: Math.min(a, b), end: Math.max(a, b) }
}

export function editSpan(span: Span, mode: DragMode, delta: number): Span {
  const { start, end } = span
  if (mode === 'left') return { start: clamp(start + delta, firstDay, end), end }
  if (mode === 'right') return { start, end: clamp(end + delta, start, lastDay) }
  const shift = clamp(delta, firstDay - start, lastDay - end)
  return { start: start + shift, end: end + shift }
}

export function dates({ start, end }: Span) {
  return { date: iso(start), endDate: start === end ? null : iso(end) }
}

export function spanFor(task: Task): Span {
  if (!task.date) throw new Error('Unscheduled tasks have no timeline span')
  return { start: ordinal(task.date), end: ordinal(task.endDate || task.date) }
}
