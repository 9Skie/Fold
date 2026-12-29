import { useEffect, useLayoutEffect, useState } from 'react'
import { RotateCcw, Search, X } from 'lucide-react'
import { chord, commandIds, commands, conflict, defaultKeys, displayKey, groups, readKeys, type Bindings, type Command } from './shortcuts'
import { Modal } from './ui'
import './settings.css'

const storageKey = 'fold-shortcuts'
export function useShortcuts() {
  const [keys, setKeys] = useState(() => {
    try { return readKeys(JSON.parse(localStorage.getItem(storageKey) || '{}')) }
    catch { return { ...defaultKeys } }
  })
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(keys))
    window.fold?.setKeys(keys)
  }, [keys])
  return { keys, setKeys }
}

export function ShortcutSettings({ keys, change, close }: {
  keys: Bindings
  change: (keys: Bindings) => void
  close: () => void
}) {
  const [recording, setRecording] = useState<Command | null>(null)
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState('')
  const filter = query.trim().toLowerCase()
  const showSelection = ['select multiple tasks', 'multi-selection', 'bulk edit', 'drag and drop', 'undo', 'shift-click', 'command-click', 'ctrl-click']
    .some((term) => term.includes(filter))
  const matches = commandIds.filter((id) => commands[id].slice(0, 2).join(' ').toLowerCase().includes(filter))
  const assign = (id: Command, key: string) => {
    const problem = conflict(keys, id, key)
    setMessage(problem)
    if (problem) return
    change({ ...keys, [id]: key })
    setRecording(null)
  }
  useLayoutEffect(() => {
    if (!recording) return
    window.fold?.recording(true)
    const record = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat || e.isComposing) return
      if (e.key === 'Escape') {
        setRecording(null)
        setMessage('')
        return
      }
      const key = chord(e)
      if (key) assign(recording, key)
    }
    window.addEventListener('keydown', record, true)
    return () => {
      window.fold?.recording(false)
      window.removeEventListener('keydown', record, true)
    }
  }, [recording, keys])
  const stop = () => { setRecording(null); setMessage('') }
  return (
    <Modal title="Keyboard shortcuts" close={close} className="preferences shortcuts">
      <header>
        <h2>Keyboard shortcuts</h2>
        <button className="icon" aria-label="Close shortcuts" onClick={close}><X size={16} /></button>
      </header>
      <label className="settings-find">
        <Search size={15} />
        <input type="search" placeholder="Find an action" aria-label="Find an action" value={query}
          onFocus={stop} onChange={(e) => setQuery(e.currentTarget.value)} />
      </label>
      <div className="bindings columns"><span>Action</span><span>Default</span><span>Shortcut</span></div>
      <div className="preferences-body">
        {showSelection && (
          <section className="selection-help" aria-label="Selecting multiple tasks">
            <h3>Select multiple tasks</h3>
            <p>{displayKey('Mod')}-click task titles to add or remove them. Shift-click to select a range.</p>
            <p>Drag one selected task to move the group, or use the bar at the bottom to edit them together.
              {' '}{displayKey(keys.undo)} undoes the whole change.</p>
          </section>
        )}
        {groups.map((group) => {
          const rows = matches.filter((id) => commands[id][0] === group)
          if (!rows.length) return null
          return (
            <section key={group} aria-label={group}>
              <h3>{group}</h3>
              {rows.map((id) => {
                const [, label, original] = commands[id]
                const on = recording === id
                return (
                  <div key={id} className="bindings" data-command={id}>
                    <span>{label}</span>
                    <span className="default-key">{displayKey(original)}</span>
                    <button className="binding" aria-label={'Edit ' + label} aria-pressed={on}
                      onClick={() => { setMessage(''); setRecording(on ? null : id) }}
                      onBlur={() => { if (on) stop() }}>
                      {on ? 'Press keys…' : displayKey(keys[id])}
                    </button>
                    {keys[id] !== original && (
                      <button className="icon small" title="Reset to default" aria-label={'Reset ' + label}
                        onClick={() => assign(id, original)}><RotateCcw size={13} /></button>
                    )}
                  </div>
                )
              })}
            </section>
          )
        })}
        {!matches.length && !showSelection && <p>No matching actions</p>}
      </div>
      <footer>
        {message ? <span role="alert">{message}</span> :
          <span>{recording ? 'Esc cancels recording.' : 'Click a shortcut to change it.'}</span>}
        <button className="btn" onClick={() => { stop(); change({ ...defaultKeys }) }}>Reset all</button>
        <button className="btn solid" onClick={close}>Done</button>
      </footer>
    </Modal>
  )
}
