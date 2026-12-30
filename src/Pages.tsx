import { actionFor } from './shortcuts'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Columns3, List as ListIcon, Plus, Trash2 } from 'lucide-react'
import { INBOX, dateKey, type Task } from './model'
import { isToday } from './queries'
import { emptyCompleted, restoreItem } from './operations'
import { useApi } from './api'
import { tr, type Label } from './language'
import { stayLit } from './TaskRow'
import { longDay, shortRange } from './dates'
import { capture } from './motion'
import { Adder, Check, Modal } from './ui'

function FlatRow({ task: t, date }: { task: Task; date?: boolean }) {
  const api = useApi()
  const on = !!t.doneAt !== api.leaving.has(t.id)
  return (
    <div className="node" data-flip={t.id} style={{ '--depth': 0 } as React.CSSProperties}>
      <div
        className={'row' + (api.selected === t.id ? ' current' : '') + (on ? ' done' : '') + (api.leaving.has(t.id) ? ' leaving' : '')}
        data-row={t.id}
        {...api.selection.mark(t.id)}
        tabIndex={0}
        role="group"
        aria-label={t.title}
        onClick={() => api.open(t.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          const action = actionFor(api.keys, e, 'Tasks')
          if (action === 'open') api.open(t.id)
          else if (action === 'toggle') api.toggle(t.id)
          else if (action === 'remove') api.trash(t.id)
          else if (action === 'next' || action === 'previous') {
            const rows = [...document.querySelectorAll<HTMLElement>('[data-row]')]
            rows[rows.indexOf(e.currentTarget) + (action === 'next' ? 1 : -1)]?.focus()
          } else return
          e.preventDefault()
        }}
      >
        <Check on={on} priority={t.priority} label={t.title} toggle={() => api.toggle(t.id)} />
        <div className="body">
          <span className="title">{t.title}</span>
          {date && <span className="when">{shortRange(t, api.today)}</span>}
        </div>
        <span className="place">{api.place(t.sectionId).name}</span>
        <div className="tools">
          <button
            className="icon small"
            title={tr('Delete')}
            aria-label={tr('Delete {title}', { title: t.title })}
            onClick={(e) => {
              e.stopPropagation()
              stayLit(e)
              api.trash(t.id)
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}

export function Today() {
  const api = useApi()
  const { today } = api
  const end = (t: Task) => t.endDate ?? t.date!
  const due = api.data.tasks
    .filter((t) => isToday(t, today))
    .sort((a, b) => end(a).localeCompare(end(b)))
  const groups: [Label, Task[]][] = [
    ['Overdue', due.filter((t) => end(t) < today)],
    ['Today', due.filter((t) => end(t) >= today)],
  ]
  return (
    <div className="page">
      <div className="page-inner">
        <Adder
          id="first-adder"
          icon={<Plus size={16} strokeWidth={1.8} />}
          placeholder={tr('Add task for today')}
          add={(text) => api.addTask(INBOX, text, { first: true, patch: { date: today } })}
        />
        {groups.map(([name, rows]) => rows.length > 0 && (
          <section key={name} data-flip={name} aria-label={tr(name)}>
            <h2 className="group">{tr(name)}</h2>
            <div className="cards">{rows.map((t) => <FlatRow key={t.id} task={t} date />)}</div>
          </section>
        ))}
        {!due.length && <div className="empty" data-flip="empty">{tr('Nothing due today')}</div>}
      </div>
    </div>
  )
}

export function Completed() {
  const api = useApi()
  const done = api.data.tasks
    .filter((t) => t.doneAt && !t.deletedAt)
    .sort((a, b) => b.doneAt!.localeCompare(a.doneAt!))
  const groups = new Map<string, Task[]>()
  for (const t of done) {
    const key = dateKey(new Date(t.doneAt!))
    const group = groups.get(key)
    if (group) group.push(t)
    else groups.set(key, [t])
  }
  return (
    <div className="page">
      {api.slot && done.length > 0 && createPortal(
        <button
          className="btn quiet"
          onClick={() => {
            if (api.edit(emptyCompleted)) api.say(tr('Moved {n} to Trash', { n: done.length }), true)
          }}
        >
          {tr('Empty')}
        </button>,
        api.slot,
      )}
      <div className="page-inner">
        {[...groups].map(([key, rows]) => (
          <section key={key} data-flip={key}>
            <h2 className="group">
              {key === api.today ? tr('Today') : longDay(key)}
            </h2>
            <div className="cards">{rows.map((t) => <FlatRow key={t.id} task={t} />)}</div>
          </section>
        ))}
        {!done.length && <div className="empty" data-flip="empty">{tr('Nothing completed yet')}</div>}
      </div>
    </div>
  )
}

export function Trash({ empty }: { empty: () => void }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const { lists, sections, tasks } = api.data
  // Show only the item that was deleted, not everything that went with it.
  const rows = [
    ...lists.filter((l) => l.deletedAt).map((l) => ({ ...l, note: tr('List'), glyph: <ListIcon size={15} /> })),
    ...sections
      .filter((s) => s.deletedAt && !api.place(s.id).list.deletedAt)
      .map((s) => ({ ...s, note: tr('Column in {list}', { list: api.place(s.id).list.title }), glyph: <Columns3 size={15} /> })),
    ...tasks
      .filter((t) => t.deletedAt && !api.place(t.sectionId).section.deletedAt && !(t.parentId && api.taskById.get(t.parentId)?.deletedAt))
      .map((t) => ({ ...t, note: api.place(t.sectionId).name, glyph: null })),
  ].sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!))
  return (
    <div className="page">
      {api.slot && rows.length > 0 && createPortal(
        <button className="btn quiet" onClick={() => setAsking(true)}>{tr('Empty Trash')}</button>,
        api.slot,
      )}
      <div className="page-inner">
        <div className="cards">
          {rows.map((r) => (
            <div key={r.id} className="node" data-flip={r.id} style={{ '--depth': 0 } as React.CSSProperties}>
              <div className="row trash-row" role="group" aria-label={r.title}>
                <span className="glyph">{r.glyph}</span>
                <div className="body"><span className="title">{r.title}</span></div>
                <span className="place">{r.note}</span>
                <button
                  className="btn restore"
                  onClick={(e) => {
                    stayLit(e)
                    if (api.edit((d) => restoreItem(d, r.id))) api.say(tr('Restored'), true)
                  }}
                >
                  {tr('Restore')}
                </button>
              </div>
            </div>
          ))}
        </div>
        {!rows.length && <div className="empty" data-flip="empty">{tr('Trash is empty')}</div>}
      </div>
      {asking && (
        <Modal title={tr('Empty Trash')} close={() => setAsking(false)}>
          <h2>{tr('Empty Trash?')}</h2>
          <p>{tr('Everything in it is deleted for good, including notes, images and any automatic backups that contain them. This can’t be undone.')}</p>
          <footer>
            <button className="btn" autoFocus onClick={() => setAsking(false)}>{tr('Cancel')}</button>
            <button
              className="btn solid"
              onClick={() => {
                setAsking(false)
                capture()
                empty()
              }}
            >
              {tr('Empty Trash')}
            </button>
          </footer>
        </Modal>
      )}
    </div>
  )
}
