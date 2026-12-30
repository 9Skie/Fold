import { INBOX, type Data, type Task } from './model'
import { tr } from './language'
import { UNSORTED } from './operations'

export const isToday = (t: Task, today: string) => !t.deletedAt && !t.doneAt && !!t.date && t.date <= today

/** The Inbox and the column every list starts with have English names in the library.
 * They are shown in your language, until you rename the column.
 */
export function inLanguage(data: Data): Data {
  if (tr('Inbox') === 'Inbox') return data
  const first = new Set(data.lists.map((l) => l.defaultSectionId))
  return {
    ...data,
    lists: data.lists.map((l) => (l.id === INBOX ? { ...l, title: tr('Inbox') } : l)),
    sections: data.sections.map((s) => {
      if (s.id === INBOX) return { ...s, title: tr('Inbox') }
      return first.has(s.id) && s.title === UNSORTED ? { ...s, title: tr('Unsorted') } : s
    }),
  }
}

/** Tasks keep their section ID when a list or column is renamed. Derive the
 * labels once per section, including deleted ones for the Trash view.
 */
export function indexPlaces({ lists, sections }: Pick<Data, 'lists' | 'sections'>) {
  const byList = new Map(lists.map((l) => [l.id, l]))
  const places = new Map(sections.map((section) => {
    const list = byList.get(section.listId)!
    const name = list.id === INBOX ? tr('Inbox') : `${list.title} · ${section.title}`
    return [section.id, { list, section, name }]
  }))
  return (sectionId: string) => places.get(sectionId)!
}

interface Hit { id: string; title: string; note: string; list: boolean }

/** Keep library order within each rank. Once 40 open titles match, nothing
 * further down can displace them. A title hit never needs to read the note.
 */
export function searchLibrary(data: Data, query: string, place: ReturnType<typeof indexPlaces>): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const limit = 40
  const hits: Hit[] = []
  if (!words.length) return hits
  const has = (text: string) => words.every((w) => text.includes(w))
  for (const list of data.lists) {
    if (list.deletedAt || !has(list.title.toLowerCase())) continue
    hits.push({ id: list.id, title: list.title, note: '', list: true })
    if (hits.length === limit) return hits
  }
  const left = limit - hits.length
  const ranks: Task[][] = [[], [], [], []]
  for (const task of data.tasks) {
    if (task.deletedAt) continue
    const title = task.title.toLowerCase()
    const heading = has(title)
    const group = ranks[(task.doneAt ? 2 : 0) + (heading ? 0 : 1)]
    if (group.length >= left || (!heading && !has(title + '\n' + task.body.toLowerCase()))) continue
    group.push(task)
    if (ranks[0].length === left) break
  }
  for (const group of ranks) for (const t of group) {
    hits.push({ id: t.id, title: t.title, note: t.doneAt ? tr('Completed') : place(t.sectionId).name, list: false })
    if (hits.length === limit) return hits
  }
  return hits
}
