import { actionFor, displayKey } from './shortcuts'
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { CalendarCheck2, CalendarDays, CheckCheck, Inbox, List as ListIcon, Plus, Settings2, Trash2 } from 'lucide-react'
import { INBOX, type List } from './model'
import { placeBefore } from './operations'
import { useApi, type Prefs } from './api'
import { lift, press } from './drag'
import { tr } from './language'
import { captureFrom, fadeAway } from './motion'
import { isToday } from './queries'
import { Rename } from './ui'

const icon = { size: 16, strokeWidth: 1.75 }

/** The name of a new list. The list then appears in this very spot. */
function NewList({ create, close }: { create: (title: string) => string; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    return () => fadeAway(el, { opacity: 0 })
  }, [])
  return (
    <div ref={ref} className="side-row renaming new">
      <ListIcon {...icon} />
      <Rename
        label={tr('List name')}
        value=""
        save={(name) => captureFrom('list-' + create(name), ref.current!.getBoundingClientRect())}
        close={close}
      />
    </div>
  )
}

export function Sidebar({ page, go, prefs, naming, setNaming, createList, settings }: {
  page: string
  go: (page: string) => void
  prefs: Prefs
  naming: boolean
  setNaming: (on: boolean) => void
  createList: (title: string) => string
  settings: () => void
}) {
  const api = useApi()
  const [renaming, setRenaming] = useState<string | null>(null)
  const { data, today } = api
  const count = (id: string) => api.groups.get(id)?.open || null
  const listTitle = (list: List) => {
    const percent = api.groups.get(list.id)?.percent
    return percent == null ? list.title : tr('{title} · {percent}% complete', { title: list.title, percent })
  }
  const lists = data.lists.filter((l) => l.id !== INBOX && !l.deletedAt)

  const row = (id: string, name: string, glyph: ReactNode, num?: number | null) => (
    <button
      key={id}
      className={'side-row' + (page === id ? ' current' : '')}
      aria-current={page === id ? 'page' : undefined}
      data-list={id === INBOX ? id : undefined}
      data-flip={'page-' + id}
      onClick={() => go(id)}
    >
      {glyph}
      <span className="name">{name}</span>
      {num ? <span className="num">{num}</span> : null}
    </button>
  )

  const dragList = (e: PointerEvent<HTMLElement>, list: List) => {
    if ((e.target as Element).closest('.icon, input')) return
    const el = e.currentTarget
    let ghost: ReturnType<typeof lift>
    let line: HTMLElement
    let before: string | undefined
    press(e, {
      begin: () => {
        ghost = lift(el, e.clientX, e.clientY)
        el.style.opacity = '0.3'
        line = document.body.appendChild(document.createElement('div'))
        line.className = 'drop-line'
      },
      move: (p) => {
        ghost.place(p)
        const rows = [...document.querySelectorAll<HTMLElement>('.side-lists [data-list]')]
        const boxes = rows.map((r) => r.getBoundingClientRect())
        const i = boxes.findIndex((b) => p.y < b.top + b.height / 2)
        before = i < 0 ? undefined : rows[i].dataset.list
        const y = i < 0 ? boxes.at(-1)!.bottom : boxes[i].top
        Object.assign(line.style, { left: boxes[0].left + 'px', top: y - 1 + 'px', width: boxes[0].width + 'px', opacity: '1' })
      },
      end: (_, commit) => {
        const box = ghost.box()
        ghost.remove()
        line.remove()
        el.style.opacity = ''
        if (!commit || before === list.id) return
        captureFrom('list-' + list.id, box)
        api.edit((d) => placeBefore(d.lists, list.id, before))
      },
    })
  }

  return (
    <aside className="side" id="sidebar" aria-label={tr('Sidebar')}>
      <div className="side-drag" />
      <nav>
        {row(INBOX, tr('Inbox'), <Inbox {...icon} />, count(INBOX))}
        {prefs.today && row('today', tr('Today'), <CalendarCheck2 {...icon} />, data.tasks.filter((t) => isToday(t, today)).length)}
        {prefs.calendar && row('calendar', tr('Calendar'), <CalendarDays {...icon} />)}
      </nav>
      <div className="side-label" data-flip="lists-label">
        {tr('Lists')}
        <button className="icon small" title={tr('New list') + '  ' + displayKey(api.keys.newList)} aria-label={tr('New list')} onClick={() => setNaming(true)}>
          <Plus size={15} />
        </button>
      </div>
      <div className="side-lists" data-flip="lists">
        {lists.map((l) =>
          renaming === l.id ? (
            <div key={l.id} className="side-row renaming">
              <ListIcon {...icon} />
              <Rename label={tr('List name')} value={l.title} save={(name) => api.retitle(l.id, name)} close={() => setRenaming(null)} />
            </div>
          ) : (
            <div
              key={l.id}
              role="button"
              tabIndex={0}
              className={'side-row' + (page === l.id ? ' current' : '')}
              aria-current={page === l.id ? 'page' : undefined}
              aria-label={l.title}
              data-list={l.id}
              data-flip={'list-' + l.id}
              onPointerDown={(e) => dragList(e, l)}
              onClick={() => go(l.id)}
              onDoubleClick={() => setRenaming(l.id)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget || e.nativeEvent.isComposing || e.defaultPrevented) return
                const action = actionFor(api.keys, e, 'Lists')
                if (action === 'openList') go(l.id)
                else if (action === 'renameList') setRenaming(l.id)
                else return
                e.preventDefault()
              }}
            >
              <ListIcon {...icon} />
              <span className="name" title={listTitle(l)}>{l.title}</span>
              <button
                className="icon small"
                title={tr('Delete list')}
                aria-label={tr('Delete list {title}', { title: l.title })}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  api.trash(l.id)
                }}
              >
                <Trash2 size={14} />
              </button>
              <span className="num">{count(l.id)}</span>
            </div>
          ),
        )}
        {naming && <NewList create={createList} close={() => setNaming(false)} />}
      </div>
      <nav className="side-foot">
        {row('completed', tr('Completed'), <CheckCheck {...icon} />)}
        {row('trash', tr('Trash'), <Trash2 {...icon} />)}
        <button className="side-row" id="settings" onClick={settings}>
          <Settings2 {...icon} />
          <span className="name">{tr('Settings')}</span>
        </button>
      </nav>
    </aside>
  )
}
