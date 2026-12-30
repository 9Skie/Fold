import { useMemo, useState } from 'react'
import { Link2, X } from 'lucide-react'
import { useApi } from './api'
import { dependents } from './dependencies'
import { tr } from './language'
import type { Task } from './model'

export function Dependencies({ task }: { task: Task }) {
  const api = useApi()
  const { data } = api
  const [query, setQuery] = useState('')
  const listOf = (t: Task) => api.place(t.sectionId).list.id
  const { chosen, local, other } = useMemo(() => {
    const linked = new Set(task.dependsOn)
    const forbidden = dependents(data.tasks, task.id)
    const chosen: Task[] = [], local: Task[] = [], other: Task[] = []
    for (const t of data.tasks) {
      if (t.deletedAt) continue
      if (linked.has(t.id)) chosen.push(t)
      else if (!t.doneAt && !forbidden.has(t.id)) {
        if (listOf(t) === listOf(task)) local.push(t)
        else other.push(t)
      }
    }
    return { chosen, local, other }
  }, [data.tasks, api.place, task])
  const text = query.trim().toLowerCase()
  const found: Task[] = []
  for (const group of text ? [local, other] : [local]) {
    for (const t of group) {
      if (found.length === 40) break
      if (!text || t.title.toLowerCase().includes(text)) found.push(t)
    }
  }
  const link = (id: string) => {
    api.update(task.id, { dependsOn: [...task.dependsOn, id] })
    setQuery('')
  }
  return (
    <div className="deps">
      {chosen.map((t) => (
        <div key={t.id} className="dep" data-flip={'dep-' + t.id}>
          <Link2 size={14} />
          <button className="name" onClick={() => api.open(t.id)}>{t.title}</button>
          <button
            className="icon small"
            aria-label={tr('Remove dependency on {title}', { title: t.title })}
            title={tr('Remove')}
            onClick={() => api.update(task.id, { dependsOn: task.dependsOn.filter((x) => x !== t.id) })}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <input
        data-flip="dep-find"
        className="find"
        placeholder={tr(chosen.length ? 'Add another' : 'This comes after…')}
        aria-label={tr('Find a task to depend on')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && found[0] && !e.nativeEvent.isComposing) link(found[0].id)
        }}
      />
      <div className="found" data-flip="dep-found">
        {found.map((t) => (
          <button key={t.id} className="menu-item" onClick={() => link(t.id)}>
            <span className="name">{t.title}</span>
            {listOf(t) !== listOf(task) && <span className="end">{api.place(t.sectionId).name}</span>}
          </button>
        ))}
        {!found.length && <p>{tr(text ? 'No match' : 'No other tasks here')}</p>}
      </div>
    </div>
  )
}
