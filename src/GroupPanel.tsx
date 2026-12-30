import { Plus, X } from 'lucide-react'
import { useApi } from './api'
import { tr } from './language'
import { Adder, Check, Share } from './ui'
import { Finished, Progress, Title } from './PanelFields'

/** Radial can also select a column, or the list in the middle. Same panel, only a name and what's inside. */
export function GroupPanel({ id }: { id: string }) {
  const api = useApi()
  const { data } = api
  const section = data.sections.find((s) => s.id === id)
  const list = data.lists.find((l) => l.id === (section?.listId ?? id))
  if (!list) return null
  const rows = section
    ? data.tasks.filter((t) => t.sectionId === id && !t.parentId && !t.deletedAt && !t.doneAt)
    : data.sections.filter((s) => s.listId === id && !s.deletedAt)
  const progress = api.groups.get(id)?.percent
  // The words around the name of the list.
  const [before, behind] = tr('Column in {list}', { list: '|' }).replaceAll(' ', '\u00a0').split('|')
  // New tasks go to the top and new columns to the end, as everywhere.
  const add = (
    <div data-flip={`panel-${id}-add`}>
      <Adder
        className="sub add"
        icon={<Plus size={16} strokeWidth={1.8} />}
        placeholder={tr(section ? 'Add task' : 'Add column')}
        add={(text) => (section ? api.addTask(id, text, { first: true }) : api.addColumn(id, text))}
      />
    </div>
  )
  return (
    <aside className="panel" aria-label={tr(section ? 'Column' : 'List')}>
      <header className="panel-bar">
        {/* Without a checkbox, a date or a note, only this says what it is. */}
        <nav className="crumbs">
          {section ? <>{before}<button onClick={() => api.open(list.id)}>{list.title}</button>{behind}</> : tr('List')}
        </nav>
        <button className="icon" title={tr('Close') + '  Esc'} aria-label={tr('Close')} onClick={() => api.open(null)}><X size={17} /></button>
      </header>
      <div className="panel-scroll">
        <div className="panel-doc">
          <div className="panel-title">
            <Title id={id} value={(section ?? list).title} change={(title) => api.retitle(id, title)} />
          </div>
          {progress != null && <Progress value={progress} />}
          <div className="subs">
            {section && add}
            {rows.map((r) => (
              <div key={r.id} className="sub" data-flip={'panel-' + r.id}>
                {'priority' in r && (
                  <Check on={api.leaving.has(r.id)} priority={r.priority} label={r.title} toggle={() => api.toggle(r.id)} />
                )}
                <button className="name" onClick={() => api.open(r.id)}>{r.title}</button>
                {!('priority' in r) && <Share percent={api.groups.get(r.id)?.percent} />}
              </div>
            ))}
            {!section && add}
            {section && <Finished id={id} tasks={data.tasks.filter((t) => t.sectionId === id && !t.parentId)} retired={section.retired} />}
          </div>
        </div>
      </div>
    </aside>
  )
}
