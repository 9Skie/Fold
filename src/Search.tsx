import { useMemo, useState, useSyncExternalStore } from 'react'
import { Inbox, List as ListIcon, Plus, Search as SearchIcon } from 'lucide-react'
import { INBOX, type Section } from './model'
import { useApi } from './api'
import { tr } from './language'
import { inLanguage, searchLibrary } from './queries'
import { Modal } from './ui'

/** ⌘K. Finds lists and tasks, including text inside notes. */
export function Search({ close, pick }: { close: () => void; pick: (id: string) => void }) {
  const { live, place } = useApi()
  const { data } = useSyncExternalStore(live.subscribe, live.snapshot)
  const [query, setQuery] = useState('')
  const [selected, setAt] = useState(0)
  const found = useMemo(() => searchLibrary(inLanguage(data), query, place), [query, data, place])
  const at = Math.min(selected, Math.max(0, found.length - 1))
  const move = (by: number) => {
    const next = (at + by + found.length) % found.length
    setAt(next)
    document.querySelector(`[data-hit='${next}']`)?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <Modal title={tr('Search')} close={close} className="palette">
      <label className="palette-field">
        <SearchIcon size={17} />
        <input
          autoFocus
          placeholder={tr('Search tasks and notes')}
          aria-label={tr('Search tasks and notes')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setAt(0)
            document.querySelector('.palette-results')?.scrollTo(0, 0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !found.length) return
            if (e.key === 'Enter') pick(found[at].id)
            else if (e.key === 'ArrowDown') move(1)
            else if (e.key === 'ArrowUp') move(-1)
            else return
            e.preventDefault()
          }}
        />
      </label>
      {query.trim() && (
        <div className="palette-results">
          {found.map((r, i) => (
            <button
              key={r.id}
              data-hit={i}
              className={'menu-item' + (i === at ? ' at' : '')}
              tabIndex={-1}
              onPointerMove={() => i !== at && setAt(i)}
              onClick={() => pick(r.id)}
            >
              {r.list && (r.id === INBOX ? <Inbox size={15} /> : <ListIcon size={15} />)}
              <span className="name">{r.title}</span>
              <span className="end">{r.note}</span>
            </button>
          ))}
          {!found.length && <p>{tr('No results')}</p>}
        </div>
      )}
    </Modal>
  )
}

/** ⌘N from anywhere. */
export function QuickAdd({ section, close }: { section: Section; close: () => void }) {
  const api = useApi()
  const place = api.place(section.id).name
  return (
    <Modal title={tr('New task')} close={close} className="palette">
      <label className="palette-field">
        <Plus size={18} />
        <input
          autoFocus
          placeholder={tr('New task')}
          aria-label={tr('New task')}
          maxLength={1200}
          onKeyDown={(e) => {
            const text = e.currentTarget.value.trim()
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !text) return
            api.addTask(section.id, text, { first: true })
            api.say(tr('Added to {place}', { place }), true)
            close()
          }}
        />
        <span className="end">{place}</span>
      </label>
    </Modal>
  )
}
