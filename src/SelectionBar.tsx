import { useState } from 'react'
import { CalendarDays, Check, Copy, FolderInput, RotateCcw, Trash2, X } from 'lucide-react'
import { useApi } from './api'
import { MoveTargets } from './MoveTargets'
import { Popover } from './ui'
import './selection.css'

export function SelectionBar() {
  const { selection, today } = useApi()
  const [open, setOpen] = useState<{ menu: 'move' | 'date'; anchor: HTMLElement }>()
  const [date, setDate] = useState(today)
  const close = () => setOpen(undefined)
  const schedule = (date: string | null) => { close(); selection.schedule(date) }
  const count = selection.ids.size
  const Toggle = selection.reopen ? RotateCcw : Check
  return (
    <>
      <div className="selection-bar" role="toolbar" aria-label="Selected tasks">
        <strong className="tnum">{count} selected</strong>
        <button className="btn" onClick={selection.toggle}><Toggle />{selection.reopen ? 'Reopen' : 'Complete'}</button>
        <button className="btn" aria-expanded={open?.menu === 'date'}
          onClick={(e) => setOpen(open?.menu === 'date' ? undefined : { menu: 'date', anchor: e.currentTarget })}>
          <CalendarDays />Date
        </button>
        <button className="btn" aria-expanded={open?.menu === 'move'}
          onClick={(e) => setOpen(open?.menu === 'move' ? undefined : { menu: 'move', anchor: e.currentTarget })}>
          <FolderInput />Move
        </button>
        <button className="btn" disabled={selection.copying} onClick={() => void selection.duplicate()}><Copy />Duplicate</button>
        <button className="btn" onClick={selection.remove}><Trash2 />Delete</button>
        <button className="icon" aria-label="Clear selection" title="Clear selection  Esc" onClick={selection.clear}><X /></button>
      </div>
      {open?.menu === 'move' && <Popover className="menu" label="Move to" anchor={open.anchor} close={close}>
        <MoveTargets move={(to) => { close(); selection.move(to) }} />
      </Popover>}
      {open?.menu === 'date' && <Popover className="menu batch-dates" label="Reschedule" anchor={open.anchor} close={close}>
        <button className="menu-item" onClick={() => schedule(today)}>Today</button>
        <form onSubmit={(e) => { e.preventDefault(); if (date) schedule(date) }}>
          <input aria-label="Start date" type="date" min="0001-01-01" max="9999-12-31" required value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn solid" disabled={!date}>Apply</button>
        </form>
        <button className="menu-item" onClick={() => schedule(null)}>Remove dates</button>
      </Popover>}
    </>
  )
}
